import type Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { CsvError, parseCsv } from './csv';
import { serverZone, wallToUtc } from './zone';

export type Preset = 'toggl' | 'clockify' | 'generic';
export type DateOrder = 'mdy' | 'dmy';

/** Column names for a generic CSV. `start` and either `end` or `duration` are required. */
export interface ColumnMapping {
	start: string;
	end: string;
	duration: string;
	description: string;
	project: string;
}

export interface CsvImportOptions {
	/** Defaults to detecting Toggl or Clockify from the header, else generic. */
	preset?: Preset | 'auto';
	/** Columns for the generic preset; unset ones are guessed from the header. */
	mapping?: Partial<ColumnMapping>;
	/** How to read `01/02/2026`; by default decided from the file, else month first. */
	dateOrder?: DateOrder | 'auto';
	/** IANA zone of times without an offset; defaults to the server's (`TZ`). */
	zone?: string;
}

export interface ImportRow {
	line: number;
	start: string;
	end: string;
	title: string;
	project: string | null;
}

export interface RowError {
	line: number;
	message: string;
}

export interface ParsedCsv {
	preset: Preset;
	headers: string[];
	/** The columns used, as resolved from the preset or mapping. */
	mapping: Partial<ColumnMapping>;
	dateOrder: DateOrder;
	rows: ImportRow[];
	errors: RowError[];
}

export interface ImportResult {
	added: number;
	/** Rows already imported before (or repeated in the file). */
	skipped: number;
	errors: RowError[];
}

export { CsvError };

const MAX_TITLE = 500;

/** Each field's candidate header names (lowercase); a preset's start and end are date + time. */
const PRESET_COLUMNS: Record<Exclude<Preset, 'generic'>, Record<string, string[]>> = {
	toggl: {
		startDate: ['start date'],
		startTime: ['start time'],
		endDate: ['end date', 'stop date'],
		endTime: ['end time', 'stop time'],
		duration: ['duration'],
		description: ['description'],
		project: ['project']
	},
	clockify: {
		startDate: ['start date'],
		startTime: ['start time'],
		endDate: ['end date'],
		endTime: ['end time'],
		duration: ['duration (h)', 'duration'],
		description: ['description'],
		project: ['project']
	}
};

/** Toggl and Clockify detailed exports both split start/end into date and time columns. */
export function detectPreset(headers: string[]): Preset {
	const names = headers.map((h) => h.trim().toLowerCase());
	if (!names.includes('start date') || !names.includes('start time')) return 'generic';
	return names.some((n) => n.startsWith('duration (')) ? 'clockify' : 'toggl';
}

/** Guess generic columns from common header names. */
export function guessMapping(headers: string[]): Partial<ColumnMapping> {
	const find = (pattern: RegExp) => headers.find((h) => pattern.test(h.trim()));
	return {
		start: find(/^(start|begin|from)/i),
		end: find(/^(end|stop|finish|until|to)\b/i),
		duration: find(/^(duration|hours|time spent)/i),
		description: find(/^(description|title|summary|task|activity|note)/i),
		project: find(/^(project|client|category)/i)
	};
}

/** How to read each field of a row: the values of these columns joined by a space. */
type Plan = Record<'start' | 'end' | 'duration' | 'description' | 'project', number[]>;

function planColumns(
	headers: string[],
	preset: Preset,
	options: CsvImportOptions
): { plan: Plan; mapping: Partial<ColumnMapping> } {
	const lower = headers.map((h) => h.trim().toLowerCase());
	const index = (names: string[]) => {
		for (const name of names) {
			const i = lower.indexOf(name.trim().toLowerCase());
			if (i >= 0) return i;
		}
		return -1;
	};
	const cols = (...indexes: number[]) => indexes.filter((i) => i >= 0);

	if (preset === 'generic') {
		const guessed = guessMapping(headers);
		const mapping: Partial<ColumnMapping> = {};
		for (const key of ['start', 'end', 'duration', 'description', 'project'] as const) {
			const chosen = options.mapping?.[key]?.trim();
			const name = chosen === undefined ? guessed[key] : chosen || undefined;
			if (name === undefined) continue;
			if (index([name]) < 0) throw new CsvError(`The file has no column "${name}"`);
			mapping[key] = headers[index([name])];
		}
		if (!mapping.start) throw new CsvError('Choose the column with the start time');
		if (!mapping.end && !mapping.duration) {
			throw new CsvError('Choose a column with the end time or the duration');
		}
		const col = (name?: string) => (name ? [index([name])] : []);
		return {
			mapping,
			plan: {
				start: col(mapping.start),
				end: col(mapping.end),
				duration: col(mapping.duration),
				description: col(mapping.description),
				project: col(mapping.project)
			}
		};
	}

	const c = PRESET_COLUMNS[preset];
	const required = (names: string[]) => {
		const i = index(names);
		if (i < 0) throw new CsvError(`The file has no "${names[0]}" column`);
		return i;
	};
	const plan: Plan = {
		start: [required(c.startDate), required(c.startTime)],
		end: cols(index(c.endDate), index(c.endTime)),
		duration: cols(index(c.duration)),
		description: cols(index(c.description)),
		project: cols(index(c.project))
	};
	if (plan.end.length < 2) plan.end = [];
	if (plan.end.length === 0 && plan.duration.length === 0) {
		throw new CsvError('The file has neither end nor duration columns');
	}
	const name = (i: number[]) => (i.length ? i.map((n) => headers[n]).join(' + ') : undefined);
	return {
		plan,
		mapping: {
			start: name(plan.start),
			end: name(plan.end),
			duration: name(plan.duration),
			description: name(plan.description),
			project: name(plan.project)
		}
	};
}

const OFFSET_DATETIME =
	/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?)\s*(Z|[+-]\d{2}:?\d{2})$/i;
const LOCAL_DATETIME =
	/^(\d{1,4})([-/.])(\d{1,2})\2(\d{1,4})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?\s*([ap]\.?m\.?)?)?$/i;

/** The first two parts of a `/` or `-` date with the year last, for deciding the order. */
function slashParts(value: string): [number, number] | null {
	const m = /^(\d{1,2})([/-])(\d{1,2})\2\d{4}\b/.exec(value.trim());
	return m ? [Number(m[1]), Number(m[3])] : null;
}

/** Month or day first for `01/02/2026` or `01-02-2026`, decided by any value that rules one out. */
export function detectDateOrder(values: string[]): DateOrder | null {
	for (const value of values) {
		const parts = slashParts(value);
		if (parts?.[0] && parts[0] > 12) return 'dmy';
		if (parts?.[1] && parts[1] > 12) return 'mdy';
	}
	return null;
}

/**
 * Read a date and time as a UTC ISO string. Accepts ISO dates (with or without an offset),
 * `M/D/YYYY` or `D/M/YYYY` (also with `-`) per `order`, and `D.M.YYYY`, with a 24-hour or
 * AM/PM time.
 * Times without an offset are wall clock times in `zone`.
 */
export function parseDateTime(value: string, order: DateOrder, zone: string): string | null {
	const text = value.trim();
	const offset = OFFSET_DATETIME.exec(text);
	if (offset) {
		const tz =
			offset[3].toUpperCase() === 'Z' ? 'Z' : offset[3].replace(/(\d{2})(\d{2})$/, '$1:$2');
		const ms = Date.parse(`${offset[1]}T${offset[2]}${tz}`);
		return Number.isNaN(ms) ? null : new Date(ms).toISOString();
	}
	const m = LOCAL_DATETIME.exec(text);
	if (!m) return null;
	const [, a, sep, b, c, h = '0', min = '0', s = '0', meridiem] = m;
	let year: number, month: number, day: number;
	if (a.length === 4 && sep !== '.') [year, month, day] = [+a, +b, +c];
	else if (c.length !== 4) return null;
	else if (sep === '.' || order === 'dmy') [year, month, day] = [+c, +b, +a];
	else [year, month, day] = [+c, +a, +b];

	let hour = +h;
	if (meridiem) {
		if (hour < 1 || hour > 12) return null;
		hour = (hour % 12) + (meridiem[0].toLowerCase() === 'p' ? 12 : 0);
	}
	if (hour > 23 || +min > 59 || +s > 59) return null;
	const wall = Date.UTC(year, month - 1, day, hour, +min, +s);
	const date = new Date(wall);
	if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1) return null;
	if (date.getUTCDate() !== day) return null;
	return new Date(wallToUtc(wall, zone)).toISOString();
}

/** `1:30:00`, `1:30` or decimal hours (`1.5`, `1,5`) as milliseconds; null if unreadable. */
export function parseDuration(value: string): number | null {
	const text = value.trim();
	const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
	if (clock) return ((+clock[1] * 60 + +clock[2]) * 60 + +(clock[3] ?? 0)) * 1000;
	if (/^\d+(?:[.,]\d+)?$/.test(text)) return Math.round(Number(text.replace(',', '.')) * 3_600_000);
	return null;
}

/**
 * Read a time tracking CSV export. Rows that cannot be read are listed in `errors` with their
 * line; the rest are returned. Throws a {@link CsvError} only when the file as a whole is
 * unusable (no header, unterminated quote, required columns missing).
 */
export function parseTimeCsv(text: string, options: CsvImportOptions = {}): ParsedCsv {
	const records = parseCsv(text);
	const header = records.shift();
	if (!header) throw new CsvError('The file is empty');
	const headers = header.fields.map((h) => h.trim());
	const preset =
		!options.preset || options.preset === 'auto' ? detectPreset(headers) : options.preset;
	const { plan, mapping } = planColumns(headers, preset, options);
	const zone = options.zone ?? serverZone();
	const get = (fields: string[], cols: number[]) =>
		cols
			.map((i) => fields[i]?.trim() ?? '')
			.join(' ')
			.trim();

	const dateOrder =
		options.dateOrder && options.dateOrder !== 'auto'
			? options.dateOrder
			: (detectDateOrder(
					records.flatMap((r) => [get(r.fields, plan.start), get(r.fields, plan.end)])
				) ?? 'mdy');

	const rows: ImportRow[] = [];
	const errors: RowError[] = [];
	for (const { line, fields } of records) {
		const fail = (message: string) => errors.push({ line, message });
		if (fields.length < headers.length) {
			fail(`has ${fields.length} fields, the header has ${headers.length}`);
			continue;
		}
		const startText = get(fields, plan.start);
		const start = parseDateTime(startText, dateOrder, zone);
		if (!start) {
			fail(startText ? `cannot read the start "${startText}"` : 'has no start');
			continue;
		}
		const endText = get(fields, plan.end);
		const durationText = get(fields, plan.duration);
		let end: string | null;
		if (endText) {
			end = parseDateTime(endText, dateOrder, zone);
			if (!end) {
				fail(`cannot read the end "${endText}"`);
				continue;
			}
		} else if (durationText) {
			const ms = parseDuration(durationText);
			if (ms === null) {
				fail(`cannot read the duration "${durationText}"`);
				continue;
			}
			end = new Date(Date.parse(start) + ms).toISOString();
		} else {
			fail('has neither an end nor a duration');
			continue;
		}
		if (end < start) {
			fail('ends before it starts');
			continue;
		}
		rows.push({
			line,
			start,
			end,
			title: get(fields, plan.description).replace(/\s+/g, ' ').slice(0, MAX_TITLE),
			project: get(fields, plan.project).slice(0, MAX_TITLE) || null
		});
	}
	return { preset, headers, mapping, dateOrder, rows, errors };
}

/** A stable key for an imported entry, so importing the same rows again adds nothing. */
export function importKey(row: Pick<ImportRow, 'start' | 'end' | 'title' | 'project'>): string {
	const content = [row.start, row.end, row.title, row.project ?? ''].join('\u001f');
	return createHash('sha256').update(content).digest('hex').slice(0, 32);
}

/** Import a CSV export as `import` time entries, skipping rows imported before. */
export function importTimeCsv(
	db: Database.Database,
	text: string,
	options: CsvImportOptions = {}
): ImportResult & { preset: Preset } {
	const parsed = parseTimeCsv(text, options);
	const insert = db.prepare(
		`INSERT INTO time_entries (source, external_id, start_at, end_at, title, project)
		VALUES ('import', ?, ?, ?, ?, ?) ON CONFLICT (source, external_id) DO NOTHING`
	);
	let added = 0;
	db.transaction(() => {
		for (const row of parsed.rows) {
			added += insert.run(importKey(row), row.start, row.end, row.title, row.project).changes;
		}
	})();
	return {
		preset: parsed.preset,
		added,
		skipped: parsed.rows.length - added,
		errors: parsed.errors
	};
}
