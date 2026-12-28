// Entry point: REST API under /api (used by the web app and, later, mobile apps) + the web app itself.
import express from 'express';
import path from 'node:path';
import fs from 'node:fs';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, getSetting, get, run } from './db.js';
import { authRequired } from './auth.js';
import { r as core } from './routes/core.js';
import { r as projects } from './routes/projects.js';
import { r as equipment } from './routes/equipment.js';
import { r as finance } from './routes/finance.js';
import { r as reports } from './routes/reports.js';
import { r as attendance } from './routes/attendance.js';
import { r as contracts } from './routes/contracts.js';
import { r as procurement } from './routes/procurement.js';
import { r as subcontracts } from './routes/subcontracts.js';
import { r as fleet, gpsPing } from './routes/fleet.js';
import { r as documents } from './routes/documents.js';
import { r as hr } from './routes/hr.js';
import { r as warnings } from './routes/warnings.js';
import { r as extras } from './routes/extras.js';
import { startJobs } from './jobs.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  // OpenStreetMap refuses map tiles from pages that hide their address; other sites get only the domain, never the page.
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'strict-origin-when-cross-origin' });
  next();
});

// Public: company name for the login screen.
app.get('/api/public/info', (req, res) => { const c = getSetting('company', {}); res.json({ name: c.name, name_en: c.name_en, color: c.color }); });
app.get('/api/health', (req, res) => res.json({ ok: true }));

// GPS trackers post positions here with the key from settings (no user login).
app.all('/api/gps/ping', express.urlencoded({ extended: false }), gpsPing);

// Actions saved on a phone while offline carry an id (X-Client-Op). If the same action arrives twice,
// the first answer is returned and nothing is recorded again.
app.use('/api', (req, res, next) => {
  const op = req.get('x-client-op');
  if (!op || op.length > 80 || !['POST', 'PUT'].includes(req.method)) return next();
  const done = get('SELECT status, body FROM client_ops WHERE id = ?', op);
  if (done) return res.status(done.status).type('json').send(done.body);
  const json = res.json.bind(res);
  res.json = (b) => { if (res.statusCode < 300) { try { run("INSERT OR IGNORE INTO client_ops(id, status, body, created_at) VALUES(?, ?, ?, datetime('now'))", op, res.statusCode, JSON.stringify(b ?? null)); } catch {} } return json(b); };
  next();
});

app.use('/api', core, projects, equipment, finance, reports, attendance, contracts, procurement, subcontracts, fleet, documents, hr, warnings, extras);
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

// Uploaded photos and logo: signed-in users only (token in header or ?token= for <img>).
app.use('/uploads', authRequired, express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));

// Service worker, generated so its file list and version follow the files in public/ (a changed file means a new version).
app.get('/sw.js', (req, res) => {
  const pub = path.join(root, 'public');
  const js = fs.readdirSync(path.join(pub, 'js')).filter((f) => f.endsWith('.js')).map((f) => '/js/' + f);
  const files = ['/', '/index.html', '/css/app.css', '/manifest.webmanifest', '/icon.svg', '/icon-192.png', '/vendor/chart.js', ...js];
  const hash = crypto.createHash('sha1');
  for (const f of ['css/app.css', 'index.html', 'sw-template.js', ...js.map((x) => x.slice(1))]) { try { hash.update(fs.statSync(path.join(pub, f)).mtimeMs + f); } catch {} }
  const body = fs.readFileSync(path.join(pub, 'sw-template.js'), 'utf8').replace('__VERSION__', hash.digest('hex').slice(0, 10)).replace('__FILES__', JSON.stringify(files));
  res.set({ 'Content-Type': 'application/javascript', 'Cache-Control': 'no-cache', 'Service-Worker-Allowed': '/' }).send(body);
});
app.use('/vendor/chart.js', express.static(path.join(root, 'node_modules/chart.js/dist/chart.umd.js')));
app.use('/vendor/leaflet', express.static(path.join(root, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
app.use(express.static(path.join(root, 'public'), { index: 'index.html' }));
app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(root, 'public/index.html')));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`Firmus ERP running at http://localhost:${port}`));
startJobs();
