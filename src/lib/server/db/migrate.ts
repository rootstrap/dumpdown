import type { Database } from 'better-sqlite3';

export interface Migration {
	version: number;
	name: string;
	sql: string;
}

const FILE_PATTERN = /(?:^|\/)(\d+)_([\w-]+)\.sql$/;

/** Turn a `{ path: sql }` map of `NNN_name.sql` files into migrations sorted by version. */
export function parseMigrations(files: Record<string, string>): Migration[] {
	const migrations = Object.entries(files).map(([path, sql]) => {
		const match = FILE_PATTERN.exec(path);
		if (!match) throw new Error(`Invalid migration file name: ${path}`);
		return { version: Number(match[1]), name: match[2], sql };
	});
	migrations.sort((a, b) => a.version - b.version);
	for (let i = 1; i < migrations.length; i++) {
		if (migrations[i].version === migrations[i - 1].version) {
			throw new Error(`Duplicate migration version: ${migrations[i].version}`);
		}
	}
	return migrations;
}

/** Migrations bundled with the app from `./migrations/*.sql`. */
export const bundledMigrations: Migration[] = parseMigrations(
	import.meta.glob<string>('./migrations/*.sql', { query: '?raw', import: 'default', eager: true })
);

/**
 * Apply every migration not yet recorded in `schema_migrations`, each in its own transaction.
 * Returns the versions that were applied.
 */
export function migrate(db: Database, migrations: Migration[] = bundledMigrations): number[] {
	db.exec(`CREATE TABLE IF NOT EXISTS schema_migrations (
		version INTEGER PRIMARY KEY,
		name TEXT NOT NULL,
		applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
	)`);
	const applied = new Set(
		db
			.prepare('SELECT version FROM schema_migrations')
			.pluck()
			.all()
			.map((v) => Number(v))
	);
	const record = db.prepare('INSERT INTO schema_migrations (version, name) VALUES (?, ?)');
	const done: number[] = [];
	for (const m of migrations) {
		if (applied.has(m.version)) continue;
		db.transaction(() => {
			db.exec(m.sql);
			record.run(m.version, m.name);
		})();
		done.push(m.version);
	}
	return done;
}
