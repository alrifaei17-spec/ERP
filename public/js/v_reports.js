// Site daily reports, review, consolidated daily/weekly report, notices.
import { t } from './i18n.js';
import { $, $$, esc, api, money, short, pct, icon, chip, table, bindRows, modal, confirmDel, toast, can, today, addDays, projectsList, printDoc, img, fdt, state, bar } from './core.js';

export async function daily(main, [id]) {
  if (id) return reportView(main, Number(id));
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('daily')}</h1></div><a class="btn" href="#consolidated">${icon('cons')} ${t('consolidated')}</a></div><div id="rl"></div>`;
  await reportList($('#rl'), {});
}

export async function reportList(el, { project_id }) {
  const projects = await projectsList();
  const f = { project_id: project_id || '', status: '', from: addDays(today(), -14), to: '' };
  el.innerHTML = `<div class="filters">
    ${project_id ? '' : `<select data-f="project_id"><option value="">${t('project')}: ${t('all')}</option>${projects.map((p) => `<option value="${p.id}">${esc(p.name)}</option>`).join('')}</select>`}
    <select data-f="status"><option value="">${t('status')}: ${t('all')}</option>${['submitted', 'approved', 'returned'].map((s) => `<option value="${s}">${t(s)}</option>`).join('')}</select>
    <label class="f">${t('from')}<input type="date" data-f="from" value="${f.from}"></label><label class="f">${t('to')}<input type="date" data-f="to"></label>
    ${can('reports', 'w') ? `<button class="btn o" id="nr" style="margin-inline-start:auto">${icon('cam')} ${t('new_report')}</button>` : ''}</div><div class="card p0" id="rt"></div>`;
  const load = async () => {
    const q = new URLSearchParams(Object.entries(f).filter(([, v]) => v));
    const rows = await api('/daily-reports?' + q);
    $('#rt', el).innerHTML = table(rows, [
      { label: t('date'), fmt: (r) => `<b class="nowrap">${esc(r.date)}</b>` }, { label: t('project'), k: 'project_name' }, { label: t('by'), k: 'user_name' },
      { label: t('manpower'), cls: 'n', k: 'manpower' }, { label: t('work_done'), fmt: (r) => esc((r.work_done || '').slice(0, 90)) },
      { label: t('issues'), fmt: (r) => (r.issues ? `<span class="neg">${esc(r.issues.slice(0, 60))}</span>` : '') },
      { label: t('photos'), cls: 'n', fmt: (r) => (r.photos.length ? `${icon('cam').replace('<svg', '<svg width="15" height="15"')} ${r.photos.length}` : '') },
      { label: t('status'), fmt: (r) => chip(r.status) }], { onRow: true });
    bindRows($('#rt', el), rows, (r) => (location.hash = 'daily/' + r.id));
  };
  $$('[data-f]', el).forEach((i) => (i.onchange = () => { f[i.dataset.f] = i.value; load(); }));
  if ($('#nr', el)) $('#nr', el).onclick = () => reportForm(null, project_id, load);
  await load();
}

export function reportForm(r, project_id, done) {
  return projectsList().catch((e) => { toast(e.message); throw e; }).then((projects) => {
    const act = projects.filter((p) => p.status !== 'completed');
    const fields = [
      { name: 'project_id', label: t('project'), type: 'select', required: true, options: act.map((p) => [p.id, p.name]), value: r?.project_id || project_id || (act.length === 1 ? act[0].id : '') },
      { name: 'date', label: t('date'), type: 'date', required: true, value: r?.date || today() },
      { name: 'weather', label: t('weather'), value: r?.weather }, { name: 'manpower', label: t('manpower'), type: 'number', value: r?.manpower },
      { name: 'equipment_used', label: t('equipment_used'), full: true, value: r?.equipment_used },
      { name: 'work_done', label: t('work_done'), type: 'textarea', required: true, value: r?.work_done },
      { name: 'plan_tomorrow', label: t('plan_tomorrow'), type: 'textarea', value: r?.plan_tomorrow },
      { name: 'issues', label: t('issues'), type: 'textarea', value: r?.issues }, { name: 'safety', label: t('safety'), full: true, value: r?.safety },
      { name: 'photos', label: t('add_photos'), type: 'file', multiple: true, full: true },
    ];
    modal({ title: r ? t('edit') : t('new_report'), fields, wide: true, onSubmit: async (v, form) => {
      const fd = new FormData();
      for (const [k, val] of Object.entries(v)) if (k !== 'photos' && val != null) fd.append(k, val);
      for (const file of form.elements.photos.files) fd.append('photos', file);
      if (r) {
        const body = { ...v }; delete body.photos;
        await api('/daily-reports/' + r.id, { method: 'PUT', body });
        if (form.elements.photos.files.length) { const pf = new FormData(); for (const file of form.elements.photos.files) pf.append('photos', file); await api(`/daily-reports/${r.id}/photos`, { method: 'POST', form: pf }); }
      } else if ((await api('/daily-reports', { method: 'POST', form: fd }))?.queued) { toast(t('saved_offline')); return; }
      toast(t('saved')); done?.();
    } });
    const fi = $('.ov input[type=file]'); if (fi) fi.setAttribute('capture', 'environment');
    if (fi) fi.removeAttribute('capture'); // keep gallery + camera choice on phones
  });
}

async function reportView(main, id) {
  const r = await api('/daily-reports/' + id);
  const mine = r.user_id === state.me.id, mgr = can('projects', 'w');
  const sec = (l, v) => (v ? `<h3 style="margin-top:14px">${l}</h3><p style="white-space:pre-wrap;margin:0">${esc(v)}</p>` : '');
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#daily" class="small">${t('daily')}</a><h1>${esc(r.project_name)} · ${esc(r.date)}</h1><p class="muted">${chip(r.status)} ${t('by')} ${esc(r.user_name)} · ${fdt(r.created_at)}</p></div>
    <button class="btn" id="pr">${icon('print')} ${t('print')}</button>
    ${mgr && r.status !== 'approved' ? `<button class="btn p" id="ap">${t('approve')}</button><button class="btn" id="rt">${t('return')}</button>` : ''}
    ${(mine && r.status !== 'approved') || mgr ? `<button class="btn" id="ed">${t('edit')}</button><button class="btn d" id="dl">${t('del')}</button>` : ''}</div>
    <div class="grid g32"><div class="card" id="body">
      <dl class="kv"><dt>${t('weather')}</dt><dd>${esc(r.weather || '—')}</dd><dt>${t('manpower')}</dt><dd>${esc(r.manpower ?? '—')}</dd><dt>${t('equipment_used')}</dt><dd>${esc(r.equipment_used || '—')}</dd></dl>
      ${sec(t('work_done'), r.work_done)}${sec(t('plan_tomorrow'), r.plan_tomorrow)}${r.issues ? `<div class="al red" style="margin-top:14px"><span>${icon('alert')}</span><span><b>${t('issues')}</b><br>${esc(r.issues)}</span></div>` : ''}${sec(t('safety'), r.safety)}
      ${r.review_note ? `<div class="al blue" style="margin-top:14px"><span><b>${t('review_note')}</b> (${esc(r.reviewer_name || '')})<br>${esc(r.review_note)}</span></div>` : ''}</div>
      <div class="card"><h2>${t('photos')} (${r.photos.length})</h2><div class="photos">${r.photos.map((p) => `<a href="${img(p.filename)}" target="_blank" rel="noopener"><img src="${img(p.filename)}" alt="" loading="lazy"></a>`).join('') || `<p class="muted">${t('nothing')}</p>`}</div></div></div>`;
  const reload = () => reportView(main, id);
  const review = (status) => modal({ title: t(status === 'approved' ? 'approve' : 'return'), fields: [{ name: 'review_note', label: t('review_note'), type: 'textarea', required: status === 'returned' }], onSubmit: async (v) => { await api('/daily-reports/' + id, { method: 'PUT', body: { status, ...v } }); toast(t('saved')); reload(); } });
  if ($('#ap')) $('#ap').onclick = () => review('approved');
  if ($('#rt')) $('#rt').onclick = () => review('returned');
  if ($('#ed')) $('#ed').onclick = () => reportForm(r, null, reload);
  if ($('#dl')) $('#dl').onclick = () => confirmDel(async () => { await api('/daily-reports/' + id, { method: 'DELETE' }); location.hash = 'daily'; });
  $('#pr').onclick = () => printDoc(t('daily'), `<h2>${esc(r.project_name)}</h2><p>${t('date')}: ${esc(r.date)} · ${t('by')}: ${esc(r.user_name)} · ${esc(t(r.status))}</p>${$('#body').innerHTML}
    <div class="photos" style="margin-top:12px">${r.photos.map((p) => `<img src="${img(p.filename)}" style="width:31%;height:150px;object-fit:cover">`).join('')}</div>`, { subtitle: r.date });
}

// ---- consolidated daily / weekly report ----
export async function consolidated(main, [mode, date]) {
  mode = mode === 'weekly' ? 'weekly' : 'daily';
  const to = date || today(), from = mode === 'weekly' ? addDays(to, -6) : to;
  const d = await api(`/consolidated?from=${from}&to=${to}`);
  const all = d.projects.flatMap((p) => p.reports);
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('consolidated')}</h1><p class="muted">${from === to ? from : `${from} ← ${to}`}</p></div>
    <div class="tabs" style="margin:0;border:0"><button data-m="daily" class="${mode === 'daily' ? 'on' : ''}">${t('daily_cons')}</button><button data-m="weekly" class="${mode === 'weekly' ? 'on' : ''}">${t('weekly_cons')}</button></div>
    <input type="date" id="dt" value="${to}" style="width:auto"><button class="btn p" id="pr">${icon('print')} ${t('print')}</button></div>
    <div class="kpis"><div class="kpi"><span class="ic">${icon('daily')}</span><div><div class="l">${t('reports_count')}</div><div class="v">${all.length}</div></div></div>
    <div class="kpi o"><span class="ic">${icon('people')}</span><div><div class="l">${t('manpower')}</div><div class="v">${d.projects.reduce((a, p) => a + p.manpower, 0)}</div></div></div>
    <div class="kpi r"><span class="ic">${icon('alert')}</span><div><div class="l">${t('site_issues')}</div><div class="v">${d.projects.reduce((a, p) => a + p.issues.length, 0)}</div></div></div>
    <div class="kpi"><span class="ic">${icon('down2')}</span><div><div class="l">${t('expenses')}</div><div class="v">${short(d.projects.reduce((a, p) => a + p.expense, 0))}</div></div></div></div>
    ${d.missing.length ? `<div class="al orange" style="margin-bottom:14px"><span>${icon('alert')}</span><span><b>${t('missing_reports')}:</b> ${d.missing.map(esc).join('، ')}</span></div>` : ''}
    <div id="doc">${body(d)}</div>`;
  $$('[data-m]').forEach((b) => (b.onclick = () => (location.hash = `consolidated/${b.dataset.m}/${$('#dt').value}`)));
  $('#dt').onchange = (e) => (location.hash = `consolidated/${mode}/${e.target.value}`);
  $('#pr').onclick = () => printDoc(mode === 'weekly' ? `${t('consolidated')} - ${t('weekly_cons')}` : `${t('consolidated')} - ${t('daily_cons')}`, $('#doc').innerHTML, { subtitle: from === to ? from : `${from} - ${to}` });
}
function body(d) {
  return d.projects.map((p) => `<div class="card" style="margin-bottom:14px;page-break-inside:avoid"><div style="display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin-bottom:8px"><h2 style="margin:0;margin-inline-end:auto">${esc(p.name)}</h2>${chip(p.status)}
    <span class="small">${t('actual')} ${pct(p.actual)} / ${t('planned')} ${pct(p.planned)}</span><span style="width:140px">${bar(p.actual, p.planned)}</span></div>
    <p class="small muted" style="margin:0 0 8px">${t('manpower')}: ${p.manpower} · ${t('expenses')}: ${money(p.expense)} · ${t('incomes')}: ${money(p.income)}</p>
    ${p.reports.length ? `<table><thead><tr><th>${t('date')}</th><th>${t('by')}</th><th>${t('work_done')}</th><th>${t('plan_tomorrow')}</th><th>${t('issues')}</th></tr></thead><tbody>${p.reports.map((r) => `<tr><td class="nowrap">${esc(r.date)}</td><td>${esc(r.user_name)}</td><td style="white-space:pre-wrap">${esc(r.work_done || '')}</td><td style="white-space:pre-wrap">${esc(r.plan_tomorrow || '')}</td><td class="neg">${esc(r.issues || '')}</td></tr>`).join('')}</tbody></table>`
      : `<p class="muted">${t('nothing')}</p>`}
    ${p.reports.some((r) => r.photos.length) ? `<div class="photos" style="margin-top:8px">${p.reports.flatMap((r) => r.photos).slice(0, 8).map((ph) => `<img src="${img(ph.filename)}" alt="">`).join('')}</div>` : ''}</div>`).join('') || `<div class="card empty">${t('nothing')}</div>`;
}

// ---- notices ----
export async function notices(main) {
  const list = await api('/notices');
  const w = can('notices', 'w');
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('notices')}</h1><p class="muted">${t('notice_help')}</p></div>${w ? `<button class="btn p" id="nn">${icon('plus')} ${t('new_notice')}</button>` : ''}</div>
    <div style="display:flex;flex-direction:column;gap:10px">${list.map((n) => `<div class="card" style="border-inline-start:4px solid ${n.priority === 'urgent' ? 'var(--bad)' : n.priority === 'high' ? 'var(--acc)' : 'var(--pri)'}">
      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><h3 style="margin:0;margin-inline-end:auto">${esc(n.title)}</h3>${chip(n.priority)}<span class="chip blue">${esc(n.project_name || t('all_staff'))}</span>${(n.channels || '').split(',').filter(Boolean).map((c) => `<span class="chip green">${c === 'email' ? t('email') : 'WhatsApp'}</span>`).join('')}${w ? `<button class="btn sm d" data-d="${n.id}">${t('del')}</button>` : ''}</div>
      <p style="white-space:pre-wrap;margin:8px 0">${esc(n.body || '')}</p><div class="small muted">${esc(n.author || '')} · ${fdt(n.created_at)}</div></div>`).join('') || `<div class="card empty">${t('nothing')}</div>`}</div>`;
  $$('[data-d]').forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/notices/' + b.dataset.d, { method: 'DELETE' }); notices(main); })));
  if ($('#nn')) $('#nn').onclick = async () => {
    const projects = await projectsList();
    modal({ title: t('new_notice'), fields: [{ name: 'title', label: t('title'), required: true, full: true }, { name: 'body', label: t('body'), type: 'textarea' },
      { name: 'project_id', label: t('project'), type: 'select', blank: t('all_staff'), options: projects.map((p) => [p.id, p.name]) },
      { name: 'priority', label: t('priority'), type: 'select', blank: false, options: ['normal', 'high', 'urgent'].map((x) => [x, t(x)]) },
      { name: 'send_email', label: `${t('send_by_email')}${state.me.emailEnabled ? '' : ' (' + t('not_connected') + ')'}`, type: 'checkbox', value: state.me.emailEnabled ? 1 : 0, full: true },
      { name: 'send_whatsapp', label: `${t('send_by_whatsapp')}${state.me.whatsappEnabled ? '' : ' (' + t('not_connected') + ')'}`, type: 'checkbox', value: state.me.whatsappEnabled ? 1 : 0, full: true },
      { name: 'include_employees', label: t('include_employees'), type: 'checkbox', full: true }],
    onSubmit: async (v) => { await api('/notices', { method: 'POST', body: v }); toast(t('saved')); notices(main); } });
  };
}
