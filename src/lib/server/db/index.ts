import type Database from 'better-sqlite3';
import { openDatabase, resolveDatabasePath } from './open';

let db: Database.Database | undefined;

/** The app-wide database, opened and migrated on first use. */
export function getDb(): Database.Database {
	db ??= openDatabase(resolveDatabasePath());
	return db;
}
