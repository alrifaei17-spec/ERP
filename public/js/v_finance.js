// Accounting ledger, profit & loss, employees and payroll.
import { t } from './i18n.js';
import { $, $$, esc, api, money, short, pct, icon, chip, table, bindRows, modal, confirmDel, toast, can, today, projectsList, chart, C, monthNames, printDoc, sgn, state, usersList, num } from './core.js';
import { ledger } from './ledger.js';
import { leavesTab, advancesTab } from './v_hr.js';
import { monthlySummaryTab } from './v_eqx.js';

export async function accounting(main, [tab]) {
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('accounting')}</h1><p class="muted">${t('seg_projects')} · ${t('seg_equipment')} · ${t('seg_general')}</p></div></div>
    <div class="tabs"><button data-t="" class="${tab ? '' : 'on'}">${t('ledger')}</button><button data-t="summary" class="${tab === 'summary' ? 'on' : ''}">${t('monthly_summary')}</button></div><div id="lg"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = 'accounting' + (b.dataset.t ? '/' + b.dataset.t : ''))));
  if (tab === 'summary') return monthlySummaryTab($('#lg'));
  await ledger($('#lg'), { canWrite: can('accounting', 'w'), scopeFilter: true, title: t('accounting') });
}

export async function pnl(main, [yy]) {
  const y = Number(yy) || new Date().getFullYear();
  const d = await api('/pnl?year=' + y);
  const years = [...new Set([y, new Date().getFullYear(), ...d.years])].sort((a, b) => b - a);
  const seg = (k, l) => { const s = d.segments[k]; return `<tr><td>${l}</td><td class="n">${money(s.income)}</td><td class="n">${money(s.expense)}</td><td class="n ${sgn(s.income - s.expense)}">${money(s.income - s.expense)}</td></tr>`; };
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('pnl')} ${y}</h1></div>
    <select id="yr" style="width:auto">${years.map((x) => `<option${x === y ? ' selected' : ''}>${x}</option>`).join('')}</select><button class="btn" id="pp">${icon('print')} ${t('print')}</button></div>
    <div class="kpis">
      <div class="kpi"><span class="ic">${icon('trend')}</span><div><div class="l">${t('incomes')}</div><div class="v">${short(d.income)}</div></div></div>
      <div class="kpi r"><span class="ic">${icon('down2')}</span><div><div class="l">${t('expenses')}</div><div class="v">${short(d.expense)}</div></div></div>
      <div class="kpi ${d.profit >= 0 ? 'g' : 'r'}"><span class="ic">${icon('wallet')}</span><div><div class="l">${t('profit')}</div><div class="v">${short(d.profit)}</div><div class="s">${d.income ? `${t('margin')} ${pct(d.profit / d.income * 100)}` : ''}</div></div></div></div>
    <div id="rep"><div class="grid g32" style="margin-bottom:16px"><div class="card"><h2>${t('monthly_fin')}</h2><div class="chartbox"><canvas id="c1"></canvas></div></div>
    <div class="card p0"><table><thead><tr><th></th><th class="n">${t('incomes')}</th><th class="n">${t('expenses')}</th><th class="n">${t('profit')}</th></tr></thead><tbody>
      ${seg('projects', t('seg_projects'))}${seg('equipment', t('seg_equipment'))}${seg('general', t('seg_general'))}</tbody>
      <tfoot><tr><td>${t('total')}</td><td class="n">${money(d.income)}</td><td class="n">${money(d.expense)}</td><td class="n ${sgn(d.profit)}">${money(d.profit)}</td></tr></tfoot></table></div></div>
    <div class="grid g2" style="margin-bottom:16px">
      <div class="card p0"><div style="padding:14px 16px 4px"><h2>${t('by_project')}</h2></div>${table(d.by_project, [{ label: t('project'), k: 'name' }, { label: t('incomes'), cls: 'n', fmt: (r) => short(r.income) }, { label: t('expenses'), cls: 'n', fmt: (r) => short(r.expense) }, { label: t('profit'), cls: 'n', fmt: (r) => `<span class="${sgn(r.income - r.expense)}">${short(r.income - r.expense)}</span>` }])}</div>
      <div class="card p0"><div style="padding:14px 16px 4px"><h2>${t('by_category')}</h2></div>${table(d.by_category, [{ label: t('kind'), fmt: (r) => chip(r.kind) }, { label: t('category'), k: 'category' }, { label: t('total'), cls: 'n', fmt: (r) => money(r.total) }])}</div>
    </div>
    <div class="card p0"><div style="padding:14px 16px 4px"><h2>${t('by_equipment')}</h2></div>${table(d.by_equipment, [{ label: t('eq_code'), k: 'code' }, { label: t('eq_name'), k: 'name' }, { label: t('incomes'), cls: 'n', fmt: (r) => short(r.income) }, { label: t('expenses'), cls: 'n', fmt: (r) => short(r.expense) }, { label: t('profit'), cls: 'n', fmt: (r) => `<span class="${sgn(r.income - r.expense)}">${short(r.income - r.expense)}</span>` }])}</div></div>`;
  $('#yr').onchange = (e) => (location.hash = 'pnl/' + e.target.value);
  const inc = Array(12).fill(0), exp = Array(12).fill(0);
  for (const m of d.monthly) { inc[+m.m - 1] = m.income; exp[+m.m - 1] = m.expense; }
  chart($('#c1'), { type: 'bar', data: { labels: monthNames(), datasets: [{ label: t('incomes'), data: inc, backgroundColor: C.pri, borderRadius: 4 }, { label: t('expenses'), data: exp, backgroundColor: C.acc, borderRadius: 4 }, { type: 'line', label: t('profit'), data: inc.map((v, i) => v - exp[i]), borderColor: C.ok, backgroundColor: C.ok, tension: 0.3 }] }, options: { scales: { y: { ticks: { callback: (v) => short(v) } } } } });
  $('#pp').onclick = () => {
    const months = monthNames().map((m, i) => `<tr><td>${m}</td><td>${money(inc[i])}</td><td>${money(exp[i])}</td><td>${money(inc[i] - exp[i])}</td></tr>`).join('');
    const tables = $$('#rep table').map((x) => x.outerHTML).join('<br>');
    printDoc(`${t('pnl')} ${y}`, `<table><thead><tr><th>${t('month')}</th><th>${t('incomes')}</th><th>${t('expenses')}</th><th>${t('profit')}</th></tr></thead><tbody>${months}</tbody><tfoot><tr><td>${t('total')}</td><td>${money(d.income)}</td><td>${money(d.expense)}</td><td>${money(d.profit)}</td></tr></tfoot></table><br>${tables}`, { subtitle: String(y) });
  };
}

// ---- payroll ----
export async function payroll(main, [tab, rid]) {
  tab = tab || 'employees';
  const w = can('payroll', 'w');
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('payroll')}</h1></div></div>
    <div class="tabs"><button data-t="employees" class="${tab === 'employees' ? 'on' : ''}">${t('employees')}</button><button data-t="runs" class="${tab === 'runs' ? 'on' : ''}">${t('payroll_runs')}</button><button data-t="leaves" class="${tab === 'leaves' ? 'on' : ''}">${t('leaves')}</button><button data-t="advances" class="${tab === 'advances' ? 'on' : ''}">${t('advances')}</button></div><div id="tb"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = 'payroll/' + b.dataset.t)));
  const el = $('#tb');
  if (tab === 'runs' && rid) return runView(el, Number(rid), w);
  if (tab === 'leaves') return leavesTab(el);
  if (tab === 'advances') return advancesTab(el);
  if (tab === 'runs') {
    const runs = await api('/payroll');
    el.innerHTML = `${w ? `<div style="margin-bottom:12px"><button class="btn p" id="nr">${icon('plus')} ${t('new_run')}</button></div>` : ''}<div class="card p0" id="rl"></div>
      <div class="card" style="margin-top:16px"><h2>${t('monthly_payroll')}</h2><div class="chartbox sm"><canvas id="pc"></canvas></div></div>`;
    $('#rl').innerHTML = table(runs, [{ label: t('period'), fmt: (r) => `<b>${esc(r.period)}</b>` }, { label: t('staff_count'), k: 'n' }, { label: t('status'), fmt: (r) => chip(r.status) }, { label: t('total'), cls: 'n', fmt: (r) => money(r.total) }], { onRow: true });
    bindRows($('#rl'), runs, (r) => (location.hash = `payroll/runs/${r.id}`));
    const rr = [...runs].reverse();
    chart($('#pc'), { type: 'bar', data: { labels: rr.map((r) => r.period), datasets: [{ label: t('total'), data: rr.map((r) => r.total), backgroundColor: C.pri, borderRadius: 4 }] }, options: { plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: (v) => short(v) } } } } });
    if ($('#nr')) $('#nr').onclick = () => modal({ title: t('new_run'), fields: [{ name: 'period', label: t('period'), type: 'month', required: true, value: today().slice(0, 7) }], onSubmit: async (v) => { const r = await api('/payroll', { method: 'POST', body: v }); location.hash = `payroll/runs/${r.id}`; } });
    return;
  }
  const emps = await api('/employees');
  const projects = await projectsList();
  const users = await usersList(true);
  const fields = [
    { name: 'name', label: t('name'), required: true }, { name: 'job_title', label: t('job_title') }, { name: 'department', label: t('department') },
    { name: 'phone', label: t('phone') }, { name: 'email', label: t('email'), type: 'email' }, { name: 'national_id', label: t('national_id') },
    { name: 'base_salary', label: t('base_salary'), type: 'number' }, { name: 'allowances', label: t('allowances'), type: 'number' }, { name: 'hire_date', label: t('hire_date'), type: 'date' },
    { name: 'site', label: t('site'), type: 'select', blank: false, options: [...(state.me.lists?.locations || []).map((l) => ['l:' + l, `${l}`]), ...projects.filter((p) => p.status !== 'completed').map((p) => ['p:' + p.id, `${t('project')}: ${p.name}`])] },
    { name: 'annual_leave_days', label: t('annual_leave_days'), type: 'number' },
    { name: 'user_id', label: t('sys_account'), type: 'select', options: users.filter((u) => u.active).map((u) => [u.id, u.name]) },
    { name: 'status', label: t('status'), type: 'select', blank: false, options: [['active', t('emp_active')], ['inactive', t('inactive')]] }, { name: 'notes', label: t('notes'), type: 'textarea' }];
  const act = emps.filter((e) => e.status === 'active');
  const enc = (e) => ({ ...e, site: e.project_id ? 'p:' + e.project_id : 'l:' + (e.work_location || state.me.lists?.locations?.[0] || '') });
  const dec = (v) => { const s2 = v.site || ''; delete v.site; if (s2.startsWith('p:')) { v.project_id = Number(s2.slice(2)); v.work_location = null; } else { v.project_id = null; v.work_location = s2.slice(2) || null; } return v; };
  el.innerHTML = `<div class="filters"><input type="search" id="q" placeholder="${t('search')}"><span class="chip blue">${t('staff_count')}: ${act.length}</span><span class="chip">${t('monthly_payroll')}: ${money(act.reduce((a, e) => a + (e.base_salary || 0) + (e.allowances || 0), 0))}</span>
    ${w ? `<button class="btn p" id="ne" style="margin-inline-start:auto">${icon('plus')} ${t('new_employee')}</button>` : ''}</div><div class="card p0" id="et"></div>`;
  const draw = (q = '') => {
    const rows = emps.filter((e) => !q || `${e.name} ${e.job_title} ${e.department} ${e.project_name || ''} ${e.work_location || ''}`.includes(q));
    $('#et').innerHTML = table(rows, [{ label: t('name'), fmt: (e) => `<b>${esc(e.name)}</b>` }, { label: t('job_title'), k: 'job_title' }, { label: t('department'), k: 'department' }, { label: t('site'), fmt: (e) => esc(e.project_name || e.work_location || '') }, { label: t('phone'), k: 'phone' },
      { label: t('base_salary'), cls: 'n', fmt: (e) => money(e.base_salary) }, { label: t('allowances'), cls: 'n', fmt: (e) => money(e.allowances) }, { label: t('status'), fmt: (e) => e.status === 'active' ? `<span class="chip green">${t('emp_active')}</span>` : `<span class="chip red">${t('inactive')}</span>` }], { onRow: w });
    if (w) bindRows($('#et'), rows, (e) => modal({ title: e.name, fields, values: enc(e), onSubmit: async (v) => { await api('/employees/' + e.id, { method: 'PUT', body: dec(v) }); toast(t('saved')); payroll(main, ['employees']); } }));
  };
  $('#q').oninput = (e) => draw(e.target.value);
  if ($('#ne')) $('#ne').onclick = () => modal({ title: t('new_employee'), fields, values: { status: 'active', site: 'l:' + (state.me.lists?.locations?.[0] || '') }, onSubmit: async (v) => { await api('/employees', { method: 'POST', body: dec(v) }); toast(t('saved')); payroll(main, ['employees']); } });
  draw();
}

async function runView(el, id, w) {
  const r = await api('/payroll/' + id);
  const edit = w && r.status !== 'posted';
  el.innerHTML = `<div class="ph"><div class="grow"><a href="#payroll/runs" class="small">${t('payroll_runs')}</a><h2 style="margin:4px 0">${esc(r.period)} ${chip(r.status)}</h2></div>
    <button class="btn" id="pp">${icon('print')} ${t('print')}</button>
    ${w ? (r.status === 'posted' ? `<button class="btn" id="ro">${t('reopen')}</button>` : `<button class="btn p" id="po">${t('post')}</button><button class="btn d" id="dl">${t('del')}</button>`) : ''}</div>
    <div class="card p0"><div class="tw"><table><thead><tr><th>${t('name')}</th><th>${t('job_title')}</th><th class="n">${t('base_salary')}</th><th class="n">${t('allowances')}</th><th class="n">${t('overtime')}</th><th class="n">${t('deductions')}</th><th class="n">${t('net')}</th></tr></thead><tbody>
    ${r.lines.map((l) => `<tr data-id="${l.id}"><td>${esc(l.employee_name)}</td><td>${esc(l.job_title || '')}</td>${['base', 'allowances', 'overtime', 'deductions'].map((k) => `<td class="n">${edit ? `<input type="number" min="0" step="any" data-k="${k}" value="${l[k] || 0}" style="width:120px">` : money(l[k])}${k === 'deductions' && (l.adv_ded || l.leave_ded) ? `<div class="small muted">${[l.adv_ded ? `${t('advance')} ${money(l.adv_ded)}` : '', l.leave_ded ? `${t('unpaid_leave')} ${num(l.leave_days)} ${t('days')}` : ''].filter(Boolean).join(' · ')}</div>` : ''}</td>`).join('')}<td class="n"><b data-net>${money(l.net)}</b></td></tr>`).join('')}
    </tbody><tfoot><tr><td colspan="6">${t('total')}</td><td class="n" id="tot">${money(r.total)}</td></tr></tfoot></table></div></div>`;
  $$('tr[data-id] input', el).forEach((i) => (i.onchange = async () => {
    const tr = i.closest('tr'); const body = {}; $$('input', tr).forEach((x) => (body[x.dataset.k] = Number(x.value) || 0));
    const res = await api('/payroll-lines/' + tr.dataset.id, { method: 'PUT', body }); $('[data-net]', tr).textContent = money(res.net);
    const rr = await api('/payroll/' + id); $('#tot').textContent = money(rr.total);
  }));
  if ($('#po')) $('#po').onclick = async () => { await api(`/payroll/${id}/post`, { method: 'POST', body: {} }); toast(t('saved')); runView(el, id, w); };
  if ($('#ro')) $('#ro').onclick = async () => { await api(`/payroll/${id}/post`, { method: 'POST', body: { reopen: true } }); runView(el, id, w); };
  if ($('#dl')) $('#dl').onclick = () => confirmDel(async () => { await api('/payroll/' + id, { method: 'DELETE' }); location.hash = 'payroll/runs'; });
  $('#pp').onclick = () => printDoc(`${t('payroll')} ${r.period}`, `<table><thead><tr><th>${t('name')}</th><th>${t('job_title')}</th><th>${t('base_salary')}</th><th>${t('allowances')}</th><th>${t('overtime')}</th><th>${t('deductions')}</th><th>${t('net')}</th></tr></thead><tbody>${r.lines.map((l) => `<tr><td>${esc(l.employee_name)}</td><td>${esc(l.job_title || '')}</td><td>${money(l.base)}</td><td>${money(l.allowances)}</td><td>${money(l.overtime)}</td><td>${money(l.deductions)}</td><td><b>${money(l.net)}</b></td></tr>`).join('')}</tbody><tfoot><tr><td colspan="6">${t('total')}</td><td>${money(r.total)}</td></tr></tfoot></table>`, { subtitle: r.period });
}
