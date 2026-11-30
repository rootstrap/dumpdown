import { fail } from '@sveltejs/kit';
import {
	calendarSchema,
	createCalendar,
	deleteCalendar,
	getCalendar,
	getIncludeAllDay,
	listCalendars,
	resolveSyncMinutes,
	setIncludeAllDay,
	syncCalendar
} from '#lib/server/calendars.ts';
import { getDb } from '#lib/server/db/index.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	return {
		// ICS links are secrets: only the host is sent to the browser.
		calendars: listCalendars(db).map(({ url, ...calendar }) => ({
			...calendar,
			host: new URL(url).host
		})),
		includeAllDay: getIncludeAllDay(db),
		syncMinutes: resolveSyncMinutes()
	};
};

function readId(form: FormData): number | undefined {
	const id = Number(form.get('id'));
	return Number.isInteger(id) && id > 0 ? id : undefined;
}

export const actions = {
	/** Subscribe to an ICS URL and sync it right away. */
	add: async ({ request }) => {
		const form = await request.formData();
		const name = form.get('name');
		const parsed = calendarSchema.safeParse({ name, url: form.get('url') });
		if (!parsed.success) {
			return fail(400, {
				error: parsed.error.issues[0].message,
				name: typeof name === 'string' ? name : ''
			});
		}
		const db = getDb();
		const { id } = createCalendar(db, parsed.data);
		const result = await syncCalendar(db, id);
		return 'error' in result ? { added: id, error: result.error, id } : { added: id, result, id };
	},

	sync: async ({ request }) => {
		const db = getDb();
		const id = readId(await request.formData());
		if (!id || !getCalendar(db, id)) return fail(404, { error: 'Calendar not found' });
		const result = await syncCalendar(db, id);
		if ('error' in result) return fail(502, { error: result.error, id });
		return { synced: id, result, id };
	},

	delete: async ({ request }) => {
		const id = readId(await request.formData());
		if (!id || !deleteCalendar(getDb(), id)) return fail(404, { error: 'Calendar not found' });
		return { deleted: id };
	},

	/** Takes effect on the next sync or upload. */
	allDay: async ({ request }) => {
		const include = (await request.formData()).get('includeAllDay') === 'on';
		setIncludeAllDay(getDb(), include);
		return { includeAllDay: include };
	}
} satisfies Actions;
