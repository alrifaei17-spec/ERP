// Dinar and dollar, the monthly summary of all months, the debit/credit statement of each machine with the
// balance carried from month to month, machine partners and hired-machine rent, and Excel exports.
import { Router } from 'express';
import ExcelJS from 'exceljs';
import { all, get, run, tx, audit, getSetting, setSetting } from '../db.js';
import { can, has } from '../auth.js';
import { todayStr } from '../calc.js';
import { h, fail, isDate } from '../util.js';

export const r = Router();

// ---- currencies ----
export const baseCurrency = () => getSetting('company', {})?.currency || 'IQD';
export const fxSettings = () => ({ usd_rate: 1310, ...(getSetting('fx') || {}) });
export const CURRENCIES = ['IQD', 'USD'];
// Fills amount (base currency), orig_amount, currency and fx_rate from what was typed.
export function applyCurrency(d, body) {
  const base = baseCurrency(), cur = CURRENCIES.includes(body.currency) ? body.currency : base;
  const orig = Number(d.amount);
  let rate = 1;
  if (cur !== base) {
    const usd = Number(body.fx_rate) > 0 ? Number(body.fx_rate) : fxSettings().usd_rate;
    rate = base === 'IQD' ? usd : 1 / usd; // IQD base: 1 USD = usd IQD. USD base: 1 IQD = 1/usd USD.
  }
  d.currency = cur; d.orig_amount = orig; d.fx_rate = rate; d.amount = Math.round(orig * rate * 100) / 100;
  return d;
}
r.get('/fx-settings', h(() => ({ ...fxSettings(), base: baseCurrency(), currencies: CURRENCIES })));
r.put('/fx-settings', can('accounting', 'w'), h((req) => {
  const v = Number(req.body.usd_rate);
  if (!(v > 0)) fail(400, 'invalid rate');
  setSetting('fx', { ...fxSettings(), usd_rate: v });
  audit(req.user.id, 'update', 'fx', null, String(v));
  return { ...fxSettings(), base: baseCurrency(), currencies: CURRENCIES };
}));

const months = (from, to) => { const out = []; let [y, m] = from.slice(0, 7).split('-').map(Number); const [ty, tm] = to.slice(0, 7).split('-').map(Number); while (y < ty || (y === ty && m <= tm)) { out.push(`${y}-${String(m).padStart(2, '0')}`); if (++m > 12) { m = 1; y++; } } return out; };
const range = (q) => { const y = todayStr().slice(0, 4); const from = isDate(q.from) ? q.from : `${y}-01-01`, to = isDate(q.to) ? q.to : todayStr(); if (to < from) fail(400, 'invalid range'); return { from, to }; };

// ---- monthly summary: received and spent each month, per currency, with the balance carried forward ----
export function monthlySummary(q) {
  const { from, to } = range(q), base = baseCurrency();
  const w = [], p = [];
  if (q.project_id) { w.push('project_id = ?'); p.push(q.project_id); }
  if (q.equipment_id) { w.push('equipment_id = ?'); p.push(q.equipment_id); }
  const where = w.length ? ' AND ' + w.join(' AND ') : '';
  const cur = `COALESCE(currency, '${base}')`, amt = 'COALESCE(orig_amount, amount)';
  const opening = Object.fromEntries(CURRENCIES.map((c) => [c, 0]));
  for (const x of all(`SELECT ${cur} c, SUM(CASE WHEN kind='income' THEN ${amt} ELSE -${amt} END) b FROM transactions WHERE date < ?${where} GROUP BY c`, from, ...p)) opening[x.c] = x.b;
  const rows = all(`SELECT substr(date,1,7) ym, ${cur} c, SUM(CASE WHEN kind='income' THEN ${amt} ELSE 0 END) inc, SUM(CASE WHEN kind='expense' THEN ${amt} ELSE 0 END) exp,
      SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) inc_base, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) exp_base
    FROM transactions WHERE date BETWEEN ? AND ?${where} GROUP BY ym, c`, from, to, ...p);
  const bal = { ...opening };
  const out = months(from, to).map((ym) => {
    const m = { ym, c: {}, base: { income: 0, expense: 0 } };
    for (const c of CURRENCIES) {
      const x = rows.find((r) => r.ym === ym && r.c === c) || { inc: 0, exp: 0 };
      const open = bal[c];
      bal[c] = open + x.inc - x.exp;
      m.c[c] = { opening: open, income: x.inc, expense: x.exp, net: x.inc - x.exp, closing: bal[c] };
    }
    for (const x of rows.filter((r) => r.ym === ym)) { m.base.income += x.inc_base; m.base.expense += x.exp_base; }
    return m;
  });
  const totals = Object.fromEntries(CURRENCIES.map((c) => [c, { income: out.reduce((a, m) => a + m.c[c].income, 0), expense: out.reduce((a, m) => a + m.c[c].expense, 0), opening: opening[c], closing: bal[c] }]));
  return { from, to, base, currencies: CURRENCIES, opening, months: out, totals };
}
r.get('/monthly-summary', can('accounting'), h((req) => monthlySummary(req.query)));

// ---- machine statement: debit (spent on it), credit (earned by it), running balance, carried month to month ----
// Spare parts taken from the store appear as debit lines too (their value), so the machine carries its full cost.
export function equipmentStatement(eid, q) {
  const e = get('SELECT id, code, name, ownership FROM equipment WHERE id = ?', eid);
  if (!e) fail(404, 'not found');
  const { from, to } = range(q), base = baseCurrency();
  const parts = (cond) => `SELECT m.date, 'parts' src, 'expense' kind, -m.qty * m.unit_cost amount, NULL currency, NULL orig_amount, 'قطع غيار من المخزن' category,
      i.name || ' × ' || (-m.qty) || ' - ' || m.site_name description, NULL party, mt.id ref
    FROM stock_moves m JOIN maintenance mt ON mt.id = m.ref_id AND m.ref_type = 'maintenance' JOIN items i ON i.id = m.item_id WHERE mt.equipment_id = ? AND ${cond}`;
  const txs = (cond) => `SELECT date, COALESCE(source,'manual') src, kind, amount, currency, orig_amount, category, description, party, id ref FROM transactions WHERE equipment_id = ? AND ${cond}`;
  const ob = get(`SELECT COALESCE(SUM(CASE WHEN kind='income' THEN amount ELSE -amount END),0) b FROM (${txs('date < ?')} UNION ALL ${parts('m.date < ?')})`, e.id, from, e.id, from).b;
  const lines = all(`SELECT * FROM (${txs('date BETWEEN ? AND ?')} UNION ALL ${parts('m.date BETWEEN ? AND ?')}) ORDER BY date, ref`, e.id, from, to, e.id, from, to);
  let bal = ob;
  const out = months(from, to).map((ym) => {
    const ls = lines.filter((l) => l.date.startsWith(ym));
    const open = bal;
    for (const l of ls) { l.debit = l.kind === 'expense' ? l.amount : 0; l.credit = l.kind === 'income' ? l.amount : 0; bal += l.credit - l.debit; l.balance = bal; if (l.currency && l.currency !== base) l.orig = `${l.orig_amount} ${l.currency}`; }
    return { ym, opening: open, debit: ls.reduce((a, l) => a + l.debit, 0), credit: ls.reduce((a, l) => a + l.credit, 0), closing: bal, lines: ls };
  });
  return { equipment: e, from, to, base, opening: ob, months: out, debit: out.reduce((a, m) => a + m.debit, 0), credit: out.reduce((a, m) => a + m.credit, 0), closing: bal };
}
r.get('/equipment/:id/statement', can('equipment'), h((req) => equipmentStatement(req.params.id, req.query)));

// Debit, credit and balance of every machine for a period (with the balance brought forward).
export function equipmentBalances(q) {
  const { from, to } = range(q);
  const only = q.ids ? new Set(String(q.ids).split(',').map(Number)) : null; // machines ticked on the page
  return { from, to, rows: all("SELECT id FROM equipment WHERE status != 'sold' OR id IN (SELECT equipment_id FROM transactions WHERE date >= ?) ORDER BY code", from).filter(({ id }) => !only || only.has(id)).map(({ id }) => {
    const s = equipmentStatement(id, { from, to });
    return { id, code: s.equipment.code, name: s.equipment.name, ownership: s.equipment.ownership, opening: s.opening, debit: s.debit, credit: s.credit, closing: s.closing };
  }) };
}
r.get('/equipment-balances', can('equipment'), h((req) => equipmentBalances(req.query)));

// ---- partners: shares of a machine; work and profit split by share ----
r.put('/equipment/:id/partners', can('equipment', 'w'), h((req) => {
  const e = get('SELECT id FROM equipment WHERE id = ?', req.params.id);
  if (!e) fail(404, 'not found');
  const list = (Array.isArray(req.body.partners) ? req.body.partners : []).filter((p) => String(p.name || '').trim() && Number(p.share_pct) > 0);
  if (list.reduce((a, p) => a + Number(p.share_pct), 0) > 100 + 1e-9) fail(400, 'shares_over_100');
  tx(() => {
    run('DELETE FROM equipment_partners WHERE equipment_id = ?', e.id);
    for (const p of list) run('INSERT INTO equipment_partners(equipment_id,name,share_pct,phone,notes) VALUES(?,?,?,?,?)', e.id, String(p.name).trim(), Number(p.share_pct), p.phone || null, p.notes || null);
  });
  audit(req.user.id, 'update', 'equipment_partners', e.id);
  return all('SELECT * FROM equipment_partners WHERE equipment_id = ? ORDER BY id', e.id);
}));
export function partnersReport(eid, q) {
  const s = equipmentStatement(eid, q);
  const partners = all('SELECT * FROM equipment_partners WHERE equipment_id = ? ORDER BY id', eid);
  const meter = get('SELECT MIN(meter_hours) a, MAX(meter_hours) b FROM fuel_logs WHERE equipment_id = ? AND date BETWEEN ? AND ? AND meter_hours > 0', eid, s.from, s.to);
  const hours = meter?.b && meter?.a ? meter.b - meter.a : 0;
  const days = get(`SELECT COUNT(DISTINCT date) n FROM (SELECT date FROM fuel_logs WHERE equipment_id = ? AND date BETWEEN ? AND ? UNION SELECT date FROM transactions WHERE equipment_id = ? AND kind = 'income' AND date BETWEEN ? AND ?)`, eid, s.from, s.to, eid, s.from, s.to).n;
  const income = s.credit, expense = s.debit, profit = income - expense;
  const company = Math.max(0, 100 - partners.reduce((a, p) => a + p.share_pct, 0));
  const share = (pct) => ({ income: income * pct / 100, expense: expense * pct / 100, profit: profit * pct / 100, hours: hours * pct / 100 });
  return { from: s.from, to: s.to, income, expense, profit, hours, days, company_pct: company, company: share(company),
    partners: partners.map((p) => ({ ...p, ...share(p.share_pct) })) };
}
r.get('/equipment/:id/partners-report', can('equipment'), h((req) => partnersReport(req.params.id, req.query)));

// ---- hired machines: the rent is posted to the ledger once a month (daily rent: × days in that month) ----
export function postRent(today = todayStr()) {
  let n = 0;
  for (const e of all("SELECT * FROM equipment WHERE ownership = 'rented' AND rent_amount > 0 AND rent_start IS NOT NULL")) {
    const end = e.rent_end && e.rent_end < today ? e.rent_end : today;
    for (const ym of months(e.rent_start, end)) {
      const key = `rent:${e.id}:${ym}`;
      if (get('SELECT key FROM job_log WHERE key = ?', key)) continue;
      const [y, m] = ym.split('-').map(Number), dim = new Date(y, m, 0).getDate();
      const first = Math.max(1, e.rent_start.startsWith(ym) ? Number(e.rent_start.slice(8, 10)) : 1);
      const last = e.rent_end && e.rent_end.startsWith(ym) ? Number(e.rent_end.slice(8, 10)) : dim;
      const daysUsed = Math.max(0, last - first + 1);
      const amount = e.rent_period === 'day' ? e.rent_amount * daysUsed : e.rent_amount * (daysUsed / dim);
      run('INSERT INTO job_log(key, date) VALUES(?, ?)', key, today);
      if (amount <= 0) continue;
      run(`INSERT INTO transactions(kind,date,amount,currency,orig_amount,fx_rate,category,description,party,reference,equipment_id,project_id,source) VALUES('expense',?,?,?,?,1,?,?,?,?,?,?,'rent')`,
        `${ym}-${String(first).padStart(2, '0')}`, Math.round(amount), baseCurrency(), Math.round(amount), 'إيجار آليات مستأجرة', `إيجار ${e.code} ${e.name} - ${ym}${daysUsed < dim && e.rent_period !== 'day' ? ` (${daysUsed} يوم)` : ''}`, e.rent_party || null, ym, e.id, e.current_project_id || null);
      n++;
    }
  }
  return n;
}
r.post('/equipment/:id/post-rent', can('equipment', 'w'), h(() => ({ posted: postRent() })));

// ---- Excel exports ----
async function sendXlsx(res, filename, sheets, rtl = true) {
  const wb = new ExcelJS.Workbook();
  wb.creator = getSetting('company', {})?.name || 'Firmus ERP';
  for (const sh of sheets) {
    const ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ rightToLeft: rtl, state: 'frozen', ySplit: sh.title ? 2 : 1 }] });
    if (sh.title) { ws.addRow([sh.title]).font = { bold: true, size: 13 }; ws.mergeCells(1, 1, 1, sh.columns.length); }
    const hr = ws.addRow(sh.columns.map((c) => c.header));
    hr.font = { bold: true }; hr.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF3F8' } }; c.border = { bottom: { style: 'thin' } }; });
    sh.columns.forEach((c, i) => { ws.getColumn(i + 1).width = c.width || 16; if (c.money) ws.getColumn(i + 1).numFmt = '#,##0'; });
    for (const row of sh.rows) { const x = ws.addRow(sh.columns.map((c) => (typeof c.v === 'function' ? c.v(row) : row[c.v]) ?? '')); if (row._bold) x.font = { bold: true }; }
  }
  res.set({ 'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}` });
  await wb.xlsx.write(res);
  res.end();
}
const T = (lang, ar, en) => (lang === 'en' ? en : ar);

r.get('/export/:kind', h(async (req, res) => {
  const q = req.query, lang = q.lang === 'en' ? 'en' : 'ar', L = (a, e) => T(lang, a, e), rtl = lang !== 'en', u = req.user;
  const need = (mod) => { if (!has(u, mod)) fail(403, 'forbidden'); };
  const stamp = todayStr();
  switch (req.params.kind) {
    case 'maintenance': {
      need('equipment');
      const w = [], p = [];
      if (q.equipment_id) { w.push('m.equipment_id = ?'); p.push(q.equipment_id); }
      if (isDate(q.from)) { w.push('m.date >= ?'); p.push(q.from); }
      if (isDate(q.to)) { w.push('m.date <= ?'); p.push(q.to); }
      const rows = all(`SELECT m.*, e.code, e.name eq_name FROM maintenance m JOIN equipment e ON e.id = m.equipment_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY m.date DESC, m.id DESC`, ...p);
      const TY = { preventive: L('وقائية', 'Preventive'), corrective: L('تصليح', 'Repair'), inspection: L('فحص', 'Inspection') };
      return sendXlsx(res, `${L('سجل الصيانة', 'maintenance')}-${stamp}.xlsx`, [{ name: L('سجل الصيانة', 'Maintenance'), title: `${L('سجل الصيانة', 'Maintenance log')}${q.from ? ` ${q.from} – ${q.to || stamp}` : ''}`, columns: [
        { header: L('التاريخ', 'Date'), v: 'date', width: 12 }, { header: L('رمز الآلية', 'Code'), v: 'code', width: 10 }, { header: L('الآلية', 'Machine'), v: 'eq_name', width: 24 },
        { header: L('النوع', 'Type'), v: (m) => TY[m.type] || m.type, width: 12 }, { header: L('الوصف', 'Description'), v: 'description', width: 34 }, { header: L('القطع', 'Parts'), v: 'parts', width: 40 },
        { header: L('كلفة الصيانة', 'Cost'), v: 'cost', money: true }, { header: L('قيمة القطع من المخزن', 'Parts from store'), v: 'parts_cost', money: true },
        { header: L('ساعات التشغيل', 'Meter hours'), v: 'meter_hours', width: 12 }, { header: L('مدة التوقف', 'Downtime'), v: (m) => m.downtime_days ? `${m.downtime_days} ${m.downtime_unit === 'hours' ? L('ساعة', 'h') : L('يوم', 'd')}` : '', width: 12 },
        { header: L('نفذها', 'By'), v: 'performed_by', width: 16 }, { header: L('الصيانة القادمة', 'Next service'), v: 'next_date', width: 12 }], rows: [...rows, { _bold: true, date: L('المجموع', 'Total'), cost: rows.reduce((a, m) => a + (m.cost || 0), 0), parts_cost: rows.reduce((a, m) => a + (m.parts_cost || 0), 0) }] }], rtl);
    }
    case 'equipment-statement': {
      need('equipment');
      const s = equipmentStatement(q.equipment_id, q), rows = [];
      for (const m of s.months) {
        rows.push({ _bold: true, date: m.ym, description: L('رصيد مدور', 'Balance brought forward'), balance: m.opening });
        rows.push(...m.lines);
        rows.push({ _bold: true, description: `${L('مجموع', 'Total')} ${m.ym}`, debit: m.debit, credit: m.credit, balance: m.closing });
      }
      return sendXlsx(res, `${s.equipment.code}-${L('كشف', 'statement')}-${stamp}.xlsx`, [{ name: s.equipment.code, title: `${L('كشف حساب', 'Statement')} ${s.equipment.code} ${s.equipment.name} · ${s.from} – ${s.to}`, columns: [
        { header: L('التاريخ', 'Date'), v: 'date', width: 12 }, { header: L('البيان', 'Description'), v: 'description', width: 40 }, { header: L('الفئة', 'Category'), v: 'category', width: 18 }, { header: L('الجهة', 'Party'), v: 'party', width: 16 },
        { header: L('مدين', 'Debit'), v: 'debit', money: true }, { header: L('دائن', 'Credit'), v: 'credit', money: true }, { header: L('الرصيد', 'Balance'), v: 'balance', money: true }, { header: L('العملة الأصلية', 'Original'), v: 'orig', width: 14 }], rows }], rtl);
    }
    case 'equipment-balances': {
      need('equipment');
      const s = equipmentBalances(q);
      const tot = (k) => s.rows.reduce((a, x) => a + x[k], 0);
      return sendXlsx(res, `${L('أرصدة الآليات', 'machine-balances')}-${stamp}.xlsx`, [{ name: L('الأرصدة', 'Balances'), title: `${L('أرصدة الآليات', 'Machine balances')} ${s.from} – ${s.to}`, columns: [
        { header: L('الرمز', 'Code'), v: 'code', width: 10 }, { header: L('الآلية', 'Machine'), v: 'name', width: 26 }, { header: L('العائدية', 'Ownership'), v: (x) => ({ owned: L('ملك', 'Owned'), rented: L('مستأجرة', 'Rented'), partnership: L('شراكة', 'Partnership') })[x.ownership] || x.ownership, width: 12 },
        { header: L('رصيد مدور', 'Brought forward'), v: 'opening', money: true }, { header: L('مدين', 'Debit'), v: 'debit', money: true }, { header: L('دائن', 'Credit'), v: 'credit', money: true }, { header: L('الرصيد', 'Balance'), v: 'closing', money: true }],
        rows: [...s.rows, { _bold: true, name: L('المجموع', 'Total'), opening: tot('opening'), debit: tot('debit'), credit: tot('credit'), closing: tot('closing') }] }], rtl);
    }
    case 'monthly-summary': {
      need('accounting');
      const s = monthlySummary(q);
      const cols = [{ header: L('الشهر', 'Month'), v: 'ym', width: 10 }];
      for (const c of s.currencies) cols.push({ header: `${L('مدور', 'Brought fwd')} ${c}`, v: (m) => m.c?.[c]?.opening, money: true }, { header: `${L('المستلم', 'Received')} ${c}`, v: (m) => m.c?.[c]?.income, money: true },
        { header: `${L('المصروف', 'Spent')} ${c}`, v: (m) => m.c?.[c]?.expense, money: true }, { header: `${L('الرصيد', 'Balance')} ${c}`, v: (m) => m.c?.[c]?.closing, money: true });
      const total = { _bold: true, ym: L('المجموع', 'Total'), c: Object.fromEntries(s.currencies.map((c) => [c, { opening: s.totals[c].opening, income: s.totals[c].income, expense: s.totals[c].expense, closing: s.totals[c].closing }])) };
      return sendXlsx(res, `${L('الملخص الشهري', 'monthly-summary')}-${stamp}.xlsx`, [{ name: L('الملخص', 'Summary'), title: `${L('الملخص الشهري', 'Monthly summary')} ${s.from} – ${s.to}`, columns: cols, rows: [...s.months, total] }], rtl);
    }
    case 'transactions': {
      if (!has(u, 'accounting') && !(q.equipment_id && has(u, 'equipment'))) fail(403, 'forbidden');
      const w = [], p = [];
      if (q.equipment_id) { w.push('t.equipment_id = ?'); p.push(q.equipment_id); }
      if (q.project_id) { w.push('t.project_id = ?'); p.push(q.project_id); }
      if (q.kind) { w.push('t.kind = ?'); p.push(q.kind); }
      if (isDate(q.from)) { w.push('t.date >= ?'); p.push(q.from); }
      if (isDate(q.to)) { w.push('t.date <= ?'); p.push(q.to); }
      const rows = all(`SELECT t.*, pr.name project_name, e.code eq_code FROM transactions t LEFT JOIN projects pr ON pr.id = t.project_id LEFT JOIN equipment e ON e.id = t.equipment_id ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY t.date DESC, t.id DESC LIMIT 20000`, ...p);
      const base = baseCurrency();
      return sendXlsx(res, `${L('الحسابات', 'transactions')}-${stamp}.xlsx`, [{ name: L('الحركات', 'Transactions'), columns: [
        { header: L('التاريخ', 'Date'), v: 'date', width: 12 }, { header: L('النوع', 'Kind'), v: (x) => x.kind === 'income' ? L('إيراد', 'Income') : L('مصروف', 'Expense'), width: 10 },
        { header: L('الفئة', 'Category'), v: 'category', width: 18 }, { header: L('البيان', 'Description'), v: 'description', width: 36 }, { header: L('الجهة', 'Party'), v: 'party', width: 16 },
        { header: L('المشروع / الآلية', 'Project / machine'), v: (x) => x.project_name || x.eq_code || '', width: 22 },
        { header: L('المبلغ', 'Amount'), v: (x) => x.orig_amount ?? x.amount, money: true }, { header: L('العملة', 'Currency'), v: (x) => x.currency || base, width: 8 },
        { header: `${L('المبلغ بـ', 'Amount in')} ${base}`, v: 'amount', money: true }], rows }], rtl);
    }
    default: fail(404, 'not found');
  }
}));
