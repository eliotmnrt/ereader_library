import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Imported before the app, so each test file gets its own empty database
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), 'ereader-test-'));
