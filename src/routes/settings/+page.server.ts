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
import {
	addRule,
	categorySchema,
	createCategory,
	deleteCategory,
	deleteRule,
	listCategories,
	listRules,
	moveRule,
	nextCategoryColor,
	ruleSchema,
	updateCategory
} from '#lib/server/categories.ts';
import { getDb } from '#lib/server/db/index.ts';
import { formText } from '#lib/server/timeEntries.ts';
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
		syncMinutes: resolveSyncMinutes(),
		categories: listCategories(db),
		rules: listRules(db),
		nextColor: nextCategoryColor(db)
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
	},

	addCategory: async ({ request }) => {
		const form = await request.formData();
		const parsed = categorySchema.safeParse(Object.fromEntries(form));
		if (!parsed.success) return fail(400, { categoryError: parsed.error.issues[0].message });
		const created = createCategory(getDb(), parsed.data);
		if ('error' in created) return fail(409, { categoryError: created.error });
		return { categoryAdded: created.id };
	},

	updateCategory: async ({ request }) => {
		const form = await request.formData();
		const id = readId(form);
		const parsed = categorySchema.safeParse(Object.fromEntries(form));
		if (!parsed.success) return fail(400, { categoryError: parsed.error.issues[0].message });
		const updated = id ? updateCategory(getDb(), id, parsed.data) : false;
		if (updated === false) return fail(404, { categoryError: 'Category not found' });
		if (updated !== true) return fail(409, { categoryError: updated.error });
		return { categoryUpdated: id };
	},

	/** Its rules go with it; its entries become Uncategorized. */
	deleteCategory: async ({ request }) => {
		const id = readId(await request.formData());
		if (!id || !deleteCategory(getDb(), id)) {
			return fail(404, { categoryError: 'Category not found' });
		}
		return { categoryDeleted: id };
	},

	addRule: async ({ request }) => {
		const form = await request.formData();
		const parsed = ruleSchema.safeParse(Object.fromEntries(form));
		if (!parsed.success) {
			return fail(400, {
				ruleError: parsed.error.issues[0].message,
				pattern: formText(form, 'pattern') ?? ''
			});
		}
		const rule = addRule(getDb(), parsed.data);
		if (!rule) return fail(404, { ruleError: 'Category not found' });
		return { ruleAdded: rule.id };
	},

	deleteRule: async ({ request }) => {
		const id = readId(await request.formData());
		if (!id || !deleteRule(getDb(), id)) return fail(404, { ruleError: 'Rule not found' });
		return { ruleDeleted: id };
	},

	/** Move a rule one place up (`dir=up`) or down in the order. */
	moveRule: async ({ request }) => {
		const form = await request.formData();
		const id = readId(form);
		const by = form.get('dir') === 'up' ? -1 : 1;
		if (!id || !moveRule(getDb(), id, by)) return fail(404, { ruleError: 'Rule not found' });
		return { ruleMoved: id };
	}
} satisfies Actions;
