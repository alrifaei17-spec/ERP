// Contracts: progress claims (مستخلصات) with payment tracking, change orders, and the expense approval workflow.
import { Router } from 'express';
import { all, get, run, tx, audit, getSetting, setSetting, rolePerms } from '../db.js';
import { can, has, canSeeProject } from '../auth.js';
import { projectCalc, todayStr } from '../calc.js';
import { notify } from '../notify.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';

export const r = Router();
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + Number(n || 0)); return d.toISOString().slice(0, 10); };
const mustSee = (req, pid) => { if (!canSeeProject(req.user, pid)) fail(403, 'forbidden'); };
const project = (pid) => get('SELECT * FROM projects WHERE id = ?', pid) || fail(404, 'project not found');

// Contract value after approved change orders.
export function contractTotals(pid) {
  const p = project(pid);
  const co = get("SELECT COALESCE(SUM(amount),0) a, COALESCE(SUM(days),0) d, COUNT(*) n FROM change_orders WHERE project_id = ? AND status = 'approved'", pid);
  const cl = all("SELECT * FROM claims WHERE project_id = ? AND status != 'draft' AND status != 'rejected'", pid).map(enrichClaim);
  const original = Number(p.contract_value) || 0;
  return {
    original, change_orders: co.a, co_days: co.d, co_count: co.n, adjusted: original + co.a,
    billed_gross: cl.reduce((a, c) => a + c.gross, 0), billed_net: cl.reduce((a, c) => a + c.payable, 0),
    collected: cl.reduce((a, c) => a + c.paid, 0), outstanding: cl.reduce((a, c) => a + c.balance, 0),
    overdue: cl.filter((c) => c.overdue).reduce((a, c) => a + c.balance, 0),
    retention_held: cl.reduce((a, c) => a + c.retention, 0), advance_recovered: cl.reduce((a, c) => a + c.advance, 0),
  };
}

function enrichClaim(c) {
  const paid = get('SELECT COALESCE(SUM(amount),0) s FROM claim_payments WHERE claim_id = ?', c.id).s;
  const payable = c.approved_amount ?? c.net;
  const balance = ['draft', 'rejected'].includes(c.status) ? 0 : round(payable - paid);
  return { ...c, paid, payable, balance, overdue: balance > 0 && !!c.due_date && c.due_date < todayStr() && ['submitted', 'approved', 'partial'].includes(c.status) };
}

// Work done to date (by % of the adjusted contract), minus earlier claims, minus retention / advance recovery / other.
function computeClaim(pid, b, selfId) {
  const p = project(pid), tot = contractTotals(pid);
  const pct = Math.min(100, Math.max(0, Number(b.progress_pct) || 0));
  const prev = get(`SELECT COALESCE(SUM(gross),0) s FROM claims WHERE project_id = ? AND status != 'rejected' AND id != ? ${selfId ? 'AND id < ?' : ''}`, pid, selfId || 0, ...(selfId ? [selfId] : [])).s;
  const toDate = round(tot.adjusted * pct / 100);
  const gross = b.gross_override != null && b.gross_override !== '' ? round(b.gross_override) : round(toDate - prev);
  const retPct = b.retention_pct ?? p.retention_pct ?? 5, advPct = b.advance_pct ?? p.advance_pct ?? 0;
  const retention = round(gross * retPct / 100), advance = round(gross * advPct / 100), other = round(b.other_deductions || 0);
  return { progress_pct: pct, contract_total: tot.adjusted, gross_to_date: toDate, previous_gross: prev, gross, retention_pct: retPct, retention, advance_pct: advPct, advance,
    other_deductions: other, other_note: b.other_note ?? null, net: round(gross - retention - advance - other) };
}

// ---------- claims ----------
r.get('/claims', can('contracts'), h((req) => {
  const q = req.query, w = [], p = [];
  if (q.project_id) { w.push('c.project_id = ?'); p.push(q.project_id); }
  let rows = all(`SELECT c.*, pr.name AS project_name, pr.client FROM claims c JOIN projects pr ON pr.id = c.project_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.date DESC, c.id DESC`, ...p)
    .filter((c) => canSeeProject(req.user, c.project_id)).map(enrichClaim);
  if (q.status === 'overdue') rows = rows.filter((c) => c.overdue);
  else if (q.status === 'open') rows = rows.filter((c) => c.balance > 0);
  else if (q.status) rows = rows.filter((c) => c.status === q.status);
  return rows;
}));
r.get('/projects/:id/contract', can('contracts'), h((req) => {
  mustSee(req, req.params.id);
  const p = project(req.params.id);
  const calc = projectCalc(p.id);
  return {
    project: { id: p.id, name: p.name, client: p.client, contract_value: p.contract_value, retention_pct: p.retention_pct, advance_pct: p.advance_pct, payment_days: p.payment_days, end_date: p.end_date },
    actual_pct: Math.round(calc.total.actual * 100) / 100, totals: contractTotals(p.id),
    claims: all('SELECT * FROM claims WHERE project_id = ? ORDER BY number DESC', p.id).map(enrichClaim),
    change_orders: all('SELECT co.*, u.name AS user_name FROM change_orders co LEFT JOIN users u ON u.id = co.created_by WHERE project_id = ? ORDER BY number DESC', p.id),
  };
}));
r.put('/projects/:id/contract-terms', can('contracts', 'w'), h((req) => {
  mustSee(req, req.params.id);
  const d = pick(req.body, ['retention_pct', 'advance_pct', 'payment_days']);
  for (const k of Object.keys(d)) { d[k] = Number(d[k]) || 0; if (d[k] < 0 || (k !== 'payment_days' && d[k] > 100)) fail(400, 'invalid value'); }
  if (Object.keys(d).length) { const [s, p] = updateSql('projects', d, req.params.id); run(s, ...p); }
  return { ok: true };
}));
r.post('/projects/:id/claims/preview', can('contracts'), h((req) => { mustSee(req, req.params.id); return computeClaim(req.params.id, req.body); }));
r.post('/projects/:id/claims', can('contracts', 'w'), h((req) => {
  mustSee(req, req.params.id);
  const b = req.body;
  if (!isDate(b.date)) fail(400, 'date is required');
  const c = computeClaim(req.params.id, b);
  if (!(c.gross > 0)) fail(400, 'claim_not_positive');
  const number = (get('SELECT MAX(number) n FROM claims WHERE project_id = ?', req.params.id).n || 0) + 1;
  const d = { project_id: Number(req.params.id), number, date: b.date, period_from: b.period_from || null, period_to: b.period_to || null, notes: b.notes || null, created_by: req.user.id, ...c };
  const [s, p] = insertSql('claims', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  audit(req.user.id, 'create', 'claim', id, `#${number} ${c.net}`);
  return { id };
}));
const claimOr404 = (req) => { const c = get('SELECT c.*, p.name AS project_name, p.client, p.code AS project_code FROM claims c JOIN projects p ON p.id = c.project_id WHERE c.id = ?', req.params.id); if (!c) fail(404, 'not found'); mustSee(req, c.project_id); return c; };
r.get('/claims/:id', can('contracts'), h((req) => {
  const c = enrichClaim(claimOr404(req));
  c.payments = all('SELECT cp.*, u.name AS user_name FROM claim_payments cp LEFT JOIN users u ON u.id = cp.created_by WHERE claim_id = ? ORDER BY date', c.id);
  // Change orders the client had approved by the claim date (the claim's contract total includes them).
  c.contract_original = project(c.project_id).contract_value || 0;
  c.change_orders = all("SELECT number, title, amount FROM change_orders WHERE project_id = ? AND status = 'approved' AND decision_date <= ? ORDER BY number", c.project_id, c.date);
  return c;
}));
r.put('/claims/:id', can('contracts', 'w'), h((req) => {
  const c = claimOr404(req);
  if (c.status !== 'draft') fail(400, 'claim_not_draft');
  const b = { retention_pct: c.retention_pct, advance_pct: c.advance_pct, other_deductions: c.other_deductions, other_note: c.other_note, progress_pct: c.progress_pct, ...req.body };
  const d = { ...pick(b, ['date', 'period_from', 'period_to', 'notes']), ...computeClaim(c.project_id, b, c.id) };
  const [s, p] = updateSql('claims', d, c.id); run(s, ...p);
  return { ok: true };
}));
r.delete('/claims/:id', can('contracts', 'w'), h((req) => {
  const c = claimOr404(req);
  if (get('SELECT id FROM claim_payments WHERE claim_id = ?', c.id)) fail(400, 'delete_payments_first');
  run('DELETE FROM claims WHERE id = ?', c.id);
  audit(req.user.id, 'delete', 'claim', c.id);
  return { ok: true };
}));
// Status steps: draft -> submitted (to the client; due date starts) -> approved (amount the client certified) / rejected; back to draft.
r.post('/claims/:id/status', can('contracts', 'w'), h((req) => {
  const c = claimOr404(req), to = req.body.status, today = isDate(req.body.date) ? req.body.date : todayStr();
  const p = project(c.project_id);
  if (to === 'submitted' && c.status === 'draft') run('UPDATE claims SET status = ?, submitted_date = ?, due_date = ? WHERE id = ?', 'submitted', today, addDays(today, req.body.payment_days ?? p.payment_days ?? 30), c.id);
  else if (to === 'approved' && ['submitted'].includes(c.status)) run('UPDATE claims SET status = ?, approved_date = ?, approved_amount = ? WHERE id = ?', 'approved', today, req.body.approved_amount != null && req.body.approved_amount !== '' ? round(req.body.approved_amount) : c.net, c.id);
  else if (to === 'rejected' && ['submitted', 'approved'].includes(c.status)) run("UPDATE claims SET status = 'rejected', notes = COALESCE(notes || char(10), '') || ? WHERE id = ?", String(req.body.note || ''), c.id);
  else if (to === 'draft' && ['submitted', 'rejected'].includes(c.status) && !get('SELECT id FROM claim_payments WHERE claim_id = ?', c.id)) run("UPDATE claims SET status = 'draft', submitted_date = NULL, due_date = NULL, approved_date = NULL, approved_amount = NULL WHERE id = ?", c.id);
  else fail(400, 'status_not_allowed');
  run('INSERT INTO project_log(project_id,user_id,text) VALUES(?,?,?)', c.project_id, req.user.id, `المستخلص رقم ${c.number}: ${{ submitted: 'تقديم للعميل', approved: 'مصادقة العميل', rejected: 'رفض', draft: 'إرجاع لمسودة' }[to]}`);
  audit(req.user.id, to, 'claim', c.id);
  return { ok: true };
}));
const syncPaidStatus = (id) => {
  const c = enrichClaim(get('SELECT * FROM claims WHERE id = ?', id));
  const st = c.paid <= 0 ? (c.approved_date ? 'approved' : 'submitted') : c.balance <= 0 ? 'paid' : 'partial';
  run('UPDATE claims SET status = ? WHERE id = ?', st, id);
};
// A payment from the client also goes into the ledger as project income.
r.post('/claims/:id/payments', can('contracts', 'w'), h((req) => {
  const c = enrichClaim(claimOr404(req));
  if (!['submitted', 'approved', 'partial'].includes(c.status)) fail(400, 'submit_first');
  const amount = round(req.body.amount);
  if (!isDate(req.body.date) || !(amount > 0)) fail(400, 'date and a positive amount are required');
  return tx(() => {
    const t = Number(run("INSERT INTO transactions(kind,date,amount,category,description,party,reference,project_id,source,created_by) VALUES('income',?,?,?,?,?,?,?,'claim',?)",
      req.body.date, amount, 'مستخلص', `دفعة المستخلص رقم ${c.number} - ${c.project_name}`, c.client, req.body.reference || `مستخلص ${c.number}`, c.project_id, req.user.id).lastInsertRowid);
    const id = Number(run('INSERT INTO claim_payments(claim_id,date,amount,method,reference,transaction_id,created_by) VALUES(?,?,?,?,?,?,?)', c.id, req.body.date, amount, req.body.method || null, req.body.reference || null, t, req.user.id).lastInsertRowid);
    syncPaidStatus(c.id);
    audit(req.user.id, 'payment', 'claim', c.id, String(amount));
    return { id };
  });
}));
r.delete('/claim-payments/:id', can('contracts', 'w'), h((req) => {
  const p = get('SELECT * FROM claim_payments WHERE id = ?', req.params.id);
  if (!p) fail(404, 'not found');
  const c = get('SELECT * FROM claims WHERE id = ?', p.claim_id); mustSee(req, c.project_id);
  tx(() => { run('DELETE FROM claim_payments WHERE id = ?', p.id); if (p.transaction_id) run('DELETE FROM transactions WHERE id = ?', p.transaction_id); syncPaidStatus(c.id); });
  return { ok: true };
}));

// ---------- change orders ----------
const COF = ['title', 'description', 'reason', 'amount', 'cost', 'days', 'client_ref'];
r.get('/change-orders', can('contracts'), h((req) => all('SELECT co.*, p.name AS project_name FROM change_orders co JOIN projects p ON p.id = co.project_id ORDER BY co.created_at DESC').filter((x) => canSeeProject(req.user, x.project_id))));
r.post('/projects/:id/change-orders', can('contracts', 'w'), h((req) => {
  mustSee(req, req.params.id); project(req.params.id);
  const d = pick(req.body, COF);
  if (!d.title) fail(400, 'title is required');
  d.project_id = Number(req.params.id); d.created_by = req.user.id;
  d.number = (get('SELECT MAX(number) n FROM change_orders WHERE project_id = ?', d.project_id).n || 0) + 1;
  const [s, p] = insertSql('change_orders', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  audit(req.user.id, 'create', 'change_order', id);
  return { id };
}));
const coOr404 = (req) => { const c = get('SELECT * FROM change_orders WHERE id = ?', req.params.id); if (!c) fail(404, 'not found'); mustSee(req, c.project_id); return c; };
r.put('/change-orders/:id', can('contracts', 'w'), h((req) => {
  const c = coOr404(req);
  if (c.status === 'approved') fail(400, 'co_locked');
  const d = pick(req.body, COF);
  if (Object.keys(d).length) { const [s, p] = updateSql('change_orders', d, c.id); run(s, ...p); }
  return { ok: true };
}));
r.delete('/change-orders/:id', can('contracts', 'w'), h((req) => {
  const c = coOr404(req);
  if (c.status === 'approved') fail(400, 'co_locked');
  run('DELETE FROM change_orders WHERE id = ?', c.id); return { ok: true };
}));
// Client decision. Approval can add the work to the WBS (with its cost as budget) and extend the project end date.
r.post('/change-orders/:id/status', can('contracts', 'w'), h((req) => {
  const c = coOr404(req), to = req.body.status, date = isDate(req.body.date) ? req.body.date : todayStr();
  const p = project(c.project_id);
  return tx(() => {
    if (to === 'submitted' && c.status === 'draft') run("UPDATE change_orders SET status = 'submitted', submitted_date = ? WHERE id = ?", date, c.id);
    else if (to === 'approved' && ['draft', 'submitted'].includes(c.status)) {
      let wbs = null;
      if (req.body.add_wbs) {
        const sort = (get('SELECT MAX(sort) s FROM wbs_items WHERE project_id = ? AND parent_id IS NULL', p.id).s || 0) + 1;
        wbs = Number(run('INSERT INTO wbs_items(project_id,name,weight,budget,start_date,end_date,sort) VALUES(?,?,?,?,?,?,?)', p.id, `أمر تغيير ${c.number}: ${c.title}`,
          Math.max(1, Math.round(100 * (c.amount || 0) / Math.max(1, contractTotals(p.id).adjusted))), c.cost || 0, date, addDays(date, Math.max(1, c.days || 30)), sort).lastInsertRowid);
      }
      if (req.body.extend && c.days > 0 && p.end_date) run('UPDATE projects SET end_date = ? WHERE id = ?', addDays(p.end_date, c.days), p.id);
      run("UPDATE change_orders SET status = 'approved', decision_date = ?, decision_note = ?, client_ref = COALESCE(?, client_ref), wbs_id = ? WHERE id = ?", date, req.body.note || null, req.body.client_ref || null, wbs, c.id);
    } else if (to === 'rejected' && ['draft', 'submitted'].includes(c.status)) run("UPDATE change_orders SET status = 'rejected', decision_date = ?, decision_note = ? WHERE id = ?", date, req.body.note || null, c.id);
    else fail(400, 'status_not_allowed');
    run('INSERT INTO project_log(project_id,user_id,text) VALUES(?,?,?)', p.id, req.user.id, `أمر التغيير رقم ${c.number} (${c.title}): ${{ submitted: 'أُرسل للعميل', approved: 'وافق العميل', rejected: 'رفضه العميل' }[to]}`);
    audit(req.user.id, to, 'change_order', c.id);
    return { ok: true };
  });
}));

// ---------- expense approvals ----------
export const approvalThreshold = () => Number(getSetting('approval', {})?.threshold) || 0;
export const approverIds = () => {
  const roles = Object.entries(rolePerms()).filter(([, p]) => p.approvals === 'w').map(([k]) => k);
  return roles.length ? all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map((u) => u.id) : [];
};
// Called by the ledger: big expenses from people who are not approvers wait for approval instead of being posted.
export function needsApproval(user, d) {
  const th = approvalThreshold();
  return d.kind === 'expense' && th > 0 && Number(d.amount) > th && !has(user, 'approvals', 'w');
}
export function requestApproval(user, d) {
  const row = pick(d, ['date', 'amount', 'category', 'description', 'party', 'reference', 'project_id', 'wbs_id', 'equipment_id']);
  row.requested_by = user.id;
  const [s, p] = insertSql('expense_requests', row);
  const id = Number(run(s, ...p).lastInsertRowid);
  notify(approverIds(), 'طلب موافقة على مصروف', `${user.name}: ${Number(d.amount).toLocaleString('en-US')} - ${d.description || d.category || ''}`, 'approvals');
  return id;
}
r.get('/approvals', can('approvals'), h((req) => {
  const q = `SELECT x.*, u.name AS requester, d.name AS decider, p.name AS project_name, e.code AS equipment_code FROM expense_requests x
    LEFT JOIN users u ON u.id = x.requested_by LEFT JOIN users d ON d.id = x.decided_by LEFT JOIN projects p ON p.id = x.project_id LEFT JOIN equipment e ON e.id = x.equipment_id`;
  const prs = all(`SELECT r.*, u.name AS requester, (SELECT COALESCE(SUM(qty*est_price),0) FROM pr_lines WHERE pr_id = r.id) AS est_total,
    (SELECT group_concat(description || ' ' || qty || ' ' || COALESCE(unit,''), '، ') FROM pr_lines WHERE pr_id = r.id) AS summary
    FROM purchase_requests r LEFT JOIN users u ON u.id = r.requested_by WHERE r.status = 'pending' ORDER BY r.id`);
  const leaves = all("SELECT l.*, e.name AS employee_name, e.job_title FROM leaves l JOIN employees e ON e.id = l.employee_id WHERE l.status = 'pending' ORDER BY l.start_date");
  return { threshold: approvalThreshold(), leaves, pending: all(`${q} WHERE x.status = 'pending' ORDER BY x.id`), prs, done: all(`${q} WHERE x.status != 'pending' ORDER BY x.decided_at DESC LIMIT 100`) };
}));
r.get('/approvals/mine', h((req) => all("SELECT x.*, p.name AS project_name FROM expense_requests x LEFT JOIN projects p ON p.id = x.project_id WHERE requested_by = ? ORDER BY id DESC LIMIT 50", req.user.id)));
r.post('/approvals/:id', can('approvals', 'w'), h((req) => {
  const x = get('SELECT * FROM expense_requests WHERE id = ?', req.params.id);
  if (!x) fail(404, 'not found');
  if (x.status !== 'pending') fail(400, 'already decided');
  const ok = req.body.decision === 'approve';
  return tx(() => {
    let tid = null;
    if (ok) tid = Number(run("INSERT INTO transactions(kind,date,amount,category,description,party,reference,project_id,wbs_id,equipment_id,source,created_by) VALUES('expense',?,?,?,?,?,?,?,?,?,'approval',?)",
      x.date, x.amount, x.category, x.description, x.party, x.reference, x.project_id, x.wbs_id, x.equipment_id, x.requested_by).lastInsertRowid);
    run("UPDATE expense_requests SET status = ?, decided_by = ?, decided_at = datetime('now','localtime'), decision_note = ?, transaction_id = ? WHERE id = ?", ok ? 'approved' : 'rejected', req.user.id, req.body.note || null, tid, x.id);
    notify([x.requested_by], ok ? 'تمت الموافقة على المصروف' : 'رُفض طلب المصروف', `${Number(x.amount).toLocaleString('en-US')} - ${x.description || x.category || ''}${req.body.note ? ' — ' + req.body.note : ''}`, 'accounting');
    audit(req.user.id, ok ? 'approve' : 'reject', 'expense_request', x.id);
    return { ok: true, transaction_id: tid };
  });
}));
r.put('/approvals/settings', can('settings', 'w'), h((req) => {
  const th = Number(req.body.threshold) || 0;
  if (th < 0) fail(400, 'invalid threshold');
  setSetting('approval', { threshold: th });
  return { ok: true };
}));
