// Entry point: REST API under /api (used by the web app and, later, mobile apps) + the web app itself.
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UPLOAD_DIR, getSetting } from './db.js';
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
import { startJobs } from './jobs.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '2mb' }));
app.use((req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'SAMEORIGIN', 'Referrer-Policy': 'same-origin' });
  next();
});

// Public: company name for the login screen.
app.get('/api/public/info', (req, res) => { const c = getSetting('company', {}); res.json({ name: c.name, name_en: c.name_en, color: c.color }); });
app.get('/api/health', (req, res) => res.json({ ok: true }));

// GPS trackers post positions here with the key from settings (no user login).
app.all('/api/gps/ping', express.urlencoded({ extended: false }), gpsPing);

app.use('/api', core, projects, equipment, finance, reports, attendance, contracts, procurement, subcontracts, fleet, documents, hr, warnings);
app.use('/api', (req, res) => res.status(404).json({ error: 'not found' }));

// Uploaded photos and logo: signed-in users only (token in header or ?token= for <img>).
app.use('/uploads', authRequired, express.static(UPLOAD_DIR, { maxAge: '7d', fallthrough: false }));

app.use('/vendor/chart.js', express.static(path.join(root, 'node_modules/chart.js/dist/chart.umd.js')));
app.use('/vendor/leaflet', express.static(path.join(root, 'node_modules/leaflet/dist'), { maxAge: '7d' }));
app.use(express.static(path.join(root, 'public'), { index: 'index.html' }));
app.get(/^\/(?!api|uploads).*/, (req, res) => res.sendFile(path.join(root, 'public/index.html')));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`ERP running at http://localhost:${port}`));
startJobs();
