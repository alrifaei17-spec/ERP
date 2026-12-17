// Database layer: built-in SQLite (node:sqlite), no native build needed.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';

const DATA_DIR = process.env.DATA_DIR || path.resolve('data');
fs.mkdirSync(path.join(DATA_DIR, 'uploads'), { recursive: true });
export const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

export const db = new DatabaseSync(path.join(DATA_DIR, 'erp.sqlite'));
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, email TEXT NOT NULL UNIQUE COLLATE NOCASE,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'viewer', phone TEXT, lang TEXT DEFAULT 'ar',
  active INTEGER NOT NULL DEFAULT 1, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'contracting',
  client TEXT, location TEXT, manager_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  contract_value REAL DEFAULT 0, start_date TEXT, end_date TEXT, status TEXT DEFAULT 'planning',
  scope TEXT, description TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS user_projects (
  user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  PRIMARY KEY (user_id, project_id));
CREATE TABLE IF NOT EXISTS wbs_items (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  parent_id INTEGER REFERENCES wbs_items(id) ON DELETE CASCADE, name TEXT NOT NULL, weight REAL DEFAULT 1,
  budget REAL DEFAULT 0, start_date TEXT, end_date TEXT, actual_progress REAL DEFAULT 0, sort INTEGER DEFAULT 0,
  assignee TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS project_log (
  id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  user_id INTEGER, text TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS equipment (
  id INTEGER PRIMARY KEY, code TEXT NOT NULL, name TEXT NOT NULL, category TEXT, make TEXT, model TEXT, year INTEGER,
  plate TEXT, serial TEXT, status TEXT DEFAULT 'idle', ownership TEXT DEFAULT 'owned',
  current_project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, current_location TEXT, operator TEXT,
  purchase_date TEXT, purchase_cost REAL DEFAULT 0, daily_rate REAL DEFAULT 0, meter_hours REAL DEFAULT 0,
  next_service_date TEXT, next_service_hours REAL, notes TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS equipment_moves (
  id INTEGER PRIMARY KEY, equipment_id INTEGER REFERENCES equipment(id) ON DELETE CASCADE,
  from_text TEXT, to_project_id INTEGER, to_location TEXT, date TEXT, note TEXT, user_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS maintenance (
  id INTEGER PRIMARY KEY, equipment_id INTEGER REFERENCES equipment(id) ON DELETE CASCADE, date TEXT,
  type TEXT, description TEXT, parts TEXT, cost REAL DEFAULT 0, meter_hours REAL, performed_by TEXT,
  downtime_days REAL DEFAULT 0, next_date TEXT, transaction_id INTEGER, created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS transactions (
  id INTEGER PRIMARY KEY, kind TEXT NOT NULL CHECK (kind IN ('expense','income')), date TEXT NOT NULL,
  amount REAL NOT NULL, category TEXT, description TEXT, party TEXT, reference TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, wbs_id INTEGER REFERENCES wbs_items(id) ON DELETE SET NULL,
  equipment_id INTEGER REFERENCES equipment(id) ON DELETE SET NULL, source TEXT,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS employees (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, job_title TEXT, department TEXT, phone TEXT, email TEXT,
  base_salary REAL DEFAULT 0, allowances REAL DEFAULT 0, hire_date TEXT, status TEXT DEFAULT 'active',
  project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, national_id TEXT, notes TEXT,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS payroll_runs (
  id INTEGER PRIMARY KEY, period TEXT NOT NULL UNIQUE, status TEXT DEFAULT 'draft', total REAL DEFAULT 0,
  transaction_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS payroll_lines (
  id INTEGER PRIMARY KEY, run_id INTEGER REFERENCES payroll_runs(id) ON DELETE CASCADE,
  employee_id INTEGER REFERENCES employees(id) ON DELETE SET NULL, employee_name TEXT, base REAL DEFAULT 0,
  allowances REAL DEFAULT 0, overtime REAL DEFAULT 0, deductions REAL DEFAULT 0, net REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS daily_reports (
  id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, user_id INTEGER REFERENCES users(id),
  date TEXT NOT NULL, weather TEXT, manpower INTEGER DEFAULT 0, equipment_used TEXT, work_done TEXT,
  plan_tomorrow TEXT, issues TEXT, safety TEXT, status TEXT DEFAULT 'submitted', review_note TEXT,
  reviewed_by INTEGER, reviewed_at TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS report_photos (
  id INTEGER PRIMARY KEY, report_id INTEGER REFERENCES daily_reports(id) ON DELETE CASCADE,
  filename TEXT NOT NULL, caption TEXT);
CREATE TABLE IF NOT EXISTS notices (
  id INTEGER PRIMARY KEY, title TEXT NOT NULL, body TEXT, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  priority TEXT DEFAULT 'normal', created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, title TEXT, body TEXT,
  link TEXT, read INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT);
CREATE TABLE IF NOT EXISTS audit_log (
  id INTEGER PRIMARY KEY, user_id INTEGER, action TEXT, entity TEXT, entity_id INTEGER, detail TEXT,
  created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_tx_date ON transactions(date);
CREATE INDEX IF NOT EXISTS ix_tx_proj ON transactions(project_id);
CREATE INDEX IF NOT EXISTS ix_tx_eq ON transactions(equipment_id);
CREATE INDEX IF NOT EXISTS ix_wbs_proj ON wbs_items(project_id);
CREATE INDEX IF NOT EXISTS ix_dr_date ON daily_reports(date);
`);

// Migrations: add columns introduced after the first release (safe to run every start).
const addCol = (table, col, def) => {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
};
addCol('maintenance', 'downtime_unit', "TEXT DEFAULT 'days'");
addCol('equipment', 'assignment', "TEXT DEFAULT 'yard'"); // project | site | external
addCol('equipment', 'assigned_party', 'TEXT');
addCol('equipment_moves', 'to_type', 'TEXT');
addCol('equipment_moves', 'to_party', 'TEXT');
addCol('employees', 'work_location', 'TEXT');
addCol('notices', 'channels', 'TEXT');
addCol('projects', 'geo_lat', 'REAL');
addCol('projects', 'geo_lng', 'REAL');
addCol('projects', 'geo_radius', 'REAL');
addCol('employees', 'user_id', 'INTEGER');
db.exec(`CREATE TABLE IF NOT EXISTS attendance (
  id INTEGER PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, employee_id INTEGER,
  site_type TEXT NOT NULL, site_ref TEXT NOT NULL, site_name TEXT, date TEXT NOT NULL,
  check_in TEXT, in_lat REAL, in_lng REAL, in_dist REAL, in_acc REAL,
  check_out TEXT, out_lat REAL, out_lng REAL, out_dist REAL, out_acc REAL, note TEXT);
CREATE INDEX IF NOT EXISTS ix_att_date ON attendance(date);
CREATE TABLE IF NOT EXISTS attendance_rejects (
  id INTEGER PRIMARY KEY, user_id INTEGER, site_name TEXT, lat REAL, lng REAL, dist REAL, acc REAL, reason TEXT,
  created_at TEXT DEFAULT (datetime('now')))`);
addCol('attendance', 'offline', 'INTEGER DEFAULT 0'); // recorded on the phone without internet, sent later
// Two currencies: amount is always in the base currency (used by every total); orig_amount/currency/fx_rate keep what was entered.
addCol('transactions', 'currency', 'TEXT');
addCol('transactions', 'orig_amount', 'REAL');
addCol('transactions', 'fx_rate', 'REAL');
// Spare parts taken from the store for a maintenance job (their value; the parts themselves are stock moves).
addCol('maintenance', 'parts_cost', 'REAL DEFAULT 0');
addCol('maintenance', 'currency', 'TEXT');
addCol('maintenance', 'orig_cost', 'REAL');
// Machine ownership: owned, rented (rent posted monthly to the ledger) or shared with partners.
addCol('equipment', 'rent_amount', 'REAL');
addCol('equipment', 'rent_period', "TEXT DEFAULT 'month'");
addCol('equipment', 'rent_party', 'TEXT');
addCol('equipment', 'rent_start', 'TEXT');
addCol('equipment', 'rent_end', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS equipment_partners (
  id INTEGER PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, name TEXT NOT NULL, share_pct REAL NOT NULL, phone TEXT, notes TEXT)`);

// Contracts: progress claims (مستخلصات), their payments, change orders; expense approval requests.
addCol('projects', 'retention_pct', 'REAL DEFAULT 5');
addCol('projects', 'advance_pct', 'REAL DEFAULT 0');
addCol('projects', 'payment_days', 'INTEGER DEFAULT 30');
db.exec(`CREATE TABLE IF NOT EXISTS change_orders (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, number INTEGER, title TEXT NOT NULL,
  description TEXT, reason TEXT, amount REAL DEFAULT 0, cost REAL DEFAULT 0, days INTEGER DEFAULT 0, status TEXT DEFAULT 'draft',
  client_ref TEXT, submitted_date TEXT, decision_date TEXT, decision_note TEXT, wbs_id INTEGER, created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS claims (
  id INTEGER PRIMARY KEY, project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE, number INTEGER, date TEXT,
  period_from TEXT, period_to TEXT, progress_pct REAL DEFAULT 0, contract_total REAL DEFAULT 0, gross_to_date REAL DEFAULT 0,
  previous_gross REAL DEFAULT 0, gross REAL DEFAULT 0, retention_pct REAL DEFAULT 0, retention REAL DEFAULT 0,
  advance_pct REAL DEFAULT 0, advance REAL DEFAULT 0, other_deductions REAL DEFAULT 0, other_note TEXT, net REAL DEFAULT 0,
  approved_amount REAL, status TEXT DEFAULT 'draft', submitted_date TEXT, due_date TEXT, approved_date TEXT, notes TEXT,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS claim_payments (
  id INTEGER PRIMARY KEY, claim_id INTEGER NOT NULL REFERENCES claims(id) ON DELETE CASCADE, date TEXT NOT NULL, amount REAL NOT NULL,
  method TEXT, reference TEXT, transaction_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS expense_requests (
  id INTEGER PRIMARY KEY, date TEXT NOT NULL, amount REAL NOT NULL, category TEXT, description TEXT, party TEXT, reference TEXT,
  project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, wbs_id INTEGER, equipment_id INTEGER, status TEXT DEFAULT 'pending',
  requested_by INTEGER, decided_by INTEGER, decided_at TEXT, decision_note TEXT, transaction_id INTEGER,
  created_at TEXT DEFAULT (datetime('now')))`);
// Procurement and stores: catalog, suppliers, purchase requests -> orders -> receipts, stock moves per site.
db.exec(`CREATE TABLE IF NOT EXISTS items (
  id INTEGER PRIMARY KEY, code TEXT, name TEXT NOT NULL, unit TEXT, category TEXT, min_qty REAL DEFAULT 0, notes TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS suppliers (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS purchase_requests (
  id INTEGER PRIMARY KEY, number INTEGER, project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL, site_type TEXT, site_ref TEXT, site_name TEXT,
  date TEXT, needed_by TEXT, priority TEXT DEFAULT 'normal', status TEXT DEFAULT 'pending', notes TEXT, requested_by INTEGER,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS pr_lines (
  id INTEGER PRIMARY KEY, pr_id INTEGER NOT NULL REFERENCES purchase_requests(id) ON DELETE CASCADE, item_id INTEGER, description TEXT, qty REAL, unit TEXT, est_price REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS purchase_orders (
  id INTEGER PRIMARY KEY, number INTEGER, pr_id INTEGER, supplier_id INTEGER REFERENCES suppliers(id), project_id INTEGER REFERENCES projects(id) ON DELETE SET NULL,
  site_type TEXT, site_ref TEXT, site_name TEXT, date TEXT, expected_date TEXT, status TEXT DEFAULT 'sent', notes TEXT, created_by INTEGER,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS po_lines (
  id INTEGER PRIMARY KEY, po_id INTEGER NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE, item_id INTEGER, description TEXT, qty REAL, unit TEXT,
  price REAL DEFAULT 0, received_qty REAL DEFAULT 0);
CREATE TABLE IF NOT EXISTS stock_moves (
  id INTEGER PRIMARY KEY, item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE CASCADE, site_type TEXT NOT NULL, site_ref TEXT NOT NULL, site_name TEXT,
  date TEXT NOT NULL, qty REAL NOT NULL, kind TEXT, unit_cost REAL DEFAULT 0, ref_type TEXT, ref_id INTEGER, project_id INTEGER, wbs_id INTEGER, note TEXT,
  created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_stock_item ON stock_moves(item_id, site_type, site_ref);
CREATE TABLE IF NOT EXISTS subcontractors (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, trade TEXT, phone TEXT, email TEXT, address TEXT, notes TEXT, active INTEGER DEFAULT 1);
CREATE TABLE IF NOT EXISTS subcontracts (
  id INTEGER PRIMARY KEY, subcontractor_id INTEGER NOT NULL REFERENCES subcontractors(id) ON DELETE CASCADE, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE,
  title TEXT NOT NULL, scope TEXT, value REAL DEFAULT 0, retention_pct REAL DEFAULT 5, start_date TEXT, end_date TEXT, status TEXT DEFAULT 'active',
  wbs_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sub_claims (
  id INTEGER PRIMARY KEY, subcontract_id INTEGER NOT NULL REFERENCES subcontracts(id) ON DELETE CASCADE, number INTEGER, date TEXT, progress_pct REAL,
  gross REAL DEFAULT 0, retention REAL DEFAULT 0, other_deductions REAL DEFAULT 0, net REAL DEFAULT 0, status TEXT DEFAULT 'pending',
  paid_date TEXT, transaction_id INTEGER, notes TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS sub_ratings (
  id INTEGER PRIMARY KEY, subcontractor_id INTEGER NOT NULL REFERENCES subcontractors(id) ON DELETE CASCADE, subcontract_id INTEGER,
  date TEXT, quality INTEGER, time INTEGER, safety INTEGER, comment TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')))`);
// Fleet: fuel log, service intervals, GPS position. Documents with expiry dates (machines, staff, projects, company).
addCol('equipment', 'fuel_rate', 'REAL');
addCol('equipment', 'service_interval_hours', 'REAL');
addCol('equipment', 'service_interval_days', 'INTEGER');
addCol('equipment', 'gps_device', 'TEXT');
addCol('equipment', 'gps_lat', 'REAL');
addCol('equipment', 'gps_lng', 'REAL');
addCol('equipment', 'gps_speed', 'REAL');
addCol('equipment', 'gps_at', 'TEXT');
db.exec(`CREATE TABLE IF NOT EXISTS fuel_logs (
  id INTEGER PRIMARY KEY, equipment_id INTEGER NOT NULL REFERENCES equipment(id) ON DELETE CASCADE, date TEXT NOT NULL, liters REAL NOT NULL,
  price REAL DEFAULT 0, amount REAL DEFAULT 0, meter_hours REAL, source TEXT, filled_by TEXT, project_id INTEGER, transaction_id INTEGER,
  rate REAL, flag TEXT, note TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_fuel_eq ON fuel_logs(equipment_id, date);
CREATE TABLE IF NOT EXISTS documents (
  id INTEGER PRIMARY KEY, owner_type TEXT NOT NULL, owner_id TEXT, kind TEXT, title TEXT, number TEXT, issuer TEXT, amount REAL,
  issue_date TEXT, expiry_date TEXT, file TEXT, original_name TEXT, notes TEXT, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS ix_docs_owner ON documents(owner_type, owner_id);
CREATE TABLE IF NOT EXISTS job_log (key TEXT PRIMARY KEY, date TEXT);
CREATE TABLE IF NOT EXISTS client_ops (id TEXT PRIMARY KEY, status INTEGER, body TEXT, created_at TEXT);
CREATE TABLE IF NOT EXISTS progress_snapshots (project_id INTEGER, date TEXT, planned REAL, actual REAL, cost REAL, PRIMARY KEY (project_id, date))`);
// HR: leave requests, salary advances and their payroll instalments.
// fuel_logs is created above, so its migrations run here (on a fresh install the table did not exist earlier).
addCol('fuel_logs', 'currency', 'TEXT');
addCol('fuel_logs', 'orig_amount', 'REAL');
addCol('employees', 'annual_leave_days', 'REAL DEFAULT 30');
addCol('payroll_lines', 'adv_ded', 'REAL DEFAULT 0');
addCol('payroll_lines', 'leave_ded', 'REAL DEFAULT 0');
addCol('payroll_lines', 'leave_days', 'REAL DEFAULT 0');
db.exec(`CREATE TABLE IF NOT EXISTS leaves (
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, type TEXT DEFAULT 'annual', start_date TEXT NOT NULL,
  end_date TEXT NOT NULL, days REAL, reason TEXT, status TEXT DEFAULT 'pending', requested_by INTEGER, decided_by INTEGER, decided_at TEXT, note TEXT,
  created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS advances (
  id INTEGER PRIMARY KEY, employee_id INTEGER NOT NULL REFERENCES employees(id) ON DELETE CASCADE, date TEXT, amount REAL NOT NULL, installments INTEGER DEFAULT 1,
  monthly_amount REAL, start_period TEXT, reason TEXT, status TEXT DEFAULT 'active', transaction_id INTEGER, created_by INTEGER, created_at TEXT DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS advance_deductions (
  id INTEGER PRIMARY KEY, advance_id INTEGER NOT NULL REFERENCES advances(id) ON DELETE CASCADE, run_id INTEGER REFERENCES payroll_runs(id) ON DELETE CASCADE,
  line_id INTEGER, amount REAL NOT NULL)`);
db.exec(`CREATE TABLE IF NOT EXISTS project_files (
  id INTEGER PRIMARY KEY, project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE, filename TEXT NOT NULL,
  original_name TEXT, kind TEXT, uploaded_by INTEGER, created_at TEXT DEFAULT (datetime('now')))`);

// Helpers
export const all = (sql, ...p) => db.prepare(sql).all(...p).map(r => ({ ...r }));
export const get = (sql, ...p) => { const r = db.prepare(sql).get(...p); return r ? { ...r } : null; };
export const run = (sql, ...p) => db.prepare(sql).run(...p);
export function tx(fn) {
  db.exec('BEGIN');
  try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Default role permissions: r = read, w = read + write. Editable by admin in settings.
export const MODULES = ['dashboard', 'projects', 'equipment', 'accounting', 'payroll', 'reports', 'notices', 'attendance', 'contracts', 'approvals', 'procurement', 'subcontracts', 'users', 'settings'];
export const DEFAULT_ROLES = {
  admin:      { dashboard: 'w', projects: 'w', equipment: 'w', accounting: 'w', payroll: 'w', reports: 'w', notices: 'w', attendance: 'w', contracts: 'w', approvals: 'w', procurement: 'w', subcontracts: 'w', users: 'w', settings: 'w' },
  manager:    { dashboard: 'r', projects: 'w', equipment: 'r', accounting: 'r', reports: 'w', notices: 'w', attendance: 'w', contracts: 'w', approvals: 'w', procurement: 'w', subcontracts: 'w' },
  accountant: { dashboard: 'r', projects: 'r', equipment: 'r', accounting: 'w', payroll: 'w', reports: 'r', notices: 'r', attendance: 'w', contracts: 'w', procurement: 'w', subcontracts: 'w' },
  engineer:   { projects: 'r', reports: 'w', notices: 'r', attendance: 'r', procurement: 'r' },
  fleet:      { dashboard: 'r', projects: 'r', equipment: 'w', notices: 'r', attendance: 'r', procurement: 'r' },
  viewer:     { dashboard: 'r', projects: 'r', equipment: 'r', accounting: 'r', reports: 'r', notices: 'r', attendance: 'r', contracts: 'r', procurement: 'r', subcontracts: 'r' },
};
// Roles whose project access is limited to projects they are assigned to.
export const SCOPED_ROLES = ['engineer'];

export function getSetting(key, fallback = null) {
  const r = get('SELECT value FROM settings WHERE key = ?', key);
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return r.value; }
}
export function setSetting(key, value) {
  run('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, JSON.stringify(value));
}
// Modules added after the first release: roles saved earlier get their default level.
const NEW_MODULES = ['attendance', 'contracts', 'approvals', 'procurement', 'subcontracts'];
export const rolePerms = () => {
  const saved = getSetting('roles') || {};
  const out = { ...DEFAULT_ROLES, ...saved };
  // Roles saved before a module existed get that module's default level.
  for (const [k, v] of Object.entries(saved)) if (DEFAULT_ROLES[k]) for (const m of NEW_MODULES) if (!(m in v) && DEFAULT_ROLES[k][m]) out[k] = { ...out[k], [m]: DEFAULT_ROLES[k][m] };
  return out;
};

// First run: create the admin account from env (or defaults shown in the README).
if (!get('SELECT id FROM users LIMIT 1')) {
  const email = process.env.ADMIN_EMAIL || 'admin@company.local';
  const pass = process.env.ADMIN_PASSWORD || 'admin123';
  run('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)', 'مدير النظام', email, bcrypt.hashSync(pass, 10), 'admin');
  if (!getSetting('company')) setSetting('company', { name: 'شركة المقاولات', currency: 'IQD', address: '', phone: '', email: '', footer: '', color: '#f26b1d' });
  console.log(`\n  Admin account created: ${email} / ${pass}  (change the password after first login)\n`);
}

export function audit(userId, action, entity, entityId, detail) {
  run('INSERT INTO audit_log(user_id,action,entity,entity_id,detail) VALUES(?,?,?,?,?)', userId ?? null, action, entity, entityId ?? null, detail ? String(detail).slice(0, 500) : null);
}

// Editable lists (equipment categories, company locations). Admins change them in Settings.
export const DEFAULT_LISTS = {
  equipment_categories: ['رافعة برجية', 'كرين متحرك', 'شفل', 'حفارة', 'قلاب', 'حادلة', 'كريدر', 'خباطة كونكريت', 'مضخة كونكريت', 'مولدة', 'رافعة شوكية', 'لفت', 'رافعة أشخاص', 'تريلة', 'سيارة'],
  locations: ['مقر الشركة', 'ساحة الآليات', 'المخزن'],
};
export const getLists = () => ({ ...DEFAULT_LISTS, ...(getSetting('lists') || {}) });
