import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';

describe('POST /api/dumps route', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.unstubAllEnvs();
		cleanup();
	});

	async function load(token: string) {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.stubEnv('DUMPDOWN_API_TOKEN', token);
		vi.resetModules();
		const { POST } = await import('./+server');
		const { getDb } = await import('#lib/server/db/index.ts');
		const { listDumps } = await import('#lib/server/dumps.ts');
		const call = (headers: Record<string, string>) =>
			POST({
				request: new Request('http://localhost/api/dumps', {
					method: 'POST',
					body: 'from shortcuts',
					headers: { 'content-type': 'text/plain', ...headers }
				})
			} as Parameters<typeof POST>[0]);
		return { call, dumps: () => listDumps(getDb()) };
	}

	it('uses DUMPDOWN_API_TOKEN and the app database', async () => {
		const { call, dumps } = await load('t0ken');
		expect((await call({ authorization: 'Bearer nope' })).status).toBe(401);
		expect((await call({ authorization: 'Bearer t0ken' })).status).toBe(201);
		expect(dumps().map((d) => d.content)).toEqual(['from shortcuts']);
	});

	it('is disabled when DUMPDOWN_API_TOKEN is empty', async () => {
		const { call, dumps } = await load('');
		expect((await call({ authorization: 'Bearer ' })).status).toBe(404);
		expect(dumps()).toEqual([]);
	});
});
