import ICAL from 'ical.js';

/** One concrete calendar event occurrence, with UTC ISO timestamps. */
export interface Occurrence {
	uid: string;
	/** Original start of this occurrence (its RECURRENCE-ID), so moved instances keep their key. */
	occurrenceStart: string;
	start: string;
	end: string;
	title: string;
	allDay: boolean;
}

export interface ExpandOptions {
	/** Only occurrences starting in `[from, to)` are returned. */
	from: Date;
	to: Date;
	includeAllDay?: boolean;
	/** IANA zone for floating times and all-day dates; defaults to the server's zone. */
	defaultZone?: string;
}

/** The text could not be read as an iCalendar file. */
export class IcsError extends Error {
	override name = 'IcsError';
}

/** Stop expanding a single recurring event after this many occurrences. */
const MAX_ITERATIONS = 100_000;

/** Parse an ICS file and list the event occurrences in the window, recurrences expanded. */
export function expandIcs(text: string, options: ExpandOptions): Occurrence[] {
	const calendar = parseCalendar(text);
	const zones = new Map<string, ICAL.Timezone>();
	for (const vtimezone of calendar.getAllSubcomponents('vtimezone')) {
		const zone = new ICAL.Timezone(vtimezone);
		if (zone.tzid) zones.set(zone.tzid, zone);
	}
	const ctx: Context = {
		...options,
		includeAllDay: options.includeAllDay ?? false,
		defaultZone: options.defaultZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone,
		zones
	};

	// Group by UID: the master event plus its RECURRENCE-ID overrides.
	const byUid = new Map<string, { master?: ICAL.Component; overrides: ICAL.Component[] }>();
	for (const vevent of calendar.getAllSubcomponents('vevent')) {
		if (!vevent.hasProperty('dtstart')) continue;
		const uid = String(vevent.getFirstPropertyValue('uid') ?? '').trim() || fallbackUid(vevent);
		const group = byUid.get(uid) ?? { overrides: [] };
		if (vevent.hasProperty('recurrence-id')) group.overrides.push(vevent);
		else group.master = vevent;
		byUid.set(uid, group);
	}

	const occurrences: Occurrence[] = [];
	for (const [uid, { master, overrides }] of byUid) {
		const overridden = new Set<string>();
		for (const vevent of overrides) {
			// An override without a master in the feed still stands on its own.
			const event = new ICAL.Event(vevent, { exceptions: [] });
			const key = toUtc(event.recurrenceId, tzidOf(vevent.getFirstProperty('recurrence-id')), ctx);
			overridden.add(key);
			const occurrence = toOccurrence(uid, key, event.startDate, event.endDate, vevent, ctx);
			if (occurrence) occurrences.push(occurrence);
		}
		if (master) occurrences.push(...expandMaster(uid, master, overridden, ctx));
	}
	return occurrences.sort((a, b) => a.start.localeCompare(b.start) || a.uid.localeCompare(b.uid));
}

interface Context extends Required<ExpandOptions> {
	zones: Map<string, ICAL.Timezone>;
}

function parseCalendar(text: string): ICAL.Component {
	let root: ICAL.Component;
	try {
		// A file holding several VCALENDARs parses to a list of them; use the first.
		const jcal = ICAL.parse(text) as unknown[];
		root = new ICAL.Component((typeof jcal[0] === 'string' ? jcal : jcal[0]) as unknown[]);
	} catch (error) {
		// ical.js quotes the offending line, which may be a whole HTML login page.
		const reason = (error instanceof Error ? error.message : String(error)).slice(0, 200);
		throw new IcsError(`Not a valid iCalendar file: ${reason}`);
	}
	if (root.name !== 'vcalendar') throw new IcsError('Not a valid iCalendar file: no VCALENDAR');
	return root;
}

function fallbackUid(vevent: ICAL.Component): string {
	return `no-uid:${String(vevent.getFirstPropertyValue('summary') ?? '')}`;
}

function* expandMaster(
	uid: string,
	vevent: ICAL.Component,
	overridden: Set<string>,
	ctx: Context
): Generator<Occurrence> {
	// Pass `exceptions` explicitly: otherwise ical.js relates every RECURRENCE-ID in the file,
	// whatever its UID. Overrides are handled by the caller.
	const event = new ICAL.Event(vevent, { exceptions: [] });
	const startTzid = tzidOf(vevent.getFirstProperty('dtstart'));
	if (!event.isRecurring()) {
		const key = toUtc(event.startDate, startTzid, ctx);
		const occurrence = toOccurrence(uid, key, event.startDate, event.endDate, vevent, ctx);
		if (occurrence) yield occurrence;
		return;
	}

	// ical.js sees our TZID times as floating, so it would compare a UTC UNTIL or EXDATE with
	// wall-clock times. Apply both here by UTC instant instead.
	let until: string | undefined;
	for (const rrule of vevent.getAllProperties('rrule')) {
		const recur = rrule.getFirstValue() as ICAL.Recur;
		if (recur.until?.zone?.tzid !== 'UTC') continue;
		const limit = toUtc(recur.until, undefined, ctx);
		if (!until || limit > until) until = limit;
		recur.until = null;
		rrule.setValue(recur);
	}
	const excluded = new Set<string>();
	for (const exdate of vevent.getAllProperties('exdate')) {
		for (const value of exdate.getValues() as ICAL.Time[]) {
			excluded.add(toUtc(value, tzidOf(exdate), ctx));
		}
	}

	const to = ctx.to.toISOString();
	const iterator = event.iterator();
	for (let i = 0, next = iterator.next(); next && i < MAX_ITERATIONS; i++, next = iterator.next()) {
		const key = toUtc(next, startTzid, ctx);
		if (key >= to || (until && key > until)) break;
		if (overridden.has(key) || excluded.has(key)) continue;
		// ical.js derives each occurrence's end from its start, so it is in DTSTART's zone.
		const { startDate, endDate } = event.getOccurrenceDetails(next);
		const occurrence = toOccurrence(uid, key, startDate, endDate, vevent, ctx, 'dtstart');
		if (occurrence) yield occurrence;
	}
}

function toOccurrence(
	uid: string,
	occurrenceStart: string,
	startDate: ICAL.Time,
	endDate: ICAL.Time,
	vevent: ICAL.Component,
	ctx: Context,
	// DTEND may be missing (ical.js then derives the end from DTSTART) or carry its own TZID.
	endProp = vevent.hasProperty('dtend') ? 'dtend' : 'dtstart'
): Occurrence | null {
	const status = String(vevent.getFirstPropertyValue('status') ?? '').toUpperCase();
	if (status === 'CANCELLED') return null;
	const allDay = startDate.isDate;
	if (allDay && !ctx.includeAllDay) return null;

	const start = toUtc(startDate, tzidOf(vevent.getFirstProperty('dtstart')), ctx);
	if (start < ctx.from.toISOString() || start >= ctx.to.toISOString()) return null;
	const end = toUtc(endDate, tzidOf(vevent.getFirstProperty(endProp)), ctx);
	const title = String(vevent.getFirstPropertyValue('summary') ?? '').trim();
	return { uid, occurrenceStart, start, end: end > start ? end : start, title, allDay };
}

/**
 * Convert an iCalendar time to a UTC ISO string. ical.js only knows zones registered globally;
 * an unknown TZID silently becomes floating. So: UTC as is, an IANA TZID via `Intl`, else the
 * VTIMEZONE from the same file (e.g. Outlook's "W. Europe Standard Time"), else the default zone.
 */
function toUtc(time: ICAL.Time, tzid: string | undefined, ctx: Context): string {
	const wall = Date.UTC(time.year, time.month - 1, time.day, time.hour, time.minute, time.second);
	if (time.zone?.tzid === 'UTC') return new Date(wall).toISOString();
	if (time.isDate) tzid = undefined;
	if (tzid && isIanaZone(tzid)) return new Date(wallToUtc(wall, tzid)).toISOString();
	const vtimezone = tzid ? ctx.zones.get(tzid) : undefined;
	if (vtimezone) return new Date(wall - vtimezone.utcOffset(time) * 1000).toISOString();
	return new Date(wallToUtc(wall, ctx.defaultZone)).toISOString();
}

function tzidOf(property: ICAL.Property | null | undefined): string | undefined {
	return (property?.getParameter('tzid') as string | undefined) ?? undefined;
}

const formats = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormat(zone: string): Intl.DateTimeFormat | null {
	if (!formats.has(zone)) {
		let format: Intl.DateTimeFormat | null = null;
		try {
			format = new Intl.DateTimeFormat('en-US', {
				timeZone: zone,
				hourCycle: 'h23',
				year: 'numeric',
				month: 'numeric',
				day: 'numeric',
				hour: 'numeric',
				minute: 'numeric',
				second: 'numeric'
			});
		} catch {
			// Not a zone this runtime knows.
		}
		formats.set(zone, format);
	}
	return formats.get(zone) ?? null;
}

function isIanaZone(zone: string): boolean {
	return zoneFormat(zone) !== null;
}

/** Offset of `zone` from UTC at instant `ms`, in milliseconds. */
function zoneOffset(ms: number, zone: string): number {
	const parts = Object.fromEntries(
		zoneFormat(zone)!
			.formatToParts(ms)
			.map((p) => [p.type, Number(p.value)])
	);
	const asUtc = Date.UTC(
		parts.year,
		parts.month - 1,
		parts.day,
		parts.hour,
		parts.minute,
		parts.second
	);
	return asUtc - Math.floor(ms / 1000) * 1000;
}

/** The instant at which the wall clock in `zone` shows `wall` (wall time encoded as UTC). */
export function wallToUtc(wall: number, zone: string): number {
	if (!isIanaZone(zone)) return wall;
	const first = wall - zoneOffset(wall, zone);
	const offset = zoneOffset(first, zone);
	return wall - offset;
}
