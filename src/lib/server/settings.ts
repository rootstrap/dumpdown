import type Database from 'better-sqlite3';

/** A JSON setting from the `settings` table, or `fallback` if unset or unreadable. */
export function getSetting<T>(db: Database.Database, key: string, fallback: T): T {
	const value = db.prepare('SELECT value FROM settings WHERE key = ?').pluck().get(key);
	if (typeof value !== 'string') return fallback;
	try {
		return JSON.parse(value) as T;
	} catch {
		return fallback;
	}
}

export function setSetting(db: Database.Database, key: string, value: unknown): void {
	db.prepare(
		`INSERT INTO settings (key, value) VALUES (?, ?)
		ON CONFLICT (key) DO UPDATE SET value = excluded.value,
			updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')`
	).run(key, JSON.stringify(value));
}
