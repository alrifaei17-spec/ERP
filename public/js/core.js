// Shared helpers: API client, formatting, modal forms, tables, print layout, icons.
import { queueable, enqueue, uuid } from './offline.js';
import { t, getLang } from './i18n.js';

export const $ = (s, el = document) => el.querySelector(s);
export const $$ = (s, el = document) => [...el.querySelectorAll(s)];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const state = { me: null, token: localStorage.getItem('token'), projects: null, users: null };

// ---- API ----
export async function api(path, { method = 'GET', body, form } = {}) {
  const headers = { Authorization: `Bearer ${state.token}` };
  let payload;
  if (form) payload = form; else if (body !== undefined) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  // Site actions that may wait offline: saved on the phone and sent later (see offline.js).
  const q = queueable(path, method), opId = q ? uuid() : null;
  if (q) headers['X-Client-Op'] = opId;
  if (q && !navigator.onLine) { await enqueue({ id: opId, path, method, body, form }); return { queued: true }; }
  let res;
  try { res = await fetch('/api' + path, { method, headers, body: payload }); }
  catch (err) {
    if (q) { await enqueue({ id: opId, path, method, body, form }); return { queued: true }; }
    throw new Error(t('e_offline'));
  }
  if (res.status === 401 && path !== '/auth/login') { logout(); throw new Error('unauthorized'); }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(data.error ? t('e_' + data.error) === 'e_' + data.error ? data.error : t('e_' + data.error) : res.statusText); e.data = data; throw e; }
  return data;
}
export function logout() { navigator.serviceWorker?.controller?.postMessage('clear-data'); localStorage.removeItem('token'); state.token = null; location.hash = ''; location.reload(); }
export const img = (f) => `/uploads/${encodeURIComponent(f)}?token=${encodeURIComponent(state.token)}`;

// ---- formatting ----
const nf = () => new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const CUR = { IQD: ['د.ع', 'IQD'], USD: ['$', 'USD'] };
export const cur = () => { const c = state.me?.company?.currency || 'IQD'; return (CUR[c] || [c, c])[getLang() === 'ar' ? 0 : 1]; };
export const money = (n) => `${nf().format(Math.round(Number(n) || 0))} ${cur()}`;
export const short = (n) => {
  n = Number(n) || 0; const a = Math.abs(n), ar = getLang() === 'ar';
  if (a >= 1e9) return (n / 1e9).toFixed(2).replace(/\.?0+$/, '') + (ar ? ' مليار' : 'B');
  if (a >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, '') + (ar ? ' مليون' : 'M');
  if (a >= 1e3) return Math.round(n / 1e3) + (ar ? ' ألف' : 'K');
  return String(Math.round(n));
};
export const pct = (n) => `${Math.round((Number(n) || 0) * 10) / 10}%`;
export const num = (n) => nf().format(Number(n) || 0);
export const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const addDays = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
export const fdt = (s) => (s ? String(s).replace('T', ' ').slice(0, 16) : '');
export const sgn = (n) => (Number(n) >= 0 ? 'pos' : 'neg');
export const can = (mod, lvl = 'r') => { const p = state.me?.perms?.[mod]; return p === 'w' || (lvl === 'r' && p === 'r'); };

const COLORS = { active: 'blue', planning: 'yellow', on_hold: 'red', completed: 'green', working: 'green', idle: 'yellow', maintenance: 'orange', broken: 'red', sold: '',
  submitted: 'orange', approved: 'green', rejected: 'red', paid: 'green', partial: 'blue', pending: 'orange', returned: 'red', draft: 'yellow', posted: 'green', income: 'green', expense: 'red', high: 'orange', urgent: 'red', normal: '' };
export const chip = (s) => `<span class="chip ${COLORS[s] || ''}">${esc(t(s))}</span>`;
export const bar = (actual, planned, cls = '') => `<div class="bar ${cls}" title="${t('actual')} ${pct(actual)} / ${t('planned')} ${pct(planned)}"><i style="width:${Math.min(100, actual || 0)}%"></i>${planned != null ? `<u style="inset-inline-start:calc(${Math.min(100, planned)}% - 1px)"></u>` : ''}</div>`;
export const progressCell = (a, p) => `${bar(a, p)}<div class="barl"><span>${t('actual')} ${pct(a)}</span><span>${t('planned')} ${pct(p)}</span></div>`;

// ---- toast ----
export function toast(msg) {
  const d = document.createElement('div'); d.className = 'toast'; d.textContent = msg; document.body.append(d);
  setTimeout(() => d.remove(), 2600);
}

// ---- modal forms ----
// fields: [{name,label,type:'text|number|date|select|textarea|file|checkbox|month|email|password|multiselect',options:[[v,l]],required,value,full,attrs}]
export function fieldHtml(f, v) {
  const val = v ?? f.value ?? '';
  const req = f.required ? ' required' : '';
  const a = f.attrs || '';
  let input;
  if (f.type === 'select') input = `<select name="${f.name}"${req} ${a}>${f.blank !== false ? `<option value="">${esc(f.blank || '—')}</option>` : ''}${(f.options || []).map(([k, l]) => `<option value="${esc(k)}"${String(k) === String(val) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  else if (f.type === 'multiselect') input = `<select name="${f.name}" multiple size="${Math.min(6, (f.options || []).length || 1)}" ${a}>${(f.options || []).map(([k, l]) => `<option value="${esc(k)}"${(val || []).map(String).includes(String(k)) ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  else if (f.type === 'textarea') input = `<textarea name="${f.name}"${req} ${a}>${esc(val)}</textarea>`;
  else if (f.type === 'checkbox') return `<label class="f ${f.full ? 'full' : ''}" style="flex-direction:row;align-items:center;gap:8px"><input type="checkbox" name="${f.name}"${val ? ' checked' : ''}> ${esc(f.label)}</label>`;
  else if (f.type === 'file') input = `<input type="file" name="${f.name}" ${/accept=/.test(a) ? '' : 'accept="image/*"'} ${f.multiple ? 'multiple' : ''} ${a}>`;
  else input = `<input type="${f.type || 'text'}" name="${f.name}" value="${esc(val)}"${req}${f.type === 'number' ? ' step="any"' : ''} ${a}>`;
  return `<label class="f ${f.full || f.type === 'textarea' ? 'full' : ''}">${esc(f.label)}${f.required ? ' *' : ''}${input}${f.help ? `<span class="small muted">${esc(f.help)}</span>` : ''}</label>`;
}
export function readForm(form, fields) {
  const out = {};
  for (const f of fields) {
    const el = form.elements[f.name]; if (!el) continue;
    if (f.type === 'checkbox') out[f.name] = el.checked ? 1 : 0;
    else if (f.type === 'multiselect') out[f.name] = [...el.selectedOptions].map((o) => o.value);
    else if (f.type === 'file') out[f.name] = el.files;
    else if (f.type === 'number') out[f.name] = el.value === '' ? null : Number(el.value);
    else out[f.name] = el.value === '' ? null : el.value;
  }
  return out;
}
export function modal({ title, html = '', fields, values = {}, onSubmit, okText, cancelText, wide, noFooter }) {
  const ov = document.createElement('div'); ov.className = 'ov';
  ov.innerHTML = `<form class="md ${wide ? 'wide' : ''}" novalidate><header><h3>${esc(title)}</h3><button type="button" class="ib" data-x aria-label="${t('close')}">${icon('x')}</button></header>
    <div class="bd"><p class="err" hidden></p>${html}${fields ? `<div class="fg">${fields.map((f) => fieldHtml(f, values[f.name])).join('')}</div>` : ''}</div>
    ${noFooter ? '' : `<footer><button class="btn p" type="submit">${esc(okText || t('save'))}</button><button class="btn" type="button" data-x>${esc(cancelText || t('cancel'))}</button></footer>`}</form>`;
  document.body.append(ov);
  const form = $('form', ov), err = $('.err', ov);
  const close = () => ov.remove();
  // A click outside closes only read-only windows, never a form. Closing a form with typed data asks first.
  let dirty = false;
  form.addEventListener('input', () => (dirty = true));
  const ask = () => (dirty && !noFooter ? modal({ title: t('discard_q'), html: `<p>${t('discard_help')}</p>`, okText: t('discard_yes'), cancelText: t('discard_no'), onSubmit: close }) : close());
  $$('[data-x]', ov).forEach((b) => (b.onclick = ask));
  if (noFooter) ov.addEventListener('mousedown', (e) => { if (e.target === ov) close(); });
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!form.checkValidity()) { form.reportValidity(); return; }
    const btn = $('[type=submit]', form); btn.disabled = true; err.hidden = true;
    try { const r = await onSubmit(fields ? readForm(form, fields) : null, form); if (r !== false) close(); }
    catch (x) { err.textContent = x.message; err.hidden = false; err.scrollIntoView({ block: 'nearest' }); }
    finally { btn.disabled = false; }
  };
  setTimeout(() => $('input:not([type=hidden]),select,textarea', form)?.focus(), 30);
  return { el: ov, form, close };
}
export const confirmDel = (fn, text) => modal({ title: t('del'), html: `<p>${esc(text || t('confirm_del'))}</p>`, okText: t('yes_del'), onSubmit: fn });

// ---- tables ----
// cols: [{k,label,cls,fmt:(row)=>html}]
export function table(rows, cols, { onRow, foot, empty } = {}) {
  if (!rows.length) return `<div class="empty"><b>${esc(empty || t('nothing'))}</b></div>`;
  return `<div class="tw"><table class="stack"><thead><tr>${cols.map((c) => `<th class="${c.cls || ''}">${esc(c.label ?? '')}</th>`).join('')}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr${onRow ? ` class="click" data-i="${i}"` : ''}>${cols.map((c) => `<td class="${c.cls || ''}" data-l="${esc(c.label ?? '')}">${c.fmt ? c.fmt(r) : esc(r[c.k])}</td>`).join('')}</tr>`).join('')}</tbody>
    ${foot ? `<tfoot><tr>${foot.map((x) => `<td class="${x.cls || ''}">${x.html ?? ''}</td>`).join('')}</tr></tfoot>` : ''}</table></div>`;
}
export function bindRows(root, rows, fn) { $$('tr.click', root).forEach((tr) => tr.addEventListener('click', (e) => { if (!e.target.closest('button,a,input,select')) fn(rows[tr.dataset.i]); })); }

// ---- shared lookups ----
export async function projectsList(force) { if (!state.projects || force) state.projects = can('projects') ? await api('/projects') : []; return state.projects; }
export async function usersList(force) { if (!state.users || force) state.users = await api('/users'); return state.users; }
export const STATUS_P = ['planning', 'active', 'on_hold', 'completed'];
export const STATUS_E = ['working', 'idle', 'maintenance', 'broken', 'sold'];
export const EXP_CATS = ['مواد', 'عمالة', 'مقاولون ثانويون', 'وقود', 'صيانة', 'نقل', 'إيجار آليات', 'رواتب', 'إيجار ومكتب', 'مركبات', 'رسوم وضرائب', 'خدمات', 'مصاريف إدارية للمشروع', 'أخرى'];
export const INC_CATS = ['دفعة مقدمة', 'مستخلص', 'دفعة نهائية', 'استرجاع تأمينات', 'إيجار آليات', 'بيع مواد/آليات', 'أخرى'];

// ---- print: branded document layout from the report template ----
export function printDoc(title, bodyHtml, { subtitle = '' } = {}) {
  const c = state.me?.company || {}, tp = state.me?.template || {};
  const sigs = [tp.signature_1, tp.signature_2, tp.signature_3].filter(Boolean);
  const html = `<div style="--brand:${esc(c.color || '#f26b1d')}">
    <div class="ph-head">${tp.show_logo !== false && c.logo ? `<img src="${img(c.logo)}" alt="">` : ''}<div class="co"><b>${esc(getLang() === 'en' && c.name_en ? c.name_en : c.name)}</b><span class="small">${esc([c.address, c.phone, c.email].filter(Boolean).join(' · '))}</span></div>
    <div style="text-align:end"><b style="font-size:17px">${esc(title)}</b><div class="small">${esc(subtitle)}</div><div class="small">${t('printed')}: ${today()}</div></div></div>
    ${tp.header_note ? `<p class="small" style="margin:0 0 12px;color:#555">${esc(tp.header_note)}</p>` : ''}
    ${bodyHtml}
    ${sigs.length ? `<div class="sigs">${sigs.map((s) => `<div>${esc(s)}</div>`).join('')}</div>` : ''}
    <div class="ph-foot"><span>${esc(c.footer || '')}</span><span>${esc(tp.footer_note || '')}</span></div><div class="ph-by">Firmus ERP</div></div>`;
  $('#print').innerHTML = html;
  const pv = document.createElement('div'); pv.className = 'pv';
  pv.innerHTML = `<div class="bar2"><button class="btn p" data-p>${icon('print')} ${t('print')}</button><button class="btn" data-x>${t('close')}</button></div><div class="sheet">${html}</div>`;
  document.body.append(pv);
  $('[data-x]', pv).onclick = () => pv.remove();
  $('[data-p]', pv).onclick = () => window.print();
}

// ---- icons (inline SVG, stroke style) ----
const P = {
  box: 'M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10', fuel: 'M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M4 10h10M14 8h2l3 3v7a2 2 0 0 1-4 0v-3h-1',
  cloud: 'M7 18a5 5 0 0 1-.6-9.96A6 6 0 0 1 18 9a4.5 4.5 0 0 1-.5 9z', phone: 'M8 2h8a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2',
  folder: 'M3 6h6l2 2h10v11H3zM3 10h18',
  cart: 'M3 4h2l2.4 11h11l2-8H6.2M9 20a1 1 0 1 0 0 .01M18 20a1 1 0 1 0 0 .01', hat: 'M3 18h18M5 18v-3a7 7 0 0 1 14 0v3M10 8V5h4v3M12 5v4',
  cert: 'M6 2h9l5 5v15H6zM14 2v6h6M9 13h8M9 17h5', check: 'M9 12l2 2 4-4M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20',
  pin: 'M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12zM12 11a2 2 0 1 0 0-4 2 2 0 0 0 0 4', clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2',
  dash: 'M3 13h8V3H3zm10 8h8V11h-8zM3 21h8v-6H3zm10-18v6h8V3z',
  proj: 'M3 21h18M5 21V7l7-4 7 4v14M9 9h1m4 0h1M9 13h1m4 0h1M9 17h1m4 0h1',
  eq: 'M2 17h11V9H7l-3 4H2zM13 12h5l3 3v2h-8M6 17a2 2 0 1 0 0 .01M17 17a2 2 0 1 0 0 .01M8 9V5h4',
  daily: 'M9 2h6v3H9zM6 4H4v18h16V4h-2M8 11h8M8 15h8M8 19h5',
  cons: 'M4 4h16v4H4zM4 10h7v10H4zM13 10h7v4h-7zM13 16h7v4h-7z',
  notice: 'M3 11v2a1 1 0 0 0 1 1h2l5 4V6L6 10H4a1 1 0 0 0-1 1zM16 8a5 5 0 0 1 0 8M19 5a9 9 0 0 1 0 14',
  money: 'M3 6h18v12H3zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6M6 9v.01M18 15v.01',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  people: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M2 21v-1a6 6 0 0 1 12 0v1M17 11a3 3 0 1 0 0-6M22 21v-1a5 5 0 0 0-4-4.9',
  users: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8M4 21v-1a7 7 0 0 1 14 0v1M19 8l2 2 3-3',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  bell: 'M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21a2 2 0 0 0 4 0',
  menu: 'M3 6h18M3 12h18M3 18h18', x: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14', print: 'M6 9V2h12v7M6 18H4v-7h16v7h-2M6 14h12v8H6z',
  up: 'M12 19V5M5 12l7-7 7 7', down: 'M12 5v14M19 12l-7 7-7-7', globe: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20M2 12h20M12 2a15 15 0 0 1 0 20M12 2a15 15 0 0 0 0 20',
  trend: 'M3 17l6-6 4 4 8-8M14 7h7v7', down2: 'M3 7l6 6 4-4 8 8M14 17h7v-7', wallet: 'M3 7h18v13H3zM3 7l3-4h12l3 4M16 13h2', alert: 'M12 3l10 18H2zM12 10v4M12 17v.01',
  cam: 'M3 7h4l2-3h6l2 3h4v13H3zM12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8', move: 'M5 12h14M13 6l6 6-6 6', wrench: 'M14.7 6.3a4 4 0 0 0 5 5L22 14l-8 8-2.3-2.3a4 4 0 0 0-5-5L2 10l8-8z',
};
export const icon = (k) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${P[k] || ''}"/></svg>`;

// Chart.js helpers
export const C = { pri: '#1f6feb', acc: '#f26b1d', ok: '#15803d', bad: '#c62828', warn: '#d97706', mute: '#94a3b8', pal: ['#1f6feb', '#f26b1d', '#15803d', '#7c3aed', '#0891b2', '#d97706', '#c62828', '#64748b'] };
const charts = new Set();
export function chart(canvas, cfg) {
  if (!canvas || !window.Chart) return null;
  const font = { family: '"IBM Plex Sans Arabic", Tahoma, sans-serif', size: 12 };
  window.Chart.defaults.font = font; window.Chart.defaults.color = '#64707f';
  cfg.options = { responsive: true, maintainAspectRatio: false, ...cfg.options };
  if (getLang() === 'ar' && cfg.type === 'bar') { cfg.options.scales = cfg.options.scales || {}; cfg.options.scales.x = { type: 'category', ...(cfg.options.scales.x || {}), reverse: true }; cfg.options.scales.y = { position: 'right', ...(cfg.options.scales.y || {}) }; }
  cfg.options.plugins = { legend: { position: 'bottom', rtl: getLang() === 'ar', labels: { boxWidth: 12, usePointStyle: true } }, tooltip: { rtl: getLang() === 'ar' }, ...(cfg.options.plugins || {}) };
  const c = new window.Chart(canvas, cfg); charts.add(c); return c;
}
export function destroyCharts() { for (const c of charts) c.destroy(); charts.clear(); }
export const monthNames = () => getLang() === 'ar'
  ? ['ك2', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'ت1', 'ت2', 'ك1']
  : ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
