import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import { get, all, rolePerms, SCOPED_ROLES, getSetting, setSetting } from './db.js';

// The signing secret comes from env, or is generated once and stored in the database.
let SECRET = process.env.JWT_SECRET;
if (!SECRET) {
  SECRET = getSetting('jwt_secret');
  if (!SECRET) { SECRET = crypto.randomBytes(32).toString('hex'); setSetting('jwt_secret', SECRET); }
}

export const sign = (user) => jwt.sign({ uid: user.id }, SECRET, { expiresIn: '30d' });

export function authRequired(req, res, next) {
  const h = req.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : req.query.token;
  if (!token) return res.status(401).json({ error: 'unauthorized' });
  try {
    const { uid } = jwt.verify(token, SECRET);
    const user = get('SELECT id,name,email,role,phone,lang,active FROM users WHERE id = ?', uid);
    if (!user || !user.active) return res.status(401).json({ error: 'unauthorized' });
    user.perms = rolePerms()[user.role] || {};
    user.scoped = SCOPED_ROLES.includes(user.role);
    user.projectIds = user.scoped ? all('SELECT project_id FROM user_projects WHERE user_id = ?', uid).map(r => r.project_id) : null;
    req.user = user;
    next();
  } catch { return res.status(401).json({ error: 'unauthorized' }); }
}

// can('projects','w') middleware
export const can = (mod, level = 'r') => (req, res, next) => {
  const p = req.user.perms[mod];
  if (p === 'w' || (level === 'r' && p === 'r')) return next();
  res.status(403).json({ error: 'forbidden' });
};
export const has = (user, mod, level = 'r') => { const p = user.perms[mod]; return p === 'w' || (level === 'r' && p === 'r'); };

// Whether this user may see a given project.
export const canSeeProject = (user, pid) => !user.scoped || user.projectIds.includes(Number(pid));
