// Geofenced attendance: check in/out from the phone, attendance records, and the work-site map editor.
import { t, getLang } from './i18n.js';
import { $, $$, esc, api, state, can, modal, toast, table, today, addDays, printDoc, icon, fdt } from './core.js';
import { myLeaveCard } from './v_hr.js';

const TABS = ['att_me', 'att_records', 'att_sites'];

export async function attendance(main, [tab = 'me']) {
  const tabs = [['me', 'att_me'], ['records', 'att_records'], ['sites', 'att_sites']];
  main.innerHTML = `<div class="tabs">${tabs.map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="ab"></div>`;
  $$('.tabs button', main).forEach((b) => (b.onclick = () => (location.hash = 'attendance/' + b.dataset.t)));
  const el = $('#ab');
  if (tab === 'records') return records(el);
  if (tab === 'sites') return sites(el);
  return me(el);
}

// ---- errors from the server, in words people understand ----
export function attErr(e) {
  const d = e.data || {}, m = d.error || e.message;
  if (m === 'outside_site') return t('att_outside').replace('{d}', d.dist).replace('{r}', d.radius);
  if (m === 'low_accuracy') return t('att_low_acc').replace('{a}', Math.round(d.acc));
  if (['site_not_set', 'already_checked_in', 'not_checked_in', 'no_site', 'offline_too_old'].includes(m)) return t('att_' + m);
  return m;
}

export function locate() {
  return new Promise((res, rej) => {
    if (!window.isSecureContext) return rej(new Error(t('att_https')));
    if (!navigator.geolocation) return rej(new Error(t('att_no_gps')));
    navigator.geolocation.getCurrentPosition(
      (p) => res({ lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
      (er) => rej(new Error(er.code === 1 ? t('att_denied') : t('att_no_fix'))),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 0 });
  });
}

// Shown when no work site has its circle on the map yet: says why check-in is not possible, and lets whoever may set it do so here.
export function setupNote(el, d, done) {
  const s = d.sites.find((x) => x.can_edit) || d.sites[0];
  if (!s || d.open || d.sites.some((x) => x.lat != null && x.radius)) return null;
  const edit = () => geoEditor({ name: s.name }, (v) => api(s.type === 'location' ? '/geofences/location' : '/geofences/project/' + s.ref, { method: 'PUT', body: s.type === 'location' ? { ...v, name: s.name } : v }), done);
  el.innerHTML = `<div class="al orange att-setup"><span>${s.can_edit ? `${t('att_setup_admin')} <b>${esc(s.name)}</b>` : t('att_site_not_set')}</span>${s.can_edit ? `<button type="button" class="btn sm o">${icon('pin')} ${t('att_setup_btn')}</button>` : ''}</div>`;
  if (s.can_edit) $('button', el).onclick = edit;
  return s.can_edit ? edit : () => toast(t('att_unset'));
}
// Sites that are ready for check-in come first in the list.
export const readyFirst = (d) => d.sites.sort((a, b) => (b.lat != null && !!b.radius) - (a.lat != null && !!a.radius));

const mu = () => (getLang() === 'ar' ? 'م' : 'm');
const hm = (s) => (s ? String(s).slice(11, 16) : '—');
const hrs = (x) => (x == null ? '—' : `${Math.floor(x)}:${String(Math.round((x % 1) * 60)).padStart(2, '0')}`);

// ---- my attendance ----
async function me(el) {
  const d = await api('/attendance/me');
  const open = d.open;
  readyFirst(d);
  el.innerHTML = `<div class="att-card card">
    <div class="att-clock" id="clk"></div><div class="muted small">${esc(d.today)}</div>
    ${open ? `<p class="att-state in">${icon('pin')} ${t('att_in_since')} <b>${hm(open.check_in)}</b> · ${esc(open.site_name)}</p>`
      : `<p class="att-state">${t('att_not_in')}</p>`}
    ${!open && d.sites.length > 1 ? `<label class="f" style="max-width:340px;margin:0 auto 12px">${t('att_site')}<select id="st">${d.sites.map((s) => `<option value="${s.type}|${esc(s.ref)}">${esc(s.name)}${s.lat == null ? ' — ' + t('att_unset') : ''}</option>`).join('')}</select></label>`
      : !open && d.sites.length === 1 ? `<p class="muted">${t('att_site')}: <b>${esc(d.sites[0].name)}</b>${d.sites[0].lat == null ? ` <span class="chip red">${t('att_unset')}</span>` : ` <span class="chip">${t('radius')} ${d.sites[0].radius} ${mu()}</span>`}</p>` : ''}
    ${!d.sites.length ? `<p class="err">${t('att_no_site')}</p>` : ''}
    <button class="btn p att-btn ${open ? 'out' : ''}" id="go" ${!open && !d.sites.length ? 'disabled' : ''}>${icon(open ? 'x' : 'pin')} ${t(open ? 'check_out' : 'check_in')}</button>
    <div id="asn"></div><p class="err" id="ae" hidden></p><p class="small muted">${t('att_hint')}</p></div>
    <div id="mylv"></div>
    <div class="card p0"><h2 style="padding:14px 16px 0">${t('att_history')}</h2>${table(d.history, [
      { label: t('date'), k: 'date' }, { label: t('att_site'), k: 'site_name' }, { label: t('check_in'), fmt: (r) => hm(r.check_in) }, { label: t('check_out'), fmt: (r) => hm(r.check_out) },
      { label: t('hours'), fmt: (r) => hrs(r.check_out ? (new Date(r.check_out.replace(' ', 'T')) - new Date(r.check_in.replace(' ', 'T'))) / 36e5 : null) }])}</div>`;
  const tick = () => { const c = $('#clk'); if (!c) return clearInterval(iv); c.textContent = new Date().toLocaleTimeString(getLang() === 'ar' ? 'ar-IQ' : 'en-GB', { hour: '2-digit', minute: '2-digit' }); };
  const iv = setInterval(tick, 15000); tick();
  myLeaveCard($('#mylv')).catch(() => {});
  const setup = setupNote($('#asn'), d, () => me(el));
  $('#go').onclick = async () => {
    if (setup) return setup();
    const b = $('#go'), er = $('#ae'); er.hidden = true; b.disabled = true; const txt = b.innerHTML; b.textContent = t('att_locating');
    try {
      const pos = await locate();
      let r;
      if (open) r = await api('/attendance/check-out', { method: 'POST', body: pos });
      else {
        const [type, ref] = ($('#st')?.value || `${d.sites[0]?.type}|${d.sites[0]?.ref}`).split('|');
        r = await api('/attendance/check-in', { method: 'POST', body: { ...pos, site_type: type, site_ref: ref } });
      }
      if (r?.queued) { toast(t('saved_offline')); b.innerHTML = txt; er.textContent = t('att_saved_offline'); er.hidden = false; return; }
      toast(t(open ? 'att_out_ok' : 'att_in_ok')); me(el);
    } catch (e) { er.textContent = attErr(e); er.hidden = false; b.disabled = false; b.innerHTML = txt; }
  };
}

// ---- records ----
async function records(el) {
  const g = await api('/geofences').catch(() => ({ projects: [], locations: [] }));
  const siteOpts = [...g.locations.map((l) => ['location:' + l.name, l.name]), ...g.projects.map((p) => ['project:' + p.id, p.name])];
  el.innerHTML = `<div class="filters"><label>${t('from')} <input type="date" id="f1" value="${today()}"></label><label>${t('to')} <input type="date" id="f2" value="${today()}"></label>
    <select id="fs"><option value="">${t('all_sites')}</option>${siteOpts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>
    <button class="btn" id="wk">${t('this_week')}</button><button class="btn" id="pr" style="margin-inline-start:auto">${icon('print')} ${t('print')}</button></div><div id="rr"></div>`;
  let last;
  const load = async () => {
    const q = new URLSearchParams({ from: $('#f1').value, to: $('#f2').value, site: $('#fs').value });
    try { last = await api('/attendance?' + q); } catch (e) { $('#rr').innerHTML = `<div class="card"><p class="err">${e.data?.error === 'forbidden' ? t('att_no_records') : esc(e.message)}</p></div>`; return; }
    $('#rr').innerHTML = body(last, true);
  };
  const body = (d, screen) => {
    const multi = d.from !== d.to;
    const per = {};
    for (const r of d.rows) { const p = (per[r.user_id] ||= { name: r.user_name, days: new Set(), hours: 0 }); p.days.add(r.date); p.hours += r.hours || 0; }
    const cols = [{ label: t('name'), fmt: (r) => `<b>${esc(r.user_name)}</b>${r.job_title ? `<div class="small muted">${esc(r.job_title)}</div>` : ''}` }, ...(multi ? [{ label: t('date'), k: 'date' }] : []),
      { label: t('att_site'), k: 'site_name' }, { label: t('check_in'), fmt: (r) => hm(r.check_in) }, { label: t('check_out'), fmt: (r) => r.check_out ? hm(r.check_out) : `<span class="chip orange">${t('att_on_site')}</span>` },
      { label: t('hours'), cls: 'n', fmt: (r) => hrs(r.hours) }, { label: t('att_dist'), cls: 'n', fmt: (r) => `${r.in_dist ?? "—"} ${mu()}` }];
    return `<div class="kpis">
        <div class="kpi"><div><div class="l">${t('att_present')}</div><div class="v">${Object.keys(per).length}</div></div></div>
        ${!multi ? `<div class="kpi"><div><div class="l">${t('att_absent')}</div><div class="v">${d.absent.length}</div></div></div>` : ''}
        <div class="kpi"><div><div class="l">${t('att_rejected')}</div><div class="v">${d.rejects.length}</div></div></div>
        <div class="kpi"><div><div class="l">${t('hours')}</div><div class="v">${hrs(d.rows.reduce((a, r) => a + (r.hours || 0), 0))}</div></div></div></div>
      ${multi ? `<div class="card p0"><h2 style="padding:14px 16px 0">${t('att_summary')}</h2>${table(Object.values(per), [{ label: t('name'), k: 'name' }, { label: t('att_days'), cls: 'n', fmt: (p) => p.days.size }, { label: t('hours'), cls: 'n', fmt: (p) => hrs(p.hours) }])}</div>` : ''}
      <div class="card p0"><h2 style="padding:14px 16px 0">${t('att_records')}</h2>${table(d.rows, cols)}</div>
      ${d.absent.length ? `<div class="card"><h2>${t('att_absent')}</h2>${d.absent.map((a) => `<span class="chip red" style="margin:3px">${esc(a.name)}${a.site ? ' · ' + esc(a.site) : ''}</span>`).join('')}</div>` : ''}
      ${d.rejects.length ? `<div class="card p0"><h2 style="padding:14px 16px 0">${t('att_rejected')}</h2>${table(d.rejects, [{ label: t('date'), fmt: (r) => fdt(r.created_at) }, { label: t('name'), k: 'user_name' }, { label: t('att_site'), k: 'site_name' },
        { label: t('att_reason'), fmt: (r) => t('att_r_' + r.reason) }, { label: t('att_dist'), cls: 'n', fmt: (r) => `${r.dist ?? "—"} ${mu()}` }])}</div>` : ''}`;
  };
  ['#f1', '#f2', '#fs'].forEach((s) => ($(s).onchange = load));
  $('#wk').onclick = () => { $('#f1').value = addDays(today(), -6); $('#f2').value = today(); load(); };
  $('#pr').onclick = () => last && printDoc(t('att_report'), body(last).replace(/<div class="kpis">[\s\S]*?<\/div><\/div><\/div>\s*<\/div>/, ''), { subtitle: last.from === last.to ? last.from : `${last.from} → ${last.to}` });
  load();
}

// ---- work sites (geofences) ----
async function sites(el) {
  const g = await api('/geofences');
  const row = (kind, x) => `<tr><td><b>${esc(x.name)}</b><div class="small muted">${t(kind === 'location' ? 'company_site_short' : 'project')}</div></td>
    <td>${x.lat != null || x.geo_lat != null ? `<span class="chip green">${t('att_set')}</span> <span class="small muted">${t('radius')} ${x.radius ?? x.geo_radius} ${mu()}</span>` : `<span class="chip red">${t('att_unset')}</span>`}</td>
    <td class="n">${x.can_edit ? `<button class="btn sm" data-k="${kind}" data-id="${esc(kind === 'location' ? x.name : x.id)}">${icon('pin')} ${t('att_set_site')}</button>` : ''}</td></tr>`;
  el.innerHTML = `<div class="card"><p class="muted" style="margin:0">${t('att_sites_help')}</p></div>
    <div class="card p0"><div class="tw"><table class="stack"><thead><tr><th>${t('att_site')}</th><th>${t('status')}</th><th></th></tr></thead><tbody>
    ${g.locations.map((l) => row('location', l)).join('')}${g.projects.map((p) => row('project', p)).join('')}</tbody></table></div></div>`;
  $$('button[data-k]', el).forEach((b) => (b.onclick = () => {
    const loc = b.dataset.k === 'location';
    const x = loc ? g.locations.find((l) => l.name === b.dataset.id) : g.projects.find((p) => String(p.id) === b.dataset.id);
    geoEditor({ name: x.name, lat: loc ? x.lat : x.geo_lat, lng: loc ? x.lng : x.geo_lng, radius: loc ? x.radius : x.geo_radius },
      (v) => api(loc ? '/geofences/location' : '/geofences/project/' + x.id, { method: 'PUT', body: loc ? { ...v, name: x.name } : v }), () => sites(el));
  }));
}

// ---- map editor: click the map (or use your location) to drop the pin, then set the radius ----
let leafletP;
export function loadLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  return (leafletP ||= new Promise((res, rej) => {
    const css = document.createElement('link'); css.rel = 'stylesheet'; css.href = '/vendor/leaflet/leaflet.css'; document.head.append(css);
    const s = document.createElement('script'); s.src = '/vendor/leaflet/leaflet.js'; s.onload = () => res(window.L); s.onerror = rej; document.head.append(s);
  }));
}

// The map images. The policy is also set on each image, so a proxy that changes the page headers does not get the map blocked.
export const addTiles = (L, map) => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>', referrerPolicy: 'strict-origin-when-cross-origin' }).addTo(map);

export async function geoEditor(site, save, done) {
  const m = modal({
    title: `${t('att_set_site')}: ${site.name}`, wide: true,
    html: `<p class="small muted" style="margin-top:0">${t('att_map_help')}</p><div id="gm" class="geomap"></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin:10px 0"><button type="button" class="btn" id="myl">${icon('pin')} ${t('att_my_loc')}</button>${site.lat != null ? `<button type="button" class="btn d" id="clr">${t('att_clear')}</button>` : ''}</div>`,
    fields: [{ name: 'lat', label: t('lat'), type: 'number', required: true, value: site.lat }, { name: 'lng', label: t('lng'), type: 'number', required: true, value: site.lng },
      { name: 'radius', label: `${t('radius')} (m)`, type: 'number', required: true, value: site.radius || 150, attrs: 'min="20" max="20000"' }],
    onSubmit: async (v) => { await save(v); toast(t('saved')); done?.(); },
  });
  const f = m.form;
  if ($('#clr', m.el)) $('#clr', m.el).onclick = async () => { await save({ clear: true }); m.close(); toast(t('saved')); done?.(); };
  let L;
  try { L = await loadLeaflet(); } catch { $('#gm', m.el).innerHTML = `<p class="muted" style="padding:20px">${t('att_map_fail')}</p>`; }
  let map, marker, circle;
  const draw = (pan) => {
    const lat = Number(f.lat.value), lng = Number(f.lng.value), r = Number(f.radius.value) || 150;
    if (!map || !f.lat.value || !f.lng.value || !Number.isFinite(lat) || !Number.isFinite(lng)) return;
    if (!marker) { marker = L.circleMarker([lat, lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#f26b1d', fillOpacity: 1 }).addTo(map); circle = L.circle([lat, lng], { radius: r, color: '#1f6feb', weight: 2, fillOpacity: 0.12 }).addTo(map); }
    marker.setLatLng([lat, lng]); circle.setLatLng([lat, lng]); circle.setRadius(r);
    if (pan) map.fitBounds(circle.getBounds(), { maxZoom: 17 });
  };
  if (L && m.el.isConnected) {
    const start = site.lat != null ? [site.lat, site.lng] : [33.3152, 44.3661];
    map = L.map($('#gm', m.el)).setView(start, site.lat != null ? 16 : 11);
    addTiles(L, map);
    map.on('click', (e) => { f.lat.value = e.latlng.lat.toFixed(6); f.lng.value = e.latlng.lng.toFixed(6); draw(false); });
    setTimeout(() => { map.invalidateSize(); draw(true); }, 60);
  }
  ['lat', 'lng', 'radius'].forEach((k) => f[k].addEventListener('input', () => draw(k !== 'radius')));
  $('#myl', m.el).onclick = async () => {
    try { const p = await locate(); f.lat.value = p.lat.toFixed(6); f.lng.value = p.lng.toFixed(6); draw(true); }
    catch (e) { const er = $('.err', m.el); er.textContent = e.message; er.hidden = false; }
  };
}
export { TABS };
