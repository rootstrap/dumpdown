import type Database from 'better-sqlite3';
import { DUMP_COLUMNS, setDumpStatus, type Dump } from './dumps';
import { createTask, type Task } from './tasks';
import type { ProposalDraft } from './triage';

export interface Proposal {
	id: number;
	dump_id: number;
	title: string;
	notes: string | null;
	project: string | null;
	due_date: string | null;
	status: 'pending' | 'accepted' | 'rejected';
	task_id: number | null;
	created_at: string;
}

export interface ReviewItem {
	dump: Dump;
	proposals: Proposal[];
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

/** `new` dumps that have not been sent to the LLM yet, oldest first. */
export function listUntriagedDumps(db: Database.Database): Dump[] {
	return db
		.prepare(
			`SELECT ${DUMP_COLUMNS} FROM dumps WHERE status = 'new' AND proposed_at IS NULL
			ORDER BY created_at, id`
		)
		.all() as Dump[];
}

/**
 * Queue the LLM's proposals for a `new` dump and mark it as waiting for review. Normally this
 * claims a dump that has not been proposed yet; with `replace`, it swaps out the pending
 * proposals of one that has. Returns false, saving nothing, if the dump was claimed meanwhile
 * (e.g. a second tab), triaged, archived or deleted.
 */
export function saveProposals(
	db: Database.Database,
	dumpId: number,
	proposals: ProposalDraft[],
	{ replace = false }: { replace?: boolean } = {}
): boolean {
	const claim = db.prepare(
		`UPDATE dumps SET proposed_at = ${NOW}
		WHERE id = ? AND status = 'new' ${replace ? '' : 'AND proposed_at IS NULL'}`
	);
	const insert = db.prepare(
		`INSERT INTO proposals (dump_id, title, notes, project, due_date)
		VALUES (@dumpId, @title, @notes, @project, @due)`
	);
	return db.transaction(() => {
		if (claim.run(dumpId).changes === 0) return false;
		db.prepare("DELETE FROM proposals WHERE dump_id = ? AND status = 'pending'").run(dumpId);
		for (const p of proposals) insert.run({ dumpId, ...p });
		return true;
	})();
}

/**
 * Dumps waiting for review, oldest first, each with its pending proposals. A dump for which the
 * LLM found nothing is listed with no proposals, so a human still decides what happens to it.
 */
export function listReviewQueue(db: Database.Database): ReviewItem[] {
	const dumps = db
		.prepare(
			`SELECT ${DUMP_COLUMNS} FROM dumps WHERE status = 'new' AND proposed_at IS NOT NULL
			ORDER BY created_at, id`
		)
		.all() as Dump[];
	const pending = db.prepare(
		"SELECT * FROM proposals WHERE dump_id = ? AND status = 'pending' ORDER BY id"
	);
	return dumps.map((dump) => ({ dump, proposals: pending.all(dump.id) as Proposal[] }));
}

export function getProposal(db: Database.Database, id: number): Proposal | undefined {
	return db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as Proposal | undefined;
}

/** Once a dump has no pending proposals left, it has been triaged. */
function finishDumpIfReviewed(db: Database.Database, dumpId: number): void {
	const left = db
		.prepare("SELECT COUNT(*) FROM proposals WHERE dump_id = ? AND status = 'pending'")
		.pluck()
		.get(dumpId) as number;
	if (left === 0) setDumpStatus(db, dumpId, 'triaged');
}

/**
 * Accept a pending proposal, with the reviewer's edits, as a new task. Returns the task, or
 * `undefined` if the proposal does not exist or was already reviewed.
 */
export function acceptProposal(
	db: Database.Database,
	id: number,
	edited: ProposalDraft
): Task | undefined {
	return db.transaction(() => {
		const proposal = db
			.prepare(
				`UPDATE proposals SET status = 'accepted', title = @title, notes = @notes,
					project = @project, due_date = @due
				WHERE id = @id AND status = 'pending' RETURNING dump_id`
			)
			.get({ id, ...edited }) as { dump_id: number } | undefined;
		if (!proposal) return undefined;
		const task = createTask(db, { ...edited, dumpId: proposal.dump_id });
		db.prepare('UPDATE proposals SET task_id = ? WHERE id = ?').run(task.id, id);
		finishDumpIfReviewed(db, proposal.dump_id);
		return task;
	})();
}

/** Reject a pending proposal. Returns false if it does not exist or was already reviewed. */
export function rejectProposal(db: Database.Database, id: number): boolean {
	return db.transaction(() => {
		const proposal = db
			.prepare(
				"UPDATE proposals SET status = 'rejected' WHERE id = ? AND status = 'pending' RETURNING dump_id"
			)
			.get(id) as { dump_id: number } | undefined;
		if (proposal) finishDumpIfReviewed(db, proposal.dump_id);
		return Boolean(proposal);
	})();
}

/** Reject whatever is still pending for a dump and mark it triaged. */
export function dismissDump(db: Database.Database, dumpId: number): boolean {
	return db.transaction(() => {
		db.prepare(
			"UPDATE proposals SET status = 'rejected' WHERE dump_id = ? AND status = 'pending'"
		).run(dumpId);
		return setDumpStatus(db, dumpId, 'triaged');
	})();
}
