// Accounting ledger (all income and expenses), employees, payroll, profit and loss.
import { Router } from 'express';
import { all, get, run, tx, audit } from '../db.js';
import { can, has, canSeeProject } from '../auth.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';
import { needsApproval, requestApproval } from './contracts.js';
import { payrollDeductions, recordAdvanceDeductions, releaseAdvanceDeductions } from './hr.js';

import { applyCurrency } from './extras.js';
export const r = Router();
const TF = ['kind', 'date', 'amount', 'category', 'description', 'party', 'reference', 'project_id', 'wbs_id', 'equipment_id'];

// Who may write a ledger row: accounting writers anywhere; project writers on their project; fleet writers on machines.
const mayWrite = (user, d) => has(user, 'accounting', 'w') ||
  (d.project_id && has(user, 'projects', 'w') && canSeeProject(user, d.project_id)) ||
  (d.equipment_id && !d.project_id && has(user, 'equipment', 'w'));
const mayRead = (user, q) => has(user, 'accounting') ||
  (q.project_id && has(user, 'projects') && canSeeProject(user, q.project_id)) ||
  (q.equipment_id && has(user, 'equipment'));

r.get('/transactions', h((req) => {
  const q = req.query;
  if (!mayRead(req.user, q)) fail(403, 'forbidden');
  const w = [], p = [];
  if (q.kind) { w.push('t.kind = ?'); p.push(q.kind); }
  if (q.project_id) { w.push('t.project_id = ?'); p.push(q.project_id); }
  if (q.equipment_id) { w.push('t.equipment_id = ?'); p.push(q.equipment_id); }
  if (q.scope === 'general') w.push('t.project_id IS NULL AND t.equipment_id IS NULL');
  if (q.category) { w.push('t.category = ?'); p.push(q.category); }
  if (q.from) { w.push('t.date >= ?'); p.push(q.from); }
  if (q.to) { w.push('t.date <= ?'); p.push(q.to); }
  if (q.q) { w.push('(t.description LIKE ? OR t.party LIKE ? OR t.reference LIKE ?)'); p.push(`%${q.q}%`, `%${q.q}%`, `%${q.q}%`); }
  return all(`SELECT t.*, pr.name AS project_name, e.code AS equipment_code, wb.name AS wbs_name, u.name AS user_name
    FROM transactions t LEFT JOIN projects pr ON pr.id = t.project_id LEFT JOIN equipment e ON e.id = t.equipment_id
    LEFT JOIN wbs_items wb ON wb.id = t.wbs_id LEFT JOIN users u ON u.id = t.created_by
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY t.date DESC, t.id DESC LIMIT ${Math.min(Number(q.limit) || 1000, 5000)}`, ...p);
}));

r.post('/transactions', h((req) => {
  const d = pick(req.body, TF);
  if (!['income', 'expense'].includes(d.kind)) fail(400, 'invalid kind');
  if (!isDate(d.date) || !(Number(d.amount) > 0)) fail(400, 'date and a positive amount are required');
  if (!mayWrite(req.user, d)) fail(403, 'forbidden');
  applyCurrency(d, req.body); d.created_by = req.user.id; d.source = 'manual';
  if (needsApproval(req.user, d)) return { pending: true, request_id: requestApproval(req.user, d) };
  const [s, p] = insertSql('transactions', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  audit(req.user.id, 'create', 'transaction', id, `${d.kind} ${d.amount}`);
  return { id };
}));
r.put('/transactions/:id', h((req) => {
  const t = get('SELECT * FROM transactions WHERE id = ?', req.params.id);
  if (!t) fail(404, 'not found');
  if (!mayWrite(req.user, t)) fail(403, 'forbidden');
  const d = pick(req.body, TF);
  if (d.amount !== undefined && !(Number(d.amount) > 0)) fail(400, 'invalid amount');
  if (d.amount !== undefined || req.body.currency) { if (d.amount === undefined) d.amount = t.orig_amount ?? t.amount; applyCurrency(d, req.body); }
  if (Object.keys(d).length) { const [s, p] = updateSql('transactions', d, t.id); run(s, ...p); }
  audit(req.user.id, 'update', 'transaction', t.id);
  return { ok: true };
}));
r.delete('/transactions/:id', h((req) => {
  const t = get('SELECT * FROM transactions WHERE id = ?', req.params.id);
  if (!t) fail(404, 'not found');
  if (!mayWrite(req.user, t)) fail(403, 'forbidden');
  if (t.source === 'payroll') fail(400, 'reopen the payroll run instead');
  if (t.source === 'claim') fail(400, 'tx_from_claim');
  if (t.source === 'subclaim') fail(400, 'tx_from_subclaim');
  run('UPDATE maintenance SET transaction_id = NULL, cost = 0 WHERE transaction_id = ?', t.id);
  run('DELETE FROM transactions WHERE id = ?', t.id);
  audit(req.user.id, 'delete', 'transaction', t.id, `${t.kind} ${t.amount}`);
  return { ok: true };
}));

// Profit and loss for a year: totals, by month, by category, by project and by machine.
r.get('/pnl', can('accounting'), h((req) => {
  const y = String(Number(req.query.year) || new Date().getFullYear());
  const from = `${y}-01-01`, to = `${y}-12-31`;
  const tot = get(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income, COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense FROM transactions WHERE date BETWEEN ? AND ?`, from, to);
  const seg = (where) => get(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income, COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense FROM transactions WHERE date BETWEEN ? AND ? AND ${where}`, from, to);
  return {
    year: Number(y), ...tot, profit: tot.income - tot.expense,
    segments: { projects: seg('project_id IS NOT NULL'), equipment: seg('project_id IS NULL AND equipment_id IS NOT NULL'), general: seg('project_id IS NULL AND equipment_id IS NULL') },
    monthly: all(`SELECT substr(date,6,2) m, SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) expense FROM transactions WHERE date BETWEEN ? AND ? GROUP BY m ORDER BY m`, from, to),
    by_category: all(`SELECT kind, COALESCE(category,'—') category, SUM(amount) total FROM transactions WHERE date BETWEEN ? AND ? GROUP BY kind, category ORDER BY total DESC`, from, to),
    by_project: all(`SELECT p.id, p.name, SUM(CASE WHEN t.kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN t.kind='expense' THEN amount ELSE 0 END) expense FROM transactions t JOIN projects p ON p.id = t.project_id WHERE date BETWEEN ? AND ? GROUP BY p.id ORDER BY income DESC`, from, to),
    by_equipment: all(`SELECT e.id, e.code, e.name, SUM(CASE WHEN t.kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN t.kind='expense' THEN amount ELSE 0 END) expense FROM transactions t JOIN equipment e ON e.id = t.equipment_id WHERE date BETWEEN ? AND ? GROUP BY e.id ORDER BY expense DESC`, from, to),
    years: all(`SELECT DISTINCT substr(date,1,4) y FROM transactions ORDER BY y DESC`).map(x => Number(x.y)),
  };
}));

// ---- employees ----
const EF = ['name', 'job_title', 'department', 'phone', 'email', 'base_salary', 'allowances', 'hire_date', 'status', 'project_id', 'work_location', 'national_id', 'notes', 'user_id', 'annual_leave_days'];
r.get('/employees', can('payroll'), h(() => all('SELECT e.*, p.name AS project_name FROM employees e LEFT JOIN projects p ON p.id = e.project_id ORDER BY e.name')));
r.post('/employees', can('payroll', 'w'), h((req) => {
  const d = pick(req.body, EF);
  if (!d.name) fail(400, 'name required');
  const [s, p] = insertSql('employees', d);
  return { id: Number(run(s, ...p).lastInsertRowid) };
}));
r.put('/employees/:id', can('payroll', 'w'), h((req) => {
  const d = pick(req.body, EF);
  if (Object.keys(d).length) { const [s, p] = updateSql('employees', d, req.params.id); run(s, ...p); }
  return { ok: true };
}));
r.delete('/employees/:id', can('payroll', 'w'), h((req) => { run('DELETE FROM employees WHERE id = ?', req.params.id); return { ok: true }; }));

// ---- payroll ----
r.get('/payroll', can('payroll'), h(() => all('SELECT r.*, (SELECT COUNT(*) FROM payroll_lines WHERE run_id = r.id) n FROM payroll_runs r ORDER BY period DESC')));
r.post('/payroll', can('payroll', 'w'), h((req) => {
  const period = String(req.body.period || '');
  if (!/^\d{4}-\d\d$/.test(period)) fail(400, 'period must be YYYY-MM');
  if (get('SELECT id FROM payroll_runs WHERE period = ?', period)) fail(400, 'a payroll run for this month already exists');
  const id = tx(() => {
    const id = Number(run('INSERT INTO payroll_runs(period,created_by) VALUES(?,?)', period, req.user.id).lastInsertRowid);
    let total = 0;
    // Advance instalments and unpaid-leave days are deducted automatically.
    for (const e of all("SELECT * FROM employees WHERE status = 'active' ORDER BY name")) {
      const dd = payrollDeductions(e, period), ded = dd.adv + dd.leave;
      const net = (e.base_salary || 0) + (e.allowances || 0) - ded;
      total += net;
      const lid = Number(run('INSERT INTO payroll_lines(run_id,employee_id,employee_name,base,allowances,deductions,adv_ded,leave_ded,leave_days,net) VALUES(?,?,?,?,?,?,?,?,?,?)',
        id, e.id, e.name, e.base_salary || 0, e.allowances || 0, ded, dd.adv, dd.leave, dd.unpaidDays, net).lastInsertRowid);
      recordAdvanceDeductions(id, lid, dd.advances);
    }
    run('UPDATE payroll_runs SET total = ? WHERE id = ?', total, id);
    return id;
  });
  return { id };
}));
r.get('/payroll/:id', can('payroll'), h((req) => {
  const run_ = get('SELECT * FROM payroll_runs WHERE id = ?', req.params.id);
  if (!run_) fail(404, 'not found');
  run_.lines = all('SELECT l.*, e.job_title, e.department FROM payroll_lines l LEFT JOIN employees e ON e.id = l.employee_id WHERE run_id = ? ORDER BY employee_name', run_.id);
  return run_;
}));
r.put('/payroll-lines/:id', can('payroll', 'w'), h((req) => {
  const l = get('SELECT l.*, r.status FROM payroll_lines l JOIN payroll_runs r ON r.id = l.run_id WHERE l.id = ?', req.params.id);
  if (!l) fail(404, 'not found');
  if (l.status === 'posted') fail(400, 'run is posted');
  const d = { ...l, ...pick(req.body, ['base', 'allowances', 'overtime', 'deductions']) };
  const net = Number(d.base) + Number(d.allowances) + Number(d.overtime) - Number(d.deductions);
  run('UPDATE payroll_lines SET base=?, allowances=?, overtime=?, deductions=?, net=? WHERE id = ?', d.base, d.allowances, d.overtime, d.deductions, net, l.id);
  run('UPDATE payroll_runs SET total = (SELECT COALESCE(SUM(net),0) FROM payroll_lines WHERE run_id = ?) WHERE id = ?', l.run_id, l.run_id);
  return { ok: true, net };
}));
// Posting writes one salaries expense to the ledger; reopening removes it.
r.post('/payroll/:id/post', can('payroll', 'w'), h((req) => {
  const pr = get('SELECT * FROM payroll_runs WHERE id = ?', req.params.id);
  if (!pr) fail(404, 'not found');
  tx(() => {
    if (req.body.reopen) {
      if (pr.transaction_id) run('DELETE FROM transactions WHERE id = ?', pr.transaction_id);
      run("UPDATE payroll_runs SET status = 'draft', transaction_id = NULL WHERE id = ?", pr.id);
    } else if (pr.status !== 'posted') {
      const [y, m] = pr.period.split('-').map(Number);
      const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
      const tid = Number(run(`INSERT INTO transactions(kind,date,amount,category,description,source,created_by) VALUES('expense',?,?,?,?,'payroll',?)`, last, pr.total, 'رواتب', `رواتب شهر ${pr.period}`, req.user.id).lastInsertRowid);
      run("UPDATE payroll_runs SET status = 'posted', transaction_id = ? WHERE id = ?", tid, pr.id);
    }
  });
  audit(req.user.id, req.body.reopen ? 'reopen' : 'post', 'payroll', pr.id, pr.period);
  return { ok: true };
}));
r.delete('/payroll/:id', can('payroll', 'w'), h((req) => {
  const pr = get('SELECT * FROM payroll_runs WHERE id = ?', req.params.id);
  if (pr?.status === 'posted') fail(400, 'reopen the run before deleting it');
  tx(() => { releaseAdvanceDeductions(req.params.id); run('DELETE FROM payroll_runs WHERE id = ?', req.params.id); });
  return { ok: true };
}));
