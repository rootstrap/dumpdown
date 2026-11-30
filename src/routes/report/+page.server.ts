import { monthReport, reportParams } from '#lib/server/audit.ts';
import { getDb } from '#lib/server/db/index.ts';
import { shiftMonth } from '#lib/server/timeEntries.ts';
import { serverZone } from '#lib/server/zone.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const zone = serverZone();
	const { month, trackedWins } = reportParams(url, zone);
	const report = monthReport(getDb(), month, zone, { trackedWins });
	return {
		month,
		prevMonth: shiftMonth(month, -1),
		nextMonth: shiftMonth(month, 1),
		trackedWins,
		entryCount: report.entries.length,
		totals: report.totals,
		totalMs: report.totalMs,
		overlapMs: report.overlapMs,
		sankey: report.sankey
	};
};
