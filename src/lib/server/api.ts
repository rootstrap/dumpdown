import type Database from 'better-sqlite3';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createDump, validateDumpText } from './dumps';

export type AuthResult = 'ok' | 'denied' | 'disabled';

/** The API token from `DUMPDOWN_API_TOKEN`; an unset or blank value disables the API. */
export function resolveApiToken(env: NodeJS.ProcessEnv = process.env): string | undefined {
	return env.DUMPDOWN_API_TOKEN?.trim() || undefined;
}

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Check an `Authorization: Bearer <token>` header against the configured token. */
export function authorize(header: string | null, token: string | undefined): AuthResult {
	if (!token) return 'disabled';
	const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? '');
	// Compare fixed-length digests so timing does not leak the token or its length.
	return match && timingSafeEqual(digest(match[1]), digest(token)) ? 'ok' : 'denied';
}

function error(status: number, message: string, headers?: HeadersInit): Response {
	return Response.json({ error: message }, { status, headers });
}

/** Read the dump text from a `text/plain` body or a JSON `{ "text": "..." }` body. */
async function readText(request: Request): Promise<{ text: unknown } | Response> {
	const mediaType = (request.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
	if (mediaType === 'text/plain') return { text: await request.text() };
	if (mediaType === 'application/json') {
		try {
			const body: unknown = await request.json();
			return { text: (body as { text?: unknown } | null)?.text };
		} catch {
			return error(400, 'Body is not valid JSON');
		}
	}
	return error(415, 'Use Content-Type text/plain or application/json');
}

/** `POST /api/dumps`: authenticate, parse, validate and store a dump. */
export async function handleCreateDump(
	request: Request,
	{ db, token }: { db: Database.Database; token: string | undefined }
): Promise<Response> {
	const auth = authorize(request.headers.get('authorization'), token);
	if (auth === 'disabled') return error(404, 'API disabled: set DUMPDOWN_API_TOKEN to enable it');
	if (auth === 'denied') {
		return error(401, 'Missing or invalid bearer token', { 'WWW-Authenticate': 'Bearer' });
	}

	const body = await readText(request);
	if (body instanceof Response) return body;
	const result = validateDumpText(body.text);
	if ('error' in result) return error(400, result.error);

	return Response.json(createDump(db, result.text), { status: 201 });
}
