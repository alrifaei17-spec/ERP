// Auth, users, roles, settings, notifications, notices, audit log.
import { Router } from 'express';
import bcrypt from 'bcryptjs';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import { all, get, run, getSetting, setSetting, rolePerms, MODULES, DEFAULT_ROLES, audit, UPLOAD_DIR } from '../db.js';
import { sign, authRequired, can, has, canSeeProject } from '../auth.js';
import { notify, emailEnabled, projectMembers } from '../notify.js';
import { pick, insertSql, updateSql, h, fail } from '../util.js';

export const r = Router();

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, f, cb) => cb(null, crypto.randomBytes(10).toString('hex') + path.extname(f.originalname).toLowerCase().slice(0, 6)),
  }),
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(f.mimetype)),
});
export { upload };

// ---- auth ----
const attempts = new Map();
r.post('/auth/login', h((req, res) => {
  const ip = req.ip; const a = attempts.get(ip) || { n: 0, t: Date.now() };
  if (Date.now() - a.t > 15 * 60e3) { a.n = 0; a.t = Date.now(); }
  if (a.n >= 10) fail(429, 'too many attempts, try again later');
  const { email, password } = req.body || {};
  const u = get('SELECT * FROM users WHERE email = ?', String(email || '').trim());
  if (!u || !u.active || !bcrypt.compareSync(String(password || ''), u.password_hash)) {
    a.n++; attempts.set(ip, a); fail(401, 'invalid email or password');
  }
  attempts.delete(ip);
  audit(u.id, 'login', 'user', u.id);
  return { token: sign(u), user: { id: u.id, name: u.name, email: u.email, role: u.role, lang: u.lang } };
}));

r.use(authRequired);

r.get('/me', h((req) => ({ template: getSetting('template', {}),
  ...req.user, roles: Object.keys(rolePerms()), modules: MODULES, emailEnabled: emailEnabled(),
  company: getSetting('company', {}), unread: get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND read = 0', req.user.id).n,
})));
r.put('/me', h((req) => {
  const d = pick(req.body, ['name', 'phone', 'lang']);
  if (Object.keys(d).length) { const [s, p] = updateSql('users', d, req.user.id); run(s, ...p); }
  if (req.body.new_password) {
    const u = get('SELECT password_hash FROM users WHERE id = ?', req.user.id);
    if (!bcrypt.compareSync(String(req.body.current_password || ''), u.password_hash)) fail(400, 'current password is wrong');
    if (String(req.body.new_password).length < 6) fail(400, 'password must be at least 6 characters');
    run('UPDATE users SET password_hash = ? WHERE id = ?', bcrypt.hashSync(String(req.body.new_password), 10), req.user.id);
  }
  return { ok: true };
}));

// ---- users ----
r.get('/users', h((req) => {
  // Everyone can list names (for assignment pickers); emails only for user admins.
  const full = has(req.user, 'users', 'r');
  const users = all(`SELECT id,name,role,active${full ? ',email,phone,created_at' : ''} FROM users ORDER BY name`);
  if (full) for (const u of users) u.project_ids = all('SELECT project_id FROM user_projects WHERE user_id = ?', u.id).map(x => x.project_id);
  return users;
}));
const setProjects = (uid, ids) => {
  run('DELETE FROM user_projects WHERE user_id = ?', uid);
  for (const pid of (ids || []).map(Number).filter(Boolean)) run('INSERT OR IGNORE INTO user_projects(user_id,project_id) VALUES(?,?)', uid, pid);
};
r.post('/users', can('users', 'w'), h((req) => {
  const d = pick(req.body, ['name', 'email', 'role', 'phone', 'lang']);
  if (!d.name || !d.email || !req.body.password) fail(400, 'name, email and password are required');
  if (!rolePerms()[d.role]) fail(400, 'invalid role');
  d.password_hash = bcrypt.hashSync(String(req.body.password), 10);
  const [s, p] = insertSql('users', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  setProjects(id, req.body.project_ids);
  audit(req.user.id, 'create', 'user', id, d.email);
  notify([id], 'مرحبًا بك في نظام الشركة / Welcome', `Your account: ${d.email}`, '', { email: true });
  return { id };
}));
r.put('/users/:id', can('users', 'w'), h((req) => {
  const d = pick(req.body, ['name', 'email', 'role', 'phone', 'lang', 'active']);
  if (d.role && !rolePerms()[d.role]) fail(400, 'invalid role');
  if (Number(req.params.id) === req.user.id && (d.active === 0 || (d.role && d.role !== 'admin'))) fail(400, 'you cannot lock yourself out');
  if (req.body.password) d.password_hash = bcrypt.hashSync(String(req.body.password), 10);
  if (Object.keys(d).length) { const [s, p] = updateSql('users', d, req.params.id); run(s, ...p); }
  if (req.body.project_ids) setProjects(Number(req.params.id), req.body.project_ids);
  audit(req.user.id, 'update', 'user', req.params.id);
  return { ok: true };
}));

// ---- roles & permissions ----
r.get('/roles', h(() => ({ roles: rolePerms(), modules: MODULES, builtin: Object.keys(DEFAULT_ROLES) })));
r.put('/roles', can('settings', 'w'), h((req) => {
  const roles = req.body.roles || {};
  const clean = {};
  for (const [name, perms] of Object.entries(roles)) {
    if (!/^[a-z0-9_]{2,30}$/.test(name)) fail(400, 'role names: lowercase letters, digits, _');
    clean[name] = {};
    for (const m of MODULES) if (perms[m] === 'r' || perms[m] === 'w') clean[name][m] = perms[m];
  }
  clean.admin = DEFAULT_ROLES.admin; // admin always keeps full access
  setSetting('roles', clean);
  audit(req.user.id, 'update', 'roles');
  return { ok: true };
}));

// ---- settings (company profile + report template) ----
r.get('/settings', h(() => ({ company: getSetting('company', {}), template: getSetting('template', {}) })));
r.put('/settings', can('settings', 'w'), h((req) => {
  if (req.body.company) setSetting('company', { ...getSetting('company', {}), ...pick(req.body.company, ['name', 'name_en', 'currency', 'address', 'phone', 'email', 'footer', 'color', 'logo']) });
  if (req.body.template) setSetting('template', pick(req.body.template, ['header_note', 'footer_note', 'show_logo', 'signature_1', 'signature_2', 'signature_3', 'paper']));
  audit(req.user.id, 'update', 'settings');
  return { ok: true };
}));
r.post('/settings/logo', can('settings', 'w'), upload.single('file'), h((req) => {
  if (!req.file) fail(400, 'image required');
  setSetting('company', { ...getSetting('company', {}), logo: req.file.filename });
  return { logo: req.file.filename };
}));

// ---- notifications ----
r.get('/notifications', h((req) => all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', req.user.id)));
r.post('/notifications/read', h((req) => { run('UPDATE notifications SET read = 1 WHERE user_id = ?', req.user.id); return { ok: true }; }));

// ---- notices (announcements to site staff) ----
r.get('/notices', can('notices'), h((req) => {
  const rows = all(`SELECT n.*, u.name AS author, p.name AS project_name FROM notices n
    LEFT JOIN users u ON u.id = n.created_by LEFT JOIN projects p ON p.id = n.project_id ORDER BY n.id DESC LIMIT 200`);
  return rows.filter(n => !n.project_id || canSeeProject(req.user, n.project_id));
}));
r.post('/notices', can('notices', 'w'), h((req) => {
  const d = pick(req.body, ['title', 'body', 'project_id', 'priority']);
  if (!d.title) fail(400, 'title required');
  d.created_by = req.user.id;
  const [s, p] = insertSql('notices', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  const targets = d.project_id ? [...projectMembers(d.project_id), get('SELECT manager_id FROM projects WHERE id = ?', d.project_id)?.manager_id]
    : all('SELECT id FROM users WHERE active = 1').map(x => x.id);
  notify(targets.filter(x => x !== req.user.id), `📢 ${d.title}`, d.body || '', 'notices');
  return { id };
}));
r.delete('/notices/:id', can('notices', 'w'), h((req) => { run('DELETE FROM notices WHERE id = ?', req.params.id); return { ok: true }; }));

// ---- audit ----
r.get('/audit', can('users', 'r'), h(() => all(`SELECT a.*, u.name AS user_name FROM audit_log a LEFT JOIN users u ON u.id = a.user_id ORDER BY a.id DESC LIMIT 300`)));
