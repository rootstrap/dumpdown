import { describe, expect, it, vi } from 'vitest';
import { createDump, getDump } from './dumps';
import { LlmError, createChatClient, type Chat } from './llm';
import { listReviewQueue, listUntriagedDumps } from './proposals';
import { createTestDb } from './testing/db';
import {
	TriageError,
	extractJson,
	parseProposals,
	proposeTasks,
	triageDump,
	triageNewDumps
} from './triage';

const VALID = JSON.stringify([
	{ title: 'Call the plumber', notes: 'kitchen leak', project: 'Home', due: '2026-12-02' },
	{ title: 'Renew passport' }
]);
const EXPECTED = [
	{ title: 'Call the plumber', notes: 'kitchen leak', project: 'Home', due: '2026-12-02' },
	{ title: 'Renew passport', notes: null, project: null, due: null }
];
const GARBAGE = 'Sure! Here are your tasks: call the plumber, renew passport.';

/** A mocked OpenAI-compatible server answering with each reply in turn. */
function mockLlm(...replies: string[]) {
	const fetchFn = vi.fn<typeof fetch>(() => {
		const content = replies.shift();
		if (content === undefined) throw new Error('unexpected extra LLM call');
		return Promise.resolve(Response.json({ choices: [{ message: { content } }] }));
	});
	const chat = createChatClient(
		{ baseUrl: 'http://llm.test/v1', model: 'm', timeoutMs: 1000 },
		fetchFn
	);
	const sentMessages = (call: number) =>
		(JSON.parse(fetchFn.mock.calls[call][1]?.body as string) as { messages: unknown[] }).messages;
	return { fetchFn, chat, sentMessages };
}

describe('extractJson', () => {
	it('strips code fences and reasoning tags', () => {
		expect(extractJson('```json\n[1]\n```')).toBe('[1]');
		expect(extractJson('Here you go:\n```\n[2]\n```\nEnjoy')).toBe('[2]');
		expect(extractJson('<think>hmm [x]</think>\n[3]')).toBe('[3]');
		expect(extractJson('  [4] ')).toBe('[4]');
	});
});

describe('parseProposals', () => {
	it('validates and normalizes proposals', () => {
		expect(parseProposals(VALID)).toEqual({ proposals: EXPECTED });
		expect(
			parseProposals(
				JSON.stringify([{ title: '  x ', notes: ' ', project: null, due: 'next week' }])
			)
		).toEqual({ proposals: [{ title: 'x', notes: null, project: null, due: null }] });
		expect(parseProposals('[{"title": "x", "due": "2026-02-30"}]')).toMatchObject({
			proposals: [{ due: null }]
		});
		expect(parseProposals('{"tasks": [{"title": "x"}]}')).toMatchObject({
			proposals: [{ title: 'x' }]
		});
		expect(parseProposals('[]')).toEqual({ proposals: [] });
	});

	it('explains invalid replies', () => {
		expect(parseProposals(GARBAGE)).toEqual({ error: 'The reply is not valid JSON.' });
		expect(parseProposals('[{"notes": "no title"}]')).toHaveProperty(
			'error',
			expect.stringMatching(/at 0\.title/)
		);
		expect(parseProposals('{"title": "not an array"}')).toHaveProperty('error');
		expect(parseProposals('[{"title": "   "}]')).toHaveProperty('error');
	});
});

describe('proposeTasks', () => {
	it('accepts valid JSON in one call', async () => {
		const llm = mockLlm(VALID);
		expect(await proposeTasks(llm.chat, 'plumber, passport', '2026-11-30')).toEqual(EXPECTED);
		expect(llm.fetchFn).toHaveBeenCalledTimes(1);
		const [system, user] = llm.sentMessages(0) as { role: string; content: string }[];
		expect(system).toMatchObject({
			role: 'system',
			content: expect.stringContaining('JSON array') as string
		});
		expect(user.content).toContain('Today is 2026-11-30.');
		expect(user.content).toContain('plumber, passport');
	});

	it('accepts fenced JSON in one call', async () => {
		const llm = mockLlm('```json\n' + VALID + '\n```');
		expect(await proposeTasks(llm.chat, 'dump')).toEqual(EXPECTED);
		expect(llm.fetchFn).toHaveBeenCalledTimes(1);
	});

	it('retries once after garbage, with the problem explained', async () => {
		const llm = mockLlm(GARBAGE, VALID);
		expect(await proposeTasks(llm.chat, 'dump')).toEqual(EXPECTED);
		expect(llm.fetchFn).toHaveBeenCalledTimes(2);
		expect(llm.sentMessages(1).slice(2)).toEqual([
			{ role: 'assistant', content: GARBAGE },
			{ role: 'user', content: expect.stringContaining('not valid JSON') as string }
		]);
	});

	it('retries once after JSON with the wrong shape', async () => {
		const llm = mockLlm('[{"task": "x"}]', VALID);
		expect(await proposeTasks(llm.chat, 'dump')).toEqual(EXPECTED);
		expect(llm.fetchFn).toHaveBeenCalledTimes(2);
	});

	it('gives up after garbage twice', async () => {
		const llm = mockLlm(GARBAGE, GARBAGE);
		await expect(proposeTasks(llm.chat, 'dump')).rejects.toThrow(TriageError);
		expect(llm.fetchFn).toHaveBeenCalledTimes(2);
	});
});

describe('triageDump', () => {
	it('queues proposals for review without creating tasks', async () => {
		const db = createTestDb();
		const dump = createDump(db, 'plumber, passport');
		expect(await triageDump(db, dump, mockLlm(VALID).chat)).toBe(2);

		const [item] = listReviewQueue(db);
		expect(item.dump).toMatchObject({ id: dump.id, status: 'new' });
		expect(item.dump.proposed_at).not.toBeNull();
		expect(item.proposals).toMatchObject([
			{ title: 'Call the plumber', due_date: '2026-12-02', status: 'pending' },
			{ title: 'Renew passport', status: 'pending' }
		]);
		expect(db.prepare('SELECT COUNT(*) FROM tasks').pluck().get()).toBe(0);
	});

	it('stores nothing after garbage twice', async () => {
		const db = createTestDb();
		const dump = createDump(db, 'x');
		await expect(triageDump(db, dump, mockLlm(GARBAGE, GARBAGE).chat)).rejects.toThrow(TriageError);
		expect(listReviewQueue(db)).toEqual([]);
		expect(getDump(db, dump.id)).toMatchObject({ status: 'new', proposed_at: null });
		expect(db.prepare('SELECT COUNT(*) FROM proposals').pluck().get()).toBe(0);
	});

	it('keeps a dump with no proposals in the review queue', async () => {
		const db = createTestDb();
		const dump = createDump(db, 'feeling tired');
		expect(await triageDump(db, dump, mockLlm('[]').chat)).toBe(0);
		expect(listReviewQueue(db)).toEqual([
			{ dump: expect.objectContaining({ id: dump.id, status: 'new' }) as object, proposals: [] }
		]);
	});
});

describe('triageNewDumps', () => {
	it('triages each untriaged dump once and reports failures', async () => {
		const db = createTestDb();
		const a = createDump(db, 'a');
		const b = createDump(db, 'b');
		const c = createDump(db, 'c');
		const llm = mockLlm(VALID, GARBAGE, GARBAGE, '[{"title": "c"}]');

		const summary = await triageNewDumps(db, llm.chat);
		expect(summary).toEqual({
			triaged: 2,
			proposed: 3,
			failed: [{ dumpId: b.id, error: expect.stringContaining('valid task list') as string }]
		});
		expect(listReviewQueue(db).map((i) => i.dump.id)).toEqual([a.id, c.id]);
		expect(listUntriagedDumps(db).map((d) => d.id)).toEqual([b.id]);

		// Already proposed dumps are not sent again.
		const again = mockLlm('[]');
		expect(await triageNewDumps(db, again.chat)).toMatchObject({ triaged: 1, failed: [] });
		expect(again.fetchFn).toHaveBeenCalledTimes(1);
	});

	it('skips a dump the LLM errors on and stops after two errors in a row', async () => {
		const db = createTestDb();
		const a = createDump(db, 'a');
		const b = createDump(db, 'b');
		const c = createDump(db, 'c');
		const d = createDump(db, 'd');
		createDump(db, 'e');
		const chat = vi
			.fn<Chat>()
			.mockRejectedValueOnce(new LlmError('HTTP 400: context too long'))
			.mockResolvedValueOnce('[{"title": "b"}]')
			.mockRejectedValue(new LlmError('Could not reach LLM'));

		const summary = await triageNewDumps(db, chat);
		expect(summary.triaged).toBe(1);
		expect(summary.failed.map((f) => f.dumpId)).toEqual([a.id, c.id, d.id]);
		expect(chat).toHaveBeenCalledTimes(4);
		expect(listReviewQueue(db).map((i) => i.dump.id)).toEqual([b.id]);
	});

	it('gives up after two LLM errors in a row', async () => {
		const db = createTestDb();
		createDump(db, 'a');
		createDump(db, 'b');
		createDump(db, 'c');
		const chat = vi.fn<Chat>().mockRejectedValue(new LlmError('Could not reach LLM'));
		const summary = await triageNewDumps(db, chat);
		expect(summary).toMatchObject({ triaged: 0, failed: [{ error: 'Could not reach LLM' }, {}] });
		expect(chat).toHaveBeenCalledTimes(2);
		expect(listUntriagedDumps(db)).toHaveLength(3);
	});
});
