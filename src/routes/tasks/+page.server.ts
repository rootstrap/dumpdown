import { fail } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { listProjects, listTasks, setTaskDone } from '#lib/server/tasks.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const db = getDb();
	const project = url.searchParams.get('project') || undefined;
	return { tasks: listTasks(db, { project }), projects: listProjects(db), project };
};

export const actions = {
	toggle: async ({ request }) => {
		const form = await request.formData();
		const id = Number(form.get('id'));
		const done = form.get('done') === 'true';
		if (!Number.isInteger(id) || !setTaskDone(getDb(), id, done)) {
			return fail(404, { error: 'Task not found' });
		}
		return { toggled: id, done };
	}
} satisfies Actions;
