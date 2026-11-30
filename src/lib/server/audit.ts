import type Database from 'better-sqlite3';
import { buildReport, NO_TITLE, SOURCE_LABELS, toHours, type Report } from '../report';
import { listCategories, listRules } from './categories';
import { currentMonth, isMonth, listMonthEntries, type TimeEntry } from './timeEntries';
import { toLocalInput } from './zone';

export type MonthReport = Report<TimeEntry & { end_at: string }>;

/**
 * The time audit of `month` on the wall clock of `zone`: its finished entries (a running timer
 * is left out until it stops), categorized by the current rules.
 */
export function monthReport(
	db: Database.Database,
	month: string,
	zone: string,
	{ trackedWins = false } = {}
): MonthReport {
	const entries = listMonthEntries(db, month, zone).filter(
		(e): e is TimeEntry & { end_at: string } => e.end_at !== null
	);
	return buildReport(entries, listCategories(db), listRules(db), { trackedWins });
}

export const REPORT_CSV_HEADER = [
	'Start',
	'End',
	'Hours',
	'Counted hours',
	'Source',
	'Category',
	'Project',
	'Title'
];

/** One row per entry, times on the wall clock of `zone`. */
export function reportCsvRows(report: MonthReport, zone: string): (string | number)[][] {
	return [
		REPORT_CSV_HEADER,
		...report.entries.map(({ entry, durationMs, countedMs, category }) => [
			toLocalInput(entry.start_at, zone),
			toLocalInput(entry.end_at, zone),
			toHours(durationMs),
			toHours(countedMs),
			SOURCE_LABELS[entry.source],
			category,
			entry.project ?? '',
			entry.title || NO_TITLE
		])
	];
}

/** The month (default: the current one) and overlap option from a report URL. */
export function reportParams(url: URL, zone: string): { month: string; trackedWins: boolean } {
	const requested = url.searchParams.get('month') ?? '';
	return {
		month: isMonth(requested) ? requested : currentMonth(zone),
		trackedWins: url.searchParams.get('tracked') === 'wins'
	};
}
