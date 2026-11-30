import { describe, expect, it } from 'vitest';
import { relativeTime } from './time';

const now = new Date('2026-11-30T12:00:00.000Z');
const ago = (seconds: number) => new Date(now.getTime() - seconds * 1000).toISOString();

describe('relativeTime', () => {
	it('formats past times in the largest fitting unit', () => {
		expect(relativeTime(ago(10), now)).toBe('just now');
		expect(relativeTime(ago(50), now)).toBe('1 minute ago');
		expect(relativeTime(ago(120), now)).toBe('2 minutes ago');
		expect(relativeTime(ago(3 * 3600), now)).toBe('3 hours ago');
		expect(relativeTime(ago(26 * 3600), now)).toBe('yesterday');
		expect(relativeTime(ago(8 * 24 * 3600), now)).toBe('last week');
		expect(relativeTime(ago(400 * 24 * 3600), now)).toBe('last year');
	});

	it('treats small clock skew into the future as now', () => {
		expect(relativeTime(ago(-20), now)).toBe('just now');
	});
});
