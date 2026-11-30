const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Routes that authenticate with a bearer token, which a browser cannot forge cross-site. */
export const TOKEN_AUTH_PREFIX = '/api/';

/**
 * Whether a request is a cross-site write to a cookie/session route (pages and form actions).
 *
 * SvelteKit's own origin check would also reject `text/plain` posts to `/api/*` from curl and
 * iOS Shortcuts, which send no `Origin` header, and it cannot be scoped per route. So it is
 * turned off in `vite.config.ts` and this stricter check runs in the `handle` hook instead:
 * browsers always send `Origin` on non-GET requests, so every other write must match it.
 */
export function isCrossSiteWrite(request: Request, url: URL): boolean {
	return (
		MUTATING_METHODS.has(request.method) &&
		!url.pathname.startsWith(TOKEN_AUTH_PREFIX) &&
		request.headers.get('origin') !== url.origin
	);
}
