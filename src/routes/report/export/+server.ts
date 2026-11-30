import { monthReport, reportCsvRows, reportParams } from '#lib/server/audit.ts';
import { toCsv } from '#lib/server/csv.ts';
import { getDb } from '#lib/server/db/index.ts';
import { serverZone } from '#lib/server/zone.ts';
import type { RequestHandler } from './$types';

/** The month's entries with their category and counted hours, as a CSV download. */
export const GET: RequestHandler = ({ url }) => {
	const zone = serverZone();
	const { month, trackedWins } = reportParams(url, zone);
	const report = monthReport(getDb(), month, zone, { trackedWins });
	return new Response(toCsv(reportCsvRows(report, zone)), {
		headers: {
			'content-type': 'text/csv; charset=utf-8',
			'content-disposition': `attachment; filename="dumpdown-${month}.csv"`
		}
	});
};
