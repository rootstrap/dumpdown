/**
 * Pure building blocks of the monthly time audit: categorizing entries by rules, resolving
 * overlaps between calendar blocks and tracked time, and the Sankey and totals it shows.
 */

export type Source = 'calendar' | 'timer' | 'manual' | 'import';
export type RuleField = 'source' | 'project' | 'title';
export type RuleMode = 'keyword' | 'regex';

export const SOURCE_LABELS: Record<Source, string> = {
	calendar: 'Calendar',
	timer: 'Timer',
	manual: 'Manual',
	import: 'Import'
};

export interface Category {
	id: number;
	name: string;
	color: string;
}

export interface CategoryRule {
	id: number;
	category_id: number;
	field: RuleField;
	mode: RuleMode;
	pattern: string;
}

/** A finished time entry, as stored. */
export interface ReportEntry {
	id: number;
	source: Source;
	start_at: string;
	end_at: string;
	title: string;
	project: string | null;
}

export const UNCATEGORIZED = { name: 'Uncategorized', color: '#8c8c8c' } as const;

/** Default colors offered for new categories, in order (a colorblind-checked categorical set). */
export const CATEGORY_COLORS = [
	'#2a78d6',
	'#eb6834',
	'#1baf7a',
	'#eda100',
	'#e87ba4',
	'#008300',
	'#6250d6',
	'#e34948'
];

/** Why a rule cannot be saved, or null if it is fine. */
export function ruleError(field: RuleField, mode: RuleMode, pattern: string): string | null {
	if (!pattern.trim()) return 'Enter a pattern';
	if (field === 'source') {
		return pattern in SOURCE_LABELS
			? null
			: `Choose one of: ${Object.keys(SOURCE_LABELS).join(', ')}`;
	}
	if (mode === 'regex') {
		try {
			new RegExp(pattern, 'iu');
		} catch {
			return 'Enter a valid regular expression';
		}
	}
	return null;
}

type Matcher = (entry: Pick<ReportEntry, 'source' | 'title' | 'project'>) => boolean;

function compileRule(rule: CategoryRule): Matcher {
	if (rule.field === 'source') return (e) => e.source === rule.pattern;
	const value = (e: Parameters<Matcher>[0]) =>
		rule.field === 'project' ? (e.project ?? '') : e.title;
	if (rule.mode === 'regex') {
		let regex: RegExp;
		try {
			regex = new RegExp(rule.pattern, 'iu');
		} catch {
			return () => false;
		}
		return (e) => regex.test(value(e));
	}
	const keyword = rule.pattern.trim().toLowerCase();
	return (e) => value(e).toLowerCase().includes(keyword);
}

/**
 * A function giving the category id of an entry: that of the first rule (in the given order)
 * that matches it, or null (Uncategorized). Invalid regular expressions never match.
 */
export function categorizer(
	rules: CategoryRule[]
): (entry: Pick<ReportEntry, 'source' | 'title' | 'project'>) => number | null {
	const compiled = rules.map((rule) => ({ id: rule.category_id, matches: compileRule(rule) }));
	return (entry) => compiled.find((r) => r.matches(entry))?.id ?? null;
}

/** Time tracked by hand (timer, manual or import), as opposed to planned calendar blocks. */
export function isTracked(source: Source): boolean {
	return source !== 'calendar';
}

type Interval = [start: number, end: number];

/** Sorted, non-overlapping union of intervals. */
function union(intervals: Interval[]): Interval[] {
	const sorted = intervals.filter(([s, e]) => e > s).sort((a, b) => a[0] - b[0]);
	const merged: Interval[] = [];
	for (const [s, e] of sorted) {
		const last = merged.at(-1);
		if (last && s <= last[1]) last[1] = Math.max(last[1], e);
		else merged.push([s, e]);
	}
	return merged;
}

/** How much of `[start, end)` the sorted, disjoint `cover` overlaps, in ms. */
function coveredMs(start: number, end: number, cover: Interval[]): number {
	let ms = 0;
	for (const [s, e] of cover) {
		if (s >= end) break;
		ms += Math.max(0, Math.min(e, end) - Math.max(s, start));
	}
	return ms;
}

export interface Resolved<T> {
	entry: T;
	/** The entry's full length in ms. */
	durationMs: number;
	/** The ms counted in the report: less than the duration when tracked time won over it. */
	countedMs: number;
	/** Ms of this calendar entry that tracked time also covers (0 for tracked entries). */
	overlapMs: number;
}

/**
 * Durations of entries, with the calendar time also covered by tracked time measured. With
 * `trackedWins`, that overlap is not counted for the calendar entry, so the tracked entry is
 * the only one to count it; otherwise both count it.
 */
export function resolveOverlaps<T extends Pick<ReportEntry, 'source' | 'start_at' | 'end_at'>>(
	entries: T[],
	trackedWins: boolean
): { entries: Resolved<T>[]; overlapMs: number } {
	const span = (e: T): Interval => [Date.parse(e.start_at), Date.parse(e.end_at)];
	const tracked = union(entries.filter((e) => isTracked(e.source)).map(span));
	let total = 0;
	const resolved = entries.map((entry) => {
		const [start, end] = span(entry);
		const durationMs = Math.max(0, end - start);
		const overlapMs = isTracked(entry.source) ? 0 : coveredMs(start, end, tracked);
		total += overlapMs;
		return { entry, durationMs, overlapMs, countedMs: durationMs - (trackedWins ? overlapMs : 0) };
	});
	return { entries: resolved, overlapMs: total };
}

export interface SankeyNode {
	/** Unique across layers, e.g. `c:3`; ECharts uses it as the node name. */
	id: string;
	label: string;
	color: string;
	/** 0 = source, 1 = category, 2 = project or title. */
	depth: 0 | 1 | 2;
}

export interface SankeyLink {
	source: string;
	target: string;
	hours: number;
}

export interface LeafTotal {
	label: string;
	/** True when the leaf is a project, false when it is an entry title (no project). */
	isProject: boolean;
	ms: number;
}

export interface CategoryTotal {
	/** Null for Uncategorized. */
	id: number | null;
	name: string;
	color: string;
	ms: number;
	leaves: LeafTotal[];
}

export interface Report<T> {
	entries: (Resolved<T> & { categoryId: number | null; category: string })[];
	totals: CategoryTotal[];
	totalMs: number;
	overlapMs: number;
	sankey: { nodes: SankeyNode[]; links: SankeyLink[] };
}

const SOURCE_COLOR = '#8c8c8c';
export const NO_TITLE = '(no title)';

/** Hours, rounded to hundredths. */
export function toHours(ms: number): number {
	return Math.round(ms / 36_000) / 100;
}

function add<K>(map: Map<K, number>, key: K, ms: number) {
	map.set(key, (map.get(key) ?? 0) + ms);
}

const byMsDesc = (a: { ms: number }, b: { ms: number }) => b.ms - a.ms;

/**
 * Categorize and total a month of finished entries, and lay them out as a Sankey of
 * source → category → project (or title when an entry has no project). Sums are kept in ms
 * and only rounded to hours on the links, so the links and totals agree.
 */
export function buildReport<T extends ReportEntry>(
	entries: T[],
	categories: Category[],
	rules: CategoryRule[],
	{ trackedWins = false } = {}
): Report<T> {
	const categoryOf = categorizer(rules);
	const byId = new Map(categories.map((c) => [c.id, c]));
	const resolved = resolveOverlaps(entries, trackedWins);
	const rows = resolved.entries.map((r) => {
		const category = byId.get(categoryOf(r.entry) ?? -1);
		return {
			...r,
			categoryId: category?.id ?? null,
			category: category?.name ?? UNCATEGORIZED.name
		};
	});

	const sourceMs = new Map<string, number>();
	/** ms per `[source node, target node]` link, JSON-encoded. */
	const links = new Map<string, number>();
	const totals = new Map<number | null, CategoryTotal & { leafMap: Map<string, LeafTotal> }>();
	const leafNodes = new Map<string, SankeyNode>();

	for (const row of rows) {
		if (row.countedMs <= 0) continue;
		const ms = row.countedMs;
		const category = row.categoryId === null ? null : byId.get(row.categoryId)!;
		const categoryKey = `c:${row.categoryId ?? 'none'}`;
		const { project, title } = row.entry;
		const isProject = project !== null && project !== '';
		const label = isProject ? project : title || NO_TITLE;
		const leafKey = `${isProject ? 'p' : 't'}:${label}`;

		add(sourceMs, row.entry.source, ms);
		add(links, JSON.stringify([`s:${row.entry.source}`, categoryKey]), ms);
		add(links, JSON.stringify([categoryKey, leafKey]), ms);
		if (!leafNodes.has(leafKey)) {
			leafNodes.set(leafKey, { id: leafKey, label, color: SOURCE_COLOR, depth: 2 });
		}

		let total = totals.get(row.categoryId);
		if (!total) {
			total = {
				id: row.categoryId,
				name: category?.name ?? UNCATEGORIZED.name,
				color: category?.color ?? UNCATEGORIZED.color,
				ms: 0,
				leaves: [],
				leafMap: new Map()
			};
			totals.set(row.categoryId, total);
		}
		total.ms += ms;
		const leaf = total.leafMap.get(leafKey) ?? { label, isProject, ms: 0 };
		leaf.ms += ms;
		total.leafMap.set(leafKey, leaf);
	}

	const categoryTotals = [...totals.values()]
		.map(({ leafMap, ...t }) => ({ ...t, leaves: [...leafMap.values()].sort(byMsDesc) }))
		.sort(byMsDesc);

	const nodes: SankeyNode[] = [
		...[...sourceMs.keys()].map((source) => ({
			id: `s:${source}`,
			label: SOURCE_LABELS[source as Source],
			color: SOURCE_COLOR,
			depth: 0 as const
		})),
		...categoryTotals.map((t) => ({
			id: `c:${t.id ?? 'none'}`,
			label: t.name,
			color: t.color,
			depth: 1 as const
		})),
		...leafNodes.values()
	];
	// Links that round to 0 h (a few seconds) would break the Sankey layout, so they are left
	// out of the chart, with any node they leave unlinked; the totals still count them.
	const sankeyLinks = [...links]
		.map(([key, ms]) => {
			const [source, target] = JSON.parse(key) as [string, string];
			return { source, target, hours: toHours(ms) };
		})
		.filter((link) => link.hours > 0);
	const linked = new Set(sankeyLinks.flatMap((l) => [l.source, l.target]));

	return {
		entries: rows,
		totals: categoryTotals,
		totalMs: categoryTotals.reduce((sum, t) => sum + t.ms, 0),
		overlapMs: resolved.overlapMs,
		sankey: { nodes: nodes.filter((n) => linked.has(n.id)), links: sankeyLinks }
	};
}

/** A height that leaves each node of the busiest column room for its label. */
export function sankeyHeight(nodes: SankeyNode[]): number {
	const perColumn = [0, 0, 0];
	for (const node of nodes) perColumn[node.depth]++;
	return Math.max(240, Math.max(...perColumn) * 28 + 40);
}
