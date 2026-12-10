// Projects, WBS items (breakdown and tasks), change log, members.
import { Router } from 'express';
import { all, get, run, tx, audit } from '../db.js';
import { can, canSeeProject } from '../auth.js';
import { projectCalc } from '../calc.js';
import { notify, usersWithRole } from '../notify.js';
import { pick, insertSql, updateSql, h, fail, isDate } from '../util.js';

export const r = Router();
const PF = ['code', 'name', 'type', 'client', 'location', 'manager_id', 'contract_value', 'start_date', 'end_date', 'status', 'scope', 'description'];
const WF = ['parent_id', 'name', 'weight', 'budget', 'start_date', 'end_date', 'actual_progress', 'sort', 'assignee'];

const TEMPLATES = {
  building: [['الأعمال التحضيرية وتهيئة الموقع', 5], ['الحفريات والأسس', 15], ['الهيكل الخرساني', 30], ['أعمال البناء والجدران', 12], ['الأعمال الكهربائية', 8], ['الأعمال الصحية والميكانيكية', 10], ['التشطيبات', 17], ['الفحص والتسليم', 3]],
  road: [['المسح وتهيئة الموقع', 5], ['الأعمال الترابية', 20], ['طبقة السبيس', 15], ['شبكات تصريف الأمطار', 15], ['طبقات الإسفلت', 25], ['الأرصفة والمقرنص', 10], ['العلامات والإنارة', 7], ['الفحص والتسليم', 3]],
  supply: [['إعداد المواصفات والعروض', 10], ['التعاقد مع المورد', 10], ['التصنيع / التجهيز', 35], ['الشحن والتخليص', 20], ['التسليم والفحص', 15], ['التدريب والضمان', 10]],
};

const logP = (pid, uid, text) => run('INSERT INTO project_log(project_id,user_id,text) VALUES(?,?,?)', pid, uid, text);
const mustSee = (req, pid) => {
  if (!get('SELECT id FROM projects WHERE id = ?', pid)) fail(404, 'project not found');
  if (!canSeeProject(req.user, pid)) fail(403, 'forbidden');
};
const addDays = (s, n) => { const d = new Date(s + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

r.get('/projects', can('projects'), h((req) => {
  const rows = all(`SELECT p.*, u.name AS manager_name FROM projects p LEFT JOIN users u ON u.id = p.manager_id ORDER BY p.id DESC`)
    .filter(p => canSeeProject(req.user, p.id));
  for (const p of rows) {
    const c = projectCalc(p.id).total;
    Object.assign(p, { planned: c.planned, actual: c.actual, cost: c.cost, income: c.income, profit: c.profit, budget_total: c.budget_total });
  }
  return rows;
}));

r.post('/projects', can('projects', 'w'), h((req) => {
  const d = pick(req.body, PF);
  if (!d.name) fail(400, 'name required');
  const id = tx(() => {
    const [s, p] = insertSql('projects', d);
    const id = Number(run(s, ...p).lastInsertRowid);
    const tpl = TEMPLATES[req.body.template];
    if (tpl && isDate(d.start_date) && isDate(d.end_date) && d.end_date >= d.start_date) {
      const span = Math.round((new Date(d.end_date) - new Date(d.start_date)) / 864e5);
      let acc = 0;
      tpl.forEach(([name, w], i) => {
        const s0 = i ? Math.round(span * acc / 100 * 0.85) : 0;
        const e0 = i === tpl.length - 1 ? span : Math.max(Math.round(span * Math.min(100, acc + w * 1.6) / 100), s0 + 1);
        acc += w;
        run('INSERT INTO wbs_items(project_id,name,weight,start_date,end_date,sort) VALUES(?,?,?,?,?,?)', id, name, w, addDays(d.start_date, s0), addDays(d.start_date, e0), i);
      });
    }
    logP(id, req.user.id, 'إنشاء المشروع' + (tpl ? ` (نموذج تجزئة: ${req.body.template})` : ''));
    return id;
  });
  audit(req.user.id, 'create', 'project', id, d.name);
  if (d.manager_id && Number(d.manager_id) !== req.user.id) notify([d.manager_id], `مشروع جديد: ${d.name}`, 'تم تعيينك مديرًا للمشروع', `projects/${id}`);
  return { id };
}));

r.get('/projects/:id', can('projects'), h((req) => {
  mustSee(req, req.params.id);
  const c = projectCalc(req.params.id);
  c.project.manager_name = get('SELECT name FROM users WHERE id = ?', c.project.manager_id)?.name || null;
  c.members = all('SELECT u.id,u.name,u.role FROM user_projects up JOIN users u ON u.id = up.user_id WHERE up.project_id = ?', req.params.id);
  c.equipment = all('SELECT id,code,name,category,status FROM equipment WHERE current_project_id = ?', req.params.id);
  c.by_category = all(`SELECT category, SUM(amount) total FROM transactions WHERE project_id = ? AND kind='expense' GROUP BY category ORDER BY total DESC`, req.params.id);
  c.monthly = all(`SELECT substr(date,1,7) ym, SUM(CASE WHEN kind='income' THEN amount ELSE 0 END) income, SUM(CASE WHEN kind='expense' THEN amount ELSE 0 END) expense
    FROM transactions WHERE project_id = ? GROUP BY ym ORDER BY ym`, req.params.id);
  return c;
}));

r.put('/projects/:id', can('projects', 'w'), h((req) => {
  mustSee(req, req.params.id);
  const old = get('SELECT * FROM projects WHERE id = ?', req.params.id);
  const d = pick(req.body, PF);
  if (!Object.keys(d).length) return { ok: true };
  const [s, p] = updateSql('projects', d, req.params.id); run(s, ...p);
  if (d.scope !== undefined && d.scope !== old.scope) logP(old.id, req.user.id, 'تحديث نطاق العمل');
  if (d.status && d.status !== old.status) logP(old.id, req.user.id, `تغيير الحالة: ${old.status} ← ${d.status}`);
  else if (d.scope === undefined) logP(old.id, req.user.id, 'تعديل بيانات المشروع');
  audit(req.user.id, 'update', 'project', old.id);
  return { ok: true };
}));

r.delete('/projects/:id', can('projects', 'w'), h((req) => {
  const p = get('SELECT name FROM projects WHERE id = ?', req.params.id);
  run('DELETE FROM projects WHERE id = ?', req.params.id);
  audit(req.user.id, 'delete', 'project', req.params.id, p?.name);
  return { ok: true };
}));

r.put('/projects/:id/members', can('projects', 'w'), h((req) => {
  const pid = Number(req.params.id);
  const before = new Set(all('SELECT user_id FROM user_projects WHERE project_id = ?', pid).map(x => x.user_id));
  run('DELETE FROM user_projects WHERE project_id = ?', pid);
  const ids = (req.body.user_ids || []).map(Number).filter(Boolean);
  for (const uid of ids) run('INSERT OR IGNORE INTO user_projects(user_id,project_id) VALUES(?,?)', uid, pid);
  const name = get('SELECT name FROM projects WHERE id = ?', pid)?.name;
  notify(ids.filter(x => !before.has(x)), `تمت إضافتك إلى مشروع: ${name}`, '', `projects/${pid}`);
  return { ok: true };
}));

// ---- WBS ----
r.post('/projects/:id/wbs', can('projects', 'w'), h((req) => {
  mustSee(req, req.params.id);
  const d = pick(req.body, WF);
  if (!d.name) fail(400, 'name required');
  d.project_id = Number(req.params.id);
  if (d.sort == null) d.sort = (get('SELECT MAX(sort) m FROM wbs_items WHERE project_id = ?', d.project_id).m ?? 0) + 1;
  const [s, p] = insertSql('wbs_items', d);
  const id = Number(run(s, ...p).lastInsertRowid);
  // A leaf that gets its first child hands its budget/progress down to the child.
  if (d.parent_id) {
    const par = get('SELECT * FROM wbs_items WHERE id = ?', d.parent_id);
    if (par && get('SELECT COUNT(*) n FROM wbs_items WHERE parent_id = ?', par.id).n === 1 && req.body.inherit !== false) {
      run('UPDATE wbs_items SET budget = ?, actual_progress = ?, start_date = COALESCE(?, start_date), end_date = COALESCE(?, end_date) WHERE id = ?',
        par.budget || 0, par.actual_progress || 0, par.start_date, par.end_date, id);
    }
  }
  logP(d.project_id, req.user.id, `إضافة بند: ${d.name}`);
  return { id };
}));

r.put('/wbs/:id', can('projects', 'w'), h((req) => {
  const n = get('SELECT * FROM wbs_items WHERE id = ?', req.params.id);
  if (!n) fail(404, 'not found');
  mustSee(req, n.project_id);
  const d = pick(req.body, WF);
  if (d.actual_progress != null) d.actual_progress = Math.min(100, Math.max(0, Number(d.actual_progress) || 0));
  if (Object.keys(d).length) { const [s, p] = updateSql('wbs_items', d, n.id); run(s, ...p); }
  if (d.actual_progress != null && Number(d.actual_progress) !== Number(n.actual_progress)) logP(n.project_id, req.user.id, `إنجاز "${n.name}": ${n.actual_progress || 0}% ← ${d.actual_progress}%`);
  if (d.name && d.name !== n.name) logP(n.project_id, req.user.id, `إعادة تسمية بند: ${n.name} ← ${d.name}`);
  return { ok: true };
}));

// Engineers assigned to a project may update progress only.
r.put('/wbs/:id/progress', h((req) => {
  const n = get('SELECT * FROM wbs_items WHERE id = ?', req.params.id);
  if (!n) fail(404, 'not found');
  if (!canSeeProject(req.user, n.project_id) || !(req.user.perms.projects === 'w' || req.user.perms.reports === 'w')) fail(403, 'forbidden');
  const v = Math.min(100, Math.max(0, Number(req.body.actual_progress) || 0));
  run('UPDATE wbs_items SET actual_progress = ? WHERE id = ?', v, n.id);
  logP(n.project_id, req.user.id, `إنجاز "${n.name}": ${n.actual_progress || 0}% ← ${v}%`);
  return { ok: true };
}));

r.delete('/wbs/:id', can('projects', 'w'), h((req) => {
  const n = get('SELECT * FROM wbs_items WHERE id = ?', req.params.id);
  if (!n) fail(404, 'not found');
  mustSee(req, n.project_id);
  run('DELETE FROM wbs_items WHERE id = ?', n.id);
  logP(n.project_id, req.user.id, `حذف بند: ${n.name}`);
  return { ok: true };
}));

r.post('/wbs/:id/move', can('projects', 'w'), h((req) => {
  const n = get('SELECT * FROM wbs_items WHERE id = ?', req.params.id);
  if (!n) fail(404, 'not found');
  const sib = all('SELECT id,sort FROM wbs_items WHERE project_id = ? AND parent_id IS ? ORDER BY sort,id', n.project_id, n.parent_id);
  const i = sib.findIndex(x => x.id === n.id), j = i + (req.body.dir === 'up' ? -1 : 1);
  if (j < 0 || j >= sib.length) return { ok: true };
  [sib[i], sib[j]] = [sib[j], sib[i]];
  tx(() => sib.forEach((x, k) => run('UPDATE wbs_items SET sort = ? WHERE id = ?', k, x.id)));
  return { ok: true };
}));

// ---- change log ----
r.get('/projects/:id/log', can('projects'), h((req) => {
  mustSee(req, req.params.id);
  return all('SELECT l.*, u.name AS user_name FROM project_log l LEFT JOIN users u ON u.id = l.user_id WHERE project_id = ? ORDER BY l.id DESC LIMIT 500', req.params.id);
}));
r.post('/projects/:id/log', can('projects'), h((req) => {
  mustSee(req, req.params.id);
  if (!req.body.text) fail(400, 'text required');
  logP(req.params.id, req.user.id, String(req.body.text));
  return { ok: true };
}));

export { usersWithRole };
