// Contracts: progress claims (مستخلصات) and payments, change orders, expense approvals.
import { t } from './i18n.js';
import { leaveApprovalsHtml, bindLeaveApprovals } from './v_hr.js';
import { $, $$, esc, api, state, can, modal, toast, table, bindRows, today, money, short, pct, icon, confirmDel, printDoc, fdt, projectsList } from './core.js';

const CS = { draft: 'yellow', submitted: 'orange', approved: 'blue', partial: 'blue', paid: 'green', rejected: 'red', pending: 'orange' };
export const cchip = (s, overdue) => `<span class="chip ${overdue ? 'red' : CS[s] || ''}">${esc(t('cs_' + s))}${overdue ? ' · ' + esc(t('overdue')) : ''}</span>`;
const neg = (n) => (n > 0 ? '− ' + money(n) : money(n));
const kpi = (l, v, s, cls = '') => `<div class="kpi"><div><div class="l">${l}</div><div class="v ${cls}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div></div>`;

// ---------- global page: claims + change orders ----------
export async function claims(main, [a, b]) {
  if (a && /^\d+$/.test(a)) return claimView(main, a);
  const tab = a === 'cos' ? 'cos' : 'list';
  main.innerHTML = `<div class="tabs"><button data-t="list" class="${tab === 'list' ? 'on' : ''}">${t('claims')}</button><button data-t="cos" class="${tab === 'cos' ? 'on' : ''}">${t('change_orders')}</button></div><div id="cb"></div>`;
  $$('.tabs button', main).forEach((x) => (x.onclick = () => (location.hash = 'claims/' + x.dataset.t)));
  const el = $('#cb');
  if (tab === 'cos') {
    const cos = await api('/change-orders');
    el.innerHTML = `<div class="card p0">${table(cos, coCols(true), { onRow: true, empty: t('no_cos') })}</div>`;
    bindRows(el, cos, (c) => (location.hash = `projects/${c.project_id}/contract`));
    return;
  }
  const projects = await projectsList();
  el.innerHTML = `<div class="filters"><select id="fp"><option value="">${t('all_projects')}</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>
    <select id="fs"><option value="">${t('all')}</option>${['open', 'overdue', 'draft', 'submitted', 'approved', 'partial', 'paid', 'rejected'].map((s) => `<option value="${s}">${t(s === 'open' ? 'cs_open' : s === 'overdue' ? 'overdue' : 'cs_' + s)}</option>`).join('')}</select></div><div id="cl"></div>`;
  const load = async () => {
    const q = new URLSearchParams({ project_id: $('#fp').value, status: $('#fs').value });
    const rows = await api('/claims?' + q);
    const live = rows.filter((c) => !['draft', 'rejected'].includes(c.status));
    $('#cl').innerHTML = `<div class="kpis">${kpi(t('billed_net'), short(live.reduce((s, c) => s + c.payable, 0)))}${kpi(t('collected'), short(live.reduce((s, c) => s + c.paid, 0)), '', 'pos')}
      ${kpi(t('outstanding'), short(live.reduce((s, c) => s + c.balance, 0)))}${kpi(t('overdue_amount'), short(live.filter((c) => c.overdue).reduce((s, c) => s + c.balance, 0)), '', 'neg')}</div>
      <div class="card p0">${table(rows, claimCols(true), { onRow: true, empty: t('no_claims') })}</div>`;
    bindRows($('#cl'), rows, (c) => (location.hash = 'claims/' + c.id));
  };
  $('#fp').onchange = load; $('#fs').onchange = load;
  load();
}

const claimCols = (withProject) => [
  { label: '#', fmt: (c) => `<b>${c.number}</b>` }, ...(withProject ? [{ label: t('project'), fmt: (c) => esc(c.project_name) }] : []),
  { label: t('date'), k: 'date' }, { label: t('progress'), cls: 'n', fmt: (c) => pct(c.progress_pct) }, { label: t('claim_gross'), cls: 'n', fmt: (c) => money(c.gross) },
  { label: t('net'), cls: 'n', fmt: (c) => money(c.payable) }, { label: t('paid'), cls: 'n', fmt: (c) => money(c.paid) }, { label: t('balance'), cls: 'n', fmt: (c) => `<b>${money(c.balance)}</b>` },
  { label: t('due_date'), fmt: (c) => esc(c.due_date || '—') }, { label: t('status'), fmt: (c) => cchip(c.status, c.overdue) }];
const coCols = (withProject) => [
  { label: '#', fmt: (c) => `<b>${c.number}</b>` }, ...(withProject ? [{ label: t('project'), fmt: (c) => esc(c.project_name) }] : []),
  { label: t('title'), fmt: (c) => `<b>${esc(c.title)}</b>${c.reason ? `<div class="small muted">${esc(c.reason)}</div>` : ''}` },
  { label: t('co_amount'), cls: 'n', fmt: (c) => money(c.amount) }, { label: t('co_cost'), cls: 'n', fmt: (c) => money(c.cost) }, { label: t('co_days'), cls: 'n', fmt: (c) => c.days || 0 },
  { label: t('client_ref'), fmt: (c) => esc(c.client_ref || '') }, { label: t('status'), fmt: (c) => cchip(c.status) }];

// ---------- project tab ----------
export async function contractTab(el, d, reload) {
  const c = await api(`/projects/${d.project.id}/contract`);
  const T = c.totals, w = can('contracts', 'w');
  el.innerHTML = `<div class="kpis">${kpi(t('contract_original'), short(T.original))}${kpi(t('change_orders'), short(T.change_orders), `${T.co_count} · +${T.co_days} ${t('days')}`)}
      ${kpi(t('contract_adjusted'), short(T.adjusted))}${kpi(t('billed_net'), short(T.billed_net), pct(T.adjusted ? (100 * T.billed_gross) / T.adjusted : 0))}
      ${kpi(t('collected'), short(T.collected), '', 'pos')}${kpi(t('outstanding'), short(T.outstanding), T.overdue ? `${t('overdue')}: ${short(T.overdue)}` : '', T.overdue ? 'neg' : '')}
      ${kpi(t('retention_held'), short(T.retention_held))}</div>
    <div class="card"><div class="ph" style="margin:0"><h2 class="grow" style="margin:0">${t('claims')}</h2>
      <span class="small muted">${t('retention')} ${c.project.retention_pct ?? 5}% · ${t('advance_recovery')} ${c.project.advance_pct ?? 0}% · ${t('payment_days')} ${c.project.payment_days ?? 30}</span>
      ${w ? `<button class="btn sm" id="terms">${t('contract_terms')}</button><button class="btn p" id="nc">${icon('plus')} ${t('new_claim')}</button>` : ''}</div></div>
    <div class="card p0" id="ct">${table(c.claims, claimCols(false), { onRow: true, empty: t('no_claims') })}</div>
    <div class="card"><div class="ph" style="margin:0"><h2 class="grow" style="margin:0">${t('change_orders')}</h2>${w ? `<button class="btn p" id="nco">${icon('plus')} ${t('new_co')}</button>` : ''}</div></div>
    <div class="card p0" id="cot">${table(c.change_orders, [...coCols(false), { label: '', fmt: (x) => w && x.status !== 'approved' && x.status !== 'rejected' ? `<button class="btn sm" data-co="${x.id}">${t('co_manage')}</button>` : '' }], { empty: t('no_cos') })}</div>`;
  bindRows($('#ct'), c.claims, (x) => (location.hash = 'claims/' + x.id));
  if (!w) return;
  $('#terms').onclick = () => modal({ title: t('contract_terms'), values: c.project, fields: [
    { name: 'retention_pct', label: `${t('retention')} %`, type: 'number', required: true }, { name: 'advance_pct', label: `${t('advance_recovery')} %`, type: 'number', required: true, help: t('advance_help') },
    { name: 'payment_days', label: t('payment_days'), type: 'number', required: true }],
    onSubmit: async (v) => { await api(`/projects/${d.project.id}/contract-terms`, { method: 'PUT', body: v }); toast(t('saved')); contractTab(el, d, reload); } });
  $('#nc').onclick = () => claimForm(d.project.id, c, null, (id) => (location.hash = 'claims/' + id));
  $('#nco').onclick = () => coForm(d.project.id, null, () => contractTab(el, d, reload));
  $$('[data-co]', el).forEach((b) => (b.onclick = () => coActions(c.change_orders.find((x) => String(x.id) === b.dataset.co), () => { contractTab(el, d, reload); })));
}

function coForm(pid, row, done) {
  modal({ title: row ? t('edit') : t('new_co'), values: row || {}, fields: [
    { name: 'title', label: t('title'), required: true, full: true }, { name: 'description', label: t('description'), type: 'textarea' },
    { name: 'reason', label: t('co_reason') }, { name: 'client_ref', label: t('client_ref') },
    { name: 'amount', label: t('co_amount'), type: 'number', required: true, help: t('co_amount_help') }, { name: 'cost', label: t('co_cost'), type: 'number' },
    { name: 'days', label: t('co_days'), type: 'number' }],
    onSubmit: async (v) => { if (row) await api('/change-orders/' + row.id, { method: 'PUT', body: v }); else await api(`/projects/${pid}/change-orders`, { method: 'POST', body: v }); toast(t('saved')); done(); } });
}

function coActions(co, done) {
  const m = modal({ title: `${t('change_order')} ${co.number}: ${co.title}`, noFooter: true, html: `<p class="muted" style="margin-top:0">${money(co.amount)} · ${co.days || 0} ${t('days')}</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">${co.status === 'draft' ? `<button type="button" class="btn" data-a="submitted">${t('co_submit')}</button>` : ''}
    <button type="button" class="btn p" data-a="approved">${t('co_client_ok')}</button><button type="button" class="btn d" data-a="rejected">${t('co_client_no')}</button>
    <button type="button" class="btn" data-a="edit">${t('edit')}</button><button type="button" class="btn d" data-a="del">${t('del')}</button></div>` });
  $$('[data-a]', m.el).forEach((b) => (b.onclick = () => {
    const a = b.dataset.a; m.close();
    if (a === 'edit') return coForm(co.project_id, co, done);
    if (a === 'del') return confirmDel(async () => { await api('/change-orders/' + co.id, { method: 'DELETE' }); done(); });
    if (a === 'submitted') return api(`/change-orders/${co.id}/status`, { method: 'POST', body: { status: 'submitted' } }).then(done);
    const fields = [{ name: 'date', label: t('date'), type: 'date', required: true, value: today() }, { name: 'note', label: t('notes'), type: 'textarea' }];
    if (a === 'approved') fields.splice(1, 0, { name: 'client_ref', label: t('client_ref'), value: co.client_ref }, { name: 'add_wbs', label: t('co_add_wbs'), type: 'checkbox', value: 1, full: true },
      ...(co.days > 0 ? [{ name: 'extend', label: `${t('co_extend')} (${co.days} ${t('days')})`, type: 'checkbox', value: 1, full: true }] : []));
    modal({ title: t(a === 'approved' ? 'co_client_ok' : 'co_client_no'), fields, onSubmit: async (v) => { await api(`/change-orders/${co.id}/status`, { method: 'POST', body: { ...v, status: a } }); toast(t('saved')); done(); } });
  }));
}

// New or edited claim, with a live calculation as the numbers change.
function claimForm(pid, c, row, done) {
  const P = c?.project || {};
  const fields = [
    { name: 'date', label: t('date'), type: 'date', required: true, value: row?.date || today() },
    { name: 'period_from', label: t('period_from'), type: 'date', value: row?.period_from }, { name: 'period_to', label: t('period_to'), type: 'date', value: row?.period_to || today() },
    { name: 'progress_pct', label: t('cum_progress'), type: 'number', required: true, value: row?.progress_pct ?? c?.actual_pct, help: c ? `${t('wbs_actual_now')}: ${pct(c.actual_pct)}` : '' },
    { name: 'retention_pct', label: `${t('retention')} %`, type: 'number', value: row?.retention_pct ?? P.retention_pct ?? 5 }, { name: 'advance_pct', label: `${t('advance_recovery')} %`, type: 'number', value: row?.advance_pct ?? P.advance_pct ?? 0 },
    { name: 'other_deductions', label: t('other_deductions'), type: 'number', value: row?.other_deductions || 0 }, { name: 'other_note', label: t('other_note'), value: row?.other_note },
    { name: 'gross_override', label: t('gross_override'), type: 'number', help: t('gross_override_help') }, { name: 'notes', label: t('notes'), type: 'textarea', value: row?.notes }];
  const m = modal({ title: row ? `${t('claim')} ${row.number}` : t('new_claim'), wide: true, fields, html: '<div id="cpv" class="cpv"></div>',
    onSubmit: async (v) => {
      if (row) { await api('/claims/' + row.id, { method: 'PUT', body: v }); done(row.id); }
      else { const r = await api(`/projects/${pid}/claims`, { method: 'POST', body: v }); done(r.id); }
      toast(t('saved'));
    } });
  let tm;
  const preview = async () => {
    const v = {}; for (const f of ['progress_pct', 'retention_pct', 'advance_pct', 'other_deductions', 'gross_override']) { const x = m.form.elements[f].value; if (x !== '') v[f] = Number(x); }
    try {
      const r = await api(`/projects/${pid}/claims/preview`, { method: 'POST', body: v });
      const box = $('#cpv', m.el); if (!box) return;
      box.innerHTML = `<table class="kv">${[[t('contract_adjusted'), money(r.contract_total)], [t('work_to_date'), money(r.gross_to_date)], [t('previous_claims'), money(r.previous_gross)],
        [t('claim_gross'), `<b>${money(r.gross)}</b>`], [`${t('retention')} ${r.retention_pct}%`, neg(r.retention)], [`${t('advance_recovery')} ${r.advance_pct}%`, neg(r.advance)],
        [t('other_deductions'), neg(r.other_deductions)], [t('net_claim'), `<b class="${r.net > 0 ? 'pos' : 'neg'}">${money(r.net)}</b>`]].map(([a, b]) => `<tr><th>${a}</th><td class="n">${b}</td></tr>`).join('')}</table>`;
    } catch {}
  };
  m.form.addEventListener('input', () => { clearTimeout(tm); tm = setTimeout(preview, 250); });
  preview();
}

// ---------- claim page ----------
async function claimView(main, id) {
  const c = await api('/claims/' + id);
  const w = can('contracts', 'w');
  const rows = [[t('contract_original'), money(c.contract_original)], ...c.change_orders.map((x) => [`${t('change_order')} ${x.number}: ${esc(x.title)}`, money(x.amount)]),
    [t('contract_adjusted'), money(c.contract_total)], [t('cum_progress'), pct(c.progress_pct)], [t('work_to_date'), money(c.gross_to_date)], [t('previous_claims'), money(c.previous_gross)],
    [t('claim_gross'), `<b>${money(c.gross)}</b>`], [`${t('retention')} ${c.retention_pct}%`, neg(c.retention)], [`${t('advance_recovery')} ${c.advance_pct}%`, neg(c.advance)],
    ...(c.other_deductions ? [[`${t('other_deductions')}${c.other_note ? ' (' + esc(c.other_note) + ')' : ''}`, neg(c.other_deductions)]] : []), [t('net_claim'), `<b>${money(c.net)}</b>`],
    ...(c.approved_amount != null ? [[t('approved_amount'), `<b>${money(c.approved_amount)}</b>`]] : [])];
  const S = c.status;
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#projects/${c.project_id}/contract" class="small">${esc(c.project_name)}</a> / <a href="#claims" class="small">${t('claims')}</a>
      <h2 style="margin:4px 0">${t('claim')} ${c.number} ${cchip(S, c.overdue)}</h2><div class="small muted">${esc(c.date)}${c.period_from ? ` · ${esc(c.period_from)} → ${esc(c.period_to || '')}` : ''}${c.due_date ? ` · ${t('due_date')}: ${esc(c.due_date)}` : ''}</div></div>
    <button class="btn" id="pr">${icon('print')} ${t('print')}</button>
    ${w && S === 'draft' ? `<button class="btn" id="ed">${t('edit')}</button><button class="btn p" data-s="submitted">${t('claim_submit')}</button><button class="btn d" id="dl">${t('del')}</button>` : ''}
    ${w && S === 'submitted' ? `<button class="btn p" data-s="approved">${t('claim_approve')}</button><button class="btn d" data-s="rejected">${t('cs_rejected')}</button>` : ''}
    ${w && ['submitted', 'rejected'].includes(S) && !c.payments.length ? `<button class="btn" data-s="draft">${t('back_to_draft')}</button>` : ''}
    ${w && ['submitted', 'approved', 'partial'].includes(S) ? `<button class="btn p" id="pay">${icon('plus')} ${t('add_payment')}</button>` : ''}</div>
    <div class="kpis">${kpi(t('net'), money(c.payable))}${kpi(t('paid'), money(c.paid), '', 'pos')}${kpi(t('balance'), money(c.balance), c.overdue ? t('overdue') : '', c.overdue ? 'neg' : '')}</div>
    <div class="grid2"><div class="card"><h2>${t('claim_calc')}</h2><table class="kv">${rows.map(([a, b]) => `<tr><th>${a}</th><td class="n">${b}</td></tr>`).join('')}</table>${c.notes ? `<p class="small muted" style="white-space:pre-wrap">${esc(c.notes)}</p>` : ''}</div>
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('payments')}</h2>${table(c.payments, [{ label: t('date'), k: 'date' }, { label: t('amount'), cls: 'n', fmt: (p) => money(p.amount) }, { label: t('pay_method'), k: 'method' }, { label: t('reference'), k: 'reference' },
      { label: '', fmt: (p) => (w ? `<button class="btn sm d" data-dp="${p.id}">${t('del')}</button>` : '') }], { empty: t('no_payments') })}</div></div>`;
  const re = () => claimView(main, id);
  $('#pr').onclick = () => printDoc(`${t('claim')} ${c.number}`, `<table><tr><th>${t('project')}</th><td>${esc(c.project_name)} ${c.project_code ? '(' + esc(c.project_code) + ')' : ''}</td></tr><tr><th>${t('client')}</th><td>${esc(c.client || '')}</td></tr>
      <tr><th>${t('date')}</th><td>${esc(c.date)}</td></tr>${c.period_from ? `<tr><th>${t('period_from')} / ${t('period_to')}</th><td>${esc(c.period_from)} / ${esc(c.period_to || '')}</td></tr>` : ''}</table>
      <h3 style="margin-top:14px">${t('claim_calc')}</h3><table>${rows.map(([a, b]) => `<tr><th style="width:55%">${a}</th><td>${b}</td></tr>`).join('')}</table>
      ${c.payments.length ? `<h3 style="margin-top:14px">${t('payments')}</h3><table><thead><tr><th>${t('date')}</th><th>${t('amount')}</th><th>${t('reference')}</th></tr></thead><tbody>${c.payments.map((p) => `<tr><td>${esc(p.date)}</td><td>${money(p.amount)}</td><td>${esc(p.reference || '')}</td></tr>`).join('')}</tbody></table>` : ''}`, { subtitle: c.project_name });
  if (!w) return;
  if ($('#ed')) $('#ed').onclick = async () => { const ct = await api(`/projects/${c.project_id}/contract`); claimForm(c.project_id, ct, c, re); };
  if ($('#dl')) $('#dl').onclick = () => confirmDel(async () => { await api('/claims/' + id, { method: 'DELETE' }); location.hash = `projects/${c.project_id}/contract`; });
  $$('[data-s]', main).forEach((b) => (b.onclick = () => {
    const s = b.dataset.s;
    const fields = s === 'approved' ? [{ name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'approved_amount', label: t('approved_amount'), type: 'number', value: c.net, help: t('approved_amount_help') }]
      : s === 'submitted' ? [{ name: 'date', label: t('submit_date'), type: 'date', value: today(), required: true }] : s === 'rejected' ? [{ name: 'note', label: t('notes'), type: 'textarea' }] : null;
    if (!fields) return api(`/claims/${id}/status`, { method: 'POST', body: { status: s } }).then(re);
    modal({ title: b.textContent, fields, onSubmit: async (v) => { await api(`/claims/${id}/status`, { method: 'POST', body: { ...v, status: s } }); toast(t('saved')); re(); } });
  }));
  if ($('#pay')) $('#pay').onclick = () => modal({ title: t('add_payment'), html: `<p class="small muted" style="margin-top:0">${t('payment_ledger_note')}</p>`, fields: [
    { name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'amount', label: t('amount'), type: 'number', value: c.balance, required: true },
    { name: 'method', label: t('pay_method'), type: 'select', options: [[t('pm_transfer'), t('pm_transfer')], [t('pm_check'), t('pm_check')], [t('pm_cash'), t('pm_cash')]], value: t('pm_transfer') }, { name: 'reference', label: t('reference') }],
    onSubmit: async (v) => { await api(`/claims/${id}/payments`, { method: 'POST', body: v }); toast(t('saved')); re(); } });
  $$('[data-dp]', main).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/claim-payments/' + b.dataset.dp, { method: 'DELETE' }); re(); })));
}

// ---------- approvals ----------
export async function approvals(main) {
  const d = await api('/approvals');
  const w = can('approvals', 'w');
  const cols = (pending) => [{ label: t('date'), k: 'date' }, { label: t('requester'), fmt: (x) => `<b>${esc(x.requester || '')}</b>` }, { label: t('amount'), cls: 'n', fmt: (x) => `<b>${money(x.amount)}</b>` },
    { label: t('description'), fmt: (x) => `${esc(x.description || '')}<div class="small muted">${esc([x.category, x.party].filter(Boolean).join(' · '))}</div>` },
    { label: t('project'), fmt: (x) => esc(x.project_name || x.equipment_code || t('general')) },
    pending ? { label: '', fmt: (x) => (w ? `<span class="nowrap"><button class="btn sm p" data-ok="${x.id}">${t('approve')}</button> <button class="btn sm d" data-no="${x.id}">${t('cs_rejected')}</button></span>` : '') }
      : { label: t('status'), fmt: (x) => `${cchip(x.status)}<div class="small muted">${esc(x.decider || '')} ${fdt(x.decided_at)}${x.decision_note ? ' · ' + esc(x.decision_note) : ''}</div>` }];
  main.innerHTML = `<div class="card"><p class="muted" style="margin:0">${d.threshold ? t('approval_rule').replace('{n}', money(d.threshold)) : t('approval_off')}</p></div>
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('pending_approvals')} <span class="chip orange">${d.pending.length}</span></h2>${table(d.pending, cols(true), { empty: t('no_pending') })}</div>
    ${leaveApprovalsHtml(d.leaves)}
    ${d.prs?.length ? `<div class="card p0" id="prq"><h2 style="padding:14px 16px 0">${t('purchase_requests')} <span class="chip orange">${d.prs.length}</span></h2>${table(d.prs, [{ label: '#', fmt: (r) => `<b>PR-${r.number}</b>` }, { label: t('date'), k: 'date' },
      { label: t('requester'), fmt: (r) => `<b>${esc(r.requester || '')}</b>` }, { label: t('site'), k: 'site_name' }, { label: t('description'), fmt: (r) => esc((r.summary || '').slice(0, 120)) }, { label: t('est_total'), cls: 'n', fmt: (r) => money(r.est_total) }], { onRow: true })}</div>` : ''}
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('decided')}</h2>${table(d.done, cols(false))}</div>`;
  bindLeaveApprovals(main, () => approvals(main));
  if (d.prs?.length) bindRows($('#prq'), d.prs, (r) => (location.hash = 'procurement/pr/' + r.id));
  const decide = async (id, decision, note) => { await api('/approvals/' + id, { method: 'POST', body: { decision, note } }); toast(t('saved')); state.me.pending_approvals = Math.max(0, (state.me.pending_approvals || 1) - 1); approvals(main); };
  $$('[data-ok]', main).forEach((b) => (b.onclick = () => decide(b.dataset.ok, 'approve')));
  $$('[data-no]', main).forEach((b) => (b.onclick = () => modal({ title: t('cs_rejected'), fields: [{ name: 'note', label: t('reject_reason'), type: 'textarea', required: true }], onSubmit: (v) => decide(b.dataset.no, 'reject', v.note) })));
}
