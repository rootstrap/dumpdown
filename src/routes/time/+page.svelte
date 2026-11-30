<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let uploading = $state(false);

	const dateFormat = new Intl.DateTimeFormat(undefined, {
		dateStyle: 'medium',
		timeStyle: 'short'
	});
	const timeFormat = new Intl.DateTimeFormat(undefined, { timeStyle: 'short' });

	function minutes(start: string, end: string | null): string {
		if (!end) return '';
		const total = Math.round((new Date(end).getTime() - new Date(start).getTime()) / 60_000);
		const h = Math.floor(total / 60);
		const m = total % 60;
		return h ? `${h} h${m ? ` ${m} min` : ''}` : `${m} min`;
	}
</script>

<svelte:head>
	<title>Time · dumpdown</title>
</svelte:head>

<h1>Time</h1>

<section>
	<h2>Import an ICS file</h2>
	<p class="muted">
		Events from the last 13 months to one month ahead are imported; uploading the same file again
		updates them instead of adding duplicates.
		{data.includeAllDay ? 'All-day events are included.' : 'All-day events are skipped.'}
		To keep a calendar in sync, <a href={resolve('/settings')}>subscribe to its ICS URL</a>.
	</p>
	<form
		class="row"
		method="POST"
		action="?/upload"
		enctype="multipart/form-data"
		use:enhance={() => {
			uploading = true;
			return async ({ update }) => {
				await update();
				uploading = false;
			};
		}}
	>
		<input type="file" name="file" accept=".ics,text/calendar" required aria-label="ICS file" />
		<button type="submit" class="primary" disabled={uploading}>
			{uploading ? 'Importing…' : 'Import'}
		</button>
	</form>
	{#if form && 'imported' in form && form.imported}
		<p role="status">
			{form.file}: {form.imported.added} added, {form.imported.updated} updated.
		</p>
	{/if}
	{#if form && 'cleared' in form}
		<p role="status">Removed {form.cleared} uploaded events.</p>
	{/if}
	{#if form && 'error' in form && form.error}
		<p class="error" role="alert">{form.error}</p>
	{/if}
</section>

<section>
	<h2>Calendar entries</h2>
	{#if data.entries.length === 0}
		<p class="muted">No calendar entries yet.</p>
	{:else}
		<table>
			<thead>
				<tr><th>When</th><th>Duration</th><th>Title</th><th>Calendar</th></tr>
			</thead>
			<tbody>
				{#each data.entries as entry (entry.id)}
					<tr>
						<td>
							<time datetime={entry.start_at}>
								{dateFormat.format(new Date(entry.start_at))}
							</time>{#if entry.end_at}–<time datetime={entry.end_at}>
									{timeFormat.format(new Date(entry.end_at))}
								</time>{/if}
						</td>
						<td>{minutes(entry.start_at, entry.end_at)}</td>
						<td>{entry.title || '(no title)'}</td>
						<td class="muted">{entry.calendar ?? 'Uploaded'}</td>
					</tr>
				{/each}
			</tbody>
		</table>
		{#if data.entries.some((e) => e.calendar === null)}
			<form
				method="POST"
				action="?/clearUploads"
				use:enhance={({ cancel }) => {
					if (!confirm('Remove every event imported from uploaded files?')) cancel();
				}}
			>
				<button type="submit" class="link">Remove uploaded events</button>
			</form>
		{/if}
	{/if}
</section>

<style>
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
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

	th {
		color: var(--muted);
		font-weight: 600;
	}

	button {
		padding: 0.4rem 1.2rem;
		font: inherit;
		border-radius: 6px;
		cursor: pointer;
	}

	.primary {
		color: #fff;
		background: var(--accent);
		border: 0;
	}

	.primary:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.link {
		margin-top: 0.75rem;
		padding: 0;
		color: var(--muted);
		background: none;
		border: 0;
		text-decoration: underline;
	}

	.muted {
		color: var(--muted);
	}

	.error {
		color: #cf222e;
	}
</style>
