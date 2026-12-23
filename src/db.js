import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const DATA_DIR = process.env.DATA_DIR || join(import.meta.dirname, '..', 'data');
export const BOOKS_DIR = join(DATA_DIR, 'books');
export const COVERS_DIR = join(DATA_DIR, 'covers');
export const TMP_DIR = join(DATA_DIR, 'tmp');

for (const dir of [BOOKS_DIR, COVERS_DIR, TMP_DIR]) mkdirSync(dir, { recursive: true });

export const db = new DatabaseSync(join(DATA_DIR, 'library.db'));

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS users (
    id            TEXT PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE COLLATE NOCASE,
    display_name  TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role          TEXT NOT NULL DEFAULT 'user',
    is_active     INTEGER NOT NULL DEFAULT 1,
    created_at    TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS invitations (
    id          TEXT PRIMARY KEY,
    token_hash  TEXT NOT NULL UNIQUE,
    role        TEXT NOT NULL DEFAULT 'user',
    created_by  TEXT REFERENCES users,
    expires_at  TEXT NOT NULL,
    used_by     TEXT REFERENCES users,
    used_at     TEXT
  );

  CREATE TABLE IF NOT EXISTS books (
    id                TEXT PRIMARY KEY,
    owner_id          TEXT NOT NULL REFERENCES users ON DELETE CASCADE,
    title             TEXT NOT NULL,
    author            TEXT,
    format            TEXT NOT NULL,
    original_filename TEXT NOT NULL,
    cover_type        TEXT,
    size_bytes        INTEGER NOT NULL,
    sha256            TEXT NOT NULL,
    created_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at        TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (owner_id, sha256)
  );

  CREATE TABLE IF NOT EXISTS transfer_codes (
    code           TEXT PRIMARY KEY,
    book_id        TEXT NOT NULL UNIQUE REFERENCES books ON DELETE CASCADE,
    expires_at     TEXT NOT NULL,
    download_count INTEGER NOT NULL DEFAULT 0,
    created_at     TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
`);
