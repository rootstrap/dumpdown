import type Database from 'better-sqlite3';
import { describe, expect, it, vi } from 'vitest';
import {
	calendarSchema,
	createCalendar,
	deleteCalendar,
	deleteUploadedEntries,
	getCalendar,
	importIcs,
	listCalendarEntries,
	listCalendars,
	normalizeIcsUrl,
	resolveSyncMinutes,
	setIncludeAllDay,
	startCalendarSync,
	syncCalendar,
	syncDueCalendars,
	syncWindow
} from './calendars';
import { createTestDb } from './testing/db';
import { fixture } from './testing/fixtures';

const NOW = new Date('2026-11-15T12:00:00Z');
const URL = 'https://cloud.example.com/remote.php/dav/calendars/me/personal?export&secret=s3cr3t';

/** A feed server that answers each request with the next body (or Response) in turn. */
function feed(...bodies: (string | Response)[]) {
	return vi.fn<typeof fetch>(() => {
		const body = bodies.length > 1 ? bodies.shift()! : bodies[0];
		return Promise.resolve(typeof body === 'string' ? new Response(body) : body);
	});
}

function entries(db: Database.Database, calendarId?: number) {
	return db
		.prepare(
			`SELECT id, source, external_id, start_at, end_at, title FROM time_entries
			WHERE ? IS NULL OR calendar_id = ? ORDER BY start_at, id`
		)
		.all(calendarId ?? null, calendarId ?? null) as {
		id: number;
		source: string;
		external_id: string;
		start_at: string;
		end_at: string;
		title: string;
	}[];
}

const sync = (db: Database.Database, id: number, fetchFn: typeof fetch, now = NOW) =>
	syncCalendar(db, id, { fetchFn, now, defaultZone: 'UTC' });

describe('config', () => {
	it('reads ICS_SYNC_MINUTES with a default of 60', () => {
		expect(resolveSyncMinutes({})).toBe(60);
		expect(resolveSyncMinutes({ ICS_SYNC_MINUTES: '15' })).toBe(15);
		expect(resolveSyncMinutes({ ICS_SYNC_MINUTES: '0' })).toBe(0);
		expect(resolveSyncMinutes({ ICS_SYNC_MINUTES: 'often' })).toBe(60);
		expect(resolveSyncMinutes({ ICS_SYNC_MINUTES: '-5' })).toBe(60);
	});

	it('covers the last 13 months and the next month', () => {
		expect(syncWindow(NOW)).toEqual({
			from: new Date('2025-10-15T12:00:00Z'),
			to: new Date('2026-12-15T12:00:00Z')
		});
	});

	it('accepts http(s) and webcal URLs only', () => {
		expect(normalizeIcsUrl(' webcal://example.com/cal.ics ')).toBe('https://example.com/cal.ics');
		expect(normalizeIcsUrl('http://nas.local/cal.ics')).toBe('http://nas.local/cal.ics');
		expect(normalizeIcsUrl('file:///etc/passwd')).toBeNull();
		expect(normalizeIcsUrl('not a url')).toBeNull();
		expect(calendarSchema.safeParse({ name: ' ', url: URL }).success).toBe(false);
		expect(calendarSchema.safeParse({ name: 'Work', url: 'ftp://x' }).success).toBe(false);
		expect(calendarSchema.parse({ name: ' Work ', url: URL })).toEqual({ name: 'Work', url: URL });
	});
});

describe('syncCalendar', () => {
	it('stores feed events as calendar time entries', async () => {
		const db = createTestDb();
		const cal = createCalendar(db, { name: 'Work', url: URL });
		const fetchFn = feed(fixture('simple.ics'));

		expect(await sync(db, cal.id, fetchFn)).toEqual({ added: 2, updated: 0, removed: 0 });
		expect(fetchFn).toHaveBeenCalledWith(URL, expect.anything());
		expect(entries(db, cal.id)).toMatchObject([
			{
				source: 'calendar',
				external_id: `${cal.id}:planning@example.com:2026-11-10T09:00:00.000Z`,
				start_at: '2026-11-10T09:00:00.000Z',
				end_at: '2026-11-10T10:30:00.000Z',
				title: 'Sprint planning'
			},
			{ title: 'Dentist', end_at: '2026-11-12T15:45:00.000Z' }
		]);
		expect(getCalendar(db, cal.id)).toMatchObject({
			synced_at: NOW.toISOString(),
			last_error: null,
			entries: 2
		});
	});

	it('is idempotent and follows changes, moves and removals in the feed', async () => {
		const db = createTestDb();
		const cal = createCalendar(db, { name: 'Work', url: URL });
		const recurring = fixture('recurring.ics');

		expect(await sync(db, cal.id, feed(recurring))).toEqual({ added: 21, updated: 0, removed: 0 });
		const first = entries(db, cal.id);
		expect(await sync(db, cal.id, feed(recurring))).toEqual({ added: 0, updated: 0, removed: 0 });
		expect(entries(db, cal.id)).toEqual(first);

		// Rename and extend the series, drop the moved instance, move the orphan, end the rent.
		const changed = recurring
			.replaceAll('SUMMARY:Standup\n', 'SUMMARY:Daily sync\n')
			.replace('COUNT=8', 'COUNT=9')
			.replace(/BEGIN:VEVENT\n(?:(?!BEGIN:VEVENT)[^])*?Standup \(moved\)\nEND:VEVENT\n/, '')
			.replace('DTSTART:20261111T110000Z', 'DTSTART:20261111T150000Z')
			.replace('DTEND:20261111T120000Z', 'DTEND:20261111T160000Z')
			.replace('RRULE:FREQ=MONTHLY', 'RRULE:FREQ=MONTHLY;UNTIL=20260601T000000Z');
		// 5 renamed, the 2026-11-02 standup back in its slot, the orphan; rent from June is gone.
		expect(await sync(db, cal.id, feed(changed))).toEqual({ added: 1, updated: 7, removed: 7 });
		const after = entries(db, cal.id);
		const orphan = after.find((e) => e.external_id.includes('orphan'))!;
		expect(orphan.id).toBe(first.find((e) => e.external_id.includes('orphan'))!.id);
		expect(orphan.start_at).toBe('2026-11-11T15:00:00.000Z');
		const nov2 = after.find((e) =>
			e.external_id.endsWith('standup@example.com:2026-11-02T08:00:00.000Z')
		)!;
		expect(nov2).toMatchObject({ start_at: '2026-11-02T08:00:00.000Z', title: 'Daily sync' });
		expect(nov2.id).toBe(first.find((e) => e.title === 'Standup (moved)')!.id);
		expect(after.filter((e) => e.title === 'Pay rent').at(-1)?.start_at).toBe(
			'2026-05-01T10:00:00.000Z'
		);
		expect(after.some((e) => e.title === 'Standup (moved)')).toBe(false);
	});

	it('keeps entries that slid out of the window and entries of other calendars', async () => {
		const db = createTestDb();
		const work = createCalendar(db, { name: 'Work', url: URL });
		const home = createCalendar(db, { name: 'Home', url: 'https://example.com/home.ics' });
		await sync(db, work.id, feed(fixture('simple.ics')));
		await sync(db, home.id, feed(fixture('simple.ics')));
		expect(entries(db)).toHaveLength(4);

		// Two years later the feed no longer has these events, but they are history now.
		const later = new Date('2028-11-15T12:00:00Z');
		expect(await sync(db, work.id, feed(fixture('simple.ics')), later)).toEqual({
			added: 0,
			updated: 0,
			removed: 0
		});
		expect(entries(db, work.id)).toHaveLength(2);

		expect(deleteCalendar(db, work.id)).toBe(true);
		expect(entries(db)).toHaveLength(2);
		expect(listCalendars(db).map((c) => [c.name, c.entries])).toEqual([['Home', 2]]);
	});

	it('changes nothing when the feed cannot be fetched or parsed', async () => {
		const db = createTestDb();
		const cal = createCalendar(db, { name: 'Work', url: URL });
		await sync(db, cal.id, feed(fixture('simple.ics')));

		const failures = [
			[new Response('nope', { status: 404 }), /HTTP 404/],
			['<html>login</html>', /not a valid iCalendar/i]
		] as const;
		for (const [body, message] of failures) {
			const result = await sync(db, cal.id, feed(body));
			const error = 'error' in result ? result.error : null;
			expect(error).toMatch(message);
			expect(getCalendar(db, cal.id)).toMatchObject({ entries: 2, last_error: error });
		}

		const offline = vi.fn<typeof fetch>(() =>
			Promise.reject(new TypeError('fetch failed', { cause: new Error(`ECONNREFUSED ${URL}`) }))
		);
		const result = await sync(db, cal.id, offline);
		expect(result).toEqual({ error: 'could not fetch the calendar: ECONNREFUSED <url>' });
		expect(await syncCalendar(db, 999, { fetchFn: offline })).toEqual({
			error: 'Calendar not found'
		});
	});

	it('adds or removes all-day events when the toggle changes', async () => {
		const db = createTestDb();
		const cal = createCalendar(db, { name: 'Work', url: URL });
		await sync(db, cal.id, feed(fixture('all-day.ics')));
		expect(entries(db, cal.id).map((e) => e.title)).toEqual(['Design review']);

		setIncludeAllDay(db, true);
		expect(await sync(db, cal.id, feed(fixture('all-day.ics')))).toMatchObject({ added: 2 });
		setIncludeAllDay(db, false);
		expect(await sync(db, cal.id, feed(fixture('all-day.ics')))).toMatchObject({ removed: 2 });
	});
});

describe('importIcs', () => {
	it('upserts uploaded events without removing ones missing from a later file', () => {
		const db = createTestDb();
		const options = { now: NOW, defaultZone: 'UTC' };
		expect(importIcs(db, fixture('simple.ics'), options)).toEqual({
			added: 2,
			updated: 0,
			removed: 0
		});
		expect(importIcs(db, fixture('simple.ics'), options)).toEqual({
			added: 0,
			updated: 0,
			removed: 0
		});
		expect(importIcs(db, fixture('all-day.ics'), options)).toMatchObject({ added: 1 });
		expect(listCalendarEntries(db).map((e) => [e.title, e.calendar])).toEqual([
			['Design review', null],
			['Dentist', null],
			['Sprint planning', null]
		]);
		expect(entries(db)[0].external_id).toBe('upload:planning@example.com:2026-11-10T09:00:00.000Z');
		expect(deleteUploadedEntries(db)).toBe(3);
		expect(() => importIcs(db, 'garbage', options)).toThrow(/iCalendar/);
	});
});

describe('scheduled sync', () => {
	it('syncs only calendars not attempted within the interval', async () => {
		const db = createTestDb();
		const fresh = createCalendar(db, { name: 'Fresh', url: 'https://example.com/a.ics' });
		const stale = createCalendar(db, { name: 'Stale', url: 'https://example.com/b.ics' });
		await sync(db, fresh.id, feed(fixture('simple.ics')), new Date('2026-11-15T11:30:00Z'));
		await sync(db, stale.id, feed(fixture('simple.ics')), new Date('2026-11-15T10:30:00Z'));

		const fetchFn = feed(fixture('simple.ics'));
		await syncDueCalendars(db, 60, { now: NOW, fetchFn, defaultZone: 'UTC' });
		expect(fetchFn.mock.calls.map(([url]) => url)).toEqual(['https://example.com/b.ics']);
		expect(getCalendar(db, stale.id)?.synced_at).toBe(NOW.toISOString());
	});

	it('runs a first sync on start and can be turned off', async () => {
		const db = createTestDb();
		createCalendar(db, { name: 'Work', url: URL });
		const fetchFn = feed(fixture('simple.ics'));

		startCalendarSync(db, 0, { fetchFn })();
		expect(fetchFn).not.toHaveBeenCalled();

		const stop = startCalendarSync(db, 60, { fetchFn, defaultZone: 'UTC' });
		await vi.waitFor(() => expect(listCalendars(db)[0].synced_at).not.toBeNull());
		stop();
		expect(fetchFn).toHaveBeenCalledOnce();
	});
});
