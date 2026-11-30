import { describe, expect, it } from 'vitest';
import { createTestDb } from './testing/db';
import {
	addManualEntry,
	currentMonth,
	deleteEntry,
	getEntry,
	getRunningTimer,
	listMonthEntries,
	monthRange,
	parseEntryForm,
	shiftMonth,
	startTimer,
	stopTimer,
	updateEntry
} from './timeEntries';
import { fromLocalInput, toLocalInput } from './zone';

const at = (iso: string) => new Date(iso);

function form(fields: Record<string, string>): FormData {
	const data = new FormData();
	for (const [k, v] of Object.entries(fields)) data.set(k, v);
	return data;
}

describe('timer', () => {
	it('starts, shows as running and stops', () => {
		const db = createTestDb();
		expect(getRunningTimer(db)).toBeUndefined();
		const { started, stopped } = startTimer(
			db,
			{ title: 'Write docs', project: 'dumpdown' },
			at('2026-11-30T09:00:00Z')
		);
		expect(stopped).toBeUndefined();
		expect(started).toMatchObject({
			source: 'timer',
			start_at: '2026-11-30T09:00:00.000Z',
			end_at: null,
			title: 'Write docs',
			project: 'dumpdown'
		});
		expect(getRunningTimer(db)?.id).toBe(started.id);

		expect(stopTimer(db, at('2026-11-30T09:45:00Z'))).toMatchObject({
			id: started.id,
			end_at: '2026-11-30T09:45:00.000Z'
		});
		expect(getRunningTimer(db)).toBeUndefined();
		expect(stopTimer(db)).toBeUndefined();
	});

	it('runs one timer at a time: starting another stops the running one', () => {
		const db = createTestDb();
		const first = startTimer(db, { title: 'A', project: null }, at('2026-11-30T09:00:00Z'));
		const second = startTimer(db, { title: 'B', project: null }, at('2026-11-30T10:00:00Z'));
		expect(second.stopped).toMatchObject({
			id: first.started.id,
			end_at: '2026-11-30T10:00:00.000Z'
		});
		expect(getRunningTimer(db)?.title).toBe('B');
		expect(db.prepare('SELECT COUNT(*) FROM time_entries WHERE end_at IS NULL').pluck().get()).toBe(
			1
		);
	});

	it('never stops a timer before it started', () => {
		const db = createTestDb();
		startTimer(db, { title: '', project: null }, at('2026-11-30T09:00:00Z'));
		expect(stopTimer(db, at('2026-11-30T08:59:00Z'))?.end_at).toBe('2026-11-30T09:00:00.000Z');
	});
});

describe('entries', () => {
	const manual = {
		title: 'Planning',
		project: 'Ops',
		start: '2026-11-03T09:00:00.000Z',
		end: '2026-11-03T10:00:00.000Z'
	};

	it('adds, edits and deletes manual entries', () => {
		const db = createTestDb();
		const entry = addManualEntry(db, manual);
		expect(entry).toMatchObject({ source: 'manual', title: 'Planning', calendar: null });
		expect(updateEntry(db, entry.id, { ...manual, title: 'Planning v2', project: null })).toBe(
			true
		);
		expect(getEntry(db, entry.id)).toMatchObject({ title: 'Planning v2', project: null });
		expect(updateEntry(db, entry.id, { ...manual, end: null })).toBe(false);
		expect(deleteEntry(db, entry.id)).toBe(true);
		expect(deleteEntry(db, entry.id)).toBe(false);
	});

	it('lets only the running timer stay open when edited', () => {
		const db = createTestDb();
		const { started } = startTimer(db, { title: 'A', project: null }, at('2026-11-30T09:00:00Z'));
		const edit = { title: 'A+', project: null, start: '2026-11-30T08:30:00.000Z', end: null };
		expect(updateEntry(db, started.id, edit)).toBe(true);
		expect(getRunningTimer(db)).toMatchObject({ title: 'A+', start_at: edit.start });
	});

	it('leaves calendar entries to calendar sync', () => {
		const db = createTestDb();
		const { id } = db
			.prepare(
				`INSERT INTO time_entries (source, start_at, end_at, title, external_id)
				VALUES ('calendar', '2026-11-03T09:00:00.000Z', '2026-11-03T10:00:00.000Z', 'Standup', 'k')
				RETURNING id`
			)
			.get() as { id: number };
		expect(updateEntry(db, id, manual)).toBe(false);
		expect(deleteEntry(db, id)).toBe(false);
		expect(getEntry(db, id)?.title).toBe('Standup');
	});

	it('lists a month of entries from every source in the given zone', () => {
		const db = createTestDb();
		const add = (start: string, title: string) =>
			addManualEntry(db, { title, project: null, start, end: start });
		add('2026-10-31T23:30:00.000Z', 'Nov 1st in Berlin');
		add('2026-11-30T22:59:00.000Z', 'Nov 30th in Berlin');
		add('2026-11-30T23:00:00.000Z', 'Dec 1st in Berlin');
		add('2026-10-31T22:59:00.000Z', 'Oct 31st in Berlin');
		startTimer(db, { title: 'Running', project: null }, at('2026-11-15T12:00:00Z'));

		expect(listMonthEntries(db, '2026-11', 'Europe/Berlin').map((e) => e.title)).toEqual([
			'Nov 1st in Berlin',
			'Running',
			'Nov 30th in Berlin'
		]);
		expect(listMonthEntries(db, '2026-11', 'UTC').map((e) => e.title)).toEqual([
			'Running',
			'Nov 30th in Berlin',
			'Dec 1st in Berlin'
		]);
	});
});

describe('months and forms', () => {
	it('computes months and their bounds', () => {
		expect(currentMonth('UTC', at('2026-11-30T23:30:00Z'))).toBe('2026-11');
		expect(currentMonth('Europe/Berlin', at('2026-11-30T23:30:00Z'))).toBe('2026-12');
		expect(shiftMonth('2026-12', 1)).toBe('2027-01');
		expect(shiftMonth('2026-01', -1)).toBe('2025-12');
		expect(monthRange('2026-03', 'Europe/Berlin')).toEqual({
			from: '2026-02-28T23:00:00.000Z',
			to: '2026-03-31T22:00:00.000Z'
		});
	});

	it('converts datetime-local values in a zone, both ways', () => {
		expect(fromLocalInput('2026-07-01T09:30', 'Europe/Berlin')).toBe('2026-07-01T07:30:00.000Z');
		expect(fromLocalInput('2026-02-30T09:30', 'UTC')).toBeNull();
		expect(fromLocalInput('nope', 'UTC')).toBeNull();
		expect(toLocalInput('2026-07-01T07:30:00.000Z', 'Europe/Berlin')).toBe('2026-07-01T09:30');
		expect(toLocalInput('2026-07-01T07:30:00.000Z', 'America/New_York')).toBe('2026-07-01T03:30');
	});

	it('validates entry forms', () => {
		const ok = {
			title: ' Deep work ',
			project: '',
			start: '2026-11-03T09:00',
			end: '2026-11-03T11:00'
		};
		expect(parseEntryForm(form(ok), 'UTC')).toEqual({
			title: 'Deep work',
			project: null,
			start: '2026-11-03T09:00:00.000Z',
			end: '2026-11-03T11:00:00.000Z'
		});
		expect(parseEntryForm(form({ ...ok, start: '' }), 'UTC')).toEqual({
			error: 'Enter a valid start'
		});
		expect(parseEntryForm(form({ ...ok, end: '' }), 'UTC')).toEqual({ error: 'Enter an end' });
		expect(parseEntryForm(form({ ...ok, end: '' }), 'UTC', { allowOpenEnd: true })).toMatchObject({
			end: null
		});
		expect(parseEntryForm(form({ ...ok, end: '2026-11-03T08:00' }), 'UTC')).toEqual({
			error: 'The end must not be before the start'
		});
		expect(parseEntryForm(form({ ...ok, title: 'x'.repeat(501) }), 'UTC')).toHaveProperty('error');
	});
});
