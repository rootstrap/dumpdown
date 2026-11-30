import { json } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import type { RequestHandler } from './$types';

/** Liveness check used by the Docker healthcheck: confirms the database answers. */
export const GET: RequestHandler = () => {
	getDb().prepare('SELECT 1').get();
	return json({ ok: true });
};
