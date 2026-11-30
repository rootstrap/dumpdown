<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import { navItems } from '#lib/nav.ts';
	import { formatElapsed } from '#lib/time.ts';
	import type { LayoutProps } from './$types';

	let { children, data }: LayoutProps = $props();

	// Ticks only in the browser, so the server-rendered page never shows a stale clock.
	let now = $state<number | null>(null);
	$effect(() => {
		if (!data.timer) return;
		now = Date.now();
		const tick = setInterval(() => (now = Date.now()), 1000);
		return () => clearInterval(tick);
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

<header>
	<a class="brand" href={resolve('/inbox')}>dumpdown</a>
	<nav>
		{#each navItems as item (item.href)}
			<a
				href={resolve(item.href)}
				aria-current={page.url.pathname.startsWith(item.href) ? 'page' : undefined}
			>
				{item.label}
			</a>
		{/each}
	</nav>
	{#if data.timer}
		<form class="timer" method="POST" action="{resolve('/time')}?/stopTimer" use:enhance>
			<span class="dot" aria-hidden="true"></span>
			<span class="what">
				{data.timer.title || 'Timer'}{#if data.timer.project}
					<span class="muted">· {data.timer.project}</span>{/if}
			</span>
			{#if now !== null}
				<time datetime={data.timer.start_at}>
					{formatElapsed(now - Date.parse(data.timer.start_at))}
				</time>
			{/if}
			<button type="submit">Stop</button>
		</form>
	{/if}
</header>

<main>
	{@render children()}
</main>

<style>
	:global(:root) {
		--fg: #1f2328;
		--bg: #ffffff;
		--muted: #656d76;
		--border: #d0d7de;
		--accent: #0969da;
		color-scheme: light dark;
		font-family: system-ui, sans-serif;
		line-height: 1.5;
	}

	@media (prefers-color-scheme: dark) {
		:global(:root) {
			--fg: #e6edf3;
			--bg: #0d1117;
			--muted: #8d96a0;
			--border: #30363d;
			--accent: #4493f8;
		}
	}

	:global(body) {
		margin: 0;
		color: var(--fg);
		background: var(--bg);
	}

	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1.5rem;
		padding: 0.75rem 1.5rem;
		border-bottom: 1px solid var(--border);
	}

	.brand {
		font-weight: 700;
		color: var(--fg);
		text-decoration: none;
	}

	nav {
		display: flex;
		flex-wrap: wrap;
		gap: 0.25rem;
	}

	nav a {
		padding: 0.25rem 0.75rem;
		border-radius: 6px;
		color: var(--muted);
		text-decoration: none;
	}

	nav a:hover,
	nav a[aria-current='page'] {
		color: var(--fg);
		background: color-mix(in srgb, var(--accent) 15%, transparent);
	}

	.timer {
		display: flex;
		align-items: center;
		gap: 0.5rem;
		margin-left: auto;
		font-size: 0.875rem;
	}

	.timer .what {
		max-width: 16rem;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.timer time {
		font-variant-numeric: tabular-nums;
	}

	.timer .muted {
		color: var(--muted);
	}

	.dot {
		width: 0.5rem;
		height: 0.5rem;
		border-radius: 50%;
		background: #cf222e;
	}

	.timer button {
		padding: 0.15rem 0.75rem;
		font: inherit;
		color: var(--fg);
		background: transparent;
		border: 1px solid var(--border);
		border-radius: 6px;
		cursor: pointer;
	}

	main {
		max-width: 60rem;
		margin: 0 auto;
		padding: 1.5rem;
	}
</style>
