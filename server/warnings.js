// Early warnings: a project falling behind its schedule or heading over its budget.
// Thresholds are editable in the settings (warn_settings).
import { all, get, getSetting } from './db.js';
import { projectCalc, todayStr } from './calc.js';

export const WARN_DEFAULTS = { behind_pts: 10, spi_min: 0.9, cpi_min: 0.9, budget_pct: 100, forecast_days: 14 };
export const warnSettings = () => ({ ...WARN_DEFAULTS, ...(getSetting('warn_settings') || {}) });

const days = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

// Returns { level: 'ok'|'warn'|'crit', warnings: [{type, level, value, ...}], items: [late or over-budget WBS items], forecast }
export function projectWarnings(pid, calc = null, s = warnSettings()) {
  const c = calc || projectCalc(pid);
  if (!c) return null;
  const p = c.project, T = c.total, today = todayStr(), out = [];
  const add = (type, level, value, extra = {}) => out.push({ type, level, value, ...extra });
  const gap = T.planned - T.actual;
  if (p.status === 'active' && T.actual < 100) {
    if (gap > s.behind_pts) add('behind', gap > 2 * s.behind_pts ? 'crit' : 'warn', Math.round(gap * 10) / 10);
    if (T.spi != null && T.planned >= 5 && T.spi < s.spi_min) add('spi_low', T.spi < s.spi_min - 0.15 ? 'crit' : 'warn', Math.round(T.spi * 100) / 100);
    if (p.end_date && p.end_date < today) add('overdue', 'crit', days(p.end_date, today), { end_date: p.end_date });
  }
  // Forecast finish date: the remaining work at the pace achieved so far (SPI).
  let forecast = null;
  if (p.start_date && p.end_date && T.spi && T.spi > 0 && T.actual < 100 && T.planned > 0) {
    const dur = Math.max(1, days(p.start_date, p.end_date));
    forecast = { end: addDays(p.start_date, Math.round(dur / T.spi)) };
    forecast.late_days = days(p.end_date, forecast.end);
    if (p.status === 'active' && forecast.late_days > s.forecast_days && !out.some((w) => w.type === 'overdue'))
      add('forecast_late', forecast.late_days > 3 * s.forecast_days ? 'crit' : 'warn', forecast.late_days, { forecast_end: forecast.end });
  }
  // Cost: spending faster than the work earned (CPI), total spend already above the budget, and the forecast at completion.
  if (T.cpi != null && T.cost > 0 && T.ev > 0 && T.cpi < s.cpi_min && p.status !== 'completed')
    add('cpi_low', T.cpi < s.cpi_min - 0.15 ? 'crit' : 'warn', Math.round(T.cpi * 100) / 100);
  if (T.budget_total > 0 && T.cost > T.budget_total * s.budget_pct / 100)
    add('over_budget', 'crit', Math.round((T.cost / T.budget_total) * 1000) / 10);
  if (T.budget_total > 0 && T.cpi && T.cpi > 0) {
    const eac = T.budget_total / T.cpi;
    (forecast ||= {}).eac = eac;
    if (eac > T.budget_total * 1.05 && !out.some((w) => w.type === 'over_budget') && T.actual >= 10) add('eac_over', eac > T.budget_total * 1.15 ? 'crit' : 'warn', Math.round(eac), { budget: T.budget_total });
    const contract = T.contract_adjusted || 0;
    if (contract > 0 && eac > contract) add('loss_risk', 'crit', Math.round(eac - contract));
  }
  const items = c.items.filter((x) => x.leaf && ((p.status === 'active' && x.planned - x.actual > s.behind_pts) || (x.budget_total > 0 && x.cost > x.budget_total * s.budget_pct / 100)))
    .map((x) => ({ id: x.id, code: x.code, name: x.name, planned: x.planned, actual: x.actual, budget: x.budget_total, cost: x.cost, behind: x.planned - x.actual > s.behind_pts, over: x.budget_total > 0 && x.cost > x.budget_total * s.budget_pct / 100 }))
    .sort((a, b) => (b.planned - b.actual) - (a.planned - a.actual)).slice(0, 10);
  const level = out.some((w) => w.level === 'crit') ? 'crit' : out.length ? 'warn' : 'ok';
  return { level, warnings: out, items, forecast };
}

// All projects that are running (or planned/on hold), with their warnings.
export function allWarnings(filter = () => true) {
  const s = warnSettings();
  return all("SELECT id, name, code, status, manager_id, end_date FROM projects WHERE status IN ('active','on_hold','planning') ORDER BY name")
    .filter(filter).map((p) => {
      const c = projectCalc(p.id);
      const w = projectWarnings(p.id, c, s);
      return { ...p, planned: c.total.planned, actual: c.total.actual, spi: c.total.spi, cpi: c.total.cpi, cost: c.total.cost, budget_total: c.total.budget_total, ...w };
    });
}

// One-line text for a warning (notifications and the weekly report), in Arabic or English.
export function warnText(w, lang = 'ar') {
  const n = (x) => Number(x).toLocaleString('en-US'), en = lang === 'en';
  switch (w.type) {
    case 'behind': return en ? `${w.value} points behind plan` : `متأخر عن المخطط بـ ${w.value} نقطة`;
    case 'spi_low': return en ? `Schedule performance index ${w.value}` : `مؤشر أداء الجدول ${w.value}`;
    case 'overdue': return en ? `Past the end date by ${w.value} days` : `تجاوز تاريخ الانتهاء بـ ${w.value} يوم`;
    case 'forecast_late': return en ? `Forecast to finish ${w.forecast_end} (${w.value} days late)` : `متوقع ينتهي ${w.forecast_end} (تأخير ${w.value} يوم)`;
    case 'cpi_low': return en ? `Cost performance index ${w.value} (spending faster than progress)` : `مؤشر أداء الكلفة ${w.value} (الصرف أسرع من الإنجاز)`;
    case 'over_budget': return en ? `Spent ${w.value}% of the budget` : `الصرف ${w.value}% من الميزانية`;
    case 'eac_over': return en ? `Forecast cost at completion ${n(w.value)} vs budget ${n(w.budget)}` : `الكلفة المتوقعة عند الإنجاز ${n(w.value)} مقابل ميزانية ${n(w.budget)}`;
    case 'loss_risk': return en ? `Loss risk: forecast cost exceeds the contract by ${n(w.value)}` : `خطر خسارة: الكلفة المتوقعة تزيد على قيمة العقد بـ ${n(w.value)}`;
    default: return w.type;
  }
}

export const projectManagerId = (pid) => get('SELECT manager_id FROM projects WHERE id = ?', pid)?.manager_id;
