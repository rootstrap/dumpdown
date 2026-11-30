import { describe, expect, it } from 'vitest';
import {
	buildReport,
	categorizer,
	resolveOverlaps,
	ruleError,
	sankeyHeight,
	toHours,
	type Category,
	type CategoryRule,
	type ReportEntry,
	type Source
} from './report';

let nextId = 1;

/** An entry on 2026-11-02 from `start` to `end` (`HH:MM`, UTC). */
function entry(
	source: Source,
	start: string,
	end: string,
	title = '',
	project: string | null = null
): ReportEntry {
	return {
		id: nextId++,
		source,
		start_at: `2026-11-02T${start}:00.000Z`,
		end_at: `2026-11-02T${end}:00.000Z`,
		title,
		project
	};
}

let nextRuleId = 1;
function rule(
	category_id: number,
	field: CategoryRule['field'],
	pattern: string,
	mode: CategoryRule['mode'] = 'keyword'
): CategoryRule {
	return { id: nextRuleId++, category_id, field, mode, pattern };
}

const HOUR = 3_600_000;

describe('ruleError', () => {
	it('accepts keywords, valid regexes and known sources', () => {
		expect(ruleError('title', 'keyword', 'standup')).toBeNull();
		expect(ruleError('project', 'regex', '^acme\\b')).toBeNull();
		expect(ruleError('source', 'keyword', 'timer')).toBeNull();
	});

	it('rejects empty patterns, invalid regexes and unknown sources', () => {
		expect(ruleError('title', 'keyword', '  ')).toBe('Enter a pattern');
		expect(ruleError('title', 'regex', '(unclosed')).toBe('Enter a valid regular expression');
		expect(ruleError('source', 'keyword', 'email')).toMatch(/^Choose one of/);
	});
});

describe('categorizer', () => {
	const e = (source: Source, title: string, project: string | null = null) => ({
		source,
		title,
		project
	});

	it('uses the first matching rule, in order', () => {
		const categoryOf = categorizer([
			rule(1, 'title', 'standup'),
			rule(2, 'project', 'acme'),
			rule(3, 'source', 'calendar')
		]);
		expect(categoryOf(e('calendar', 'Daily Standup', 'Acme'))).toBe(1);
		expect(categoryOf(e('timer', 'Fix bug', 'ACME website'))).toBe(2);
		expect(categoryOf(e('calendar', 'Dentist'))).toBe(3);
		expect(categoryOf(e('timer', 'Dentist'))).toBeNull();
	});

	it('matches regexes case-insensitively and never matches invalid ones', () => {
		const categoryOf = categorizer([
			rule(1, 'title', '(broken', 'regex'),
			rule(2, 'title', '^(1:1|one on one)\\b', 'regex'),
			rule(3, 'project', '^$', 'regex')
		]);
		expect(categoryOf(e('calendar', 'One on One with Sam'))).toBe(2);
		expect(categoryOf(e('calendar', 'Prep 1:1'))).toBe(3);
		expect(categoryOf(e('calendar', 'Prep 1:1', 'Ops'))).toBeNull();
	});

	it('matches a source rule only on the exact source', () => {
		const categoryOf = categorizer([rule(1, 'source', 'import')]);
		expect(categoryOf(e('import', 'x'))).toBe(1);
		expect(categoryOf(e('timer', 'import'))).toBeNull();
	});

	it('leaves everything uncategorized without rules', () => {
		expect(categorizer([])(e('timer', 'anything'))).toBeNull();
	});
});

describe('resolveOverlaps', () => {
	const counted = (entries: ReportEntry[], trackedWins: boolean) => {
		const result = resolveOverlaps(entries, trackedWins);
		return {
			counted: result.entries.map((r) => r.countedMs / 60_000),
			overlap: result.overlapMs / 60_000
		};
	};

	it('counts overlapping time twice unless tracked time wins', () => {
		const entries = [entry('calendar', '09:00', '10:00'), entry('timer', '09:30', '10:30')];
		expect(counted(entries, false)).toEqual({ counted: [60, 60], overlap: 30 });
		expect(counted(entries, true)).toEqual({ counted: [30, 60], overlap: 30 });
	});

	it('drops a fully covered block and splits one with tracked time in the middle', () => {
		const entries = [
			entry('calendar', '09:00', '10:00'),
			entry('calendar', '12:00', '14:00'),
			entry('timer', '08:00', '11:00'),
			entry('manual', '12:30', '13:00')
		];
		expect(counted(entries, true)).toEqual({ counted: [0, 90, 180, 30], overlap: 90 });
	});

	it('does not subtract time covered by two tracked entries twice', () => {
		const entries = [
			entry('calendar', '09:00', '11:00'),
			entry('timer', '09:00', '10:00'),
			entry('import', '09:30', '10:30')
		];
		expect(counted(entries, true)).toEqual({ counted: [30, 60, 60], overlap: 90 });
	});

	it('ignores entries that only touch and calendar blocks overlapping each other', () => {
		const entries = [
			entry('calendar', '09:00', '10:00'),
			entry('calendar', '09:30', '10:00'),
			entry('timer', '10:00', '11:00')
		];
		expect(counted(entries, true)).toEqual({ counted: [60, 30, 60], overlap: 0 });
	});
});

describe('buildReport', () => {
	const categories: Category[] = [
		{ id: 1, name: 'Meetings', color: '#2a78d6' },
		{ id: 2, name: 'Client work', color: '#eb6834' },
		{ id: 3, name: 'Unused', color: '#1baf7a' }
	];
	const rules = [
		rule(1, 'source', 'calendar'),
		rule(2, 'project', 'acme'),
		// A rule pointing to a category that no longer exists falls back to Uncategorized.
		rule(99, 'title', 'lost')
	];
	const entries = [
		entry('calendar', '09:00', '10:00', 'Standup'),
		entry('timer', '09:30', '11:30', 'Build', 'Acme'),
		entry('manual', '13:00', '13:45', 'Invoice', 'Acme'),
		entry('timer', '14:00', '15:00', 'lost keys'),
		entry('import', '15:00', '15:30', '')
	];

	it('totals categories and their projects, falling back to titles', () => {
		const report = buildReport(entries, categories, rules);
		expect(report.totalMs).toBe(5.25 * HOUR);
		expect(report.overlapMs).toBe(0.5 * HOUR);
		expect(report.totals).toEqual([
			{
				id: 2,
				name: 'Client work',
				color: '#eb6834',
				ms: 2.75 * HOUR,
				leaves: [{ label: 'Acme', isProject: true, ms: 2.75 * HOUR }]
			},
			{
				id: null,
				name: 'Uncategorized',
				color: '#8c8c8c',
				ms: 1.5 * HOUR,
				leaves: [
					{ label: 'lost keys', isProject: false, ms: HOUR },
					{ label: '(no title)', isProject: false, ms: 0.5 * HOUR }
				]
			},
			{
				id: 1,
				name: 'Meetings',
				color: '#2a78d6',
				ms: HOUR,
				leaves: [{ label: 'Standup', isProject: false, ms: HOUR }]
			}
		]);
		expect(report.entries.map((r) => r.category)).toEqual([
			'Meetings',
			'Client work',
			'Client work',
			'Uncategorized',
			'Uncategorized'
		]);
	});

	it('lays out source → category → project links in hours', () => {
		const { sankey } = buildReport(entries, categories, rules);
		expect(sankey.nodes.map((n) => [n.id, n.label, n.depth])).toEqual([
			['s:calendar', 'Calendar', 0],
			['s:timer', 'Timer', 0],
			['s:manual', 'Manual', 0],
			['s:import', 'Import', 0],
			['c:2', 'Client work', 1],
			['c:none', 'Uncategorized', 1],
			['c:1', 'Meetings', 1],
			['t:Standup', 'Standup', 2],
			['p:Acme', 'Acme', 2],
			['t:lost keys', 'lost keys', 2],
			['t:(no title)', '(no title)', 2]
		]);
		expect(sankey.links).toEqual([
			{ source: 's:calendar', target: 'c:1', hours: 1 },
			{ source: 'c:1', target: 't:Standup', hours: 1 },
			{ source: 's:timer', target: 'c:2', hours: 2 },
			{ source: 'c:2', target: 'p:Acme', hours: 2.75 },
			{ source: 's:manual', target: 'c:2', hours: 0.75 },
			{ source: 's:timer', target: 'c:none', hours: 1 },
			{ source: 'c:none', target: 't:lost keys', hours: 1 },
			{ source: 's:import', target: 'c:none', hours: 0.5 },
			{ source: 'c:none', target: 't:(no title)', hours: 0.5 }
		]);
		const into = (id: string) =>
			sankey.links.filter((l) => l.target === id).reduce((sum, l) => sum + l.hours, 0);
		const out = (id: string) =>
			sankey.links.filter((l) => l.source === id).reduce((sum, l) => sum + l.hours, 0);
		for (const id of ['c:1', 'c:2', 'c:none']) expect(into(id)).toBeCloseTo(out(id));
	});

	it('leaves out calendar time that tracked time wins', () => {
		const report = buildReport(entries, categories, rules, { trackedWins: true });
		expect(report.totalMs).toBe(4.75 * HOUR);
		expect(report.sankey.links[0]).toEqual({ source: 's:calendar', target: 'c:1', hours: 0.5 });

		const covered = buildReport(
			[entry('calendar', '09:00', '10:00', 'Standup'), entry('timer', '08:00', '11:00', 'Build')],
			categories,
			rules,
			{ trackedWins: true }
		);
		expect(covered.entries[0].countedMs).toBe(0);
		expect(covered.sankey.nodes.map((n) => n.id)).toEqual(['s:timer', 'c:none', 't:Build']);
		expect(covered.totals.map((t) => t.name)).toEqual(['Uncategorized']);
	});

	it('keeps node ids unique when a project, title and category share a name', () => {
		const { sankey } = buildReport(
			[
				entry('timer', '09:00', '10:00', 'Calendar', 'Meetings'),
				entry('manual', '10:00', '11:00', 'Meetings'),
				entry('calendar', '11:00', '12:00', 'Meetings', 'Calendar')
			],
			[{ id: 1, name: 'Calendar', color: '#2a78d6' }],
			[rule(1, 'title', 'meetings')]
		);
		const ids = sankey.nodes.map((n) => n.id);
		expect(new Set(ids).size).toBe(ids.length);
		expect(sankey.nodes.filter((n) => n.label === 'Meetings').map((n) => n.id)).toEqual([
			'p:Meetings',
			't:Meetings'
		]);
		for (const link of sankey.links) {
			const depth = (id: string) => sankey.nodes.find((n) => n.id === id)!.depth;
			expect(depth(link.target)).toBe(depth(link.source) + 1);
		}
	});

	it('leaves links that round to 0 h out of the Sankey but counts them in the totals', () => {
		const blip = {
			...entry('timer', '14:00', '14:00', 'Switched'),
			end_at: '2026-11-02T14:00:05.000Z'
		};
		const report = buildReport([entry('timer', '09:00', '10:00', 'Build'), blip], categories, []);
		expect(report.totalMs).toBe(HOUR + 5000);
		expect(report.sankey.nodes.map((n) => n.id)).toEqual(['s:timer', 'c:none', 't:Build']);
		expect(report.sankey.links.map((l) => l.target)).toEqual(['c:none', 't:Build']);
		expect(buildReport([blip], categories, []).sankey).toEqual({ nodes: [], links: [] });
	});

	it('is empty without entries', () => {
		expect(buildReport([], categories, rules)).toEqual({
			entries: [],
			totals: [],
			totalMs: 0,
			overlapMs: 0,
			sankey: { nodes: [], links: [] }
		});
	});
});

describe('toHours and sankeyHeight', () => {
	it('rounds hours to hundredths', () => {
		expect(toHours(HOUR * 1.5)).toBe(1.5);
		expect(toHours(20 * 60_000)).toBe(0.33);
	});

	it('grows with the busiest column', () => {
		expect(sankeyHeight([])).toBe(240);
		const leaves = Array.from({ length: 20 }, (_, i) => ({
			id: `t:${i}`,
			label: String(i),
			color: '#000',
			depth: 2 as const
		}));
		expect(sankeyHeight(leaves)).toBe(20 * 28 + 40);
	});
});
