// Subcontractors: their contracts on projects, progress claims and payments (posted to the ledger), and performance ratings.
import { Router } from 'express';
import { all, get, run, tx, audit } from '../db.js';
import { can, canSeeProject } from '../auth.js';
import { todayStr } from '../calc.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';

export const r = Router();
const round = (n) => Math.round((Number(n) || 0) * 100) / 100;

const rating = (id) => get('SELECT COUNT(*) n, AVG((quality + time + safety) / 3.0) avg, AVG(quality) q, AVG(time) t, AVG(safety) s FROM sub_ratings WHERE subcontractor_id = ?', id);
const contractSums = (c) => {
  const s = get("SELECT COALESCE(SUM(gross),0) gross, COALESCE(SUM(net),0) net, COALESCE(SUM(retention),0) ret, COALESCE(SUM(CASE WHEN status = 'paid' THEN net END),0) paid, MAX(progress_pct) pct FROM sub_claims WHERE subcontract_id = ?", c.id);
  return { ...c, claimed_gross: s.gross, claimed_net: s.net, retention_held: s.ret, paid: s.paid, unpaid: s.net - s.paid, progress: s.pct || 0 };
};

// ---------- subcontractors ----------
const SF = ['name', 'trade', 'phone', 'email', 'address', 'notes', 'active'];
r.get('/subcontractors', can('subcontracts'), h(() => all('SELECT * FROM subcontractors ORDER BY active DESC, name').map((s) => {
  const rt = rating(s.id), c = get("SELECT COUNT(*) n, COALESCE(SUM(value),0) v FROM subcontracts WHERE subcontractor_id = ? AND status != 'terminated'", s.id);
  return { ...s, rating: rt.avg, ratings: rt.n, contracts: c.n, value: c.v };
})));
r.post('/subcontractors', can('subcontracts', 'w'), h((req) => { const d = pick(req.body, SF); if (!d.name) fail(400, 'name is required'); const [s, p] = insertSql('subcontractors', d); return { id: Number(run(s, ...p).lastInsertRowid) }; }));
r.put('/subcontractors/:id', can('subcontracts', 'w'), h((req) => { const d = pick(req.body, SF); if (Object.keys(d).length) { const [s, p] = updateSql('subcontractors', d, req.params.id); run(s, ...p); } return { ok: true }; }));
r.delete('/subcontractors/:id', can('subcontracts', 'w'), h((req) => {
  if (get('SELECT id FROM subcontracts WHERE subcontractor_id = ? LIMIT 1', req.params.id)) { run('UPDATE subcontractors SET active = 0 WHERE id = ?', req.params.id); return { ok: true, archived: true }; }
  run('DELETE FROM subcontractors WHERE id = ?', req.params.id); return { ok: true };
}));
r.get('/subcontractors/:id', can('subcontracts'), h((req) => {
  const s = get('SELECT * FROM subcontractors WHERE id = ?', req.params.id);
  if (!s) fail(404, 'not found');
  s.rating = rating(s.id);
  s.contracts = all('SELECT c.*, p.name AS project_name FROM subcontracts c LEFT JOIN projects p ON p.id = c.project_id WHERE subcontractor_id = ? ORDER BY c.id DESC', s.id)
    .filter((c) => !c.project_id || canSeeProject(req.user, c.project_id)).map(contractSums);
  s.ratings = all('SELECT r.*, u.name AS user_name, c.title AS contract_title FROM sub_ratings r LEFT JOIN users u ON u.id = r.created_by LEFT JOIN subcontracts c ON c.id = r.subcontract_id WHERE r.subcontractor_id = ? ORDER BY r.date DESC', s.id);
  return s;
}));
r.post('/subcontractors/:id/ratings', can('subcontracts', 'w'), h((req) => {
  const v = (k) => { const n = Math.round(Number(req.body[k])); if (!(n >= 1 && n <= 5)) fail(400, 'ratings are 1 to 5'); return n; };
  run('INSERT INTO sub_ratings(subcontractor_id,subcontract_id,date,quality,time,safety,comment,created_by) VALUES(?,?,?,?,?,?,?,?)', req.params.id, req.body.subcontract_id || null,
    isDate(req.body.date) ? req.body.date : todayStr(), v('quality'), v('time'), v('safety'), req.body.comment || null, req.user.id);
  return { ok: true };
}));

// ---------- subcontracts ----------
const CF = ['subcontractor_id', 'project_id', 'title', 'scope', 'value', 'retention_pct', 'start_date', 'end_date', 'status', 'wbs_id'];
r.get('/subcontracts', can('subcontracts'), h((req) => {
  const w = [], p = [];
  if (req.query.project_id) { w.push('c.project_id = ?'); p.push(req.query.project_id); }
  return all(`SELECT c.*, s.name AS subcontractor, p.name AS project_name FROM subcontracts c JOIN subcontractors s ON s.id = c.subcontractor_id LEFT JOIN projects p ON p.id = c.project_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY c.id DESC`, ...p)
    .filter((c) => !c.project_id || canSeeProject(req.user, c.project_id)).map(contractSums);
}));
r.post('/subcontracts', can('subcontracts', 'w'), h((req) => {
  const d = pick(req.body, CF);
  if (!d.title || !d.subcontractor_id) fail(400, 'title and subcontractor are required');
  if (d.project_id && !canSeeProject(req.user, d.project_id)) fail(403, 'forbidden');
  d.created_by = req.user.id;
  const [s, p] = insertSql('subcontracts', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  audit(req.user.id, 'create', 'subcontract', id);
  return { id };
}));
const contractOr404 = (req, id = req.params.id) => {
  const c = get('SELECT c.*, s.name AS subcontractor, p.name AS project_name FROM subcontracts c JOIN subcontractors s ON s.id = c.subcontractor_id LEFT JOIN projects p ON p.id = c.project_id WHERE c.id = ?', id);
  if (!c || (c.project_id && !canSeeProject(req.user, c.project_id))) fail(404, 'not found');
  return c;
};
r.get('/subcontracts/:id', can('subcontracts'), h((req) => {
  const c = contractSums(contractOr404(req));
  c.claims = all('SELECT * FROM sub_claims WHERE subcontract_id = ? ORDER BY number DESC', c.id);
  return c;
}));
r.put('/subcontracts/:id', can('subcontracts', 'w'), h((req) => {
  const c = contractOr404(req), d = pick(req.body, CF);
  if (Object.keys(d).length) { const [s, p] = updateSql('subcontracts', d, c.id); run(s, ...p); }
  return { ok: true };
}));
r.delete('/subcontracts/:id', can('subcontracts', 'w'), h((req) => {
  const c = contractOr404(req);
  if (get("SELECT id FROM sub_claims WHERE subcontract_id = ? AND status = 'paid'", c.id)) fail(400, 'has_paid_claims');
  run('DELETE FROM subcontracts WHERE id = ?', c.id); return { ok: true };
}));

// Subcontractor claim: cumulative % of the subcontract value minus earlier claims, less retention.
r.post('/subcontracts/:id/claims', can('subcontracts', 'w'), h((req) => {
  const c = contractOr404(req), b = req.body;
  const pct = Math.min(100, Math.max(0, Number(b.progress_pct) || 0));
  const prev = get('SELECT COALESCE(SUM(gross),0) s FROM sub_claims WHERE subcontract_id = ?', c.id).s;
  const gross = b.gross != null && b.gross !== '' ? round(b.gross) : round((c.value || 0) * pct / 100 - prev);
  if (!(gross > 0)) fail(400, 'claim_not_positive');
  const retention = round(gross * (c.retention_pct || 0) / 100), other = round(b.other_deductions || 0);
  const number = (get('SELECT MAX(number) n FROM sub_claims WHERE subcontract_id = ?', c.id).n || 0) + 1;
  const id = Number(run('INSERT INTO sub_claims(subcontract_id,number,date,progress_pct,gross,retention,other_deductions,net,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
    c.id, number, isDate(b.date) ? b.date : todayStr(), pct, gross, retention, other, round(gross - retention - other), b.notes || null, req.user.id).lastInsertRowid);
  return { id };
}));
r.post('/sub-claims/:id/status', can('subcontracts', 'w'), h((req) => {
  const k = get('SELECT * FROM sub_claims WHERE id = ?', req.params.id);
  if (!k) fail(404, 'not found');
  const c = contractOr404(req, k.subcontract_id), to = req.body.status, date = isDate(req.body.date) ? req.body.date : todayStr();
  return tx(() => {
    if (to === 'approved' && k.status === 'pending') run("UPDATE sub_claims SET status = 'approved' WHERE id = ?", k.id);
    else if (to === 'paid' && ['pending', 'approved'].includes(k.status)) {
      const t = Number(run("INSERT INTO transactions(kind,date,amount,category,description,party,reference,project_id,wbs_id,source,created_by) VALUES('expense',?,?,?,?,?,?,?,?,'subclaim',?)",
        date, k.net, 'مقاولون ثانويون', `مستخلص المقاول ${c.subcontractor} رقم ${k.number} - ${c.title}`, c.subcontractor, `SUB-${c.id}-${k.number}`, c.project_id, c.wbs_id, req.user.id).lastInsertRowid);
      run("UPDATE sub_claims SET status = 'paid', paid_date = ?, transaction_id = ? WHERE id = ?", date, t, k.id);
    } else if (to === 'pending' && k.status === 'paid') {
      if (k.transaction_id) run('DELETE FROM transactions WHERE id = ?', k.transaction_id);
      run("UPDATE sub_claims SET status = 'approved', paid_date = NULL, transaction_id = NULL WHERE id = ?", k.id);
    } else fail(400, 'status_not_allowed');
    audit(req.user.id, to, 'sub_claim', k.id);
    return { ok: true };
  });
}));
r.delete('/sub-claims/:id', can('subcontracts', 'w'), h((req) => {
  const k = get('SELECT * FROM sub_claims WHERE id = ?', req.params.id);
  if (!k) fail(404, 'not found');
  contractOr404(req, k.subcontract_id);
  if (k.status === 'paid') fail(400, 'status_not_allowed');
  run('DELETE FROM sub_claims WHERE id = ?', k.id); return { ok: true };
}));
