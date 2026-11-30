/** Time zone helpers built on `Intl`, for IANA zones such as `Europe/Berlin`. */

const formats = new Map<string, Intl.DateTimeFormat | null>();

function zoneFormat(zone: string): Intl.DateTimeFormat | null {
	if (!formats.has(zone)) {
		let format: Intl.DateTimeFormat | null = null;
		try {
			format = new Intl.DateTimeFormat('en-US', {
				timeZone: zone,
				hourCycle: 'h23',
				year: 'numeric',
				month: 'numeric',
				day: 'numeric',
				hour: 'numeric',
				minute: 'numeric',
				second: 'numeric'
			});
		} catch {
			// Not a zone this runtime knows.
		}
		formats.set(zone, format);
	}
	return formats.get(zone) ?? null;
}

/** The server's zone, from `TZ` or the system. */
export function serverZone(): string {
	return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function isIanaZone(zone: string): boolean {
	return zoneFormat(zone) !== null;
}

/** The wall clock in `zone` at instant `ms`, encoded as a UTC timestamp. */
export function utcToWall(ms: number, zone: string): number {
	const format = zoneFormat(zone);
	if (!format) return ms;
	const parts = Object.fromEntries(format.formatToParts(ms).map((p) => [p.type, Number(p.value)]));
	const wall = Date.UTC(
		parts.year,
		parts.month - 1,
		parts.day,
		parts.hour,
		parts.minute,
		parts.second
	);
	return wall + (ms - Math.floor(ms / 1000) * 1000);
}

/** The instant at which the wall clock in `zone` shows `wall` (wall time encoded as UTC). */
export function wallToUtc(wall: number, zone: string): number {
	if (!isIanaZone(zone)) return wall;
	const first = wall - (utcToWall(wall, zone) - wall);
	return wall - (utcToWall(first, zone) - first);
}

/** An instant as a `datetime-local` value (`YYYY-MM-DDTHH:MM`) on the wall clock of `zone`. */
export function toLocalInput(iso: string, zone: string): string {
	return new Date(utcToWall(Date.parse(iso), zone)).toISOString().slice(0, 16);
}

const LOCAL_INPUT = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?$/;

/** A `datetime-local` value read on the wall clock of `zone`, as a UTC ISO string; null if invalid. */
export function fromLocalInput(value: string, zone: string): string | null {
	const m = LOCAL_INPUT.exec(value.trim());
	if (!m) return null;
	const [year, month, day, hour, minute, second] = m.slice(1).map((v) => Number(v ?? 0));
	if (hour > 23 || minute > 59 || second > 59) return null;
	const wall = Date.UTC(year, month - 1, day, hour, minute, second);
	const date = new Date(wall);
	if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
	return new Date(wallToUtc(wall, zone)).toISOString();
}
