import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';
import { fixture } from '#lib/server/testing/fixtures.ts';

const SECRET_URL = 'webcal://calendar.example.com/private-abc123/basic.ics';

/** Run a form action with a POSTed form body. */
function submit(action: (event: never) => unknown, body: Record<string, string> | FormData = {}) {
	const request = new Request('http://localhost/settings', {
		method: 'POST',
		body: body instanceof FormData ? body : new URLSearchParams(body)
	});
	return action({ request } as never);
}

describe('settings and time pages', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		vi.unstubAllGlobals();
		cleanup();
	});

	async function setup() {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.stubEnv('ICS_SYNC_MINUTES', '30');
		vi.useFakeTimers({ now: new Date('2026-11-15T12:00:00Z'), toFake: ['Date'] });
		vi.resetModules();
		return {
			settings: await import('./+page.server'),
			time: await import('../time/+page.server')
		};
	}

	it('subscribes to ICS URLs, syncs, toggles all-day events and deletes', async () => {
		const { settings, time } = await setup();
		const icsServer = vi.fn<typeof fetch>(() =>
			Promise.resolve(new Response(fixture('simple.ics')))
		);
		vi.stubGlobal('fetch', icsServer);
		const load = () =>
			settings.load({} as Parameters<typeof settings.load>[0]) as {
				calendars: { id: number; name: string; host: string; entries: number; url?: string }[];
				includeAllDay: boolean;
				syncMinutes: number;
			};

		expect(load()).toMatchObject({ calendars: [], includeAllDay: false, syncMinutes: 30 });
		expect(await submit(settings.actions.add, { name: 'Work', url: 'ftp://x' })).toMatchObject({
			status: 400
		});

		const added = (await submit(settings.actions.add, { name: 'Work', url: SECRET_URL })) as {
			id: number;
		};
		expect(added).toMatchObject({ result: { added: 2, updated: 0, removed: 0 } });
		expect(icsServer).toHaveBeenCalledWith(
			'https://calendar.example.com/private-abc123/basic.ics',
			expect.anything()
		);
		const [calendar] = load().calendars;
		expect(calendar).toMatchObject({ name: 'Work', host: 'calendar.example.com', entries: 2 });
		expect(calendar).not.toHaveProperty('url');

		expect(await submit(settings.actions.sync, { id: String(added.id) })).toMatchObject({
			result: { added: 0, updated: 0, removed: 0 }
		});
		icsServer.mockResolvedValueOnce(new Response('gone', { status: 410 }));
		expect(await submit(settings.actions.sync, { id: String(added.id) })).toMatchObject({
			status: 502,
			data: { error: 'the server returned HTTP 410' }
		});
		expect(await submit(settings.actions.sync, { id: '999' })).toMatchObject({ status: 404 });

		expect(await submit(settings.actions.allDay, { includeAllDay: 'on' })).toEqual({
			includeAllDay: true
		});
		expect(load().includeAllDay).toBe(true);
		expect(await submit(settings.actions.allDay)).toEqual({ includeAllDay: false });

		const entries = () =>
			(
				time.load({
					url: new URL('http://localhost/time?month=2026-11')
				} as Parameters<typeof time.load>[0]) as { entries: { calendar: string }[] }
			).entries;
		expect(entries().map((e) => e.calendar)).toEqual(['Work', 'Work']);

		expect(await submit(settings.actions.delete, { id: String(added.id) })).toEqual({
			deleted: added.id
		});
		expect(await submit(settings.actions.delete, { id: String(added.id) })).toMatchObject({
			status: 404
		});
		expect(entries()).toEqual([]);
	});

	it('imports uploaded ICS files on the time page', async () => {
		const { time } = await setup();
		const upload = (text: string) => {
			const form = new FormData();
			form.set('file', new File([text], 'export.ics', { type: 'text/calendar' }));
			return submit(time.actions.upload, form);
		};

		expect(await upload(fixture('recurring.ics'))).toMatchObject({
			file: 'export.ics',
			imported: { added: 25 }
		});
		expect(await upload(fixture('recurring.ics'))).toMatchObject({
			imported: { added: 0, updated: 0 }
		});
		expect(await upload('not a calendar')).toMatchObject({
			status: 400,
			data: { error: expect.stringMatching(/iCalendar/) as string }
		});
		expect(await submit(time.actions.upload, new FormData())).toMatchObject({ status: 400 });
		expect(await submit(time.actions.clearUploads)).toEqual({ cleared: 25 });
	});
});
