import { building } from '$app/env';
import type { ServerInit } from '@sveltejs/kit/hooks';
import { getDb } from '#lib/server/db/index.ts';

/** Open the database and run pending migrations when the server starts. */
export const init: ServerInit = () => {
	if (!building) getDb();
};
