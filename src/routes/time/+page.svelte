<script lang="ts">
	import { enhance, type SubmitFunction } from '$app/forms';
	import { resolve } from '$app/paths';
	import { formatDuration } from '#lib/time.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let uploading = $state(false);
	let csvBusy = $state(false);
	let preset = $state('auto');
	let editing = $state<number | null>(null);

	const dateFormat = $derived(
		new Intl.DateTimeFormat(undefined, {
			dateStyle: 'medium',
			timeStyle: 'short',
			timeZone: data.zone
		})
	);
	const timeFormat = $derived(
		new Intl.DateTimeFormat(undefined, { timeStyle: 'short', timeZone: data.zone })
	);
	const monthLabel = $derived(
		new Intl.DateTimeFormat(undefined, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(
			new Date(`${data.month}-15T12:00:00Z`)
		)
	);
	const total = $derived(
		data.entries.reduce(
			(sum, e) => sum + (e.end_at ? Date.parse(e.end_at) - Date.parse(e.start_at) : 0),
			0
		)
	);

	const PRESETS: Record<string, string> = {
		auto: 'Detect',
		toggl: 'Toggl Track',
		clockify: 'Clockify',
		generic: 'Other CSV'
	};
	const MAPPING = [
		['start', 'Start'],
		['end', 'End'],
		['duration', 'Duration'],
		['description', 'Description'],
		['project', 'Project']
	] as const;

	const preview = $derived(form && 'csvPreview' in form ? form.csvPreview : undefined);
	const imported = $derived(form && 'csvImported' in form ? form.csvImported : undefined);
	const problems = $derived(preview?.errors ?? imported?.errors ?? []);

	function duration(start: string, end: string | null): string {
		return end ? formatDuration(Date.parse(end) - Date.parse(start)) : '';
	}

	function sourceLabel(entry: (typeof data.entries)[number]): string {
		if (entry.source === 'calendar') return entry.calendar ?? 'ICS file';
		return { timer: 'Timer', manual: 'Manual', import: 'Import' }[entry.source];
	}

	/** Keep the chosen file and options so "Import" can follow "Preview". */
	const keepCsvForm: SubmitFunction = () => {
		csvBusy = true;
		return async ({ update }) => {
			await update({ reset: false });
			csvBusy = false;
		};
	};

	const saveEdit: SubmitFunction = () => {
		return async ({ result, update }) => {
			await update();
			if (result.type === 'success') editing = null;
		};
	};
</script>

<svelte:head>
	<title>Time · dumpdown</title>
</svelte:head>

<h1>Time</h1>

<section>
	<h2>Timer</h2>
	{#if data.timer}
		<p>
			Running since {timeFormat.format(new Date(data.timer.start_at))}:
			<strong>{data.timer.title || '(no description)'}</strong>
			{#if data.timer.project}<span class="badge">{data.timer.project}</span>{/if}
		</p>
	{/if}
	<form class="row" method="POST" action="?/startTimer" use:enhance>
		<input
			name="title"
			placeholder="What are you working on?"
			maxlength="500"
			aria-label="Description"
		/>
		<input name="project" placeholder="Project" maxlength="500" aria-label="Project" />
		<button type="submit" class="primary">{data.timer ? 'Switch' : 'Start'}</button>
		{#if data.timer}
			<button type="submit" formaction="?/stopTimer">Stop</button>
		{/if}
	</form>

	<details>
		<summary>Add an entry by hand</summary>
		<form class="row" method="POST" action="?/addEntry" use:enhance>
			<input name="title" placeholder="Description" maxlength="500" aria-label="Description" />
			<input name="project" placeholder="Project" maxlength="500" aria-label="Project" />
			<label>From <input type="datetime-local" name="start" required /></label>
			<label>to <input type="datetime-local" name="end" required /></label>
			<button type="submit" class="primary">Add</button>
		</form>
	</details>
	{#if form && 'entryError' in form && form.entryError}
		<p class="error" role="alert">{form.entryError}</p>
	{/if}
</section>

<section>
	<div class="month">
		<a href="{resolve('/time')}?month={data.prevMonth}" aria-label="Previous month">←</a>
		<h2>{monthLabel}</h2>
		<a href="{resolve('/time')}?month={data.nextMonth}" aria-label="Next month">→</a>
		<span class="muted">{data.entries.length} entries · {formatDuration(total)}</span>
	</div>
	{#if data.entries.length === 0}
		<p class="muted">No time entries this month.</p>
	{:else}
		<table>
			<thead>
				<tr>
					<th>When</th><th>Duration</th><th>Description</th><th>Project</th><th>Source</th><th></th>
				</tr>
			</thead>
			<tbody>
				{#each data.entries as entry (entry.id)}
					{#if editing === entry.id}
						<tr>
							<td colspan="6">
								<form class="row" method="POST" action="?/updateEntry" use:enhance={saveEdit}>
									<input type="hidden" name="id" value={entry.id} />
									<input
										name="title"
										value={entry.title}
										maxlength="500"
										aria-label="Description"
									/>
									<input
										name="project"
										value={entry.project ?? ''}
										maxlength="500"
										aria-label="Project"
									/>
									<input
										type="datetime-local"
										name="start"
										value={entry.startInput}
										required
										aria-label="Start"
									/>
									<input
										type="datetime-local"
										name="end"
										value={entry.endInput}
										required={entry.end_at !== null}
										aria-label="End"
									/>
									<button type="submit" class="primary">Save</button>
									<button type="button" onclick={() => (editing = null)}>Cancel</button>
								</form>
							</td>
						</tr>
					{:else}
						<tr>
							<td>
								<time datetime={entry.start_at}>
									{dateFormat.format(new Date(entry.start_at))}
								</time>{#if entry.end_at}–<time datetime={entry.end_at}>
										{timeFormat.format(new Date(entry.end_at))}
									</time>{/if}
							</td>
							<td>{entry.end_at ? duration(entry.start_at, entry.end_at) : 'running'}</td>
							<td>{entry.title || '(no title)'}</td>
							<td>{entry.project ?? ''}</td>
							<td><span class="badge {entry.source}">{sourceLabel(entry)}</span></td>
							<td class="actions">
								{#if entry.source !== 'calendar'}
									<button type="button" class="link" onclick={() => (editing = entry.id)}>
										Edit
									</button>
									<form
										method="POST"
										action="?/deleteEntry"
										use:enhance={({ cancel }) => {
											if (!confirm('Delete this entry?')) cancel();
										}}
									>
										<input type="hidden" name="id" value={entry.id} />
										<button type="submit" class="link">Delete</button>
									</form>
								{/if}
							</td>
						</tr>
					{/if}
				{/each}
			</tbody>
		</table>
	{/if}
	<p class="muted small">
		Times are shown in {data.zone}. Calendar entries follow their calendar and cannot be edited
		here.
	</p>
</section>

<section>
	<h2>Import a CSV export</h2>
	<p class="muted">
		Detailed reports from Toggl Track or Clockify, or any CSV with a start, an end or a duration,
		and optionally a description and a project. Times without an offset are read in {data.zone}.
		Rows imported before are skipped.
	</p>
	<form
		class="stack"
		method="POST"
		action="?/previewCsv"
		enctype="multipart/form-data"
		use:enhance={keepCsvForm}
	>
		<div class="row">
			<input type="file" name="file" accept=".csv,text/csv" required aria-label="CSV file" />
			<label>
				Format
				<select name="preset" bind:value={preset}>
					{#each Object.entries(PRESETS) as [value, label] (value)}
						<option {value}>{label}</option>
					{/each}
				</select>
			</label>
			<label>
				Dates like 01/02
				<select name="dateOrder">
					<option value="auto">Detect</option>
					<option value="mdy">Month first</option>
					<option value="dmy">Day first</option>
				</select>
			</label>
		</div>
		{#if preset === 'generic'}
			<fieldset class="row">
				<legend>Columns (leave empty to guess)</legend>
				{#each MAPPING as [key, label] (key)}
					<label>
						{label}
						<input name="map_{key}" list="csv-headers" size="12" />
					</label>
				{/each}
				<datalist id="csv-headers">
					{#each preview?.headers ?? [] as header, i (i)}<option value={header}></option>{/each}
				</datalist>
			</fieldset>
		{/if}
		<div class="row">
			<button type="submit" disabled={csvBusy}>Preview</button>
			<button type="submit" class="primary" formaction="?/importCsv" disabled={csvBusy}>
				{csvBusy ? 'Working…' : 'Import'}
			</button>
		</div>
	</form>

	{#if form && 'csvError' in form && form.csvError}
		<p class="error" role="alert">{form.csvError}</p>
	{/if}
	{#if preview}
		<div role="status">
			<p>
				{preview.file}: {PRESETS[preview.preset]} · {preview.total} rows ready, dates read {preview.dateOrder ===
				'dmy'
					? 'day'
					: 'month'} first{#if preview.errorCount},
					{preview.errorCount}
					with problems{/if}. Columns: {MAPPING.filter(([key]) => preview.mapping[key])
					.map(([key, label]) => `${label} = ${preview.mapping[key]}`)
					.join(', ')}.
			</p>
			{#if preview.rows.length}
				<table>
					<thead>
						<tr><th>Start</th><th>Duration</th><th>Description</th><th>Project</th></tr>
					</thead>
					<tbody>
						{#each preview.rows as row (row.line)}
							<tr>
								<td>{dateFormat.format(new Date(row.start))}</td>
								<td>{duration(row.start, row.end)}</td>
								<td>{row.title}</td>
								<td>{row.project ?? ''}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			{/if}
		</div>
	{/if}
	{#if imported}
		<p role="status">
			{imported.file}: {imported.added} added, {imported.skipped} already imported{#if imported.errorCount},
				{imported.errorCount}
				skipped with problems{/if}.
		</p>
	{/if}
	{#if problems.length}
		<ul class="problems">
			{#each problems as problem (problem.line)}
				<li>Line {problem.line} {problem.message}</li>
			{/each}
		</ul>
	{/if}
</section>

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
	<form
		method="POST"
		action="?/clearUploads"
		use:enhance={({ cancel }) => {
			if (!confirm('Remove every event imported from uploaded files?')) cancel();
		}}
	>
		<button type="submit" class="link">Remove uploaded events</button>
	</form>
</section>

<style>
	section {
		margin-bottom: 2rem;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.stack {
		display: grid;
		gap: 0.75rem;
	}

	fieldset {
		margin: 0;
		padding: 0.5rem 0.75rem;
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	legend,
	label {
		color: var(--muted);
	}

	input:not([type='file']),
	select {
		padding: 0.3rem 0.5rem;
		font: inherit;
		color: var(--fg);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	details {
		margin-top: 1rem;
	}

	summary {
		margin-bottom: 0.5rem;
		color: var(--muted);
		cursor: pointer;
	}

	.month {
		display: flex;
		align-items: baseline;
		gap: 0.75rem;
	}

	.month h2 {
		margin: 0.5rem 0;
	}

	.month a {
		text-decoration: none;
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

	.actions {
		display: flex;
		gap: 0.75rem;
		white-space: nowrap;
	}

	.badge {
		padding: 0.05rem 0.5rem;
		font-size: 0.75rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--muted) 15%, transparent);
	}

	.badge.timer {
		background: color-mix(in srgb, #cf222e 18%, transparent);
	}

	.badge.manual {
		background: color-mix(in srgb, #9a6700 18%, transparent);
	}

	.badge.import {
		background: color-mix(in srgb, #1a7f37 18%, transparent);
	}

	.badge.calendar {
		background: color-mix(in srgb, var(--accent) 18%, transparent);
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

	.primary {
		color: #fff;
		background: var(--accent);
		border: 0;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.link {
		padding: 0;
		color: var(--muted);
		background: none;
		border: 0;
		text-decoration: underline;
	}

	.problems {
		font-size: 0.875rem;
		color: #cf222e;
	}

	.muted {
		color: var(--muted);
	}

	.small {
		font-size: 0.875rem;
	}

	.error {
		color: #cf222e;
	}
</style>
