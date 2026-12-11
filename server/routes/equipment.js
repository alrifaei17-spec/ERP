// Equipment fleet: machines, moves between sites, maintenance, profit and loss.
import { Router } from 'express';
import { all, get, run, tx, audit } from '../db.js';
import { can } from '../auth.js';
import { todayStr } from '../calc.js';
import { pick, insertSql, updateSql, h, fail } from '../util.js';

export const r = Router();
const EF = ['code', 'name', 'category', 'make', 'model', 'year', 'plate', 'serial', 'status', 'ownership', 'current_project_id', 'current_location', 'operator', 'purchase_date', 'purchase_cost', 'daily_rate', 'meter_hours', 'next_service_date', 'next_service_hours', 'notes', 'assignment', 'assigned_party', 'fuel_rate', 'service_interval_hours', 'service_interval_days', 'gps_device'];
const MF = ['date', 'type', 'description', 'parts', 'cost', 'meter_hours', 'performed_by', 'downtime_days', 'downtime_unit', 'next_date'];

// Where a machine works: a project, one of the company's own locations, or an external party (rented / lent out).
function normAssign(d) {
  if (d.assignment === undefined && d.current_project_id === undefined) return;
  if (d.assignment === 'project' || (d.assignment === undefined && d.current_project_id)) { d.assignment = 'project'; d.assigned_party = null; }
  else { d.current_project_id = null; if (d.assignment !== 'external') d.assigned_party = null; d.assignment = d.assignment || 'site'; }
}
const placeText = (e, pname) => e.assignment === 'external' ? [e.assigned_party, e.current_location].filter(Boolean).join(' - ') : [pname, e.current_location].filter(Boolean).join(' - ');
const money = (eid, from, to) => get(`SELECT
    COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income,
    COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense,
    COALESCE(SUM(CASE WHEN kind='expense' AND category='صيانة' THEN amount END),0) maint_cost,
    COALESCE(SUM(CASE WHEN kind='expense' AND category='وقود' THEN amount END),0) fuel
  FROM transactions WHERE equipment_id = ? AND date >= ? AND date <= ?`, eid, from || '0000', to || '9999');

function enrich(e, from, to) {
  const m = money(e.id, from, to);
  const t = todayStr();
  const alerts = [];
  if (e.next_service_date && e.next_service_date <= t) alerts.push('service_due');
  else if (e.next_service_date && e.next_service_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10)) alerts.push('service_soon');
  if (e.next_service_hours && e.meter_hours >= e.next_service_hours) alerts.push('hours_due');
  return { ...e, ...m, profit: m.income - m.expense, alerts };
}

r.get('/equipment', can('equipment'), h((req) => {
  const { from, to } = req.query;
  return all(`SELECT e.*, p.name AS project_name FROM equipment e LEFT JOIN projects p ON p.id = e.current_project_id ORDER BY e.code`)
    .map(e => enrich(e, from, to));
}));

r.post('/equipment', can('equipment', 'w'), h((req) => {
  const d = pick(req.body, EF);
  if (!d.code || !d.name) fail(400, 'code and name required');
  normAssign(d);
  const [s, p] = insertSql('equipment', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  if (d.current_project_id || d.current_location || d.assigned_party)
    run('INSERT INTO equipment_moves(equipment_id,from_text,to_project_id,to_location,to_type,to_party,date,note,user_id) VALUES(?,?,?,?,?,?,?,?,?)', id, '—', d.current_project_id ?? null, d.current_location ?? null, d.assignment, d.assigned_party ?? null, todayStr(), 'التسجيل الأول', req.user.id);
  audit(req.user.id, 'create', 'equipment', id, d.code);
  return { id };
}));

r.get('/equipment/:id', can('equipment'), h((req) => {
  const e = get('SELECT e.*, p.name AS project_name FROM equipment e LEFT JOIN projects p ON p.id = e.current_project_id WHERE e.id = ?', req.params.id);
  if (!e) fail(404, 'not found');
  return {
    ...enrich(e, req.query.from, req.query.to),
    moves: all('SELECT m.*, p.name AS project_name, u.name AS user_name FROM equipment_moves m LEFT JOIN projects p ON p.id = m.to_project_id LEFT JOIN users u ON u.id = m.user_id WHERE equipment_id = ? ORDER BY m.date DESC, m.id DESC', e.id),
    maintenance: all('SELECT * FROM maintenance WHERE equipment_id = ? ORDER BY date DESC, id DESC', e.id),
    transactions: all('SELECT t.*, p.name AS project_name FROM transactions t LEFT JOIN projects p ON p.id = t.project_id WHERE equipment_id = ? ORDER BY date DESC, id DESC LIMIT 500', e.id),
    monthly: all(`SELECT substr(date,1,7) ym, SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) expense FROM transactions WHERE equipment_id = ? GROUP BY ym ORDER BY ym`, e.id),
  };
}));

r.put('/equipment/:id', can('equipment', 'w'), h((req) => {
  const old = get('SELECT * FROM equipment WHERE id = ?', req.params.id);
  if (!old) fail(404, 'not found');
  const d = pick(req.body, EF);
  normAssign(d);
  // A change of place made through the edit or move form is logged as a move.
  const nx = { ...old, ...d };
  if (Number(nx.current_project_id || 0) !== Number(old.current_project_id || 0) || (nx.current_location || '') !== (old.current_location || '') ||
      (nx.assignment || '') !== (old.assignment || '') || (nx.assigned_party || '') !== (old.assigned_party || '')) {
    const fromP = old.current_project_id ? get('SELECT name FROM projects WHERE id = ?', old.current_project_id)?.name : null;
    run('INSERT INTO equipment_moves(equipment_id,from_text,to_project_id,to_location,to_type,to_party,date,note,user_id) VALUES(?,?,?,?,?,?,?,?,?)',
      old.id, placeText(old, fromP) || '—', nx.current_project_id || null, nx.current_location || null, nx.assignment || null, nx.assigned_party || null, req.body.move_date || todayStr(), req.body.move_note || null, req.user.id);
  }
  if (Object.keys(d).length) { const [s, p] = updateSql('equipment', d, old.id); run(s, ...p); }
  audit(req.user.id, 'update', 'equipment', old.id);
  return { ok: true };
}));

r.delete('/equipment/:id', can('equipment', 'w'), h((req) => {
  run('DELETE FROM equipment WHERE id = ?', req.params.id);
  audit(req.user.id, 'delete', 'equipment', req.params.id);
  return { ok: true };
}));

// ---- maintenance (each record with a cost posts an expense to the ledger) ----
r.post('/equipment/:id/maintenance', can('equipment', 'w'), h((req) => {
  const e = get('SELECT * FROM equipment WHERE id = ?', req.params.id);
  if (!e) fail(404, 'not found');
  const d = pick(req.body, MF);
  d.date = d.date || todayStr();
  d.equipment_id = e.id; d.created_by = req.user.id;
  const id = tx(() => {
    if (Number(d.cost) > 0) {
      d.transaction_id = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,equipment_id,project_id,source,created_by) VALUES('expense',?,?,?,?,?,?,'maintenance',?)`,
        d.date, Number(d.cost), 'صيانة', `${e.code} - ${d.description || d.type || ''}`, e.id, e.current_project_id, req.user.id).lastInsertRowid);
    }
    const [s, p] = insertSql('maintenance', d);
    const id = Number(run(s, ...p).lastInsertRowid);
    const upd = {};
    if (d.next_date) upd.next_service_date = d.next_date;
    // Preventive service restarts the interval: next service by hours and by date from this one.
    if (d.type === 'preventive') {
      const hrs = Number(d.meter_hours) || Number(e.meter_hours) || 0;
      if (e.service_interval_hours) upd.next_service_hours = hrs + Number(e.service_interval_hours);
      if (e.service_interval_days && !d.next_date) { const nd = new Date(d.date + 'T00:00:00Z'); nd.setUTCDate(nd.getUTCDate() + Number(e.service_interval_days)); upd.next_service_date = nd.toISOString().slice(0, 10); }
    }
    if (d.meter_hours && Number(d.meter_hours) > Number(e.meter_hours || 0)) upd.meter_hours = Number(d.meter_hours);
    if (req.body.set_status) upd.status = req.body.set_status;
    if (Object.keys(upd).length) { const [s2, p2] = updateSql('equipment', upd, e.id); run(s2, ...p2); }
    return id;
  });
  return { id };
}));
r.put('/maintenance/:id', can('equipment', 'w'), h((req) => {
  const m = get('SELECT m.*, e.code, e.current_project_id FROM maintenance m JOIN equipment e ON e.id = m.equipment_id WHERE m.id = ?', req.params.id);
  if (!m) fail(404, 'not found');
  const d = pick(req.body, MF);
  const nx = { ...m, ...d };
  tx(() => {
    const cost = Number(nx.cost) || 0;
    if (m.transaction_id && cost > 0) run('UPDATE transactions SET date = ?, amount = ?, description = ? WHERE id = ?', nx.date, cost, `${m.code} - ${nx.description || nx.type || ''}`, m.transaction_id);
    else if (m.transaction_id && !cost) { run('DELETE FROM transactions WHERE id = ?', m.transaction_id); d.transaction_id = null; }
    else if (!m.transaction_id && cost > 0) d.transaction_id = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,equipment_id,project_id,source,created_by) VALUES('expense',?,?,?,?,?,?,'maintenance',?)`,
      nx.date, cost, 'صيانة', `${m.code} - ${nx.description || nx.type || ''}`, m.equipment_id, m.current_project_id, req.user.id).lastInsertRowid);
    if (Object.keys(d).length) { const [s2, p2] = updateSql('maintenance', d, m.id); run(s2, ...p2); }
    if (d.next_date) run('UPDATE equipment SET next_service_date = ? WHERE id = ?', d.next_date, m.equipment_id);
  });
  audit(req.user.id, 'update', 'maintenance', m.id);
  return { ok: true };
}));
r.delete('/maintenance/:id', can('equipment', 'w'), h((req) => {
  const m = get('SELECT * FROM maintenance WHERE id = ?', req.params.id);
  if (!m) fail(404, 'not found');
  tx(() => { if (m.transaction_id) run('DELETE FROM transactions WHERE id = ?', m.transaction_id); run('DELETE FROM maintenance WHERE id = ?', m.id); });
  return { ok: true };
}));

// ---- fleet report: totals per machine for a date range ----
r.get('/equipment-report', can('equipment'), h((req) => {
  const { from, to } = req.query;
  const rows = all('SELECT e.*, p.name AS project_name FROM equipment e LEFT JOIN projects p ON p.id = e.current_project_id ORDER BY e.code').map(e => {
    const x = enrich(e, from, to);
    x.maint_count = get("SELECT COUNT(*) n, COALESCE(SUM(CASE WHEN downtime_unit = 'hours' THEN downtime_days / 24.0 ELSE downtime_days END),0) d FROM maintenance WHERE equipment_id = ? AND date >= ? AND date <= ?", e.id, from || '0000', to || '9999');
    return x;
  });
  const byStatus = {}; const byCat = {};
  for (const e of rows) { byStatus[e.status] = (byStatus[e.status] || 0) + 1; byCat[e.category || '—'] = (byCat[e.category || '—'] || 0) + 1; }
  return { rows, byStatus, byCat };
}));
