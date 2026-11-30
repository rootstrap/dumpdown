import { describe, expect, it } from 'vitest';
import { parseCsv, toCsv } from './csv';

describe('toCsv', () => {
	it('quotes what needs quoting and reads back with parseCsv', () => {
		const rows = [
			['Title', 'Hours'],
			['Email, invoices and "misc"', 1.5],
			['two\nlines', 0],
			['plain', 12]
		];
		const text = toCsv(rows);
		expect(text).toBe(
			'Title,Hours\r\n"Email, invoices and ""misc""",1.5\r\n"two\nlines",0\r\nplain,12\r\n'
		);
		expect(parseCsv(text).map((r) => r.fields)).toEqual(rows.map((r) => r.map(String)));
	});

	it('defuses text a spreadsheet would run as a formula', () => {
		expect(toCsv([['=HYPERLINK("x")', '+1', '-a', '@b', 'ok', -2]])).toBe(
			`"'=HYPERLINK(""x"")",'+1,'-a,'@b,ok,-2\r\n`
		);
	});
});
