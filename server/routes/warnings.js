// Early warnings and the weekly report: settings, preview, send now.
import { Router } from 'express';
import { getSetting, setSetting, audit, rolePerms } from '../db.js';
import { can, canSeeProject } from '../auth.js';
import { todayStr } from '../calc.js';
import { allWarnings, projectWarnings, warnSettings, WARN_DEFAULTS } from '../warnings.js';
import { buildWeekly, weeklyHtml, weeklyText, weeklySettings, weeklyRecipients, sendWeekly } from '../weekly.js';
import { emailEnabled, whatsappEnabled } from '../notify.js';
import { h, fail, isDate } from '../util.js';

export const r = Router();

r.get('/warnings', can('projects'), h((req) => ({ settings: warnSettings(), projects: allWarnings((p) => canSeeProject(req.user, p.id)) })));
r.get('/projects/:id/warnings', can('projects'), h((req) => {
  if (!canSeeProject(req.user, req.params.id)) fail(403, 'forbidden');
  return projectWarnings(Number(req.params.id)) || fail(404, 'not found');
}));
r.put('/warnings/settings', can('settings', 'w'), h((req) => {
  const s = {};
  const lim = { behind_pts: [1, 100], spi_min: [0.1, 1.5], cpi_min: [0.1, 1.5], budget_pct: [50, 300], forecast_days: [0, 365] };
  for (const [k, [a, b]] of Object.entries(lim)) { const v = Number(req.body[k]); s[k] = Number.isFinite(v) && req.body[k] !== '' ? Math.min(b, Math.max(a, v)) : WARN_DEFAULTS[k]; }
  setSetting('warn_settings', s);
  audit(req.user.id, 'update', 'warn_settings');
  return s;
}));

const weeklyInfo = () => { const s = weeklySettings(); return { ...s, recipients: weeklyRecipients(s).length, email_ready: emailEnabled(), whatsapp_ready: whatsappEnabled(), roles_all: Object.keys(rolePerms()) }; };
r.get('/weekly-report/settings', can('settings', 'w'), h(() => weeklyInfo()));
r.put('/weekly-report/settings', can('settings', 'w'), h((req) => {
  const b = req.body, roles = Object.keys(rolePerms());
  setSetting('weekly_report', { enabled: !!b.enabled, day: Math.min(6, Math.max(0, Number(b.day) || 0)), hour: Math.min(23, Math.max(0, Number(b.hour) || 0)),
    roles: (Array.isArray(b.roles) ? b.roles : []).filter((x) => roles.includes(x)), user_ids: (b.user_ids || []).map(Number).filter(Boolean),
    email: !!b.email, whatsapp: !!b.whatsapp });
  audit(req.user.id, 'update', 'weekly_report');
  return weeklyInfo();
}));
r.get('/weekly-report', can('reports'), h((req) => {
  const to = isDate(req.query.to) ? req.query.to : todayStr(), lang = req.query.lang === 'en' ? 'en' : 'ar';
  const d = buildWeekly(to, (pid) => canSeeProject(req.user, pid));
  return { from: d.from, to: d.to, html: weeklyHtml(d, lang), text: weeklyText(d, lang), levels: d.projects.map((p) => ({ id: p.id, name: p.name, level: p.level })) };
}));
r.post('/weekly-report/send', can('settings', 'w'), h(async (req) => {
  const to = isDate(req.body.to) ? req.body.to : todayStr();
  const out = await sendWeekly(to);
  audit(req.user.id, 'send', 'weekly_report', null, JSON.stringify(out));
  return out;
}));
