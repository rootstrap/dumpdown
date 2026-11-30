import { building } from '$app/env';
import { text } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { resolveSyncMinutes, startCalendarSync } from '#lib/server/calendars.ts';
import { getDb } from '#lib/server/db/index.ts';
import { isCrossSiteWrite } from '#lib/server/csrf.ts';

let stopCalendarSync: (() => void) | undefined;

/** Open the database, run pending migrations and schedule calendar syncs on server start. */
export const init: ServerInit = () => {
	if (building) return;
	const db = getDb();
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
