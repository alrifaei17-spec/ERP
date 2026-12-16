// Fleet extras and documents: fuel log per machine, fleet fuel report, fleet map (GPS), document archive with expiry alerts.
import { t } from './i18n.js';
import { $, $$, esc, api, state, can, modal, toast, table, bindRows, today, money, num, icon, confirmDel, img, fdt, projectsList } from './core.js';
import { loadLeaflet } from './v_attendance.js';

const r1 = (x) => (x == null ? '—' : (Math.round(x * 10) / 10).toFixed(1));
const flagChip = (f) => (f === 'high' ? `<span class="chip red">${t('fuel_high')}</span>` : f === 'no_hours' ? `<span class="chip orange">${t('fuel_no_hours')}</span>` : '');

// ---- fuel tab on the machine page ----
export async function fuelTab(el, e, reload) {
  const d = await api(`/equipment/${e.id}/fuel`);
  const w = can('equipment', 'w');
  const tot = d.logs.reduce((a, l) => ({ l: a.l + l.liters, m: a.m + (l.amount || 0) }), { l: 0, m: 0 });
  el.innerHTML = `<div class="kpis"><div class="kpi"><div><div class="l">${t('liters_total')}</div><div class="v">${num(tot.l)}</div></div></div>
      <div class="kpi"><div><div class="l">${t('fuel_cost')}</div><div class="v">${money(tot.m)}</div></div></div>
      <div class="kpi"><div><div class="l">${t('fuel_baseline')}</div><div class="v">${r1(d.baseline)} <span class="small muted">${t('l_per_h')}</span></div><div class="s">${e.fuel_rate ? t('fuel_rate_set') : t('fuel_rate_median')} · ${t('fuel_tol')} ${d.tolerance}%</div></div></div>
      <div class="kpi"><div><div class="l">${t('fuel_flags')}</div><div class="v ${d.logs.some((l) => l.flag) ? 'neg' : ''}">${d.logs.filter((l) => l.flag).length}</div></div></div></div>
    ${w ? `<div style="margin-bottom:12px"><button class="btn p" id="nf">${icon('plus')} ${t('add_fuel')}</button></div>` : ''}
    <div class="card p0">${table(d.logs, [{ label: t('date'), k: 'date' }, { label: t('liters'), cls: 'n', fmt: (l) => num(l.liters) }, { label: t('amount'), cls: 'n', fmt: (l) => money(l.amount) },
      { label: t('meter_hours'), cls: 'n', fmt: (l) => (l.meter_hours != null ? num(l.meter_hours) : '—') }, { label: t('hours_since'), cls: 'n', fmt: (l) => (l.hours != null ? num(l.hours) : '—') },
      { label: t('l_per_h'), cls: 'n', fmt: (l) => `<b class="${l.flag ? 'neg' : ''}">${r1(l.calc_rate)}</b>` }, { label: t('status'), fmt: (l) => flagChip(l.flag) }, { label: t('fuel_source'), fmt: (l) => esc([l.source, l.filled_by].filter(Boolean).join(' · ')) },
      ...(w ? [{ label: '', fmt: (l) => `<button class="btn sm d" data-d="${l.id}">${t('del')}</button>` }] : [])], { empty: t('no_fuel') })}</div>
    <p class="small muted">${t('fuel_help')}</p>`;
  if (!w) return;
  $('#nf').onclick = () => modal({ title: t('add_fuel'), fields: [{ name: 'date', label: t('date'), type: 'date', value: today(), required: true }, { name: 'liters', label: t('liters'), type: 'number', required: true },
    { name: 'price', label: t('price_per_liter'), type: 'number', value: 750, attrs: 'step="any"' }, { name: 'currency', label: t('currency'), type: 'select', blank: false, options: [['IQD', t('iqd')], ['USD', t('usd')]] }, { name: 'meter_hours', label: t('meter_reading'), type: 'number', help: `${t('last_reading')}: ${num(e.meter_hours)}` },
    { name: 'source', label: t('fuel_source') }, { name: 'filled_by', label: t('filled_by'), value: e.operator }, { name: 'note', label: t('notes'), full: true }],
    onSubmit: async (v) => { const r = await api(`/equipment/${e.id}/fuel`, { method: 'POST', body: v }); toast(r.flag ? t('fuel_flag_toast') : t('saved')); reload(); } });
  $$('[data-d]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/fuel/' + b.dataset.d, { method: 'DELETE' }); reload(); })));
}

// ---- fleet fuel report ----
export async function fuelReport(main) {
  const first = today().slice(0, 8) + '01';
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#equipment" class="small">${t('equipment')}</a><h1>${t('fuel_report')}</h1></div></div>
    <div class="filters"><label>${t('from')} <input type="date" id="f1" value="${first}"></label><label>${t('to')} <input type="date" id="f2" value="${today()}"></label></div><div id="fr"></div>`;
  const load = async () => {
    const d = await api(`/fuel-report?from=${$('#f1').value}&to=${$('#f2').value}`);
    $('#fr').innerHTML = `${d.flagged.length ? `<div class="card p0"><h2 style="padding:14px 16px 0">${t('fuel_flags')} <span class="chip red">${d.flagged.length}</span></h2>${table(d.flagged, [{ label: t('date'), k: 'date' },
        { label: t('equipment'), fmt: (x) => `<a href="#equipment/${x.equipment_id}/fuel"><b>${esc(x.code)}</b> ${esc(x.name)}</a>` }, { label: t('liters'), cls: 'n', fmt: (x) => num(x.liters) },
        { label: t('l_per_h'), cls: 'n', fmt: (x) => `<b class="neg">${r1(x.rate)}</b>` }, { label: t('fuel_baseline'), cls: 'n', fmt: (x) => r1(x.fuel_rate) }, { label: t('status'), fmt: (x) => flagChip(x.flag) }])}</div>` : ''}
      <div class="card p0">${table(d.rows, [{ label: t('equipment'), fmt: (x) => `<b>${esc(x.code)}</b> ${esc(x.name)}` }, { label: t('fills'), cls: 'n', k: 'fills' }, { label: t('liters'), cls: 'n', fmt: (x) => num(x.liters) },
        { label: t('amount'), cls: 'n', fmt: (x) => money(x.amount) }, { label: t('avg_rate'), cls: 'n', fmt: (x) => r1(x.avg_rate) }, { label: t('fuel_baseline'), cls: 'n', fmt: (x) => r1(x.fuel_rate) },
        { label: t('fuel_flags'), cls: 'n', fmt: (x) => (x.flagged ? `<span class="chip red">${x.flagged}</span>` : '0') }], { onRow: true, foot: [{ html: t('total') }, { cls: 'n', html: d.rows.reduce((a, x) => a + x.fills, 0) }, { cls: 'n', html: num(d.rows.reduce((a, x) => a + x.liters, 0)) }, { cls: 'n', html: money(d.rows.reduce((a, x) => a + x.amount, 0)) }, {}, {}, {}] })}</div>`;
    bindRows($('#fr .card.p0:last-child'), d.rows, (x) => (location.hash = `equipment/${x.id}/fuel`));
  };
  $('#f1').onchange = load; $('#f2').onchange = load; load();
}

// ---- fleet map ----
export async function fleetMap(main) {
  const list = await api('/fleet-map');
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#equipment" class="small">${t('equipment')}</a><h1>${t('fleet_map')}</h1><p class="muted">${list.length} ${t('with_gps')}</p></div></div>
    <div class="card p0"><div id="fm" class="geomap" style="height:560px;border:0"></div></div><p class="small muted">${t('gps_help')}</p>`;
  if (!list.length) return;
  const L = await loadLeaflet().catch(() => null);
  if (!L || !$('#fm')) return;
  const map = L.map($('#fm'));
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap' }).addTo(map);
  const col = { working: '#15803d', idle: '#d97706', maintenance: '#f26b1d', broken: '#c62828' };
  const pts = list.map((e) => {
    L.circleMarker([e.gps_lat, e.gps_lng], { radius: 8, color: '#fff', weight: 2, fillColor: col[e.status] || '#64748b', fillOpacity: 1 }).addTo(map)
      .bindPopup(`<b>${esc(e.code)}</b> ${esc(e.name)}<br>${esc(e.project_name || '')}<br>${t('last_seen')}: ${esc(fdt(e.gps_at))}${e.gps_speed ? ` · ${num(e.gps_speed)} km/h` : ''}<br><a href="#equipment/${e.id}">${t('open')}</a>`);
    return [e.gps_lat, e.gps_lng];
  });
  map.fitBounds(L.latLngBounds(pts).pad(0.2));
  setTimeout(() => map.invalidateSize(), 60);
}

// ---- documents (generic panel, used on machines, projects, staff and the archive page) ----
const KINDS = {
  equipment: ['registration', 'insurance', 'inspection', 'permit', 'other'],
  employee: ['operator_license', 'driving_license', 'id_card', 'residency', 'contract', 'other'],
  project: ['contract', 'guarantee', 'drawing', 'permit', 'correspondence', 'other'],
  company: ['registration', 'license', 'tax', 'insurance', 'other'],
};
const xchip = (d) => (d.expiry_status === 'expired' ? `<span class="chip red">${t('expired')}</span>` : d.expiry_status === 'expiring' ? `<span class="chip orange">${t('expiring')}</span>` : d.expiry_status === 'valid' ? `<span class="chip green">${t('valid')}</span>` : '');
const docCols = (withOwner, w) => [{ label: t('doc_title'), fmt: (d) => `<b>${esc(d.title || t('dk_' + d.kind))}</b><div class="small muted">${esc(t('dk_' + d.kind))}${d.number ? ' · ' + esc(d.number) : ''}</div>` },
  ...(withOwner ? [{ label: t('doc_owner'), fmt: (d) => `${esc(t('ot_' + d.owner_type))}${d.owner_name ? ': ' + esc(d.owner_name) : ''}` }] : []),
  { label: t('issuer'), k: 'issuer' }, { label: t('amount'), cls: 'n', fmt: (d) => (d.amount ? money(d.amount) : '') }, { label: t('issue_date'), k: 'issue_date' },
  { label: t('expiry_date'), fmt: (d) => `${esc(d.expiry_date || '—')} ${xchip(d)}` },
  { label: '', fmt: (d) => `<span class="nowrap">${d.file ? `<a class="btn sm" href="${img(d.file)}" target="_blank" rel="noopener">${icon('down')} ${t('open_file')}</a> ` : ''}${w ? `<button class="btn sm" data-ed="${d.id}">${t('edit')}</button> <button class="btn sm d" data-dl="${d.id}">${t('del')}</button>` : ''}</span>` }];

function docForm(type, ownerId, row, done, owners) {
  const fields = [...(owners ? [{ name: 'owner', label: t('doc_owner'), type: 'select', required: true, options: owners }] : []),
    { name: 'kind', label: t('doc_kind'), type: 'select', blank: false, options: (KINDS[type] || KINDS.company).map((k) => [k, t('dk_' + k)]) }, { name: 'title', label: t('doc_title') },
    { name: 'number', label: t('doc_number') }, { name: 'issuer', label: t('issuer') }, { name: 'issue_date', label: t('issue_date'), type: 'date' }, { name: 'expiry_date', label: t('expiry_date'), type: 'date' },
    { name: 'amount', label: t('doc_amount'), type: 'number', help: t('doc_amount_help') }, { name: 'file', label: t('file'), type: 'file', attrs: 'accept=".pdf,.doc,.docx,.xls,.xlsx,.png,.jpg,.jpeg,.dwg,.dxf,.zip"' }, { name: 'notes', label: t('notes'), type: 'textarea' }];
  modal({ title: row ? t('edit') : t('new_doc'), fields, values: row || {}, onSubmit: async (v) => {
    const fd = new FormData();
    for (const [k, x] of Object.entries(v)) if (k !== 'file' && k !== 'owner' && x != null) fd.append(k, x);
    if (v.file?.[0]) fd.append('file', v.file[0]);
    if (!row) { let oid = ownerId; if (v.owner) oid = v.owner; fd.append('owner_type', type); if (oid != null) fd.append('owner_id', oid); }
    await api(row ? '/documents/' + row.id : '/documents', { method: row ? 'PUT' : 'POST', form: fd }); toast(t('saved')); done();
  } });
}

export async function docsPanel(el, type, ownerId, { canWrite } = {}) {
  const docs = await api(`/documents?owner_type=${type}${ownerId != null ? '&owner_id=' + encodeURIComponent(ownerId) : ''}`);
  const w = canWrite ?? false;
  const re = () => docsPanel(el, type, ownerId, { canWrite });
  el.innerHTML = `${w ? `<div style="margin-bottom:12px"><button class="btn p" data-new>${icon('plus')} ${t('new_doc')}</button></div>` : ''}<div class="card p0">${table(docs, docCols(false, w), { empty: t('no_docs') })}</div>`;
  if (!w) return;
  $('[data-new]', el).onclick = () => docForm(type, ownerId, null, re);
  $$('[data-ed]', el).forEach((b) => (b.onclick = () => docForm(type, ownerId, docs.find((d) => String(d.id) === b.dataset.ed), re)));
  $$('[data-dl]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/documents/' + b.dataset.dl, { method: 'DELETE' }); re(); })));
}

// ---- document archive page ----
export async function documents(main, [tab = 'expiring']) {
  const tabs = [['expiring', 'docs_expiring'], ['project', 'ot_project'], ['equipment', 'ot_equipment'], ['employee', 'ot_employee'], ['company', 'ot_company']];
  const writable = { project: can('projects', 'w'), equipment: can('equipment', 'w'), employee: can('payroll', 'w'), company: can('settings', 'w') };
  main.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="db"></div>`;
  $$('.tabs button', main).forEach((b) => (b.onclick = () => (location.hash = 'documents/' + b.dataset.t)));
  const el = $('#db');
  const docs = await api(tab === 'expiring' ? '/documents?expiring=60' : `/documents?owner_type=${tab}`);
  const w = tab !== 'expiring' && writable[tab];
  const owners = async () => {
    if (tab === 'project') return (await projectsList()).map((p) => [p.id, p.name]);
    if (tab === 'equipment') return (await api('/equipment')).map((e) => [e.id, `${e.code} ${e.name}`]);
    if (tab === 'employee') return (await api('/employees')).filter((e) => e.status === 'active').map((e) => [e.id, e.name]);
    return null;
  };
  el.innerHTML = `${tab === 'expiring' ? `<div class="card"><p class="muted" style="margin:0">${t('docs_expiring_help')}</p></div>` : ''}
    ${w ? `<div style="margin-bottom:12px"><button class="btn p" id="nd">${icon('plus')} ${t('new_doc')}</button></div>` : ''}
    <div class="card p0">${table(docs, docCols(true, w || (tab === 'expiring' && false)), { empty: t('no_docs') })}</div>`;
  const re = () => documents(main, [tab]);
  if ($('#nd')) $('#nd').onclick = async () => docForm(tab, null, null, re, await owners());
  $$('[data-ed]', el).forEach((b) => (b.onclick = () => docForm(tab, null, docs.find((d) => String(d.id) === b.dataset.ed), re)));
  $$('[data-dl]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/documents/' + b.dataset.dl, { method: 'DELETE' }); re(); })));
  void state;
}
