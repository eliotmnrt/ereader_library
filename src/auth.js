import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { db } from './db.js';

const scryptAsync = promisify(scrypt);
const INVITATION_DAYS = 7;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const key = await scryptAsync(password, salt, 64);
  return `${salt.toString('hex')}:${key.toString('hex')}`;
}

async function checkPassword(password, stored) {
  const [salt, key] = stored.split(':');
  const derived = await scryptAsync(password, Buffer.from(salt, 'hex'), 64);
  return timingSafeEqual(derived, Buffer.from(key, 'hex'));
}

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export function createInvitation(role = 'user', createdBy = null) {
  const token = randomBytes(24).toString('base64url');
  const expiresAt = new Date(Date.now() + INVITATION_DAYS * 24 * 3600 * 1000).toISOString();
  db.prepare('INSERT INTO invitations (id, token_hash, role, created_by, expires_at) VALUES (?, ?, ?, ?, ?)')
    .run(randomUUID(), hashToken(token), role, createdBy, expiresAt);
  return token;
}

function findInvitation(token) {
  return db.prepare('SELECT * FROM invitations WHERE token_hash = ? AND used_at IS NULL AND expires_at > ?')
    .get(hashToken(token), new Date().toISOString());
}

// The user is read again on every request, so deactivating an account logs it out at once
export function loadUser(req, res, next) {
  const id = req.session?.userId;
  req.user = id ? db.prepare('SELECT * FROM users WHERE id = ? AND is_active = 1').get(id) : undefined;
  res.locals.user = req.user;
  next();
}

export function requireUser(req, res, next) {
  if (!req.user) return res.redirect('/login');
  next();
}

export function requireAdmin(req, res, next) {
  if (req.user?.role !== 'admin') return res.status(403).send('Forbidden');
  next();
}

export const router = express.Router();

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 10, skipSuccessfulRequests: true });

router.get('/login', (req, res) => {
  res.render('auth/login', { error: null });
});

router.post('/login', loginLimiter, async (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE email = ? AND is_active = 1').get(req.body.email ?? '');
  if (!user || !(await checkPassword(req.body.password ?? '', user.password_hash))) {
    return res.status(401).render('auth/login', { error: 'Wrong email or password.' });
  }
  req.session.userId = user.id;
  res.redirect('/');
});

router.post('/logout', (req, res) => {
  req.session = null;
  res.redirect('/login');
});

router.get('/invite/:token', (req, res) => {
  if (!findInvitation(req.params.token)) return res.status(404).render('auth/invite', { invalid: true });
  res.render('auth/invite', { invalid: false, error: null });
});

router.post('/invite/:token', async (req, res) => {
  const invitation = findInvitation(req.params.token);
  if (!invitation) return res.status(404).render('auth/invite', { invalid: true });

  const email = req.body.email?.trim();
  const displayName = req.body.display_name?.trim();
  const password = req.body.password ?? '';
  const error = !email || !displayName || password.length < 8
    ? 'All fields are required, and the password needs at least 8 characters.'
    : db.prepare('SELECT 1 FROM users WHERE email = ?').get(email) && 'This email is already used.';
  if (error) return res.status(400).render('auth/invite', { invalid: false, error });

  const id = randomUUID();
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(id, email, displayName, await hashPassword(password), invitation.role);
  db.prepare('UPDATE invitations SET used_by = ?, used_at = ? WHERE id = ?')
    .run(id, new Date().toISOString(), invitation.id);

  req.session.userId = id;
  res.redirect('/');
});
