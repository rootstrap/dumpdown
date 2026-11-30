import type Database from 'better-sqlite3';
import { z } from 'zod';
import { fromLocalInput, wallToUtc } from './zone';

export type TimeSource = 'calendar' | 'timer' | 'manual' | 'import';

export interface TimeEntry {
	id: number;
	source: TimeSource;
	start_at: string;
	/** Null while a timer is running. */
	end_at: string | null;
	title: string;
	project: string | null;
	/** Subscription name of a calendar entry; null otherwise and for uploaded ICS files. */
	calendar: string | null;
}

export interface EntryInput {
	title: string;
	project: string | null;
	start: string;
	end: string | null;
}

const COLUMNS = `t.id, t.source, t.start_at, t.end_at, t.title, t.project, c.name AS calendar`;
const FROM = 'FROM time_entries t LEFT JOIN calendars c ON c.id = t.calendar_id';

export function getEntry(db: Database.Database, id: number): TimeEntry | undefined {
	return db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE t.id = ?`).get(id) as TimeEntry | undefined;
}

/** The running timer, if any. */
export function getRunningTimer(db: Database.Database): TimeEntry | undefined {
	return db
		.prepare(`SELECT ${COLUMNS} ${FROM} WHERE t.source = 'timer' AND t.end_at IS NULL`)
		.get() as TimeEntry | undefined;
}

/** Stop the running timer at `now` (or at its start, if the clock went back). */
export function stopTimer(db: Database.Database, now = new Date()): TimeEntry | undefined {
	const running = getRunningTimer(db);
	if (!running) return undefined;
	const end = now.toISOString() < running.start_at ? running.start_at : now.toISOString();
	db.prepare('UPDATE time_entries SET end_at = ? WHERE id = ?').run(end, running.id);
	return getEntry(db, running.id);
}

/**
 * Start a timer. Only one runs at a time, so a running one is stopped first, as when switching
 * tasks. Returns the new timer and the one that was stopped.
 */
export function startTimer(
	db: Database.Database,
	input: { title: string; project: string | null },
	now = new Date()
): { started: TimeEntry; stopped?: TimeEntry } {
	return db.transaction(() => {
		const stopped = stopTimer(db, now);
		const { id } = db
			.prepare(
				`INSERT INTO time_entries (source, start_at, title, project)
				VALUES ('timer', ?, ?, ?) RETURNING id`
			)
			.get(now.toISOString(), input.title, input.project) as { id: number };
		return { started: getEntry(db, id)!, stopped };
	})();
}

/** Add a finished entry typed in by hand. */
export function addManualEntry(
	db: Database.Database,
	input: EntryInput & { end: string }
): TimeEntry {
	const { id } = db
		.prepare(
			`INSERT INTO time_entries (source, start_at, end_at, title, project)
			VALUES ('manual', @start, @end, @title, @project) RETURNING id`
		)
		.get(input) as { id: number };
	return getEntry(db, id)!;
}

/**
 * Edit an entry. Calendar entries are left alone: the next sync would undo the change. Only the
 * running timer may stay without an end. Returns false if there is no such editable entry.
 */
export function updateEntry(db: Database.Database, id: number, input: EntryInput): boolean {
	return (
		db
			.prepare(
				`UPDATE time_entries SET start_at = @start, end_at = @end, title = @title,
					project = @project
				WHERE id = @id AND source <> 'calendar'
					AND (@end IS NOT NULL OR (source = 'timer' AND end_at IS NULL))`
			)
			.run({ ...input, id }).changes > 0
	);
}

/** Delete an entry other than a calendar one (sync would bring it back). */
export function deleteEntry(db: Database.Database, id: number): boolean {
	return (
		db.prepare("DELETE FROM time_entries WHERE id = ? AND source <> 'calendar'").run(id).changes > 0
	);
}

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/;

/** The month (`YYYY-MM`) that `now` falls in on the wall clock of `zone`. */
export function currentMonth(zone: string, now = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit' })
		.format(now)
		.slice(0, 7);
}

export function isMonth(value: string): boolean {
	return MONTH.test(value);
}

/** The month before or after `month` (`YYYY-MM`). */
export function shiftMonth(month: string, by: number): string {
	const [year, m] = month.split('-').map(Number);
	return new Date(Date.UTC(year, m - 1 + by, 1)).toISOString().slice(0, 7);
}

/** UTC bounds `[from, to)` of a month on the wall clock of `zone`. */
export function monthRange(month: string, zone: string): { from: string; to: string } {
	const bound = (m: string) => {
		const [year, mon] = m.split('-').map(Number);
		return new Date(wallToUtc(Date.UTC(year, mon - 1, 1), zone)).toISOString();
	};
	return { from: bound(month), to: bound(shiftMonth(month, 1)) };
}

/** Every entry starting in `month` on the wall clock of `zone`, oldest first. */
export function listMonthEntries(db: Database.Database, month: string, zone: string): TimeEntry[] {
	const { from, to } = monthRange(month, zone);
	return db
		.prepare(
			`SELECT ${COLUMNS} ${FROM} WHERE t.start_at >= ? AND t.start_at < ?
			ORDER BY t.start_at, t.id`
		)
		.all(from, to) as TimeEntry[];
}

const text = z.string().trim().max(500);

/** A text field of a form; undefined if missing or a file. */
export function formText(form: FormData, name: string): string | undefined {
	const value = form.get(name);
	return typeof value === 'string' ? value : undefined;
}

const entryFormSchema = z.object({
	title: text.default(''),
	project: text.default('').transform((v) => v || null),
	start: z.string().default(''),
	end: z.string().default('')
});

/** Timer form fields: what you work on and its project; returns an error message if invalid. */
export function parseTimerForm(
	form: FormData
): { title: string; project: string | null } | { error: string } {
	const parsed = entryFormSchema.safeParse({
		title: formText(form, 'title'),
		project: formText(form, 'project')
	});
	if (!parsed.success) return { error: parsed.error.issues[0].message };
	return { title: parsed.data.title, project: parsed.data.project };
}

/**
 * Read an entry form whose `start`/`end` are `datetime-local` values in `zone`. An empty end is
 * allowed only with `allowOpenEnd` (a running timer); returns an error message otherwise.
 */
export function parseEntryForm(
	form: FormData,
	zone: string,
	{ allowOpenEnd = false } = {}
): EntryInput | { error: string } {
	const parsed = entryFormSchema.safeParse(
		Object.fromEntries(['title', 'project', 'start', 'end'].map((k) => [k, formText(form, k)]))
	);
	if (!parsed.success) return { error: parsed.error.issues[0].message };
	const { title, project } = parsed.data;
	const start = fromLocalInput(parsed.data.start, zone);
	if (!start) return { error: 'Enter a valid start' };
	if (!parsed.data.end.trim()) {
		return allowOpenEnd ? { title, project, start, end: null } : { error: 'Enter an end' };
	}
	const end = fromLocalInput(parsed.data.end, zone);
	if (!end) return { error: 'Enter a valid end' };
	if (end < start) return { error: 'The end must not be before the start' };
	return { title, project, start, end };
}
