// Projects: list, create, and the project file (overview, scope, WBS, Gantt, finance, reports, log, team).
import { geoEditor } from './v_attendance.js';
import { contractTab } from './v_contracts.js';
import { docsPanel } from './v_fleet.js';
import { t, getLang } from './i18n.js';
import { $, $$, esc, api, money, short, pct, icon, chip, table, bindRows, modal, confirmDel, toast, can, state, today, addDays, usersList, projectsList, progressCell, bar, chart, C, monthNames, printDoc, STATUS_P, fdt, sgn, img, num } from './core.js';
import { ledger } from './ledger.js';
import { setTitle } from './app.js';
import { reportList } from './v_reports.js';
import { healthDot, healthCard } from './v_warn.js';

const projectFields = (users) => [
  { name: 'name', label: t('p_name'), required: true, full: true },
  { name: 'code', label: t('p_code') },
  { name: 'type', label: t('p_type'), type: 'select', blank: false, options: [['contracting', t('contracting')], ['supply', t('supply')]] },
  { name: 'client', label: t('client') }, { name: 'location', label: t('location') },
  { name: 'contract_value', label: t('contract_value'), type: 'number', attrs: 'min="0"' },
  { name: 'manager_id', label: t('manager'), type: 'select', options: users.filter((u) => u.active).map((u) => [u.id, u.name]) },
  { name: 'start_date', label: t('start'), type: 'date' }, { name: 'end_date', label: t('end'), type: 'date' },
  { name: 'status', label: t('status'), type: 'select', blank: false, options: STATUS_P.map((s) => [s, t(s)]) },
  { name: 'description', label: t('description'), type: 'textarea' },
];

export async function projects(main, [id, tab]) {
  if (id) return projectFile(main, Number(id), tab || 'overview');
  const list = await projectsList(true);
  const f = { q: '', status: '', type: '' };
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('projects')}</h1><p class="muted">${list.length} · ${t('planned')} ▏ ${t('actual')} ▬</p></div>
    ${can('projects', 'w') ? `<button class="btn p" id="np">${icon('plus')} ${t('new_project')}</button>` : ''}</div>
    <div class="filters"><input type="search" id="q" placeholder="${t('search')}">
    <select id="fs"><option value="">${t('status')}: ${t('all')}</option>${STATUS_P.map((s) => `<option value="${s}">${t(s)}</option>`).join('')}</select>
    <select id="ft"><option value="">${t('type')}: ${t('all')}</option><option value="contracting">${t('contracting')}</option><option value="supply">${t('supply')}</option></select></div>
    <div class="card p0" id="pl"></div>`;
  const draw = () => {
    const rows = list.filter((p) => (!f.status || p.status === f.status) && (!f.type || p.type === f.type) && (!f.q || `${p.name} ${p.code} ${p.client} ${p.location}`.toLowerCase().includes(f.q.toLowerCase())));
    $('#pl').innerHTML = table(rows, [
      { label: t('p_name'), fmt: (p) => `${p.status === 'active' || p.level !== 'ok' ? healthDot(p.level) + ' ' : ''}<b>${esc(p.name)}</b><div class="small muted">${esc([p.code, p.client].filter(Boolean).join(' · '))}</div>` },
      { label: t('type'), fmt: (p) => esc(t(p.type)) }, { label: t('status'), fmt: (p) => chip(p.status) },
      { label: t('progress'), fmt: (p) => `<div style="min-width:160px">${progressCell(p.actual, p.planned)}</div>` },
      { label: t('contract_value'), cls: 'n', fmt: (p) => money(p.contract_value) },
      { label: t('cost'), cls: 'n', fmt: (p) => money(p.cost) },
      { label: t('current_profit'), cls: 'n', fmt: (p) => `<span class="${sgn(p.profit)}">${money(p.profit)}</span>` },
      { label: t('end'), fmt: (p) => `<span class="nowrap">${esc(p.end_date || '')}</span>` },
    ], { onRow: true, empty: t('nothing') });
    bindRows($('#pl'), rows, (p) => (location.hash = `projects/${p.id}`));
  };
  $('#q').oninput = (e) => { f.q = e.target.value; draw(); };
  $('#fs').onchange = (e) => { f.status = e.target.value; draw(); };
  $('#ft').onchange = (e) => { f.type = e.target.value; draw(); };
  if ($('#np')) $('#np').onclick = async () => {
    const users = await usersList();
    const fields = [...projectFields(users), { name: 'template', label: t('template'), type: 'select', blank: false, options: [['building', t('tpl_building')], ['road', t('tpl_road')], ['supply', t('tpl_supply')], ['', t('tpl_none')]] },
      { name: 'scope_file', label: t('upload_scope'), type: 'file', full: true, attrs: 'accept=".xlsx,.docx,.pdf,.doc,.xls"', help: t('scope_new_help') }];
    modal({ title: t('new_project'), fields, values: { start_date: today(), end_date: addDays(today(), 365), status: 'planning', type: 'contracting', manager_id: state.me.id }, onSubmit: async (v) => {
      if (v.start_date && v.end_date && v.end_date < v.start_date) throw new Error(`${t('end')} < ${t('start')}`);
      const file = v.scope_file?.[0]; delete v.scope_file;
      if (file) v.template = '';
      const r = await api('/projects', { method: 'POST', body: v }); state.projects = null;
      location.hash = `projects/${r.id}/${file ? 'scope' : 'wbs'}`;
      if (file) setTimeout(() => importScope(r.id, file), 400);
    } });
  };
  draw();
}

const TABS = ['overview', 'scope', 'wbs', 'gantt', 'contract', 'finance', 'daily', 'docs', 'team', 'log'];

async function projectFile(main, id, tab) {
  const d = await api('/projects/' + id);
  const p = d.project, T = d.total, w = can('projects', 'w');
  setTitle(p.name);
  const tabs = TABS.filter((x) => (x !== 'finance' || can('accounting') || w) && (x !== 'daily' || can('reports')) && (x !== 'contract' || can('contracts')));
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#projects" class="small">${t('projects')}</a> / <span class="small muted">${esc(p.code || '')}</span>
    <h1>${esc(p.name)}</h1><p class="muted">${chip(p.status)} ${esc(t(p.type))} · ${esc([p.client, p.location, p.manager_name && `${t('manager')}: ${p.manager_name}`].filter(Boolean).join(' · '))} · <span class="nowrap" dir="ltr">${esc(p.start_date || '')} → ${esc(p.end_date || '')}</span></p></div>
    <button class="btn" id="prt">${icon('print')} ${t('project_report')}</button>
    ${w ? `<button class="btn" id="ed">${t('edit')}</button><button class="btn d" id="dl">${t('del')}</button>` : ''}</div>
    <div class="tabs">${tabs.map((x) => `<button data-t="${x}" class="${x === tab ? 'on' : ''}">${t(x === 'docs' ? 'documents' : x)}</button>`).join('')}</div><div id="tb"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = `projects/${id}/${b.dataset.t}`)));
  $('#prt').onclick = () => printProject(d);
  if (w) {
    $('#ed').onclick = async () => {
      const users = await usersList();
      modal({ title: t('edit'), fields: projectFields(users), values: p, onSubmit: async (v) => { await api('/projects/' + id, { method: 'PUT', body: v }); toast(t('saved')); projectFile(main, id, tab); } });
    };
    $('#dl').onclick = () => confirmDel(async () => { await api('/projects/' + id, { method: 'DELETE' }); state.projects = null; location.hash = 'projects'; }, `${t('confirm_del')} (${p.name})`);
  }
  const el = $('#tb');
  const reload = () => projectFile(main, id, tab);
  ({ overview, scope, wbs, gantt, contract: contractTab, docs: (el2, d2) => docsPanel(el2, 'project', d2.project.id, { canWrite: can('projects', 'w') }), finance, daily: dailyTab, team, log }[tab] || overview)(el, d, reload);
}

function overview(el, d) {
  const p = d.project, T = d.total, dev = T.actual - T.planned;
  const k = (l, v, s, cls = '') => `<div class="kpi"><div><div class="l">${l}</div><div class="v ${cls}">${v}</div>${s ? `<div class="s">${s}</div>` : ''}</div></div>`;
  const leaves = d.items.filter((x) => x.leaf && x.planned - x.actual > 10).sort((a, b) => (b.planned - b.actual) - (a.planned - a.actual)).slice(0, 8);
  el.innerHTML = `${healthCard(d)}<div class="kpis">
    ${k(t('actual'), pct(T.actual), `${t('planned')} ${pct(T.planned)}`)}
    ${k(t('deviation'), `${dev >= 0 ? '+' : ''}${pct(dev)}`, dev >= 0 ? t('on_schedule') : t('behind'), sgn(dev))}
    ${k(t('spi'), T.spi == null ? '—' : T.spi.toFixed(2), T.spi == null ? '' : T.spi >= 1 ? t('on_schedule') : t('behind'), T.spi == null ? '' : sgn(T.spi - 1))}
    ${k(t('cpi'), T.cpi == null ? '—' : T.cpi.toFixed(2), T.cpi == null ? '' : T.cpi >= 1 ? t('within_budget') : t('over_budget'), T.cpi == null ? '' : sgn(T.cpi - 1))}
    ${k(t('contract_value'), short(p.contract_value))}
    ${k(t('budget_total'), short(T.budget_total), `${t('cost')}: ${short(T.cost)}${T.budget_total ? ` (${pct(T.cost / T.budget_total * 100)})` : ''}`)}
    ${k(t('collected'), short(T.income), p.contract_value ? pct(T.income / p.contract_value * 100) : '')}
    ${k(t('current_profit'), short(T.profit), `${t('expected_profit')}: ${short(T.expected_profit)}`, sgn(T.profit))}
  </div>
  <div class="grid g2" style="margin-bottom:16px">
    <div class="card"><h2>${t('phases')}</h2>${d.items.filter((x) => x.depth === 0).map((x) => `<div style="margin-bottom:12px"><div class="barl" style="color:var(--ink);font-size:14px"><span>${esc(x.code)} ${esc(x.name)}</span><span>${t('actual')} ${pct(x.actual)} · ${t('planned')} ${pct(x.planned)}</span></div>${bar(x.actual, x.planned)}</div>`).join('') || `<div class="empty">${t('nothing')}</div>`}</div>
    <div class="card"><h2>${t('monthly_fin')}</h2><div class="chartbox sm"><canvas id="pc1"></canvas></div></div>
  </div>
  <div class="grid g3">
    <div class="card"><h2>${t('late_items')}</h2>${leaves.length ? leaves.map((x) => `<div class="al orange" style="margin-bottom:6px"><span class="code">${esc(x.code)}</span><span>${esc(x.name)}<br><span class="small">${pct(x.actual)} / ${pct(x.planned)}</span></span></div>`).join('') : `<p class="muted">${t('no_late')}</p>`}</div>
    <div class="card"><h2>${t('expense_mix')}</h2><div class="chartbox sm"><canvas id="pc2"></canvas></div></div>
    <div class="card"><h2>${t('on_site')}</h2>${d.equipment.length ? d.equipment.map((e) => `<a href="#equipment/${e.id}" class="al" style="margin-bottom:6px"><span>${icon('eq')}</span><span><b>${esc(e.code)}</b> ${esc(e.name)} ${chip(e.status)}</span></a>`).join('') : `<p class="muted">${t('nothing')}</p>`}</div>
  </div>`;
  chart($('#pc1'), { type: 'bar', data: { labels: d.monthly.map((m) => m.ym), datasets: [{ label: t('incomes'), data: d.monthly.map((m) => m.income), backgroundColor: C.pri, borderRadius: 3 }, { label: t('expenses'), data: d.monthly.map((m) => m.expense), backgroundColor: C.acc, borderRadius: 3 }] }, options: { scales: { y: { ticks: { callback: (v) => short(v) } } } } });
  chart($('#pc2'), { type: 'doughnut', data: { labels: d.by_category.map((x) => x.category || '—'), datasets: [{ data: d.by_category.map((x) => x.total), backgroundColor: C.pal, borderWidth: 0 }] }, options: { cutout: '60%' } });
}

async function scope(el, d, reload) {
  const w = can('projects', 'w');
  const files = await api(`/projects/${d.project.id}/files`);
  if (!el.isConnected) return;
  el.innerHTML = `<div class="grid g32"><div class="card"><label class="f">${t('scope')}<textarea id="sc" style="min-height:360px" ${w ? '' : 'readonly'} placeholder="${t('scope_ph')}">${esc(d.project.scope || '')}</textarea></label>
    ${w ? `<div style="margin-top:12px"><button class="btn p" id="ss">${t('save')}</button></div>` : ''}</div>
    <div class="card"><h2>${t('scope_files')}</h2><p class="muted small">${t('scope_upload_help')}</p>
      ${w ? `<label class="btn o" style="width:100%">${icon('plus')} ${t('upload_scope')}<input type="file" id="sf" accept=".xlsx,.docx,.pdf,.doc,.xls" hidden></label>
      <a class="btn" style="width:100%;margin-top:8px" href="/templates/scope-template.xlsx" download>${t('scope_template')}</a>` : ''}
      <div style="margin-top:14px">${files.map((f) => `<div class="al" style="margin-bottom:6px"><span>${icon('daily')}</span><span style="flex:1"><a href="${img(f.filename)}" download="${esc(f.original_name || f.filename)}">${esc(f.original_name || f.filename)}</a><br><span class="small muted">${esc(f.user_name || '')} · ${fdt(f.created_at)}</span></span>${w ? `<button class="btn sm d" data-fd="${f.id}">${t('del')}</button>` : ''}</div>`).join('') || `<p class="muted">${t('nothing')}</p>`}</div></div></div>`;
  if (!w) return;
  $('#ss').onclick = async () => { await api('/projects/' + d.project.id, { method: 'PUT', body: { scope: $('#sc').value } }); toast(t('saved')); };
  $('#sf').onchange = async (e) => { const f = e.target.files[0]; if (f) await importScope(d.project.id, f, reload); };
  $$('[data-fd]', el).forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/project-files/' + b.dataset.fd, { method: 'DELETE' }); reload(); })));
}

const ARROW_IN = 'M19 12H5M12 5l-7 7 7 7', ARROW_OUT = 'M5 12h14M12 5l7 7-7 7';
const arrowIcon = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// Upload a scope file, show the proposed breakdown for review, then create the WBS items.
export async function importScope(pid, file, done) {
  const fd = new FormData(); fd.append('file', file);
  toast(t('loading'));
  let r;
  try { r = await api(`/projects/${pid}/scope-file`, { method: 'POST', form: fd }); } catch (e) { toast(e.message); return; }
  if (!r.parsable || !r.items.length) { toast(r.parsable ? t('scope_no_items') : t('saved')); done?.(); return; }
  const items = r.items.map((x) => ({ ...x, on: true, budget: x.amount || 0 }));
  const hasExisting = (await api('/projects/' + pid)).items.length > 0;
  const radio = (v, l, c) => `<label class="f" style="flex-direction:row;gap:6px;align-items:center"><input type="radio" name="mode" value="${v}" ${c ? 'checked' : ''} style="width:auto;min-height:0"> ${l}</label>`;
  const m = modal({ title: `${t('scope_review')} (${items.length})`, wide: true, okText: t('create_breakdown'),
    html: `<p class="muted" style="margin-top:0">${t('scope_review_help')}</p>
      <div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px">
        ${hasExisting ? radio('append', t('mode_append'), true) + radio('replace', t('mode_replace')) : ''}
        <label class="f" style="flex-direction:row;gap:6px;align-items:center"><input type="checkbox" name="usetext" ${r.text ? 'checked' : ''}> ${t('scope_use_text')}</label></div>
      <div class="tw" style="max-height:55vh;overflow:auto;border:1px solid var(--line);border-radius:10px"><table class="wbs"><thead><tr><th></th><th>${t('wbs')}</th><th>${t('level')}</th><th>${t('budget')}</th></tr></thead><tbody>
      ${items.map((x, i) => `<tr data-i="${i}"><td><input type="checkbox" data-k="on" checked></td>
        <td><div class="nm" style="padding-inline-start:${(x.level - 1) * 20}px"><span class="code">${esc(x.code || '')}</span><input data-k="name" value="${esc(x.name)}" style="min-width:260px"></div>${x.qty != null ? `<span class="small muted">${num(x.qty)} ${esc(x.unit || '')}${x.rate != null ? ' × ' + num(x.rate) : ''}</span>` : ''}</td>
        <td class="nowrap"><button type="button" class="btn sm" data-lv="-1" title="${t('level')} -">${arrowIcon(ARROW_OUT)}</button><b style="margin:0 6px" data-lvl>${x.level}</b><button type="button" class="btn sm" data-lv="1" title="${t('level')} +">${arrowIcon(ARROW_IN)}</button></td>
        <td><input data-k="budget" type="number" min="0" step="any" value="${x.budget || ''}" style="width:140px"></td></tr>`).join('')}</tbody></table></div>`,
    onSubmit: async (_, form) => {
      $$('tr[data-i]', form).forEach((tr) => { const x = items[tr.dataset.i]; x.on = $('[data-k=on]', tr).checked; x.name = $('[data-k=name]', tr).value; x.budget = Number($('[data-k=budget]', tr).value) || 0; });
      const sel = items.filter((x) => x.on);
      const mode = form.querySelector('[name=mode]:checked')?.value || 'append';
      const res = await api(`/projects/${pid}/wbs-bulk`, { method: 'POST', body: { items: sel, mode, scope_text: form.usetext.checked ? r.text : null, scope_mode: 'append' } });
      toast(`${t('saved')} (${res.count})`); const target = `#projects/${pid}/wbs`; if (location.hash === target) done?.(); else location.hash = target;
    } });
  $$('[data-lv]', m.form).forEach((b) => (b.onclick = () => {
    const tr = b.closest('tr'), x = items[tr.dataset.i];
    x.level = Math.max(1, Math.min(8, x.level + Number(b.dataset.lv)));
    $('[data-lvl]', tr).textContent = x.level; $('.nm', tr).style.paddingInlineStart = `${(x.level - 1) * 20}px`;
  }));
}

function wbs(el, d, reload) {
  const w = can('projects', 'w');
  const eng = !w && can('reports', 'w'); // engineers may update progress
  const rows = d.items;
  el.innerHTML = `<p class="muted" style="margin-top:0">${t('wbs_help')}</p>
    ${w ? `<div style="display:flex;gap:8px;margin-bottom:12px"><button class="btn p" id="ar">${icon('plus')} ${t('add_phase')}</button></div>` : ''}
    <div class="card p0">${rows.length ? `<div class="tw"><table class="wbs" style="min-width:1100px"><thead><tr><th>${t('wbs')}</th><th>${t('weight')}</th><th>${t('budget')}</th><th>${t('start')}</th><th>${t('end')}</th><th>${t('actual')} %</th><th class="n">${t('planned')}</th><th>${t('progress')}</th><th class="n">${t('cost')}</th><th></th></tr></thead><tbody>
    ${rows.map((x) => {
      const ro = !w || !x.leaf;
      const inp = (k, v, type = 'text', st = '') => (w ? `<input data-k="${k}" type="${type}" value="${esc(v ?? '')}" style="${st}" ${type === 'number' ? 'step="any" min="0"' : ''}>` : esc(v ?? ''));
      return `<tr class="${x.leaf ? '' : 'par'}" data-id="${x.id}">
        <td><div class="nm" style="padding-inline-start:${x.depth * 20}px"><span class="code">${esc(x.code)}</span>${w ? `<input data-k="name" value="${esc(x.name)}" style="min-width:200px">` : esc(x.name)}</div></td>
        <td>${inp('weight', x.weight, 'number', 'width:70px')}</td>
        <td>${x.leaf ? inp('budget', x.budget || 0, 'number', 'width:130px') : `<span class="nowrap">${short(x.budget_total)}</span>`}</td>
        <td>${x.leaf && w ? inp('start_date', x.start_date, 'date') : `<span class="nowrap">${esc(x.start || '')}</span>`}</td>
        <td>${x.leaf && w ? inp('end_date', x.end_date, 'date') : `<span class="nowrap">${esc(x.end || '')}</span>`}</td>
        <td>${x.leaf && (w || eng) ? `<input data-k="actual_progress" type="number" min="0" max="100" step="any" value="${esc(x.actual_progress || 0)}" style="width:75px">` : pct(x.actual)}</td>
        <td class="n">${pct(x.planned)}</td><td style="min-width:110px">${bar(x.actual, x.planned)}</td>
        <td class="n ${x.budget_total && x.cost > x.budget_total ? 'neg' : ''}">${short(x.cost)}</td>
        <td class="nowrap">${w ? `<button class="btn sm" data-a="child" title="${t('add_child')}">+ ${t('add_child')}</button> <button class="btn sm" data-a="up" aria-label="up">${icon('up')}</button><button class="btn sm" data-a="down" aria-label="down">${icon('down')}</button> <button class="btn sm d" data-a="del">${t('del')}</button>` : ''}</td></tr>`;
    }).join('')}</tbody><tfoot><tr><td>${t('total')}</td><td></td><td class="nowrap">${short(d.total.budget_total)}</td><td>${esc(d.total.start || '')}</td><td>${esc(d.total.end || '')}</td><td>${pct(d.total.actual)}</td><td class="n">${pct(d.total.planned)}</td><td>${bar(d.total.actual, d.total.planned)}</td><td class="n">${short(d.total.cost)}</td><td></td></tr></tfoot></table></div>` : `<div class="empty"><b>${t('nothing')}</b>${t('wbs_help')}</div>`}</div>`;
  const pid = d.project.id;
  const add = async (parent) => {
    const par = parent && rows.find((r) => r.id === parent);
    await api(`/projects/${pid}/wbs`, { method: 'POST', body: { parent_id: parent || null, name: parent ? (getLang() === 'ar' ? 'بند جديد' : 'New item') : (getLang() === 'ar' ? 'مرحلة جديدة' : 'New phase'), weight: 1, start_date: par?.start_date || par?.start || d.project.start_date || today(), end_date: par?.end_date || par?.end || d.project.end_date || addDays(today(), 30) } });
    reload();
  };
  if ($('#ar')) $('#ar').onclick = () => add(null);
  $$('tr[data-id]', el).forEach((tr) => {
    const id = Number(tr.dataset.id);
    $$('input', tr).forEach((i) => (i.onchange = async () => {
      const k = i.dataset.k; let v = i.value;
      if (i.type === 'number') v = Number(v) || 0;
      try {
        if (w) await api('/wbs/' + id, { method: 'PUT', body: { [k]: v } }); else await api(`/wbs/${id}/progress`, { method: 'PUT', body: { actual_progress: v } });
        toast(t('saved')); if (k !== 'name') reload();
      } catch (e) { toast(e.message); }
    }));
    $$('[data-a]', tr).forEach((b) => (b.onclick = async () => {
      const a = b.dataset.a;
      if (a === 'child') return add(id);
      if (a === 'up' || a === 'down') { await api(`/wbs/${id}/move`, { method: 'POST', body: { dir: a } }); return reload(); }
      if (a === 'del') confirmDel(async () => { await api('/wbs/' + id, { method: 'DELETE' }); reload(); });
    }));
  });
}

function gantt(el, d) {
  const items = d.items.filter((x) => x.start && x.end);
  if (!items.length) { el.innerHTML = `<div class="card empty"><b>${t('nothing')}</b></div>`; return; }
  let s = d.project.start_date || items[0].start, e = d.project.end_date || items[0].end;
  for (const x of items) { if (x.start < s) s = x.start; if (x.end > e) e = x.end; }
  const D = (x) => new Date(x + 'T00:00:00');
  const S0 = D(s), span = Math.max(1, (D(e) - S0) / 864e5 + 1);
  const pos = (x) => Math.max(0, Math.min(100, ((D(x) - S0) / 864e5 / span) * 100));
  const mn = monthNames(); let ms = '';
  const m = new Date(S0.getFullYear(), S0.getMonth(), 1), step = span > 900 ? 3 : span > 450 ? 2 : 1;
  while (m <= D(e)) { if (m >= S0) ms += `<div class="gm" style="inset-inline-start:${pos(`${m.getFullYear()}-${String(m.getMonth() + 1).padStart(2, '0')}-01`)}%">${mn[m.getMonth()]} ${String(m.getFullYear()).slice(2)}</div>`; m.setMonth(m.getMonth() + step); }
  const td = today(), tl = td >= s && td <= e ? `<div class="today" style="inset-inline-start:${pos(td)}%" title="${td}"></div>` : '';
  el.innerHTML = `<div style="display:flex;gap:14px;flex-wrap:wrap;margin-bottom:10px" class="small muted"><span><span class="chip" style="background:#cfd9e8">&nbsp;&nbsp;</span> ${t('planned')}</span><span><span class="chip" style="background:var(--pri)">&nbsp;&nbsp;</span> ${t('actual')}</span><span><span class="chip" style="background:var(--bad)">&nbsp;</span> ${today()}</span>
    <button class="btn sm" id="gp" style="margin-inline-start:auto">${icon('print')} ${t('print')}</button></div>
    <div class="gantt"><div class="gi"><div class="gr" style="background:#f8fafc;min-height:34px"><div><b>${t('wbs')}</b></div><div class="gt">${ms}</div></div>
    ${items.map((x) => { const a = pos(x.start), b = Math.max(pos(x.end) + 100 / span, a + 0.6); return `<div class="gr ${x.leaf ? '' : 'par'}"><div style="padding-inline-start:${10 + x.depth * 14}px" title="${esc(x.name)}"><span class="code">${esc(x.code)}</span> ${esc(x.name)}</div><div class="gt">${tl}<div class="gb" style="inset-inline-start:${a}%;width:${b - a}%" title="${esc(x.name)}: ${esc(x.start)} ← ${esc(x.end)} · ${t('actual')} ${pct(x.actual)} / ${t('planned')} ${pct(x.planned)}"><i style="width:${Math.min(100, x.actual)}%"></i></div></div></div>`; }).join('')}
    </div></div>`;
  $('#gp').onclick = () => printDoc(`${t('gantt')} - ${d.project.name}`, `<style>#print .gi,.pv .gi{min-width:0}</style>${el.querySelector('.gantt').outerHTML}`);
}

async function finance(el, d, reload) {
  el.innerHTML = '<div id="lg"></div>';
  await ledger($('#lg'), { project_id: d.project.id, wbs: d.items.filter((x) => x.leaf), canWrite: can('accounting', 'w') || can('projects', 'w'), title: `${t('ledger')} - ${d.project.name}` });
}

async function dailyTab(el, d) { await reportList(el, { project_id: d.project.id }); }

async function team(el, d, reload) {
  const canGeo = state.me.role === 'admin' || d.project.manager_id === state.me.id || can('projects', 'w');
  const users = can('users') ? await usersList(true) : null;
  el.innerHTML = `<div class="card"><h2>${t('members')}</h2><p class="muted">${t('engineer_note')}</p>
    ${d.members.length ? d.members.map((u) => `<span class="chip blue" style="margin:3px">${esc(u.name)} · ${esc(t('r_' + u.role))}</span>`).join('') : `<p class="muted">${t('nothing')}</p>`}
    ${can('projects', 'w') && users ? `<div style="margin-top:14px"><button class="btn p" id="em">${t('edit')}</button></div>` : ''}</div>
    <div class="card"><h2>${t('att_geo_card')}</h2><p class="muted">${d.project.geo_lat != null ? `<span class="chip green">${t('att_set')}</span> ${t('radius')} ${d.project.geo_radius} ${getLang() === 'ar' ? 'م' : 'm'}` : `<span class="chip red">${t('att_unset')}</span>`}</p>
    ${canGeo ? `<button class="btn" id="gs">${icon('pin')} ${t('att_set_site')}</button>` : ''}</div>`;
  if ($('#gs')) $('#gs').onclick = () => geoEditor({ name: d.project.name, lat: d.project.geo_lat, lng: d.project.geo_lng, radius: d.project.geo_radius }, (v) => api('/geofences/project/' + d.project.id, { method: 'PUT', body: v }), reload);
  if ($('#em')) $('#em').onclick = () => modal({ title: t('members'), fields: [{ name: 'user_ids', label: t('users'), type: 'multiselect', full: true, options: users.filter((u) => u.active).map((u) => [u.id, `${u.name} (${t('r_' + u.role)})`]), value: d.members.map((m) => m.id) }],
    onSubmit: async (v) => { await api(`/projects/${d.project.id}/members`, { method: 'PUT', body: v }); toast(t('saved')); reload(); } });
}

async function log(el, d, reload) {
  const rows = await api(`/projects/${d.project.id}/log`);
  el.innerHTML = `<div style="margin-bottom:12px"><button class="btn p" id="an">${icon('plus')} ${t('add_note')}</button></div><div class="card p0">${table(rows, [
    { label: t('date'), fmt: (r) => `<span class="nowrap">${fdt(r.created_at)}</span>` }, { label: t('by'), k: 'user_name' }, { label: t('description'), k: 'text' }])}</div>`;
  $('#an').onclick = () => modal({ title: t('add_note'), fields: [{ name: 'text', label: t('notes'), type: 'textarea', required: true }], onSubmit: async (v) => { await api(`/projects/${d.project.id}/log`, { method: 'POST', body: v }); reload(); } });
}

function printProject(d) {
  const p = d.project, T = d.total;
  const kv = (rows) => `<table>${rows.map(([a, b]) => `<tr><th style="width:35%">${a}</th><td>${b}</td></tr>`).join('')}</table>`;
  printDoc(t('project_report'), `<h2>${esc(p.name)}</h2>
    ${kv([[t('p_code'), esc(p.code || '')], [t('client'), esc(p.client || '')], [t('location'), esc(p.location || '')], [t('manager'), esc(p.manager_name || '')], [t('status'), esc(t(p.status))], [`${t('start')} / ${t('end')}`, `${esc(p.start_date || '')} / ${esc(p.end_date || '')}`]])}
    <h3 style="margin-top:16px">${t('progress')}</h3>
    ${kv([[t('planned'), pct(T.planned)], [t('actual'), pct(T.actual)], [t('spi'), T.spi?.toFixed(2) ?? '—'], [t('cpi'), T.cpi?.toFixed(2) ?? '—'], [t('contract_value'), money(p.contract_value)], [t('budget_total'), money(T.budget_total)], [t('cost'), money(T.cost)], [t('collected'), money(T.income)], [t('current_profit'), money(T.profit)]])}
    <h3 style="margin-top:16px">${t('wbs')}</h3>
    <table><thead><tr><th>#</th><th>${t('wbs')}</th><th>${t('start')}</th><th>${t('end')}</th><th>${t('planned')}</th><th>${t('actual')}</th><th>${t('budget')}</th><th>${t('cost')}</th></tr></thead><tbody>
    ${d.items.map((x) => `<tr style="${x.leaf ? '' : 'font-weight:600'}"><td>${esc(x.code)}</td><td style="padding-inline-start:${8 + x.depth * 12}px">${esc(x.name)}</td><td>${esc(x.start || '')}</td><td>${esc(x.end || '')}</td><td>${pct(x.planned)}</td><td>${pct(x.actual)}</td><td>${short(x.budget_total)}</td><td>${short(x.cost)}</td></tr>`).join('')}</tbody></table>
    ${p.scope ? `<h3 style="margin-top:16px">${t('scope')}</h3><p style="white-space:pre-wrap">${esc(p.scope)}</p>` : ''}`, { subtitle: p.code || '' });
}
