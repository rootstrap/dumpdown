import Database from 'better-sqlite3';
import { afterEach, describe, expect, it } from 'vitest';
import { bundledMigrations, migrate, parseMigrations } from './migrate';
import { openDatabase, resolveDatabasePath } from './open';
import { createTestDb, tempDbPath } from '../testing/db';

const EXPECTED_TABLES = [
	'calendars',
	'categories',
	'category_rules',
	'dumps',
	'proposals',
	'schema_migrations',
	'settings',
	'tasks',
	'time_entries'
];

function tableNames(db: Database.Database): string[] {
	return db
		.prepare(
			"SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name"
		)
		.pluck()
		.all() as string[];
}

describe('parseMigrations', () => {
	it('sorts by numeric version and extracts names', () => {
		const result = parseMigrations({
			'./migrations/010_ten.sql': 'b',
			'./migrations/002_two.sql': 'a'
		});
		expect(result).toEqual([
			{ version: 2, name: 'two', sql: 'a' },
			{ version: 10, name: 'ten', sql: 'b' }
		]);
	});

	it('rejects badly named files and duplicate versions', () => {
		expect(() => parseMigrations({ './migrations/initial.sql': '' })).toThrow(/Invalid/);
		expect(() =>
			parseMigrations({ './migrations/001_a.sql': '', './migrations/1_b.sql': '' })
		).toThrow(/Duplicate/);
	});

	it('bundles the initial migration', () => {
		expect(bundledMigrations[0]).toMatchObject({ version: 1, name: 'initial' });
	});
});

describe('migrate', () => {
	it('creates the full schema on an empty database', () => {
		const db = new Database(':memory:');
		const applied = migrate(db);
		expect(applied).toEqual(bundledMigrations.map((m) => m.version));
		expect(tableNames(db)).toEqual(EXPECTED_TABLES);
	});

	it('is a no-op when run again', () => {
		const db = createTestDb();
		expect(migrate(db)).toEqual([]);
		expect(db.prepare('SELECT COUNT(*) FROM schema_migrations').pluck().get()).toBe(
			bundledMigrations.length
		);
	});

	it('applies only new migrations', () => {
		const db = createTestDb();
		const extra = { version: 9999, name: 'extra', sql: 'CREATE TABLE extra (id INTEGER)' };
		expect(migrate(db, [...bundledMigrations, extra])).toEqual([9999]);
		expect(tableNames(db)).toContain('extra');
	});

	it('rolls back a failing migration', () => {
		const db = createTestDb();
		const bad = {
			version: 9999,
			name: 'bad',
			sql: 'CREATE TABLE half (id INTEGER); INSERT INTO missing VALUES (1);'
		};
		expect(() => migrate(db, [...bundledMigrations, bad])).toThrow();
		expect(tableNames(db)).not.toContain('half');
		expect(db.prepare('SELECT version FROM schema_migrations').pluck().all()).not.toContain(9999);
	});
});

describe('schema', () => {
	it('stores time entries from each source and rejects unknown ones', () => {
		const db = createTestDb();
		const insert = db.prepare(
			'INSERT INTO time_entries (source, start_at, end_at, title, project, external_id) VALUES (?, ?, ?, ?, ?, ?)'
		);
		for (const source of ['calendar', 'timer', 'manual']) {
			insert.run(source, '2026-11-01T09:00:00Z', '2026-11-01T10:00:00Z', 'Work', 'dd', null);
		}
		expect(db.prepare('SELECT COUNT(*) FROM time_entries').pluck().get()).toBe(3);
		expect(() =>
			insert.run('guess', '2026-11-01T09:00:00Z', '2026-11-01T10:00:00Z', 'x', null, null)
		).toThrow(/CHECK/);
	});

	it('deduplicates calendar events by external id', () => {
		const db = createTestDb();
		const insert = db.prepare(
			"INSERT INTO time_entries (source, start_at, external_id) VALUES ('calendar', '2026-11-01T09:00:00Z', ?)"
		);
		insert.run('evt-1');
		expect(() => insert.run('evt-1')).toThrow(/UNIQUE/);
	});

	it('enforces foreign keys', () => {
		const db = createTestDb();
		expect(() =>
			db.prepare("INSERT INTO category_rules (category_id, pattern) VALUES (42, 'x')").run()
		).toThrow(/FOREIGN KEY/);
	});
});

describe('openDatabase', () => {
	let cleanup = () => {};
	afterEach(() => cleanup());

	it('creates a missing directory and migrates a new database file', () => {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		const db = openDatabase(tmp.path);
		expect(tableNames(db)).toEqual(EXPECTED_TABLES);
		db.close();

		const reopened = openDatabase(tmp.path);
		expect(migrate(reopened)).toEqual([]);
		reopened.close();
	});
});

describe('resolveDatabasePath', () => {
	it('uses DATABASE_PATH when set and the default otherwise', () => {
		expect(resolveDatabasePath({ DATABASE_PATH: '/data/x.db' })).toBe('/data/x.db');
		expect(resolveDatabasePath({})).toBe('./data/dumpdown.db');
	});
});
