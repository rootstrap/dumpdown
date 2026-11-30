import { describe, expect, it } from 'vitest';
import {
	MAX_DUMP_LENGTH,
	createDump,
	deleteDump,
	getDump,
	listDumps,
	setDumpStatus,
	validateDumpText
} from './dumps';
import { createTestDb } from './testing/db';

describe('validateDumpText', () => {
	it('trims and accepts text', () => {
		expect(validateDumpText('  buy milk \n')).toEqual({ text: 'buy milk' });
	});

	it('rejects non-strings, blank and oversized text', () => {
		expect(validateDumpText(42)).toHaveProperty('error');
		expect(validateDumpText(undefined)).toHaveProperty('error');
		expect(validateDumpText(' \n\t ')).toHaveProperty('error');
		expect(validateDumpText('x'.repeat(MAX_DUMP_LENGTH + 1))).toHaveProperty('error');
		expect(validateDumpText('x'.repeat(MAX_DUMP_LENGTH))).toHaveProperty('text');
	});
});

describe('dumps', () => {
	it('creates a dump with status new', () => {
		const db = createTestDb();
		const dump = createDump(db, 'call the dentist');
		expect(dump).toMatchObject({ content: 'call the dentist', status: 'new', processed_at: null });
		expect(dump.created_at).toMatch(/^\d{4}-\d{2}-\d{2}T.*Z$/);
		expect(getDump(db, dump.id)).toEqual(dump);
	});

	it('lists newest first, with limit and status filter', () => {
		const db = createTestDb();
		const a = createDump(db, 'a');
		const b = createDump(db, 'b');
		const c = createDump(db, 'c');
		db.prepare('UPDATE dumps SET created_at = ? WHERE id = ?').run(
			'2020-01-01T00:00:00.000Z',
			c.id
		);

		expect(listDumps(db).map((d) => d.content)).toEqual(['b', 'a', 'c']);
		expect(listDumps(db, { limit: 1 }).map((d) => d.id)).toEqual([b.id]);

		setDumpStatus(db, a.id, 'archived');
		expect(listDumps(db, { status: 'archived' }).map((d) => d.id)).toEqual([a.id]);
		expect(listDumps(db, { status: 'new' }).map((d) => d.id)).toEqual([b.id, c.id]);
	});

	it('moves through statuses and stamps processed_at', () => {
		const db = createTestDb();
		const { id } = createDump(db, 'x');
		expect(setDumpStatus(db, id, 'triaged')).toBe(true);
		const triaged = getDump(db, id)!;
		expect(triaged.status).toBe('triaged');
		expect(triaged.processed_at).not.toBeNull();

		setDumpStatus(db, id, 'archived');
		expect(getDump(db, id)).toMatchObject({
			status: 'archived',
			processed_at: triaged.processed_at
		});

		setDumpStatus(db, id, 'new');
		expect(getDump(db, id)).toMatchObject({ status: 'new', processed_at: null });
		expect(setDumpStatus(db, 999, 'triaged')).toBe(false);
	});

	it('rejects unknown statuses at the database level', () => {
		const db = createTestDb();
		const { id } = createDump(db, 'x');
		expect(() => db.prepare("UPDATE dumps SET status = 'done' WHERE id = ?").run(id)).toThrow(
			/CHECK/
		);
	});

	it('deletes a dump', () => {
		const db = createTestDb();
		const { id } = createDump(db, 'x');
		expect(deleteDump(db, id)).toBe(true);
		expect(getDump(db, id)).toBeUndefined();
		expect(deleteDump(db, id)).toBe(false);
	});
});
