// Site daily reports (with photos), review, aggregated daily and weekly reports, dashboard.
import { Router } from 'express';
import { lowStock } from './procurement.js';
import { expiringDocs } from './documents.js';
import { projectWarnings, warnSettings } from '../warnings.js';
import { all, get, run, audit } from '../db.js';
import { can, has, canSeeProject } from '../auth.js';
import { projectCalc, todayStr } from '../calc.js';
import { notify, usersWithRole } from '../notify.js';
import { upload } from './core.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';

export const r = Router();
const RF = ['project_id', 'date', 'weather', 'manpower', 'equipment_used', 'work_done', 'plan_tomorrow', 'issues', 'safety'];

const visible = (req) => (row) => canSeeProject(req.user, row.project_id) && (has(req.user, 'reports', 'r'));
const withPhotos = (rows) => { for (const x of rows) x.photos = all('SELECT id, filename, caption FROM report_photos WHERE report_id = ?', x.id); return rows; };

r.get('/daily-reports', can('reports'), h((req) => {
  const q = req.query, w = [], p = [];
  if (q.project_id) { w.push('d.project_id = ?'); p.push(q.project_id); }
  if (q.from) { w.push('d.date >= ?'); p.push(q.from); }
  if (q.to) { w.push('d.date <= ?'); p.push(q.to); }
  if (q.status) { w.push('d.status = ?'); p.push(q.status); }
  const rows = all(`SELECT d.*, p.name AS project_name, u.name AS user_name, rv.name AS reviewer_name FROM daily_reports d
    LEFT JOIN projects p ON p.id = d.project_id LEFT JOIN users u ON u.id = d.user_id LEFT JOIN users rv ON rv.id = d.reviewed_by
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY d.date DESC, d.id DESC LIMIT 500`, ...p).filter(visible(req));
  return withPhotos(rows);
}));

r.post('/daily-reports', can('reports', 'w'), upload.array('photos', 12), h((req) => {
  const d = pick(req.body, RF);
  if (!d.project_id || !isDate(d.date)) fail(400, 'project and date are required');
  if (!canSeeProject(req.user, d.project_id)) fail(403, 'forbidden');
  d.user_id = req.user.id;
  const [s, p] = insertSql('daily_reports', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  for (const f of req.files || []) run('INSERT INTO report_photos(report_id,filename,caption) VALUES(?,?,?)', id, f.filename, null);
  const pr = get('SELECT name, manager_id FROM projects WHERE id = ?', d.project_id);
  notify([pr?.manager_id, ...usersWithRole('admin')].filter(x => x && x !== req.user.id),
    `تقرير يومي جديد: ${pr?.name} (${d.date})`, `${req.user.name}${d.issues ? ' — مشاكل: ' + String(d.issues).slice(0, 140) : ''}`, `daily/${id}`, { email: !!d.issues });
  return { id };
}));

r.get('/daily-reports/:id', can('reports'), h((req) => {
  const d = get(`SELECT d.*, p.name AS project_name, u.name AS user_name, rv.name AS reviewer_name FROM daily_reports d LEFT JOIN projects p ON p.id = d.project_id
    LEFT JOIN users u ON u.id = d.user_id LEFT JOIN users rv ON rv.id = d.reviewed_by WHERE d.id = ?`, req.params.id);
  if (!d || !canSeeProject(req.user, d.project_id)) fail(404, 'not found');
  return withPhotos([d])[0];
}));

r.put('/daily-reports/:id', can('reports', 'w'), h((req) => {
  const d = get('SELECT * FROM daily_reports WHERE id = ?', req.params.id);
  if (!d) fail(404, 'not found');
  const reviewer = has(req.user, 'projects', 'w');
  if (req.body.status) {
    if (!reviewer) fail(403, 'only managers review reports');
    run('UPDATE daily_reports SET status = ?, review_note = ?, reviewed_by = ?, reviewed_at = datetime(\'now\') WHERE id = ?', req.body.status, req.body.review_note || null, req.user.id, d.id);
    notify([d.user_id], req.body.status === 'approved' ? `تم اعتماد تقريرك ليوم ${d.date}` : `تقريرك ليوم ${d.date} أُعيد للتعديل`, req.body.review_note || '', `daily/${d.id}`);
    return { ok: true };
  }
  if (d.user_id !== req.user.id && !reviewer) fail(403, 'forbidden');
  const u = pick(req.body, RF);
  if (d.status === 'returned') u.status = 'submitted';
  if (Object.keys(u).length) { const [s, p] = updateSql('daily_reports', u, d.id); run(s, ...p); }
  return { ok: true };
}));
r.post('/daily-reports/:id/photos', can('reports', 'w'), upload.array('photos', 12), h((req) => {
  const d = get('SELECT * FROM daily_reports WHERE id = ?', req.params.id);
  if (!d || (d.user_id !== req.user.id && !has(req.user, 'projects', 'w'))) fail(403, 'forbidden');
  for (const f of req.files || []) run('INSERT INTO report_photos(report_id,filename) VALUES(?,?)', d.id, f.filename);
  return { ok: true };
}));
r.delete('/daily-reports/:id', can('reports', 'w'), h((req) => {
  const d = get('SELECT * FROM daily_reports WHERE id = ?', req.params.id);
  if (!d) fail(404, 'not found');
  if (d.user_id !== req.user.id && !has(req.user, 'projects', 'w')) fail(403, 'forbidden');
  run('DELETE FROM daily_reports WHERE id = ?', d.id);
  return { ok: true };
}));

// Consolidated report across all (visible) projects for a date range: one day or a week.
r.get('/consolidated', can('reports'), h((req) => {
  const from = isDate(req.query.from) ? req.query.from : todayStr();
  const to = isDate(req.query.to) ? req.query.to : from;
  const reports = withPhotos(all(`SELECT d.*, u.name AS user_name FROM daily_reports d LEFT JOIN users u ON u.id = d.user_id
    WHERE d.date BETWEEN ? AND ? ORDER BY d.date, d.id`, from, to).filter(visible(req)));
  const projects = all("SELECT * FROM projects WHERE status IN ('active','planning','on_hold') OR id IN (SELECT project_id FROM daily_reports WHERE date BETWEEN ? AND ?) ORDER BY name", from, to)
    .filter(p => canSeeProject(req.user, p.id))
    .map(p => {
      const c = projectCalc(p.id, to).total;
      const rs = reports.filter(x => x.project_id === p.id);
      const spend = get(`SELECT COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense, COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income FROM transactions WHERE project_id = ? AND date BETWEEN ? AND ?`, p.id, from, to);
      return { id: p.id, name: p.name, code: p.code, status: p.status, planned: c.planned, actual: c.actual, ...spend, reports: rs,
        manpower: rs.reduce((a, x) => a + (Number(x.manpower) || 0), 0), issues: rs.filter(x => x.issues).map(x => ({ date: x.date, text: x.issues, by: x.user_name })) };
    });
  const equipment = has(req.user, 'equipment') ? all(`SELECT status, COUNT(*) n FROM equipment GROUP BY status`) : [];
  return { from, to, projects, equipment, missing: projects.filter(p => p.status === 'active' && !p.reports.length).map(p => p.name) };
}));

// ---- dashboard ----
r.get('/dashboard', h((req) => {
  const u = req.user, t = todayStr(), y = t.slice(0, 4);
  const out = { today: t, cards: {}, alerts: [] };
  if (has(u, 'projects')) {
    const ps = all('SELECT * FROM projects ORDER BY id DESC').filter(p => canSeeProject(u, p.id));
    const ws = warnSettings();
    out.projects = ps.map(p => { const cc = projectCalc(p.id), c = cc.total, w = projectWarnings(p.id, cc, ws); return { id: p.id, name: p.name, status: p.status, type: p.type, planned: c.planned, actual: c.actual, profit: c.profit, contract_value: p.contract_value, end_date: p.end_date, level: w.level, warnings: w.warnings }; });
    out.cards.active_projects = ps.filter(p => p.status === 'active').length;
    out.cards.projects = ps.length;
    out.cards.contracts = ps.filter(p => p.status !== 'completed').reduce((a, p) => a + (p.contract_value || 0), 0);
    // Early warnings: the most serious one per project first.
    for (const p of out.projects) for (const w of [...p.warnings].sort((a, b) => (b.level === 'crit') - (a.level === 'crit')).slice(0, 2))
      out.alerts.push({ type: 'w_' + w.type, level: w.level, text: p.name, w, link: `projects/${p.id}` });
  }
  if (has(u, 'accounting')) {
    const m = (from, to) => get(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income, COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense FROM transactions WHERE date BETWEEN ? AND ?`, from, to);
    const yr = m(`${y}-01-01`, `${y}-12-31`), mo = m(t.slice(0, 7) + '-01', t.slice(0, 7) + '-31');
    Object.assign(out.cards, { year_income: yr.income, year_expense: yr.expense, year_profit: yr.income - yr.expense, month_income: mo.income, month_expense: mo.expense });
    out.monthly = all(`SELECT substr(date,6,2) m, SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) expense FROM transactions WHERE date BETWEEN ? AND ? GROUP BY m ORDER BY m`, `${y}-01-01`, `${y}-12-31`);
    out.expense_mix = all(`SELECT COALESCE(category,'—') category, SUM(amount) total FROM transactions WHERE kind='expense' AND date BETWEEN ? AND ? GROUP BY category ORDER BY total DESC LIMIT 8`, `${y}-01-01`, `${y}-12-31`);
  }
  if (has(u, 'equipment')) {
    const eq = all('SELECT id, code, name, status, next_service_date, meter_hours, next_service_hours FROM equipment');
    out.fleet = all('SELECT status, COUNT(*) n FROM equipment GROUP BY status');
    out.cards.equipment = eq.length;
    out.cards.equipment_working = eq.filter(e => e.status === 'working').length;
    const soon = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    for (const e of eq) {
      if ((e.next_service_date && e.next_service_date <= soon) || (e.next_service_hours && e.meter_hours >= e.next_service_hours))
        out.alerts.push({ type: e.next_service_date && e.next_service_date < t ? 'service_overdue' : 'service', text: `${e.code} ${e.name}`, value: e.next_service_date, link: `equipment/${e.id}` });
      if (e.status === 'broken') out.alerts.push({ type: 'broken', text: `${e.code} ${e.name}`, link: `equipment/${e.id}` });
    }
  }
  if (has(u, 'reports')) {
    const rs = all('SELECT d.id, d.project_id, d.status, d.issues, d.date, p.name project_name FROM daily_reports d LEFT JOIN projects p ON p.id = d.project_id WHERE d.date >= ?', new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)).filter(x => canSeeProject(u, x.project_id));
    out.cards.reports_today = rs.filter(x => x.date === t).length;
    out.cards.reports_pending = rs.filter(x => x.status === 'submitted').length;
    for (const x of rs.filter(x => x.issues && x.status === 'submitted').slice(0, 5)) out.alerts.push({ type: 'issue', text: `${x.project_name}: ${x.issues.slice(0, 80)}`, link: `daily/${x.id}` });
  }
  if (has(u, 'contracts')) {
    const cl = all("SELECT c.id, c.number, c.due_date, c.status, c.net, c.approved_amount, c.project_id, p.name project_name, (SELECT COALESCE(SUM(amount),0) FROM claim_payments WHERE claim_id = c.id) paid FROM claims c JOIN projects p ON p.id = c.project_id WHERE c.status IN ('submitted','approved','partial')").filter(x => canSeeProject(u, x.project_id));
    const open = cl.map(x => ({ ...x, bal: (x.approved_amount ?? x.net) - x.paid })).filter(x => x.bal > 0);
    out.cards.receivable = open.reduce((a, x) => a + x.bal, 0);
    for (const x of open.filter(x => x.due_date && x.due_date < t)) out.alerts.push({ type: 'claim_overdue', text: `${x.project_name} - #${x.number}`, value: x.due_date, link: `claims/${x.id}` });
  }
  for (const d of expiringDocs(u, 30).slice(0, 8)) out.alerts.push({ type: d.expiry_status === 'expired' ? 'doc_expired' : 'doc_expiring', text: `${d.title || d.kind}${d.owner_name ? ' - ' + d.owner_name : ''}`, value: d.expiry_date, link: 'documents' });
  if (has(u, 'equipment')) for (const f of all("SELECT f.date, f.rate, e.code, e.name FROM fuel_logs f JOIN equipment e ON e.id = f.equipment_id WHERE f.flag IS NOT NULL AND f.date >= date('now','-7 days') ORDER BY f.date DESC LIMIT 5"))
    out.alerts.push({ type: 'fuel_abnormal', text: `${f.code} ${f.name}`, value: f.date, link: 'equipment/fuel' });
  if (has(u, 'procurement')) for (const x of lowStock(u).slice(0, 8)) out.alerts.push({ type: 'low_stock', text: `${x.name} - ${x.site_name}`, value: `${x.qty} / ${x.min_qty} ${x.unit || ''}`, link: 'procurement/stock' });
  if (has(u, 'approvals', 'w')) { const n = get("SELECT (SELECT COUNT(*) FROM expense_requests WHERE status = 'pending') + (SELECT COUNT(*) FROM purchase_requests WHERE status = 'pending') n").n; if (n) out.alerts.unshift({ type: 'approvals', text: String(n), link: 'approvals' }); }
  if (has(u, 'notices')) out.notices = all('SELECT id, title, priority, created_at, project_id FROM notices ORDER BY id DESC LIMIT 5').filter(n => !n.project_id || canSeeProject(u, n.project_id));
  return out;
}));
