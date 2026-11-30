import { building } from '$app/env';
import { text } from '@sveltejs/kit';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db/index.ts';
import { isCrossSiteWrite } from '#lib/server/csrf.ts';

/** Open the database and run pending migrations when the server starts. */
export const init: ServerInit = () => {
	if (!building) getDb();
};

/** Reject cross-site form submissions everywhere except the token-authenticated API. */
export const handle: Handle = ({ event, resolve }) => {
	if (isCrossSiteWrite(event.request, event.url)) {
		return text(`Cross-site ${event.request.method} requests are forbidden`, { status: 403 });
	}
	return resolve(event);
};
