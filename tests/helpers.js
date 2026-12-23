import './data-dir.js';
import { randomUUID } from 'node:crypto';
import { db } from '../src/db.js';
import { hashPassword } from '../src/auth.js';
import app from '../src/app.js';

export const PASSWORD = 'password123';

export function start() {
  const server = app.listen(0);
  return { baseUrl: `http://localhost:${server.address().port}`, close: () => server.close() };
}

export async function createUser(email, role = 'user') {
  const id = randomUUID();
  db.prepare('INSERT INTO users (id, email, display_name, password_hash, role) VALUES (?, ?, ?, ?, ?)')
    .run(id, email, email.split('@')[0], await hashPassword(PASSWORD), role);
  return id;
}

export const cookiesFrom = (res) => res.headers.getSetCookie().map((cookie) => cookie.split(';')[0]).join('; ');

export function postForm(url, fields, cookie = '') {
  return fetch(url, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', cookie },
    body: new URLSearchParams(fields),
  });
}

export async function login(baseUrl, email) {
  return cookiesFrom(await postForm(`${baseUrl}/login`, { email, password: PASSWORD }));
}
