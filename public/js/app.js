// App shell: login, sidebar, top bar, router, notifications, profile.
import { t, getLang, setLang } from './i18n.js';
import { $, $$, esc, api, state, logout, icon, modal, toast, img, fdt, destroyCharts, can } from './core.js';
import * as V from './views.js';
import { flush, listOps, onQueueChange } from './offline.js';

const NAV = [
  ['sec_main'], ['dashboard', 'dash', 'dashboard', 'dashboard'],
  ['sec_ops'], ['site_app', 'phone', 'site', 'attendance'], ['projects', 'proj', 'projects', 'projects'], ['equipment', 'eq', 'equipment', 'equipment'], ['procurement', 'cart', 'procurement', 'procurement'], ['subcontractors', 'hat', 'subcontractors', 'subcontracts'], ['daily', 'daily', 'daily', 'reports'], ['consolidated', 'cons', 'consolidated', 'reports'], ['weekly_report', 'chart', 'weekly', 'reports'], ['notices', 'notice', 'notices', 'notices'], ['documents', 'folder', 'documents', 'projects'], ['attendance', 'clock', 'attendance', 'attendance'],
  ['sec_fin'], ['claims', 'cert', 'claims', 'contracts'], ['approvals', 'check', 'approvals', 'approvals'], ['accounting', 'money', 'accounting', 'accounting'], ['pnl', 'chart', 'pnl', 'accounting'], ['payroll', 'people', 'payroll', 'payroll'],
  ['sec_admin'], ['users', 'users', 'users', 'users'], ['settings', 'gear', 'settings', 'settings'],
];
const ROUTES = {
  dashboard: V.dashboard, site: V.site, projects: V.projects, equipment: V.equipment, daily: V.daily, consolidated: V.consolidated, weekly: V.weekly, notices: V.notices, attendance: V.attendance, claims: V.claims, approvals: V.approvals, procurement: V.procurement, documents: V.documents, subcontractors: V.subcontractors,
  accounting: V.accounting, pnl: V.pnl, payroll: V.payroll, users: V.users, settings: V.settings,
};

async function boot() {
  if (!state.token) return loginView();
  try {
    state.me = await api('/me');
    state.me.template = (await api('/settings')).template;
    if (state.me.lang && state.me.lang !== getLang() && !localStorage.getItem('lang')) setLang(state.me.lang);
  } catch { return; }
  // Site staff on a phone start on the site page.
  if (!location.hash && state.me.role === 'engineer' && matchMedia('(max-width: 760px)').matches) location.hash = 'site';
  shell();
  window.addEventListener('hashchange', route);
  route();
  setInterval(refreshUnread, 60000);
  setupOffline();
}

async function loginView() {
  const info = await fetch('/api/public/info').then((r) => r.json()).catch(() => ({}));
  document.body.innerHTML = `<div class="login"><div class="art">
    <svg viewBox="0 0 400 300" style="position:absolute;inset:0;width:100%;height:100%;opacity:.16" aria-hidden="true"><g stroke="#fff" fill="none" stroke-width="2">
    <path d="M60 280V60h12v220M72 70h250M72 70l40 30M150 70v60M150 130h-20v20h40v-20z"/><path d="M220 280V160h90v120M235 175h20v20h-20zM270 175h20v20h-20zM235 210h20v20h-20zM270 210h20v20h-20z"/><path d="M0 280h400"/></g></svg>
    <div class="brand-mark"><span class="wm">Firmus <span>ERP</span></span><small>${t('brand_tag')}</small></div>
    <h2>${esc(getLang() === 'en' && info.name_en ? info.name_en : info.name || t('app'))}</h2><p>${t('login_intro')}</p></div>
    <form id="lf"><h1>${t('login')}</h1><p class="err" hidden></p>
    <label class="f">${t('email')}<input name="email" type="email" required autocomplete="username"></label>
    <label class="f">${t('password')}<input name="password" type="password" required autocomplete="current-password"></label>
    <button class="btn p" style="min-height:46px">${t('login')}</button>
    <button type="button" class="btn" id="lang">${icon('globe')} ${t('lang_switch')}</button></form></div>`;
  $('#lang').onclick = () => { setLang(getLang() === 'ar' ? 'en' : 'ar'); loginView(); };
  $('#lf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target;
    try {
      const r = await api('/auth/login', { method: 'POST', body: { email: f.email.value, password: f.password.value } });
      localStorage.setItem('token', r.token); state.token = r.token; location.reload();
    } catch (x) { const er = $('.err', f); er.textContent = x.message; er.hidden = false; }
  };
}

function shell() {
  const me = state.me, c = me.company || {};
  const nav = [];
  let pendingSec = null;
  for (const n of NAV) {
    if (n.length === 1) { pendingSec = n[0]; continue; }
    if (!can(n[3])) continue;
    if (pendingSec) { nav.push(`<div class="sec">${t(pendingSec)}</div>`); pendingSec = null; }
    if (n[0] === 'approvals' && !can('approvals', 'w')) continue;
    nav.push(`<a href="#${n[2]}" data-r="${n[2]}">${icon(n[1])}<span>${t(n[0])}</span>${n[0] === 'approvals' && me.pending_approvals ? `<span class="badge">${me.pending_approvals}</span>` : ''}</a>`);
  }
  document.body.innerHTML = `<div class="app"><aside class="side" id="side">
    <div class="logo"><span class="mark">${c.logo ? `<img src="${img(c.logo)}" alt="">` : icon('proj')}</span><span>${esc(getLang() === 'en' && c.name_en ? c.name_en : c.name || t('app'))}</span></div>
    <nav class="nav">${nav.join('')}</nav><div class="foot">${esc(me.name)} · ${esc(t('r_' + me.role) === 'r_' + me.role ? me.role : t('r_' + me.role))}<div class="by">Firmus ERP</div></div></aside>
    <div><div class="top"><button class="ib menu-btn" id="mb" aria-label="menu">${icon('menu')}</button><div class="title" id="tt"></div>
    <button class="ib sync" id="syncb" style="display:none" title="${t('sync_waiting')}">${icon('cloud')}<span class="dot" id="syncn"></span></button>
    <button class="ib" id="langbtn" title="${t('lang_switch')}">${icon('globe')}</button>
    <button class="ib" id="bell" aria-label="${t('notifications')}">${icon('bell')}<span class="dot" id="unread" ${me.unread ? '' : 'hidden'}>${me.unread}</span></button>
    <button class="who" id="who"><span class="nm">${esc(me.name)}</span><span class="av">${esc(me.name.trim().slice(0, 1))}</span></button></div>
    <div class="offbar" id="offbar" ${navigator.onLine ? 'hidden' : ''}>${t('offline_bar')}</div>
    <main class="content" id="main"></main></div></div><div id="print"></div>`;
  $('#syncb').onclick = () => (location.hash = 'site');
  listOps().then(syncBadge).catch(() => {});
  $('#mb').onclick = () => $('#side').classList.toggle('open');
  $('#langbtn').onclick = () => { setLang(getLang() === 'ar' ? 'en' : 'ar'); api('/me', { method: 'PUT', body: { lang: getLang() } }).catch(() => {}); shell(); route(); };
  $('#bell').onclick = drawer;
  $('#who').onclick = profile;
}

function syncBadge(ops) {
  const b = $('#syncb'); if (!b) return;
  const n = ops.length, failed = ops.some((o) => o.status === 'failed');
  b.style.display = n ? '' : 'none'; $('#syncn').textContent = n; b.classList.toggle('bad', failed);
}
function setupOffline() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) navigator.serviceWorker.register('/sw.js').catch(() => {});
  onQueueChange(syncBadge);
  const net = () => {
    const on = navigator.onLine, bar = $('#offbar'), pill = $('#net');
    if (bar) bar.hidden = on;
    if (pill) { pill.className = `net ${on ? 'on' : 'off'}`; pill.textContent = t(on ? 'online' : 'offline'); }
    if (on) flush(state.token).then((r) => { if (r.sent) toast(`${t('synced')}: ${r.sent}`); });
  };
  window.addEventListener('online', net); window.addEventListener('offline', net);
  setInterval(() => flush(state.token).then((r) => { if (r.sent) toast(`${t('synced')}: ${r.sent}`); }), 60000);
  net();
}

async function refreshUnread() {
  try { const me = await api('/me'); const d = $('#unread'); if (d) { d.textContent = me.unread; d.hidden = !me.unread; } } catch {}
}

export async function route() {
  const [name, ...rest] = (location.hash.slice(1) || 'dashboard').split('/');
  const fn = ROUTES[name] || V.dashboard;
  $$('.nav a').forEach((a) => a.classList.toggle('on', a.dataset.r === name));
  $('#side')?.classList.remove('open');
  destroyCharts();
  const main = $('#main');
  main.innerHTML = `<p class="muted">${t('loading')}</p>`;
  $('#tt').textContent = t(ROUTES[name] ? name : 'dashboard');
  try { await fn(main, rest); }
  catch (e) { if (e.message !== 'unauthorized') main.innerHTML = `<div class="card"><p class="err">${esc(e.message)}</p></div>`; }
  window.scrollTo(0, 0);
}
export const setTitle = (s) => { const el = $('#tt'); if (el) el.textContent = s; };

async function drawer() {
  const list = await api('/notifications');
  const d = document.createElement('div'); d.className = 'drawer';
  d.innerHTML = `<header><b style="margin-inline-end:auto">${t('notifications')}</b><button class="btn sm" id="mr">${t('mark_read')}</button><button class="ib" id="dx">${icon('x')}</button></header>
    <div class="list">${list.length ? list.map((n) => `<a class="ni ${n.read ? '' : 'unread'}" href="#${esc(n.link || '')}"><b>${esc(n.title)}</b><div class="small muted">${esc(n.body || '')}</div><div class="small muted">${fdt(n.created_at)}</div></a>`).join('') : `<div class="empty">${t('nothing')}</div>`}</div>`;
  document.body.append(d);
  const close = () => d.remove();
  $('#dx', d).onclick = close; $$('a', d).forEach((a) => (a.onclick = close));
  $('#mr', d).onclick = async () => { await api('/notifications/read', { method: 'POST' }); close(); refreshUnread(); };
}

function profile() {
  const me = state.me;
  modal({
    title: t('profile'),
    html: `<p class="muted" style="margin-top:0">${esc(me.email)} · ${esc(t('r_' + me.role))}</p>`,
    fields: [
      { name: 'name', label: t('name'), required: true, value: me.name }, { name: 'phone', label: t('phone'), value: me.phone },
      { name: 'lang', label: t('language'), type: 'select', blank: false, options: [['ar', 'العربية'], ['en', 'English']], value: getLang() },
      { name: 'current_password', label: t('current_password'), type: 'password' }, { name: 'new_password', label: t('new_password'), type: 'password', help: t('leave_blank') },
    ],
    html2: '',
    onSubmit: async (v) => {
      await api('/me', { method: 'PUT', body: v });
      if (v.lang !== getLang()) setLang(v.lang);
      toast(t('saved')); location.reload();
    },
  });
  const f = $('.ov footer');
  const b = document.createElement('button'); b.type = 'button'; b.className = 'btn d'; b.style.marginInlineStart = 'auto'; b.textContent = t('logout'); b.onclick = logout; f.append(b);
}

boot();
