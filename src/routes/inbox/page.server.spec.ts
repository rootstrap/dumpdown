import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';

describe('inbox page', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.unstubAllEnvs();
		cleanup();
	});

	it('saves, lists and deletes dumps through the form actions', async () => {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.resetModules();
		const { actions, load } = await import('./+page.server');

		const submit = (action: 'create' | 'delete', fields: Record<string, string>) =>
			actions[action]({
				request: new Request('http://localhost/inbox', {
					method: 'POST',
					body: new URLSearchParams(fields)
				})
			} as Parameters<(typeof actions)[typeof action]>[0]);
		const dumps = async () =>
			((await load({} as Parameters<typeof load>[0])) as { dumps: { id: number }[] }).dumps;

		expect(await submit('create', { text: 'first' })).toEqual({ saved: true });
		expect(await submit('create', { text: '   ' })).toMatchObject({
			status: 400,
			data: { error: 'text must not be empty' }
		});
		const [dump] = await dumps();
		expect(dump).toMatchObject({ content: 'first', status: 'new' });

		expect(await submit('delete', { id: String(dump.id) })).toEqual({ deleted: dump.id });
		expect(await submit('delete', { id: String(dump.id) })).toMatchObject({ status: 404 });
		expect(await dumps()).toEqual([]);
	});
});
