import express from 'express';
import { rateLimit } from 'express-rate-limit';
import { db } from './db.js';
import { sendBook } from './books.js';

// Formats each e-reader's browser can download and open (spec §4.4)
const READABLE = { Kobo: ['epub', 'pdf', 'mobi'], Kindle: ['mobi', 'azw3', 'pdf'] };

export const router = express.Router();

// Only failed attempts count, so guessing codes is slowed down but normal use is not
router.use(rateLimit({ windowMs: 60 * 1000, limit: 10, skipSuccessfulRequests: true }));

// "kxh-trp", " KXH TRP " -> "KXHTRP"
const normalizeCode = (input) => String(input ?? '').toUpperCase().replace(/[^A-Z]/g, '');

function findBook(input) {
  return db.prepare(`
    SELECT books.*, transfer_codes.code
    FROM transfer_codes JOIN books ON books.id = transfer_codes.book_id
    WHERE transfer_codes.code = ? AND transfer_codes.expires_at > ?
  `).get(normalizeCode(input), new Date().toISOString());
}

function renderUnknownCode(res) {
  // The user's input is never echoed back
  res.status(404).render('r/form', { error: 'Unknown or expired code.' });
}

router.get('/', (req, res) => {
  res.render('r/form', { error: null });
});

router.post('/', (req, res) => {
  const book = findBook(req.body?.ebookCode);
  if (!book) return renderUnknownCode(res);

  const device = req.get('user-agent')?.match(/Kobo|Kindle/)?.[0];
  const warning = device && !READABLE[device].includes(book.format)
    ? `This ${device} may not open ${book.format.toUpperCase()} files.`
    : null;
  res.render('r/book', { book, warning });
});

router.get('/:code/download', (req, res) => {
  const book = findBook(req.params.code);
  if (!book) return renderUnknownCode(res);

  db.prepare('UPDATE transfer_codes SET download_count = download_count + 1 WHERE code = ?').run(book.code);
  sendBook(res, book);
});
