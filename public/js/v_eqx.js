// Machine statement (debit / credit / balance carried month to month), machine balances, partners and rent,
// spare parts from the store in maintenance, the monthly summary in dinar and dollar, and Excel downloads.
import { t } from './i18n.js';
import { $, $$, esc, api, money, icon, table, bindRows, printDoc, modal, toast, can, today, state, num, sgn } from './core.js';

const y0 = () => `${today().slice(0, 4)}-01-01`;
const fmtN = (n) => new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(Math.round((Number(n) || 0) * 100) / 100);
export const curMoney = (n, c) => (!c || c === (state.me?.company?.currency || 'IQD') ? money(n) : `${fmtN(n)} ${c === 'USD' ? '$' : c}`);
// Signed balance: credit balance (له) or debit balance (عليه).
const balTxt = (b) => `<span class="${sgn(b)}">${money(Math.abs(b))}</span> <span class="small muted">${b > 0 ? t('bal_cr') : b < 0 ? t('bal_dr') : ''}</span>`;

// Downloads a file from the API (sends the login token).
export async function download(path, fallbackName) {
  const res = await fetch('/api' + path, { headers: { Authorization: `Bearer ${state.token}` } });
  if (!res.ok) { const d = await res.json().catch(() => ({})); throw new Error(d.error || res.statusText); }
  const cd = res.headers.get('Content-Disposition') || '';
  const m = cd.match(/filename\*=UTF-8''([^;]+)/);
  const name = m ? decodeURIComponent(m[1]) : fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); setTimeout(() => { a.remove(); URL.revokeObjectURL(url); }, 4000);
}
export const xlsBtn = (id) => `<button class="btn" id="${id}">${icon('down2')} Excel</button>`;
const lang = () => (document.documentElement.lang === 'en' ? 'en' : 'ar');
const dl = (path, name) => download(path + (path.includes('?') ? '&' : '?') + 'lang=' + lang(), name).catch((e) => toast(e.message));

function rangeBar(id, from, to, extra = '') {
  return `<div class="filters" id="${id}"><label class="f">${t('from')}<input type="date" data-r="from" value="${from}"></label><label class="f">${t('to')}<input type="date" data-r="to" value="${to}"></label>
    <button type="button" class="btn p" data-go style="min-width:0">${t('show')}</button>
    <span class="presets">${presets().map(([k, a, b]) => `<button type="button" class="btn sm ${a === from && b === to ? 'on' : ''}" data-a="${a}" data-b="${b}">${t(k)}</button>`).join('')}</span>${extra}</div>`;
}
const iso = (y, m, d) => { const x = new Date(y, m, d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
const presets = () => { const d = new Date(), y = d.getFullYear(), m = d.getMonth(); return [['p_month', iso(y, m, 1), today()], ['p_last_month', iso(y, m - 1, 1), iso(y, m, 0)], ['p_year', y0(), today()], ['p_last_year', iso(y - 1, 0, 1), iso(y - 1, 11, 31)]]; };
// The dates apply when "show" is pressed (or Enter), so both can be typed first.
function wireRange(bar, load) {
  const a = $('[data-r=from]', bar), b = $('[data-r=to]', bar);
  const go = () => { if (!a.value || !b.value) return toast(t('range_missing')); if (b.value < a.value) return toast(t('range_wrong')); return Promise.resolve(load({ from: a.value, to: b.value })).catch((e) => toast(e.message)); };
  $('[data-go]', bar).onclick = go;
  [a, b].forEach((i) => (i.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } }));
  $$('[data-a]', bar).forEach((x) => (x.onclick = () => { a.value = x.dataset.a; b.value = x.dataset.b; go(); }));
}
// The period stays the same while moving between the balances page and the machines.
let period = null;
const curPeriod = () => (period ||= { from: y0(), to: today() });

// ---- machine statement tab ----
export async function statementTab(el, e, q = curPeriod()) {
  const s = await api(`/equipment/${e.id}/statement?from=${q.from}&to=${q.to}`);
  const line = (l) => `<tr><td class="nowrap">${esc(l.date)}</td><td>${esc(l.description || l.category || '')}${l.party ? `<div class="small muted">${esc(l.party)}</div>` : ''}${l.src === 'parts' ? ` <span class="chip">${t('from_store')}</span>` : ''}</td>
    <td class="small">${esc(l.category || '')}</td><td class="n">${l.debit ? money(l.debit) : ''}</td><td class="n">${l.credit ? money(l.credit) : ''}${l.orig ? `<div class="small muted">${esc(l.orig)}</div>` : ''}</td><td class="n">${balTxt(l.balance)}</td></tr>`;
  el.innerHTML = `${rangeBar('sr', s.from, s.to, `<span style="margin-inline-start:auto;display:flex;gap:8px">${xlsBtn('sx')}</span>`)}
    <div class="kpis"><div class="kpi"><div><div class="l">${t('carried')}</div><div class="v">${balTxt(s.opening)}</div></div></div>
      <div class="kpi r"><div><div class="l">${t('debit')}</div><div class="v">${money(s.debit)}</div></div></div>
      <div class="kpi g"><div><div class="l">${t('credit')}</div><div class="v">${money(s.credit)}</div></div></div>
      <div class="kpi"><div><div class="l">${t('run_balance')}</div><div class="v">${balTxt(s.closing)}</div></div></div></div>
    <div class="card p0"><div class="tw"><table class="stmt"><thead><tr><th>${t('date')}</th><th>${t('description')}</th><th>${t('category')}</th><th class="n">${t('debit')}</th><th class="n">${t('credit')}</th><th class="n">${t('run_balance')}</th></tr></thead><tbody>
    ${s.months.map((m) => `<tr class="mo"><td>${esc(m.ym)}</td><td colspan="4">${t('carried_from_prev')}</td><td class="n">${balTxt(m.opening)}</td></tr>${m.lines.map(line).join('')}
      <tr class="mt"><td></td><td colspan="2">${t('month_total')} ${esc(m.ym)}</td><td class="n">${money(m.debit)}</td><td class="n">${money(m.credit)}</td><td class="n">${balTxt(m.closing)}</td></tr>`).join('')}
    </tbody></table></div></div><p class="small muted">${t('stmt_help')}</p>`;
  wireRange($('#sr', el), (r) => { period = r; return statementTab(el, e, r); });
  $('#sx', el).onclick = () => dl(`/export/equipment-statement?equipment_id=${e.id}&from=${s.from}&to=${s.to}`, 'statement.xlsx');
}

// ---- all machine balances (page: #equipment/balances) ----
// Ticked machines show in the table, its totals, the print and the Excel file. The unticked ones are remembered on this device.
const hiddenIds = () => { try { return new Set(JSON.parse(localStorage.getItem('bal_hidden')) || []); } catch { return new Set(); } };
let pickOpen = false;
export async function balancesPage(main, q = curPeriod()) {
  const s = await api(`/equipment-balances?from=${q.from}&to=${q.to}`);
  const hidden = hiddenIds();
  const shown = () => s.rows.filter((r) => !hidden.has(r.id));
  main.innerHTML = `<div class="ph"><div class="grow"><a href="#equipment" class="small">${t('equipment')}</a><h1>${t('eq_balances')}</h1></div><button class="btn p" id="pk" aria-expanded="${pickOpen}">${icon('check')} <span id="pkn"></span></button><button class="btn" id="bp">${icon('print')} ${t('print')}</button>${xlsBtn('bx')}</div>
    ${rangeBar('br', s.from, s.to)}
    <div class="card pick" id="pick" ${pickOpen ? '' : 'hidden'}><div class="ph"><b class="grow">${t('pick_help')}</b><input type="search" id="pq" placeholder="${t('search')}" style="width:220px"><button class="btn sm" data-all="1">${t('pick_all')}</button><button class="btn sm" data-all="">${t('pick_none')}</button></div>
      <div class="list">${s.rows.map((r) => `<label data-s="${esc(`${r.code} ${r.name}`.toLowerCase())}"><input type="checkbox" value="${r.id}" ${hidden.has(r.id) ? '' : 'checked'}><span><b>${esc(r.code)}</b> ${esc(r.name)}</span></label>`).join('')}</div></div>
    <div class="card p0" id="bt"></div>`;
  const cols = [{ label: t('eq_code'), fmt: (r) => `<b>${esc(r.code)}</b>` }, { label: t('eq_name'), k: 'name' }, { label: t('ownership'), fmt: (r) => esc(t(r.ownership || 'owned')) },
    { label: t('carried'), cls: 'n', fmt: (r) => balTxt(r.opening) }, { label: t('debit'), cls: 'n', fmt: (r) => money(r.debit) }, { label: t('credit'), cls: 'n', fmt: (r) => money(r.credit) }, { label: t('run_balance'), cls: 'n', fmt: (r) => balTxt(r.closing) }];
  const draw = () => {
    const rows = shown(), sum = (k) => rows.reduce((a, r) => a + r[k], 0);
    $('#pkn').textContent = `${t('pick_machines')} (${rows.length} / ${s.rows.length})`;
    $('#bt').innerHTML = table(rows, cols, { onRow: true, empty: s.rows.length ? t('pick_empty') : undefined, foot: [{}, { html: `<b>${t('total')}</b>` }, {}, { cls: 'n', html: balTxt(sum('opening')) }, { cls: 'n', html: money(sum('debit')) }, { cls: 'n', html: money(sum('credit')) }, { cls: 'n', html: balTxt(sum('closing')) }] });
    bindRows($('#bt'), rows, (r) => (location.hash = `equipment/${r.id}/statement`));
    $('#bx').disabled = $('#bp').disabled = !rows.length;
  };
  const save = () => { localStorage.setItem('bal_hidden', JSON.stringify([...hidden])); draw(); };
  const set = (box, on) => { box.checked = on; hidden[on ? 'delete' : 'add'](Number(box.value)); };
  const boxes = $$('#pick input[type=checkbox]');
  boxes.forEach((b) => (b.onchange = () => { set(b, b.checked); save(); }));
  // "All" and "none" apply to the machines that match the search.
  $$('#pick [data-all]').forEach((b) => (b.onclick = () => { boxes.filter((x) => !x.closest('label').hidden).forEach((x) => set(x, !!b.dataset.all)); save(); }));
  $('#pq').oninput = (e) => { const v = e.target.value.trim().toLowerCase(); boxes.forEach((x) => { const l = x.closest('label'); l.hidden = !!v && !l.dataset.s.includes(v); }); };
  $('#pk').onclick = () => { pickOpen = !pickOpen; $('#pick').hidden = !pickOpen; $('#pk').setAttribute('aria-expanded', pickOpen); };
  wireRange($('#br'), (r) => { period = r; return balancesPage(main, r); });
  $('#bp').onclick = () => printDoc(t('eq_balances'), $('#bt').innerHTML, { subtitle: `${s.from} – ${s.to}` });
  $('#bx').onclick = () => dl(`/export/equipment-balances?from=${s.from}&to=${s.to}${shown().length < s.rows.length ? `&ids=${shown().map((r) => r.id).join(',')}` : ''}`, 'balances.xlsx');
  draw();
}

// ---- spare parts from the store, inside the maintenance form ----
export async function partsEditor(host, initial = []) {
  const [its, stores, stock] = await Promise.all([api('/items').catch(() => []), api('/sites').catch(() => []), api('/stock').catch(() => [])]);
  const avail = (item, site) => stock.find((x) => x.item_id === item && x.site === site)?.qty || 0;
  const active = its.filter((i) => i.active !== 0);
  const label = (i) => `${i.name}${i.code ? ' — ' + i.code : ''}`;
  // Default store: the one that has the most of the item.
  const bestStore = (item) => stock.filter((x) => x.item_id === item && x.qty > 0).sort((a, b) => b.qty - a.qty)[0]?.site || stores[0]?.key;
  host.innerHTML = `<h3 style="margin:6px 0">${icon('box')} ${t('parts_from_store')}</h3><p class="small muted" style="margin:0 0 6px">${t('parts_help')}</p>
    <datalist id="pitems">${active.map((i) => `<option value="${esc(label(i))}">${esc(i.category || '')}</option>`).join('')}</datalist>
    <div class="tw"><table class="lines"><thead><tr><th>${t('item')}</th><th>${t('store')}</th><th>${t('qty')}</th><th></th></tr></thead><tbody></tbody></table></div>
    <button type="button" class="btn sm" data-add>${icon('plus')} ${t('add_part')}</button>`;
  const tb = $('tbody', host);
  const add = (l = {}) => {
    const it = its.find((i) => i.id === l.item_id);
    const tr = document.createElement('tr');
    tr.innerHTML = `<td><input data-k="item" list="pitems" autocomplete="off" placeholder="${t('type_part')}" value="${esc(it ? label(it) : '')}" style="min-width:220px"><div class="small muted" data-av></div></td>
      <td><select data-k="site">${stores.map((s) => `<option value="${esc(s.key)}">${esc(s.name)}</option>`).join('')}</select></td>
      <td><input data-k="qty" type="number" step="any" min="0" value="${l.qty ?? ''}" style="width:90px" placeholder="${t('qty')}"></td><td><button type="button" class="ib" data-rm>${icon('x')}</button></td>`;
    tb.append(tr);
    const inp = $('[data-k=item]', tr), site = $('[data-k=site]', tr);
    if (l.site_type) site.value = `${l.site_type}:${l.site_ref}`;
    const show = () => { const i = active.find((x) => label(x) === inp.value || x.name === inp.value); $('[data-av]', tr).textContent = i ? `${t('available')}: ${num(avail(i.id, site.value))} ${i.unit || ''}` : ''; };
    inp.onchange = () => { const i = active.find((x) => label(x) === inp.value || x.name === inp.value); if (i && !l.site_type) site.value = bestStore(i.id) || site.value; show(); };
    site.onchange = show; show();
    $('[data-rm]', tr).onclick = () => tr.remove();
  };
  $('[data-add]', host).onclick = () => add();
  (initial.length ? initial : [{}]).forEach(add);
  return () => $$('tr', tb).map((tr) => {
    const v = $('[data-k=item]', tr).value, i = active.find((x) => label(x) === v || x.name === v);
    return { item_id: i?.id || null, name: v, site: $('[data-k=site]', tr).value, qty: Number($('[data-k=qty]', tr).value) };
  }).filter((l) => l.name || l.qty);
}
// Checks the lines before saving; returns the lines for the server.
export function checkParts(lines) {
  for (const l of lines) {
    if (!l.item_id) throw new Error(`${t('unknown_part')}: ${l.name}`);
    if (!(l.qty > 0)) throw new Error(`${t('qty')}: ${l.name}`);
  }
  return lines.map(({ item_id, site, qty }) => ({ item_id, site, qty }));
}

// ---- ownership: rented (rent) or partnership (partners) ----
export const ownershipOptions = () => [['owned', t('owned')], ['rented', t('rented')], ['partnership', t('partnership')]];
export const rentFields = () => [
  { name: 'rent_amount', label: t('rent_amount'), type: 'number' }, { name: 'rent_period', label: t('rent_period'), type: 'select', blank: false, options: [['month', t('per_month')], ['day', t('per_day')]] },
  { name: 'rent_party', label: t('rent_party') }, { name: 'rent_start', label: t('rent_start'), type: 'date' }, { name: 'rent_end', label: t('rent_end'), type: 'date' },
];
export function wireOwnership(form) {
  const sel = form.elements.ownership; if (!sel) return;
  const upd = () => { for (const f of rentFields()) { const el = form.elements[f.name]; if (el) el.closest('label').style.display = sel.value === 'rented' ? '' : 'none'; } };
  sel.addEventListener('change', upd); upd();
}

export async function partnersCard(el, e, w, q = { from: y0(), to: today() }) {
  if (e.ownership === 'rented') {
    el.innerHTML = `<div class="card"><h2>${t('rented')}</h2><dl class="kv"><dt>${t('rent_amount')}</dt><dd>${e.rent_amount ? `${money(e.rent_amount)} ${t(e.rent_period === 'day' ? 'per_day' : 'per_month')}` : '—'}</dd>
      <dt>${t('rent_party')}</dt><dd>${esc(e.rent_party || '—')}</dd><dt>${t('rent_start')}</dt><dd>${esc(e.rent_start || '—')}${e.rent_end ? ` → ${esc(e.rent_end)}` : ''}</dd></dl><p class="small muted">${t('rent_help')}</p></div>`;
    return;
  }
  if (e.ownership !== 'partnership') { el.innerHTML = ''; return; }
  const r = await api(`/equipment/${e.id}/partners-report?from=${q.from}&to=${q.to}`);
  const rows = [...r.partners.map((p) => ({ ...p })), { name: t('company_share'), share_pct: r.company_pct, ...r.company, _co: true }];
  el.innerHTML = `<div class="card p0"><div class="ph" style="padding:14px 16px 0;margin:0"><h2 class="grow" style="margin:0">${t('partners')}</h2>${w ? `<button class="btn sm" id="pe">${t('edit')}</button>` : ''}</div>
    ${rangeBar('pr', r.from, r.to)}
    <p class="small muted" style="padding:0 16px">${t('work')}: ${num(r.hours)} ${t('hours')} · ${r.days} ${t('days')} · ${t('incomes')} ${money(r.income)} · ${t('expenses')} ${money(r.expense)} · ${t('profit')} <b class="${sgn(r.profit)}">${money(r.profit)}</b></p>
    ${table(rows, [{ label: t('partner'), fmt: (p) => p._co ? `<b>${esc(p.name)}</b>` : esc(p.name) }, { label: t('share'), cls: 'n', fmt: (p) => `${num(p.share_pct)}%` }, { label: t('hours'), cls: 'n', fmt: (p) => num(p.hours) },
      { label: t('incomes'), cls: 'n', fmt: (p) => money(p.income) }, { label: t('expenses'), cls: 'n', fmt: (p) => money(p.expense) }, { label: t('profit'), cls: 'n', fmt: (p) => `<b class="${sgn(p.profit)}">${money(p.profit)}</b>` }])}</div>`;
  wireRange($('#pr', el), (r) => partnersCard(el, e, w, r));
  if ($('#pe', el)) $('#pe', el).onclick = () => {
    const m = modal({ title: t('partners'), html: `<p class="small muted" style="margin-top:0">${t('partners_help')}</p><div id="pl"></div><button type="button" class="btn sm" id="pa">${icon('plus')} ${t('add_partner')}</button>`,
      onSubmit: async () => {
        const list = $$('#pl .prow', m.el).map((r) => ({ name: $('[name=pn]', r).value, share_pct: Number($('[name=ps]', r).value), phone: $('[name=pp]', r).value })).filter((p) => p.name);
        await api(`/equipment/${e.id}/partners`, { method: 'PUT', body: { partners: list } }); toast(t('saved')); e.partners = list; partnersCard(el, e, w, q);
      } });
    const addRow = (p = {}) => { const d = document.createElement('div'); d.className = 'prow'; d.style.cssText = 'display:grid;grid-template-columns:2fr 1fr 1.4fr auto;gap:8px;margin-bottom:8px';
      d.innerHTML = `<input name="pn" placeholder="${t('partner')}" value="${esc(p.name || '')}"><input name="ps" type="number" step="any" min="0" max="100" placeholder="%" value="${p.share_pct ?? ''}"><input name="pp" placeholder="${t('phone')}" value="${esc(p.phone || '')}"><button type="button" class="ib">${icon('x')}</button>`;
      $('button', d).onclick = () => d.remove(); $('#pl', m.el).append(d); };
    (e.partners?.length ? e.partners : [{}]).forEach(addRow);
    $('#pa', m.el).onclick = () => addRow();
  };
}

// ---- monthly summary of all months, dinar and dollar (accounting) ----
export async function monthlySummaryTab(el, q = { from: y0(), to: today() }) {
  const [s, fx] = await Promise.all([api(`/monthly-summary?from=${q.from}&to=${q.to}`), api('/fx-settings')]);
  const cs = s.currencies;
  el.innerHTML = `${rangeBar('mr', s.from, s.to, `<span class="chip">${t('usd_rate')}: 1$ = ${num(fx.usd_rate)} ${t('iqd')}</span>${can('accounting', 'w') ? `<button class="btn sm" id="fxe">${t('edit')}</button>` : ''}<span style="margin-inline-start:auto">${xlsBtn('mx')}</span>`)}
    <div class="kpis">${cs.map((c) => `<div class="kpi"><div><div class="l">${t('run_balance')} ${c}</div><div class="v ${sgn(s.totals[c].closing)}">${curMoney(s.totals[c].closing, c)}</div>
      <div class="s">${t('received')} ${curMoney(s.totals[c].income, c)} · ${t('spent')} ${curMoney(s.totals[c].expense, c)}</div></div></div>`).join('')}</div>
    <div class="card p0"><div class="tw"><table class="msum"><thead><tr><th rowspan="2">${t('month_col')}</th>${cs.map((c) => `<th colspan="4" class="c">${c === 'USD' ? t('usd') : t('iqd')}</th>`).join('')}</tr>
      <tr>${cs.map(() => `<th class="n">${t('carried')}</th><th class="n">${t('received')}</th><th class="n">${t('spent')}</th><th class="n">${t('run_balance')}</th>`).join('')}</tr></thead>
      <tbody>${s.months.map((m) => `<tr><td class="nowrap"><b>${esc(m.ym)}</b></td>${cs.map((c) => { const x = m.c[c]; return `<td class="n muted">${curMoney(x.opening, c)}</td><td class="n pos">${x.income ? curMoney(x.income, c) : '—'}</td><td class="n neg">${x.expense ? curMoney(x.expense, c) : '—'}</td><td class="n"><b class="${sgn(x.closing)}">${curMoney(x.closing, c)}</b></td>`; }).join('')}</tr>`).join('')}</tbody>
      <tfoot><tr><td>${t('total')}</td>${cs.map((c) => `<td class="n">${curMoney(s.totals[c].opening, c)}</td><td class="n">${curMoney(s.totals[c].income, c)}</td><td class="n">${curMoney(s.totals[c].expense, c)}</td><td class="n">${curMoney(s.totals[c].closing, c)}</td>`).join('')}</tr></tfoot></table></div></div>
    <p class="small muted">${t('msum_help')}</p>`;
  wireRange($('#mr', el), (r) => monthlySummaryTab(el, r));
  $('#mx', el).onclick = () => dl(`/export/monthly-summary?from=${s.from}&to=${s.to}`, 'summary.xlsx');
  if ($('#fxe', el)) $('#fxe', el).onclick = () => modal({ title: t('usd_rate'), fields: [{ name: 'usd_rate', label: `1$ = ? ${t('iqd')}`, type: 'number', required: true, value: fx.usd_rate }],
    onSubmit: async (v) => { await api('/fx-settings', { method: 'PUT', body: v }); toast(t('saved')); monthlySummaryTab(el, q); } });
}
