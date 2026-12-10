// In-app notifications + optional email through SMTP (configure in .env).
import nodemailer from 'nodemailer';
import { all, run, getSetting } from './db.js';

let transport = null;
if (process.env.SMTP_HOST) {
  transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST,
    port: Number(process.env.SMTP_PORT || 587),
    secure: process.env.SMTP_SECURE === 'true',
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
}
export const emailEnabled = () => !!transport;

export async function sendMail(to, subject, text) {
  if (!transport || !to) return false;
  try {
    const company = getSetting('company', {});
    await transport.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to, subject: `[${company.name || 'ERP'}] ${subject}`, text });
    return true;
  } catch (e) { console.error('Email failed:', e.message); return false; }
}

// Notify a list of user ids (in app, and by email when SMTP is set up).
export function notify(userIds, title, body = '', link = '', { email = true } = {}) {
  const ids = [...new Set(userIds.filter(Boolean).map(Number))];
  for (const id of ids) run('INSERT INTO notifications(user_id,title,body,link) VALUES(?,?,?,?)', id, title, body, link);
  if (email && transport && ids.length) {
    const users = all(`SELECT email FROM users WHERE active = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
    const base = process.env.APP_URL || '';
    for (const u of users) sendMail(u.email, title, `${body}\n\n${base}${link ? '/' + link : ''}`);
  }
}

export const usersWithRole = (...roles) =>
  all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map(r => r.id);
export const projectMembers = (pid) => all('SELECT user_id AS id FROM user_projects WHERE project_id = ?', pid).map(r => r.id);
