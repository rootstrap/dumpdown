import { fail } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { createDump, deleteDump, listDumps, validateDumpText } from '#lib/server/dumps.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => ({ dumps: listDumps(getDb()) });

export const actions = {
	create: async ({ request }) => {
		const text = (await request.formData()).get('text');
		const result = validateDumpText(text);
		if ('error' in result) return fail(400, { error: result.error, text });
		createDump(getDb(), result.text);
		return { saved: true };
	},
	delete: async ({ request }) => {
		const id = Number((await request.formData()).get('id'));
		if (!Number.isInteger(id) || !deleteDump(getDb(), id)) {
			return fail(404, { error: 'Dump not found' });
		}
		return { deleted: id };
	}
} satisfies Actions;
