// Leave requests and salary advances (payroll tabs), staff self-service card, and leave approvals.
import { t } from './i18n.js';
import { $, $$, esc, api, can, modal, toast, table, today, money, num, icon, confirmDel } from './core.js';

const LS = { pending: 'orange', approved: 'green', rejected: 'red', active: 'blue', settled: 'green' };
const lchip = (s) => `<span class="chip ${LS[s] || ''}">${esc(t('lv_' + s))}</span>`;
const TYPES = ['annual', 'sick', 'unpaid', 'other'];
const leaveFields = (emps) => [...(emps ? [{ name: 'employee_id', label: t('employee'), type: 'select', required: true, options: emps.map((e) => [e.id, e.name]) }] : []),
  { name: 'type', label: t('leave_type'), type: 'select', blank: false, options: TYPES.map((x) => [x, t('lt_' + x)]) },
  { name: 'start_date', label: t('start'), type: 'date', required: true, value: today() }, { name: 'end_date', label: t('end'), type: 'date', required: true, value: today() },
  { name: 'reason', label: t('reason'), type: 'textarea' }, ...(emps ? [{ name: 'approve', label: t('approve_now'), type: 'checkbox', value: 1, full: true }] : [])];

export async function leavesTab(el) {
  const [rows, emps] = await Promise.all([api('/leaves'), api('/employees')]);
  const w = can('payroll', 'w'), dec = can('payroll', 'w') || can('approvals', 'w');
  el.innerHTML = `<div class="filters"><select id="fs"><option value="">${t('all')}</option>${['pending', 'approved', 'rejected'].map((s) => `<option value="${s}">${t('lv_' + s)}</option>`).join('')}</select>
    ${w ? `<button class="btn p" id="nl" style="margin-inline-start:auto">${icon('plus')} ${t('new_leave')}</button>` : ''}</div><div class="card p0" id="ll"></div>`;
  const draw = () => {
    const f = $('#fs').value, list = rows.filter((r) => !f || r.status === f);
    $('#ll').innerHTML = table(list, [{ label: t('employee'), fmt: (r) => `<b>${esc(r.employee_name)}</b><div class="small muted">${esc(r.job_title || '')}</div>` }, { label: t('leave_type'), fmt: (r) => esc(t('lt_' + r.type)) },
      { label: t('start'), k: 'start_date' }, { label: t('end'), k: 'end_date' }, { label: t('days'), cls: 'n', fmt: (r) => num(r.days) }, { label: t('reason'), k: 'reason' }, { label: t('status'), fmt: (r) => `${lchip(r.status)}${r.decider ? `<div class="small muted">${esc(r.decider)}</div>` : ''}` },
      { label: '', fmt: (r) => `<span class="nowrap">${dec && r.status === 'pending' ? `<button class="btn sm p" data-ok="${r.id}">${t('approve')}</button> <button class="btn sm d" data-no="${r.id}">${t('cs_rejected')}</button> ` : ''}${w ? `<button class="btn sm d" data-dl="${r.id}">${t('del')}</button>` : ''}</span>` }], { empty: t('no_leaves') });
    bind();
  };
  const re = () => leavesTab(el);
  const bind = () => {
    $$('[data-ok]', el).forEach((b) => (b.onclick = async () => { await api(`/leaves/${b.dataset.ok}/decision`, { method: 'POST', body: { decision: 'approve' } }); toast(t('saved')); re(); }));
    $$('[data-no]', el).forEach((b) => (b.onclick = () => modal({ title: t('cs_rejected'), fields: [{ name: 'note', label: t('reject_reason'), type: 'textarea' }], onSubmit: async (v) => { await api(`/leaves/${b.dataset.no}/decision`, { method: 'POST', body: { decision: 'reject', note: v.note } }); re(); } })));
    $$('[data-dl]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/leaves/' + b.dataset.dl, { method: 'DELETE' }); re(); })));
  };
  $('#fs').onchange = draw; draw();
  if ($('#nl')) $('#nl').onclick = () => modal({ title: t('new_leave'), fields: leaveFields(emps.filter((e) => e.status === 'active')), html: `<p class="small muted" style="margin-top:0">${t('unpaid_help')}</p>`,
    onSubmit: async (v) => { await api('/leaves', { method: 'POST', body: v }); toast(t('saved')); re(); } });
}

export async function advancesTab(el) {
  const [rows, emps] = await Promise.all([api('/advances'), api('/employees')]);
  const w = can('payroll', 'w');
  el.innerHTML = `<div class="filters"><span class="chip blue">${t('adv_outstanding')}: ${money(rows.reduce((a, r) => a + r.remaining, 0))}</span>${w ? `<button class="btn p" id="na" style="margin-inline-start:auto">${icon('plus')} ${t('new_advance')}</button>` : ''}</div>
    <div class="card p0">${table(rows, [{ label: t('employee'), fmt: (r) => `<b>${esc(r.employee_name)}</b>` }, { label: t('date'), k: 'date' }, { label: t('amount'), cls: 'n', fmt: (r) => money(r.amount) },
      { label: t('installments'), cls: 'n', fmt: (r) => `${r.installments} × ${money(r.monthly_amount)}` }, { label: t('start_period'), k: 'start_period' }, { label: t('repaid'), cls: 'n', fmt: (r) => money(r.repaid) },
      { label: t('remaining'), cls: 'n', fmt: (r) => `<b>${money(r.remaining)}</b>` }, { label: t('status'), fmt: (r) => lchip(r.status) }, { label: t('reason'), k: 'reason' },
      { label: '', fmt: (r) => (w && !r.repaid ? `<button class="btn sm d" data-dl="${r.id}">${t('del')}</button>` : '') }], { empty: t('no_advances') })}</div><p class="small muted">${t('advance_help')}</p>`;
  const re = () => advancesTab(el);
  $$('[data-dl]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/advances/' + b.dataset.dl, { method: 'DELETE' }); re(); })));
  if ($('#na')) $('#na').onclick = () => {
    const d = new Date(); d.setMonth(d.getMonth() + 1);
    modal({ title: t('new_advance'), fields: [{ name: 'employee_id', label: t('employee'), type: 'select', required: true, options: emps.filter((e) => e.status === 'active').map((e) => [e.id, e.name]) },
      { name: 'amount', label: t('amount'), type: 'number', required: true }, { name: 'installments', label: t('installments_n'), type: 'number', value: 3, required: true },
      { name: 'date', label: t('date'), type: 'date', value: today() }, { name: 'start_period', label: t('start_period'), type: 'month', value: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` }, { name: 'reason', label: t('reason'), full: true }],
      onSubmit: async (v) => { await api('/advances', { method: 'POST', body: v }); toast(t('saved')); re(); } });
  };
}

// Staff self-service card (on the attendance page): leave balance, request leave, my advances.
export async function myLeaveCard(el) {
  const d = await api('/leaves/mine');
  if (!d.employee) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card"><div class="ph" style="margin:0 0 10px"><h2 class="grow" style="margin:0">${t('my_leaves')}</h2><button class="btn p" id="rl">${icon('plus')} ${t('request_leave')}</button></div>
    <p class="muted" style="margin:0 0 10px">${t('annual_balance')}: <b>${num(d.balance.remaining)}</b> ${t('days')} (${t('of_total')} ${num(d.balance.entitlement)})</p>
    ${table(d.leaves, [{ label: t('leave_type'), fmt: (r) => esc(t('lt_' + r.type)) }, { label: t('start'), k: 'start_date' }, { label: t('end'), k: 'end_date' }, { label: t('days'), cls: 'n', fmt: (r) => num(r.days) }, { label: t('status'), fmt: (r) => lchip(r.status) }], { empty: t('no_leaves') })}
    ${d.advances.length ? `<h3 style="margin:14px 0 6px">${t('my_advances')}</h3>${table(d.advances, [{ label: t('date'), k: 'date' }, { label: t('amount'), cls: 'n', fmt: (r) => money(r.amount) }, { label: t('remaining'), cls: 'n', fmt: (r) => money(r.remaining) }, { label: t('status'), fmt: (r) => lchip(r.status) }])}` : ''}</div>`;
  $('#rl', el).onclick = () => modal({ title: t('request_leave'), fields: leaveFields(null), onSubmit: async (v) => { const r = await api('/leaves', { method: 'POST', body: v }); if (r?.queued) return toast(t('saved_offline')); toast(t('leave_sent')); myLeaveCard(el); } });
}

// Leave section of the approvals page.
export function leaveApprovalsHtml(leaves) {
  if (!leaves?.length) return '';
  return `<div class="card p0" id="lvq"><h2 style="padding:14px 16px 0">${t('leave_requests')} <span class="chip orange">${leaves.length}</span></h2>${table(leaves, [{ label: t('employee'), fmt: (r) => `<b>${esc(r.employee_name)}</b>` },
    { label: t('leave_type'), fmt: (r) => esc(t('lt_' + r.type)) }, { label: t('start'), k: 'start_date' }, { label: t('end'), k: 'end_date' }, { label: t('days'), cls: 'n', fmt: (r) => num(r.days) }, { label: t('reason'), k: 'reason' },
    { label: '', fmt: (r) => `<span class="nowrap"><button class="btn sm p" data-lok="${r.id}">${t('approve')}</button> <button class="btn sm d" data-lno="${r.id}">${t('cs_rejected')}</button></span>` }])}</div>`;
}
export function bindLeaveApprovals(root, done) {
  $$('[data-lok]', root).forEach((b) => (b.onclick = async () => { await api(`/leaves/${b.dataset.lok}/decision`, { method: 'POST', body: { decision: 'approve' } }); toast(t('saved')); done(); }));
  $$('[data-lno]', root).forEach((b) => (b.onclick = () => modal({ title: t('cs_rejected'), fields: [{ name: 'note', label: t('reject_reason'), type: 'textarea' }], onSubmit: async (v) => { await api(`/leaves/${b.dataset.lno}/decision`, { method: 'POST', body: { decision: 'reject', note: v.note } }); done(); } })));
}
