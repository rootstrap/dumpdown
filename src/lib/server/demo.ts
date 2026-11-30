/**
 * Demo mode (`DUMPDOWN_DEMO=1`): fills an empty database with sample dumps, proposals, tasks,
 * categories and about two months of time entries, so every page has something to show. Used
 * for trying the app out and for the screenshots in `docs/`.
 */
import type Database from 'better-sqlite3';
import { addRule, createCategory } from './categories';
import { createDump } from './dumps';
import { acceptProposal, listReviewQueue, saveProposals } from './proposals';
import { createTask, setTaskDone } from './tasks';
import { currentMonth, shiftMonth } from './timeEntries';
import type { ProposalDraft } from './triage';
import { wallToUtc } from './zone';
import type { RuleField, RuleMode, Source } from '../report';

/** Whether `DUMPDOWN_DEMO` asks for demo data (`1`, `true`, `yes` or `on`). */
export function resolveDemo(env: NodeJS.ProcessEnv = process.env): boolean {
	return /^(1|true|yes|on)$/i.test(env.DUMPDOWN_DEMO?.trim() ?? '');
}

/** True if the user has not saved anything yet: no dumps, tasks, entries or categories. */
export function isEmpty(db: Database.Database): boolean {
	const rows = db
		.prepare(
			`SELECT (SELECT COUNT(*) FROM dumps) + (SELECT COUNT(*) FROM tasks)
				+ (SELECT COUNT(*) FROM time_entries) + (SELECT COUNT(*) FROM categories)`
		)
		.pluck()
		.get() as number;
	return rows === 0;
}

const HOUR = 3_600_000;

const draft = (title: string, project: string | null = null, notes: string | null = null) =>
	({ title, project, notes, due: null }) satisfies ProposalDraft;

/** Dumps still in the inbox, waiting for triage. */
const NEW_DUMPS = [
	'idea: weekly review template that pulls in last week’s time report',
	'look into why the NAS backup job took 6 hours last night',
	'buy a birthday present for Mia (she mentioned the pottery class)'
];

/** Dumps the LLM already proposed tasks for, waiting on the Review page. */
const REVIEW_DUMPS: { text: string; proposals: ProposalDraft[] }[] = [
	{
		text: 'dentist called, need to reschedule to next week. also car insurance renewal letter came, compare quotes before it auto renews',
		proposals: [
			draft('Reschedule dentist appointment', 'Personal', 'Call back, next week works'),
			draft('Compare car insurance quotes', 'Personal', 'Before the auto-renewal date')
		]
	},
	{
		text: 'Acme wants the dashboard mockups by Friday, Sam needs the API docs reviewed, and I promised to write up the incident from Tuesday',
		proposals: [
			draft('Send dashboard mockups to Acme', 'Acme redesign'),
			draft('Review API docs for Sam', 'dumpdown'),
			draft('Write incident report for Tuesday outage', 'Ops')
		]
	}
];

/** Dumps that were triaged: their proposals were accepted as tasks. */
const TRIAGED_DUMPS: { text: string; proposals: ProposalDraft[]; done: number[] }[] = [
	{
		text: 'homelab: update proxmox, renew the TLS cert for the wiki, and finally label the cables',
		proposals: [
			draft('Update Proxmox host', 'Homelab'),
			draft('Renew wiki TLS certificate', 'Homelab', 'Expires end of month'),
			draft('Label rack cables', 'Homelab')
		],
		done: [0, 1]
	},
	{
		text: 'plan Q1: pick two talks to submit, block mornings for deep work, cancel the unused SaaS seats',
		proposals: [
			draft('Pick two conference talks to submit', 'Learning'),
			draft('Block mornings for deep work', null),
			draft('Cancel unused SaaS seats', 'Admin')
		],
		done: [2]
	}
];

const CATEGORIES: {
	name: string;
	color: string;
	rules: { field: RuleField; mode: RuleMode; pattern: string }[];
}[] = [
	{
		name: 'Meetings',
		color: '#2a78d6',
		rules: [{ field: 'source', mode: 'keyword', pattern: 'calendar' }]
	},
	{
		name: 'Client work',
		color: '#eb6834',
		rules: [{ field: 'project', mode: 'keyword', pattern: 'acme' }]
	},
	{
		name: 'Deep work',
		color: '#1baf7a',
		rules: [{ field: 'project', mode: 'regex', pattern: '^(dumpdown|ops)$' }]
	},
	{
		name: 'Admin',
		color: '#eda100',
		rules: [{ field: 'title', mode: 'regex', pattern: 'invoice|expense|email' }]
	},
	{
		name: 'Learning',
		color: '#6250d6',
		rules: [{ field: 'project', mode: 'keyword', pattern: 'learning' }]
	}
];

/** One working-day block: start and end as wall-clock hours, e.g. 9.5 for 09:30. */
interface Block {
	source: Source;
	from: number;
	to: number;
	title: string;
	project: string | null;
}

const pick = <T>(items: T[], day: number): T => items[day % items.length];

/**
 * The time blocks of a working day. `day` is the day of the month and `weekday` 1 (Monday) to 5
 * (Friday); both only vary the titles and schedule, so the data looks lived-in yet stays fixed.
 */
export function workdayBlocks(day: number, weekday: number): Block[] {
	const blocks: Block[] = [
		{ source: 'calendar', from: 9, to: 9.25, title: 'Daily standup', project: null },
		{
			source: 'timer',
			from: 9.5,
			to: 12,
			title: pick(['Triage pipeline', 'Sankey report', 'CSV import', 'Docs'], day),
			project: pick(['dumpdown', 'dumpdown', 'Ops'], day)
		},
		{
			source: 'import',
			from: 13,
			to: weekday === 5 ? 15 : 16.5,
			title: pick(['Dashboard mockups', 'Design review fixes', 'Component library'], day),
			project: 'Acme redesign'
		},
		{ source: 'manual', from: 16.5, to: 17, title: 'Email and follow-ups', project: null }
	];
	if (weekday === 1 || weekday === 3) {
		blocks.push({ source: 'calendar', from: 10, to: 11, title: 'Acme sync', project: null });
	}
	if (weekday === 2) {
		blocks.push({ source: 'calendar', from: 14, to: 14.5, title: '1:1 with Sam', project: null });
	}
	if (weekday === 4) {
		blocks.push({
			source: 'timer',
			from: 17,
			to: 18,
			title: pick(['Reading: SQLite internals', 'Svelte 5 course', 'Rust book'], day),
			project: 'Learning'
		});
	}
	if (weekday === 5) {
		blocks.push({
			source: 'manual',
			from: 15,
			to: 16,
			title: 'Invoices and expenses',
			project: 'Admin'
		});
	}
	return blocks;
}

/** Insert the blocks of every weekday from the start of last month until `now` (in `zone`). */
function seedTimeEntries(db: Database.Database, now: Date, zone: string): number {
	const insert = db.prepare(
		`INSERT INTO time_entries (source, external_id, start_at, end_at, title, project)
		VALUES (@source, @externalId, @start, @end, @title, @project)`
	);
	const [year, month] = shiftMonth(currentMonth(zone, now), -1).split('-').map(Number);
	let count = 0;
	for (
		let date = new Date(Date.UTC(year, month - 1, 1));
		;
		date.setUTCDate(date.getUTCDate() + 1)
	) {
		const midnight = date.getTime();
		if (wallToUtc(midnight, zone) > now.getTime()) break;
		const weekday = date.getUTCDay();
		if (weekday === 0 || weekday === 6) continue;
		const day = date.getUTCDate();
		for (const block of workdayBlocks(day, weekday)) {
			const start = wallToUtc(midnight + block.from * HOUR, zone);
			const end = wallToUtc(midnight + block.to * HOUR, zone);
			if (end > now.getTime()) continue;
			const iso = date.toISOString().slice(0, 10);
			insert.run({
				source: block.source,
				// Calendar entries look like an uploaded ICS file; imports carry a stable key.
				externalId:
					block.source === 'calendar' || block.source === 'import'
						? `${block.source === 'calendar' ? 'upload' : 'demo'}:${iso}:${block.from}`
						: null,
				start: new Date(start).toISOString(),
				end: new Date(end).toISOString(),
				title: block.title,
				project: block.project
			});
			count++;
		}
	}
	return count;
}

export interface DemoSummary {
	dumps: number;
	tasks: number;
	entries: number;
}

/**
 * Fill an empty database with demo data relative to `now`, with times on the wall clock of
 * `zone`. Does nothing (and returns null) if anything has been saved already, so it never mixes
 * with real data and running it again is harmless.
 */
export function seedDemo(db: Database.Database, now: Date, zone: string): DemoSummary | null {
	return db.transaction(() => {
		if (!isEmpty(db)) return null;
		const ago = (hours: number) => new Date(now.getTime() - hours * HOUR).toISOString();
		const stamp = db.prepare('UPDATE dumps SET created_at = ? WHERE id = ?');
		const dump = (text: string, hoursAgo: number) => {
			const { id } = createDump(db, text);
			stamp.run(ago(hoursAgo), id);
			return id;
		};

		let tasks = 0;
		TRIAGED_DUMPS.forEach(({ text, proposals, done }, i) => {
			const id = dump(text, 72 - i * 24);
			saveProposals(db, id, proposals);
			const queued = listReviewQueue(db).find((item) => item.dump.id === id)!.proposals;
			queued.forEach((proposal, j) => {
				const task = acceptProposal(db, proposal.id, proposals[j])!;
				if (done.includes(j)) setTaskDone(db, task.id, true);
				tasks++;
			});
		});
		createTask(db, { title: 'File quarterly taxes', notes: null, project: 'Admin', due: null });
		tasks++;

		REVIEW_DUMPS.forEach(({ text, proposals }, i) => {
			saveProposals(db, dump(text, 20 - i * 6), proposals);
		});
		NEW_DUMPS.forEach((text, i) => dump(text, 3 - i));

		for (const { name, color, rules } of CATEGORIES) {
			const category = createCategory(db, { name, color });
			if ('error' in category) throw new Error(category.error);
			for (const rule of rules) addRule(db, { category_id: category.id, ...rule });
		}

		const dumps = NEW_DUMPS.length + REVIEW_DUMPS.length + TRIAGED_DUMPS.length;
		return { dumps, tasks, entries: seedTimeEntries(db, now, zone) };
	})();
}
