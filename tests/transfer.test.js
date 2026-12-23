import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createUser, login, postForm, start } from './helpers.js';
import { BOOKS_DIR, db } from '../src/db.js';

const demo = await readFile(new URL('./fixtures/demo.epub', import.meta.url));
const KINDLE = 'Mozilla/5.0 (X11; U; Linux armv7l like Android; en-us) AppleWebKit/531.2+ Safari/531.2+ Kindle/3.0+';
const KOBO = 'Mozilla/5.0 (Linux; U; Android 2.0; en-us;) AppleWebKit/538.1 Mobile Safari/538.1 (Kobo Touch 0373/4.38.21908)';

describe('transfer codes', () => {
  let baseUrl;
  let close;
  let cookie;
  const bookId = randomUUID();

  before(async () => {
    ({ baseUrl, close } = start());
    const userId = await createUser('reader@example.com');
    cookie = await login(baseUrl, 'reader@example.com');
    await writeFile(join(BOOKS_DIR, bookId), demo);
    db.prepare(`
      INSERT INTO books (id, owner_id, title, author, format, original_filename, size_bytes, sha256)
      VALUES (?, ?, 'Demo Book', 'Jane Doe', 'epub', 'demo.epub', ?, 'x')
    `).run(bookId, userId, demo.length);
  });

  after(() => close());

  async function newCode() {
    await postForm(`${baseUrl}/books/${bookId}/code`, {}, cookie);
    return db.prepare('SELECT code FROM transfer_codes WHERE book_id = ?').get(bookId).code;
  }

  const postCode = (ebookCode, userAgent = 'test') => fetch(`${baseUrl}/r`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'User-Agent': userAgent },
    body: new URLSearchParams({ ebookCode }),
  });

  it('shows a 6-letter code without I, L or O on the book page', async () => {
    const code = await newCode();
    assert.match(code, /^[A-HJKMNP-Z]{6}$/);
    const page = await (await fetch(`${baseUrl}/books/${bookId}`, { headers: { cookie } })).text();
    assert.match(page, new RegExp(`${code.slice(0, 3)}-${code.slice(3)}`));
  });

  it('shows the book for a code typed in lowercase, with a dash and spaces', async () => {
    const code = await newCode();
    const res = await postCode(` ${code.slice(0, 3).toLowerCase()}-${code.slice(3)} `);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /Demo Book/);
    assert.match(html, new RegExp(`href="/r/${code}/download"`));
  });

  it('downloads the book with a proper name and counts the download', async () => {
    const code = await newCode();
    const res = await fetch(`${baseUrl}/r/${code.toLowerCase()}/download`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/epub\+zip/);
    assert.match(res.headers.get('content-disposition'), /^attachment; filename="Jane Doe - Demo Book\.epub"/);
    const body = Buffer.from(await res.arrayBuffer());
    assert.equal(Number(res.headers.get('content-length')), body.length);
    assert.equal(body.subarray(0, 2).toString(), 'PK');
    assert.equal(db.prepare('SELECT download_count FROM transfer_codes WHERE code = ?').get(code).download_count, 1);
  });

  it('warns when the e-reader may not open the format', async () => {
    const code = await newCode();
    assert.match(await (await postCode(code, KINDLE)).text(), /This Kindle may not open EPUB files/);
    assert.doesNotMatch(await (await postCode(code, KOBO)).text(), /may not open/);
  });

  it('replaces the previous code when a new one is created', async () => {
    const old = await newCode();
    const fresh = await newCode();
    assert.equal((await postCode(old)).status, 404);
    assert.equal((await postCode(fresh)).status, 200);
  });

  it('refuses an expired or cancelled code', async () => {
    const expired = await newCode();
    db.prepare("UPDATE transfer_codes SET expires_at = '2000-01-01T00:00:00.000Z' WHERE code = ?").run(expired);
    assert.equal((await postCode(expired)).status, 404);

    const cancelled = await newCode();
    await postForm(`${baseUrl}/books/${bookId}/code/delete`, {}, cookie);
    assert.equal((await postCode(cancelled)).status, 404);
  });

  it('returns the form with an error for an unknown code, without echoing it', async () => {
    const res = await postCode('<script>alert(1)</script>');
    assert.equal(res.status, 404);
    const html = await res.text();
    assert.match(html, /Unknown or expired code/);
    assert.match(html, /<form method="POST" action="\/r">/);
    assert.doesNotMatch(html, /<script>/);
  });

  it('limits failed attempts to 10 per minute', async () => {
    const statuses = [];
    for (let i = 0; i < 10; i++) statuses.push((await postCode('ZZZZZZ')).status);
    assert.ok(statuses.includes(429));
  });
});
