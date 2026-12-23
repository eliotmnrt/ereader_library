import { statSync } from 'node:fs';
import { join } from 'node:path';
import express from 'express';
import cookieSession from 'cookie-session';
import { router as authRouter, loadUser, requireAdmin, requireUser } from './auth.js';
import { router as booksRouter } from './books.js';
import { router as adminRouter } from './admin.js';

const ASSETS_DIR = join(import.meta.dirname, '..', 'assets');

if (!process.env.SESSION_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('SESSION_SECRET is not set');
}

const app = express();

app.set('view engine', 'ejs');
app.set('views', join(import.meta.dirname, 'views'));
// In production the app is only reachable through the Tailscale proxy
app.set('trust proxy', 1);
app.locals.formatSize = formatSize;

app.use(express.urlencoded({ extended: false }));
app.use('/css', express.static(join(import.meta.dirname, '..', 'node_modules', '@picocss', 'pico', 'css')));

app.use(cookieSession({
  name: 'session',
  keys: [process.env.SESSION_SECRET || 'dev-secret'],
  maxAge: 30 * 24 * 3600 * 1000,
  sameSite: 'lax',
}));
app.use((req, res, next) => {
  req.sessionOptions.secure = req.secure;
  next();
});
app.use(loadUser);

// Demo data until real transfer codes exist (brick 8): one hard-coded code -> one book
const DEMO_BOOKS = {
  KXHTRP: { title: 'Demo Book', author: 'Jane Doe', format: 'EPUB', file: join(ASSETS_DIR, 'demo.epub') },
};

// "kxh-trp", " KXH TRP " -> "KXHTRP"
function normalizeCode(input) {
  return String(input ?? '').toUpperCase().replace(/[^A-Z]/g, '');
}

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

// "Jane Doe - Demo Book.epub"
function downloadName(book) {
  return `${book.author} - ${book.title}.${book.format.toLowerCase()}`;
}

function renderUnknownCode(res) {
  // The user's input is never echoed back
  res.status(404).render('r/form', { error: 'Unknown or expired code.' });
}

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK' });
});

app.get('/r', (req, res) => {
  res.render('r/form', { error: null });
});

app.post('/r', (req, res) => {
  const code = normalizeCode(req.body?.ebookCode);
  const book = DEMO_BOOKS[code];
  if (!book) return renderUnknownCode(res);

  res.render('r/book', { book, code, size: formatSize(statSync(book.file).size) });
});

app.get('/r/:code/download', (req, res) => {
  const code = normalizeCode(req.params.code);
  const book = DEMO_BOOKS[code];
  if (!book) return renderUnknownCode(res);

  // Sets Content-Disposition: attachment; filename="..." and Content-Type from the extension
  res.download(book.file, downloadName(book));
});

app.use(authRouter);
app.use(booksRouter);
app.use('/admin', requireUser, requireAdmin, adminRouter);

export default app;
