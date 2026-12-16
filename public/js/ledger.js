// Reusable ledger (transactions) panel, used by accounting, projects and equipment.
import { t } from './i18n.js';
import { curMoney, download } from './v_eqx.js';
import { $, esc, api, money, table, modal, confirmDel, toast, chip, can, projectsList, today, EXP_CATS, INC_CATS, icon, printDoc, state } from './core.js';

// opts: { project_id, equipment_id, wbs:[{id,code,name}], filters:true, canWrite, title }
export async function ledger(el, opts = {}) {
  const q = { from: '', to: '', kind: '', q: '', scope: '' , ...opts.preset };
  const load = async () => {
    const p = new URLSearchParams();
    if (opts.project_id) p.set('project_id', opts.project_id);
    if (opts.equipment_id) p.set('equipment_id', opts.equipment_id);
    for (const k of ['from', 'to', 'kind', 'q', 'scope']) if (q[k]) p.set(k, q[k]);
    const rows = await api('/transactions?' + p);
    const inc = rows.filter((r) => r.kind === 'income').reduce((a, r) => a + r.amount, 0);
    const exp = rows.filter((r) => r.kind === 'expense').reduce((a, r) => a + r.amount, 0);
    const cols = [
      { label: t('date'), fmt: (r) => `<span class="nowrap">${esc(r.date)}</span>` },
      { label: t('kind'), fmt: (r) => chip(r.kind) },
      { label: t('category'), k: 'category' },
      { label: t('description'), fmt: (r) => `${esc(r.description || '')}${r.party ? `<div class="small muted">${esc(r.party)}</div>` : ''}` },
    ];
    if (!opts.project_id && !opts.equipment_id) cols.push({ label: t('linked_to'), fmt: (r) => esc(r.project_name || r.equipment_code || t('general')) });
    if (opts.project_id) cols.push({ label: t('wbs_item'), fmt: (r) => esc(r.wbs_name || r.equipment_code || '') });
    if (opts.equipment_id) cols.push({ label: t('project'), fmt: (r) => esc(r.project_name || '') });
    cols.push({ label: t('amount'), cls: 'n', fmt: (r) => `<span class="${r.kind === 'income' ? 'pos' : 'neg'}">${r.currency && r.currency !== (state.me?.company?.currency || 'IQD') ? `${curMoney(r.orig_amount, r.currency)}<div class="small muted">${money(r.amount)}</div>` : money(r.amount)}</span>` });
    if (opts.canWrite) cols.push({ label: '', fmt: (r) => r.source === 'payroll' ? '' : `<button class="btn sm" data-e="${r.id}">${t('edit')}</button> <button class="btn sm d" data-d="${r.id}">${t('del')}</button>` });
    $('.lg-sum', el).innerHTML = `<span class="chip green">${t('incomes')}: ${money(inc)}</span><span class="chip red">${t('expenses')}: ${money(exp)}</span><span class="chip ${inc - exp >= 0 ? 'blue' : 'red'}">${t('profit')}: ${money(inc - exp)}</span>`;
    $('.lg-t', el).innerHTML = table(rows, cols);
    el.querySelectorAll('[data-d]').forEach((b) => (b.onclick = () => confirmDel(async () => { await api('/transactions/' + b.dataset.d, { method: 'DELETE' }); toast(t('deleted')); load(); opts.onChange?.(); })));
    el.querySelectorAll('[data-e]').forEach((b) => (b.onclick = () => edit(rows.find((r) => r.id == b.dataset.e))));
    el._rows = rows;
  };
  const edit = async (row) => {
    const projects = opts.project_id || opts.equipment_id ? [] : await projectsList();
    const kind = row?.kind || 'expense';
    const fields = [
      { name: 'kind', label: t('kind'), type: 'select', blank: false, options: [['expense', t('expense')], ['income', t('income')]], value: kind },
      { name: 'date', label: t('date'), type: 'date', required: true, value: row?.date || today() },
      { name: 'amount', label: `${t('amount')}`, type: 'number', required: true, value: row?.orig_amount ?? row?.amount, attrs: 'min="0" step="any"' },
      { name: 'currency', label: t('currency'), type: 'select', blank: false, options: [['IQD', t('iqd')], ['USD', t('usd')]], value: row?.currency || state.me?.company?.currency || 'IQD' },
      { name: 'fx_rate', label: t('usd_rate'), type: 'number', attrs: 'step="any" min="0"', help: t('fx_help') },
      { name: 'category', label: t('category'), value: row?.category, attrs: 'list="cats"' },
      { name: 'description', label: t('description'), value: row?.description, full: true },
      { name: 'party', label: t('party'), value: row?.party }, { name: 'reference', label: t('reference'), value: row?.reference },
    ];
    if (opts.wbs?.length) fields.push({ name: 'wbs_id', label: t('wbs_item'), type: 'select', options: opts.wbs.map((w) => [w.id, `${w.code} ${w.name}`]), value: row?.wbs_id });
    if (!opts.project_id && !opts.equipment_id) fields.push({ name: 'project_id', label: t('project'), type: 'select', blank: t('general'), options: projects.map((p) => [p.id, p.name]), value: row?.project_id });
    const m = modal({
      title: row ? t('edit') : t('new_tx'), fields, html: `<datalist id="cats">${[...EXP_CATS, ...INC_CATS].map((c) => `<option value="${esc(c)}">`).join('')}</datalist>`,
      onSubmit: async (v) => {
        if (opts.project_id) v.project_id = opts.project_id;
        if (opts.equipment_id) v.equipment_id = opts.equipment_id;
        let res;
        if (row) await api('/transactions/' + row.id, { method: 'PUT', body: v }); else res = await api('/transactions', { method: 'POST', body: v });
        toast(res?.pending ? t('sent_for_approval') : t('saved')); load(); opts.onChange?.();
      },
    });
    const cs = m.form.elements.currency, fx = m.form.elements.fx_rate;
    const base = state.me?.company?.currency || 'IQD';
    api('/fx-settings').then((f) => { if (!fx.value) fx.value = row?.currency && row.currency !== base ? (base === 'IQD' ? row.fx_rate : 1 / row.fx_rate) : f.usd_rate; }).catch(() => {});
    const upd = () => (fx.closest('label').style.display = cs.value !== base ? '' : 'none'); cs.onchange = upd; upd();
  };
  el.innerHTML = `${opts.filters !== false ? `<div class="filters">
      <label class="f">${t('from')}<input type="date" data-q="from"></label><label class="f">${t('to')}<input type="date" data-q="to"></label>
      <label class="f">${t('kind')}<select data-q="kind"><option value="">${t('all')}</option><option value="income">${t('incomes')}</option><option value="expense">${t('expenses')}</option></select></label>
      ${opts.scopeFilter ? `<label class="f">${t('scope_f')}<select data-q="scope"><option value="">${t('all')}</option><option value="general">${t('general')}</option></select></label>` : ''}
      <label class="f">${t('search').replace('…', '')}<input type="search" data-q="q" placeholder="${t('search')}"></label>
      <span style="margin-inline-start:auto;display:flex;gap:8px">${opts.canWrite ? `<button class="btn p" data-add>${icon('plus')} ${t('new_tx')}</button>` : ''}<button class="btn" data-print>${icon('print')}</button><button class="btn" data-xls>${icon('down2')} Excel</button></span></div>` : ''}
    <div class="lg-sum" style="display:flex;gap:8px;flex-wrap:wrap;margin-bottom:12px"></div><div class="card p0 lg-t"></div>`;
  el.querySelectorAll('[data-q]').forEach((i) => (i.onchange = () => { q[i.dataset.q] = i.value; load(); }));
  const add = el.querySelector('[data-add]'); if (add) add.onclick = () => edit(null);
  const xl = el.querySelector('[data-xls]');
  if (xl) xl.onclick = () => { const p = new URLSearchParams({ lang: document.documentElement.lang }); if (opts.project_id) p.set('project_id', opts.project_id); if (opts.equipment_id) p.set('equipment_id', opts.equipment_id); for (const k of ['from', 'to', 'kind']) if (q[k]) p.set(k, q[k]); download('/export/transactions?' + p, 'transactions.xlsx').catch((e) => toast(e.message)); };
  const pr = el.querySelector('[data-print]');
  if (pr) pr.onclick = () => printDoc(opts.title || t('ledger'), `<p>${esc([q.from && `${t('from')} ${q.from}`, q.to && `${t('to')} ${q.to}`].filter(Boolean).join(' '))}</p>${$('.lg-sum', el).outerHTML}<br>${$('.lg-t', el).innerHTML.replace(/<button[^>]*>.*?<\/button>/g, '')}`);
  await load();
  return { reload: load, add: () => edit(null) };
}
