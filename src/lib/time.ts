const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
	['year', 365 * 24 * 3600],
	['month', 30 * 24 * 3600],
	['week', 7 * 24 * 3600],
	['day', 24 * 3600],
	['hour', 3600],
	['minute', 60]
];

const format = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

/** Human relative time such as "just now", "5 minutes ago" or "yesterday". */
export function relativeTime(iso: string, now: Date = new Date()): string {
	const seconds = (new Date(iso).getTime() - now.getTime()) / 1000;
	if (Math.abs(seconds) < 45) return 'just now';
	for (const [unit, size] of UNITS) {
		if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
	}
	return format.format(Math.round(seconds / 60), 'minute');
}

/** A duration such as "45 min" or "1 h 30 min". */
export function formatDuration(ms: number): string {
	const total = Math.round(ms / 60_000);
	const h = Math.floor(total / 60);
	const m = total % 60;
	return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
}

/** A running timer's elapsed time as a clock, e.g. "0:05:09" or "12:00:00". */
export function formatElapsed(ms: number): string {
	const seconds = Math.max(0, Math.floor(ms / 1000));
	const pad = (n: number) => String(n).padStart(2, '0');
	return `${Math.floor(seconds / 3600)}:${pad(Math.floor(seconds / 60) % 60)}:${pad(seconds % 60)}`;
}
