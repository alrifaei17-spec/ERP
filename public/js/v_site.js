// Site app: a phone-first home for site staff. Check in/out, daily report with photos, material request,
// stock issue, fuel fill, leave. Works on a weak or missing connection: actions wait on the phone and
// are sent when the internet is back.
import { t, getLang } from './i18n.js';
import { $, $$, esc, api, icon, toast, can, state, modal, today, projectsList } from './core.js';
import { listOps, removeOp, flush, onQueueChange } from './offline.js';
import { reportForm } from './v_reports.js';
import { prForm } from './v_procure.js';
import { locate, attErr, setupNote, readyFirst } from './v_attendance.js';
import { setTitle } from './app.js';

let installEvt = null, siteProject = null; // project of the site the person checks in at
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvt = e; });

const hm = (s) => (s ? String(s).slice(11, 16) : '—');
const OPN = { '/daily-reports': 'new_report', '/attendance/check-in': 'check_in', '/attendance/check-out': 'check_out', '/purchase-requests': 'new_pr', '/stock/issue': 'issue_material', '/leaves': 'request_leave' };
const opName = (op) => t(OPN[op.path] || (/fuel$/.test(op.path) ? 'add_fuel' : op.path));

export async function site(main) {
  const me = state.me;
  setTitle(t('site_app'));
  main.innerHTML = `<div class="site">
    <div class="site-head"><div><div class="muted small">${esc(new Date().toLocaleDateString(getLang() === 'ar' ? 'ar-IQ' : 'en-GB', { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
      <h1 style="margin:2px 0 0">${t('hello')} ${esc(me.name.split(' ').slice(0, 2).join(' '))}</h1></div>
      <span class="net ${navigator.onLine ? 'on' : 'off'}" id="net">${navigator.onLine ? t('online') : t('offline')}</span></div>
    <div class="card site-att" id="sa"><p class="muted">${t('loading')}</p></div>
    <div class="tiles" id="tl"></div>
    <div id="sq"></div>
    ${installEvt ? `<button class="btn" id="inst" style="width:100%;margin-top:6px">${icon('down2')} ${t('install_app')}</button>` : `<p class="small muted" style="text-align:center;margin-top:10px">${t('install_hint')}</p>`}
  </div>`;
  const tiles = [];
  if (can('reports', 'w')) tiles.push(['rep', 'cam', t('new_report'), t('tile_report_help')]);
  if (can('procurement')) tiles.push(['pr', 'cart', t('new_pr'), t('tile_pr_help')]);
  if (can('procurement')) tiles.push(['iss', 'box', t('issue_material'), t('tile_issue_help')]);
  if (can('equipment', 'w')) tiles.push(['fuel', 'fuel', t('add_fuel'), t('tile_fuel_help')]);
  tiles.push(['lv', 'clock', t('request_leave'), t('tile_leave_help')]);
  if (can('reports')) tiles.push(['list', 'daily', t('daily'), t('tile_list_help')]);
  $('#tl').innerHTML = tiles.map(([k, ic, l, s]) => `<button class="tile" data-k="${k}"><span class="ic">${icon(ic)}</span><b>${esc(l)}</b><span class="small muted">${esc(s)}</span></button>`).join('');
  $$('.tile').forEach((b) => (b.onclick = () => action(b.dataset.k)));
  if ($('#inst')) $('#inst').onclick = async () => { installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('#inst').remove(); };
  attCard($('#sa'));
  queueCard($('#sq'));
  // While online, load what the forms need so they still open without internet.
  if (navigator.onLine) projectsList(true).then(() => Promise.all([can('procurement') && api('/sites'), can('procurement') && api('/items'), api('/leaves/mine'), can('equipment', 'w') && api('/equipment')])).catch(() => {});
  onQueueChange(() => { if ($('#sq')) queueCard($('#sq')); if ($('#sa')) attCard($('#sa')); });
}

async function attCard(el) {
  let d;
  try { d = await api('/attendance/me'); } catch { el.innerHTML = `<p class="muted">${t('att_offline_nodata')}</p>`; return; }
  const pend = (await listOps()).filter((o) => /^\/attendance\//.test(o.path) && o.status !== 'failed');
  // Offline actions not yet sent decide what the button shows.
  let open = !!d.open;
  for (const o of pend) open = o.path.endsWith('check-in');
  const last = pend[pend.length - 1];
  readyFirst(d);
  const ps = d.open?.site_type === 'project' ? d.open.site_ref : d.sites.find((s) => s.type === 'project')?.ref;
  if (ps) siteProject = Number(ps);
  el.innerHTML = `<div class="att-row"><div>${open ? `<b class="pos">${icon('pin')} ${t('att_in_since')} ${hm(last?.path.endsWith('check-in') ? last.created : d.open?.check_in)}</b><div class="small muted">${esc(d.open?.site_name || d.sites[0]?.name || '')}</div>`
      : `<b>${t('att_not_in')}</b><div class="small muted">${esc(d.sites.map((s) => s.name).join('، ') || t('att_no_site'))}</div>`}
      ${pend.length ? `<div class="small" style="color:var(--acc)">${t('att_waiting_sync')}</div>` : ''}</div>
    <button class="btn p att-btn sm ${open ? 'out' : ''}" id="sgo" ${!open && !d.sites.length ? 'disabled' : ''}>${icon(open ? 'x' : 'pin')} ${t(open ? 'check_out' : 'check_in')}</button></div>
    ${!open && d.sites.length > 1 ? `<select id="sst" style="margin-top:10px">${d.sites.map((s) => `<option value="${s.type}|${esc(s.ref)}">${esc(s.name)}</option>`).join('')}</select>` : ''}
    <div id="ssn"></div><p class="err" id="sae" hidden></p>`;
  const setup = open ? null : setupNote($('#ssn', el), d, () => attCard(el));
  $('#sgo', el).onclick = async () => {
    if (setup) return setup();
    const b = $('#sgo', el), er = $('#sae', el); er.hidden = true; b.disabled = true; b.textContent = t('att_locating');
    try {
      const pos = await locate();
      let r;
      if (open) r = await api('/attendance/check-out', { method: 'POST', body: pos });
      else { const [type, ref] = ($('#sst', el)?.value || `${d.sites[0]?.type}|${d.sites[0]?.ref}`).split('|'); r = await api('/attendance/check-in', { method: 'POST', body: { ...pos, site_type: type, site_ref: ref } }); }
      toast(r?.queued ? t('saved_offline') : t(open ? 'att_out_ok' : 'att_in_ok'));
      attCard(el);
    } catch (e) { er.textContent = attErr(e); er.hidden = false; attCard(el).then(() => { $('#sae').textContent = attErr(e); $('#sae').hidden = false; }); }
  };
}

async function queueCard(el) {
  const ops = await listOps().catch(() => []);
  if (!ops.length) { el.innerHTML = ''; return; }
  el.innerHTML = `<div class="card"><div class="ph" style="margin:0 0 8px"><h2 class="grow" style="margin:0">${icon('cloud')} ${t('sync_waiting')} <span class="chip orange">${ops.length}</span></h2>
    <button class="btn sm p" id="sync" ${navigator.onLine ? '' : 'disabled'}>${t('sync_now')}</button></div>
    <p class="small muted" style="margin-top:0">${t('sync_help')}</p>
    ${ops.map((o) => `<div class="al ${o.status === 'failed' ? 'red' : 'orange'}" style="margin-bottom:6px"><span>${icon(o.status === 'failed' ? 'alert' : 'clock')}</span>
      <span style="flex:1"><b>${esc(opName(o))}</b>${o.form ? ` · ${o.form.filter(([k]) => k === 'photos').length} ${t('photos')}` : ''}<br><span class="small">${esc(o.created)}${o.status === 'failed' ? ` · ${esc(attErr({ data: o.data || {}, message: o.error }))}` : ''}</span></span>
      ${o.status === 'failed' ? `<button class="btn sm d" data-rm="${esc(o.id)}">${t('discard')}</button>` : ''}</div>`).join('')}</div>`;
  if ($('#sync', el)) $('#sync', el).onclick = async () => { const r = await flush(state.token); toast(`${t('synced')}: ${r.sent}`); };
  $$('[data-rm]', el).forEach((b) => (b.onclick = () => removeOp(b.dataset.rm)));
}

async function action(k) {
  if (k === 'rep') return reportForm(null, siteProject, () => {});
  if (k === 'pr') return prForm({ stay: true });
  if (k === 'list') { location.hash = 'daily'; return; }
  if (k === 'lv') {
    return modal({ title: t('request_leave'), fields: [
      { name: 'type', label: t('leave_type'), type: 'select', blank: false, options: ['annual', 'sick', 'unpaid', 'other'].map((x) => [x, t('lt_' + x)]) },
      { name: 'start_date', label: t('start'), type: 'date', required: true, value: today() }, { name: 'end_date', label: t('end'), type: 'date', required: true, value: today() },
      { name: 'reason', label: t('reason'), type: 'textarea' }],
    onSubmit: async (v) => { const r = await api('/leaves', { method: 'POST', body: v }); toast(r?.queued ? t('saved_offline') : t('leave_sent')); } });
  }
  if (k === 'iss') {
    const [ss, its] = await Promise.all([api('/sites'), api('/items')]);
    return modal({ title: t('issue_material'), html: `<p class="small muted" style="margin-top:0">${t('issue_help')}</p>`, fields: [
      { name: 'site', label: t('site'), type: 'select', required: true, blank: false, options: ss.filter((s) => can('procurement', 'w') || s.type === 'project').map((s) => [s.key, s.name]) },
      { name: 'item_id', label: t('item'), type: 'select', required: true, options: its.filter((i) => i.active).map((i) => [i.id, `${i.name} (${i.unit || ''})`]) },
      { name: 'qty', label: t('qty'), type: 'number', required: true }, { name: 'date', label: t('date'), type: 'date', value: today() }, { name: 'note', label: t('used_for'), full: true }],
    onSubmit: async (v) => { const r = await api('/stock/issue', { method: 'POST', body: v }); toast(r?.queued ? t('saved_offline') : t('saved')); } });
  }
  if (k === 'fuel') {
    const eq = await api('/equipment');
    return modal({ title: t('add_fuel'), fields: [
      { name: 'equipment_id', label: t('equipment'), type: 'select', required: true, options: eq.filter((e) => e.status !== 'sold').map((e) => [e.id, `${e.code} ${e.name}`]) },
      { name: 'date', label: t('date'), type: 'date', value: today() }, { name: 'liters', label: t('liters'), type: 'number', required: true },
      { name: 'price', label: t('price_per_liter'), type: 'number', value: 750, attrs: 'step="any"' }, { name: 'currency', label: t('currency'), type: 'select', blank: false, options: [['IQD', t('iqd')], ['USD', t('usd')]] }, { name: 'meter_hours', label: t('meter_hours'), type: 'number' }, { name: 'note', label: t('notes'), full: true }],
    onSubmit: async (v) => { const id = v.equipment_id; delete v.equipment_id; const r = await api(`/equipment/${id}/fuel`, { method: 'POST', body: v }); toast(r?.queued ? t('saved_offline') : t('saved')); } });
  }
}
