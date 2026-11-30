import { describe, expect, it } from 'vitest';
import { isCrossSiteWrite } from './csrf';

function check(method: string, path: string, origin?: string): boolean {
	const url = new URL(path, 'http://localhost:3000');
	const headers: Record<string, string> = origin ? { origin } : {};
	return isCrossSiteWrite(new Request(url, { method, headers }), url);
}

describe('isCrossSiteWrite', () => {
	it('allows same-origin writes and all reads', () => {
		expect(check('POST', '/inbox?/create', 'http://localhost:3000')).toBe(false);
		expect(check('GET', '/inbox', 'https://evil.example')).toBe(false);
		expect(check('GET', '/inbox')).toBe(false);
	});

	it('blocks writes from other or missing origins outside the API', () => {
		expect(check('POST', '/inbox?/delete', 'https://evil.example')).toBe(true);
		expect(check('POST', '/inbox?/create')).toBe(true);
		expect(check('DELETE', '/inbox', 'null')).toBe(true);
	});

	it('leaves token-authenticated API routes to their own auth', () => {
		expect(check('POST', '/api/dumps')).toBe(false);
		expect(check('POST', '/api/dumps', 'https://evil.example')).toBe(false);
	});
});
