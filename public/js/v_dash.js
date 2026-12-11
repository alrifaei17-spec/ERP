// Dashboard: KPI cards, alerts, notices, charts, project progress.
import { t } from './i18n.js';
import { warnLabel, healthDot } from './v_warn.js';
import { $, esc, api, money, short, pct, icon, chart, C, monthNames, progressCell, chip, table, bindRows, can, fdt, state } from './core.js';

const AL = { late: ['al_late', 'orange'], overdue: ['al_overdue', 'red'], service: ['al_service', 'yellow'], service_overdue: ['al_service_overdue', 'red'], broken: ['al_broken', 'red'], issue: ['al_issue', 'blue'], claim_overdue: ['al_claim_overdue', 'red'], approvals: ['al_approvals', 'orange'], low_stock: ['al_low_stock', 'yellow'], doc_expiring: ['al_doc_expiring', 'yellow'], doc_expired: ['al_doc_expired', 'red'], fuel_abnormal: ['al_fuel_abnormal', 'red'] };

export async function dashboard(main) {
  const d = await api('/dashboard');
  const c = d.cards;
  const k = (cls, ic, label, value, sub) => `<div class="kpi ${cls}"><span class="ic">${icon(ic)}</span><div><div class="l">${label}</div><div class="v">${value}</div>${sub ? `<div class="s">${sub}</div>` : ''}</div></div>`;
  const kp = [];
  if (c.year_income != null) {
    kp.push(k('', 'trend', t('year_income'), short(c.year_income), `${t('month')}: ${short(c.month_income)}`));
    kp.push(k('r', 'down2', t('year_expense'), short(c.year_expense), `${t('month')}: ${short(c.month_expense)}`));
    kp.push(k(c.year_profit >= 0 ? 'g' : 'r', 'wallet', t('year_profit'), short(c.year_profit), c.year_income ? `${t('margin')} ${pct(c.year_profit / c.year_income * 100)}` : ''));
  }
  if (c.active_projects != null) kp.push(k('o', 'proj', t('active_projects'), c.active_projects, `${t('of_total')} ${c.projects} · ${short(c.contracts)}`));
  if (c.receivable != null) kp.push(k('o', 'cert', t('outstanding'), short(c.receivable), `<a href="#claims">${t('claims')}</a>`));
  if (c.equipment != null) kp.push(k('', 'eq', t('fleet_working'), `${c.equipment_working} / ${c.equipment}`, ''));
  if (c.reports_pending != null) kp.push(k('o', 'daily', t('reports_pending'), c.reports_pending, `${t('daily')}: ${c.reports_today}`));

  const alerts = d.alerts.length ? d.alerts.map((a) => a.w ? `<a class="al ${a.level === 'crit' ? 'red' : 'orange'}" href="#${esc(a.link)}"><span>${icon('alert')}</span><span><b>${esc(t(a.level === 'crit' ? 'al_crit' : 'al_warn'))}: ${esc(warnLabel(a.w))}</b><br><span class="small">${esc(a.text)}</span></span></a>` : `<a class="al ${AL[a.type]?.[1] || ''}" href="#${esc(a.link)}"><span>${icon('alert')}</span><span><b>${esc(t(AL[a.type]?.[0] || a.type))}</b>${a.value ? ` (${esc(a.type === 'late' ? a.value + '%' : a.value)})` : ''}<br><span class="small">${esc(a.text)}</span></span></a>`).join('')
    : `<div class="empty">${t('no_alerts')}</div>`;

  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('dashboard')}</h1><p class="muted">${esc(state.me.company?.name || '')} · ${d.today}</p></div></div>
  <div class="kpis">${kp.join('')}</div>
  <div class="grid g32" style="margin-bottom:16px">
    ${d.monthly ? `<div class="card"><h2>${t('monthly_fin')}</h2><div class="chartbox"><canvas id="c1"></canvas></div></div>` : ''}
    <div class="card"><h2>${t('alerts')} <span class="chip red">${d.alerts.length}</span></h2><div class="alerts">${alerts}</div></div>
  </div>
  <div class="grid g3" style="margin-bottom:16px">
    ${d.expense_mix ? `<div class="card"><h2>${t('expense_mix')}</h2><div class="chartbox sm"><canvas id="c2"></canvas></div></div>` : ''}
    ${d.fleet ? `<div class="card"><h2>${t('fleet_status')}</h2><div class="chartbox sm"><canvas id="c3"></canvas></div></div>` : ''}
    ${d.notices ? `<div class="card"><h2>${t('latest_notices')}</h2>${d.notices.length ? d.notices.map((n) => `<a href="#notices" class="al ${n.priority === 'urgent' ? 'red' : n.priority === 'high' ? 'orange' : 'blue'}" style="margin-bottom:8px"><span>${icon('notice')}</span><span><b>${esc(n.title)}</b><br><span class="small muted">${fdt(n.created_at)}</span></span></a>`).join('') : `<div class="empty">${t('nothing')}</div>`}</div>` : ''}
  </div>
  ${d.projects ? `<div class="card p0"><div style="padding:16px 18px 6px"><h2>${t('projects_progress')}</h2></div><div id="pt"></div></div>` : ''}`;

  if (d.projects) {
    const rows = d.projects.filter((p) => p.status !== 'completed');
    $('#pt').innerHTML = table(rows, [
      { label: t('project'), fmt: (p) => `${healthDot(p.level)} <b>${esc(p.name)}</b>` },
      { label: t('type'), fmt: (p) => esc(t(p.type)) },
      { label: t('status'), fmt: (p) => chip(p.status) },
      { label: t('progress'), fmt: (p) => `<div style="min-width:170px">${progressCell(p.actual, p.planned)}</div>` },
      { label: t('contract_value'), cls: 'n', fmt: (p) => money(p.contract_value) },
      { label: t('current_profit'), cls: 'n', fmt: (p) => `<span class="${p.profit >= 0 ? 'pos' : 'neg'}">${money(p.profit)}</span>` },
      { label: t('end'), fmt: (p) => esc(p.end_date || '') },
    ], { onRow: true });
    bindRows($('#pt'), rows, (p) => (location.hash = `projects/${p.id}`));
  }
  if (d.monthly) {
    const inc = Array(12).fill(0), exp = Array(12).fill(0);
    for (const m of d.monthly) { inc[+m.m - 1] = m.income; exp[+m.m - 1] = m.expense; }
    let acc = 0; const cum = inc.map((v, i) => (acc += v - exp[i]));
    chart($('#c1'), { type: 'bar', data: { labels: monthNames(), datasets: [
      { label: t('incomes'), data: inc, backgroundColor: C.pri, borderRadius: 4, order: 2 },
      { label: t('expenses'), data: exp, backgroundColor: C.acc, borderRadius: 4, order: 2 },
      { label: t('cum_profit'), data: cum, type: 'line', borderColor: C.ok, backgroundColor: C.ok, tension: 0.3, pointRadius: 2, order: 1 },
    ] }, options: { scales: { y: { ticks: { callback: (v) => short(v) } } }, plugins: { tooltip: { callbacks: { label: (x) => `${x.dataset.label}: ${money(x.raw)}` } } } } });
  }
  if (d.expense_mix) chart($('#c2'), { type: 'doughnut', data: { labels: d.expense_mix.map((x) => x.category), datasets: [{ data: d.expense_mix.map((x) => x.total), backgroundColor: C.pal, borderWidth: 0 }] }, options: { cutout: '62%', plugins: { tooltip: { callbacks: { label: (x) => `${x.label}: ${money(x.raw)}` } } } } });
  if (d.fleet) chart($('#c3'), { type: 'doughnut', data: { labels: d.fleet.map((x) => t(x.status)), datasets: [{ data: d.fleet.map((x) => x.n), backgroundColor: d.fleet.map((x) => ({ working: C.ok, idle: C.warn, maintenance: C.acc, broken: C.bad, sold: C.mute }[x.status] || C.mute)), borderWidth: 0 }] }, options: { cutout: '62%' } });
}
