import type Database from 'better-sqlite3';

export interface Task {
	id: number;
	dump_id: number | null;
	title: string;
	notes: string | null;
	project: string | null;
	status: 'todo' | 'doing' | 'done' | 'dropped';
	due_date: string | null;
	created_at: string;
	updated_at: string;
}

const COLUMNS = 'id, dump_id, title, notes, project, status, due_date, created_at, updated_at';

export interface NewTask {
	title: string;
	notes: string | null;
	project: string | null;
	due: string | null;
	dumpId?: number | null;
}

export function createTask(db: Database.Database, task: NewTask): Task {
	return db
		.prepare(
			`INSERT INTO tasks (dump_id, title, notes, project, due_date)
			VALUES (@dumpId, @title, @notes, @project, @due) RETURNING ${COLUMNS}`
		)
		.get({ dumpId: null, ...task }) as Task;
}

/** Open tasks first (soonest due, then oldest), then finished ones; optionally one project's. */
export function listTasks(db: Database.Database, { project }: { project?: string } = {}): Task[] {
	const where = project ? 'WHERE project = ?' : '';
	return db
		.prepare(
			`SELECT ${COLUMNS} FROM tasks ${where}
			ORDER BY status IN ('done', 'dropped'), due_date IS NULL, due_date, created_at, id`
		)
		.all(...(project ? [project] : [])) as Task[];
}

/** Distinct project names, alphabetically. */
export function listProjects(db: Database.Database): string[] {
	return db
		.prepare(
			'SELECT DISTINCT project FROM tasks WHERE project IS NOT NULL ORDER BY project COLLATE NOCASE'
		)
		.pluck()
		.all() as string[];
}

/** Mark a task done or back to todo. Returns false if it does not exist. */
export function setTaskDone(db: Database.Database, id: number, done: boolean): boolean {
	return (
		db
			.prepare(
				`UPDATE tasks SET status = ?, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
				WHERE id = ?`
			)
			.run(done ? 'done' : 'todo', id).changes > 0
	);
}
