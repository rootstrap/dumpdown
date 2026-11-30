import { getDb } from '#lib/server/db/index.ts';
import { getRunningTimer } from '#lib/server/timeEntries.ts';
import type { LayoutServerLoad } from './$types';

/** The running timer, shown in the header on every page. */
export const load: LayoutServerLoad = () => ({ timer: getRunningTimer(getDb()) ?? null });
