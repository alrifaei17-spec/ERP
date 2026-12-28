// Geofenced attendance: people check in/out only when their phone's GPS is inside their work site's circle.
// Project managers set the circle for their projects; the system admin sets it for company locations.
import { Router } from 'express';
import { all, get, run, getSetting, setSetting, getLists, audit } from '../db.js';
import { has, canSeeProject } from '../auth.js';
import { todayStr } from '../calc.js';
import { h, fail, isDate } from '../util.js';

export const r = Router();

const R = 6371000;
export const distance = (a, b, c, d) => {
  const rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(c - a), dLng = rad(d - b);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
const siteGeo = () => getSetting('site_geo') || {};
// Time sent by a phone that recorded the action offline: accepted up to 72 hours back, never in the future.
const clientTime = (req) => {
  const s = String(req.body.client_time || '');
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d(:\d\d)?$/.test(s)) return null;
  const at = new Date(s.replace(' ', 'T')).getTime(), now = Date.now();
  if (!(at <= now + 5 * 60e3 && at >= now - 72 * 36e5)) fail(400, 'offline_too_old');
  return s.length === 16 ? s + ':00' : s;
};
const nowLocal = () => { const d = new Date(); return `${todayStr()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`; };

// The sites a user may check in at: the site on their employee record, or else the projects they work on.
export function allowedSites(user) {
  const sites = [];
  const geo = siteGeo();
  const addProject = (p) => p && !sites.some(s => s.type === 'project' && s.ref === String(p.id)) &&
    sites.push({ type: 'project', ref: String(p.id), name: p.name, lat: p.geo_lat, lng: p.geo_lng, radius: p.geo_radius });
  const addLoc = (n) => n && !sites.some(s => s.type === 'location' && s.ref === n) &&
    sites.push({ type: 'location', ref: n, name: n, lat: geo[n]?.lat ?? null, lng: geo[n]?.lng ?? null, radius: geo[n]?.radius ?? null });
  const emp = get("SELECT * FROM employees WHERE user_id = ? AND status = 'active'", user.id);
  if (emp) {
    if (emp.project_id) addProject(get('SELECT * FROM projects WHERE id = ?', emp.project_id));
    else addLoc(emp.work_location || getLists().locations[0]);
  } else {
    for (const p of all("SELECT p.* FROM projects p WHERE p.status != 'completed' AND (p.manager_id = ? OR p.id IN (SELECT project_id FROM user_projects WHERE user_id = ?))", user.id, user.id)) addProject(p);
    if (!sites.length || user.role === 'admin' || !user.scoped) addLoc(getLists().locations[0]);
  }
  return { sites, employee: emp };
}

const canSetProject = (user, p) => user.role === 'admin' || p.manager_id === user.id || (has(user, 'projects', 'w') && canSeeProject(user, p.id));

// ---- geofences ----
r.get('/geofences', h((req) => {
  const geo = siteGeo();
  const projects = all("SELECT id, name, status, manager_id, geo_lat, geo_lng, geo_radius FROM projects WHERE status != 'completed' ORDER BY name").filter(p => canSeeProject(req.user, p.id))
    .map(p => ({ ...p, can_edit: canSetProject(req.user, p) }));
  const locations = getLists().locations.map(n => ({ name: n, ...(geo[n] || {}), can_edit: has(req.user, 'settings', 'w') }));
  return { projects, locations };
}));
const cleanGeo = (b) => {
  const lat = Number(b.lat), lng = Number(b.lng), radius = Math.round(Number(b.radius) || 150);
  if (b.clear) return null;
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (lat === 0 && lng === 0)) fail(400, 'invalid location');
  if (radius < 20 || radius > 20000) fail(400, 'radius must be between 20 and 20000 m');
  return { lat, lng, radius };
};
r.put('/geofences/project/:id', h((req) => {
  const p = get('SELECT * FROM projects WHERE id = ?', req.params.id);
  if (!p) fail(404, 'not found');
  if (!canSetProject(req.user, p)) fail(403, 'only the project manager or admin can set the work site');
  const g = cleanGeo(req.body);
  run('UPDATE projects SET geo_lat = ?, geo_lng = ?, geo_radius = ? WHERE id = ?', g?.lat ?? null, g?.lng ?? null, g?.radius ?? null, p.id);
  run('INSERT INTO project_log(project_id,user_id,text) VALUES(?,?,?)', p.id, req.user.id, g ? `تحديد موقع العمل للحضور (نصف القطر ${g.radius} م)` : 'إلغاء موقع العمل للحضور');
  audit(req.user.id, 'geofence', 'project', p.id);
  return { ok: true };
}));
r.put('/geofences/location', h((req) => {
  if (!has(req.user, 'settings', 'w')) fail(403, 'only the system admin can set company locations');
  const name = String(req.body.name || '');
  if (!getLists().locations.includes(name)) fail(400, 'unknown location');
  const geo = siteGeo(), g = cleanGeo(req.body);
  if (g) geo[name] = g; else delete geo[name];
  setSetting('site_geo', geo);
  audit(req.user.id, 'geofence', 'location', null, name);
  return { ok: true };
}));

// ---- check in / out ----
r.get('/attendance/me', h((req) => {
  const { sites, employee } = allowedSites(req.user);
  for (const s of sites) s.can_edit = s.type === 'location' ? has(req.user, 'settings', 'w') : canSetProject(req.user, get('SELECT * FROM projects WHERE id = ?', s.ref));
  const open = get('SELECT * FROM attendance WHERE user_id = ? AND check_out IS NULL ORDER BY id DESC LIMIT 1', req.user.id);
  const history = all('SELECT * FROM attendance WHERE user_id = ? ORDER BY id DESC LIMIT 30', req.user.id);
  return { sites, employee: employee ? { id: employee.id, name: employee.name } : null, open, history, today: todayStr() };
}));

function checkPosition(req, site) {
  const lat = Number(req.body.lat), lng = Number(req.body.lng), acc = Number(req.body.accuracy) || 0;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) fail(400, 'location is required');
  if (site.lat == null || site.lng == null || !site.radius) fail(400, 'site_not_set');
  const dist = Math.round(distance(lat, lng, site.lat, site.lng));
  const reject = (reason) => {
    run('INSERT INTO attendance_rejects(user_id,site_name,lat,lng,dist,acc,reason) VALUES(?,?,?,?,?,?,?)', req.user.id, site.name, lat, lng, dist, acc, reason);
    const e = new Error(reason); e.status = 400; e.extra = { dist, radius: site.radius, acc }; throw e;
  };
  // A very rough fix (e.g. 1 km accuracy) cannot prove the person is on site.
  if (acc > Math.max(150, site.radius * 1.5)) reject('low_accuracy');
  if (dist > site.radius) reject('outside_site');
  return { lat, lng, dist, acc };
}

r.post('/attendance/check-in', (req, res, next) => h(() => {
  const { sites, employee } = allowedSites(req.user);
  const site = sites.find(s => s.type === req.body.site_type && s.ref === String(req.body.site_ref)) || (sites.length === 1 ? sites[0] : null);
  if (!site) fail(400, 'no_site');
  if (get('SELECT id FROM attendance WHERE user_id = ? AND check_out IS NULL', req.user.id)) fail(400, 'already_checked_in');
  const ct = clientTime(req);
  const pos = checkPosition(req, site);
  const id = Number(run('INSERT INTO attendance(user_id,employee_id,site_type,site_ref,site_name,date,check_in,in_lat,in_lng,in_dist,in_acc,offline) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    req.user.id, employee?.id ?? null, site.type, site.ref, site.name, ct ? ct.slice(0, 10) : todayStr(), ct || nowLocal(), pos.lat, pos.lng, pos.dist, pos.acc, ct ? 1 : 0).lastInsertRowid);
  return { id, dist: pos.dist, site: site.name };
})(req, res, next));

r.post('/attendance/check-out', h((req) => {
  const open = get('SELECT * FROM attendance WHERE user_id = ? AND check_out IS NULL ORDER BY id DESC LIMIT 1', req.user.id);
  if (!open) fail(400, 'not_checked_in');
  const { sites } = allowedSites(req.user);
  const site = sites.find(s => s.type === open.site_type && s.ref === open.site_ref) || (() => {
    if (open.site_type === 'project') { const p = get('SELECT * FROM projects WHERE id = ?', open.site_ref); return { name: open.site_name, lat: p?.geo_lat, lng: p?.geo_lng, radius: p?.geo_radius }; }
    const g = siteGeo()[open.site_ref] || {}; return { name: open.site_name, ...g };
  })();
  const ct = clientTime(req);
  if (ct && ct < open.check_in) fail(400, 'offline_too_old');
  const pos = checkPosition(req, site);
  run('UPDATE attendance SET check_out = ?, out_lat = ?, out_lng = ?, out_dist = ?, out_acc = ?, offline = MAX(offline, ?) WHERE id = ?', ct || nowLocal(), pos.lat, pos.lng, pos.dist, pos.acc, ct ? 1 : 0, open.id);
  return { ok: true, dist: pos.dist };
}));

// ---- reports (attendance 'w': everyone; managers otherwise see their projects) ----
r.get('/attendance', h((req) => {
  const q = req.query;
  const from = isDate(q.from) ? q.from : todayStr(), to = isDate(q.to) ? q.to : from;
  const full = has(req.user, 'attendance', 'w');
  const managed = all('SELECT id FROM projects WHERE manager_id = ?', req.user.id).map(x => String(x.id));
  if (!full && !managed.length) fail(403, 'forbidden');
  const w = ['a.date BETWEEN ? AND ?'], p = [from, to];
  if (q.site) { const [t, ...ref] = String(q.site).split(':'); w.push('a.site_type = ? AND a.site_ref = ?'); p.push(t, ref.join(':')); }
  if (q.user_id) { w.push('a.user_id = ?'); p.push(q.user_id); }
  let rows = all(`SELECT a.*, u.name AS user_name, e.job_title FROM attendance a LEFT JOIN users u ON u.id = a.user_id LEFT JOIN employees e ON e.id = a.employee_id WHERE ${w.join(' AND ')} ORDER BY a.date DESC, a.check_in DESC`, ...p);
  if (!full) rows = rows.filter(x => x.site_type === 'project' && managed.includes(x.site_ref));
  for (const x of rows) x.hours = x.check_in && x.check_out ? Math.round((new Date(x.check_out.replace(' ', 'T')) - new Date(x.check_in.replace(' ', 'T'))) / 36e5 * 100) / 100 : null;
  const rejects = full ? all(`SELECT r.*, datetime(r.created_at, 'localtime') AS created_at, u.name AS user_name FROM attendance_rejects r LEFT JOIN users u ON u.id = r.user_id WHERE date(r.created_at, 'localtime') BETWEEN ? AND ? ORDER BY r.id DESC LIMIT 200`, from, to) : [];
  // People expected on site who did not check in (only for a single day).
  let absent = [];
  if (from === to && full) {
    const present = new Set(rows.map(x => x.user_id));
    absent = all("SELECT e.id, e.name, e.user_id, e.project_id, e.work_location, p.name AS project_name FROM employees e LEFT JOIN projects p ON p.id = e.project_id WHERE e.status = 'active' AND e.user_id IS NOT NULL")
      .filter(e => !present.has(e.user_id)).map(e => ({ name: e.name, site: e.project_name || e.work_location || '' }));
  }
  return { from, to, rows, rejects, absent };
}));
