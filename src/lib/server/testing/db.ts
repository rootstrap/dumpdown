import type Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openDatabase } from '../db/open';

/** A fresh, fully migrated in-memory database. */
export function createTestDb(): Database.Database {
	return openDatabase(':memory:');
}

/** A path for a database file inside a new temp directory, plus a cleanup function. */
export function tempDbPath(): { path: string; cleanup: () => void } {
	const dir = mkdtempSync(join(tmpdir(), 'dumpdown-test-'));
	return {
		path: join(dir, 'nested', 'dumpdown.db'),
		cleanup: () => rmSync(dir, { recursive: true, force: true })
	};
}
