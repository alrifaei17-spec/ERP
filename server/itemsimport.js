// Materials from an Excel file: reads the columns by their titles (Arabic or English, any order) and builds the blank template.
import ExcelJS from 'exceljs';

// Same word written differently (أ/ا, ة/ه, ى/ي, extra spaces, letter case) counts as the same.
export const norm = (s) => String(s ?? '').normalize('NFKC').replace(/[\u064B-\u065F\u0640]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim().toLowerCase();

const text = (v) => {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (v instanceof Date) return v.toISOString().slice(0, 10);
    if (v.richText) return v.richText.map((x) => x.text).join('').trim();
    if (v.result != null) return text(v.result);
    return v.text != null ? text(v.text) : '';
  }
  return String(v).trim();
};
// null = empty cell, NaN = not a number. Accepts Arabic digits and thousands separators.
export const toNumber = (v) => {
  if (typeof v === 'number') return v;
  const s = String(v ?? '').replace(/[٠-٩]/g, (d) => '٠١٢٣٤٥٦٧٨٩'.indexOf(d)).replace(/٫/g, '.').replace(/[,٬،\s]/g, '');
  return s === '' ? null : Number(s);
};

// Order matters: "سعر الوحدة" is a price, "اسم المخزن" is a store, "رمز المادة" is a code.
const COLS = [
  ['skip', /مجموع|اجمالي|الكلي|total|amount/], ['min_qty', /حد ادني|الحد الادني|\bmin|reorder/], ['unit_cost', /سعر|كلفه|price|cost|rate/],
  ['site', /مخزن|مستودع|store|warehouse|location|الموقع/], ['code', /رمز|كود|رقم الماده|part no|part number|code|sku/], ['qty', /كميه|العدد|^عدد|رصيد|qty|quantity|stock|balance/],
  ['unit', /وحده|unit|uom/], ['category', /صنف|فئه|نوع|category|type/], ['notes', /ملاحظ|note|remark/], ['name', /ماده|اسم|وصف|بيان|name|item|material|description/],
];

export async function readItems(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  for (const ws of wb.worksheets) {
    for (let h = 1; h <= Math.min(15, ws.rowCount); h++) {
      const map = {};
      ws.getRow(h).eachCell((c, j) => { const s = norm(text(c.value)); const k = s && s.length < 60 && COLS.find(([, re]) => re.test(s))?.[0]; if (k && k !== 'skip' && !map[k]) map[k] = j; });
      // A title such as "قائمة المواد" also mentions materials, so the header needs two known columns (unless the sheet has one column only).
      if (!map.name || (Object.keys(map).length < 2 && ws.actualColumnCount > 1)) continue;
      const rows = [];
      for (let i = h + 1; i <= ws.rowCount; i++) {
        const row = ws.getRow(i), o = { n: i };
        for (const [k, j] of Object.entries(map)) o[k] = text(row.getCell(j).value);
        if (o.name || o.code || o.qty) rows.push(o);
      }
      return rows;
    }
  }
  return null;
}

export async function itemsTemplate(stores, currency) {
  const wb = new ExcelJS.Workbook();
  const heads = [['اسم المادة *', 34], ['الرمز', 14], ['الوحدة', 12], ['الصنف', 18], ['المخزن *', 26], ['الكمية', 12], [`سعر الوحدة (${currency})`, 20], ['الحد الأدنى', 14], ['ملاحظات', 30]];
  const sheet = (name) => {
    const ws = wb.addWorksheet(name, { views: [{ rightToLeft: true, state: 'frozen', ySplit: 1 }] });
    const r = ws.addRow(heads.map((x) => x[0]));
    r.font = { bold: true }; r.eachCell((c) => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8F0FE' } }; c.border = { bottom: { style: 'thin' } }; });
    heads.forEach((x, i) => (ws.getColumn(i + 1).width = x[1]));
    return ws;
  };
  const ws = sheet('المواد');
  const list = wb.addWorksheet('المخازن', { views: [{ rightToLeft: true }] });
  list.getColumn(1).width = 34;
  list.addRow(['المخازن الموجودة بالنظام']).font = { bold: true };
  stores.forEach((s) => list.addRow([s]));
  if (stores.length) for (let i = 2; i <= 1001; i++) ws.getCell(i, 5).dataValidation = { type: 'list', allowBlank: true, formulae: [`'المخازن'!$A$2:$A$${stores.length + 1}`] };
  const ex = sheet('مثال'), st = stores.find((s) => s.includes('مخزن')) || stores[0] || 'المخزن';
  ex.addRow(['فلتر زيت محرك', 'FL-100', 'قطعة', 'قطع غيار', st, 20, 15000, 5, '']);
  ex.addRow(['زيت هيدروليك', 'OIL-68', 'لتر', 'زيوت', st, 200, 4500, 50, '']);
  return wb.xlsx.writeBuffer();
}
