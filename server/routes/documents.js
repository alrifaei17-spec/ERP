// Document archive with expiry dates: machine papers (registration, insurance), staff licences, project contracts,
// drawings and bank guarantees, and company papers. Expiring documents raise alerts.
import { Router } from 'express';
import multer from 'multer';
import path from 'node:path';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { all, get, run, audit, UPLOAD_DIR } from '../db.js';
import { has, canSeeProject } from '../auth.js';
import { todayStr } from '../calc.js';
import { pick, insertSql, updateSql, h, fail } from '../util.js';

export const r = Router();
const upload = multer({
  storage: multer.diskStorage({ destination: UPLOAD_DIR, filename: (req, f, cb) => cb(null, crypto.randomBytes(10).toString('hex') + path.extname(f.originalname).toLowerCase().slice(0, 6)) }),
  limits: { fileSize: 25 * 1024 * 1024 },
  fileFilter: (req, f, cb) => cb(null, /\.(pdf|docx?|xlsx?|png|jpe?g|dwg|dxf|zip|txt)$/i.test(f.originalname)),
});
// Which module guards each kind of owner.
const MOD = { equipment: 'equipment', employee: 'payroll', project: 'projects', company: 'settings' };
const canOwner = (user, type, id, level) => {
  const m = MOD[type];
  if (!m) return false;
  if (type === 'project') return (has(user, 'projects', level) || (level === 'r' && has(user, 'contracts'))) && canSeeProject(user, id);
  if (type === 'company' && level === 'r') return has(user, 'settings') || has(user, 'accounting');
  return has(user, m, level);
};
const DF = ['owner_type', 'owner_id', 'kind', 'title', 'number', 'issuer', 'amount', 'issue_date', 'expiry_date', 'notes'];
const ownerName = (d) => {
  if (d.owner_type === 'equipment') { const e = get('SELECT code, name FROM equipment WHERE id = ?', d.owner_id); return e ? `${e.code} ${e.name}` : ''; }
  if (d.owner_type === 'employee') return get('SELECT name FROM employees WHERE id = ?', d.owner_id)?.name || '';
  if (d.owner_type === 'project') return get('SELECT name FROM projects WHERE id = ?', d.owner_id)?.name || '';
  return '';
};
const withStatus = (d) => {
  const t = todayStr(), soon = new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10);
  return { ...d, owner_name: ownerName(d), expiry_status: !d.expiry_date ? null : d.expiry_date < t ? 'expired' : d.expiry_date <= soon ? 'expiring' : 'valid' };
};

r.get('/documents', h((req) => {
  const q = req.query, w = [], p = [];
  if (q.owner_type) { w.push('owner_type = ?'); p.push(q.owner_type); }
  if (q.owner_id) { w.push('owner_id = ?'); p.push(String(q.owner_id)); }
  if (q.kind) { w.push('kind = ?'); p.push(q.kind); }
  if (q.expiring) { w.push("expiry_date IS NOT NULL AND expiry_date <= date('now', '+' || ? || ' days')"); p.push(Number(q.expiring) || 30); }
  return all(`SELECT * FROM documents ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY COALESCE(expiry_date, '9999'), id DESC LIMIT 1000`, ...p)
    .filter((d) => canOwner(req.user, d.owner_type, d.owner_id, 'r')).map(withStatus);
}));
export const expiringDocs = (user, days = 30) => all("SELECT * FROM documents WHERE expiry_date IS NOT NULL AND expiry_date <= date('now', '+' || ? || ' days') ORDER BY expiry_date", days)
  .filter((d) => !user || canOwner(user, d.owner_type, d.owner_id, 'r')).map(withStatus);

r.post('/documents', upload.single('file'), h((req) => {
  const d = pick(req.body, DF);
  if (!canOwner(req.user, d.owner_type, d.owner_id, 'w')) fail(403, 'forbidden');
  if (!d.title && !d.kind) fail(400, 'title is required');
  if (d.amount != null) d.amount = Number(d.amount) || null;
  if (req.file) { d.file = req.file.filename; d.original_name = Buffer.from(req.file.originalname, 'latin1').toString('utf8'); }
  d.created_by = req.user.id;
  const [s, p] = insertSql('documents', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  audit(req.user.id, 'create', 'document', id, d.title || d.kind);
  return { id };
}));
r.put('/documents/:id', upload.single('file'), h((req) => {
  const old = get('SELECT * FROM documents WHERE id = ?', req.params.id);
  if (!old || !canOwner(req.user, old.owner_type, old.owner_id, 'w')) fail(404, 'not found');
  const d = pick(req.body, DF.filter((k) => !['owner_type', 'owner_id'].includes(k)));
  if (d.amount !== undefined) d.amount = Number(d.amount) || null;
  if (req.file) { d.file = req.file.filename; d.original_name = Buffer.from(req.file.originalname, 'latin1').toString('utf8'); }
  if (Object.keys(d).length) { const [s, p] = updateSql('documents', d, old.id); run(s, ...p); }
  if (req.file && old.file) fs.rm(path.join(UPLOAD_DIR, old.file), () => {});
  return { ok: true };
}));
r.delete('/documents/:id', h((req) => {
  const d = get('SELECT * FROM documents WHERE id = ?', req.params.id);
  if (!d || !canOwner(req.user, d.owner_type, d.owner_id, 'w')) fail(404, 'not found');
  run('DELETE FROM documents WHERE id = ?', d.id);
  if (d.file) fs.rm(path.join(UPLOAD_DIR, d.file), () => {});
  audit(req.user.id, 'delete', 'document', d.id);
  return { ok: true };
}));
