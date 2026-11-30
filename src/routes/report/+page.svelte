<script lang="ts">
	import { resolve } from '$app/paths';
	import Sankey from '#lib/components/Sankey.svelte';
	import { formatDuration } from '#lib/time.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const monthLabel = $derived(
		new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
			new Date(`${data.month}-15T12:00:00Z`)
		)
	);
	const tracked = $derived(data.trackedWins ? '&tracked=wins' : '');
	const hours = (ms: number) => (ms / 3_600_000).toFixed(2);
	const share = (ms: number) => (data.totalMs ? `${Math.round((ms / data.totalMs) * 100)}%` : '');
</script>

<svelte:head>
	<title>Report · dumpdown</title>
</svelte:head>

<h1>Report</h1>

<form class="controls" method="GET">
	<a href="{resolve('/report')}?month={data.prevMonth}{tracked}" aria-label="Previous month">←</a>
	<h2>{monthLabel}</h2>
	<a href="{resolve('/report')}?month={data.nextMonth}{tracked}" aria-label="Next month">→</a>
	<label>
		Month
		<input type="month" name="month" value={data.month} required />
	</label>
	<label>
		<input type="checkbox" name="tracked" value="wins" checked={data.trackedWins} />
		Tracked time wins over calendar
	</label>
	<button type="submit">Show</button>
	<a class="export" href="{resolve('/report/export')}?month={data.month}{tracked}" download>
		Export CSV
	</a>
</form>

<p class="muted">
	{formatDuration(data.totalMs)} counted from {data.entryCount} entries.
	{#if data.overlapMs > 0}
		{formatDuration(data.overlapMs)} of calendar time overlaps timer, manual or imported time;
		{data.trackedWins
			? 'it is counted once, for the tracked entry.'
			: 'it is counted twice, once for each.'}
	{/if}
	A running timer counts once it stops.
</p>

{#if data.totals.length === 0}
	<p class="muted">
		No finished time entries this month. Add some on <a href={resolve('/time')}>Time</a>.
	</p>
{:else}
	<section>
		<Sankey
			nodes={data.sankey.nodes}
			links={data.sankey.links}
			label="Hours of {monthLabel} flowing from source to category to project"
		/>
	</section>

	<section>
		<h2>Totals</h2>
		<table>
			<thead>
				<tr><th>Category / project</th><th class="num">Hours</th><th class="num">Share</th></tr>
			</thead>
			<tbody>
				{#each data.totals as category (category.id)}
					<tr class="category">
						<th scope="row">
							<span class="swatch" style:background={category.color} aria-hidden="true"></span>
							{category.name}
						</th>
						<td class="num">{hours(category.ms)}</td>
						<td class="num">{share(category.ms)}</td>
					</tr>
					{#each category.leaves as leaf (`${leaf.isProject}:${leaf.label}`)}
						<tr>
							<td class="leaf" class:title={!leaf.isProject}>{leaf.label}</td>
							<td class="num">{hours(leaf.ms)}</td>
							<td class="num">{share(leaf.ms)}</td>
						</tr>
					{/each}
				{/each}
			</tbody>
			<tfoot>
				<tr><th scope="row">Total</th><td class="num">{hours(data.totalMs)}</td><td></td></tr>
			</tfoot>
		</table>
		<p class="muted small">
			Entries without a project are listed by title, in italics. Categories come from the rules on
			<a href={resolve('/settings')}>Settings</a>.
		</p>
	</section>
{/if}

<style>
	section {
		margin-bottom: 2rem;
	}

	.controls {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.controls h2 {
		margin: 0.5rem 0;
	}

	.controls a {
		text-decoration: none;
	}

	.controls .export {
		margin-left: auto;
		text-decoration: underline;
	}

	label {
		color: var(--muted);
	}

	input[type='month'] {
		padding: 0.3rem 0.5rem;
		font: inherit;
		color: var(--fg);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	button {
		padding: 0.4rem 1.2rem;
		font: inherit;
		color: var(--fg);
		background: transparent;
		border: 1px solid var(--border);
		border-radius: 6px;
		cursor: pointer;
	}

	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 0.875rem;
	}

	th,
	td {
		padding: 0.4rem 0.5rem 0.4rem 0;
		text-align: left;
		border-bottom: 1px solid var(--border);
	}

	thead th {
		color: var(--muted);
	}

	.num {
		text-align: right;
		font-variant-numeric: tabular-nums;
	}

	.leaf {
		padding-left: 1.5rem;
	}

	.leaf.title {
		font-style: italic;
	}

	.swatch {
		display: inline-block;
		width: 0.75rem;
		height: 0.75rem;
		margin-right: 0.25rem;
		border-radius: 3px;
		vertical-align: -0.1rem;
	}

	.muted {
		color: var(--muted);
	}

	.small {
		font-size: 0.8125rem;
	}
</style>
