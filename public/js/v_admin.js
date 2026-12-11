// Users, roles & permissions matrix, activity log, company settings and report template.
import { warnSettingsHtml, bindWarnSettings } from './v_warn.js';
import { t } from './i18n.js';
import { $, $$, esc, api, icon, chip, table, bindRows, modal, toast, can, state, projectsList, usersList, img, fdt, printDoc, money } from './core.js';
import { editList } from './v_equipment.js';

const roleName = (r) => (t('r_' + r) === 'r_' + r ? r : t('r_' + r));

export async function users(main, [tab]) {
  tab = tab || 'list';
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('users')}</h1></div></div>
    <div class="tabs">${[['list', 'users'], ['roles', 'roles_perms'], ['audit', 'audit']].map(([k, l]) => `<button data-t="${k}" class="${k === tab ? 'on' : ''}">${t(l)}</button>`).join('')}</div><div id="tb"></div>`;
  $$('.tabs button').forEach((b) => (b.onclick = () => (location.hash = 'users/' + b.dataset.t)));
  const el = $('#tb');
  if (tab === 'roles') return roles(el);
  if (tab === 'audit') { const rows = await api('/audit'); el.innerHTML = `<div class="card p0">${table(rows, [{ label: t('date'), fmt: (r) => `<span class="nowrap">${fdt(r.created_at)}</span>` }, { label: t('name'), k: 'user_name' }, { label: t('type'), fmt: (r) => esc(`${r.action} · ${r.entity}${r.entity_id ? ' #' + r.entity_id : ''}`) }, { label: t('description'), k: 'detail' }])}</div>`; return; }
  const [list, projects, rl] = await Promise.all([usersList(true), projectsList(), api('/roles')]);
  const w = can('users', 'w');
  const fields = (isNew) => [
    { name: 'name', label: t('name'), required: true }, { name: 'email', label: t('email'), type: 'email', required: true },
    { name: 'password', label: t('password'), type: 'password', required: isNew, help: isNew ? '' : t('leave_blank') },
    { name: 'role', label: t('role'), type: 'select', blank: false, options: Object.keys(rl.roles).map((r) => [r, roleName(r)]) },
    { name: 'phone', label: t('phone') }, { name: 'lang', label: t('language'), type: 'select', blank: false, options: [['ar', 'العربية'], ['en', 'English']] },
    { name: 'project_ids', label: t('assigned_projects'), type: 'multiselect', full: true, options: projects.map((p) => [p.id, p.name]), help: t('engineer_note') },
    ...(isNew ? [] : [{ name: 'active', label: t('active'), type: 'checkbox' }]),
  ];
  el.innerHTML = `${w ? `<div style="margin-bottom:12px"><button class="btn p" id="nu">${icon('plus')} ${t('new_user')}</button></div>` : ''}<div class="card p0" id="ul"></div>`;
  $('#ul').innerHTML = table(list, [{ label: t('name'), fmt: (u) => `<span style="display:flex;gap:8px;align-items:center"><span class="av">${esc(u.name.slice(0, 1))}</span><b>${esc(u.name)}</b></span>` }, { label: t('email'), k: 'email' }, { label: t('role'), fmt: (u) => `<span class="chip blue">${esc(roleName(u.role))}</span>` },
    { label: t('assigned_projects'), fmt: (u) => esc((u.project_ids || []).map((id) => projects.find((p) => p.id === id)?.name).filter(Boolean).join('، ')) }, { label: t('status'), fmt: (u) => (u.active ? `<span class="chip green">${t('emp_active')}</span>` : `<span class="chip red">${t('inactive')}</span>`) }], { onRow: w });
  if (w) {
    bindRows($('#ul'), list, (u) => modal({ title: u.name, fields: fields(false), values: u, onSubmit: async (v) => { if (!v.password) delete v.password; await api('/users/' + u.id, { method: 'PUT', body: v }); toast(t('saved')); users(main, ['list']); } }));
    $('#nu').onclick = () => modal({ title: t('new_user'), fields: fields(true), values: { role: 'engineer', lang: 'ar' }, onSubmit: async (v) => { await api('/users', { method: 'POST', body: v }); toast(t('saved')); users(main, ['list']); } });
  }
}

async function roles(el) {
  const r = await api('/roles');
  const w = can('settings', 'w');
  const roles = structuredClone(r.roles);
  const draw = () => {
    el.innerHTML = `<p class="muted">${t('engineer_note')}</p><div class="card p0"><div class="tw"><table class="perm"><thead><tr><th style="text-align:start">${t('role')}</th>${r.modules.map((m) => `<th>${t('mod_' + m)}</th>`).join('')}</tr></thead><tbody>
      ${Object.entries(roles).map(([name, p]) => `<tr><td style="text-align:start"><b>${esc(roleName(name))}</b><div class="small muted">${esc(name)}</div></td>${r.modules.map((m) => `<td>${w && name !== 'admin' ? `<select data-r="${esc(name)}" data-m="${m}">${['', 'r', 'w'].map((x) => `<option value="${x}"${(p[m] || '') === x ? ' selected' : ''}>${t(x ? 'perm_' + x : 'perm_none')}</option>`).join('')}</select>` : `<span class="chip ${p[m] === 'w' ? 'green' : p[m] === 'r' ? 'blue' : ''}">${t(p[m] ? 'perm_' + p[m] : 'perm_none')}</span>`}</td>`).join('')}</tr>`).join('')}
      </tbody></table></div></div>${w ? `<div style="display:flex;gap:8px;margin-top:12px"><button class="btn p" id="sv">${t('save')}</button><button class="btn" id="ar">${icon('plus')} ${t('add_role')}</button></div>` : ''}`;
    $$('select[data-r]', el).forEach((s) => (s.onchange = () => { roles[s.dataset.r][s.dataset.m] = s.value || undefined; }));
    if (!w) return;
    $('#sv').onclick = async () => { await api('/roles', { method: 'PUT', body: { roles } }); toast(t('saved')); };
    $('#ar').onclick = () => modal({ title: t('add_role'), fields: [{ name: 'name', label: 'a-z, 0-9, _', required: true, attrs: 'pattern="[a-z0-9_]{2,30}"' }], onSubmit: async (v) => { roles[v.name] = {}; draw(); } });
  };
  draw();
}

export async function settings(main) {
  const s = await api('/settings');
  const c = s.company || {}, tp = s.template || {}, sm = s.smtp || {}, wa = s.whatsapp || {};
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('settings')}</h1></div></div>
  <div class="grid g2">
    <form class="card" id="cf"><h2>${t('company')}</h2><div class="fg">
      <label class="f full">${t('company_name')}<input name="name" value="${esc(c.name)}"></label><label class="f full">${t('company_name_en')}<input name="name_en" value="${esc(c.name_en)}"></label>
      <label class="f">${t('currency')}<select name="currency"><option value="IQD"${c.currency === 'IQD' ? ' selected' : ''}>IQD - دينار عراقي</option><option value="USD"${c.currency === 'USD' ? ' selected' : ''}>USD - $</option></select></label>
      <label class="f">${t('brand_color')}<input type="color" name="color" value="${esc(c.color || '#f26b1d')}"></label>
      <label class="f">${t('phone')}<input name="phone" value="${esc(c.phone)}"></label><label class="f">${t('email')}<input name="email" value="${esc(c.email)}"></label>
      <label class="f full">${t('address')}<input name="address" value="${esc(c.address)}"></label><label class="f full">${t('footer_note')}<input name="footer" value="${esc(c.footer)}"></label>
    </div><div style="display:flex;gap:10px;align-items:center;margin-top:14px"><button class="btn p">${t('save')}</button></div></form>
    <div class="grid" style="align-content:start">
      <div class="card"><h2>${t('logo')}</h2><div style="display:flex;gap:14px;align-items:center">${c.logo ? `<img src="${img(c.logo)}" style="height:70px;max-width:160px;object-fit:contain;border:1px solid var(--line);border-radius:8px;padding:4px">` : `<span class="muted">—</span>`}
        <label class="btn">${t('upload_logo')}<input type="file" id="lg" accept="image/*" hidden></label></div></div>
      <form class="card" id="tf"><h2>${t('report_tpl')}</h2><div class="fg">
        <label class="f full">${t('header_note')}<input name="header_note" value="${esc(tp.header_note)}"></label><label class="f full">${t('footer_note')}<input name="footer_note" value="${esc(tp.footer_note)}"></label>
        <label class="f">${t('signatures')} 1<input name="signature_1" value="${esc(tp.signature_1)}"></label><label class="f">${t('signatures')} 2<input name="signature_2" value="${esc(tp.signature_2)}"></label><label class="f">${t('signatures')} 3<input name="signature_3" value="${esc(tp.signature_3)}"></label>
        <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="show_logo" ${tp.show_logo !== false ? 'checked' : ''}> ${t('show_logo')}</label></div>
        <div style="display:flex;gap:8px;margin-top:14px"><button class="btn p">${t('save')}</button><button type="button" class="btn" id="pv">${t('preview')}</button></div></form>
      <div class="card"><h2>${t('lists')}</h2>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" id="l1">${t('manage_cats')} (${(s.lists?.equipment_categories || []).length})</button><button type="button" class="btn" id="l2">${t('company_locations')} (${(s.lists?.locations || []).length})</button><a class="btn" href="#attendance/sites">${icon('pin')} ${t('att_sites')}</a></div>
        <p class="small muted">${t('locations_help')}</p></div>
      <form class="card" id="flf"><h2>${t('fleet_settings')}</h2>
        <div class="fg"><label class="f">${t('fuel_tol')} %<input name="fuel_tolerance" type="number" min="5" max="300"></label></div>
        <p class="small muted">${t('gps_settings_help')}</p><div class="small" style="direction:ltr;text-align:left;background:#f8fafc;border:1px solid var(--line);border-radius:8px;padding:8px;word-break:break-all" id="gpsurl">…</div>
        <div style="display:flex;gap:8px;margin-top:10px;flex-wrap:wrap"><button class="btn p">${t('save')}</button><button type="button" class="btn" id="gk">${t('new_gps_key')}</button><button type="button" class="btn" id="jr">${t('run_checks')}</button></div></form>
      <form class="card" id="apf"><h2>${t('approval_title')}</h2><p class="small muted">${t('approval_help')}</p>
        <div style="display:flex;gap:8px;align-items:end;flex-wrap:wrap"><label class="f" style="margin:0">${t('approval_threshold')}<input name="threshold" type="number" min="0" step="any" value="${esc(state.me.approval_threshold || 0)}"></label><button class="btn p">${t('save')}</button></div></form>
    </div></div>
  <h2 style="margin-top:22px">${t('warn_weekly')}</h2>
  <div class="grid g2">${warnSettingsHtml()}</div>
  <h2 style="margin-top:22px">${t('notif_channels')}</h2>
  <div class="grid g2">
    <form class="card" id="smf"><h2>${t('email_status')} ${state.me.emailEnabled ? `<span class="chip green">${t('connected')}</span>` : `<span class="chip">${t('not_connected')}</span>`}</h2>
      <p class="small muted">${t('smtp_help')}</p><div class="fg">
      <label class="f">SMTP host<input name="host" value="${esc(sm.host)}" placeholder="smtp.gmail.com"></label><label class="f">Port<input name="port" type="number" value="${esc(sm.port || 465)}"></label>
      <label class="f">${t('email')} (user)<input name="user" value="${esc(sm.user)}"></label><label class="f">${t('password')}<input name="pass" type="password" value="${esc(sm.pass)}" autocomplete="new-password"></label>
      <label class="f">${t('sender')}<input name="from" value="${esc(sm.from)}" placeholder="Company <info@company.com>"></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="secure" ${sm.secure === false || sm.secure === 'false' ? '' : 'checked'}> SSL/TLS</label></div>
      <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="btn p">${t('save')}</button><input id="te" type="email" placeholder="${t('test_to')}" style="width:220px"><button type="button" class="btn" id="tb1">${t('send_test')}</button></div></form>
    <form class="card" id="waf"><h2>WhatsApp ${state.me.whatsappEnabled ? `<span class="chip green">${t('connected')}</span>` : `<span class="chip">${t('not_connected')}</span>`}</h2>
      <p class="small muted">${t('wa_help')}</p><div class="fg">
      <label class="f full">Access token<input name="token" type="password" value="${esc(wa.token)}" autocomplete="new-password"></label>
      <label class="f">Phone number ID<input name="phone_number_id" value="${esc(wa.phone_number_id)}"></label><label class="f">API version<input name="api_version" value="${esc(wa.api_version || 'v23.0')}"></label>
      <label class="f">${t('wa_template')}<input name="template_name" value="${esc(wa.template_name)}" placeholder="company_notice"></label><label class="f">${t('wa_lang')}<input name="template_lang" value="${esc(wa.template_lang || 'ar')}"></label></div>
      <div style="display:flex;gap:8px;margin-top:14px;flex-wrap:wrap"><button class="btn p">${t('save')}</button><input id="tp" placeholder="07xxxxxxxxx" style="width:180px"><button type="button" class="btn" id="tb2">${t('send_test')}</button></div></form>
  </div>`;
  const reloadMe = async () => { state.me = { ...state.me, ...(await api('/me')) }; state.me.template = (await api('/settings')).template; };
  $('#cf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await api('/settings', { method: 'PUT', body: { company: f } }); await reloadMe(); toast(t('saved')); };
  $('#tf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.show_logo = !!e.target.show_logo.checked; await api('/settings', { method: 'PUT', body: { template: f } }); await reloadMe(); toast(t('saved')); };
  $('#lg').onchange = async (e) => { const fd = new FormData(); fd.append('file', e.target.files[0]); await api('/settings/logo', { method: 'POST', form: fd }); await reloadMe(); toast(t('saved')); settings(main); };
  const showFleet = (f) => { $('#flf').fuel_tolerance.value = f.fuel_tolerance; $('#gpsurl').textContent = f.gps_key ? `POST ${location.origin}/api/gps/ping?key=${f.gps_key}  {"device":"<IMEI or EQ code>","lat":..,"lng":..,"speed":..,"hours":..}` : t('gps_no_key'); };
  api('/fleet-settings').then(showFleet).catch(() => {});
  $('#flf').onsubmit = async (e) => { e.preventDefault(); showFleet(await api('/fleet-settings', { method: 'PUT', body: { fuel_tolerance: Number(e.target.fuel_tolerance.value) } })); toast(t('saved')); };
  $('#gk').onclick = async () => { showFleet(await api('/fleet-settings', { method: 'PUT', body: { new_gps_key: true } })); toast(t('saved')); };
  $('#jr').onclick = async () => { const r = await api('/jobs/run', { method: 'POST' }); toast(`${t('checks_done')}: ${Object.values(r || {}).reduce((a, b) => a + b, 0)}`); };
  bindWarnSettings();
  $('#apf').onsubmit = async (e) => { e.preventDefault(); await api('/approvals/settings', { method: 'PUT', body: { threshold: Number(e.target.threshold.value) || 0 } }); await reloadMe(); toast(t('saved')); };
  $('#l1').onclick = () => editList('equipment_categories', t('manage_cats'), () => settings(main));
  $('#l2').onclick = () => editList('locations', t('company_locations'), () => settings(main));
  $('#smf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); f.secure = !!e.target.secure.checked; await api('/settings', { method: 'PUT', body: { smtp: f } }); await reloadMe(); toast(t('saved')); settings(main); };
  $('#waf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await api('/settings', { method: 'PUT', body: { whatsapp: f } }); await reloadMe(); toast(t('saved')); settings(main); };
  $('#tb1').onclick = async () => { try { await api('/settings/test-email', { method: 'POST', body: { to: $('#te').value || undefined } }); toast(t('test_sent')); } catch (x) { toast(x.message); } };
  $('#tb2').onclick = async () => { try { await api('/settings/test-whatsapp', { method: 'POST', body: { phone: $('#tp').value || undefined } }); toast(t('test_sent')); } catch (x) { toast(x.message); } };
  $('#pv').onclick = () => printDoc(t('report_tpl'), `<table><thead><tr><th>#</th><th>${t('description')}</th><th>${t('amount')}</th></tr></thead><tbody><tr><td>1</td><td>…</td><td>${money(1250000)}</td></tr><tr><td>2</td><td>…</td><td>${money(980000)}</td></tr></tbody></table>`);
}
