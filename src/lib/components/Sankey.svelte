<script lang="ts">
	import { sankeyHeight, type SankeyLink, type SankeyNode } from '#lib/report.ts';

	let { nodes, links, label }: { nodes: SankeyNode[]; links: SankeyLink[]; label: string } =
		$props();
	let el = $state<HTMLDivElement>();

	// ECharts only runs in the browser; it is loaded on demand and redrawn when the data changes.
	$effect(() => {
		const target = el;
		const data = { nodes, links };
		if (!target) return;
		let remove: (() => void) | undefined;
		let cancelled = false;
		void import('#lib/sankeyChart.ts').then(({ renderSankey }) => {
			if (cancelled) return;
			const style = getComputedStyle(target);
			remove = renderSankey(target, data.nodes, data.links, {
				text: style.getPropertyValue('--fg').trim() || '#1f2328',
				muted: style.getPropertyValue('--muted').trim() || '#656d76'
			});
		});
		return () => {
			cancelled = true;
			remove?.();
		};
	});
</script>

<div
	bind:this={el}
	class="sankey"
	role="img"
	aria-label={label}
	style:height="{sankeyHeight(nodes)}px"
></div>

<style>
	.sankey {
		width: 100%;
	}
</style>
