import { describe, expect, it } from 'vitest';
import { createTask, listProjects, listTasks, setTaskDone } from './tasks';
import { createTestDb } from './testing/db';

const task = (title: string, project: string | null = null, due: string | null = null) => ({
	title,
	notes: null,
	project,
	due
});

describe('tasks', () => {
	it('lists open tasks by due date, done ones last, and filters by project', () => {
		const db = createTestDb();
		const later = createTask(db, task('later', 'Home', '2026-12-20'));
		const soon = createTask(db, task('soon', 'Work', '2026-12-01'));
		const someday = createTask(db, task('someday', 'Home'));
		const finished = createTask(db, task('finished', null, '2026-11-01'));
		setTaskDone(db, finished.id, true);

		expect(listTasks(db).map((t) => t.id)).toEqual([soon.id, later.id, someday.id, finished.id]);
		expect(listTasks(db, { project: 'Home' }).map((t) => t.id)).toEqual([later.id, someday.id]);
		expect(listProjects(db)).toEqual(['Home', 'Work']);
	});

	it('toggles done', () => {
		const db = createTestDb();
		const { id } = createTask(db, task('x'));
		expect(setTaskDone(db, id, true)).toBe(true);
		expect(listTasks(db)[0].status).toBe('done');
		setTaskDone(db, id, false);
		expect(listTasks(db)[0].status).toBe('todo');
		expect(setTaskDone(db, 999, true)).toBe(false);
	});
});
