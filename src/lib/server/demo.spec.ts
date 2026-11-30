import { describe, expect, it } from 'vitest';
import { SOURCE_LABELS } from '../report';
import { monthReport } from './audit';
import { listCategories, listRules } from './categories';
import { isEmpty, resolveDemo, seedDemo, workdayBlocks } from './demo';
import { createDump, listDumps } from './dumps';
import { listReviewQueue, listUntriagedDumps } from './proposals';
import { listTasks } from './tasks';
import { createTestDb } from './testing/db';
import { getRunningTimer, listMonthEntries } from './timeEntries';

const NOW = new Date('2026-11-18T15:00:00Z');
const ZONE = 'Europe/Berlin';

describe('resolveDemo', () => {
	it('turns on for truthy values only', () => {
		for (const value of ['1', 'true', 'YES', ' on ']) {
			expect(resolveDemo({ DUMPDOWN_DEMO: value })).toBe(true);
		}
		for (const value of ['', '0', 'false', 'off']) {
			expect(resolveDemo({ DUMPDOWN_DEMO: value })).toBe(false);
		}
		expect(resolveDemo({})).toBe(false);
	});
});

describe('seedDemo', () => {
	it('fills every page of an empty database', () => {
		const db = createTestDb();
		expect(isEmpty(db)).toBe(true);
		const summary = seedDemo(db, NOW, ZONE);

		expect(summary).toEqual({
			dumps: listDumps(db).length,
			tasks: listTasks(db).length,
			entries: expect.any(Number) as number
		});
		expect(listUntriagedDumps(db).length).toBeGreaterThan(0);
		expect(listReviewQueue(db).every((item) => item.proposals.length > 0)).toBe(true);
		expect(listReviewQueue(db)).toHaveLength(2);
		expect(listTasks(db).some((t) => t.status === 'done')).toBe(true);
		expect(listTasks(db).some((t) => t.status === 'todo')).toBe(true);
		expect(listCategories(db)).toHaveLength(5);
		expect(listRules(db).length).toBeGreaterThanOrEqual(5);
		expect(getRunningTimer(db)).toBeUndefined();
	});

	it('adds a full previous month and the current month up to now', () => {
		const db = createTestDb();
		const summary = seedDemo(db, NOW, ZONE)!;
		const october = listMonthEntries(db, '2026-10', ZONE);
		const november = listMonthEntries(db, '2026-11', ZONE);

		expect(october.length + november.length).toBe(summary.entries);
		// October 2026 has 22 weekdays, each with at least four blocks.
		expect(new Set(october.map((e) => e.start_at.slice(0, 10))).size).toBe(22);
		expect(november.every((e) => e.end_at! <= NOW.toISOString())).toBe(true);
		expect(new Set(october.map((e) => e.source))).toEqual(new Set(Object.keys(SOURCE_LABELS)));
		// Wall-clock times are kept across the daylight saving change on October 25.
		const standups = [...october, ...november].filter((e) => e.title === 'Daily standup');
		expect(standups[0].start_at).toBe('2026-10-01T07:00:00.000Z');
		expect(standups.at(-1)!.start_at).toBe('2026-11-18T08:00:00.000Z');
	});

	it('categorizes almost all of the month in the report, with overlaps to show', () => {
		const db = createTestDb();
		seedDemo(db, NOW, ZONE);
		const report = monthReport(db, '2026-10', ZONE);
		const names = report.totals.map((t) => t.name);

		expect(names).toEqual(
			expect.arrayContaining(['Meetings', 'Client work', 'Deep work', 'Admin', 'Learning'])
		);
		expect(names).not.toContain('Uncategorized');
		expect(report.overlapMs).toBeGreaterThan(0);
	});

	it('does nothing when the database already has data', () => {
		const db = createTestDb();
		createDump(db, 'my own dump');
		expect(seedDemo(db, NOW, ZONE)).toBeNull();
		expect(listDumps(db)).toHaveLength(1);
		expect(listCategories(db)).toHaveLength(0);
	});

	it('is harmless to run again', () => {
		const db = createTestDb();
		seedDemo(db, NOW, ZONE);
		const dumps = listDumps(db).length;
		expect(seedDemo(db, NOW, ZONE)).toBeNull();
		expect(listDumps(db)).toHaveLength(dumps);
	});
});

describe('workdayBlocks', () => {
	it('keeps the blocks of one source from overlapping', () => {
		for (let weekday = 1; weekday <= 5; weekday++) {
			const blocks = workdayBlocks(weekday, weekday).filter((b) => b.source !== 'calendar');
			const sorted = blocks.toSorted((a, b) => a.from - b.from);
			sorted
				.slice(1)
				.forEach((block, i) => expect(block.from).toBeGreaterThanOrEqual(sorted[i].to));
		}
	});
});
