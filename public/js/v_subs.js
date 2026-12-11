// Subcontractors: list with ratings, subcontractor file (contracts, ratings), subcontract page (claims and payments).
import { t } from './i18n.js';
import { $, $$, esc, api, can, modal, toast, table, bindRows, today, money, short, pct, icon, confirmDel, projectsList } from './core.js';

const stars = (v) => (v ? `<span class="stars" title="${(Math.round(v * 10) / 10).toFixed(1)}">${'★'.repeat(Math.round(v))}${'☆'.repeat(5 - Math.round(v))}</span> <span class="small muted">${(Math.round(v * 10) / 10).toFixed(1)}</span>` : `<span class="small muted">—</span>`);
const SS = { pending: 'orange', approved: 'blue', paid: 'green', active: 'blue', completed: 'green', terminated: 'red' };
const schip = (s) => `<span class="chip ${SS[s] || ''}">${esc(t('ss_' + s))}</span>`;
const kpi = (l, v, cls = '') => `<div class="kpi"><div><div class="l">${l}</div><div class="v ${cls}">${v}</div></div></div>`;
const SF = () => [{ name: 'name', label: t('name'), required: true }, { name: 'trade', label: t('trade') }, { name: 'phone', label: t('phone') }, { name: 'email', label: t('email'), type: 'email' }, { name: 'address', label: t('address'), full: true }, { name: 'notes', label: t('notes'), type: 'textarea' }];

export async function subcontractors(main, [a, b]) {
  if (a === 'c' && b) return contractView(main, b);
  if (a) return subView(main, a);
  const list = await api('/subcontractors');
  const w = can('subcontracts', 'w');
  main.innerHTML = `<div class="filters"><input type="search" id="q" placeholder="${t('search')}">${w ? `<button class="btn p" id="ns" style="margin-inline-start:auto">${icon('plus')} ${t('new_subcontractor')}</button>` : ''}</div><div class="card p0" id="sl"></div>`;
  const draw = (q = '') => {
    const rows = list.filter((s) => s.active && (!q || `${s.name} ${s.trade}`.includes(q)));
    $('#sl').innerHTML = table(rows, [{ label: t('name'), fmt: (s) => `<b>${esc(s.name)}</b>` }, { label: t('trade'), k: 'trade' }, { label: t('phone'), k: 'phone' },
      { label: t('contracts_count'), cls: 'n', k: 'contracts' }, { label: t('contracts_value'), cls: 'n', fmt: (s) => money(s.value) }, { label: t('rating'), fmt: (s) => stars(s.rating) }], { onRow: true, empty: t('nothing') });
    bindRows($('#sl'), rows, (s) => (location.hash = 'subcontractors/' + s.id));
  };
  $('#q').oninput = (e) => draw(e.target.value); draw();
  if ($('#ns')) $('#ns').onclick = () => modal({ title: t('new_subcontractor'), fields: SF(), onSubmit: async (v) => { const r = await api('/subcontractors', { method: 'POST', body: v }); location.hash = 'subcontractors/' + r.id; } });
}

async function subView(main, id) {
  const s = await api('/subcontractors/' + id);
  const w = can('subcontracts', 'w');
  const tot = s.contracts.reduce((a, c) => ({ v: a.v + (c.value || 0), n: a.n + c.claimed_net, p: a.p + c.paid, r: a.r + c.retention_held }), { v: 0, n: 0, p: 0, r: 0 });
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#subcontractors" class="small">${t('subcontractors')}</a><h2 style="margin:4px 0">${esc(s.name)}</h2>
      <div class="small muted">${esc([s.trade, s.phone, s.email].filter(Boolean).join(' · '))}</div></div>
    ${w ? `<button class="btn" id="ed">${t('edit')}</button><button class="btn" id="rt">★ ${t('add_rating')}</button><button class="btn p" id="nc">${icon('plus')} ${t('new_subcontract')}</button>` : ''}</div>
    <div class="kpis">${kpi(t('contracts_value'), short(tot.v))}${kpi(t('claimed_net'), short(tot.n))}${kpi(t('paid'), short(tot.p), 'pos')}${kpi(t('unpaid'), short(tot.n - tot.p))}${kpi(t('retention_held'), short(tot.r))}
      <div class="kpi"><div><div class="l">${t('rating')} (${s.rating.n || 0})</div><div class="v" style="font-size:18px">${stars(s.rating.avg)}</div>
      ${s.rating.n ? `<div class="s">${t('r_quality')} ${s.rating.q.toFixed(1)} · ${t('r_time')} ${s.rating.t.toFixed(1)} · ${t('r_safety')} ${s.rating.s.toFixed(1)}</div>` : ''}</div></div></div>
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('subcontracts')}</h2><div id="cl">${table(s.contracts, [{ label: t('title'), fmt: (c) => `<b>${esc(c.title)}</b>` }, { label: t('project'), k: 'project_name' },
      { label: t('value'), cls: 'n', fmt: (c) => money(c.value) }, { label: t('progress'), cls: 'n', fmt: (c) => pct(c.progress) }, { label: t('paid'), cls: 'n', fmt: (c) => money(c.paid) }, { label: t('unpaid'), cls: 'n', fmt: (c) => money(c.unpaid) }, { label: t('status'), fmt: (c) => schip(c.status) }], { onRow: true })}</div></div>
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('ratings')}</h2>${table(s.ratings, [{ label: t('date'), k: 'date' }, { label: t('subcontract'), k: 'contract_title' },
      { label: t('r_quality'), cls: 'n', k: 'quality' }, { label: t('r_time'), cls: 'n', k: 'time' }, { label: t('r_safety'), cls: 'n', k: 'safety' }, { label: t('notes'), k: 'comment' }, { label: t('by'), k: 'user_name' }])}</div>`;
  bindRows($('#cl'), s.contracts, (c) => (location.hash = 'subcontractors/c/' + c.id));
  if (!w) return;
  const re = () => subView(main, id);
  $('#ed').onclick = () => modal({ title: s.name, fields: SF(), values: s, onSubmit: async (v) => { await api('/subcontractors/' + id, { method: 'PUT', body: v }); re(); } });
  $('#rt').onclick = () => {
    const sc = [1, 2, 3, 4, 5].map((n) => [n, '★'.repeat(n)]);
    modal({ title: t('add_rating'), fields: [{ name: 'subcontract_id', label: t('subcontract'), type: 'select', options: s.contracts.map((c) => [c.id, c.title]) },
      { name: 'quality', label: t('r_quality'), type: 'select', blank: false, options: sc, value: 4 }, { name: 'time', label: t('r_time'), type: 'select', blank: false, options: sc, value: 4 },
      { name: 'safety', label: t('r_safety'), type: 'select', blank: false, options: sc, value: 4 }, { name: 'comment', label: t('notes'), type: 'textarea' }],
      onSubmit: async (v) => { await api(`/subcontractors/${id}/ratings`, { method: 'POST', body: v }); toast(t('saved')); re(); } });
  };
  $('#nc').onclick = async () => contractForm({ subcontractor_id: Number(id) }, (r) => (location.hash = 'subcontractors/c/' + r.id));
}

async function contractForm(values, done, id) {
  const projects = await projectsList();
  modal({ title: id ? t('edit') : t('new_subcontract'), values: { retention_pct: 5, status: 'active', ...values }, fields: [
    { name: 'title', label: t('title'), required: true, full: true }, { name: 'project_id', label: t('project'), type: 'select', required: true, options: projects.filter((p) => p.status !== 'completed' || p.id === values.project_id).map((p) => [p.id, p.name]) },
    { name: 'value', label: t('value'), type: 'number', required: true }, { name: 'retention_pct', label: `${t('retention')} %`, type: 'number' },
    { name: 'start_date', label: t('start'), type: 'date' }, { name: 'end_date', label: t('end'), type: 'date' },
    { name: 'status', label: t('status'), type: 'select', blank: false, options: ['active', 'completed', 'terminated'].map((s) => [s, t('ss_' + s)]) }, { name: 'scope', label: t('scope'), type: 'textarea' }],
    onSubmit: async (v) => { if (id) { await api('/subcontracts/' + id, { method: 'PUT', body: v }); done({ id }); } else done(await api('/subcontracts', { method: 'POST', body: { ...v, subcontractor_id: values.subcontractor_id } })); } });
}

async function contractView(main, id) {
  const c = await api('/subcontracts/' + id);
  const w = can('subcontracts', 'w');
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#subcontractors/${c.subcontractor_id}" class="small">${esc(c.subcontractor)}</a> / <a href="#projects/${c.project_id}" class="small">${esc(c.project_name || '')}</a>
      <h2 style="margin:4px 0">${esc(c.title)} ${schip(c.status)}</h2><div class="small muted">${esc(c.start_date || '')} → ${esc(c.end_date || '')} · ${t('retention')} ${c.retention_pct}%</div></div>
    ${w ? `<button class="btn" id="ed">${t('edit')}</button><button class="btn p" id="nk">${icon('plus')} ${t('new_sub_claim')}</button>` : ''}</div>
    <div class="kpis">${kpi(t('value'), short(c.value))}${kpi(t('progress'), pct(c.progress))}${kpi(t('claimed_net'), short(c.claimed_net))}${kpi(t('paid'), short(c.paid), 'pos')}${kpi(t('unpaid'), short(c.unpaid))}${kpi(t('retention_held'), short(c.retention_held))}</div>
    ${c.scope ? `<div class="card"><p style="white-space:pre-wrap;margin:0">${esc(c.scope)}</p></div>` : ''}
    <div class="card p0">${table(c.claims, [{ label: '#', fmt: (k) => `<b>${k.number}</b>` }, { label: t('date'), k: 'date' }, { label: t('cum_progress'), cls: 'n', fmt: (k) => pct(k.progress_pct) },
      { label: t('claim_gross'), cls: 'n', fmt: (k) => money(k.gross) }, { label: t('retention'), cls: 'n', fmt: (k) => money(k.retention) }, { label: t('net'), cls: 'n', fmt: (k) => `<b>${money(k.net)}</b>` },
      { label: t('status'), fmt: (k) => `${schip(k.status)}${k.paid_date ? `<div class="small muted">${esc(k.paid_date)}</div>` : ''}` },
      { label: '', fmt: (k) => (!w ? '' : `<span class="nowrap">${k.status === 'pending' ? `<button class="btn sm" data-a="approved" data-k="${k.id}">${t('approve')}</button> ` : ''}${k.status !== 'paid' ? `<button class="btn sm p" data-a="paid" data-k="${k.id}">${t('pay')}</button> <button class="btn sm d" data-a="del" data-k="${k.id}">${t('del')}</button>` : `<button class="btn sm" data-a="pending" data-k="${k.id}">${t('undo_pay')}</button>`}</span>`) }], { empty: t('no_claims') })}</div>`;
  if (!w) return;
  const re = () => contractView(main, id);
  $('#ed').onclick = () => contractForm(c, re, id);
  $('#nk').onclick = () => modal({ title: t('new_sub_claim'), html: `<p class="small muted" style="margin-top:0">${t('sub_claim_help')}</p>`, fields: [
    { name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'progress_pct', label: t('cum_progress'), type: 'number', required: true, value: c.progress },
    { name: 'gross', label: t('gross_override'), type: 'number', help: t('gross_override_help') }, { name: 'other_deductions', label: t('other_deductions'), type: 'number' }, { name: 'notes', label: t('notes'), type: 'textarea' }],
    onSubmit: async (v) => { await api(`/subcontracts/${id}/claims`, { method: 'POST', body: v }); toast(t('saved')); re(); } });
  $$('[data-a]', main).forEach((b) => (b.onclick = () => {
    const a = b.dataset.a, k = b.dataset.k;
    if (a === 'del') return confirmDel(async () => { await api('/sub-claims/' + k, { method: 'DELETE' }); re(); });
    if (a === 'paid') return modal({ title: t('pay'), html: `<p class="small muted" style="margin-top:0">${t('sub_pay_note')}</p>`, fields: [{ name: 'date', label: t('date'), type: 'date', value: today(), required: true }],
      onSubmit: async (v) => { await api(`/sub-claims/${k}/status`, { method: 'POST', body: { status: 'paid', date: v.date } }); toast(t('saved')); re(); } });
    api(`/sub-claims/${k}/status`, { method: 'POST', body: { status: a } }).then(re);
  }));
}
