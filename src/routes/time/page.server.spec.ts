import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';
import { fixture } from '#lib/server/testing/fixtures.ts';

/** Run a form action with a POSTed form body. */
function submit(action: (event: never) => unknown, body: Record<string, string> | FormData = {}) {
	const request = new Request('http://localhost/time', {
		method: 'POST',
		body: body instanceof FormData ? body : new URLSearchParams(body)
	});
	return action({ request } as never);
}

function csvForm(name: string, text: string, fields: Record<string, string> = {}): FormData {
	const form = new FormData();
	form.set('file', new File([text], name, { type: 'text/csv' }));
	for (const [k, v] of Object.entries(fields)) form.set(k, v);
	return form;
}

interface Entry {
	id: number;
	source: string;
	title: string;
	start_at: string;
	end_at: string | null;
	startInput: string;
}

describe('time page', () => {
	let cleanup = () => {};
	afterEach(() => {
		vi.useRealTimers();
		vi.unstubAllEnvs();
		cleanup();
	});

	async function setup() {
		const tmp = tempDbPath();
		cleanup = tmp.cleanup;
		vi.stubEnv('DATABASE_PATH', tmp.path);
		vi.stubEnv('TZ', 'UTC');
		vi.useFakeTimers({ now: new Date('2026-11-15T12:00:00Z'), toFake: ['Date'] });
		vi.resetModules();
		const page = await import('./+page.server');
		const layout = await import('../+layout.server');
		const load = (month = '') =>
			page.load({
				url: new URL(`http://localhost/time${month ? `?month=${month}` : ''}`)
			} as Parameters<typeof page.load>[0]) as {
				month: string;
				prevMonth: string;
				nextMonth: string;
				zone: string;
				entries: Entry[];
			};
		const timer = () =>
			(layout.load({} as Parameters<typeof layout.load>[0]) as { timer: Entry | null }).timer;
		return { actions: page.actions, load, timer };
	}

	it('previews a CSV without saving, then imports it once', async () => {
		const { actions, load } = await setup();
		const toggl = fixture('toggl.csv');

		const preview = await submit(actions.previewCsv, csvForm('toggl.csv', toggl));
		expect(preview).toMatchObject({
			csvPreview: { file: 'toggl.csv', preset: 'toggl', total: 3, errorCount: 0 }
		});
		expect((preview as { csvPreview: { rows: unknown[] } }).csvPreview.rows).toHaveLength(3);
		expect(load().entries).toEqual([]);

		expect(await submit(actions.importCsv, csvForm('toggl.csv', toggl))).toEqual({
			csvImported: { file: 'toggl.csv', added: 3, skipped: 0, errors: [], errorCount: 0 }
		});
		expect(await submit(actions.importCsv, csvForm('toggl.csv', toggl))).toMatchObject({
			csvImported: { added: 0, skipped: 3 }
		});
		expect(load().entries.map((e) => [e.source, e.title])).toEqual([
			['import', 'Homepage redesign'],
			['import', 'Email, invoices and "misc"'],
			['import', 'Late deploy (overnight)']
		]);
	});

	it('takes a generic column mapping and reports bad rows and files', async () => {
		const { actions } = await setup();
		const generic = csvForm('time.csv', fixture('generic.csv'), {
			preset: 'generic',
			map_start: 'when',
			map_duration: 'minutes',
			map_description: 'what'
		});
		expect(await submit(actions.importCsv, generic)).toMatchObject({
			csvImported: { added: 2, errorCount: 0 }
		});
		expect(
			await submit(actions.importCsv, csvForm('bad.csv', fixture('malformed.csv')))
		).toMatchObject({
			csvImported: { added: 3, errorCount: 5, errors: [{ line: 3 }, {}, {}, {}, {}] }
		});
		expect(await submit(actions.previewCsv, csvForm('x.csv', 'Description\nhello'))).toMatchObject({
			status: 400,
			data: { csvError: 'Choose the column with the start time' }
		});
		expect(await submit(actions.importCsv, new FormData())).toMatchObject({ status: 400 });
	});

	it('starts, switches and stops the timer shown in the header', async () => {
		const { actions, load, timer } = await setup();
		expect(timer()).toBeNull();
		expect(await submit(actions.startTimer, { title: 'x'.repeat(501) })).toMatchObject({
			status: 400
		});
		await submit(actions.startTimer, { title: 'Write docs', project: 'dumpdown' });
		expect(timer()).toMatchObject({ title: 'Write docs', end_at: null });

		vi.setSystemTime(new Date('2026-11-15T12:30:00Z'));
		await submit(actions.startTimer, { title: 'Review', project: '' });
		expect(timer()).toMatchObject({ title: 'Review', start_at: '2026-11-15T12:30:00.000Z' });

		vi.setSystemTime(new Date('2026-11-15T13:00:00Z'));
		expect(await submit(actions.stopTimer)).toMatchObject({
			timerStopped: expect.any(Number) as number
		});
		expect(timer()).toBeNull();
		expect(await submit(actions.stopTimer)).toMatchObject({ status: 409 });
		expect(load().entries.map((e) => [e.title, e.start_at, e.end_at])).toEqual([
			['Write docs', '2026-11-15T12:00:00.000Z', '2026-11-15T12:30:00.000Z'],
			['Review', '2026-11-15T12:30:00.000Z', '2026-11-15T13:00:00.000Z']
		]);
	});

	it('adds, edits and deletes manual entries and pages through months', async () => {
		const { actions, load } = await setup();
		const entry = {
			title: 'Plan',
			project: 'Ops',
			start: '2026-10-30T09:00',
			end: '2026-10-30T10:00'
		};
		expect(await submit(actions.addEntry, { ...entry, end: '2026-10-30T08:00' })).toMatchObject({
			status: 400,
			data: { entryError: 'The end must not be before the start' }
		});
		const { added } = (await submit(actions.addEntry, entry)) as { added: number };

		const page = load();
		expect(page).toMatchObject({ month: '2026-11', prevMonth: '2026-10', nextMonth: '2026-12' });
		expect(page.entries).toEqual([]);
		expect(load('2026-10').entries).toMatchObject([
			{ id: added, source: 'manual', title: 'Plan', startInput: '2026-10-30T09:00' }
		]);
		expect(load('nonsense').month).toBe('2026-11');

		const id = String(added);
		expect(await submit(actions.updateEntry, { id, ...entry, title: 'Plan Q1' })).toEqual({
			updated: added
		});
		expect(load('2026-10').entries[0].title).toBe('Plan Q1');
		expect(await submit(actions.updateEntry, { id, ...entry, end: '' })).toMatchObject({
			status: 400
		});
		expect(await submit(actions.deleteEntry, { id })).toEqual({ deleted: added });
		expect(await submit(actions.deleteEntry, { id })).toMatchObject({ status: 404 });
		expect(await submit(actions.updateEntry, { id, ...entry })).toMatchObject({ status: 404 });
	});

	it('keeps calendar entries read-only', async () => {
		const { actions, load } = await setup();
		const form = new FormData();
		form.set('file', new File([fixture('simple.ics')], 'cal.ics'));
		await submit(actions.upload, form);
		const [event] = load().entries;
		expect(event.source).toBe('calendar');
		expect(await submit(actions.deleteEntry, { id: String(event.id) })).toMatchObject({
			status: 404
		});
		expect(
			await submit(actions.updateEntry, {
				id: String(event.id),
				title: 'x',
				start: '2026-11-10T09:00',
				end: '2026-11-10T10:00'
			})
		).toMatchObject({ status: 404 });
	});
});
