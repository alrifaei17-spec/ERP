// Offline queue for site work: when there is no internet, a daily report (with photos), attendance,
// material request, stock issue, fuel fill or leave request is kept on the phone (IndexedDB) and sent
// in the same order when the connection is back. Each saved action carries an id, so the server never
// records it twice even if a send is repeated.

const DB = 'erp-offline', STORE = 'ops';
// Only these actions may wait offline. Anything else needs a connection.
export const QUEUEABLE = [/^\/daily-reports$/, /^\/attendance\/check-(in|out)$/, /^\/purchase-requests$/, /^\/stock\/issue$/, /^\/equipment\/\d+\/fuel$/, /^\/leaves$/];
export const queueable = (path, method) => method === 'POST' && QUEUEABLE.some((r) => r.test(path));

const open = () => new Promise((res, rej) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore(STORE, { keyPath: 'id' });
  r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
});
const tx = async (mode, fn) => { const db = await open(); return new Promise((res, rej) => { const t = db.transaction(STORE, mode); const out = fn(t.objectStore(STORE)); t.oncomplete = () => res(out?.result ?? out); t.onerror = () => rej(t.error); }); };

export const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'op-' + Date.now() + '-' + Math.random().toString(16).slice(2));
export const localNow = () => { const d = new Date(), p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`; };

export async function enqueue({ id, path, method, body, form }) {
  const op = { id, path, method, created: localNow(), status: 'pending' };
  if (form) op.form = [...form.entries()]; // File objects are stored as they are
  else op.body = { ...(body || {}) };
  if (/^\/attendance\//.test(path)) op.body.client_time = op.created; // the time the person actually checked in or out
  await tx('readwrite', (s) => s.put(op));
  changed();
  return op;
}
export const listOps = () => tx('readonly', (s) => s.getAll()).then((r) => (r || []).sort((a, b) => a.created.localeCompare(b.created) || a.id.localeCompare(b.id)));
export const removeOp = async (id) => { await tx('readwrite', (s) => s.delete(id)); changed(); };
const putOp = (op) => tx('readwrite', (s) => s.put(op));

const listeners = new Set();
export const onQueueChange = (fn) => listeners.add(fn);
async function changed() { const ops = await listOps().catch(() => []); for (const fn of listeners) fn(ops); }

let flushing = false;
// Sends the waiting actions in order. Stops at the first network failure; an action the server
// refuses (for example outside the site circle) is kept, marked failed, with the reason.
export async function flush(token) {
  if (flushing || !navigator.onLine || !token) return { sent: 0 };
  flushing = true;
  let sent = 0, failed = 0;
  try {
    for (const op of await listOps()) {
      if (op.status === 'failed') continue;
      const headers = { Authorization: `Bearer ${token}`, 'X-Client-Op': op.id };
      let payload;
      if (op.form) { payload = new FormData(); for (const [k, v] of op.form) payload.append(k, v); }
      else { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(op.body); }
      let res;
      try { res = await fetch('/api' + op.path, { method: op.method, headers, body: payload }); } catch { break; }
      if (res.ok) { await removeOp(op.id); sent++; continue; }
      if (res.status === 401) break;
      const data = await res.json().catch(() => ({}));
      if (res.status >= 500) break;
      Object.assign(op, { status: 'failed', error: data.error || String(res.status), data });
      await putOp(op); failed++;
    }
  } finally { flushing = false; changed(); }
  return { sent, failed };
}
