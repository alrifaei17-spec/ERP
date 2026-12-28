// Procurement and stores: materials catalog, suppliers, purchase requests -> approval -> purchase orders -> receipt into stock,
// stock per site (company locations and project sites), issues to work, transfers, and low-stock alerts.
import { Router } from 'express';
import multer from 'multer';
import { all, get, run, tx, audit, getLists } from '../db.js';
import { can, has, canSeeProject } from '../auth.js';
import { todayStr } from '../calc.js';
import { notify } from '../notify.js';
import { approverIds } from './contracts.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';
import { readItems, itemsTemplate, norm, toNumber } from '../itemsimport.js';
import { baseCurrency } from './extras.js';

export const r = Router();
const num = (x) => Math.round((Number(x) || 0) * 1000) / 1000;

// A site is "location:<name>" (company location) or "project:<id>".
export function parseSite(user, key) {
  const [type, ...rest] = String(key || '').split(':'); const ref = rest.join(':');
  if (type === 'project') {
    const p = get('SELECT id, name FROM projects WHERE id = ?', ref);
    if (!p) fail(400, 'unknown site');
    if (user && !canSeeProject(user, p.id)) fail(403, 'forbidden');
    return { site_type: 'project', site_ref: String(p.id), site_name: p.name, project_id: p.id };
  }
  if (type === 'location' && getLists().locations.includes(ref)) return { site_type: 'location', site_ref: ref, site_name: ref, project_id: null };
  fail(400, 'unknown site');
}
const siteKey = (x) => `${x.site_type}:${x.site_ref}`;

// ---------- catalog & suppliers ----------
const IF = ['code', 'name', 'unit', 'category', 'min_qty', 'notes', 'active'];
r.get('/items', can('procurement'), h(() => all(`SELECT i.*, COALESCE((SELECT SUM(qty) FROM stock_moves m WHERE m.item_id = i.id),0) AS stock FROM items i ORDER BY i.category, i.name`)));
// A new material goes straight into the chosen store; a quantity of 0 still lists it there.
r.post('/items', can('procurement', 'w'), h((req) => {
  const b = req.body, d = pick(b, IF); if (!d.name) fail(400, 'name is required');
  const site = b.site ? parseSite(req.user, b.site) : null, q = num(b.qty);
  if (q < 0) fail(400, 'invalid quantity');
  if (q && !site) fail(400, 'store_required');
  return tx(() => {
    const [s, p] = insertSql('items', d), id = Number(run(s, ...p).lastInsertRowid);
    if (site) addMove(id, site, q, 'opening', num(b.unit_cost), 'رصيد افتتاحي', req.user.id);
    return { id };
  });
}));
r.put('/items/:id', can('procurement', 'w'), h((req) => { const d = pick(req.body, IF); if (Object.keys(d).length) { const [s, p] = updateSql('items', d, req.params.id); run(s, ...p); } return { ok: true }; }));
r.delete('/items/:id', can('procurement', 'w'), h((req) => {
  if (get('SELECT id FROM stock_moves WHERE item_id = ? LIMIT 1', req.params.id)) { run('UPDATE items SET active = 0 WHERE id = ?', req.params.id); return { ok: true, archived: true }; }
  run('DELETE FROM items WHERE id = ?', req.params.id); return { ok: true };
}));
const SF = ['name', 'category', 'phone', 'email', 'address', 'notes', 'active'];
r.get('/suppliers', can('procurement'), h(() => all(`SELECT s.*, (SELECT COUNT(*) FROM purchase_orders o WHERE o.supplier_id = s.id AND o.status != 'cancelled') AS orders,
  (SELECT COALESCE(SUM(l.qty*l.price),0) FROM po_lines l JOIN purchase_orders o ON o.id = l.po_id WHERE o.supplier_id = s.id AND o.status != 'cancelled') AS total FROM suppliers s ORDER BY s.name`)));
r.post('/suppliers', can('procurement', 'w'), h((req) => { const d = pick(req.body, SF); if (!d.name) fail(400, 'name is required'); const [s, p] = insertSql('suppliers', d); return { id: Number(run(s, ...p).lastInsertRowid) }; }));
r.put('/suppliers/:id', can('procurement', 'w'), h((req) => { const d = pick(req.body, SF); if (Object.keys(d).length) { const [s, p] = updateSql('suppliers', d, req.params.id); run(s, ...p); } return { ok: true }; }));
r.delete('/suppliers/:id', can('procurement', 'w'), h((req) => {
  if (get('SELECT id FROM purchase_orders WHERE supplier_id = ? LIMIT 1', req.params.id)) { run('UPDATE suppliers SET active = 0 WHERE id = ?', req.params.id); return { ok: true, archived: true }; }
  run('DELETE FROM suppliers WHERE id = ?', req.params.id); return { ok: true };
}));

// Sites the user can pick for requests and stock.
const userSites = (user) => [
  ...getLists().locations.map((n) => ({ key: 'location:' + n, name: n, type: 'location' })),
  ...all("SELECT id, name FROM projects WHERE status != 'completed' ORDER BY name").filter((p) => canSeeProject(user, p.id)).map((p) => ({ key: 'project:' + p.id, name: p.name, type: 'project' })),
];
r.get('/sites', h((req) => userSites(req.user)));

// Adds or removes stock directly (opening balance, count correction, Excel).
const addMove = (item, s, qty, kind, cost, note, uid, date = todayStr()) => run('INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,note,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)',
  item, s.site_type, s.site_ref, s.site_name, date, qty, kind, cost || 0, note || null, uid);
const avgCost = (item) => get('SELECT SUM(qty*unit_cost)/NULLIF(SUM(qty),0) c FROM stock_moves WHERE item_id = ? AND qty > 0', item).c || 0;

// ---------- materials from Excel ----------
const xlsx = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });
r.get('/items/template', can('procurement', 'w'), h(async (req, res) => {
  const buf = await itemsTemplate(userSites(req.user).map((s) => s.name), baseCurrency());
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent('نموذج المواد.xlsx')}` }).send(Buffer.from(buf));
}));
r.post('/items/import/read', can('procurement', 'w'), xlsx.single('file'), h(async (req) => {
  if (!req.file) fail(400, 'xlsx_only');
  let rows;
  try { rows = await readItems(req.file.buffer); } catch { fail(400, 'xlsx_only'); }
  if (!rows) fail(400, 'no_name_column');
  if (!rows.length) fail(400, 'no_rows');
  if (rows.length > 3000) fail(400, 'too_many_rows');
  const sites = userSites(req.user);
  for (const x of rows) x.site = { text: x.site || '', key: sites.find((s) => norm(s.name) === norm(x.site))?.key || null };
  return { rows: rows.map(({ site, ...x }) => ({ ...x, site: site.key, store_text: site.key ? '' : site.text })) };
}));

// What each row will do: a new material or an existing one (matched by code, else by name), and the store balance before and after.
function planImport(user, rows, mode) {
  const items = all('SELECT * FROM items'), byCode = new Map(), byName = new Map(), bal = new Map(), sites = new Map();
  const index = (i) => { if (i.code && !byCode.has(norm(i.code))) byCode.set(norm(i.code), i); if (!byName.has(norm(i.name))) byName.set(norm(i.name), i); };
  items.sort((a, b) => (b.active !== 0) - (a.active !== 0)).forEach(index);
  for (const x of all('SELECT item_id, site_type, site_ref, SUM(qty) q FROM stock_moves GROUP BY item_id, site_type, site_ref')) bal.set(`${x.item_id}|${siteKey(x)}`, x.q);
  return rows.map((x, i) => {
    const o = { n: x.n, code: String(x.code || '').trim() || null, name: String(x.name || '').trim(), unit: x.unit || null, category: x.category || null, notes: x.notes || null, site: x.site || null, store_text: x.store_text || '' };
    const errs = [];
    for (const k of ['qty', 'unit_cost', 'min_qty']) { const v = toNumber(x[k]); if (v != null && !(v >= 0 && Number.isFinite(v))) { errs.push('bad_' + k); o[k] = null; } else o[k] = v == null ? null : num(v); }
    const c = o.code && byCode.get(norm(o.code));
    let it = c || (o.name && byName.get(norm(o.name)));
    if (!o.name && c) o.name = c.name;
    if (!o.name) errs.push('no_name');
    else if (c && norm(c.name) !== norm(o.name)) { errs.push('code_used'); o.other = c.name; }
    else if (!c && it && o.code && it.code) it = null; // same name under another code: a different material
    if (!o.site) errs.push(o.store_text ? 'unknown_store' : 'no_store');
    else { if (!sites.has(o.site)) { try { sites.set(o.site, parseSite(user, o.site)); } catch { sites.set(o.site, null); } } if (!sites.get(o.site)) errs.push('unknown_store'); }
    if (errs.length) return { ...o, errors: errs };
    if (!it) { it = { id: 'new' + i, code: o.code, name: o.name }; index(it); o.is_new = true; }
    o.ref = it.id;
    const k = `${it.id}|${o.site}`;
    o.listed = bal.has(k); o.before = num(bal.get(k) || 0);
    o.after = o.qty == null ? o.before : mode === 'set' ? o.qty : num(o.before + o.qty);
    bal.set(k, o.after);
    return { ...o, errors: errs };
  });
}
r.post('/items/import', can('procurement', 'w'), h((req) => {
  const b = req.body, mode = b.mode === 'set' ? 'set' : 'add', rows = Array.isArray(b.rows) ? b.rows.slice(0, 3000) : [];
  if (b.dry) return { rows: planImport(req.user, rows, mode) };
  return tx(() => {
    const plan = planImport(req.user, rows, mode);
    if (!plan.length || plan.some((x) => x.errors.length)) fail(400, 'import_errors');
    const ids = new Map(); let created = 0;
    for (const x of plan) {
      let id = ids.get(x.ref) ?? x.ref;
      if (x.is_new) {
        const [s, p] = insertSql('items', pick(x, ['code', 'name', 'unit', 'category', 'min_qty', 'notes']));
        id = Number(run(s, ...p).lastInsertRowid); ids.set(x.ref, id); created++;
      } else run(`UPDATE items SET active = 1, code = COALESCE(code, ?), unit = COALESCE(unit, ?), category = COALESCE(category, ?), min_qty = CASE WHEN COALESCE(min_qty, 0) = 0 THEN COALESCE(?, min_qty) ELSE min_qty END, notes = COALESCE(notes, ?) WHERE id = ?`, x.code, x.unit, x.category, x.min_qty, x.notes, id);
      const d = num(x.after - x.before);
      if (d || !x.listed) addMove(id, parseSite(req.user, x.site), d, x.listed ? 'adjust' : 'opening', x.unit_cost ?? avgCost(id), 'من ملف Excel', req.user.id);
    }
    audit(req.user.id, 'import', 'items', null, `${plan.length}`);
    return { created, updated: plan.length - created };
  });
}));

// ---------- purchase requests ----------
const cleanLines = (lines, priceKey) => {
  const out = (Array.isArray(lines) ? lines : []).map((l) => ({ item_id: l.item_id ? Number(l.item_id) : null, description: l.description ? String(l.description) : null, qty: num(l.qty), unit: l.unit || null, [priceKey]: num(l[priceKey]) }))
    .filter((l) => l.qty > 0 && (l.item_id || l.description));
  for (const l of out) if (l.item_id) { const it = get('SELECT name, unit FROM items WHERE id = ?', l.item_id); if (!it) fail(400, 'unknown item'); l.description ||= it.name; l.unit ||= it.unit; }
  if (!out.length) fail(400, 'add at least one line');
  return out;
};
const prVisible = (user, pr) => has(user, 'procurement', 'w') || has(user, 'approvals', 'w') || pr.requested_by === user.id || (pr.project_id && canSeeProject(user, pr.project_id) && !user.scoped) || (user.scoped && pr.project_id && canSeeProject(user, pr.project_id));
r.get('/purchase-requests', can('procurement'), h((req) => {
  const q = req.query, w = [], p = [];
  if (q.status) { w.push('r.status = ?'); p.push(q.status); }
  if (q.project_id) { w.push('r.project_id = ?'); p.push(q.project_id); }
  return all(`SELECT r.*, u.name AS requester, (SELECT COUNT(*) FROM pr_lines WHERE pr_id = r.id) AS lines, (SELECT COALESCE(SUM(qty*est_price),0) FROM pr_lines WHERE pr_id = r.id) AS est_total
    FROM purchase_requests r LEFT JOIN users u ON u.id = r.requested_by ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY r.id DESC LIMIT 500`, ...p).filter((x) => prVisible(req.user, x));
}));
r.post('/purchase-requests', can('procurement'), h((req) => {
  const b = req.body, site = parseSite(req.user, b.site);
  const lines = cleanLines(b.lines, 'est_price');
  return tx(() => {
    const number = (get('SELECT MAX(number) n FROM purchase_requests').n || 0) + 1;
    const d = { number, ...site, date: isDate(b.date) ? b.date : todayStr(), needed_by: isDate(b.needed_by) ? b.needed_by : null, priority: ['normal', 'high', 'urgent'].includes(b.priority) ? b.priority : 'normal', notes: b.notes || null, requested_by: req.user.id };
    const [s, p] = insertSql('purchase_requests', d);
    const id = Number(run(s, ...p).lastInsertRowid);
    for (const l of lines) run('INSERT INTO pr_lines(pr_id,item_id,description,qty,unit,est_price) VALUES(?,?,?,?,?,?)', id, l.item_id, l.description, l.qty, l.unit, l.est_price);
    notify(approverIds().filter((x) => x !== req.user.id), `طلب شراء رقم ${number}`, `${req.user.name} - ${site.site_name}: ${lines.map((l) => `${l.description} ${l.qty} ${l.unit || ''}`).join('، ').slice(0, 200)}`, `procurement/pr/${id}`);
    audit(req.user.id, 'create', 'purchase_request', id);
    return { id, number };
  });
}));
r.get('/purchase-requests/:id', can('procurement'), h((req) => {
  const pr = get('SELECT r.*, u.name AS requester, d.name AS decider FROM purchase_requests r LEFT JOIN users u ON u.id = r.requested_by LEFT JOIN users d ON d.id = r.decided_by WHERE r.id = ?', req.params.id);
  if (!pr || !prVisible(req.user, pr)) fail(404, 'not found');
  pr.lines = all('SELECT l.*, i.code FROM pr_lines l LEFT JOIN items i ON i.id = l.item_id WHERE pr_id = ?', pr.id);
  pr.orders = all('SELECT o.id, o.number, o.status, s.name AS supplier FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id WHERE pr_id = ?', pr.id);
  for (const l of pr.lines) if (l.item_id) l.stock_here = get('SELECT COALESCE(SUM(qty),0) s FROM stock_moves WHERE item_id = ? AND site_type = ? AND site_ref = ?', l.item_id, pr.site_type, pr.site_ref).s;
  return pr;
}));
r.post('/purchase-requests/:id/decision', can('approvals', 'w'), h((req) => {
  const pr = get('SELECT * FROM purchase_requests WHERE id = ?', req.params.id);
  if (!pr) fail(404, 'not found');
  if (pr.status !== 'pending') fail(400, 'already decided');
  const ok = req.body.decision === 'approve';
  run("UPDATE purchase_requests SET status = ?, decided_by = ?, decided_at = datetime('now','localtime'), decision_note = ? WHERE id = ?", ok ? 'approved' : 'rejected', req.user.id, req.body.note || null, pr.id);
  notify([pr.requested_by], ok ? `تمت الموافقة على طلب الشراء ${pr.number}` : `رُفض طلب الشراء ${pr.number}`, req.body.note || '', `procurement/pr/${pr.id}`);
  audit(req.user.id, ok ? 'approve' : 'reject', 'purchase_request', pr.id);
  return { ok: true };
}));
r.delete('/purchase-requests/:id', can('procurement'), h((req) => {
  const pr = get('SELECT * FROM purchase_requests WHERE id = ?', req.params.id);
  if (!pr) fail(404, 'not found');
  if (!(has(req.user, 'procurement', 'w') || (pr.requested_by === req.user.id && pr.status === 'pending'))) fail(403, 'forbidden');
  if (get('SELECT id FROM purchase_orders WHERE pr_id = ? AND status != ?', pr.id, 'cancelled')) fail(400, 'has_orders');
  run('DELETE FROM purchase_requests WHERE id = ?', pr.id); return { ok: true };
}));

// ---------- purchase orders ----------
const poTotals = (o) => {
  const t = get('SELECT COALESCE(SUM(qty*price),0) total, COALESCE(SUM(received_qty*price),0) received FROM po_lines WHERE po_id = ?', o.id);
  return { ...o, total: t.total, received_value: t.received };
};
r.get('/purchase-orders', can('procurement'), h((req) => {
  const q = req.query, w = [], p = [];
  if (q.status) { w.push('o.status = ?'); p.push(q.status); }
  if (q.supplier_id) { w.push('o.supplier_id = ?'); p.push(q.supplier_id); }
  if (q.project_id) { w.push('o.project_id = ?'); p.push(q.project_id); }
  return all(`SELECT o.*, s.name AS supplier FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY o.id DESC LIMIT 500`, ...p)
    .filter((o) => !o.project_id || canSeeProject(req.user, o.project_id)).map(poTotals);
}));
r.post('/purchase-orders', can('procurement', 'w'), h((req) => {
  const b = req.body, site = parseSite(req.user, b.site);
  if (!get('SELECT id FROM suppliers WHERE id = ?', b.supplier_id)) fail(400, 'choose a supplier');
  const lines = cleanLines(b.lines, 'price');
  let pr = null;
  if (b.pr_id) { pr = get('SELECT * FROM purchase_requests WHERE id = ?', b.pr_id); if (!pr || !['approved', 'ordered'].includes(pr.status)) fail(400, 'pr_not_approved'); }
  return tx(() => {
    const number = (get('SELECT MAX(number) n FROM purchase_orders').n || 0) + 1;
    const d = { number, pr_id: pr?.id ?? null, supplier_id: Number(b.supplier_id), ...site, date: isDate(b.date) ? b.date : todayStr(), expected_date: isDate(b.expected_date) ? b.expected_date : null, notes: b.notes || null, created_by: req.user.id, status: 'sent' };
    const [s, p] = insertSql('purchase_orders', d);
    const id = Number(run(s, ...p).lastInsertRowid);
    for (const l of lines) run('INSERT INTO po_lines(po_id,item_id,description,qty,unit,price) VALUES(?,?,?,?,?,?)', id, l.item_id, l.description, l.qty, l.unit, l.price);
    if (pr) run("UPDATE purchase_requests SET status = 'ordered' WHERE id = ?", pr.id);
    audit(req.user.id, 'create', 'purchase_order', id);
    return { id, number };
  });
}));
r.get('/purchase-orders/:id', can('procurement'), h((req) => {
  const o = get('SELECT o.*, s.name AS supplier, s.phone AS supplier_phone, s.address AS supplier_address, u.name AS created_name, pr.number AS pr_number FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id LEFT JOIN users u ON u.id = o.created_by LEFT JOIN purchase_requests pr ON pr.id = o.pr_id WHERE o.id = ?', req.params.id);
  if (!o || (o.project_id && !canSeeProject(req.user, o.project_id))) fail(404, 'not found');
  o.lines = all('SELECT l.*, i.code FROM po_lines l LEFT JOIN items i ON i.id = l.item_id WHERE po_id = ?', o.id);
  o.receipts = all("SELECT m.date, m.qty, m.note, i.name AS item, u.name AS user_name FROM stock_moves m JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by WHERE m.ref_type = 'po' AND m.ref_id = ? ORDER BY m.id", o.id);
  o.ledger = all("SELECT id, date, amount FROM transactions WHERE source = 'po' AND reference = ? ORDER BY id", `PO-${o.number}`);
  return poTotals(o);
}));
// Receive goods: quantities go into the site's stock and their value into the ledger (project expense, category materials).
r.post('/purchase-orders/:id/receive', can('procurement', 'w'), h((req) => {
  const o = get('SELECT o.*, s.name AS supplier FROM purchase_orders o LEFT JOIN suppliers s ON s.id = o.supplier_id WHERE o.id = ?', req.params.id);
  if (!o) fail(404, 'not found');
  if (!['sent', 'partial'].includes(o.status)) fail(400, 'status_not_allowed');
  const date = isDate(req.body.date) ? req.body.date : todayStr();
  return tx(() => {
    let value = 0;
    for (const x of req.body.lines || []) {
      const l = get('SELECT * FROM po_lines WHERE id = ? AND po_id = ?', x.id, o.id), q = num(x.qty);
      if (!l || q <= 0) continue;
      if (q > num(l.qty - l.received_qty) + 1e-9) fail(400, 'more_than_ordered');
      run('UPDATE po_lines SET received_qty = received_qty + ? WHERE id = ?', q, l.id);
      if (l.item_id) run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,ref_type,ref_id,project_id,note,created_by) VALUES(?,?,?,?,?,?,'receipt',?,'po',?,?,?,?)",
        l.item_id, o.site_type, o.site_ref, o.site_name, date, q, l.price, o.id, o.project_id, req.body.note || `استلام أمر الشراء ${o.number}`, req.user.id);
      value += q * l.price;
    }
    if (value <= 0) fail(400, 'nothing to receive');
    run("INSERT INTO transactions(kind,date,amount,category,description,party,reference,project_id,source,created_by) VALUES('expense',?,?,?,?,?,?,?,'po',?)",
      date, Math.round(value * 100) / 100, 'مواد', `استلام مواد - أمر الشراء ${o.number}`, o.supplier, `PO-${o.number}`, o.project_id, req.user.id);
    const left = get('SELECT COALESCE(SUM(qty - received_qty),0) s FROM po_lines WHERE po_id = ?', o.id).s;
    run('UPDATE purchase_orders SET status = ? WHERE id = ?', left > 1e-9 ? 'partial' : 'received', o.id);
    audit(req.user.id, 'receive', 'purchase_order', o.id, String(value));
    return { ok: true, value };
  });
}));
r.post('/purchase-orders/:id/cancel', can('procurement', 'w'), h((req) => {
  const o = get('SELECT * FROM purchase_orders WHERE id = ?', req.params.id);
  if (!o) fail(404, 'not found');
  if (o.status !== 'sent') fail(400, 'status_not_allowed');
  run("UPDATE purchase_orders SET status = 'cancelled' WHERE id = ?", o.id);
  if (o.pr_id && !get("SELECT id FROM purchase_orders WHERE pr_id = ? AND status != 'cancelled'", o.pr_id)) run("UPDATE purchase_requests SET status = 'approved' WHERE id = ?", o.pr_id);
  return { ok: true };
}));

// ---------- stock ----------
export function stockBalances(user, siteKeyFilter) {
  const rows = all(`SELECT m.item_id, m.site_type, m.site_ref, MAX(m.site_name) site_name, SUM(m.qty) qty,
      SUM(CASE WHEN m.qty > 0 THEN m.qty * m.unit_cost ELSE 0 END) / NULLIF(SUM(CASE WHEN m.qty > 0 THEN m.qty ELSE 0 END),0) avg_cost,
      i.code, i.name, i.unit, i.category, i.min_qty FROM stock_moves m JOIN items i ON i.id = m.item_id GROUP BY m.item_id, m.site_type, m.site_ref ORDER BY i.name`)
    .filter((x) => x.site_type !== 'project' || !user || canSeeProject(user, x.site_ref));
  for (const x of rows) { x.site = siteKey(x); x.low = x.min_qty > 0 && x.qty < x.min_qty; x.value = (x.avg_cost || 0) * Math.max(0, x.qty); }
  return siteKeyFilter ? rows.filter((x) => x.site === siteKeyFilter) : rows;
}
export const lowStock = (user) => stockBalances(user).filter((x) => x.low);
r.get('/stock', can('procurement'), h((req) => stockBalances(req.user, req.query.site || null)));
r.get('/stock/moves', can('procurement'), h((req) => {
  const q = req.query, w = [], p = [];
  if (q.item_id) { w.push('m.item_id = ?'); p.push(q.item_id); }
  if (q.site) { const [t, ...ref] = String(q.site).split(':'); w.push('m.site_type = ? AND m.site_ref = ?'); p.push(t, ref.join(':')); }
  return all(`SELECT m.*, i.name AS item, i.unit, u.name AS user_name, pr.name AS project_name FROM stock_moves m JOIN items i ON i.id = m.item_id LEFT JOIN users u ON u.id = m.created_by LEFT JOIN projects pr ON pr.id = m.project_id
    ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.date DESC, m.id DESC LIMIT 500`, ...p).filter((x) => x.site_type !== 'project' || canSeeProject(req.user, x.site_ref));
}));
const balanceAt = (item, s) => get('SELECT COALESCE(SUM(qty),0) s FROM stock_moves WHERE item_id = ? AND site_type = ? AND site_ref = ?', item, s.site_type, s.site_ref).s;
// Issue to work (consumption): site engineers may issue from their own project's store.
r.post('/stock/issue', can('procurement'), h((req) => {
  const b = req.body, s = parseSite(req.user, b.site), q = num(b.qty);
  if (!has(req.user, 'procurement', 'w') && s.site_type !== 'project') fail(403, 'forbidden');
  if (!(q > 0)) fail(400, 'invalid quantity');
  if (q > balanceAt(b.item_id, s) + 1e-9) fail(400, 'not_enough_stock');
  const pid = s.project_id || (b.project_id ? Number(b.project_id) : null);
  run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,project_id,wbs_id,note,created_by) VALUES(?,?,?,?,?,?,'issue',?,?,?,?)",
    b.item_id, s.site_type, s.site_ref, s.site_name, isDate(b.date) ? b.date : todayStr(), -q, pid, b.wbs_id || null, b.note || null, req.user.id);
  return { ok: true };
}));
r.post('/stock/transfer', can('procurement', 'w'), h((req) => {
  const b = req.body, from = parseSite(req.user, b.from), to = parseSite(req.user, b.to), q = num(b.qty), date = isDate(b.date) ? b.date : todayStr();
  if (siteKey(from) === siteKey(to)) fail(400, 'same site');
  if (!(q > 0)) fail(400, 'invalid quantity');
  if (q > balanceAt(b.item_id, from) + 1e-9) fail(400, 'not_enough_stock');
  const cost = avgCost(b.item_id);
  tx(() => {
    run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,note,created_by) VALUES(?,?,?,?,?,?,'transfer_out',?,?,?)", b.item_id, from.site_type, from.site_ref, from.site_name, date, -q, cost, `إلى ${to.site_name}${b.note ? ' - ' + b.note : ''}`, req.user.id);
    run("INSERT INTO stock_moves(item_id,site_type,site_ref,site_name,date,qty,kind,unit_cost,note,created_by) VALUES(?,?,?,?,?,?,'transfer_in',?,?,?)", b.item_id, to.site_type, to.site_ref, to.site_name, date, q, cost, `من ${from.site_name}${b.note ? ' - ' + b.note : ''}`, req.user.id);
  });
  return { ok: true };
}));
r.post('/stock/adjust', can('procurement', 'w'), h((req) => {
  const b = req.body, s = parseSite(req.user, b.site), q = num(b.qty);
  if (!q) fail(400, 'invalid quantity');
  if (q < 0 && -q > balanceAt(b.item_id, s) + 1e-9) fail(400, 'not_enough_stock');
  // No price typed: keep the material's average, so its value is not dragged down.
  addMove(b.item_id, s, q, 'adjust', b.unit_cost == null || b.unit_cost === '' ? avgCost(b.item_id) : num(b.unit_cost), b.note, req.user.id, isDate(b.date) ? b.date : todayStr());
  return { ok: true };
}));
