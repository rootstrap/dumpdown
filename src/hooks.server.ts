import { building } from '$app/env';
import { text } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { resolveSyncMinutes, startCalendarSync } from '#lib/server/calendars.ts';
import { getDb } from '#lib/server/db/index.ts';
import { isCrossSiteWrite } from '#lib/server/csrf.ts';
import { resolveDemo, seedDemo } from '#lib/server/demo.ts';
import { serverZone } from '#lib/server/zone.ts';

let stopCalendarSync: (() => void) | undefined;

/**
 * Open the database, run pending migrations, add demo data if asked to and schedule calendar
 * syncs on server start.
 */
export const init: ServerInit = () => {
	if (building) return;
	const db = getDb();
	if (resolveDemo()) {
		const seeded = seedDemo(db, new Date(), serverZone());
		console.log(
			seeded
				? `Demo mode: added ${seeded.dumps} dumps, ${seeded.tasks} tasks and ${seeded.entries} time entries`
				: 'Demo mode: the database already has data, so no demo data was added'
		);
	}
	stopCalendarSync?.();
	stopCalendarSync = startCalendarSync(db, resolveSyncMinutes());
};

/** Reject cross-site form submissions everywhere except the token-authenticated API. */
export const handle: Handle = ({ event, resolve }) => {
	if (isCrossSiteWrite(event.request, event.url)) {
		return text(`Cross-site ${event.request.method} requests are forbidden`, { status: 403 });
	}
	return resolve(event);
};
