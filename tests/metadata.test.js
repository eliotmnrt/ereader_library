import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PDFDocument } from 'pdf-lib';
import { detectFormat, extractMetadata } from '../src/metadata.js';

const u32 = (n) => {
  const buf = Buffer.alloc(4);
  buf.writeUInt32BE(n);
  return buf;
};

// Smallest file the MOBI parser accepts: PalmDB header, record 0 with a MOBI header, one EXTH record
function fakeMobi(title, author) {
  const authorBytes = Buffer.from(author);
  const exth = Buffer.concat([Buffer.from('EXTH'), u32(0), u32(1), u32(100), u32(8 + authorBytes.length), authorBytes]);
  const record0 = Buffer.alloc(16 + 232);
  record0.write('MOBI', 16);
  record0.writeUInt32BE(232, 20);
  record0.writeUInt32BE(65001, 28);
  record0.writeUInt32BE(record0.length + exth.length, 84);
  record0.writeUInt32BE(Buffer.byteLength(title), 88);
  record0.writeUInt32BE(0x40, 128);
  const palmDb = Buffer.alloc(86);
  palmDb.write('BOOKMOBI', 60);
  palmDb.writeUInt32BE(palmDb.length, 78);
  return Buffer.concat([palmDb, record0, exth, Buffer.from(title)]);
}

describe('metadata', () => {
  it('reads title and author from an EPUB', async () => {
    const data = await readFile(new URL('./fixtures/demo.epub', import.meta.url));
    assert.equal(detectFormat(data, 'demo.epub'), 'epub');
    assert.deepEqual(await extractMetadata(data, 'epub'), { title: 'Demo Book', author: 'Jane Doe', cover: undefined });
  });

  it('reads title and author from a PDF', async () => {
    const pdf = await PDFDocument.create();
    pdf.addPage();
    pdf.setTitle('A PDF');
    pdf.setAuthor('Someone');
    const data = Buffer.from(await pdf.save());
    assert.equal(detectFormat(data, 'a.pdf'), 'pdf');
    assert.deepEqual(await extractMetadata(data, 'pdf'), { title: 'A PDF', author: 'Someone' });
  });

  it('reads title and author from a MOBI, and tells AZW3 apart by extension', async () => {
    const data = fakeMobi('Le Petit Prince', 'Antoine de Saint-Exupéry');
    assert.equal(detectFormat(data, 'book.mobi'), 'mobi');
    assert.equal(detectFormat(data, 'book.AZW3'), 'azw3');
    assert.deepEqual(await extractMetadata(data, 'mobi'),
      { title: 'Le Petit Prince', author: 'Antoine de Saint-Exupéry' });
  });

  it('rejects unknown files, and survives broken ones', async () => {
    assert.equal(detectFormat(Buffer.from('hello'), 'notes.epub'), null);
    assert.deepEqual(await extractMetadata(Buffer.from('PK\x03\x04 application/epub+zip'), 'epub'), {});
  });
});
