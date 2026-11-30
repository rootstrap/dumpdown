import { describe, expect, it } from 'vitest';
import { createDump, deleteDump, getDump } from './dumps';
import {
	acceptProposal,
	dismissDump,
	getProposal,
	listReviewQueue,
	rejectProposal,
	saveProposals
} from './proposals';
import { listTasks } from './tasks';
import { createTestDb } from './testing/db';

const draft = (title: string) => ({ title, notes: null, project: null, due: null });

function setup() {
	const db = createTestDb();
	const dump = createDump(db, 'plumber, passport');
	saveProposals(db, dump.id, [draft('Call plumber'), draft('Renew passport')]);
	const [a, b] = listReviewQueue(db)[0].proposals;
	return { db, dump, a, b };
}

describe('proposals', () => {
	it('accepts an edited proposal as a task, once', () => {
		const { db, dump, a } = setup();
		const edited = { title: 'Call the plumber', notes: 'leak', project: 'Home', due: '2026-12-01' };
		const task = acceptProposal(db, a.id, edited);
		expect(task).toMatchObject({
			dump_id: dump.id,
			title: 'Call the plumber',
			notes: 'leak',
			project: 'Home',
			due_date: '2026-12-01',
			status: 'todo'
		});
		expect(getProposal(db, a.id)).toMatchObject({
			status: 'accepted',
			task_id: task!.id,
			title: 'Call the plumber'
		});
		expect(acceptProposal(db, a.id, edited)).toBeUndefined();
		expect(listTasks(db)).toHaveLength(1);
		expect(getDump(db, dump.id)?.status).toBe('new');
	});

	it('marks the dump triaged once every proposal is reviewed', () => {
		const { db, dump, a, b } = setup();
		acceptProposal(db, a.id, draft('Call plumber'));
		expect(rejectProposal(db, b.id)).toBe(true);
		expect(rejectProposal(db, b.id)).toBe(false);
		expect(getDump(db, dump.id)?.status).toBe('triaged');
		expect(listReviewQueue(db)).toEqual([]);
		expect(listTasks(db).map((t) => t.title)).toEqual(['Call plumber']);
	});

	it('dismisses a dump, rejecting what is left', () => {
		const { db, dump, a, b } = setup();
		expect(dismissDump(db, dump.id)).toBe(true);
		expect(getProposal(db, a.id)?.status).toBe('rejected');
		expect(getProposal(db, b.id)?.status).toBe('rejected');
		expect(getDump(db, dump.id)?.status).toBe('triaged');
		expect(listTasks(db)).toEqual([]);
		expect(dismissDump(db, 999)).toBe(false);
	});

	it('claims a dump only once, unless replacing its pending proposals', () => {
		const { db, dump, a } = setup();
		expect(saveProposals(db, dump.id, [draft('Duplicate')])).toBe(false);
		expect(listReviewQueue(db)[0].proposals).toHaveLength(2);

		acceptProposal(db, a.id, draft('Call plumber'));
		expect(saveProposals(db, dump.id, [draft('Fix tap')], { replace: true })).toBe(true);
		expect(listReviewQueue(db)[0].proposals.map((p) => p.title)).toEqual(['Fix tap']);
		expect(getProposal(db, a.id)?.status).toBe('accepted');

		dismissDump(db, dump.id);
		expect(saveProposals(db, dump.id, [draft('x')], { replace: true })).toBe(false);
		expect(saveProposals(db, 999, [draft('x')])).toBe(false);
	});

	it('removes proposals with their dump', () => {
		const { db, dump } = setup();
		deleteDump(db, dump.id);
		expect(db.prepare('SELECT COUNT(*) FROM proposals').pluck().get()).toBe(0);
	});
});
