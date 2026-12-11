// Early warnings (project health) and the weekly report page and settings.
import { t, getLang } from './i18n.js';
import { $, $$, esc, api, money, short, pct, icon, toast, can, today, addDays, state } from './core.js';

const LV = { ok: 'green', warn: 'orange', crit: 'red' };
export const healthDot = (lv) => `<span class="hdot ${LV[lv] || 'green'}" title="${esc(t('h_' + (lv || 'ok')))}"></span>`;

// Short text for a warning; the server sends the type and value only.
export function warnLabel(w) {
  const n = (x) => Number(x).toLocaleString('en-US');
  switch (w.type) {
    case 'behind': return `${t('w_behind')} ${w.value} ${t('pts')}`;
    case 'spi_low': return `${t('w_spi_low')} ${w.value}`;
    case 'overdue': return `${t('w_overdue')} ${w.value} ${t('days')}`;
    case 'forecast_late': return `${t('w_forecast_late')} ${w.forecast_end} (+${w.value} ${t('days')})`;
    case 'cpi_low': return `${t('w_cpi_low')} ${w.value}`;
    case 'over_budget': return `${t('w_over_budget')} ${w.value}%`;
    case 'eac_over': return `${t('w_eac_over')} ${short(w.value)} / ${short(w.budget)}`;
    case 'loss_risk': return `${t('w_loss_risk')} ${short(w.value)}`;
    default: return w.type;
  }
}

// Health card on the project overview.
export function healthCard(d) {
  const hl = d.health;
  if (!hl) return '';
  const T = d.total, fc = hl.forecast || {};
  const head = `<div class="ph" style="margin:0 0 8px"><h2 class="grow" style="margin:0">${healthDot(hl.level)} ${t('health')}: ${t('h_' + hl.level)}</h2>
    ${fc.end ? `<span class="chip ${fc.late_days > 0 ? 'orange' : 'green'}">${t('forecast_end')}: ${esc(fc.end)}</span>` : ''}
    ${fc.eac ? `<span class="chip ${fc.eac > T.budget_total ? 'orange' : 'green'}">${t('eac')}: ${short(fc.eac)}</span>` : ''}</div>`;
  if (hl.level === 'ok') return `<div class="card health ok">${head}<p class="muted" style="margin:0">${t('health_ok_help')}</p></div>`;
  return `<div class="card health ${hl.level}">${head}
    <div class="wlist">${hl.warnings.map((w) => `<div class="al ${w.level === 'crit' ? 'red' : 'orange'}"><span>${icon('alert')}</span><span>${esc(warnLabel(w))}</span></div>`).join('')}</div>
    ${hl.items.length ? `<details style="margin-top:10px"><summary class="small">${t('w_items')} (${hl.items.length})</summary><table class="kv" style="margin-top:6px">${hl.items.map((x) => `<tr><td><span class="code">${esc(x.code)}</span> ${esc(x.name)}</td><td class="small">${x.behind ? `${pct(x.actual)} / ${pct(x.planned)}` : ''}${x.over ? ` <span class="r">${t('cost')} ${short(x.cost)} &gt; ${short(x.budget)}</span>` : ''}</td></tr>`).join('')}</table></details>` : ''}</div>`;
}

// ---- weekly report page ----
export async function weekly(main, [date]) {
  const to = date || today();
  let lang = getLang();
  main.innerHTML = `<div class="ph"><div class="grow"><h1>${t('weekly_report')}</h1><p class="muted" id="wr_p"></p></div>
    <input type="date" id="dt" value="${to}" style="width:auto">
    <select id="wl" style="width:auto"><option value="ar">عربي</option><option value="en">English</option></select>
    <button class="btn" id="pr">${icon('print')} ${t('print')}</button>
    ${can('settings', 'w') ? `<button class="btn p" id="sn">${t('send_now')}</button>` : ''}</div>
    <div class="card" id="wr" style="overflow:auto"></div>`;
  $('#wl').value = lang;
  const load = async () => {
    const d = await api(`/weekly-report?to=${$('#dt').value}&lang=${lang}`);
    $('#wr_p').textContent = `${d.from} – ${d.to}`;
    $('#wr').innerHTML = d.html; // built and escaped on the server
  };
  await load();
  $('#dt').onchange = (e) => (location.hash = `weekly/${e.target.value}`);
  $('#wl').onchange = (e) => { lang = e.target.value; load(); };
  $('#pr').onclick = () => { const w = window.open('', '_blank'); w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${t('weekly_report')}</title></head><body>${$('#wr').innerHTML}<script>setTimeout(()=>print(),300)<\/script></body></html>`); w.document.close(); };
  if ($('#sn')) $('#sn').onclick = async () => { const r = await api('/weekly-report/send', { method: 'POST', body: { to: $('#dt').value } }); toast(`${t('weekly_sent')}: ${r.sent} · ${t('email')} ${r.email} · WhatsApp ${r.whatsapp}`); };
}

// ---- settings cards ----
const DAYS = [['0', ['الأحد', 'Sunday']], ['1', ['الاثنين', 'Monday']], ['2', ['الثلاثاء', 'Tuesday']], ['3', ['الأربعاء', 'Wednesday']], ['4', ['الخميس', 'Thursday']], ['5', ['الجمعة', 'Friday']], ['6', ['السبت', 'Saturday']]];
export function warnSettingsHtml() {
  return `<form class="card" id="wsf"><h2>${t('warn_settings')}</h2><p class="small muted">${t('warn_settings_help')}</p><div class="fg">
      <label class="f">${t('ws_behind')}<input name="behind_pts" type="number" min="1" max="100" step="any"></label>
      <label class="f">${t('ws_forecast')}<input name="forecast_days" type="number" min="0" max="365"></label>
      <label class="f">${t('ws_spi')}<input name="spi_min" type="number" min="0.1" max="1.5" step="0.01"></label>
      <label class="f">${t('ws_cpi')}<input name="cpi_min" type="number" min="0.1" max="1.5" step="0.01"></label>
      <label class="f">${t('ws_budget')}<input name="budget_pct" type="number" min="50" max="300"></label></div>
      <div style="margin-top:12px"><button class="btn p">${t('save')}</button></div></form>
    <form class="card" id="wrf"><h2>${t('weekly_report')}</h2><p class="small muted">${t('weekly_help')}</p><div class="fg">
      <label class="f full" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="enabled"> ${t('weekly_enabled')}</label>
      <label class="f">${t('weekly_day')}<select name="day">${DAYS.map(([v, n]) => `<option value="${v}">${n[getLang() === 'en' ? 1 : 0]}</option>`).join('')}</select></label>
      <label class="f">${t('weekly_hour')}<select name="hour">${Array.from({ length: 24 }, (_, h) => `<option value="${h}">${String(h).padStart(2, '0')}:00</option>`).join('')}</select></label>
      <div class="f full">${t('weekly_roles')}<div id="wroles" style="display:flex;gap:12px;flex-wrap:wrap;margin-top:6px"></div></div>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="email"> ${t('email')} <span id="wre"></span></label>
      <label class="f" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="whatsapp"> WhatsApp <span id="wrw"></span></label></div>
      <p class="small muted" id="wrn"></p>
      <div style="display:flex;gap:8px;margin-top:6px;flex-wrap:wrap"><button class="btn p">${t('save')}</button><a class="btn" href="#weekly">${t('preview')}</a><button type="button" class="btn" id="wsn">${t('send_now')}</button></div></form>`;
}
export function bindWarnSettings() {
  api('/warnings').then((d) => { for (const [k, v] of Object.entries(d.settings)) if ($('#wsf')[k]) $('#wsf')[k].value = v; }).catch(() => {});
  $('#wsf').onsubmit = async (e) => { e.preventDefault(); const f = Object.fromEntries(new FormData(e.target)); await api('/warnings/settings', { method: 'PUT', body: f }); toast(t('saved')); };
  const show = (s) => {
    const f = $('#wrf');
    f.enabled.checked = s.enabled; f.day.value = String(s.day); f.hour.value = String(s.hour); f.email.checked = s.email; f.whatsapp.checked = s.whatsapp;
    $('#wroles').innerHTML = s.roles_all.map((r) => `<label style="display:flex;gap:6px;align-items:center"><input type="checkbox" data-role="${esc(r)}" ${s.roles.includes(r) ? 'checked' : ''}> ${esc(t('r_' + r) === 'r_' + r ? r : t('r_' + r))}</label>`).join('');
    $('#wre').innerHTML = s.email_ready ? `<span class="chip green">${t('connected')}</span>` : `<span class="chip">${t('not_connected')}</span>`;
    $('#wrw').innerHTML = s.whatsapp_ready ? `<span class="chip green">${t('connected')}</span>` : `<span class="chip">${t('not_connected')}</span>`;
    $('#wrn').textContent = `${t('weekly_recipients')}: ${s.recipients}`;
  };
  api('/weekly-report/settings').then(show).catch(() => {});
  $('#wrf').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target;
    show(await api('/weekly-report/settings', { method: 'PUT', body: { enabled: f.enabled.checked, day: f.day.value, hour: f.hour.value, email: f.email.checked, whatsapp: f.whatsapp.checked, roles: $$('[data-role]', f).filter((x) => x.checked).map((x) => x.dataset.role) } }));
    toast(t('saved'));
  };
  $('#wsn').onclick = async () => { const r = await api('/weekly-report/send', { method: 'POST', body: {} }); toast(`${t('weekly_sent')}: ${r.sent} · ${t('email')} ${r.email} · WhatsApp ${r.whatsapp}`); };
}
