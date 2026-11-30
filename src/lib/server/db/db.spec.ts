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
		for (const source of ['calendar', 'timer', 'manual', 'import']) {
			insert.run(source, '2026-11-01T09:00:00Z', '2026-11-01T10:00:00Z', 'Work', 'dd', null);
		}
		expect(db.prepare('SELECT COUNT(*) FROM time_entries').pluck().get()).toBe(4);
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

	it('allows only one running timer', () => {
		const db = createTestDb();
		const insert = db.prepare(
			'INSERT INTO time_entries (source, start_at, end_at) VALUES (?, ?, ?)'
		);
		insert.run('timer', '2026-11-01T09:00:00.000Z', '2026-11-01T10:00:00.000Z');
		insert.run('timer', '2026-11-01T11:00:00.000Z', null);
		insert.run('manual', '2026-11-01T11:00:00.000Z', null);
		expect(() => insert.run('timer', '2026-11-01T12:00:00.000Z', null)).toThrow(/UNIQUE/);
	});

	it('keeps calendar entries and their cascade when rebuilding time_entries', () => {
		const db = new Database(':memory:');
		db.pragma('foreign_keys = ON');
		migrate(
			db,
			bundledMigrations.filter((m) => m.version < 5)
		);
		db.prepare("INSERT INTO calendars (id, name, url) VALUES (1, 'Work', 'https://x')").run();
		db.prepare(
			`INSERT INTO time_entries (source, calendar_id, external_id, start_at, end_at, title)
			VALUES ('calendar', 1, 'k', '2026-11-01T09:00:00.000Z', '2026-11-01T10:00:00.000Z', 'Standup')`
		).run();
		expect(migrate(db)).toContain(5);
		expect(db.prepare('SELECT calendar_id, external_id, title FROM time_entries').all()).toEqual([
			{ calendar_id: 1, external_id: 'k', title: 'Standup' }
		]);
		db.prepare('DELETE FROM calendars WHERE id = 1').run();
		expect(db.prepare('SELECT COUNT(*) FROM time_entries').pluck().get()).toBe(0);
	});

	it('keeps category rules when rebuilding category_rules', () => {
		const db = new Database(':memory:');
		db.pragma('foreign_keys = ON');
		migrate(
			db,
			bundledMigrations.filter((m) => m.version < 6)
		);
		db.prepare("INSERT INTO categories (id, name) VALUES (1, 'Work')").run();
		db.prepare(
			"INSERT INTO category_rules (category_id, field, pattern, priority) VALUES (1, 'project', 'acme', 2)"
		).run();
		expect(migrate(db)).toContain(6);
		expect(
			db.prepare('SELECT category_id, field, mode, pattern, priority FROM category_rules').all()
		).toEqual([
			{ category_id: 1, field: 'project', mode: 'keyword', pattern: 'acme', priority: 2 }
		]);
		db.prepare(
			"INSERT INTO category_rules (category_id, field, pattern) VALUES (1, 'source', 'timer')"
		).run();
		db.prepare('DELETE FROM categories WHERE id = 1').run();
		expect(db.prepare('SELECT COUNT(*) FROM category_rules').pluck().get()).toBe(0);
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
