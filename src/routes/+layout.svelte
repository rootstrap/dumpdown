<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import favicon from '#lib/assets/favicon.svg';
	import { navItems } from '#lib/nav.ts';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();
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

	main {
		max-width: 60rem;
		margin: 0 auto;
		padding: 1.5rem;
	}
</style>
