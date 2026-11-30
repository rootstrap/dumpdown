import { fail } from '@sveltejs/kit';
import {
	deleteUploadedEntries,
	getIncludeAllDay,
	importIcs,
	listCalendarEntries
} from '#lib/server/calendars.ts';
import { getDb } from '#lib/server/db/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	return { entries: listCalendarEntries(db), includeAllDay: getIncludeAllDay(db) };
};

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

	clearUploads: () => ({ cleared: deleteUploadedEntries(getDb()) })
} satisfies Actions;
