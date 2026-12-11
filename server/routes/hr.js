// HR: leave requests (with balances) and salary advances repaid in monthly instalments.
// Payroll uses both: unpaid leave days and advance instalments are deducted automatically when a run is created.
import { Router } from 'express';
import { all, get, run, tx, audit, rolePerms } from '../db.js';
import { can, has } from '../auth.js';
import { todayStr } from '../calc.js';
import { notify } from '../notify.js';
import { h, fail, isDate } from '../util.js';

export const r = Router();
const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00Z') - new Date(a + 'T00:00:00Z')) / 864e5) + 1;
const deciders = () => {
  const roles = Object.entries(rolePerms()).filter(([, p]) => p.payroll === 'w' || p.approvals === 'w').map(([k]) => k);
  return roles.length ? all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map((u) => u.id) : [];
};
const mayDecide = (u) => has(u, 'payroll', 'w') || has(u, 'approvals', 'w');
const myEmployee = (u) => get("SELECT * FROM employees WHERE user_id = ? AND status = 'active'", u.id);

// Annual leave balance for a year: entitlement minus approved annual-leave days that year.
export function leaveBalance(empId, year = todayStr().slice(0, 4)) {
  const e = get('SELECT annual_leave_days FROM employees WHERE id = ?', empId);
  const used = get("SELECT COALESCE(SUM(days),0) d FROM leaves WHERE employee_id = ? AND type = 'annual' AND status = 'approved' AND substr(start_date,1,4) = ?", empId, String(year)).d;
  const ent = e?.annual_leave_days ?? 30;
  return { entitlement: ent, used, remaining: ent - used };
}

// ---------- leaves ----------
r.get('/leaves', h((req) => {
  const full = has(req.user, 'payroll') || mayDecide(req.user);
  const emp = myEmployee(req.user);
  if (!full && !emp) return [];
  const q = req.query, w = [], p = [];
  if (!full) { w.push('l.employee_id = ?'); p.push(emp.id); }
  if (q.status) { w.push('l.status = ?'); p.push(q.status); }
  if (q.employee_id) { w.push('l.employee_id = ?'); p.push(q.employee_id); }
  return all(`SELECT l.*, e.name AS employee_name, e.job_title, d.name AS decider FROM leaves l JOIN employees e ON e.id = l.employee_id LEFT JOIN users d ON d.id = l.decided_by
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY l.start_date DESC LIMIT 500`, ...p);
}));
r.get('/leaves/mine', h((req) => {
  const emp = myEmployee(req.user);
  if (!emp) return { employee: null, leaves: [], advances: [] };
  return { employee: { id: emp.id, name: emp.name }, balance: leaveBalance(emp.id),
    leaves: all('SELECT * FROM leaves WHERE employee_id = ? ORDER BY start_date DESC LIMIT 50', emp.id),
    advances: all('SELECT * FROM advances WHERE employee_id = ? ORDER BY date DESC', emp.id).map(advState) };
}));
// HR can file a leave for anyone; staff with an account can request their own.
r.post('/leaves', h((req) => {
  const b = req.body;
  let empId = Number(b.employee_id);
  const hr = has(req.user, 'payroll', 'w');
  if (!hr || !empId) { const emp = myEmployee(req.user); if (!emp) fail(400, 'no_employee_record'); empId = emp.id; }
  if (!isDate(b.start_date) || !isDate(b.end_date) || b.end_date < b.start_date) fail(400, 'invalid dates');
  const type = ['annual', 'sick', 'unpaid', 'other'].includes(b.type) ? b.type : 'annual';
  const days = Number(b.days) > 0 ? Number(b.days) : dayDiff(b.start_date, b.end_date);
  if (get("SELECT id FROM leaves WHERE employee_id = ? AND status != 'rejected' AND start_date <= ? AND end_date >= ?", empId, b.end_date, b.start_date)) fail(400, 'leave_overlap');
  const auto = hr && b.approve;
  const id = Number(run('INSERT INTO leaves(employee_id,type,start_date,end_date,days,reason,status,requested_by,decided_by,decided_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    empId, type, b.start_date, b.end_date, days, b.reason || null, auto ? 'approved' : 'pending', req.user.id, auto ? req.user.id : null, auto ? todayStr() : null).lastInsertRowid);
  if (!auto) { const e = get('SELECT name FROM employees WHERE id = ?', empId); notify(deciders().filter((x) => x !== req.user.id), `طلب إجازة: ${e.name}`, `${b.start_date} → ${b.end_date} (${days} يوم)`, 'approvals'); }
  audit(req.user.id, 'create', 'leave', id);
  return { id };
}));
r.post('/leaves/:id/decision', h((req) => {
  if (!mayDecide(req.user)) fail(403, 'forbidden');
  const l = get('SELECT l.*, e.user_id, e.name FROM leaves l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?', req.params.id);
  if (!l) fail(404, 'not found');
  if (l.status !== 'pending') fail(400, 'already decided');
  const ok = req.body.decision === 'approve';
  run("UPDATE leaves SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ?", ok ? 'approved' : 'rejected', req.user.id, todayStr(), req.body.note || null, l.id);
  if (l.user_id) notify([l.user_id], ok ? 'تمت الموافقة على إجازتك' : 'رُفض طلب الإجازة', `${l.start_date} → ${l.end_date}${req.body.note ? ' — ' + req.body.note : ''}`, 'attendance');
  return { ok: true };
}));
r.delete('/leaves/:id', h((req) => {
  const l = get('SELECT l.*, e.user_id FROM leaves l JOIN employees e ON e.id = l.employee_id WHERE l.id = ?', req.params.id);
  if (!l) fail(404, 'not found');
  if (!(has(req.user, 'payroll', 'w') || (l.user_id === req.user.id && l.status === 'pending'))) fail(403, 'forbidden');
  run('DELETE FROM leaves WHERE id = ?', l.id); return { ok: true };
}));

// ---------- salary advances ----------
function advState(a) {
  const repaid = get('SELECT COALESCE(SUM(amount),0) s FROM advance_deductions WHERE advance_id = ?', a.id).s;
  return { ...a, repaid, remaining: Math.max(0, a.amount - repaid) };
}
r.get('/advances', can('payroll'), h(() => all('SELECT a.*, e.name AS employee_name FROM advances a JOIN employees e ON e.id = a.employee_id ORDER BY a.date DESC').map(advState)));
// The advance is paid out as a ledger expense; payroll deducts the instalments back.
r.post('/advances', can('payroll', 'w'), h((req) => {
  const b = req.body, amount = Number(b.amount), n = Math.max(1, Math.round(Number(b.installments) || 1));
  const e = get('SELECT * FROM employees WHERE id = ?', b.employee_id);
  if (!e) fail(400, 'choose an employee');
  if (!(amount > 0)) fail(400, 'invalid amount');
  const date = isDate(b.date) ? b.date : todayStr();
  const start = /^\d{4}-\d\d$/.test(b.start_period || '') ? b.start_period : (() => { const d = new Date(date + 'T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); })();
  return tx(() => {
    const tid = Number(run("INSERT INTO transactions(kind,date,amount,category,description,party,project_id,source,created_by) VALUES('expense',?,?,?,?,?,?,'advance',?)",
      date, amount, 'رواتب', `سلفة للموظف ${e.name}`, e.name, e.project_id, req.user.id).lastInsertRowid);
    const id = Number(run('INSERT INTO advances(employee_id,date,amount,installments,monthly_amount,start_period,reason,status,transaction_id,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
      e.id, date, amount, n, Math.ceil(amount / n), start, b.reason || null, 'active', tid, req.user.id).lastInsertRowid);
    audit(req.user.id, 'create', 'advance', id, String(amount));
    return { id };
  });
}));
r.delete('/advances/:id', can('payroll', 'w'), h((req) => {
  const a = get('SELECT * FROM advances WHERE id = ?', req.params.id);
  if (!a) fail(404, 'not found');
  if (get('SELECT id FROM advance_deductions WHERE advance_id = ?', a.id)) fail(400, 'advance_has_deductions');
  tx(() => { if (a.transaction_id) run('DELETE FROM transactions WHERE id = ?', a.transaction_id); run('DELETE FROM advances WHERE id = ?', a.id); });
  return { ok: true };
}));

// ---------- payroll hooks ----------
// Deductions for one employee in a month: advance instalments due, and unpaid-leave days (base / 30 per day).
export function payrollDeductions(emp, period) {
  const out = { advances: [], adv: 0, unpaidDays: 0, leave: 0 };
  for (const a of all("SELECT * FROM advances WHERE employee_id = ? AND status = 'active' AND start_period <= ?", emp.id, period).map(advState)) {
    const x = Math.min(a.monthly_amount, a.remaining);
    if (x > 0) { out.advances.push({ id: a.id, amount: x }); out.adv += x; }
  }
  const [y, m] = period.split('-').map(Number);
  const first = `${period}-01`, last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
  for (const l of all("SELECT * FROM leaves WHERE employee_id = ? AND type = 'unpaid' AND status = 'approved' AND start_date <= ? AND end_date >= ?", emp.id, last, first)) {
    const s = l.start_date > first ? l.start_date : first, e = l.end_date < last ? l.end_date : last;
    out.unpaidDays += dayDiff(s, e);
  }
  out.leave = Math.round(((emp.base_salary || 0) / 30) * out.unpaidDays);
  return out;
}
export function recordAdvanceDeductions(runId, lineId, list) {
  for (const a of list) run('INSERT INTO advance_deductions(advance_id,run_id,line_id,amount) VALUES(?,?,?,?)', a.id, runId, lineId, a.amount);
  for (const a of list) { const s = advState(get('SELECT * FROM advances WHERE id = ?', a.id)); if (s.remaining <= 0) run("UPDATE advances SET status = 'settled' WHERE id = ?", a.id); }
}
export function releaseAdvanceDeductions(runId) {
  const ids = all('SELECT DISTINCT advance_id FROM advance_deductions WHERE run_id = ?', runId).map((x) => x.advance_id);
  run('DELETE FROM advance_deductions WHERE run_id = ?', runId);
  for (const id of ids) run("UPDATE advances SET status = 'active' WHERE id = ?", id);
}
