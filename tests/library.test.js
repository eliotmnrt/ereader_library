import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cookiesFrom, createUser, login, postForm, start } from './helpers.js';
import { BOOKS_DIR, db } from '../src/db.js';

const demo = await readFile(new URL('./fixtures/demo.epub', import.meta.url));

describe('library', () => {
  let baseUrl;
  let close;
  let userId;
  let cookie;

  before(async () => {
    ({ baseUrl, close } = start());
    userId = await createUser('reader@example.com');
    cookie = await login(baseUrl, 'reader@example.com');
  });

  after(() => close());

  function upload(name, data) {
    const body = new FormData();
    body.append('files', new Blob([data]), name);
    return fetch(`${baseUrl}/books`, { method: 'POST', body, headers: { cookie }, redirect: 'manual' });
  }

  // Upload messages are stored in the session, so the gallery needs the cookie the upload sent back
  async function galleryAfter(res) {
    return (await fetch(`${baseUrl}/`, { headers: { cookie: cookiesFrom(res) } })).text();
  }

  const firstBook = () => db.prepare('SELECT * FROM books WHERE owner_id = ?').get(userId);

  it('adds an EPUB with its title and author, only once', async () => {
    const html = await galleryAfter(await upload('demo.epub', demo));
    assert.match(html, /demo\.epub: added/);
    assert.match(html, /Demo Book/);
    assert.match(html, /Jane Doe/);

    assert.match(await galleryAfter(await upload('copy.epub', demo)), /copy\.epub: already in your library/);
  });

  it('rejects a file that is not an e-book', async () => {
    const html = await galleryAfter(await upload('notes.epub', 'hello'));
    assert.match(html, /notes\.epub: not an EPUB, PDF, MOBI or AZW3 file/);
  });

  it('downloads a book with a readable name', async () => {
    const res = await fetch(`${baseUrl}/books/${firstBook().id}/download`, { headers: { cookie } });
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-disposition'), /filename="Jane Doe - Demo Book\.epub"/);
    assert.equal(Buffer.from(await res.arrayBuffer()).length, demo.length);
  });

  it('searches by title or author', async () => {
    const found = await (await fetch(`${baseUrl}/?q=jane`, { headers: { cookie } })).text();
    assert.match(found, /Demo Book/);
    const none = await (await fetch(`${baseUrl}/?q=zzz`, { headers: { cookie } })).text();
    assert.match(none, /No book matches/);
  });

  it("hides a book from other users", async () => {
    await createUser('other@example.com');
    const otherCookie = await login(baseUrl, 'other@example.com');
    const res = await fetch(`${baseUrl}/books/${firstBook().id}`, { headers: { cookie: otherCookie } });
    assert.equal(res.status, 404);
  });

  it('edits then deletes a book', async () => {
    const { id } = firstBook();
    await postForm(`${baseUrl}/books/${id}`, { title: 'Renamed', author: '' }, cookie);
    assert.deepEqual({ ...db.prepare('SELECT title, author FROM books WHERE id = ?').get(id) },
      { title: 'Renamed', author: null });

    await postForm(`${baseUrl}/books/${id}/delete`, {}, cookie);
    assert.equal(firstBook(), undefined);
    assert.equal(existsSync(join(BOOKS_DIR, id)), false);
  });
});
