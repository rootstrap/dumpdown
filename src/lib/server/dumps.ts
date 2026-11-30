import type Database from 'better-sqlite3';

export const DUMP_STATUSES = ['new', 'triaged', 'archived'] as const;
export type DumpStatus = (typeof DUMP_STATUSES)[number];

/** Longest dump we accept, in characters. */
export const MAX_DUMP_LENGTH = 100_000;

export interface Dump {
	id: number;
	content: string;
	status: DumpStatus;
	created_at: string;
	processed_at: string | null;
	/** When the LLM last proposed tasks for this dump; set means it is waiting for review. */
	proposed_at: string | null;
}

export const DUMP_COLUMNS = 'id, content, status, created_at, processed_at, proposed_at';

/**
 * Validate raw dump text: trims surrounding whitespace and rejects empty or oversized input.
 * Returns the cleaned text or an error message.
 */
export function validateDumpText(text: unknown): { text: string } | { error: string } {
	if (typeof text !== 'string') return { error: 'text must be a string' };
	const trimmed = text.trim();
	if (!trimmed) return { error: 'text must not be empty' };
	if (trimmed.length > MAX_DUMP_LENGTH) {
		return { error: `text must be at most ${MAX_DUMP_LENGTH} characters` };
	}
	return { text: trimmed };
}

/** Save a new dump with status `new`. */
export function createDump(db: Database.Database, content: string): Dump {
	return db
		.prepare(`INSERT INTO dumps (content) VALUES (?) RETURNING ${DUMP_COLUMNS}`)
		.get(content) as Dump;
}

export function getDump(db: Database.Database, id: number): Dump | undefined {
	return db.prepare(`SELECT ${DUMP_COLUMNS} FROM dumps WHERE id = ?`).get(id) as Dump | undefined;
}

/** Most recent dumps first, optionally filtered by status. */
export function listDumps(
	db: Database.Database,
	{ limit = 50, status }: { limit?: number; status?: DumpStatus } = {}
): Dump[] {
	const where = status ? 'WHERE status = @status' : '';
	return db
		.prepare(
			`SELECT ${DUMP_COLUMNS} FROM dumps ${where} ORDER BY created_at DESC, id DESC LIMIT @limit`
		)
		.all({ limit, status }) as Dump[];
}

/** Change a dump's status; leaving `new` stamps `processed_at`. Returns false if not found. */
export function setDumpStatus(db: Database.Database, id: number, status: DumpStatus): boolean {
	const result = db
		.prepare(
			`UPDATE dumps SET status = @status,
				processed_at = CASE
					WHEN @status = 'new' THEN NULL
					ELSE COALESCE(processed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
				END
			WHERE id = @id`
		)
		.run({ id, status });
	return result.changes > 0;
}

/** Delete a dump. Returns false if it did not exist. */
export function deleteDump(db: Database.Database, id: number): boolean {
	return db.prepare('DELETE FROM dumps WHERE id = ?').run(id).changes > 0;
}
