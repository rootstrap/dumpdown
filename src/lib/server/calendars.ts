import type Database from 'better-sqlite3';
import { z } from 'zod';
import { IcsError, expandIcs, type Occurrence } from './ics';
import { getSetting, setSetting } from './settings';

export const DEFAULT_ICS_SYNC_MINUTES = 60;
const FETCH_TIMEOUT_MS = 60_000;
const SCHEDULER_TICK_MS = 60_000;
const INCLUDE_ALL_DAY_KEY = 'calendar.includeAllDay';

export interface Calendar {
	id: number;
	name: string;
	url: string;
	synced_at: string | null;
	last_error: string | null;
	created_at: string;
	/** How many time entries this calendar has. */
	entries: number;
}

export interface SyncResult {
	added: number;
	updated: number;
	removed: number;
}

export interface SyncOptions {
	now?: Date;
	fetchFn?: typeof fetch;
	/** IANA zone for floating times and all-day events; defaults to the server's (`TZ`). */
	defaultZone?: string;
}

/** Minutes between automatic syncs from `ICS_SYNC_MINUTES`; 0 turns automatic sync off. */
export function resolveSyncMinutes(env: NodeJS.ProcessEnv = process.env): number {
	const raw = env.ICS_SYNC_MINUTES?.trim();
	const minutes = Number(raw);
	return raw && Number.isFinite(minutes) && minutes >= 0 ? minutes : DEFAULT_ICS_SYNC_MINUTES;
}

/** Events are imported from 13 months ago up to one month ahead. */
export function syncWindow(now: Date): { from: Date; to: Date } {
	const from = new Date(now);
	from.setUTCMonth(from.getUTCMonth() - 13);
	const to = new Date(now);
	to.setUTCMonth(to.getUTCMonth() + 1);
	return { from, to };
}

/** `webcal://` links are plain HTTPS; anything but http(s) is refused. */
export function normalizeIcsUrl(input: string): string | null {
	let url: URL;
	try {
		url = new URL(input.trim().replace(/^webcals?:\/\//i, 'https://'));
	} catch {
		return null;
	}
	return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
}

export const calendarSchema = z.object({
	name: z.string().trim().min(1, 'Name must not be empty').max(100),
	url: z.string().transform((value, ctx) => {
		const url = normalizeIcsUrl(value);
		if (!url) ctx.addIssue({ code: 'custom', message: 'Enter an http(s) or webcal URL' });
		return url ?? '';
	})
});

const COLUMNS = `c.id, c.name, c.url, c.synced_at, c.last_error, c.created_at,
	(SELECT COUNT(*) FROM time_entries t WHERE t.calendar_id = c.id) AS entries`;

export function createCalendar(db: Database.Database, input: { name: string; url: string }) {
	const { id } = db
		.prepare('INSERT INTO calendars (name, url) VALUES (@name, @url) RETURNING id')
		.get(input) as { id: number };
	return getCalendar(db, id)!;
}

export function getCalendar(db: Database.Database, id: number): Calendar | undefined {
	return db.prepare(`SELECT ${COLUMNS} FROM calendars c WHERE c.id = ?`).get(id) as
		Calendar | undefined;
}

export function listCalendars(db: Database.Database): Calendar[] {
	return db
		.prepare(`SELECT ${COLUMNS} FROM calendars c ORDER BY c.name COLLATE NOCASE, c.id`)
		.all() as Calendar[];
}

/** Delete a subscription and its time entries. Returns false if it does not exist. */
export function deleteCalendar(db: Database.Database, id: number): boolean {
	return db.prepare('DELETE FROM calendars WHERE id = ?').run(id).changes > 0;
}

/** Whether all-day events are imported. Off by default: they would swamp the time audit. */
export function getIncludeAllDay(db: Database.Database): boolean {
	return getSetting<boolean>(db, INCLUDE_ALL_DAY_KEY, false) === true;
}

export function setIncludeAllDay(db: Database.Database, include: boolean): void {
	setSetting(db, INCLUDE_ALL_DAY_KEY, include);
}

interface StoredEntry {
	id: number;
	external_id: string;
	start_at: string;
	end_at: string | null;
	title: string;
}

/**
 * Upsert occurrences as calendar time entries of one subscription (or of uploads, with
 * `calendarId` null), keyed by UID and original occurrence start. With `removeMissingIn`, entries
 * starting in that window that are no longer in `occurrences` are deleted.
 */
export function saveOccurrences(
	db: Database.Database,
	calendarId: number | null,
	occurrences: Occurrence[],
	removeMissingIn?: { from: Date; to: Date }
): SyncResult {
	const result: SyncResult = { added: 0, updated: 0, removed: 0 };
	const prefix = calendarId ?? 'upload';
	const insert = db.prepare(
		`INSERT INTO time_entries (source, calendar_id, external_id, start_at, end_at, title)
		VALUES ('calendar', ?, ?, ?, ?, ?)`
	);
	const update = db.prepare(
		'UPDATE time_entries SET start_at = ?, end_at = ?, title = ? WHERE id = ?'
	);
	const remove = db.prepare('DELETE FROM time_entries WHERE id = ?');

	db.transaction(() => {
		const stored = db
			.prepare(
				`SELECT id, external_id, start_at, end_at, title FROM time_entries
				WHERE source = 'calendar' AND calendar_id IS ?`
			)
			.all(calendarId) as StoredEntry[];
		const byKey = new Map(stored.map((entry) => [entry.external_id, entry]));
		const seen = new Set<string>();

		for (const o of occurrences) {
			const key = `${prefix}:${o.uid}:${o.occurrenceStart}`;
			if (seen.has(key)) continue;
			seen.add(key);
			const entry = byKey.get(key);
			if (!entry) {
				insert.run(calendarId, key, o.start, o.end, o.title);
				result.added++;
			} else if (entry.start_at !== o.start || entry.end_at !== o.end || entry.title !== o.title) {
				update.run(o.start, o.end, o.title, entry.id);
				result.updated++;
			}
		}

		if (removeMissingIn) {
			const from = removeMissingIn.from.toISOString();
			const to = removeMissingIn.to.toISOString();
			for (const entry of stored) {
				if (seen.has(entry.external_id) || entry.start_at < from || entry.start_at >= to) continue;
				remove.run(entry.id);
				result.removed++;
			}
		}
	})();
	return result;
}

function expandOptions(db: Database.Database, options: SyncOptions) {
	return {
		...syncWindow(options.now ?? new Date()),
		includeAllDay: getIncludeAllDay(db),
		defaultZone: options.defaultZone
	};
}

/**
 * Import an uploaded ICS file. Re-uploading updates events in place; since a file is not a
 * feed, events missing from it are kept. Throws an {@link IcsError} for invalid files.
 */
export function importIcs(db: Database.Database, text: string, options: SyncOptions = {}) {
	return saveOccurrences(db, null, expandIcs(text, expandOptions(db, options)));
}

async function fetchIcs(url: string, fetchFn: typeof fetch): Promise<string> {
	try {
		const response = await fetchFn(url, {
			headers: { accept: 'text/calendar, */*' },
			signal: AbortSignal.timeout(FETCH_TIMEOUT_MS)
		});
		if (!response.ok) throw new IcsError(`the server returned HTTP ${response.status}`);
		return await response.text();
	} catch (error) {
		if (error instanceof IcsError) throw error;
		if (error instanceof Error && error.name === 'TimeoutError') {
			throw new IcsError(`the server did not answer within ${FETCH_TIMEOUT_MS / 1000}s`);
		}
		const cause = error instanceof Error ? (error.cause ?? error) : error;
		const reason = cause instanceof Error ? cause.message : String(cause);
		// The URL is a secret; never echo it.
		throw new IcsError(`could not fetch the calendar: ${reason.replaceAll(url, '<url>')}`);
	}
}

/**
 * Fetch one subscription and bring its entries in line with the feed. A failed fetch or an
 * invalid feed changes no entries; the error is recorded on the calendar and returned.
 */
export async function syncCalendar(
	db: Database.Database,
	id: number,
	options: SyncOptions = {}
): Promise<SyncResult | { error: string }> {
	const calendar = getCalendar(db, id);
	if (!calendar) return { error: 'Calendar not found' };
	const record = db.prepare('UPDATE calendars SET synced_at = ?, last_error = ? WHERE id = ?');
	try {
		const text = await fetchIcs(calendar.url, options.fetchFn ?? fetch);
		const expand = expandOptions(db, options);
		const result = saveOccurrences(db, id, expandIcs(text, expand), expand);
		record.run((options.now ?? new Date()).toISOString(), null, id);
		return result;
	} catch (error) {
		const message = error instanceof Error ? error.message : String(error);
		record.run((options.now ?? new Date()).toISOString(), message, id);
		return { error: message };
	}
}

/** Sync every subscription not attempted within the last `minutes`, one after another. */
export async function syncDueCalendars(
	db: Database.Database,
	minutes: number,
	options: SyncOptions = {}
): Promise<void> {
	const now = options.now ?? new Date();
	const cutoff = new Date(now.getTime() - minutes * 60_000).toISOString();
	const due = db
		.prepare('SELECT id, name FROM calendars WHERE synced_at IS NULL OR synced_at <= ? ORDER BY id')
		.all(cutoff) as { id: number; name: string }[];
	for (const { id, name } of due) {
		const result = await syncCalendar(db, id, { ...options, now });
		if ('error' in result) console.error(`Calendar "${name}" sync failed: ${result.error}`);
	}
}

/**
 * Sync due subscriptions now and then every minute, so each one syncs every `minutes`
 * (0 disables). Runs never overlap. Returns a function that stops the schedule.
 */
export function startCalendarSync(
	db: Database.Database,
	minutes: number,
	options: Omit<SyncOptions, 'now'> = {}
): () => void {
	if (minutes <= 0) return () => {};
	let running = false;
	const tick = async () => {
		if (running) return;
		running = true;
		try {
			await syncDueCalendars(db, minutes, options);
		} catch (error) {
			console.error('Calendar sync failed:', error);
		} finally {
			running = false;
		}
	};
	void tick();
	const timer = setInterval(() => void tick(), SCHEDULER_TICK_MS);
	timer.unref();
	return () => clearInterval(timer);
}

export interface CalendarEntry {
	id: number;
	start_at: string;
	end_at: string | null;
	title: string;
	/** Subscription name, or null for uploaded files. */
	calendar: string | null;
}

/** The latest calendar entries, newest first. */
export function listCalendarEntries(db: Database.Database, limit = 100): CalendarEntry[] {
	return db
		.prepare(
			`SELECT t.id, t.start_at, t.end_at, t.title, c.name AS calendar
			FROM time_entries t LEFT JOIN calendars c ON c.id = t.calendar_id
			WHERE t.source = 'calendar' ORDER BY t.start_at DESC, t.id DESC LIMIT ?`
		)
		.all(limit) as CalendarEntry[];
}

/** Delete every event that came from an uploaded file. Returns how many were removed. */
export function deleteUploadedEntries(db: Database.Database): number {
	return db
		.prepare("DELETE FROM time_entries WHERE source = 'calendar' AND calendar_id IS NULL")
		.run().changes;
}
