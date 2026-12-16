// Fleet extras: fuel log with abnormal-consumption detection, GPS positions from trackers, fleet fuel report.
import { Router } from 'express';
import { all, get, run, tx, audit, getSetting } from '../db.js';
import { can } from '../auth.js';
import crypto from 'node:crypto';
import { setSetting } from '../db.js';
import { runDailyChecks } from '../jobs.js';
import { applyCurrency } from './extras.js';
import { todayStr } from '../calc.js';
import { h, fail, isDate } from '../util.js';

export const r = Router();
const tolerance = () => Number(getSetting('fleet', {})?.fuel_tolerance) || 30;

// Litres per working hour: the litres of a fill divided by the meter hours since the previous fill with a reading.
// Baseline is the machine's expected rate, or else the median of its own history.
export function fuelAnalysis(eid) {
  const e = get('SELECT id, fuel_rate FROM equipment WHERE id = ?', eid);
  const logs = all('SELECT * FROM fuel_logs WHERE equipment_id = ? ORDER BY date, id', eid);
  let prev = null;
  for (const l of logs) {
    l.hours = null; l.calc_rate = null;
    if (l.meter_hours != null && prev?.meter_hours != null) { l.hours = l.meter_hours - prev.meter_hours; if (l.hours > 0) l.calc_rate = l.liters / l.hours; }
    if (l.meter_hours != null) prev = l;
  }
  const rates = logs.map((l) => l.calc_rate).filter((x) => x > 0).sort((a, b) => a - b);
  const median = rates.length ? rates[Math.floor(rates.length / 2)] : null;
  const baseline = e?.fuel_rate || median;
  const tol = tolerance();
  for (const l of logs) {
    l.flag = null;
    if (l.hours != null && l.hours <= 0) l.flag = 'no_hours';
    else if (baseline && l.calc_rate && l.calc_rate > baseline * (1 + tol / 100)) l.flag = 'high';
  }
  return { logs, baseline, median, tolerance: tol };
}
const refreshFlags = (eid) => { for (const l of fuelAnalysis(eid).logs) run('UPDATE fuel_logs SET rate = ?, flag = ? WHERE id = ?', l.calc_rate, l.flag, l.id); };

r.get('/equipment/:id/fuel', can('equipment'), h((req) => {
  const a = fuelAnalysis(req.params.id);
  return { ...a, logs: a.logs.reverse() };
}));
// A fill posts its cost to the ledger (category fuel) and moves the hour meter forward.
r.post('/equipment/:id/fuel', can('equipment', 'w'), h((req) => {
  const e = get('SELECT * FROM equipment WHERE id = ?', req.params.id);
  if (!e) fail(404, 'not found');
  const b = req.body, liters = Number(b.liters), price = Number(b.price) || 0;
  if (!(liters > 0)) fail(400, 'invalid quantity');
  const date = isDate(b.date) ? b.date : todayStr(), meter = b.meter_hours === '' || b.meter_hours == null ? null : Number(b.meter_hours);
  const fx = applyCurrency({ amount: Number(b.amount) || liters * price }, b); // price may be in dollars
  const amount = Math.round(fx.amount);
  return tx(() => {
    const tid = amount > 0 ? Number(run("INSERT INTO transactions(kind,date,amount,currency,orig_amount,fx_rate,category,description,equipment_id,project_id,party,source,created_by) VALUES('expense',?,?,?,?,?,?,?,?,?,?,'fuel',?)",
      date, amount, fx.currency, fx.orig_amount, fx.fx_rate, 'وقود', `${e.code} - ${liters} لتر`, e.id, e.current_project_id, b.source || null, req.user.id).lastInsertRowid) : null;
    const id = Number(run('INSERT INTO fuel_logs(equipment_id,date,liters,price,amount,currency,orig_amount,meter_hours,source,filled_by,project_id,transaction_id,note,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
      e.id, date, liters, price, amount, fx.currency, fx.orig_amount, meter, b.source || null, b.filled_by || null, e.current_project_id, tid, b.note || null, req.user.id).lastInsertRowid);
    if (meter != null && meter > (e.meter_hours || 0)) run('UPDATE equipment SET meter_hours = ? WHERE id = ?', meter, e.id);
    refreshFlags(e.id);
    const row = get('SELECT rate, flag FROM fuel_logs WHERE id = ?', id);
    return { id, ...row };
  });
}));
r.delete('/fuel/:id', can('equipment', 'w'), h((req) => {
  const l = get('SELECT * FROM fuel_logs WHERE id = ?', req.params.id);
  if (!l) fail(404, 'not found');
  tx(() => { if (l.transaction_id) run('DELETE FROM transactions WHERE id = ?', l.transaction_id); run('DELETE FROM fuel_logs WHERE id = ?', l.id); refreshFlags(l.equipment_id); });
  return { ok: true };
}));
// Fleet fuel report for a period: per machine litres, cost, hours, average rate and abnormal fills.
r.get('/fuel-report', can('equipment'), h((req) => {
  const from = isDate(req.query.from) ? req.query.from : todayStr().slice(0, 8) + '01', to = isDate(req.query.to) ? req.query.to : todayStr();
  const rows = all(`SELECT e.id, e.code, e.name, e.fuel_rate, COUNT(f.id) fills, COALESCE(SUM(f.liters),0) liters, COALESCE(SUM(f.amount),0) amount,
      SUM(CASE WHEN f.flag IS NOT NULL THEN 1 ELSE 0 END) flagged, AVG(f.rate) avg_rate
    FROM equipment e JOIN fuel_logs f ON f.equipment_id = e.id AND f.date BETWEEN ? AND ? GROUP BY e.id ORDER BY liters DESC`, from, to);
  const flagged = all(`SELECT f.*, e.code, e.name, e.fuel_rate FROM fuel_logs f JOIN equipment e ON e.id = f.equipment_id WHERE f.flag IS NOT NULL AND f.date BETWEEN ? AND ? ORDER BY f.date DESC`, from, to);
  return { from, to, rows, flagged, tolerance: tolerance() };
}));
r.get('/fleet-map', can('equipment'), h(() => all('SELECT e.id, e.code, e.name, e.status, e.gps_lat, e.gps_lng, e.gps_speed, e.gps_at, p.name AS project_name FROM equipment e LEFT JOIN projects p ON p.id = e.current_project_id WHERE e.gps_lat IS NOT NULL')));

// ---- GPS tracker hook (no login; protected by the key from settings) ----
// Accepts {device|code, lat, lng, speed, hours, time} or a Traccar forward ({device:{uniqueId}, position:{latitude, longitude, speed, attributes:{hours}}}).
export function gpsPing(req, res) {
  const key = getSetting('fleet', {})?.gps_key;
  const given = req.get('x-gps-key') || req.query.key;
  if (!key || given !== key) return res.status(401).json({ error: 'invalid key' });
  const b = { ...req.query, ...(req.body || {}) };
  const pos = b.position || b;
  const device = String(b.device?.uniqueId ?? b.device ?? b.uniqueId ?? b.imei ?? b.id ?? b.code ?? '');
  const lat = Number(pos.latitude ?? pos.lat), lng = Number(pos.longitude ?? pos.lon ?? pos.lng);
  if (!device || !Number.isFinite(lat) || !Number.isFinite(lng)) return res.status(400).json({ error: 'device, lat and lng are required' });
  const e = get('SELECT id, meter_hours FROM equipment WHERE gps_device = ? OR code = ?', device, device);
  if (!e) return res.status(404).json({ error: 'unknown device' });
  const speed = Number(pos.speed) || 0, hoursMs = Number(pos.attributes?.hours), hours = Number(pos.hours ?? (hoursMs ? hoursMs / 3600000 : NaN));
  const at = pos.fixTime || pos.deviceTime || pos.time || new Date().toISOString();
  run('UPDATE equipment SET gps_lat = ?, gps_lng = ?, gps_speed = ?, gps_at = ? WHERE id = ?', lat, lng, speed, String(at).replace('T', ' ').slice(0, 19), e.id);
  if (Number.isFinite(hours) && hours > (e.meter_hours || 0)) run('UPDATE equipment SET meter_hours = ? WHERE id = ?', Math.round(hours * 10) / 10, e.id);
  res.json({ ok: true });
}
r.get('/fleet-settings', can('settings', 'w'), h(() => { const f = getSetting('fleet', {}) || {}; return { fuel_tolerance: f.fuel_tolerance ?? 30, gps_key: f.gps_key || null }; }));
r.put('/fleet-settings', can('settings', 'w'), h((req) => {
  const f = getSetting('fleet', {}) || {};
  if (req.body.fuel_tolerance != null) f.fuel_tolerance = Math.min(300, Math.max(5, Number(req.body.fuel_tolerance) || 30));
  if (req.body.new_gps_key) f.gps_key = crypto.randomBytes(16).toString('hex');
  setSetting('fleet', f);
  audit(req.user.id, 'update', 'fleet_settings');
  return { fuel_tolerance: f.fuel_tolerance ?? 30, gps_key: f.gps_key || null };
}));
r.post('/jobs/run', can('settings', 'w'), h(() => runDailyChecks({ force: true })));
