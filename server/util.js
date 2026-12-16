// Small helpers shared by the route files.
export const pick = (obj, fields) => {
  const o = {};
  for (const f of fields) if (obj && obj[f] !== undefined) o[f] = obj[f] === '' ? null : obj[f];
  return o;
};
export const insertSql = (table, data) => {
  const k = Object.keys(data);
  return [`INSERT INTO ${table}(${k.join(',')}) VALUES(${k.map(() => '?').join(',')})`, k.map(x => data[x])];
};
export const updateSql = (table, data, id) => {
  const k = Object.keys(data);
  return [`UPDATE ${table} SET ${k.map(x => `${x} = ?`).join(', ')} WHERE id = ?`, [...k.map(x => data[x]), id]];
};
// Wrap a handler so thrown errors become JSON 400/500 answers.
export const h = (fn) => async (req, res) => {
  try { const r = await fn(req, res); if (r !== undefined && !res.headersSent) res.json(r); }
  catch (e) {
    console.error(e);
    if (!res.headersSent) res.status(e.status || (/constraint|required|invalid/i.test(e.message) ? 400 : 500)).json({ error: e.message, ...(e.extra || {}) });
  }
};
export const fail = (status, msg, extra) => { const e = new Error(msg); e.status = status; if (extra) e.extra = extra; throw e; };
export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d\d-\d\d$/.test(s);
