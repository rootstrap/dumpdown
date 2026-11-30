import Database from 'better-sqlite3';
import { existsSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';

describe('server init hook', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.unstubAllEnvs();
		cleanup();
	});

	it('creates and migrates an empty database at DATABASE_PATH on startup', async () => {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.resetModules();

		const { init } = await import('./hooks.server');
		await init();

		expect(existsSync(tmp.path)).toBe(true);
		const db = new Database(tmp.path, { readonly: true });
		const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").pluck().all();
		db.close();
		expect(tables).toEqual(
			expect.arrayContaining([
				'dumps',
				'tasks',
				'time_entries',
				'categories',
				'category_rules',
				'settings'
			])
		);
	});
});
