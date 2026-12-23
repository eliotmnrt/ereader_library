import { join } from 'node:path';
import express from 'express';
import cookieSession from 'cookie-session';
import { router as authRouter, loadUser, requireAdmin, requireUser } from './auth.js';
import { router as booksRouter } from './books.js';
import { router as adminRouter } from './admin.js';
import { router as transferRouter } from './transfer.js';

if (!process.env.SESSION_SECRET && process.env.NODE_ENV === 'production') {
  throw new Error('SESSION_SECRET is not set');
}

const app = express();

app.set('view engine', 'ejs');
app.set('views', join(import.meta.dirname, 'views'));
// In production the app is only reachable through the Tailscale proxy
app.set('trust proxy', 1);
app.locals.formatSize = formatSize;
app.locals.siteUrl = process.env.DOMAIN_URL || 'http://localhost:3000';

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

function formatSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`;
}

app.get('/health', (req, res) => {
  res.status(200).json({ status: 'OK' });
});

app.use('/r', transferRouter);
app.use(authRouter);
app.use(booksRouter);
app.use('/admin', requireUser, requireAdmin, adminRouter);

export default app;
