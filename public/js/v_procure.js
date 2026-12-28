// Procurement & stores: purchase requests, purchase orders, stock per site, materials catalog, suppliers.
import { t } from './i18n.js';
import { download } from './v_eqx.js';
import { $, $$, esc, api, state, can, modal, toast, table, bindRows, today, money, num, icon, confirmDel, printDoc, fdt } from './core.js';

const PS = { pending: 'orange', approved: 'blue', rejected: 'red', ordered: 'green', sent: 'orange', partial: 'blue', received: 'green', cancelled: '' };
const pchip = (s) => `<span class="chip ${PS[s] || ''}">${esc(t('ps_' + s))}</span>`;
const prio = (p) => (p && p !== 'normal' ? `<span class="chip ${p === 'urgent' ? 'red' : 'orange'}">${esc(t(p))}</span>` : '');
const TABS = [['pr', 'purchase_requests'], ['po', 'purchase_orders'], ['stock', 'stock'], ['items', 'items_catalog'], ['suppliers', 'suppliers']];

let cache = {};
const load = async (k, path) => (cache[k] ||= await api(path));
const sites = () => load('sites', '/sites');
const items = () => load('items', '/items');

export async function procurement(main, [tab = 'pr', id]) {
  cache = {};
  if (tab === 'pr' && id) return prView(main, id);
  if (tab === 'po' && id) return poView(main, id);
  const tabs = TABS.filter(([k]) => can('procurement', 'w') || ['pr', 'stock'].includes(k));
  main.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="pb"></div>`;
  $$('.tabs button', main).forEach((b) => (b.onclick = () => (location.hash = 'procurement/' + b.dataset.t)));
  const el = $('#pb');
  return ({ pr: prList, po: poList, stock: stockView, items: itemsView, suppliers: suppliersView }[tab] || prList)(el);
}

// ---- line editor shared by requests and orders ----
function linesEditor(host, its, priceKey, initial = []) {
  host.innerHTML = `<datalist id="itl">${its.filter((i) => i.active).map((i) => `<option value="${esc(i.name)}">`).join('')}</datalist>
    <div class="tw"><table class="lines"><thead><tr><th>${t('item')}</th><th>${t('qty')}</th><th>${t('unit')}</th><th>${t(priceKey === 'price' ? 'unit_price' : 'est_price')}</th><th></th></tr></thead><tbody></tbody></table></div>
    <button type="button" class="btn sm" data-add>${icon('plus')} ${t('add_line')}</button>`;
  const tb = $('tbody', host);
  const add = (l = {}) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input data-k="description" list="itl" placeholder="${t('item')}" value="${esc(l.description || '')}" style="min-width:200px"></td><td><input data-k="qty" placeholder="${t('qty')}" type="number" step="any" min="0" value="${l.qty ?? ''}" style="width:90px"></td>
      <td><input data-k="unit" placeholder="${t('unit')}" value="${esc(l.unit || '')}" style="width:80px"></td><td><input data-k="${priceKey}" placeholder="${t(priceKey === 'price' ? 'unit_price' : 'est_price')}" type="number" step="any" min="0" value="${l[priceKey] ?? ''}" style="width:120px"></td><td><button type="button" class="ib" data-rm>${icon('x')}</button></td>`;
    tb.append(tr);
    $('[data-k=description]', tr).onchange = (e) => { const it = its.find((i) => i.name === e.target.value); if (it && !$('[data-k=unit]', tr).value) $('[data-k=unit]', tr).value = it.unit || ''; };
    $('[data-rm]', tr).onclick = () => tr.remove();
  };
  $('[data-add]', host).onclick = () => add();
  (initial.length ? initial : [{}]).forEach(add);
  return () => $$('tr', tb).map((tr) => {
    const o = {}; $$('input', tr).forEach((i) => (o[i.dataset.k] = i.value));
    const it = its.find((i) => i.name === o.description);
    return { item_id: it?.id || null, description: o.description, qty: Number(o.qty), unit: o.unit, [priceKey]: Number(o[priceKey]) || 0 };
  }).filter((l) => l.description && l.qty > 0);
}

// ---- purchase requests ----
async function prList(el) {
  const rows = await api('/purchase-requests');
  el.innerHTML = `<div class="filters"><select id="fs"><option value="">${t('all')}</option>${['pending', 'approved', 'ordered', 'rejected'].map((s) => `<option value="${s}">${t('ps_' + s)}</option>`).join('')}</select>
    <button class="btn p" id="np" style="margin-inline-start:auto">${icon('plus')} ${t('new_pr')}</button></div><div class="card p0" id="pl"></div>`;
  const draw = () => {
    const f = $('#fs').value, list = rows.filter((r) => !f || r.status === f);
    $('#pl').innerHTML = table(list, [{ label: '#', fmt: (r) => `<b>PR-${r.number}</b>` }, { label: t('date'), k: 'date' }, { label: t('site'), fmt: (r) => esc(r.site_name) }, { label: t('requester'), k: 'requester' },
      { label: t('lines_count'), cls: 'n', k: 'lines' }, { label: t('est_total'), cls: 'n', fmt: (r) => money(r.est_total) }, { label: t('needed_by'), fmt: (r) => `${esc(r.needed_by || '')} ${prio(r.priority)}` }, { label: t('status'), fmt: (r) => pchip(r.status) }], { onRow: true, empty: t('no_prs') });
    bindRows($('#pl'), list, (r) => (location.hash = 'procurement/pr/' + r.id));
  };
  $('#fs').onchange = draw; draw();
  $('#np').onclick = () => prForm();
}

export async function prForm(preset = {}) {
  const [ss, its] = await Promise.all([sites(), items()]);
  let getLines;
  const m = modal({ title: t('new_pr'), wide: true, fields: [
    { name: 'site', label: t('site'), type: 'select', required: true, blank: false, options: ss.map((s) => [s.key, s.name]), value: preset.site || ss.find((s) => s.type === 'project')?.key },
    { name: 'needed_by', label: t('needed_by'), type: 'date' }, { name: 'priority', label: t('priority'), type: 'select', blank: false, options: [['normal', t('normal')], ['high', t('high')], ['urgent', t('urgent')]] },
    { name: 'notes', label: t('notes'), type: 'textarea' }],
    html: `<div id="ple" style="margin-bottom:12px"></div>`,
    onSubmit: async (v) => { const r = await api('/purchase-requests', { method: 'POST', body: { ...v, lines: getLines() } }); if (r.queued) return toast(t('saved_offline')); toast(t('pr_sent')); if (!preset.stay) location.hash = 'procurement/pr/' + r.id; } });
  getLines = linesEditor($('#ple', m.el), its, 'est_price');
}

async function prView(main, id) {
  const r = await api('/purchase-requests/' + id);
  const appr = can('approvals', 'w'), w = can('procurement', 'w');
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#procurement/pr" class="small">${t('purchase_requests')}</a><h2 style="margin:4px 0">PR-${r.number} ${pchip(r.status)} ${prio(r.priority)}</h2>
      <div class="small muted">${esc(r.site_name)} · ${esc(r.requester || '')} · ${esc(r.date)}${r.needed_by ? ` · ${t('needed_by')}: ${esc(r.needed_by)}` : ''}</div></div>
    ${appr && r.status === 'pending' ? `<button class="btn p" id="ok">${t('approve')}</button><button class="btn d" id="no">${t('cs_rejected')}</button>` : ''}
    ${w && ['approved', 'ordered'].includes(r.status) ? `<button class="btn p" id="mk">${icon('plus')} ${t('make_po')}</button>` : ''}
    ${(w || r.status === 'pending') && !r.orders.some((o) => o.status !== 'cancelled') ? `<button class="btn d" id="dl">${t('del')}</button>` : ''}</div>
    <div class="card p0">${table(r.lines, [{ label: t('item'), fmt: (l) => `<b>${esc(l.description)}</b>${l.code ? `<div class="small muted">${esc(l.code)}</div>` : ''}` }, { label: t('qty'), cls: 'n', fmt: (l) => `${num(l.qty)} ${esc(l.unit || '')}` },
      { label: t('stock_at_site'), cls: 'n', fmt: (l) => (l.stock_here != null ? `${num(l.stock_here)} ${esc(l.unit || '')}` : '—') }, { label: t('est_price'), cls: 'n', fmt: (l) => money(l.est_price) }, { label: t('total'), cls: 'n', fmt: (l) => money(l.qty * l.est_price) }])}</div>
    ${r.notes ? `<div class="card"><b>${t('notes')}</b><p style="white-space:pre-wrap;margin:6px 0 0">${esc(r.notes)}</p></div>` : ''}
    ${r.decider ? `<div class="card small">${t('decided_by')}: <b>${esc(r.decider)}</b> ${fdt(r.decided_at)} ${r.decision_note ? '· ' + esc(r.decision_note) : ''}</div>` : ''}
    ${r.orders.length ? `<div class="card"><h2>${t('purchase_orders')}</h2>${r.orders.map((o) => `<a class="chip blue" style="margin:3px" href="#procurement/po/${o.id}">PO-${o.number} · ${esc(o.supplier || '')} · ${esc(t('ps_' + o.status))}</a>`).join('')}</div>` : ''}`;
  const re = () => prView(main, id);
  if ($('#ok')) $('#ok').onclick = async () => { await api(`/purchase-requests/${id}/decision`, { method: 'POST', body: { decision: 'approve' } }); toast(t('saved')); re(); };
  if ($('#no')) $('#no').onclick = () => modal({ title: t('cs_rejected'), fields: [{ name: 'note', label: t('reject_reason'), type: 'textarea', required: true }], onSubmit: async (v) => { await api(`/purchase-requests/${id}/decision`, { method: 'POST', body: { decision: 'reject', note: v.note } }); re(); } });
  if ($('#dl')) $('#dl').onclick = () => confirmDel(async () => { await api('/purchase-requests/' + id, { method: 'DELETE' }); location.hash = 'procurement/pr'; });
  if ($('#mk')) $('#mk').onclick = () => poForm({ pr: r });
}

// ---- purchase orders ----
async function poList(el) {
  const rows = await api('/purchase-orders');
  el.innerHTML = `<div class="filters"><select id="fs"><option value="">${t('all')}</option>${['sent', 'partial', 'received', 'cancelled'].map((s) => `<option value="${s}">${t('ps_' + s)}</option>`).join('')}</select>
    <button class="btn p" id="np" style="margin-inline-start:auto">${icon('plus')} ${t('new_po')}</button></div><div class="card p0" id="pl"></div>`;
  const draw = () => {
    const f = $('#fs').value, list = rows.filter((r) => !f || r.status === f);
    $('#pl').innerHTML = table(list, [{ label: '#', fmt: (r) => `<b>PO-${r.number}</b>` }, { label: t('date'), k: 'date' }, { label: t('supplier'), k: 'supplier' }, { label: t('site'), k: 'site_name' },
      { label: t('total'), cls: 'n', fmt: (r) => money(r.total) }, { label: t('received_value'), cls: 'n', fmt: (r) => money(r.received_value) }, { label: t('status'), fmt: (r) => pchip(r.status) }], { onRow: true, empty: t('no_pos') });
    bindRows($('#pl'), list, (r) => (location.hash = 'procurement/po/' + r.id));
  };
  $('#fs').onchange = draw; draw();
  $('#np').onclick = () => poForm({});
}

async function poForm({ pr }) {
  const [ss, its, sups] = await Promise.all([sites(), items(), load('sups', '/suppliers')]);
  let getLines;
  const m = modal({ title: pr ? `${t('make_po')} (PR-${pr.number})` : t('new_po'), wide: true, fields: [
    { name: 'supplier_id', label: t('supplier'), type: 'select', required: true, options: sups.filter((s) => s.active).map((s) => [s.id, s.name]) },
    { name: 'site', label: t('deliver_to'), type: 'select', required: true, blank: false, options: ss.map((s) => [s.key, s.name]), value: pr ? `${pr.site_type}:${pr.site_ref}` : undefined },
    { name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'expected_date', label: t('expected_date'), type: 'date' }, { name: 'notes', label: t('notes'), type: 'textarea' }],
    html: `<div id="ple" style="margin-bottom:12px"></div>`,
    onSubmit: async (v) => { const r = await api('/purchase-orders', { method: 'POST', body: { ...v, pr_id: pr?.id, lines: getLines() } }); toast(t('saved')); location.hash = 'procurement/po/' + r.id; } });
  getLines = linesEditor($('#ple', m.el), its, 'price', pr ? pr.lines.map((l) => ({ description: l.description, qty: l.qty, unit: l.unit, price: l.est_price })) : []);
}

async function poView(main, id) {
  const o = await api('/purchase-orders/' + id);
  const w = can('procurement', 'w');
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#procurement/po" class="small">${t('purchase_orders')}</a><h2 style="margin:4px 0">PO-${o.number} ${pchip(o.status)}</h2>
      <div class="small muted">${esc(o.supplier || '')} · ${t('deliver_to')}: ${esc(o.site_name)} · ${esc(o.date)}${o.pr_number ? ` · <a href="#procurement/pr/${o.pr_id}">PR-${o.pr_number}</a>` : ''}</div></div>
    <button class="btn" id="pr">${icon('print')} ${t('print')}</button>
    ${w && ['sent', 'partial'].includes(o.status) ? `<button class="btn p" id="rc">${t('receive_goods')}</button>` : ''}${w && o.status === 'sent' ? `<button class="btn d" id="cx">${t('cancel_po')}</button>` : ''}</div>
    <div class="card p0">${table(o.lines, [{ label: t('item'), fmt: (l) => `<b>${esc(l.description)}</b>` }, { label: t('qty'), cls: 'n', fmt: (l) => `${num(l.qty)} ${esc(l.unit || '')}` }, { label: t('unit_price'), cls: 'n', fmt: (l) => money(l.price) },
      { label: t('total'), cls: 'n', fmt: (l) => money(l.qty * l.price) }, { label: t('received_qty'), cls: 'n', fmt: (l) => `${num(l.received_qty)} / ${num(l.qty)}` }], { foot: [{ html: t('total') }, {}, {}, { html: `<b>${money(o.total)}</b>`, cls: 'n' }, { html: money(o.received_value), cls: 'n' }] })}</div>
    ${o.receipts.length ? `<div class="card p0"><h2 style="padding:14px 16px 0">${t('receipts')}</h2>${table(o.receipts, [{ label: t('date'), k: 'date' }, { label: t('item'), k: 'item' }, { label: t('qty'), cls: 'n', fmt: (x) => num(x.qty) }, { label: t('by'), k: 'user_name' }])}</div>` : ''}
    ${o.ledger.length ? `<p class="small muted">${t('po_ledger_note')}: ${o.ledger.map((x) => money(x.amount)).join(' + ')}</p>` : ''}`;
  const re = () => poView(main, id);
  $('#pr').onclick = () => printDoc(`${t('purchase_order')} PO-${o.number}`, `<table><tr><th>${t('supplier')}</th><td>${esc(o.supplier || '')} ${esc(o.supplier_phone || '')}</td></tr><tr><th>${t('deliver_to')}</th><td>${esc(o.site_name)}</td></tr>
    <tr><th>${t('date')}</th><td>${esc(o.date)}</td></tr>${o.expected_date ? `<tr><th>${t('expected_date')}</th><td>${esc(o.expected_date)}</td></tr>` : ''}</table>
    <table style="margin-top:12px"><thead><tr><th>#</th><th>${t('item')}</th><th>${t('qty')}</th><th>${t('unit')}</th><th>${t('unit_price')}</th><th>${t('total')}</th></tr></thead><tbody>
    ${o.lines.map((l, i) => `<tr><td>${i + 1}</td><td>${esc(l.description)}</td><td>${num(l.qty)}</td><td>${esc(l.unit || '')}</td><td>${money(l.price)}</td><td>${money(l.qty * l.price)}</td></tr>`).join('')}</tbody>
    <tfoot><tr><td colspan="5">${t('total')}</td><td>${money(o.total)}</td></tr></tfoot></table>${o.notes ? `<p>${esc(o.notes)}</p>` : ''}`, { subtitle: o.supplier || '' });
  if ($('#cx')) $('#cx').onclick = () => confirmDel(async () => { await api(`/purchase-orders/${id}/cancel`, { method: 'POST' }); re(); }, t('cancel_po_q'));
  if ($('#rc')) $('#rc').onclick = () => {
    const open = o.lines.filter((l) => l.qty - l.received_qty > 0);
    const m = modal({ title: t('receive_goods'), html: `<p class="small muted" style="margin-top:0">${t('receive_help')}</p><div class="tw"><table class="lines"><thead><tr><th>${t('item')}</th><th>${t('remaining')}</th><th>${t('received_now')}</th></tr></thead><tbody>
        ${open.map((l) => `<tr><td>${esc(l.description)}</td><td>${num(l.qty - l.received_qty)} ${esc(l.unit || '')}</td><td><input type="number" step="any" min="0" max="${l.qty - l.received_qty}" data-l="${l.id}" value="${l.qty - l.received_qty}" style="width:110px"></td></tr>`).join('')}</tbody></table></div>`,
      fields: [{ name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'note', label: t('notes') }],
      onSubmit: async (v) => { await api(`/purchase-orders/${id}/receive`, { method: 'POST', body: { ...v, lines: $$('[data-l]', m.el).map((i) => ({ id: Number(i.dataset.l), qty: Number(i.value) || 0 })) } }); toast(t('saved')); re(); } });
  };
}

// ---- stock ----
async function stockView(el) {
  const [ss, rows] = await Promise.all([sites(), api('/stock')]);
  const w = can('procurement', 'w');
  el.innerHTML = `<div class="filters"><select id="fs"><option value="">${t('all_sites')}</option>${ss.map((s) => `<option value="${esc(s.key)}">${esc(s.name)}</option>`).join('')}</select>
    <label style="display:flex;gap:6px;align-items:center"><input type="checkbox" id="lo"> ${t('low_only')}</label>
    <span style="margin-inline-start:auto;display:flex;gap:8px;flex-wrap:wrap">${w ? `<button class="btn p" id="ni">${icon('plus')} ${t('new_item')}</button><button class="btn" id="im">${icon('up')} ${t('import_xlsx')}</button>` : ''}<button class="btn" id="is">${t('issue_material')}</button>${w ? `<button class="btn" id="tr">${t('transfer')}</button><button class="btn" id="ad">${t('adjust')}</button>` : ''}<button class="btn" id="mv">${t('stock_moves')}</button>${can('settings', 'w') ? `<button class="btn" id="nst">${icon('plus')} ${t('new_store')}</button>` : ''}</span></div>
    <div id="sk"></div>`;
  const draw = () => {
    const f = $('#fs').value, lo = $('#lo').checked, list = rows.filter((r) => (!f || r.site === f) && (!lo || r.low));
    $('#sk').innerHTML = `<div class="kpis"><div class="kpi"><div><div class="l">${t('stock_value')}</div><div class="v">${money(list.reduce((a, r) => a + r.value, 0))}</div></div></div>
      <div class="kpi"><div><div class="l">${t('low_items')}</div><div class="v ${list.some((r) => r.low) ? 'neg' : ''}">${list.filter((r) => r.low).length}</div></div></div></div>
      <div class="card p0">${table(list, [{ label: t('item'), fmt: (r) => `<b>${esc(r.name)}</b>${r.code ? `<div class="small muted">${esc(r.code)}</div>` : ''}` }, { label: t('site'), k: 'site_name' },
        { label: t('balance_qty'), cls: 'n', fmt: (r) => `<b class="${r.low ? 'neg' : ''}">${num(r.qty)}</b> ${esc(r.unit || '')}` }, { label: t('min_qty'), cls: 'n', fmt: (r) => (r.min_qty ? num(r.min_qty) : '—') },
        { label: t('avg_cost'), cls: 'n', fmt: (r) => money(r.avg_cost) }, { label: t('value'), cls: 'n', fmt: (r) => money(r.value) }, { label: t('status'), fmt: (r) => (r.low ? `<span class="chip red">${t('low_stock')}</span>` : '') }], { empty: t('no_stock') })}</div>`;
  };
  $('#fs').onchange = draw; $('#lo').onchange = draw; draw();
  const its = await items();
  const itemField = { name: 'item_id', label: t('item'), type: 'select', required: true, options: its.filter((i) => i.active).map((i) => [i.id, `${i.name} (${i.unit || ''})`]) };
  const siteField = (name, label, filter = () => true) => ({ name, label, type: 'select', required: true, blank: false, options: ss.filter(filter).map((s) => [s.key, s.name]), value: $('#fs').value || undefined });
  const done = () => { toast(t('saved')); procurement($('#main'), ['stock']); };
  if ($('#nst')) $('#nst').onclick = () => modal({ title: t('new_store'), html: `<p class="small muted" style="margin-top:0">${t('new_store_help')}</p>`, fields: [{ name: 'name', label: t('store_name'), required: true }],
    onSubmit: async (v) => { const list = [...(state.me.lists?.locations || []), v.name.trim()]; await api('/settings', { method: 'PUT', body: { lists: { locations: list } } }); state.me.lists = { ...state.me.lists, locations: list }; cache.sites = null; toast(t('saved')); procurement($('#main'), ['stock']); } });
  $('#is').onclick = () => modal({ title: t('issue_material'), html: `<p class="small muted" style="margin-top:0">${t('issue_help')}</p>`, fields: [siteField('site', t('site'), (s) => w || s.type === 'project'), itemField, { name: 'qty', label: t('qty'), type: 'number', required: true },
    { name: 'date', label: t('date'), type: 'date', value: today() }, { name: 'note', label: t('used_for'), full: true }], onSubmit: async (v) => { await api('/stock/issue', { method: 'POST', body: v }); done(); } });
  if ($('#tr')) $('#tr').onclick = () => modal({ title: t('transfer'), fields: [siteField('from', t('from_site')), siteField('to', t('to_site')), itemField, { name: 'qty', label: t('qty'), type: 'number', required: true }, { name: 'date', label: t('date'), type: 'date', value: today() }, { name: 'note', label: t('notes') }],
    onSubmit: async (v) => { await api('/stock/transfer', { method: 'POST', body: v }); done(); } });
  if ($('#ad')) $('#ad').onclick = () => modal({ title: t('adjust'), html: `<p class="small muted" style="margin-top:0">${t('adjust_help')}</p>`, fields: [siteField('site', t('site')), itemField, { name: 'qty', label: t('qty_change'), type: 'number', required: true }, { name: 'unit_cost', label: t('unit_price'), type: 'number' }, { name: 'note', label: t('notes'), required: true }],
    onSubmit: async (v) => { await api('/stock/adjust', { method: 'POST', body: v }); done(); } });
  if ($('#ni')) { $('#ni').onclick = () => itemForm(ss, 'stock', $('#fs').value); $('#im').onclick = () => importForm(ss, 'stock', $('#fs').value); }
  $('#mv').onclick = async () => {
    const mv = await api('/stock/moves' + ($('#fs').value ? '?site=' + encodeURIComponent($('#fs').value) : ''));
    modal({ title: t('stock_moves'), wide: true, noFooter: true, html: table(mv, [{ label: t('date'), k: 'date' }, { label: t('item'), k: 'item' }, { label: t('site'), k: 'site_name' }, { label: t('kind'), fmt: (x) => esc(t('mk_' + x.kind)) },
      { label: t('qty'), cls: 'n', fmt: (x) => `<b class="${x.qty < 0 ? 'neg' : 'pos'}">${x.qty > 0 ? '+' : ''}${num(x.qty)}</b> ${esc(x.unit || '')}` }, { label: t('notes'), fmt: (x) => esc(x.note || '') }, { label: t('by'), k: 'user_name' }]) });
  };
}

// ---- catalog & suppliers ----
const ITEM_FIELDS = () => [{ name: 'name', label: t('name'), required: true }, { name: 'code', label: t('code') }, { name: 'unit', label: t('unit') }, { name: 'category', label: t('category') },
  { name: 'min_qty', label: t('min_qty'), type: 'number', help: t('min_qty_help') }];
const NOTES = () => ({ name: 'notes', label: t('notes'), type: 'textarea' });
const storeOpts = (ss) => ss.map((s) => [s.key, s.type === 'project' ? `${s.name} (${t('project')})` : s.name]);
// The store of a new material: always asked, unless there is only one.
const storeField = (ss, value, required = true) => ({ name: 'site', label: t('store'), type: 'select', required, blank: t('choose_store'), options: storeOpts(ss), value: value || (required && ss.length === 1 ? ss[0].key : '') });

function itemForm(ss, tab, site) {
  modal({ title: t('new_item'), html: `<p class="small muted" style="margin-top:0">${t('new_item_help')}</p>`, fields: [storeField(ss, site), ...ITEM_FIELDS(),
    { name: 'qty', label: t('opening_qty'), type: 'number', attrs: 'min="0"' }, { name: 'unit_cost', label: t('unit_price'), type: 'number', attrs: 'min="0"' }, NOTES()],
  onSubmit: async (v) => { await api('/items', { method: 'POST', body: v }); toast(t('saved')); procurement($('#main'), [tab]); } });
}

// Many materials at once from an Excel file: read it, show what will happen to each row, then save.
function importForm(ss, tab, site) {
  let rows = null, plan = [];
  const m = modal({ title: t('import_xlsx'), wide: true, okText: t('import_do'), html: `<p style="margin-top:0">${t('import_help')} <a href="#" data-tpl>${icon('down2').replace('<svg', '<svg width="15" height="15"')} ${t('import_tpl')}</a></p>
      <div class="fg"><label class="f">${t('import_file')}<input type="file" data-file accept=".xlsx"></label>
        <label class="f">${t('import_store')}<select data-site><option value="">${t('choose_store')}</option>${storeOpts(ss).map(([k, l]) => `<option value="${esc(k)}" ${k === site || ss.length === 1 ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>
        <label class="f">${t('import_mode')}<select data-mode><option value="add">${t('import_add')}</option><option value="set">${t('import_set')}</option></select></label></div>
      <div data-pv style="margin-top:14px"></div>`,
    onSubmit: async () => {
      const ok = plan.filter((x) => !x.errors.length).map((x) => x.i);
      const r = await api('/items/import', { method: 'POST', body: { mode: mode.value, rows: payload().filter((_, i) => ok.includes(i)) } });
      toast(t('import_done').replace('{a}', r.created).replace('{b}', r.updated)); procurement($('#main'), [tab]);
    } });
  const file = $('[data-file]', m.el), store = $('[data-site]', m.el), mode = $('[data-mode]', m.el), pv = $('[data-pv]', m.el), btn = $('[type=submit]', m.el), err = $('.err', m.el);
  btn.disabled = true;
  const show = (e) => { err.textContent = e?.message || ''; err.hidden = !e; };
  // Rows whose store cell is empty go to the store chosen above; a store name the system does not know is never guessed.
  const payload = () => rows.map((r) => ({ ...r, site: r.site || (r.store_text ? null : store.value) || null }));
  const draw = async () => {
    if (!rows) return;
    btn.disabled = true;
    try { plan = (await api('/items/import', { method: 'POST', body: { dry: true, mode: mode.value, rows: payload() } })).rows.map((x, i) => ({ ...x, i })); show(); } catch (e) { return show(e); }
    const bad = plan.filter((x) => x.errors.length), ok = plan.length - bad.length, fresh = plan.filter((x) => x.is_new).length;
    const list = [...bad, ...plan.filter((x) => !x.errors.length)];
    pv.innerHTML = `<div style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px"><span class="chip green">${t('import_new')}: ${fresh}</span><span class="chip blue">${t('import_exist')}: ${ok - fresh}</span>${bad.length ? `<span class="chip red">${t('import_bad')}: ${bad.length}</span>` : ''}</div>
      <div class="tw imp" style="max-height:44vh;overflow:auto"><table class="stack"><thead><tr><th>${t('import_row')}</th><th>${t('item')}</th><th>${t('store')}</th><th class="n">${t('qty')}</th><th class="n">${t('import_balance')}</th><th class="n">${t('unit_price')}</th><th>${t('status')}</th></tr></thead><tbody>
      ${list.map((x) => `<tr class="${x.errors.length ? 'imp-bad' : ''}"><td data-l="${t('import_row')}">${x.n}</td><td data-l="${t('item')}"><span><b>${esc(x.name || '—')}</b>${x.code ? ` <span class="small muted">${esc(x.code)}</span>` : ''}</span></td>
        <td data-l="${t('store')}"><select data-row="${x.i}"><option value="">${esc(x.store_text || t('choose_store'))}</option>${storeOpts(ss).map(([k, l]) => `<option value="${esc(k)}" ${k === x.site ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></td>
        <td class="n" data-l="${t('qty')}">${x.qty == null ? '—' : `${qn(x.qty)} ${esc(x.unit || '')}`}</td><td class="n" data-l="${t('import_balance')}">${x.errors.length ? '—' : `<bdi dir="ltr">${qn(x.before)} → <b>${qn(x.after)}</b></bdi>`}</td><td class="n" data-l="${t('unit_price')}">${x.unit_cost == null ? '—' : money(x.unit_cost)}</td>
        <td data-l="${t('status')}">${x.errors.length ? `<span class="neg small">${x.errors.map((k) => esc(t('imp_' + k)) + (k === 'code_used' ? `: ${esc(x.other)}` : '')).join('، ')}</span>` : `<span class="chip ${x.is_new ? 'green' : 'blue'}">${t(x.is_new ? 'import_new' : 'import_exist')}</span>`}</td></tr>`).join('')}</tbody></table></div>
      ${bad.length ? `<p class="small neg" style="margin:8px 0 0">${t('import_bad_help')}</p>` : ''}`;
    btn.disabled = !ok; btn.textContent = `${t('import_do')} (${ok})`;
    $$('[data-row]', pv).forEach((x) => (x.onchange = () => { rows[x.dataset.row].site = x.value || null; draw(); }));
  };
  file.onchange = async () => {
    rows = null; pv.innerHTML = ''; btn.disabled = true; show();
    if (!file.files[0]) return;
    const fd = new FormData(); fd.append('file', file.files[0]);
    try { rows = (await api('/items/import/read', { method: 'POST', form: fd })).rows; } catch (e) { file.value = ''; return show(e); }
    draw();
  };
  store.onchange = mode.onchange = draw;
  $('[data-tpl]', m.el).onclick = (e) => { e.preventDefault(); download('/items/template', 'materials.xlsx').catch(show); };
}
const qn = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 3 }).format(n || 0);

async function itemsView(el) {
  const [its, ss, stock] = await Promise.all([api('/items'), sites(), api('/stock')]);
  const where = (i) => stock.filter((x) => x.item_id === i.id);
  el.innerHTML = `<div class="filters"><input type="search" id="q" placeholder="${t('search')}"><select id="fs"><option value="">${t('all_stores')}</option>${storeOpts(ss).map(([k, l]) => `<option value="${esc(k)}">${esc(l)}</option>`).join('')}</select>
    <span style="margin-inline-start:auto;display:flex;gap:8px"><button class="btn" id="im">${icon('up')} ${t('import_xlsx')}</button><button class="btn p" id="ni">${icon('plus')} ${t('new_item')}</button></span></div><div class="card p0" id="il"></div>`;
  const draw = () => {
    const q = $('#q').value.trim().toLowerCase(), f = $('#fs').value;
    const list = its.filter((i) => i.active && (!q || `${i.name} ${i.code || ''} ${i.category || ''}`.toLowerCase().includes(q)) && (!f || where(i).some((x) => x.site === f)));
    $('#il').innerHTML = table(list, [{ label: t('code'), k: 'code' }, { label: t('name'), fmt: (i) => `<b>${esc(i.name)}</b>` }, { label: t('unit'), k: 'unit' }, { label: t('category'), k: 'category' },
      { label: t('store'), fmt: (i) => `<span>${where(i).map((x) => `<span class="chip" style="margin:2px">${esc(x.site_name)}: ${qn(x.qty)}</span>`).join('') || `<span class="small muted">${t('no_store_yet')}</span>`}</span>` },
      { label: t('min_qty'), cls: 'n', fmt: (i) => (i.min_qty ? num(i.min_qty) : '—') }, { label: t('total_stock'), cls: 'n', fmt: (i) => qn(i.stock) }], { onRow: true });
    bindRows($('#il'), list, (i) => modal({ title: i.name, fields: [...ITEM_FIELDS(), { ...storeField(ss, '', false), label: t('add_to_store') }, { name: 'qty', label: t('add_qty'), type: 'number', attrs: 'min="0"' }, { name: 'unit_cost', label: t('unit_price'), type: 'number', attrs: 'min="0"' }, NOTES()], values: i,
      onSubmit: async ({ site, qty, unit_cost, ...v }) => {
        if (qty && !site) throw new Error(t('e_store_required'));
        if (site && !qty) throw new Error(t('add_qty_missing'));
        await api('/items/' + i.id, { method: 'PUT', body: v });
        if (qty) await api('/stock/adjust', { method: 'POST', body: { item_id: i.id, site, qty, unit_cost, note: t('add_to_store') } });
        toast(t('saved')); procurement($('#main'), ['items']);
      } }));
  };
  $('#q').oninput = draw; $('#fs').onchange = draw; draw();
  $('#ni').onclick = () => itemForm(ss, 'items', $('#fs').value);
  $('#im').onclick = () => importForm(ss, 'items', $('#fs').value);
}

async function suppliersView(el) {
  const sups = await api('/suppliers');
  const fields = [{ name: 'name', label: t('name'), required: true }, { name: 'category', label: t('category') }, { name: 'phone', label: t('phone') }, { name: 'email', label: t('email'), type: 'email' }, { name: 'address', label: t('address'), full: true }, { name: 'notes', label: t('notes'), type: 'textarea' }];
  el.innerHTML = `<div class="filters"><button class="btn p" id="ns" style="margin-inline-start:auto">${icon('plus')} ${t('new_supplier')}</button></div><div class="card p0">${table(sups.filter((s) => s.active), [
    { label: t('name'), fmt: (s) => `<b>${esc(s.name)}</b>` }, { label: t('category'), k: 'category' }, { label: t('phone'), k: 'phone' }, { label: t('orders_count'), cls: 'n', k: 'orders' }, { label: t('total'), cls: 'n', fmt: (s) => money(s.total) }], { onRow: true })}</div>`;
  bindRows(el, sups.filter((s) => s.active), (s) => modal({ title: s.name, fields, values: s, onSubmit: async (v) => { await api('/suppliers/' + s.id, { method: 'PUT', body: v }); toast(t('saved')); procurement($('#main'), ['suppliers']); } }));
  $('#ns').onclick = () => modal({ title: t('new_supplier'), fields, onSubmit: async (v) => { await api('/suppliers', { method: 'POST', body: v }); toast(t('saved')); procurement($('#main'), ['suppliers']); } });
}
