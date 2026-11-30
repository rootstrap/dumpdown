import { describe, expect, it } from 'vitest';
import { authorize, handleCreateDump, resolveApiToken } from './api';
import { listDumps } from './dumps';
import { createTestDb } from './testing/db';

const TOKEN = 's3cret-token';

function post(body: string, headers: Record<string, string> = {}): Request {
	return new Request('http://localhost/api/dumps', { method: 'POST', body, headers });
}

const auth = { authorization: `Bearer ${TOKEN}` };

describe('resolveApiToken', () => {
	it('reads DUMPDOWN_API_TOKEN and treats blank as unset', () => {
		expect(resolveApiToken({ DUMPDOWN_API_TOKEN: 'abc' })).toBe('abc');
		expect(resolveApiToken({ DUMPDOWN_API_TOKEN: '  ' })).toBeUndefined();
		expect(resolveApiToken({})).toBeUndefined();
	});
});

describe('authorize', () => {
	it('accepts the right bearer token', () => {
		expect(authorize(`Bearer ${TOKEN}`, TOKEN)).toBe('ok');
		expect(authorize(`bearer ${TOKEN}`, TOKEN)).toBe('ok');
	});

	it('denies missing, malformed or wrong tokens', () => {
		expect(authorize(null, TOKEN)).toBe('denied');
		expect(authorize(TOKEN, TOKEN)).toBe('denied');
		expect(authorize('Bearer nope', TOKEN)).toBe('denied');
		expect(authorize(`Basic ${TOKEN}`, TOKEN)).toBe('denied');
		expect(authorize(`Bearer ${TOKEN}x`, TOKEN)).toBe('denied');
	});

	it('is disabled without a configured token', () => {
		expect(authorize(`Bearer ${TOKEN}`, undefined)).toBe('disabled');
	});
});

describe('handleCreateDump', () => {
	it('stores a text/plain body', async () => {
		const db = createTestDb();
		const res = await handleCreateDump(
			post('  pick up parcel\n', { ...auth, 'content-type': 'text/plain; charset=utf-8' }),
			{ db, token: TOKEN }
		);
		expect(res.status).toBe(201);
		const body = (await res.json()) as { id: number; content: string; status: string };
		expect(body).toMatchObject({ content: 'pick up parcel', status: 'new' });
		expect(listDumps(db)).toEqual([expect.objectContaining({ id: body.id })]);
	});

	it('stores a JSON {text} body', async () => {
		const db = createTestDb();
		const res = await handleCreateDump(
			post(JSON.stringify({ text: 'renew passport' }), {
				...auth,
				'content-type': 'application/json'
			}),
			{ db, token: TOKEN }
		);
		expect(res.status).toBe(201);
		expect(listDumps(db).map((d) => d.content)).toEqual(['renew passport']);
	});

	it('returns 401 for a missing or wrong token and stores nothing', async () => {
		const db = createTestDb();
		for (const headers of [{}, { authorization: 'Bearer wrong' }] as Record<string, string>[]) {
			const res = await handleCreateDump(post('x', { ...headers, 'content-type': 'text/plain' }), {
				db,
				token: TOKEN
			});
			expect(res.status).toBe(401);
			expect(res.headers.get('www-authenticate')).toBe('Bearer');
		}
		expect(listDumps(db)).toEqual([]);
	});

	it('returns 404 when the API is disabled', async () => {
		const db = createTestDb();
		const res = await handleCreateDump(post('x', { ...auth, 'content-type': 'text/plain' }), {
			db,
			token: undefined
		});
		expect(res.status).toBe(404);
		expect(listDumps(db)).toEqual([]);
	});

	it('rejects bad input', async () => {
		const db = createTestDb();
		const cases: [string, string, number][] = [
			['text/plain', '   ', 400],
			['application/json', '{not json', 400],
			['application/json', 'null', 400],
			['application/json', '{"text": 5}', 400],
			['application/json', '{"content": "x"}', 400],
			['application/x-www-form-urlencoded', 'text=x', 415]
		];
		for (const [type, body, status] of cases) {
			const res = await handleCreateDump(post(body, { ...auth, 'content-type': type }), {
				db,
				token: TOKEN
			});
			expect(res.status, `${type} ${body}`).toBe(status);
		}
		expect(listDumps(db)).toEqual([]);
	});
});
