// In-app notifications, plus email (SMTP) and WhatsApp (Meta WhatsApp Cloud API) when configured.
// Configuration lives in Settings > Notifications (stored in the database); .env SMTP_* values are the fallback.
import nodemailer from 'nodemailer';
import { all, run, getSetting } from './db.js';

let transport = null, transportKey = '';
export const smtpConfig = () => {
  const s = getSetting('smtp') || {};
  if (s.host) return s;
  if (process.env.SMTP_HOST) return { host: process.env.SMTP_HOST, port: process.env.SMTP_PORT, secure: process.env.SMTP_SECURE === 'true', user: process.env.SMTP_USER, pass: process.env.SMTP_PASS, from: process.env.SMTP_FROM };
  return null;
};
function getTransport() {
  const c = smtpConfig();
  if (!c) return null;
  const key = JSON.stringify(c);
  if (key !== transportKey) {
    transportKey = key;
    transport = nodemailer.createTransport({ host: c.host, port: Number(c.port || 587), secure: c.secure === true || c.secure === 'true', auth: c.user ? { user: c.user, pass: c.pass } : undefined });
  }
  return transport;
}
export const emailEnabled = () => !!smtpConfig();
export const waConfig = () => { const w = getSetting('whatsapp') || {}; return w.token && w.phone_number_id ? w : null; };
export const whatsappEnabled = () => !!waConfig();

export async function sendMail(to, subject, text, html = null) {
  const tr = getTransport();
  if (!tr || !to) return { ok: false, error: 'email not configured' };
  try {
    const c = smtpConfig(), company = getSetting('company', {});
    await tr.sendMail({ from: c.from || c.user, to, subject: `[${company.name || 'Firmus ERP'}] ${subject}`, text, ...(html ? { html } : {}) });
    return { ok: true };
  } catch (e) { console.error('Email failed:', e.message); return { ok: false, error: e.message }; }
}

// Iraqi local numbers (07xxxxxxxxx) become 9647xxxxxxxxx; other numbers keep their country code.
export const normPhone = (p) => {
  let d = String(p || '').replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('07') && d.length === 11) d = '964' + d.slice(1);
  return d.length >= 10 ? d : null;
};

// Business-initiated WhatsApp messages need an approved template (Meta rule). If no template is set,
// a plain text message is sent, which WhatsApp only delivers inside a 24-hour conversation window.
export async function sendWhatsApp(phone, title, body) {
  const w = waConfig(), to = normPhone(phone);
  if (!w || !to) return { ok: false, error: !w ? 'whatsapp not configured' : 'invalid phone' };
  const company = getSetting('company', {});
  const msg = w.template_name
    ? { type: 'template', template: { name: w.template_name, language: { code: w.template_lang || 'ar' },
        components: [{ type: 'body', parameters: [{ type: 'text', text: String(title).slice(0, 200) }, { type: 'text', text: String(body || '-').slice(0, 900) }] }] } }
    : { type: 'text', text: { body: `*${company.name || ''}*\n${title}\n${body || ''}`.slice(0, 4000) } };
  try {
    const r = await fetch(`https://graph.facebook.com/${w.api_version || 'v23.0'}/${w.phone_number_id}/messages`, {
      method: 'POST', headers: { Authorization: `Bearer ${w.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ messaging_product: 'whatsapp', to, ...msg }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error('WhatsApp failed:', j.error?.message || r.status); return { ok: false, error: j.error?.message || String(r.status) }; }
    return { ok: true };
  } catch (e) { console.error('WhatsApp failed:', e.message); return { ok: false, error: e.message }; }
}

// Notify users: always in the app; by email and/or WhatsApp when asked and configured.
export function notify(userIds, title, body = '', link = '', { email = true, whatsapp = false } = {}) {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  for (const id of ids) run('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', id, title, body, link);
  if (!ids.length || (!email && !whatsapp)) return;
  const users = all(`SELECT email, phone FROM users WHERE active = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
  const base = process.env.APP_URL || getSetting('company', {}).app_url || '';
  for (const u of users) {
    if (email && emailEnabled()) sendMail(u.email, title, `${body}\n\n${base}${link ? '/#' + link : ''}`);
    if (whatsapp && whatsappEnabled() && u.phone) sendWhatsApp(u.phone, title, body);
  }
}

export const usersWithRole = (...roles) =>
  all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map(r => r.id);
export const projectMembers = (pid) => all('SELECT user_id AS id FROM user_projects WHERE project_id = ?', pid).map(r => r.id);
