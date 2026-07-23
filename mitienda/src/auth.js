// Minimal token auth for the merchant admin.
import crypto from 'node:crypto';
import { db, verifyPassword } from './db.js';

export function login(email, password) {
  const user = db.prepare('SELECT * FROM admin_users WHERE email = ?').get(String(email || '').toLowerCase());
  if (!user || !verifyPassword(password, user.password_hash)) return null;
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare('INSERT INTO sessions (token, user_id) VALUES (?, ?)').run(token, user.id);
  return { token, user: { id: user.id, email: user.email, name: user.name } };
}

export function logout(token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

// Express middleware — requires a valid Bearer token.
export function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'No autorizado' });
  const session = db.prepare('SELECT * FROM sessions WHERE token = ?').get(token);
  if (!session) return res.status(401).json({ error: 'Sesión inválida' });
  const user = db.prepare('SELECT id, email, name FROM admin_users WHERE id = ?').get(session.user_id);
  if (!user) return res.status(401).json({ error: 'Usuario no encontrado' });
  req.user = user;
  req.token = token;
  next();
}
