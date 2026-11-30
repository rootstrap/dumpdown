/**
 * Take the README screenshots: start the production build (`npm run build` first) in demo mode on
 * a fresh database, open each page in Chrome and save PNGs to `docs/screenshots/`.
 *
 * Usage: npm run screenshots
 * Uses the installed Google Chrome; set CHROME_PATH to use another Chromium binary.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const PORT = 4387;
const ORIGIN = `http://localhost:${PORT}`;
const OUT_DIR = 'docs/screenshots';

/**
 * Page path, file name, the selector to wait for before taking the picture, and whether to
 * capture the whole page rather than the first screen (Review and Time are long).
 */
const PAGES: { path: string; name: string; ready: string; fullPage: boolean }[] = [
	{ path: '/inbox', name: 'inbox', ready: 'main li', fullPage: true },
	{ path: '/review', name: 'review', ready: 'main form', fullPage: false },
	{ path: '/tasks', name: 'tasks', ready: 'main li', fullPage: true },
	{ path: '/time', name: 'time', ready: 'main table', fullPage: false },
	{ path: '/report', name: 'report', ready: 'main svg path', fullPage: true },
	{ path: '/settings', name: 'settings', ready: 'main form', fullPage: false }
];

async function waitForHealth(timeoutMs = 30_000): Promise<void> {
	const deadline = Date.now() + timeoutMs;
	while (Date.now() < deadline) {
		try {
			if ((await fetch(`${ORIGIN}/healthz`)).ok) return;
		} catch {
			// Not listening yet.
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error(`The app did not come up on ${ORIGIN}`);
}

const dataDir = mkdtempSync(join(tmpdir(), 'dumpdown-demo-'));
const server = spawn('node', ['build'], {
	stdio: 'inherit',
	// Only what the app needs, so local settings (LLM endpoint, tokens) never show up in pictures.
	env: {
		PATH: process.env.PATH,
		PORT: String(PORT),
		ORIGIN,
		DATABASE_PATH: join(dataDir, 'dumpdown.db'),
		DUMPDOWN_DEMO: '1',
		ICS_SYNC_MINUTES: '0',
		TZ: 'UTC'
	}
});

try {
	await waitForHealth();
	const browser = await chromium.launch(
		process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: 'chrome' }
	);
	const page = await browser.newPage({
		viewport: { width: 1280, height: 800 },
		colorScheme: 'light',
		deviceScaleFactor: 1
	});
	mkdirSync(OUT_DIR, { recursive: true });
	for (const { path, name, ready, fullPage } of PAGES) {
		await page.goto(`${ORIGIN}${path}`, { waitUntil: 'networkidle' });
		await page.locator(ready).first().waitFor();
		// Let the Sankey finish its entry animation.
		if (name === 'report') await page.waitForTimeout(1500);
		await page.screenshot({ path: join(OUT_DIR, `${name}.png`), fullPage });
		console.log(`Saved ${OUT_DIR}/${name}.png`);
	}
	await browser.close();
} finally {
	server.kill();
	rmSync(dataDir, { recursive: true, force: true });
}
