import type { RouteId } from '$app/types';

export interface NavItem {
	href: RouteId;
	label: string;
	description: string;
}

export const navItems: NavItem[] = [
	{ href: '/inbox', label: 'Inbox', description: 'Dump everything on your mind.' },
	{ href: '/review', label: 'Review', description: 'Triage dumps into tasks.' },
	{ href: '/tasks', label: 'Tasks', description: 'What to do next.' },
	{ href: '/time', label: 'Time', description: 'Calendar events, timers and manual entries.' },
	{ href: '/report', label: 'Report', description: 'Where your month went.' },
	{ href: '/settings', label: 'Settings', description: 'LLM endpoint, calendars and categories.' }
];
