<script lang="ts">
	import type { NavItem } from '#lib/nav.ts';

	let { item }: { item: NavItem } = $props();
</script>

<svelte:head>
	<title>{item.label} · dumpdown</title>
</svelte:head>

<h1>{item.label}</h1>
<p>{item.description}</p>
<p class="muted">Coming soon.</p>

<style>
	.muted {
		color: var(--muted);
	}
</style>
