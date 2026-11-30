import type Database from 'better-sqlite3';
import { describe, expect, it } from 'vitest';
import { CsvError, parseCsv } from './csv';
import { createTestDb } from './testing/db';
import { fixture } from './testing/fixtures';
import {
	detectDateOrder,
	importTimeCsv,
	parseDateTime,
	parseDuration,
	parseTimeCsv
} from './timeImport';

const BERLIN = 'Europe/Berlin';
const NEW_YORK = 'America/New_York';

function imported(db: Database.Database) {
	return db
		.prepare(
			`SELECT source, start_at, end_at, title, project FROM time_entries
			WHERE source = 'import' ORDER BY start_at`
		)
		.all();
}

describe('parseCsv', () => {
	it('handles quotes, escaped quotes, newlines in fields, CRLF and a BOM', () => {
		expect(parseCsv('﻿a,b\r\n"x, y","say ""hi""\r\nthere"\r\n\r\nlast,\n')).toEqual([
			{ line: 1, fields: ['a', 'b'] },
			{ line: 2, fields: ['x, y', 'say "hi"\nthere'] },
			{ line: 5, fields: ['last', ''] }
		]);
	});

	it('detects semicolons and reports an unterminated quote with its line', () => {
		expect(parseCsv('a;b\n1;2')[1].fields).toEqual(['1', '2']);
		expect(() => parseCsv('a,b\n1,2\n"open,3\n4,5')).toThrow(
			new CsvError('Unterminated quoted field on line 3')
		);
	});
});

describe('parseDateTime and parseDuration', () => {
	it('reads ISO, US, European and 12-hour times in the given zone', () => {
		expect(parseDateTime('2026-11-02 09:00:00', 'mdy', BERLIN)).toBe('2026-11-02T08:00:00.000Z');
		expect(parseDateTime('2026-07-02T09:00', 'mdy', BERLIN)).toBe('2026-07-02T07:00:00.000Z');
		expect(parseDateTime('11/02/2026 01:15:00 PM', 'mdy', 'UTC')).toBe('2026-11-02T13:15:00.000Z');
		expect(parseDateTime('11/02/2026 12:05 AM', 'mdy', 'UTC')).toBe('2026-11-02T00:05:00.000Z');
		expect(parseDateTime('02/11/2026 9:00', 'dmy', 'UTC')).toBe('2026-11-02T09:00:00.000Z');
		expect(parseDateTime('02.11.2026 9:00', 'mdy', 'UTC')).toBe('2026-11-02T09:00:00.000Z');
		expect(parseDateTime('11-02-2026 9:00', 'mdy', 'UTC')).toBe('2026-11-02T09:00:00.000Z');
		expect(parseDateTime('11-02-2026 9:00', 'dmy', 'UTC')).toBe('2026-02-11T09:00:00.000Z');
		expect(parseDateTime('2026-11-02', 'mdy', NEW_YORK)).toBe('2026-11-02T05:00:00.000Z');
	});

	it('honours explicit offsets and rejects impossible values', () => {
		expect(parseDateTime('2026-11-02T09:00:00Z', 'mdy', BERLIN)).toBe('2026-11-02T09:00:00.000Z');
		expect(parseDateTime('2026-11-02 09:00 +0530', 'mdy', BERLIN)).toBe('2026-11-02T03:30:00.000Z');
		for (const bad of ['', 'yesterday', '2026-02-30 09:00', '13/13/2026', '2026-11-02 25:00']) {
			expect(parseDateTime(bad, 'mdy', 'UTC')).toBeNull();
		}
		expect(parseDateTime('11/02/2026 13:00 PM', 'mdy', 'UTC')).toBeNull();
	});

	it('reads clock and decimal durations', () => {
		expect(parseDuration('01:30:00')).toBe(90 * 60_000);
		expect(parseDuration('2:05')).toBe(125 * 60_000);
		expect(parseDuration('1.5')).toBe(90 * 60_000);
		expect(parseDuration('0,25')).toBe(15 * 60_000);
		expect(parseDuration('soon')).toBeNull();
	});

	it('decides day or month first from values that rule one out', () => {
		expect(detectDateOrder(['01/02/2026', '25/02/2026'])).toBe('dmy');
		expect(detectDateOrder(['11/13/2026 1:00 PM'])).toBe('mdy');
		expect(detectDateOrder(['01/02/2026', '2026-11-02'])).toBeNull();
		expect(detectDateOrder(['11-02-2026', '11-13-2026'])).toBe('mdy');
		expect(detectDateOrder(['13-02-2026'])).toBe('dmy');
	});
});

describe('parseTimeCsv', () => {
	it('reads a Toggl Track detailed export', () => {
		const parsed = parseTimeCsv(fixture('toggl.csv'), { zone: BERLIN });
		expect(parsed).toMatchObject({ preset: 'toggl', errors: [] });
		expect(parsed.mapping).toMatchObject({ start: 'Start date + Start time', project: 'Project' });
		expect(parsed.rows).toEqual([
			{
				line: 2,
				start: '2026-11-02T08:00:00.000Z',
				end: '2026-11-02T09:30:00.000Z',
				title: 'Homepage redesign',
				project: 'Website'
			},
			{
				line: 3,
				start: '2026-11-02T12:15:00.000Z',
				end: '2026-11-02T12:45:00.000Z',
				title: 'Email, invoices and "misc"',
				project: 'Admin'
			},
			{
				line: 4,
				start: '2026-11-02T22:30:00.000Z',
				end: '2026-11-02T23:15:00.000Z',
				title: 'Late deploy (overnight)',
				project: null
			}
		]);
	});

	it('reads a Clockify detailed export with US dates and 12-hour times', () => {
		const parsed = parseTimeCsv(fixture('clockify.csv'), { zone: NEW_YORK });
		expect(parsed).toMatchObject({ preset: 'clockify', dateOrder: 'mdy', errors: [] });
		expect(
			parsed.rows.map(({ start, end, title, project }) => [start, end, title, project])
		).toEqual([
			['2026-11-02T14:00:00.000Z', '2026-11-02T15:30:00.000Z', 'Homepage redesign', 'Website'],
			['2026-11-13T18:15:00.000Z', '2026-11-13T18:45:00.000Z', 'Invoices', 'Admin'],
			['2026-11-14T17:00:00.000Z', '2026-11-14T17:20:00.000Z', 'Lunch walk', null]
		]);
	});

	it('maps generic columns, with a duration instead of an end', () => {
		const parsed = parseTimeCsv(fixture('generic.csv'), {
			zone: 'UTC',
			mapping: { start: 'when', duration: 'minutes', description: 'what', project: 'project' }
		});
		expect(parsed).toMatchObject({ preset: 'generic', errors: [] });
		expect(parsed.rows).toEqual([
			{
				line: 2,
				start: '2026-11-05T08:00:00.000Z',
				end: '2026-11-05T09:15:00.000Z',
				title: 'Reading',
				project: 'Learning'
			},
			{
				line: 3,
				start: '2026-11-05T13:00:00.000Z',
				end: '2026-11-05T13:30:00.000Z',
				title: 'Call with Kim',
				project: null
			}
		]);
	});

	it('guesses generic columns from common names', () => {
		const parsed = parseTimeCsv(fixture('malformed.csv'), { zone: 'UTC' });
		expect(parsed.mapping).toEqual({
			start: 'Start',
			end: 'End',
			description: 'Description',
			project: 'Project'
		});
	});

	it('reports malformed rows with their line instead of failing', () => {
		const parsed = parseTimeCsv(fixture('malformed.csv'), { zone: 'UTC' });
		expect(parsed.rows.map((r) => [r.line, r.title])).toEqual([
			[2, 'Good row'],
			[8, 'Quoted, with newline'],
			[10, 'Last good row']
		]);
		expect(parsed.errors).toEqual([
			{ line: 3, message: 'cannot read the start "yesterday"' },
			{ line: 4, message: 'ends before it starts' },
			{ line: 5, message: 'has neither an end nor a duration' },
			{ line: 6, message: 'has 2 fields, the header has 4' },
			{ line: 7, message: 'cannot read the start "2026-02-30 09:00"' }
		]);
	});

	it('rejects files it cannot use at all', () => {
		expect(() => parseTimeCsv('')).toThrow(/empty/);
		expect(() => parseTimeCsv('Description,Project\nx,y')).toThrow(/start time/);
		expect(() => parseTimeCsv('Start,Description\n2026-11-01 09:00,x')).toThrow(
			/end time or the duration/
		);
		expect(() => parseTimeCsv('Start,End\n1,2', { mapping: { end: 'Finish' } })).toThrow(
			'The file has no column "Finish"'
		);
		expect(() => parseTimeCsv('Start date,Start time,Description\n2026-11-01,09:00,x')).toThrow(
			/neither end nor duration/
		);
		expect(() => parseTimeCsv('Start,End\n"2026-11-01 09:00,x')).toThrow(CsvError);
	});

	it('reads dashed dates in the detected or chosen order', () => {
		const csv = 'Start,End\n11-02-2026 09:00,11-02-2026 10:00\n11-13-2026 09:00,11-13-2026 10:00';
		expect(parseTimeCsv(csv, { zone: 'UTC' }).rows.map((r) => r.start)).toEqual([
			'2026-11-02T09:00:00.000Z',
			'2026-11-13T09:00:00.000Z'
		]);
		const ambiguous = 'Start,End\n01-02-2026 09:00,01-02-2026 10:00';
		expect(parseTimeCsv(ambiguous, { zone: 'UTC', dateOrder: 'dmy' }).rows[0].start).toBe(
			'2026-02-01T09:00:00.000Z'
		);
	});
});

describe('importTimeCsv', () => {
	it('imports rows as import entries and skips them on re-import', () => {
		const db = createTestDb();
		expect(importTimeCsv(db, fixture('toggl.csv'), { zone: 'UTC' })).toEqual({
			preset: 'toggl',
			added: 3,
			skipped: 0,
			errors: []
		});
		expect(imported(db)[0]).toEqual({
			source: 'import',
			start_at: '2026-11-02T09:00:00.000Z',
			end_at: '2026-11-02T10:30:00.000Z',
			title: 'Homepage redesign',
			project: 'Website'
		});
		expect(importTimeCsv(db, fixture('toggl.csv'), { zone: 'UTC' })).toMatchObject({
			added: 0,
			skipped: 3
		});
		// The same entry exported by another tool is still the same entry.
		const sameAsClockify =
			'Start,End,Description,Project\n2026-11-02 09:00,2026-11-02 10:30,Homepage redesign,Website';
		expect(importTimeCsv(db, sameAsClockify, { zone: 'UTC' })).toMatchObject({ skipped: 1 });
		expect(imported(db)).toHaveLength(3);
	});

	it('imports the good rows of a malformed file and reports the rest', () => {
		const db = createTestDb();
		const result = importTimeCsv(db, fixture('malformed.csv'), { zone: 'UTC' });
		expect(result).toMatchObject({ preset: 'generic', added: 3, skipped: 0 });
		expect(result.errors).toHaveLength(5);
		expect(imported(db)).toHaveLength(3);
	});
});
