// Weekly management report: progress, money, site activity, warnings, claims, fleet, stock and documents
// for the last 7 days. Shown in the app, and sent automatically by email (HTML) and WhatsApp (short text).
import { all, get, getSetting, rolePerms } from './db.js';
import { todayStr } from './calc.js';
import { allWarnings, warnText } from './warnings.js';
import { lowStock } from './routes/procurement.js';
import { expiringDocs } from './routes/documents.js';
import { notify, sendMail, sendWhatsApp, emailEnabled, whatsappEnabled } from './notify.js';

export const WEEKLY_DEFAULTS = { enabled: true, day: 4, hour: 16, roles: ['admin', 'manager'], email: true, whatsapp: true };
export const weeklySettings = () => ({ ...WEEKLY_DEFAULTS, ...(getSetting('weekly_report') || {}) });
const addDays = (d, n) => new Date(Date.parse(d) + n * 864e5).toISOString().slice(0, 10);

export function buildWeekly(to = todayStr(), canSee = () => true) {
  const from = addDays(to, -6), prev = addDays(from, -1);
  const money = (pid) => get(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) income, COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) expense
    FROM transactions WHERE date BETWEEN ? AND ?${pid ? ' AND project_id = ?' : ''}`, from, to, ...(pid ? [pid] : []));
  const projects = allWarnings((p) => p.status === 'active' && canSee(p.id)).map((p) => {
    const snap = get('SELECT actual, planned FROM progress_snapshots WHERE project_id = ? AND date <= ? ORDER BY date DESC LIMIT 1', p.id, prev);
    const rs = get('SELECT COUNT(*) n, COUNT(DISTINCT date) d, COALESCE(SUM(manpower),0) mp, SUM(CASE WHEN issues IS NOT NULL AND issues != \'\' THEN 1 ELSE 0 END) iss FROM daily_reports WHERE project_id = ? AND date BETWEEN ? AND ?', p.id, from, to);
    return { id: p.id, name: p.name, code: p.code, planned: p.planned, actual: p.actual, delta: snap ? p.actual - snap.actual : null, spi: p.spi, cpi: p.cpi,
      budget_total: p.budget_total, cost: p.cost, level: p.level, warnings: p.warnings, forecast: p.forecast, ...money(p.id),
      reports: rs.n, report_days: rs.d, manpower: rs.mp, issues: rs.iss || 0 };
  });
  const total = money(null);
  const claims = {
    submitted: all("SELECT c.number, c.net, p.name project FROM claims c JOIN projects p ON p.id = c.project_id WHERE c.submitted_date BETWEEN ? AND ?", from, to),
    received: get('SELECT COALESCE(SUM(amount),0) s, COUNT(*) n FROM claim_payments WHERE date BETWEEN ? AND ?', from, to),
    overdue: all(`SELECT c.number, c.due_date, p.name project, (COALESCE(c.approved_amount, c.net) - (SELECT COALESCE(SUM(amount),0) FROM claim_payments WHERE claim_id = c.id)) bal
      FROM claims c JOIN projects p ON p.id = c.project_id WHERE c.status IN ('submitted','approved','partial') AND c.due_date < ?`, to).filter((c) => c.bal > 0),
  };
  const fleet = {
    status: all('SELECT status, COUNT(*) n FROM equipment GROUP BY status'),
    maint: get("SELECT COUNT(*) n, COALESCE(SUM(cost),0) cost, COALESCE(SUM(downtime_days),0) down FROM maintenance WHERE date BETWEEN ? AND ?", from, to),
    fuel: get('SELECT COALESCE(SUM(liters),0) l, COALESCE(SUM(amount),0) cost, SUM(CASE WHEN flag IS NOT NULL THEN 1 ELSE 0 END) abnormal FROM fuel_logs WHERE date BETWEEN ? AND ?', from, to),
    broken: all("SELECT code, name FROM equipment WHERE status = 'broken'"),
  };
  const pending = get("SELECT (SELECT COUNT(*) FROM expense_requests WHERE status='pending') + (SELECT COUNT(*) FROM purchase_requests WHERE status='pending') + (SELECT COUNT(*) FROM leaves WHERE status='pending') n").n;
  const att = get('SELECT COUNT(*) n, COUNT(DISTINCT employee_id) e FROM attendance WHERE date BETWEEN ? AND ?', from, to);
  return { from, to, projects, total, claims, fleet, pending, attendance: att, low_stock: lowStock(null).length, docs: expiringDocs(null, 30),
    company: getSetting('company', {}) };
}

const N = (x) => Math.round(Number(x) || 0).toLocaleString('en-US');
const P = (x) => `${(Math.round((Number(x) || 0) * 10) / 10).toLocaleString('en-US')}%`;
const E = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

const L = {
  title: ['التقرير الأسبوعي', 'Weekly report'], period: ['الفترة', 'Period'], summary: ['الملخص', 'Summary'],
  income: ['الإيرادات', 'Income'], expense: ['المصروفات', 'Expenses'], net: ['الصافي', 'Net'], projects: ['المشاريع', 'Projects'],
  project: ['المشروع', 'Project'], actual: ['الفعلي', 'Actual'], planned: ['المخطط', 'Planned'], week: ['هذا الأسبوع', 'This week'],
  reports: ['تقارير يومية', 'Daily reports'], warnings: ['الإنذارات المبكرة', 'Early warnings'], none: ['لا توجد', 'None'],
  claims: ['المستخلصات', 'Claims'], submitted: ['مقدمة هذا الأسبوع', 'Submitted this week'], received: ['المقبوض', 'Received'],
  overdue: ['متأخرة الدفع', 'Overdue'], fleet: ['الآليات', 'Fleet'], maint: ['صيانة', 'Maintenance'], fuel: ['وقود', 'Fuel'],
  broken: ['عاطلة', 'Broken'], abnormal: ['تعبئة غير طبيعية', 'Abnormal fills'], other: ['أخرى', 'Other'],
  pending: ['طلبات بانتظار الموافقة', 'Pending approvals'], low: ['مواد تحت الحد الأدنى', 'Items below minimum'],
  docs: ['وثائق تنتهي خلال 30 يوم', 'Documents expiring in 30 days'], att: ['تسجيلات حضور', 'Check-ins'], ok: ['ضمن المسار', 'On track'],
  manpower: ['عمالة', 'Manpower'], issues: ['مشاكل موقع', 'Site issues'], days: ['يوم', 'days'], litres: ['لتر', 'L'], spent: ['المصروف', 'Spent'],
};

export function weeklyText(d, lang = 'ar', short = false) {
  const l = (k) => L[k][lang === 'en' ? 1 : 0];
  const lines = [`${l('title')} ${d.from} ← ${d.to}`, '',
    `${l('income')}: ${N(d.total.income)} | ${l('expense')}: ${N(d.total.expense)} | ${l('net')}: ${N(d.total.income - d.total.expense)}`, ''];
  for (const p of d.projects) {
    const flag = p.level === 'crit' ? '🔴' : p.level === 'warn' ? '🟠' : '🟢';
    lines.push(`${flag} ${p.name}: ${l('actual')} ${P(p.actual)} / ${l('planned')} ${P(p.planned)}${p.delta != null ? ` (+${P(p.delta)})` : ''}`);
    if (!short) for (const w of p.warnings) lines.push(`   - ${warnText(w, lang)}`);
  }
  lines.push('');
  if (d.claims.received.s) lines.push(`${l('received')}: ${N(d.claims.received.s)}`);
  if (d.claims.overdue.length) lines.push(`${l('overdue')}: ${d.claims.overdue.length} (${N(d.claims.overdue.reduce((a, c) => a + c.bal, 0))})`);
  if (d.fleet.broken.length) lines.push(`${l('broken')}: ${d.fleet.broken.map((e) => e.code).join(', ')}`);
  if (d.pending) lines.push(`${l('pending')}: ${d.pending}`);
  if (d.low_stock) lines.push(`${l('low')}: ${d.low_stock}`);
  if (d.docs.length) lines.push(`${l('docs')}: ${d.docs.length}`);
  return lines.join('\n');
}

export function weeklyHtml(d, lang = 'ar') {
  const en = lang === 'en', l = (k) => L[k][en ? 1 : 0], c = d.company.color || '#f26b1d', dir = en ? 'ltr' : 'rtl', al = en ? 'left' : 'right';
  const th = (s) => `<th style="background:#f3f4f6;padding:8px;text-align:${al};font-size:12px;color:#555;border-bottom:1px solid #e5e7eb">${s}</th>`;
  const td = (s, x = '') => `<td style="padding:8px;border-bottom:1px solid #eee;font-size:13px;${x}">${s}</td>`;
  const box = (k, v, col = '#111') => `<td style="padding:10px;background:#f9fafb;border-radius:8px;text-align:center"><div style="font-size:12px;color:#666">${k}</div><div style="font-size:18px;font-weight:bold;color:${col}">${v}</div></td>`;
  const dot = (lv) => `<span style="display:inline-block;width:10px;height:10px;border-radius:50%;background:${lv === 'crit' ? '#dc2626' : lv === 'warn' ? '#f59e0b' : '#16a34a'}"></span>`;
  const h2 = (s) => `<h2 style="font-size:16px;margin:22px 0 8px;color:${c}">${s}</h2>`;
  const warned = d.projects.filter((p) => p.warnings.length);
  const st = Object.fromEntries(d.fleet.status.map((x) => [x.status, x.n]));
  return `<div dir="${dir}" style="font-family:Tahoma,Arial,sans-serif;max-width:760px;margin:auto;color:#111">
  <div style="border-bottom:3px solid ${c};padding-bottom:10px;margin-bottom:14px">
    <div style="font-size:20px;font-weight:bold">${E(en ? d.company.name_en || d.company.name : d.company.name)}</div>
    <div style="font-size:15px;color:#444">${l('title')} · ${l('period')}: ${d.from} – ${d.to}</div></div>
  <table style="width:100%;border-spacing:8px 0"><tr>${box(l('income'), N(d.total.income), '#16a34a')}${box(l('expense'), N(d.total.expense), '#dc2626')}${box(l('net'), N(d.total.income - d.total.expense), d.total.income >= d.total.expense ? '#16a34a' : '#dc2626')}${box(l('pending'), d.pending)}</tr></table>
  ${h2(l('projects'))}
  <table style="width:100%;border-collapse:collapse"><tr>${th('')}${th(l('project'))}${th(l('actual'))}${th(l('planned'))}${th(l('week'))}${th(l('spent'))}${th(l('reports'))}${th(l('issues'))}</tr>
  ${d.projects.map((p) => `<tr>${td(dot(p.level))}${td(`<b>${E(p.name)}</b>`)}${td(P(p.actual))}${td(P(p.planned))}${td(p.delta == null ? '—' : '+' + P(p.delta))}${td(N(p.expense))}${td(`${p.reports} (${p.report_days}/7)`, p.report_days < 5 ? 'color:#b45309' : '')}${td(p.issues || '—')}</tr>`).join('')}</table>
  ${h2(l('warnings'))}
  ${warned.length ? warned.map((p) => `<div style="margin-bottom:10px;padding:10px;border-${en ? 'left' : 'right'}:4px solid ${p.level === 'crit' ? '#dc2626' : '#f59e0b'};background:#fffbeb"><b>${E(p.name)}</b><ul style="margin:6px 0 0;padding-${en ? 'left' : 'right'}:18px">${p.warnings.map((w) => `<li style="font-size:13px">${E(warnText(w, lang))}</li>`).join('')}</ul></div>`).join('') : `<p style="color:#16a34a">${l('ok')}</p>`}
  ${h2(l('claims'))}
  <table style="width:100%;border-collapse:collapse"><tr>${td(l('submitted'))}${td(d.claims.submitted.length ? d.claims.submitted.map((x) => `${E(x.project)} #${x.number} (${N(x.net)})`).join('<br>') : '—')}</tr>
  <tr>${td(l('received'))}${td(N(d.claims.received.s))}</tr>
  <tr>${td(l('overdue'))}${td(d.claims.overdue.length ? d.claims.overdue.map((x) => `${E(x.project)} #${x.number}: ${N(x.bal)} (${x.due_date})`).join('<br>') : '—', d.claims.overdue.length ? 'color:#dc2626' : '')}</tr></table>
  ${h2(l('fleet'))}
  <table style="width:100%;border-collapse:collapse">
  <tr>${td(l('maint'))}${td(`${d.fleet.maint.n} · ${N(d.fleet.maint.cost)} · ${d.fleet.maint.down} ${l('days')}`)}</tr>
  <tr>${td(l('fuel'))}${td(`${N(d.fleet.fuel.l)} ${l('litres')} · ${N(d.fleet.fuel.cost)}${d.fleet.fuel.abnormal ? ` · <b style="color:#dc2626">${l('abnormal')}: ${d.fleet.fuel.abnormal}</b>` : ''}`)}</tr>
  <tr>${td(l('broken'))}${td(d.fleet.broken.length ? d.fleet.broken.map((e) => `${E(e.code)} ${E(e.name)}`).join('، ') : (st.broken || '—'), d.fleet.broken.length ? 'color:#dc2626' : '')}</tr></table>
  ${h2(l('other'))}
  <table style="width:100%;border-collapse:collapse">
  <tr>${td(l('att'))}${td(N(d.attendance.n))}</tr>
  <tr>${td(l('low'))}${td(d.low_stock || '—')}</tr>
  <tr>${td(l('docs'))}${td(d.docs.length ? d.docs.slice(0, 10).map((x) => `${E(x.title || x.kind)}${x.owner_name ? ' - ' + E(x.owner_name) : ''}: ${x.expiry_date}`).join('<br>') : '—')}</tr></table>
  <p style="font-size:11px;color:#888;margin-top:20px">${E(d.company.footer || '')}</p>
  <p style="font-size:10px;color:#aaa;text-align:center;direction:ltr">Firmus ERP</p></div>`;
}

export const weeklyRecipients = (s = weeklySettings()) => {
  const roles = (s.roles || []).filter((r) => rolePerms()[r]);
  const byRole = roles.length ? all(`SELECT id FROM users WHERE active = 1 AND role IN (${roles.map(() => '?').join(',')})`, ...roles).map((u) => u.id) : [];
  return [...new Set([...byRole, ...(s.user_ids || []).map(Number)])];
};

// Sends the report to the recipients. Returns what was sent.
export async function sendWeekly(to = todayStr(), s = weeklySettings()) {
  const ids = weeklyRecipients(s);
  if (!ids.length) return { sent: 0, email: 0, whatsapp: 0 };
  const d = buildWeekly(to);
  const users = all(`SELECT id, email, phone, lang FROM users WHERE active = 1 AND id IN (${ids.map(() => '?').join(',')})`, ...ids);
  notify(users.map((u) => u.id), `التقرير الأسبوعي ${d.from} ← ${d.to}`, weeklyText(d, 'ar', true), `weekly/${d.to}`, { email: false });
  let email = 0, whatsapp = 0;
  for (const u of users) {
    const lang = u.lang === 'en' ? 'en' : 'ar';
    if (s.email && emailEnabled() && u.email) { const r = await sendMail(u.email, `${L.title[lang === 'en' ? 1 : 0]} ${d.from} – ${d.to}`, weeklyText(d, lang), weeklyHtml(d, lang)); if (r.ok) email++; }
    if (s.whatsapp && whatsappEnabled() && u.phone) { const r = await sendWhatsApp(u.phone, `${L.title[lang === 'en' ? 1 : 0]} ${d.from} – ${d.to}`, weeklyText(d, lang, true)); if (r.ok) whatsapp++; }
  }
  return { sent: users.length, email, whatsapp, from: d.from, to: d.to };
}
