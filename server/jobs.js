// Background checks, run once a day (and shortly after start): service due, documents expiring, abnormal fuel,
// overdue client payments, low stock. Each item notifies once (job_log remembers what was already sent).
import { all, get, run, getSetting, setSetting, rolePerms } from './db.js';
import { todayStr } from './calc.js';
import { notify } from './notify.js';
import { lowStock } from './routes/procurement.js';
import { expiringDocs } from './routes/documents.js';
import { allWarnings, warnText } from './warnings.js';
import { weeklySettings, sendWeekly } from './weekly.js';
import { postRent } from './routes/extras.js';

const usersWith = (mod, level = 'w') => {
  const roles = Object.entries(rolePerms()).filter(([, p]) => p[mod] === 'w' || (level === 'r' && p[mod] === 'r')).map(([k]) => k);
  return roles.length ? all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map((u) => u.id) : [];
};
// Returns only the items not yet notified under this key, and remembers them.
const fresh = (prefix, items, keyOf) => items.filter((x) => {
  const k = `${prefix}:${keyOf(x)}`;
  if (get('SELECT key FROM job_log WHERE key = ?', k)) return false;
  run('INSERT INTO job_log(key, date) VALUES(?, ?)', k, todayStr());
  return true;
});
const list = (rows, fmt, max = 12) => rows.slice(0, max).map(fmt).join('\n') + (rows.length > max ? `\n… +${rows.length - max}` : '');

export function runDailyChecks({ force = false } = {}) {
  const today = todayStr();
  if (!force && getSetting('jobs_last') === today) return null;
  setSetting('jobs_last', today);
  const out = {};
  const soon = new Date(Date.now() + 3 * 864e5).toISOString().slice(0, 10);

  // 1. Maintenance due by date or by hour meter.
  const svc = all('SELECT id, code, name, next_service_date, next_service_hours, meter_hours FROM equipment WHERE status != ?', 'sold')
    .filter((e) => (e.next_service_date && e.next_service_date <= soon) || (e.next_service_hours && e.meter_hours >= e.next_service_hours - 25));
  const svcNew = fresh('svc', svc, (e) => `${e.id}:${e.next_service_date || ''}:${e.next_service_hours || ''}`);
  if (svcNew.length) notify(usersWith('equipment'), `صيانة دورية مستحقة (${svcNew.length})`, list(svcNew, (e) => `${e.code} ${e.name}: ${e.next_service_date || ''}${e.next_service_hours ? ` / ${e.meter_hours} من ${e.next_service_hours} ساعة` : ''}`), 'equipment');
  out.service = svcNew.length;

  // 2. Documents expiring within 30 days (again at 7 days and when expired).
  const docs = expiringDocs(null, 30);
  const bucket = (d) => (d.expiry_date < today ? 'x' : d.expiry_date <= new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10) ? '7' : '30');
  const docNew = fresh('doc', docs, (d) => `${d.id}:${d.expiry_date}:${bucket(d)}`);
  const byMod = { equipment: 'equipment', employee: 'payroll', project: 'projects', company: 'settings' };
  for (const [type, mod] of Object.entries(byMod)) {
    const ds = docNew.filter((d) => d.owner_type === type);
    if (!ds.length) continue;
    let ids = usersWith(mod);
    if (type === 'project') ids = [...ids, ...ds.map((d) => get('SELECT manager_id FROM projects WHERE id = ?', d.owner_id)?.manager_id)];
    notify(ids, `وثائق تنتهي قريبًا (${ds.length})`, list(ds, (d) => `${d.title || d.kind}${d.owner_name ? ' - ' + d.owner_name : ''}: ${d.expiry_date}${d.expiry_status === 'expired' ? ' (منتهية)' : ''}`), 'documents');
  }
  out.documents = docNew.length;

  // 3. Abnormal fuel fills from the last week.
  const fuel = all("SELECT f.id, f.date, f.liters, f.rate, f.flag, e.code, e.name FROM fuel_logs f JOIN equipment e ON e.id = f.equipment_id WHERE f.flag IS NOT NULL AND f.date >= date('now','-7 days')");
  const fuelNew = fresh('fuel', fuel, (f) => f.id);
  if (fuelNew.length) notify(usersWith('equipment'), `استهلاك وقود غير طبيعي (${fuelNew.length})`, list(fuelNew, (f) => `${f.code} ${f.name}: ${f.date} - ${f.liters} لتر${f.rate ? ` (${Math.round(f.rate * 10) / 10} لتر/ساعة)` : ' بدون تقدم بعداد الساعات'}`), 'equipment/fuel');
  out.fuel = fuelNew.length;

  // 4. Client payments past due.
  const claims = all(`SELECT c.id, c.number, c.due_date, p.name project_name, (COALESCE(c.approved_amount, c.net) - (SELECT COALESCE(SUM(amount),0) FROM claim_payments WHERE claim_id = c.id)) bal
    FROM claims c JOIN projects p ON p.id = c.project_id WHERE c.status IN ('submitted','approved','partial') AND c.due_date < ?`, today).filter((c) => c.bal > 0);
  const clNew = fresh('claim', claims, (c) => c.id);
  if (clNew.length) notify(usersWith('contracts'), `مستخلصات متأخرة الدفع (${clNew.length})`, list(clNew, (c) => `${c.project_name} - المستخلص ${c.number}: مستحق ${c.due_date}`), 'claims');
  out.claims = clNew.length;

  // 5. Low stock.
  const low = lowStock(null);
  const lowNew = fresh('low', low, (x) => `${x.item_id}:${x.site}:${today.slice(0, 7)}`);
  if (lowNew.length) notify(usersWith('procurement'), `مواد تحت الحد الأدنى (${lowNew.length})`, list(lowNew, (x) => `${x.name} - ${x.site_name}: ${x.qty} من ${x.min_qty} ${x.unit || ''}`), 'procurement/stock');
  out.low_stock = lowNew.length;

  // 6. Early warnings (behind schedule, over budget). The same warning repeats at most once a week, or when it turns critical.
  const wk = Math.floor(Date.parse(today) / (7 * 864e5));
  const ws = allWarnings((p) => p.status === 'active');
  const wa = weeklySettings().whatsapp;
  let warnCount = 0;
  for (const p of ws) {
    run('INSERT OR REPLACE INTO progress_snapshots(project_id, date, planned, actual, cost) VALUES(?,?,?,?,?)', p.id, today, p.planned, p.actual, p.cost);
    const nw = fresh('warn', p.warnings, (w) => `${p.id}:${w.type}:${w.level}:${wk}`);
    if (!nw.length) continue;
    warnCount += nw.length;
    const crit = nw.some((w) => w.level === 'crit');
    notify([p.manager_id, ...usersWith('projects')], `${crit ? 'إنذار' : 'تنبيه'}: ${p.name}`, nw.map((w) => '- ' + warnText(w)).join('\n'), `projects/${p.id}`, { email: true, whatsapp: wa && crit });
  }
  out.warnings = warnCount;

  // 7. Rent of hired machines, one ledger entry per month.
  out.rent = postRent();

  // Housekeeping: forget keys older than a year.
  run("DELETE FROM job_log WHERE date < date('now','-365 days')");
  run("DELETE FROM client_ops WHERE created_at < datetime('now','-60 days')");
  run("DELETE FROM progress_snapshots WHERE date < date('now','-400 days')");
  return out;
}

// The weekly report goes out on the chosen weekday, at or after the chosen hour (server local time), once.
export async function weeklyTick(now = new Date()) {
  const s = weeklySettings();
  if (!s.enabled || now.getDay() !== Number(s.day) || now.getHours() < Number(s.hour)) return null;
  const today = todayStr(), k = `weekly:${today}`;
  if (get('SELECT key FROM job_log WHERE key = ?', k)) return null;
  run('INSERT INTO job_log(key, date) VALUES(?, ?)', k, today);
  return sendWeekly(today, s);
}

export function startJobs() {
  const tick = async () => {
    try { runDailyChecks(); } catch (e) { console.error('daily checks failed:', e.message); }
    try { await weeklyTick(); } catch (e) { console.error('weekly report failed:', e.message); }
  };
  setTimeout(tick, 15_000);
  setInterval(tick, 60 * 60 * 1000);
}
