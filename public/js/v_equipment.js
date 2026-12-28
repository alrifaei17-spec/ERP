// Equipment fleet: list, machine file (info, P&L, maintenance, moves, ledger), reports.
import { t } from './i18n.js';
import { $, $$, esc, api, money, short, icon, chip, table, bindRows, modal, confirmDel, toast, can, today, projectsList, chart, C, printDoc, STATUS_E, sgn, num, state, fdt } from './core.js';
import { ledger } from './ledger.js';
import { setTitle } from './app.js';
import { fuelTab, docsPanel, fuelReport, fleetMap } from './v_fleet.js';
import { statementTab, balancesPage, partsEditor, checkParts, ownershipOptions, rentFields, wireOwnership, partnersCard, download, xlsBtn } from './v_eqx.js';

const MT = ['preventive', 'corrective', 'breakdown', 'inspection'];
const maintFields = (e, edit) => [
  { name: 'date', label: t('date'), type: 'date', required: true }, { name: 'type', label: t('type'), type: 'select', blank: false, options: MT.map((x) => [x, t(x)]) },
  { name: 'description', label: t('description'), required: true, full: true }, { name: 'parts', label: t('parts'), full: true },
  { name: 'cost', label: t('maint_cost'), type: 'number', attrs: 'step="any"' }, { name: 'currency', label: t('currency'), type: 'select', blank: false, options: [['IQD', t('iqd')], ['USD', t('usd')]] }, { name: 'meter_hours', label: t('meter_hours'), type: 'number' },
  { name: 'performed_by', label: t('performed_by') }, { name: 'downtime_days', label: t('downtime'), type: 'number' },
  { name: 'downtime_unit', label: t('downtime_unit'), type: 'select', blank: false, options: [['days', t('days')], ['hours', t('hours')]] },
  { name: 'next_date', label: t('next_date'), type: 'date' },
  ...(edit ? [] : [{ name: 'set_status', label: t('status'), type: 'select', blank: '—', options: STATUS_E.map((s) => [s, t(s)]) }]),
];
const eqFields = (projects, v = {}) => [
  { name: 'code', label: t('eq_code'), required: true }, { name: 'name', label: t('eq_name'), required: true },
  { name: 'category', label: t('eq_cat'), type: 'select', options: cats(v) }, { name: 'make', label: t('make') }, { name: 'model', label: t('model') },
  { name: 'year', label: t('mfg_year'), type: 'number' }, { name: 'plate', label: t('plate') }, { name: 'serial', label: t('serial') },
  { name: 'status', label: t('status'), type: 'select', blank: false, options: STATUS_E.map((s) => [s, t(s)]) },
  { name: 'ownership', label: t('ownership'), type: 'select', blank: false, options: ownershipOptions() }, ...rentFields(),
  ...placeFields(projects, v), { name: 'operator', label: t('operator') },
  { name: 'purchase_date', label: t('purchase_date'), type: 'date' }, { name: 'purchase_cost', label: t('purchase_cost'), type: 'number' },
  { name: 'daily_rate', label: t('daily_rate'), type: 'number' }, { name: 'meter_hours', label: t('meter_hours'), type: 'number' },
  { name: 'next_service_date', label: t('next_service'), type: 'date' }, { name: 'next_service_hours', label: t('next_service_hours'), type: 'number' },
  { name: 'service_interval_hours', label: t('service_interval_hours'), type: 'number', help: t('service_interval_help') }, { name: 'service_interval_days', label: t('service_interval_days'), type: 'number' },
  { name: 'fuel_rate', label: t('fuel_rate'), type: 'number', help: t('fuel_rate_help') }, { name: 'gps_device', label: t('gps_device'), help: t('gps_device_help') },
  { name: 'notes', label: t('notes'), type: 'textarea' },
];
// Categories come from the editable list in Settings (plus the machine's current value, if it is not in the list).
const cats = (v) => { const l = [...(state.me.lists?.equipment_categories || [])]; if (v.category && !l.includes(v.category)) l.push(v.category); return l.map((c) => [c, c]); };
const locs = () => state.me?.lists?.locations || [];
const catList = () => `<datalist id="locs">${locs().map((c) => `<option value="${esc(c)}">`).join("")}</datalist>`;
// Where the machine works: one of our projects, a company location (HQ, yard, store…), or an external party.
const placeFields = (projects, v) => [
  { name: 'assignment', label: t('assign_to'), type: 'select', blank: false, options: [['site', t('company_site')], ['project', t('project')], ['external', t('external_party')]], value: v.assignment && v.assignment !== 'yard' ? v.assignment : (v.current_project_id ? 'project' : 'site') },
  { name: 'current_project_id', label: t('project'), type: 'select', options: projects.filter((p) => p.status !== 'completed' || p.id === v.current_project_id).map((p) => [p.id, p.name]) },
  { name: 'assigned_party', label: t('external_party_name'), help: t('external_help') },
  { name: 'current_location', label: t('location'), attrs: 'list="locs"' },
];
export const placeName = (e) => e.assignment === 'external' ? `${e.assigned_party || t('external_party')}${e.current_location ? ' - ' + e.current_location : ''}` : (e.project_name || e.current_location || t('yard'));
function wirePlace(form) {
  const sel = form.elements.assignment; if (!sel) return;
  const show = (n, on) => { const el = form.elements[n]; if (el) el.closest('label').style.display = on ? '' : 'none'; };
  const upd = () => { show('current_project_id', sel.value === 'project'); show('assigned_party', sel.value === 'external'); if (form.elements.current_project_id) form.elements.current_project_id.required = sel.value === 'project'; };
  sel.onchange = upd; upd();
}
const cleanPlace = (v) => { if (v.assignment !== 'project') v.current_project_id = null; if (v.assignment !== 'external') v.assigned_party = null; return v; };

// The search and filters of the list, kept while its machines are opened one after the other.
const f = { q: '', status: '', cat: '' };
const matches = (e) => (!f.status || e.status === f.status) && (!f.cat || e.category === f.cat) && (!f.q || `${e.code} ${e.name} ${e.plate} ${e.operator} ${e.project_name}`.toLowerCase().includes(f.q.toLowerCase()));

export async function equipment(main, [id, tab]) {
  if (id === 'fuel') return fuelReport(main);
  if (id === 'map') return fleetMap(main);
  if (id === 'balances') return balancesPage(main);
  if (id) return machine(main, Number(id), tab || 'maint');
  const list = await api('/equipment');
  const w = can('equipment', 'w');
  const cats = [...new Set(list.map((e) => e.category).filter(Boolean))];
  const inc = list.reduce((a, e) => a + e.income, 0), exp = list.reduce((a, e) => a + e.expense, 0);
  const count = (s) => list.filter((e) => e.status === s).length;
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('equipment')}</h1><p class="muted">${list.length}</p></div>
    ${can('settings', 'w') ? `<button class="btn" id="mc">${t('manage_cats')}</button>` : ''}<a class="btn" href="#equipment/map">${icon('pin')} ${t('fleet_map')}</a><a class="btn" href="#equipment/fuel">${t('fuel_report')}</a><a class="btn" href="#equipment/balances">${t('eq_balances')}</a><button class="btn" id="fr">${icon('print')} ${t('fleet_report')}</button>${w ? `<button class="btn p" id="ne">${icon('plus')} ${t('new_equipment')}</button>` : ''}</div>
    <div class="kpis">
      <div class="kpi g"><span class="ic">${icon('eq')}</span><div><div class="l">${t('working')}</div><div class="v">${count('working')}</div></div></div>
      <div class="kpi o"><span class="ic">${icon('wrench')}</span><div><div class="l">${t('maintenance')} / ${t('broken')}</div><div class="v">${count('maintenance')} / ${count('broken')}</div></div></div>
      <div class="kpi"><span class="ic">${icon('trend')}</span><div><div class="l">${t('incomes')}</div><div class="v">${short(inc)}</div></div></div>
      <div class="kpi r"><span class="ic">${icon('down2')}</span><div><div class="l">${t('expenses')}</div><div class="v">${short(exp)}</div><div class="s">${t('profit')}: ${short(inc - exp)}</div></div></div>
    </div>
    <div class="filters"><input type="search" id="q" placeholder="${t('search')}">
      <select id="fs"><option value="">${t('status')}: ${t('all')}</option>${STATUS_E.map((s) => `<option value="${s}">${t(s)}</option>`).join('')}</select>
      <select id="fc"><option value="">${t('eq_cat')}: ${t('all')}</option>${cats.map((c) => `<option>${esc(c)}</option>`).join('')}</select></div>
    <div class="card p0" id="el"></div>`;
  if (f.cat && !cats.includes(f.cat)) f.cat = '';
  const rowsF = () => list.filter(matches);
  const draw = () => {
    const rows = rowsF();
    $('#el').innerHTML = table(rows, [
      { label: t('eq_code'), fmt: (e) => `<b>${esc(e.code)}</b>` },
      { label: t('eq_name'), fmt: (e) => `${esc(e.name)}<div class="small muted">${esc([e.make, e.model, e.year].filter(Boolean).join(' · '))}</div>` },
      { label: t('status'), fmt: (e) => `${chip(e.status)}${e.alerts.length ? ` <span class="chip ${e.alerts.includes('service_due') || e.alerts.includes('hours_due') ? 'red' : 'yellow'}">${icon('wrench').replace('<svg', '<svg width="13" height="13"')} ${esc(e.next_service_date || '')}</span>` : ''}` },
      { label: t('current_site'), fmt: (e) => esc(placeName(e)) },
      { label: t('operator'), k: 'operator' },
      { label: t('incomes'), cls: 'n', fmt: (e) => short(e.income) }, { label: t('expenses'), cls: 'n', fmt: (e) => short(e.expense) },
      { label: t('profit'), cls: 'n', fmt: (e) => `<span class="${sgn(e.profit)}">${short(e.profit)}</span>` },
    ], { onRow: true });
    bindRows($('#el'), rows, (e) => (location.hash = `equipment/${e.id}`));
  };
  $('#q').value = f.q; $('#fs').value = f.status; $('#fc').value = f.cat;
  $('#q').oninput = (e) => { f.q = e.target.value; draw(); };
  $('#fs').onchange = (e) => { f.status = e.target.value; draw(); };
  $('#fc').onchange = (e) => { f.cat = e.target.value; draw(); };
  $('#fr').onclick = () => fleetReport();
  if ($('#mc')) $('#mc').onclick = () => editList('equipment_categories', t('manage_cats'), () => equipment(main, []));
  if ($('#ne')) $('#ne').onclick = async () => {
    const projects = await projectsList();
    const m = modal({ title: t('new_equipment'), html: catList(), fields: eqFields(projects), values: { status: 'idle', ownership: 'owned', current_location: locs()[1] || locs()[0] }, wide: true, onSubmit: async (v) => { const r = await api('/equipment', { method: 'POST', body: cleanPlace(v) }); location.hash = `equipment/${r.id}`; } });
    wirePlace(m.form); wireOwnership(m.form);
  };
  draw();
}

async function machine(main, id, tab) {
  const [e, all] = await Promise.all([api('/equipment/' + id), api('/equipment').catch(() => [])]);
  // Previous / next follow the filtered list when this machine is in it, else the whole fleet.
  const some = all.filter(matches), list = some.some((x) => x.id === id) ? some : all, at = list.findIndex((x) => x.id === id);
  const go = (x) => (location.hash = `equipment/${x.id}/${tab}`);
  const w = can('equipment', 'w');
  setTitle(`${e.code} ${e.name}`);
  const k = (l, v, s, cls = '') => `<div class="kpi"><div><div class="l">${l}</div><div class="v ${cls}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div></div>`;
  main.innerHTML = `${list.length > 1 ? `<div class="eqnav"><button class="btn sm" id="pv" ${at > 0 ? '' : 'disabled'}>${t('prev_machine')}</button>
      <select id="jump" aria-label="${t('go_to_machine')}">${list.map((x) => `<option value="${x.id}" ${x.id === id ? 'selected' : ''}>${esc(x.code)} · ${esc(x.name)}</option>`).join('')}</select>
      <button class="btn sm" id="nx" ${at < list.length - 1 ? '' : 'disabled'}>${t('next_machine')}</button><span class="small muted">${at + 1} / ${list.length}${list.length < all.length ? ` (${t('filtered')})` : ''}</span></div>` : ''}
    <div class="ph"><div class="grow"><a href="#equipment" class="small">${t('equipment')}</a><h1>${esc(e.code)} · ${esc(e.name)}</h1>
    <p class="muted">${chip(e.status)} ${esc([e.category, e.make, e.model, e.year].filter(Boolean).join(' · '))} · ${t('current_site')}: <b>${esc(placeName(e))}</b></p></div>
    <button class="btn" id="rp">${icon('print')} ${t('eq_report')}</button>
    ${w ? `<button class="btn" id="mv">${icon('move')} ${t('move')}</button><button class="btn o" id="mt">${icon('wrench')} ${t('add_maint')}</button><button class="btn" id="ed">${t('edit')}</button><button class="btn d" id="dl">${t('del')}</button>` : ''}</div>
    <div class="kpis">${k(t('incomes'), short(e.income))}${k(t('expenses'), short(e.expense), `${t('maintenance')}: ${short(e.maint_cost)} · ${t('fuel')}: ${short(e.fuel)}`)}${k(e.profit >= 0 ? t('profit') : t('loss'), short(e.profit), '', sgn(e.profit))}
    ${k(t('meter_hours'), num(e.meter_hours))}${k(t('next_service'), esc(e.next_service_date || '—'), e.next_service_hours ? `${num(e.next_service_hours)} h` : '', e.alerts.length ? 'neg' : '')}${k(t('purchase_cost'), short(e.purchase_cost), esc(e.purchase_date || ''))}</div>
    <div class="grid g32" style="margin-bottom:16px"><div class="card"><h2>${t('monthly_fin')}</h2><div class="chartbox sm"><canvas id="ec"></canvas></div></div>
    <div class="card"><dl class="kv">${[[t('plate'), e.plate], [t('serial'), e.serial], [t('operator'), e.operator], [t('ownership'), t(e.ownership)], [t('daily_rate'), e.daily_rate ? money(e.daily_rate) : ''], [t('service_interval'), [e.service_interval_hours ? `${num(e.service_interval_hours)} ${t('hours')}` : '', e.service_interval_days ? `${e.service_interval_days} ${t('days')}` : ''].filter(Boolean).join(' / ')], [t('notes'), e.notes]].map(([a, b]) => `<dt>${a}</dt><dd>${esc(b || '—')}</dd>`).join('')}
      ${e.gps_at ? `<dt>${t('gps_last')}</dt><dd><a href="https://www.openstreetmap.org/?mlat=${e.gps_lat}&mlon=${e.gps_lng}#map=16/${e.gps_lat}/${e.gps_lng}" target="_blank" rel="noopener">${icon('pin')} ${esc(fdt(e.gps_at))}</a>${e.gps_speed ? ` · ${num(e.gps_speed)} km/h` : ''}</dd>` : ''}</dl></div></div>
    <div id="own"></div>
    <div class="tabs">${[['maint', 'maint_history'], ['statement', 'statement'], ['fuel', 'fuel'], ['docs', 'documents'], ['moves', 'moves'], ['ledger', 'ledger']].map(([x, l]) => `<button data-t="${x}" class="${x === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="tb"></div>`;
  if ($('#jump')) { $('#jump').onchange = (x) => go({ id: x.target.value }); $('#pv').onclick = () => go(list[at - 1]); $('#nx').onclick = () => go(list[at + 1]); }
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = `equipment/${id}/${b.dataset.t}`)));
  chart($('#ec'), { type: 'bar', data: { labels: e.monthly.map((m) => m.ym), datasets: [{ label: t('incomes'), data: e.monthly.map((m) => m.income), backgroundColor: C.pri, borderRadius: 3 }, { label: t('expenses'), data: e.monthly.map((m) => m.expense), backgroundColor: C.acc, borderRadius: 3 }] }, options: { scales: { y: { ticks: { callback: (v) => short(v) } } } } });
  const reload = () => machine(main, id, tab);
  partnersCard($('#own'), e, w).catch(() => {});
  $('#rp').onclick = () => machineReport(e);
  if (w) {
    $('#ed').onclick = async () => { const projects = await projectsList(); const m = modal({ title: t('edit'), html: catList(), wide: true, fields: eqFields(projects, e), values: e, onSubmit: async (v) => { await api('/equipment/' + id, { method: 'PUT', body: cleanPlace(v) }); toast(t('saved')); reload(); } }); wirePlace(m.form); wireOwnership(m.form); };
    $('#dl').onclick = () => confirmDel(async () => { await api('/equipment/' + id, { method: 'DELETE' }); location.hash = 'equipment'; });
    $('#mv').onclick = async () => {
      const projects = await projectsList();
      const m = modal({ title: t('move'), html: catList(), fields: [
        ...placeFields(projects, e), { name: 'move_date', label: t('date'), type: 'date', value: today() },
        { name: 'status', label: t('status'), type: 'select', blank: false, options: STATUS_E.map((s) => [s, t(s)]), value: 'working' },
        { name: 'move_note', label: t('notes'), full: true }],
        values: { current_project_id: e.current_project_id, assigned_party: e.assigned_party, current_location: e.current_location },
        onSubmit: async (v) => { await api('/equipment/' + id, { method: 'PUT', body: cleanPlace(v) }); toast(t('saved')); location.hash = `equipment/${id}/moves`; reload(); } });
      wirePlace(m.form);
    };
    $('#mt').onclick = () => maintModal(e, null, () => { location.hash = `equipment/${id}/maint`; reload(); });
  }
  const el = $('#tb');
  if (tab === 'moves') el.innerHTML = `<div class="card p0">${table(e.moves, [{ label: t('date'), k: 'date' }, { label: t('from'), k: 'from_text' }, { label: t('to'), fmt: (m) => esc(m.to_type === 'external' ? `${m.to_party || ''} (${t('external_party')})${m.to_location ? ' - ' + m.to_location : ''}` : (m.project_name || m.to_location || t('yard'))) }, { label: t('notes'), k: 'note' }, { label: t('by'), k: 'user_name' }])}</div>`;
  else if (tab === 'fuel') await fuelTab(el, e, reload);
  else if (tab === 'docs') await docsPanel(el, 'equipment', e.id, { canWrite: w });
  else if (tab === 'statement') await statementTab(el, e);
  else if (tab === 'ledger') { el.innerHTML = '<div id="lg"></div>'; await ledger($('#lg'), { equipment_id: id, canWrite: w || can('accounting', 'w'), title: `${t('ledger')} - ${e.code}`, onChange: reload }); }
  else {
    el.innerHTML = `<div class="filters"><span class="muted small">${e.maintenance.length} ${t('records')}</span><span style="margin-inline-start:auto">${xlsBtn('mxl')}</span></div><div class="card p0">${table(e.maintenance, [
      { label: t('date'), fmt: (m) => `<span class="nowrap">${esc(m.date)}</span>` }, { label: t('type'), fmt: (m) => esc(t(m.type)) }, { label: t('description'), fmt: (m) => `${esc(m.description || '')}<div class="small muted">${esc(m.parts || '')}${m.parts_cost ? ` · ${t('from_store')} ${money(m.parts_cost)}` : ''}</div>` },
      { label: t('performed_by'), k: 'performed_by' }, { label: t('downtime'), cls: 'n', fmt: (m) => m.downtime_days ? `${num(m.downtime_days)} ${t(m.downtime_unit === 'hours' ? 'hours' : 'days')}` : '' }, { label: t('amount'), cls: 'n', fmt: (m) => m.currency === 'USD' ? `${num(m.orig_cost)} $<div class="small muted">${money(m.cost)}</div>` : money(m.cost) },
      ...(w ? [{ label: '', fmt: (m) => `<span class="nowrap"><button class="btn sm" data-e="${m.id}">${t('edit')}</button> <button class="btn sm d" data-d="${m.id}">${t('del')}</button></span>` }] : [])],
    { foot: [{}, {}, {}, {}, {}, { cls: 'n', html: money(e.maintenance.reduce((a, m) => a + (m.cost || 0), 0)) }, ...(w ? [{}] : [])] })}</div>`;
    $('#mxl', el).onclick = () => download(`/export/maintenance?equipment_id=${e.id}&lang=${document.documentElement.lang}`, 'maintenance.xlsx').catch((x) => toast(x.message));
    $$('[data-d]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/maintenance/' + b.dataset.d, { method: 'DELETE' }); reload(); }, t('maint_del_note'))));
    $$('[data-e]', el).forEach((b) => (b.onclick = () => { const m = e.maintenance.find((x) => x.id == b.dataset.e);
      maintModal(e, m, reload); }));
  }
}

// Maintenance form with spare parts taken from the store.
function maintModal(e, m, done) {
  let getParts = () => [];
  const md = modal({ title: m ? t('edit') : t('add_maint'), wide: true, fields: maintFields(e, !!m),
    values: m ? { ...m, cost: m.orig_cost ?? m.cost, currency: m.currency || 'IQD', downtime_unit: m.downtime_unit || 'days' } : { date: today(), meter_hours: e.meter_hours, downtime_unit: 'days' },
    onSubmit: async (v) => {
      v.part_lines = checkParts(getParts());
      if (v.part_lines.length || m?.part_lines?.length) delete v.parts; // the parts text follows the lines
      await api(m ? '/maintenance/' + m.id : `/equipment/${e.id}/maintenance`, { method: m ? 'PUT' : 'POST', body: v });
      toast(t('saved')); done();
    } });
  if (!can('procurement')) return;
  const host = document.createElement('div'); host.className = 'parts-ed';
  $('.fg', md.el).after(host);
  partsEditor(host, m?.part_lines || []).then((g) => (getParts = g));
}

function machineReport(e) {
  const kv = (rows) => `<table>${rows.map(([a, b]) => `<tr><th style="width:35%">${a}</th><td>${b}</td></tr>`).join('')}</table>`;
  printDoc(t('eq_report'), `<h2>${esc(e.code)} · ${esc(e.name)}</h2>
    ${kv([[t('eq_cat'), esc(e.category || '')], [`${t('make')} / ${t('model')}`, esc([e.make, e.model, e.year].filter(Boolean).join(' / '))], [t('plate'), esc(e.plate || '')], [t('status'), esc(t(e.status))], [t('current_site'), esc(placeName(e))], [t('operator'), esc(e.operator || '')], [t('meter_hours'), num(e.meter_hours)], [t('next_service'), esc(e.next_service_date || '')]])}
    <h3 style="margin-top:14px">${t('finance')}</h3>${kv([[t('incomes'), money(e.income)], [t('expenses'), money(e.expense)], [t('maintenance'), money(e.maint_cost)], [t('fuel'), money(e.fuel)], [t('profit'), `<b>${money(e.profit)}</b>`]])}
    <h3 style="margin-top:14px">${t('maint_history')}</h3><table><thead><tr><th>${t('date')}</th><th>${t('type')}</th><th>${t('description')}</th><th>${t('parts')}</th><th>${t('amount')}</th></tr></thead><tbody>${e.maintenance.map((m) => `<tr><td>${esc(m.date)}</td><td>${esc(t(m.type))}</td><td>${esc(m.description || '')}</td><td>${esc(m.parts || '')}</td><td>${money(m.cost)}</td></tr>`).join('')}</tbody></table>
    <h3 style="margin-top:14px">${t('moves')}</h3><table><thead><tr><th>${t('date')}</th><th>${t('from')}</th><th>${t('to')}</th></tr></thead><tbody>${e.moves.map((m) => `<tr><td>${esc(m.date)}</td><td>${esc(m.from_text || '')}</td><td>${esc(m.to_type === 'external' ? `${m.to_party || ''} - ${m.to_location || ''}` : (m.project_name || m.to_location || ''))}</td></tr>`).join('')}</tbody></table>`, { subtitle: e.code });
}

async function fleetReport() {
  const y = new Date().getFullYear();
  modal({ title: t('fleet_report'), fields: [{ name: 'from', label: t('from'), type: 'date', value: `${y}-01-01` }, { name: 'to', label: t('to'), type: 'date', value: today() }], okText: t('preview'), onSubmit: async (v) => {
    const r = await api(`/equipment-report?from=${v.from || ''}&to=${v.to || ''}`);
    const tot = r.rows.reduce((a, e) => ({ i: a.i + e.income, x: a.x + e.expense, m: a.m + e.maint_cost }), { i: 0, x: 0, m: 0 });
    printDoc(t('fleet_report'), `<p>${t('from')} ${esc(v.from || '')} ${t('to')} ${esc(v.to || '')} · ${r.rows.length} · ${Object.entries(r.byStatus).map(([s, n]) => `${esc(t(s))}: ${n}`).join(' · ')}</p>
      <table><thead><tr><th>${t('eq_code')}</th><th>${t('eq_name')}</th><th>${t('status')}</th><th>${t('current_site')}</th><th>${t('maintenance')}</th><th>${t('downtime')}</th><th>${t('incomes')}</th><th>${t('expenses')}</th><th>${t('profit')}</th></tr></thead>
      <tbody>${r.rows.map((e) => `<tr><td>${esc(e.code)}</td><td>${esc(e.name)}</td><td>${esc(t(e.status))}</td><td>${esc(placeName(e))}</td><td>${e.maint_count.n}</td><td>${e.maint_count.d}</td><td>${short(e.income)}</td><td>${short(e.expense)}</td><td>${short(e.profit)}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td colspan="6">${t('total')}</td><td>${short(tot.i)}</td><td>${short(tot.x)}</td><td>${short(tot.i - tot.x)}</td></tr></tfoot></table>`, { subtitle: `${v.from || ''} - ${v.to || ''}` });
  } });
}

// Edit one of the Settings lists (one entry per line).
export function editList(key, title, done) {
  modal({ title, fields: [{ name: 'v', label: t('one_per_line'), type: 'textarea', attrs: 'style="min-height:260px"' }], values: { v: (state.me.lists?.[key] || []).join('\n') },
    onSubmit: async (f) => { const list = String(f.v || '').split('\n').map((x) => x.trim()).filter(Boolean); await api('/settings', { method: 'PUT', body: { lists: { [key]: list } } }); state.me.lists = { ...state.me.lists, [key]: list }; toast(t('saved')); done?.(); } });
}
