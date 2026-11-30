import { afterEach, describe, expect, it, vi } from 'vitest';
import { tempDbPath } from '#lib/server/testing/db.ts';
import { fixture } from '#lib/server/testing/fixtures.ts';

/** Run a form action with a POSTed form body. */
function submit(action: (event: never) => unknown, body: Record<string, string> | FormData = {}) {
	const request = new Request('http://localhost/settings', {
		method: 'POST',
		body: body instanceof FormData ? body : new URLSearchParams(body)
	});
	return action({ request } as never);
}

interface ReportData {
	month: string;
	prevMonth: string;
	trackedWins: boolean;
	entryCount: number;
	totalMs: number;
	overlapMs: number;
	totals: { name: string; ms: number; leaves: { label: string; ms: number }[] }[];
	sankey: { nodes: { id: string }[]; links: { source: string; target: string; hours: number }[] };
}

const HOUR = 3_600_000;

describe('report page and CSV export', () => {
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
		const report = await import('./+page.server');
		const exporter = await import('./export/+server');
		const settings = await import('../settings/+page.server');
		const time = await import('../time/+page.server');
		const load = (query = '') =>
			report.load({
				url: new URL(`http://localhost/report${query}`)
			} as Parameters<typeof report.load>[0]) as ReportData;
		const download = async (query = '') => {
			const response = await exporter.GET({
				url: new URL(`http://localhost/report/export${query}`)
			} as Parameters<typeof exporter.GET>[0]);
			return { response, text: await response.text() };
		};
		return { settings: settings.actions, time: time.actions, load, download };
	}

	it('manages categories and ordered rules on the settings page', async () => {
		const { settings } = await setup();
		expect(await submit(settings.addCategory, { name: ' ', color: '#2a78d6' })).toMatchObject({
			status: 400,
			data: { categoryError: 'Enter a name' }
		});
		expect(await submit(settings.addCategory, { name: 'Work', color: '#2a78d6' })).toEqual({
			categoryAdded: 1
		});
		expect(await submit(settings.addCategory, { name: 'Work', color: '#2a78d6' })).toMatchObject({
			status: 409
		});
		expect(
			await submit(settings.updateCategory, { id: '1', name: 'Deep work', color: '#EB6834' })
		).toEqual({ categoryUpdated: 1 });
		expect(
			await submit(settings.addRule, {
				category_id: '1',
				field: 'title',
				mode: 'regex',
				pattern: '('
			})
		).toMatchObject({ status: 400, data: { ruleError: 'Enter a valid regular expression' } });
		expect(
			await submit(settings.addRule, { category_id: '1', field: 'title', pattern: 'x' })
		).toEqual({ ruleAdded: 1 });
		expect(
			await submit(settings.addRule, { category_id: '1', field: 'source', pattern: 'timer' })
		).toEqual({ ruleAdded: 2 });
		expect(await submit(settings.moveRule, { id: '2', dir: 'up' })).toEqual({ ruleMoved: 2 });
		expect(await submit(settings.deleteRule, { id: '1' })).toEqual({ ruleDeleted: 1 });
		expect(await submit(settings.deleteRule, { id: '1' })).toMatchObject({ status: 404 });
		expect(await submit(settings.deleteCategory, { id: '1' })).toEqual({ categoryDeleted: 1 });
		expect(await submit(settings.deleteCategory, { id: '1' })).toMatchObject({ status: 404 });
	});

	it('reports a month by category, with overlaps and a CSV export', async () => {
		const { settings, time, load, download } = await setup();
		const ics = new FormData();
		ics.set('file', new File([fixture('simple.ics')], 'cal.ics'));
		await submit(time.upload, ics);
		const calendar = load();
		expect(calendar.entryCount).toBeGreaterThan(0);
		expect(calendar.totals.map((t) => t.name)).toEqual(['Uncategorized']);

		await submit(settings.addCategory, { name: 'Meetings', color: '#2a78d6' });
		await submit(settings.addCategory, { name: 'Build', color: '#eb6834' });
		await submit(settings.addRule, { category_id: '1', field: 'source', pattern: 'calendar' });
		await submit(settings.addRule, { category_id: '2', field: 'project', pattern: 'dumpdown' });

		const [meeting] = (await import('#lib/server/timeEntries.ts'))
			.listMonthEntries((await import('#lib/server/db/index.ts')).getDb(), '2026-11', 'UTC')
			.filter((e) => e.source === 'calendar');
		const start = meeting.start_at.slice(0, 16);
		const end = new Date(Date.parse(meeting.start_at) + 30 * 60_000).toISOString().slice(0, 16);
		await submit(time.addEntry, { title: 'Report =1+1', project: 'dumpdown', start, end });
		// A running timer is left out until it stops.
		await submit(time.startTimer, { title: 'Running', project: 'dumpdown' });

		const both = load('?month=2026-11');
		expect(both.overlapMs).toBe(0.5 * HOUR);
		expect(both.totals.find((t) => t.name === 'Build')).toMatchObject({
			ms: 0.5 * HOUR,
			leaves: [{ label: 'dumpdown', ms: 0.5 * HOUR }]
		});
		expect(both.sankey.links).toContainEqual({ source: 's:manual', target: 'c:2', hours: 0.5 });

		const wins = load('?month=2026-11&tracked=wins');
		expect(wins.trackedWins).toBe(true);
		expect(wins.totalMs).toBe(both.totalMs - 0.5 * HOUR);

		expect(load('?month=2026-02')).toMatchObject({ entryCount: 0, totals: [], totalMs: 0 });
		expect(load('?month=nope')).toMatchObject({ month: '2026-11', prevMonth: '2026-10' });

		const { response, text } = await download('?month=2026-11&tracked=wins');
		expect(response.headers.get('content-type')).toBe('text/csv; charset=utf-8');
		expect(response.headers.get('content-disposition')).toBe(
			'attachment; filename="dumpdown-2026-11.csv"'
		);
		const lines = text.trimEnd().split('\r\n');
		expect(lines[0]).toBe('Start,End,Hours,Counted hours,Source,Category,Project,Title');
		expect(lines).toContain(`${start},${end},0.5,0.5,Manual,Build,dumpdown,Report =1+1`);
		expect(lines.some((l) => l.startsWith(`${start},`) && l.includes(',Calendar,Meetings,'))).toBe(
			true
		);
		expect(lines.length).toBe(wins.entryCount + 1);
		expect(text).not.toContain('Running');
	});
});
