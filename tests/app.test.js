import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { start } from './helpers.js';

describe('app', () => {
  let baseUrl;
  let close;

  before(() => ({ baseUrl, close } = start()));

  after(() => close());

  it('GET /r returns the ereader page', async () => {
    const res = await fetch(`${baseUrl}/r`);
    assert.equal(res.status, 200);
    assert.equal((await res.text()).includes('Ereader Library'), true);
  });

  it('GET /health returns OK as JSON', async () => {
    const res = await fetch(`${baseUrl}/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type'), /application\/json/);
    assert.deepEqual(await res.json(), { status: 'OK' });
  });

  it('GET unknown route returns 404', async () => {
    const res = await fetch(`${baseUrl}/nope`);
    assert.equal(res.status, 404);
  });
});
