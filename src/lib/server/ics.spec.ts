import { describe, expect, it } from 'vitest';
import { IcsError, expandIcs } from './ics';
import { fixture } from './testing/fixtures';

const window = { from: new Date('2025-10-15T00:00:00Z'), to: new Date('2026-12-15T00:00:00Z') };
const expand = (name: string, options: { includeAllDay?: boolean; defaultZone?: string } = {}) =>
	expandIcs(fixture(name), { ...window, defaultZone: 'UTC', ...options });

describe('expandIcs', () => {
	it('reads simple events, skipping cancelled ones and those outside the window', () => {
		expect(expand('simple.ics')).toEqual([
			{
				uid: 'planning@example.com',
				occurrenceStart: '2026-11-10T09:00:00.000Z',
				start: '2026-11-10T09:00:00.000Z',
				end: '2026-11-10T10:30:00.000Z',
				title: 'Sprint planning',
				allDay: false
			},
			{
				uid: 'dentist@example.com',
				occurrenceStart: '2026-11-12T15:00:00.000Z',
				start: '2026-11-12T15:00:00.000Z',
				end: '2026-11-12T15:45:00.000Z',
				title: 'Dentist',
				allDay: false
			}
		]);
	});

	it('expands recurrences across DST with EXDATE, moved and cancelled instances', () => {
		const standups = expand('recurring.ics').filter((o) => o.uid === 'standup@example.com');
		expect(
			standups.map(({ occurrenceStart, start, end, title }) => [occurrenceStart, start, end, title])
		).toEqual([
			// 09:00 Berlin is 07:00Z in summer time and 08:00Z after 2026-10-25.
			[
				'2026-10-05T07:00:00.000Z',
				'2026-10-05T07:00:00.000Z',
				'2026-10-05T07:15:00.000Z',
				'Standup'
			],
			[
				'2026-10-12T07:00:00.000Z',
				'2026-10-12T07:00:00.000Z',
				'2026-10-12T07:15:00.000Z',
				'Standup'
			],
			// 2026-10-19 is excluded by EXDATE.
			[
				'2026-10-26T08:00:00.000Z',
				'2026-10-26T08:00:00.000Z',
				'2026-10-26T08:15:00.000Z',
				'Standup'
			],
			// Moved instance keeps the key of the slot it replaces.
			[
				'2026-11-02T08:00:00.000Z',
				'2026-11-03T13:00:00.000Z',
				'2026-11-03T13:30:00.000Z',
				'Standup (moved)'
			],
			// 2026-11-09 is cancelled.
			[
				'2026-11-16T08:00:00.000Z',
				'2026-11-16T08:00:00.000Z',
				'2026-11-16T08:15:00.000Z',
				'Standup'
			],
			[
				'2026-11-23T08:00:00.000Z',
				'2026-11-23T08:00:00.000Z',
				'2026-11-23T08:15:00.000Z',
				'Standup'
			]
		]);
	});

	it('keeps overrides without a master and bounds infinite rules to the window', () => {
		const occurrences = expand('recurring.ics');
		expect(occurrences.filter((o) => o.uid === 'orphan@example.com')).toEqual([
			expect.objectContaining({
				occurrenceStart: '2026-11-11T10:00:00.000Z',
				start: '2026-11-11T11:00:00.000Z',
				title: 'Shared instance'
			})
		]);
		const rent = occurrences.filter((o) => o.uid === 'rent@example.com').map((o) => o.start);
		expect(rent).toHaveLength(14);
		expect(rent[0]).toBe('2025-11-01T10:00:00.000Z');
		expect(rent.at(-1)).toBe('2026-12-01T10:00:00.000Z');
	});

	it('skips all-day events unless asked to include them', () => {
		expect(expand('all-day.ics').map((o) => o.title)).toEqual(['Design review']);
		expect(expand('all-day.ics', { includeAllDay: true, defaultZone: 'Europe/Berlin' })).toEqual([
			expect.objectContaining({
				title: 'Public holiday',
				start: '2026-11-10T23:00:00.000Z',
				end: '2026-11-11T23:00:00.000Z',
				allDay: true
			}),
			expect.objectContaining({
				title: 'Conference trip',
				start: '2026-11-15T23:00:00.000Z',
				end: '2026-11-18T23:00:00.000Z',
				allDay: true
			}),
			expect.objectContaining({ title: 'Design review', allDay: false })
		]);
	});

	it('resolves IANA zones, VTIMEZONE-only zones and floating times', () => {
		const byTitle = Object.fromEntries(
			expand('timezones.ics', { defaultZone: 'America/Los_Angeles' }).map((o) => [
				o.title,
				[o.start, o.end]
			])
		);
		expect(byTitle).toEqual({
			'Outlook summer': ['2026-07-15T07:00:00.000Z', '2026-07-15T08:00:00.000Z'],
			'Outlook winter': ['2026-11-15T08:00:00.000Z', '2026-11-15T09:00:00.000Z'],
			'Tokyo call': ['2026-11-20T00:00:00.000Z', '2026-11-20T01:00:00.000Z'],
			'Floating run': ['2026-11-21T16:00:00.000Z', '2026-11-21T17:00:00.000Z']
		});
	});

	it('rejects text that is not a calendar', () => {
		expect(() => expandIcs('hello', window)).toThrow(IcsError);
		expect(() => expandIcs(`<html>${'x'.repeat(5000)}</html>`, window)).toThrow(
			expect.objectContaining({ message: expect.stringMatching(/^.{1,250}$/s) as string })
		);
		expect(() => expandIcs('BEGIN:VCARD\nEND:VCARD', window)).toThrow(IcsError);
	});
	it('applies a UTC UNTIL and EXDATE to series in other zones', () => {
		const starts = (uid: string) =>
			expand('recurring.ics')
				.filter((o) => o.uid === uid)
				.map((o) => o.start);
		expect(starts('ny-split@example.com')).toEqual(['2026-11-02T14:00:00.000Z']);
		expect(starts('berlin-until@example.com')).toEqual([
			'2026-11-02T08:00:00.000Z',
			'2026-11-09T08:00:00.000Z',
			'2026-11-16T08:00:00.000Z'
		]);
	});
});
