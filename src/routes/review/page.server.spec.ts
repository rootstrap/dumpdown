import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ReviewItem } from '#lib/server/proposals.ts';
import { tempDbPath } from '#lib/server/testing/db.ts';

/** Run a form action with a POSTed form body. */
function submit(action: (event: never) => unknown, fields: Record<string, string> = {}) {
	const request = new Request('http://localhost/review', {
		method: 'POST',
		body: new URLSearchParams(fields)
	});
	return action({ request } as never);
}

describe('review and tasks pages', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		cleanup();
	});

	it('triages new dumps, accepts edits, rejects, and lists tasks', async () => {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.stubEnv('LLM_BASE_URL', 'http://llm.test/v1');
		vi.stubEnv('LLM_MODEL', 'test-model');
		const llm = vi.fn<typeof fetch>(() =>
			Promise.resolve(
				Response.json({
					choices: [
						{
							message: {
								content:
									'```json\n[{"title": "Call plumber", "project": "Home"}, {"title": "Nap"}]\n```'
							}
						}
					]
				})
			)
		);
		vi.stubGlobal('fetch', llm);
		vi.resetModules();

		const { getDb } = await import('#lib/server/db/index.ts');
		const { createDump, getDump } = await import('#lib/server/dumps.ts');
		const review = await import('./+page.server');
		const tasks = await import('../tasks/+page.server');
		const dump = createDump(getDb(), 'leak in the kitchen, so tired');

		const load = () =>
			review.load({} as Parameters<typeof review.load>[0]) as {
				queue: ReviewItem[];
				untriaged: number;
			};

		expect(load()).toMatchObject({ queue: [], untriaged: 1, llm: { model: 'test-model' } });

		expect(await submit(review.actions.triageAll)).toEqual({
			summary: { triaged: 1, proposed: 2, failed: [] }
		});
		expect(llm).toHaveBeenCalledWith('http://llm.test/v1/chat/completions', expect.anything());
		const [{ proposals }] = load().queue;
		const [plumber, nap] = proposals;
		expect(proposals.map((p) => p.title)).toEqual(['Call plumber', 'Nap']);
		expect(load().untriaged).toBe(0);

		expect(
			await submit(review.actions.accept, { id: String(plumber.id), title: '   ' })
		).toMatchObject({ status: 400 });
		expect(
			await submit(review.actions.accept, {
				id: String(plumber.id),
				title: 'Call the plumber',
				notes: 'kitchen leak',
				project: 'Home',
				due: '2026-12-01'
			})
		).toMatchObject({ accepted: plumber.id, task: { title: 'Call the plumber' } });
		expect(getDump(getDb(), dump.id)?.status).toBe('new');
		expect(await submit(review.actions.reject, { id: String(nap.id) })).toEqual({
			rejected: nap.id
		});
		expect(await submit(review.actions.reject, { id: String(nap.id) })).toMatchObject({
			status: 404
		});
		expect(getDump(getDb(), dump.id)?.status).toBe('triaged');
		expect(load().queue).toEqual([]);

		const listed = tasks.load({
			url: new URL('http://localhost/tasks?project=Home')
		} as Parameters<typeof tasks.load>[0]) as {
			tasks: { id: number; title: string; status: string; due_date: string }[];
			projects: string[];
		};
		expect(listed.projects).toEqual(['Home']);
		expect(listed.tasks).toMatchObject([
			{ title: 'Call the plumber', status: 'todo', due_date: '2026-12-01' }
		]);

		const toggle = (fields: Record<string, string>) =>
			tasks.actions.toggle({
				request: new Request('http://localhost/tasks', {
					method: 'POST',
					body: new URLSearchParams(fields)
				})
			} as Parameters<typeof tasks.actions.toggle>[0]);
		const id = String(listed.tasks[0].id);
		expect(await toggle({ id, done: 'true' })).toEqual({ toggled: listed.tasks[0].id, done: true });
		expect(await toggle({ id: '999', done: 'true' })).toMatchObject({ status: 404 });
	});

	it('reports LLM failures and keeps proposals when a retry fails', async () => {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.stubGlobal(
			'fetch',
			vi.fn<typeof fetch>(() => Promise.resolve(new Response('boom', { status: 500 })))
		);
		vi.resetModules();

		const { getDb } = await import('#lib/server/db/index.ts');
		const { createDump } = await import('#lib/server/dumps.ts');
		const review = await import('./+page.server');
		const dump = createDump(getDb(), 'x');

		expect(await submit(review.actions.triageAll)).toMatchObject({
			summary: {
				triaged: 0,
				failed: [{ dumpId: dump.id, error: expect.stringMatching(/HTTP 500: boom/) as string }]
			}
		});
		// A failed retry keeps the proposals the dump already had.
		const { listReviewQueue, saveProposals } = await import('#lib/server/proposals.ts');
		saveProposals(getDb(), dump.id, [{ title: 'Keep me', notes: null, project: null, due: null }]);
		expect(await submit(review.actions.retry, { dumpId: String(dump.id) })).toMatchObject({
			status: 502,
			data: { error: expect.stringMatching(/HTTP 500/) as string }
		});
		expect(listReviewQueue(getDb())[0].proposals.map((p) => p.title)).toEqual(['Keep me']);
		expect(await submit(review.actions.retry, { dumpId: '999' })).toMatchObject({ status: 404 });
	});
});
