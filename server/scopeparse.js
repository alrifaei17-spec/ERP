// Turns an uploaded scope of work (Excel bill of quantities or Word document) into proposed WBS items.
// Rule based: numbering such as 1, 1.2, 1.2.3 (or "أ-", "-", "•" bullets) sets the level.
import ExcelJS from 'exceljs';
import mammoth from 'mammoth';

const H = {
  code: /^(no\.?|#|item ?no|code|ref|seq|ت|تسلسل|الرقم|رقم البند|رقم|الرمز|رمز)$/i,
  name: /(description|item|work|activity|task|scope|الوصف|البند|وصف|الفقرة|الفعالية|النشاط|المهمة|الأعمال|العمل)/i,
  qty: /(qty|quantity|الكمية|كمية)/i,
  unit: /(^unit$|uom|الوحدة|وحدة)/i,
  rate: /(rate|unit ?price|price|سعر|السعر|سعر الوحدة)/i,
  amount: /(amount|total|value|المبلغ|الكلفة|المجموع|القيمة|الإجمالي)/i,
  weight: /(weight|الوزن|النسبة)/i,
  days: /(duration|days|المدة|الأيام)/i,
};
const num = (v) => { if (v == null || v === '') return null; if (typeof v === 'object' && v.result != null) v = v.result; const n = Number(String(v).replace(/[,\s]/g, '')); return Number.isFinite(n) ? n : null; };
const txt = (v) => { if (v == null) return ''; if (typeof v === 'object') { if (v.richText) return v.richText.map(r => r.text).join(''); if (v.text) return String(v.text); if (v.result != null) return String(v.result); } return String(v).trim(); };
const levelOf = (code) => { const m = String(code || '').trim().match(/^(\d+(?:[.\-]\d+)*)\.?$/); return m ? m[1].split(/[.\-]/).length : null; };

export async function parseExcel(path) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(path);
  const ws = wb.worksheets.find(w => w.actualRowCount > 0) || wb.worksheets[0];
  const rows = [];
  ws.eachRow({ includeEmpty: false }, (row) => rows.push(row.values.slice(1).map(txt)));
  // Find the header row in the first 15 rows.
  let hi = -1, map = {};
  for (let i = 0; i < Math.min(15, rows.length) && hi < 0; i++) {
    const m = {};
    rows[i].forEach((c, j) => { for (const [k, re] of Object.entries(H)) if (m[k] == null && c && re.test(c.trim())) { m[k] = j; break; } });
    if (m.name != null) { hi = i; map = m; }
  }
  if (hi < 0) { map = { code: 0, name: 1 }; if (rows.some(r => r.length < 2 || !r[1])) map = { name: 0 }; }
  const items = [];
  let lastTop = 0;
  for (const r of rows.slice(hi + 1)) {
    const name = (r[map.name] || '').trim();
    if (!name || name.length < 2) continue;
    const code = map.code != null ? (r[map.code] || '').trim() : '';
    const qty = map.qty != null ? num(r[map.qty]) : null, rate = map.rate != null ? num(r[map.rate]) : null;
    let amount = map.amount != null ? num(r[map.amount]) : null;
    if (amount == null && qty != null && rate != null) amount = qty * rate;
    let level = levelOf(code);
    // Rows without a number and without quantities are section headings; numbered rows nest by their dots.
    if (level == null) level = (qty == null && amount == null) ? 1 : Math.max(2, lastTop ? 2 : 1);
    if (level === 1) lastTop = items.length + 1;
    items.push({ code, name: name.slice(0, 300), level, qty, unit: map.unit != null ? r[map.unit] || null : null, rate, amount, weight: map.weight != null ? num(r[map.weight]) : null, days: map.days != null ? num(r[map.days]) : null });
  }
  const text = rows.map(r => r.filter(Boolean).join(' | ')).join('\n');
  return { items: fixLevels(items), text };
}

export async function parseWord(path) {
  const { value } = await mammoth.extractRawText({ path });
  const lines = value.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const items = [];
  let base = 0;
  for (const line of lines) {
    let m;
    if ((m = line.match(/^(\d+(?:\.\d+)*)[.)\-]?\s+(.{2,})$/))) { const lv = m[1].split('.').length; base = lv; items.push({ code: m[1], name: m[2], level: lv }); }
    else if ((m = line.match(/^([أ-ي]|[a-z])[)\-.]\s+(.{2,})$/i))) items.push({ name: m[2], level: base + 1 || 1 });
    else if ((m = line.match(/^[-•▪●*–]\s*(.{2,})$/))) items.push({ name: m[1], level: (base || 0) + 1 });
    else if (line.length <= 90 && !/[.:؛]$/.test(line) && lines.length > 3) { base = 1; items.push({ name: line, level: 1, heading: true }); }
  }
  // A document with no structure at all: one item per paragraph.
  // A title line above the first numbered item is the document title, not a work item.
  const firstNum = items.findIndex(i => i.code);
  if (firstNum > 0) items.splice(0, firstNum);
  const out = items.length ? items : lines.filter(l => l.length < 200).map(l => ({ name: l, level: 1 }));
  return { items: fixLevels(out.map(i => ({ ...i, name: i.name.slice(0, 300) }))), text: value };
}

// Levels never jump by more than one step.
function fixLevels(items) {
  let prev = 0;
  for (const it of items) { if (it.level > prev + 1) it.level = prev + 1; if (it.level < 1) it.level = 1; prev = it.level; }
  return items.slice(0, 1000);
}
