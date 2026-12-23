import { createHash, randomInt, randomUUID } from 'node:crypto';
import { readFile, rename, rm, writeFile } from 'node:fs/promises';
import { basename, extname, join } from 'node:path';
import { promisify } from 'node:util';
import express from 'express';
import multer from 'multer';
import { BOOKS_DIR, COVERS_DIR, TMP_DIR, db } from './db.js';
import { detectFormat, extractMetadata } from './metadata.js';
import { requireUser } from './auth.js';

const MB = 1024 * 1024;
const QUOTA = Number(process.env.QUOTA_BYTES) || 5 * 1024 * MB;

// Letters only, as e-reader keyboards open on letters; I, L and O are left out as they look like 1 and 0
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_MINUTES = 15;

const upload = promisify(multer({
  dest: TMP_DIR,
  limits: { fileSize: 200 * MB },
  defParamCharset: 'utf8',
}).array('files', 20));

const SORTS = {
  recent: 'created_at DESC',
  title: 'title COLLATE NOCASE',
  author: 'author IS NULL, author COLLATE NOCASE, title COLLATE NOCASE',
};

export const router = express.Router();

router.use('/books', requireUser);

router.param('id', (req, res, next, id) => {
  req.book = db.prepare('SELECT * FROM books WHERE id = ? AND owner_id = ?').get(id, req.user.id);
  if (!req.book) return res.status(404).send('Not found');
  next();
});

router.get('/', requireUser, (req, res) => {
  const q = req.query.q?.trim() ?? '';
  const sort = SORTS[req.query.sort] ? req.query.sort : 'recent';
  const books = db.prepare(`
    SELECT * FROM books
    WHERE owner_id = ? AND (title LIKE ? OR author LIKE ?)
    ORDER BY ${SORTS[sort]}
  `).all(req.user.id, `%${q}%`, `%${q}%`);

  const messages = req.session.messages ?? [];
  req.session.messages = undefined;

  res.render('books/index', { books, q, sort, messages, used: usedBytes(req.user.id), quota: QUOTA });
});

router.post('/books', async (req, res) => {
  try {
    await upload(req, res);
  } catch (err) {
    if (err.code !== 'LIMIT_FILE_SIZE') throw err;
    req.session.messages = ['Files must be smaller than 200 MB.'];
    return res.redirect('/');
  }

  const messages = [];
  for (const file of req.files ?? []) messages.push(await addBook(req.user, file));
  req.session.messages = messages;
  res.redirect('/');
});

router.get('/books/:id', (req, res) => {
  const code = db.prepare('SELECT * FROM transfer_codes WHERE book_id = ? AND expires_at > ?')
    .get(req.book.id, new Date().toISOString());
  res.render('books/show', { book: req.book, code });
});

// A book has one code at a time: a new code replaces the previous one
router.post('/books/:id/code', (req, res) => {
  const code = Array.from({ length: 6 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
  db.prepare('DELETE FROM transfer_codes WHERE book_id = ? OR expires_at <= ?').run(req.book.id, new Date().toISOString());
  db.prepare('INSERT INTO transfer_codes (code, book_id, expires_at) VALUES (?, ?, ?)')
    .run(code, req.book.id, new Date(Date.now() + CODE_MINUTES * 60 * 1000).toISOString());
  res.redirect(`/books/${req.book.id}`);
});

router.post('/books/:id/code/delete', (req, res) => {
  db.prepare('DELETE FROM transfer_codes WHERE book_id = ?').run(req.book.id);
  res.redirect(`/books/${req.book.id}`);
});

router.post('/books/:id', (req, res) => {
  const title = req.body.title?.trim();
  if (title) {
    db.prepare('UPDATE books SET title = ?, author = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?')
      .run(title, req.body.author?.trim() || null, req.book.id);
  }
  res.redirect(`/books/${req.book.id}`);
});

router.post('/books/:id/delete', async (req, res) => {
  db.prepare('DELETE FROM books WHERE id = ?').run(req.book.id);
  await rm(join(BOOKS_DIR, req.book.id), { force: true });
  await rm(join(COVERS_DIR, req.book.id), { force: true });
  res.redirect('/');
});

router.get('/books/:id/download', (req, res) => {
  sendBook(res, req.book);
});

router.get('/books/:id/cover', (req, res) => {
  if (!req.book.cover_type) return res.status(404).send('Not found');
  res.type(req.book.cover_type).sendFile(join(COVERS_DIR, req.book.id));
});

function usedBytes(userId) {
  return db.prepare('SELECT COALESCE(SUM(size_bytes), 0) AS total FROM books WHERE owner_id = ?').get(userId).total;
}

// Files are stored without extension, so the type and the name ("Jane Doe - Demo Book.epub") come from the book
export function sendBook(res, book) {
  const name = book.author ? `${book.author} - ${book.title}` : book.title;
  res.type(book.format).download(join(BOOKS_DIR, book.id), `${name.replace(/[\\/]/g, '-')}.${book.format}`);
}

async function addBook(user, file) {
  const name = file.originalname;
  try {
    const data = await readFile(file.path);
    const format = detectFormat(data, name);
    if (!format) return `${name}: not an EPUB, PDF, MOBI or AZW3 file.`;

    const sha256 = createHash('sha256').update(data).digest('hex');
    if (db.prepare('SELECT 1 FROM books WHERE owner_id = ? AND sha256 = ?').get(user.id, sha256)) {
      return `${name}: already in your library.`;
    }
    if (usedBytes(user.id) + data.length > QUOTA) return `${name}: not enough space left.`;

    const meta = await extractMetadata(data, format);
    const id = randomUUID();
    await rename(file.path, join(BOOKS_DIR, id));
    if (meta.cover) await writeFile(join(COVERS_DIR, id), meta.cover.data);

    db.prepare(`
      INSERT INTO books (id, owner_id, title, author, format, original_filename, cover_type, size_bytes, sha256)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, user.id, meta.title || basename(name, extname(name)), meta.author || null, format, name,
      meta.cover?.type ?? null, data.length, sha256);

    return `${name}: added.`;
  } finally {
    await rm(file.path, { force: true });
  }
}
