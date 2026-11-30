/** One CSV record and the 1-based file line it starts on. */
export interface CsvRecord {
	line: number;
	fields: string[];
}

/** The text could not be read as CSV at all. */
export class CsvError extends Error {
	override name = 'CsvError';
}

/** Comma, or semicolon when the header line has more of those (spreadsheet exports in some locales). */
export function detectDelimiter(text: string): ',' | ';' {
	const header = text.slice(0, text.search(/\r?\n|$/));
	const count = (c: string) => header.split(c).length;
	return count(';') > count(',') ? ';' : ',';
}

/**
 * Parse RFC 4180 CSV: quoted fields may hold delimiters, quotes (`""`) and newlines. A leading BOM
 * and CRLF line endings are accepted; blank lines are skipped. Throws a {@link CsvError} for an
 * unterminated quote, naming the line where the field starts.
 */
export function parseCsv(text: string, delimiter = detectDelimiter(text)): CsvRecord[] {
	if (text.startsWith('﻿')) text = text.slice(1);
	const records: CsvRecord[] = [];
	let fields: string[] = [];
	let field = '';
	let line = 1;
	let recordLine = 1;
	let i = 0;

	const endRecord = () => {
		fields.push(field);
		if (fields.length > 1 || fields[0] !== '') records.push({ line: recordLine, fields });
		fields = [];
		field = '';
	};

	while (i < text.length) {
		const c = text[i];
		if (c === '"' && field === '') {
			const quoteLine = line;
			i++;
			for (;;) {
				if (i >= text.length) throw new CsvError(`Unterminated quoted field on line ${quoteLine}`);
				if (text[i] === '"') {
					if (text[i + 1] === '"') {
						field += '"';
						i += 2;
						continue;
					}
					i++;
					break;
				}
				if (text[i] === '\r' && text[i + 1] === '\n') i++;
				if (text[i] === '\n') line++;
				field += text[i++];
			}
		} else if (c === delimiter) {
			fields.push(field);
			field = '';
			i++;
		} else if (c === '\n' || c === '\r') {
			endRecord();
			i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
			line++;
			recordLine = line;
		} else {
			field += c;
			i++;
		}
	}
	if (field !== '' || fields.length > 0) endRecord();
	return records;
}

/** Cells a spreadsheet would run as a formula (CSV injection), unless prefixed with `'`. */
const FORMULA_START = /^[=+\-@\t\r]/;

/**
 * Write RFC 4180 CSV with CRLF line endings. Text cells that a spreadsheet would read as a
 * formula get a leading `'`; numbers are written as they are.
 */
export function toCsv(rows: (string | number)[][]): string {
	const cell = (value: string | number) => {
		if (typeof value === 'number') return String(value);
		const text = FORMULA_START.test(value) ? `'${value}` : value;
		return /[",\r\n]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
	};
	return rows.map((row) => row.map(cell).join(',') + '\r\n').join('');
}
