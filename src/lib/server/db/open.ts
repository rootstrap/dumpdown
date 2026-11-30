import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { migrate } from './migrate';

export const DEFAULT_DATABASE_PATH = './data/dumpdown.db';

/** The database file path from `DATABASE_PATH`, falling back to `./data/dumpdown.db`. */
export function resolveDatabasePath(env: NodeJS.ProcessEnv = process.env): string {
	return env.DATABASE_PATH || DEFAULT_DATABASE_PATH;
}

/** Open (creating if needed) a SQLite database and bring its schema up to date. */
export function openDatabase(path: string): Database.Database {
	if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
	const db = new Database(path);
	db.pragma('journal_mode = WAL');
	db.pragma('foreign_keys = ON');
	migrate(db);
	return db;
}
