import { getDb } from '#lib/server/db/index.ts';
import { handleCreateDump, resolveApiToken } from '#lib/server/api.ts';
import type { RequestHandler } from './$types';

/** Capture a dump from scripts and shortcuts. See the README for usage. */
export const POST: RequestHandler = ({ request }) =>
	handleCreateDump(request, { db: getDb(), token: resolveApiToken() });
