import { fail } from '@sveltejs/kit';
import { deleteUploadedEntries, getIncludeAllDay, importIcs } from '#lib/server/calendars.ts';
import { getDb } from '#lib/server/db/index.ts';
import {
	addManualEntry,
	currentMonth,
	deleteEntry,
	formText,
	getEntry,
	isMonth,
	listMonthEntries,
	parseEntryForm,
	parseTimerForm,
	shiftMonth,
	startTimer,
	stopTimer,
	updateEntry
} from '#lib/server/timeEntries.ts';
import {
	CsvError,
	importTimeCsv,
	parseTimeCsv,
	type ColumnMapping,
	type CsvImportOptions
} from '#lib/server/timeImport.ts';
import { serverZone, toLocalInput } from '#lib/server/zone.ts';
import type { Actions, PageServerLoad } from './$types';

/** How many parsed rows and row errors a preview or import result shows. */
const PREVIEW_ROWS = 5;
const SHOWN_ERRORS = 20;

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const zone = serverZone();
	const requested = url.searchParams.get('month') ?? '';
	const month = isMonth(requested) ? requested : currentMonth(zone);
	const entries = listMonthEntries(db, month, zone).map((entry) => ({
		...entry,
		startInput: toLocalInput(entry.start_at, zone),
		endInput: entry.end_at ? toLocalInput(entry.end_at, zone) : ''
	}));
	return {
		zone,
		month,
		prevMonth: shiftMonth(month, -1),
		nextMonth: shiftMonth(month, 1),
		entries,
		includeAllDay: getIncludeAllDay(db)
	};
};

const MAPPING_KEYS = ['start', 'end', 'duration', 'description', 'project'] as const;

/** CSV import options from the form; empty mapping fields are guessed from the header. */
function csvOptions(form: FormData): CsvImportOptions {
	const pick = <T extends string>(name: string, allowed: readonly T[]) => {
		const value = form.get(name);
		return allowed.find((a) => a === value);
	};
	const mapping: Partial<ColumnMapping> = {};
	for (const key of MAPPING_KEYS) {
		const value = formText(form, `map_${key}`)?.trim();
		if (value) mapping[key] = value;
	}
	return {
		preset: pick('preset', ['auto', 'toggl', 'clockify', 'generic'] as const),
		dateOrder: pick('dateOrder', ['auto', 'mdy', 'dmy'] as const),
		mapping,
		zone: serverZone()
	};
}

async function csvFile(form: FormData): Promise<{ name: string; text: string } | null> {
	const file = form.get('file');
	if (!(file instanceof File) || file.size === 0) return null;
	return { name: file.name, text: await file.text() };
}

function csvFailure(error: unknown) {
	if (error instanceof CsvError) return fail(400, { csvError: error.message });
	throw error;
}

function entryId(form: FormData): number {
	const id = Number(form.get('id'));
	return Number.isInteger(id) ? id : -1;
}

export const actions = {
	upload: async ({ request }) => {
		const file = (await request.formData()).get('file');
		if (!(file instanceof File) || file.size === 0) {
			return fail(400, { error: 'Choose an .ics file to upload' });
		}
		try {
			return { imported: importIcs(getDb(), await file.text()), file: file.name };
		} catch (error) {
			return fail(400, { error: error instanceof Error ? error.message : String(error) });
		}
	},

	clearUploads: () => ({ cleared: deleteUploadedEntries(getDb()) }),

	/** Parse a CSV export and show what an import would do, without saving anything. */
	previewCsv: async ({ request }) => {
		const form = await request.formData();
		const file = await csvFile(form);
		if (!file) return fail(400, { csvError: 'Choose a .csv file' });
		try {
			const parsed = parseTimeCsv(file.text, csvOptions(form));
			return {
				csvPreview: {
					file: file.name,
					preset: parsed.preset,
					headers: parsed.headers,
					mapping: parsed.mapping,
					dateOrder: parsed.dateOrder,
					rows: parsed.rows.slice(0, PREVIEW_ROWS),
					total: parsed.rows.length,
					errors: parsed.errors.slice(0, SHOWN_ERRORS),
					errorCount: parsed.errors.length
				}
			};
		} catch (error) {
			return csvFailure(error);
		}
	},

	importCsv: async ({ request }) => {
		const form = await request.formData();
		const file = await csvFile(form);
		if (!file) return fail(400, { csvError: 'Choose a .csv file' });
		try {
			const result = importTimeCsv(getDb(), file.text, csvOptions(form));
			return {
				csvImported: {
					file: file.name,
					added: result.added,
					skipped: result.skipped,
					errors: result.errors.slice(0, SHOWN_ERRORS),
					errorCount: result.errors.length
				}
			};
		} catch (error) {
			return csvFailure(error);
		}
	},

	startTimer: async ({ request }) => {
		const input = parseTimerForm(await request.formData());
		if ('error' in input) return fail(400, { entryError: input.error });
		const { started } = startTimer(getDb(), input);
		return { timerStarted: started.id };
	},

	stopTimer: () => {
		const stopped = stopTimer(getDb());
		if (!stopped) return fail(409, { entryError: 'No timer is running' });
		return { timerStopped: stopped.id };
	},

	addEntry: async ({ request }) => {
		const input = parseEntryForm(await request.formData(), serverZone());
		if ('error' in input) return fail(400, { entryError: input.error });
		return { added: addManualEntry(getDb(), { ...input, end: input.end! }).id };
	},

	updateEntry: async ({ request }) => {
		const db = getDb();
		const form = await request.formData();
		const id = entryId(form);
		const entry = getEntry(db, id);
		if (!entry || entry.source === 'calendar') return fail(404, { entryError: 'Entry not found' });
		const input = parseEntryForm(form, serverZone(), {
			allowOpenEnd: entry.source === 'timer' && entry.end_at === null
		});
		if ('error' in input) return fail(400, { entryError: input.error, id });
		updateEntry(db, id, input);
		return { updated: id };
	},

	deleteEntry: async ({ request }) => {
		const id = entryId(await request.formData());
		if (!deleteEntry(getDb(), id)) return fail(404, { entryError: 'Entry not found' });
		return { deleted: id };
	}
} satisfies Actions;
