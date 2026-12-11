// Progress and earned-value calculations for a project's WBS tree.
import { all, get } from './db.js';

const pd = (s) => { if (!s || !/^\d{4}-\d\d-\d\d/.test(s)) return null; const [a, b, c] = s.slice(0, 10).split('-').map(Number); return new Date(Date.UTC(a, b - 1, c)); };
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

function plannedPct(start, end, at) {
  const s = pd(start), e = pd(end), t = pd(at);
  if (!s || !e) return 0;
  if (t >= e) return 100;
  if (t < s) return 0;
  return (100 * (t - s)) / Math.max(1, e - s);
}

// Returns { items: [{...wbs, code, depth, leaf, planned, actual, budget_total, cost, start, end}], total }
export function projectCalc(pid, at = todayStr()) {
  const p = get('SELECT * FROM projects WHERE id = ?', pid);
  if (!p) return null;
  const wbs = all('SELECT * FROM wbs_items WHERE project_id = ? ORDER BY sort, id', pid);
  const costRows = all("SELECT wbs_id, SUM(amount) s FROM transactions WHERE project_id = ? AND kind = 'expense' AND wbs_id IS NOT NULL GROUP BY wbs_id", pid);
  const costBy = Object.fromEntries(costRows.map(r => [r.wbs_id, r.s]));
  const kids = (id) => wbs.filter(n => (n.parent_id ?? null) === id);
  const W = (n) => (Number(n.weight) > 0 ? Number(n.weight) : 1);
  let ev = 0, pv = 0;
  const out = [];
  const agg = (list) => {
    const r = { planned: 0, actual: 0, budget_total: 0, cost: 0, start: null, end: null };
    const tw = list.reduce((a, [n]) => a + W(n), 0) || 1;
    for (const [n, x] of list) {
      const w = W(n) / tw;
      r.planned += x.planned * w; r.actual += x.actual * w; r.budget_total += x.budget_total; r.cost += x.cost;
      if (x.start && (!r.start || x.start < r.start)) r.start = x.start;
      if (x.end && (!r.end || x.end > r.end)) r.end = x.end;
    }
    return r;
  };
  const go = (n, depth, code) => {
    const row = { ...n, code, depth };
    out.push(row);
    const ch = kids(n.id);
    let r;
    if (!ch.length) {
      const planned = plannedPct(n.start_date, n.end_date, at);
      const actual = Math.min(100, Math.max(0, Number(n.actual_progress) || 0));
      const budget = Number(n.budget) || 0;
      r = { planned, actual, budget_total: budget, cost: costBy[n.id] || 0, start: n.start_date, end: n.end_date };
      ev += (actual / 100) * budget; pv += (planned / 100) * budget;
      row.leaf = true;
    } else {
      r = agg(ch.map((c, i) => [c, go(c, depth + 1, `${code}.${i + 1}`)]));
      r.cost += costBy[n.id] || 0;
      row.leaf = false;
    }
    Object.assign(row, r);
    return r;
  };
  const roots = kids(null);
  let total;
  if (roots.length) total = agg(roots.map((n, i) => [n, go(n, 0, String(i + 1))]));
  else total = { planned: plannedPct(p.start_date, p.end_date, at), actual: 0, budget_total: 0, start: p.start_date, end: p.end_date };
  const money = get(`SELECT
      COALESCE(SUM(CASE WHEN kind='expense' THEN amount END),0) AS cost,
      COALESCE(SUM(CASE WHEN kind='income' THEN amount END),0) AS income
    FROM transactions WHERE project_id = ?`, pid);
  total.cost = money.cost; total.income = money.income; total.profit = money.income - money.cost;
  total.ev = ev; total.pv = pv;
  total.spi = pv > 0 ? ev / pv : null;
  total.cpi = ev > 0 && money.cost > 0 ? ev / money.cost : null;
  const co = get("SELECT COALESCE(SUM(amount),0) a FROM change_orders WHERE project_id = ? AND status = 'approved'", pid);
  total.contract_adjusted = (Number(p.contract_value) || 0) + (co?.a || 0);
  total.expected_profit = total.contract_adjusted - total.budget_total;
  return { project: p, items: out, total };
}
