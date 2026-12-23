import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { PASSWORD, cookiesFrom, createUser, login, postForm, start } from './helpers.js';
import { createInvitation } from '../src/auth.js';
import { db } from '../src/db.js';

describe('auth', () => {
  let baseUrl;
  let close;

  before(() => ({ baseUrl, close } = start()));

  after(() => close());

  it('redirects to /login when logged out', async () => {
    const res = await fetch(`${baseUrl}/`, { redirect: 'manual' });
    assert.equal(res.status, 302);
    assert.equal(res.headers.get('location'), '/login');
  });

  it('creates an account from an invitation, only once', async () => {
    const token = createInvitation('admin');
    assert.equal((await fetch(`${baseUrl}/invite/${token}`)).status, 200);

    const res = await postForm(`${baseUrl}/invite/${token}`,
      { display_name: 'Ana', email: 'ana@example.com', password: PASSWORD });
    assert.equal(res.status, 302);

    const home = await fetch(`${baseUrl}/`, { headers: { cookie: cookiesFrom(res) } });
    assert.equal(home.status, 200);
    assert.match(await home.text(), /href="\/admin"/);

    assert.equal((await fetch(`${baseUrl}/invite/${token}`)).status, 404);
  });

  it('rejects an unknown invitation', async () => {
    assert.equal((await fetch(`${baseUrl}/invite/nope`)).status, 404);
  });

  it('refuses a short password', async () => {
    const res = await postForm(`${baseUrl}/invite/${createInvitation()}`,
      { display_name: 'Eve', email: 'eve@example.com', password: 'short' });
    assert.equal(res.status, 400);
  });

  it('logs in with the right password only', async () => {
    await createUser('bob@example.com');
    const wrong = await postForm(`${baseUrl}/login`, { email: 'bob@example.com', password: 'nope' });
    assert.equal(wrong.status, 401);

    const right = await postForm(`${baseUrl}/login`, { email: 'BOB@example.com', password: PASSWORD });
    assert.equal(right.status, 302);
  });

  it('logs out a deactivated account at once', async () => {
    const id = await createUser('carl@example.com');
    const cookie = await login(baseUrl, 'carl@example.com');
    db.prepare('UPDATE users SET is_active = 0 WHERE id = ?').run(id);

    const res = await fetch(`${baseUrl}/`, { headers: { cookie }, redirect: 'manual' });
    assert.equal(res.status, 302);
  });

  it('keeps /admin for admins', async () => {
    await createUser('dan@example.com');
    const res = await fetch(`${baseUrl}/admin`, { headers: { cookie: await login(baseUrl, 'dan@example.com') } });
    assert.equal(res.status, 403);
  });
});
