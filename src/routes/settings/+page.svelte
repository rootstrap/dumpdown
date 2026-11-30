<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { SOURCE_LABELS } from '#lib/report.ts';
	import { relativeTime } from '#lib/time.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let busy = $state<number | 'add' | null>(null);

	/** Disable buttons while a (possibly slow) sync runs. */
	function pending(key: number | 'add') {
		return () => {
			busy = key;
			return async ({ update }: { update: () => Promise<void> }) => {
				await update();
				busy = null;
			};
		};
	}

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	let ruleField = $state<'title' | 'project' | 'source'>('title');
	const categoryName = (id: number) => data.categories.find((c) => c.id === id)?.name ?? '?';
	const ruleText = (rule: (typeof data.rules)[number]) =>
		rule.field === 'source'
			? `source is ${SOURCE_LABELS[rule.pattern as keyof typeof SOURCE_LABELS] ?? rule.pattern}`
			: `${rule.field} ${rule.mode === 'regex' ? 'matches' : 'contains'} ${rule.mode === 'regex' ? `/${rule.pattern}/` : `"${rule.pattern}"`}`;

	const summary = (r: { added: number; updated: number; removed: number }) =>
		`${r.added} added, ${r.updated} updated, ${r.removed} removed`;
</script>

<svelte:head>
	<title>Settings · dumpdown</title>
</svelte:head>

<h1>Settings</h1>

<section>
	<h2>Calendars</h2>
	<p class="muted">
		Subscribe to ICS links, such as a Nextcloud calendar export link or Google Calendar's
		<em>secret address in iCal format</em>. Events from the last 13 months to one month ahead are
		imported as time entries
		{#if data.syncMinutes > 0}
			and synced every {plural(data.syncMinutes, 'minute')} (<code>ICS_SYNC_MINUTES</code>).
		{:else}
			when you press <em>Sync now</em> (automatic sync is off: <code>ICS_SYNC_MINUTES=0</code>).
		{/if}
	</p>

	{#if form && 'deleted' in form}
		<p role="status">Calendar deleted.</p>
	{/if}

	{#if data.calendars.length === 0}
		<p class="muted">No calendars yet.</p>
	{:else}
		<ul>
			{#each data.calendars as calendar (calendar.id)}
				<li>
					<div class="row">
						<strong>{calendar.name}</strong>
						<span class="muted">
							{calendar.host} · {plural(calendar.entries, 'entry', 'entries')}
						</span>
						<form method="POST" action="?/sync" use:enhance={pending(calendar.id)}>
							<input type="hidden" name="id" value={calendar.id} />
							<button type="submit" class="secondary" disabled={busy !== null}>
								{busy === calendar.id ? 'Syncing…' : 'Sync now'}
							</button>
						</form>
						<form
							method="POST"
							action="?/delete"
							use:enhance={({ cancel }) => {
								if (!confirm(`Delete "${calendar.name}" and its time entries?`)) cancel();
							}}
						>
							<input type="hidden" name="id" value={calendar.id} />
							<button type="submit" class="link">Delete</button>
						</form>
					</div>
					<p class="muted small">
						{#if calendar.synced_at}
							Last sync {relativeTime(calendar.synced_at)}{calendar.last_error ? ' failed' : ''}.
						{:else}
							Not synced yet.
						{/if}
						{#if form && 'id' in form && form.id === calendar.id && 'result' in form && form.result}
							<span role="status">{summary(form.result)}.</span>
						{/if}
					</p>
					{#if calendar.last_error}
						<p class="error small" role="alert">{calendar.last_error}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<form class="add" method="POST" action="?/add" use:enhance={pending('add')}>
		<h3>Add a calendar</h3>
		<div class="row">
			<label>
				Name
				<input
					name="name"
					required
					maxlength="100"
					placeholder="Work"
					value={form && 'name' in form ? form.name : ''}
				/>
			</label>
			<label class="grow">
				ICS URL
				<input
					name="url"
					type="url"
					required
					autocomplete="off"
					placeholder="https://… or webcal://…"
				/>
			</label>
			<button type="submit" class="primary" disabled={busy !== null}>
				{busy === 'add' ? 'Adding…' : 'Add and sync'}
			</button>
		</div>
		{#if form && 'error' in form && form.error && !('id' in form && form.id)}
			<p class="error" role="alert">{form.error}</p>
		{/if}
	</form>

	<form class="row" method="POST" action="?/allDay" use:enhance>
		<label class="check">
			<input
				type="checkbox"
				name="includeAllDay"
				checked={data.includeAllDay}
				onchange={(event) => event.currentTarget.form?.requestSubmit()}
			/>
			Import all-day events
		</label>
		<noscript><button type="submit" class="secondary">Save</button></noscript>
		<span class="muted small">Applies from the next sync or upload.</span>
	</form>
</section>

<section>
	<h2>Categories</h2>
	<p class="muted">
		The monthly <a href={resolve('/report')}>report</a> groups time entries into categories. Each
		entry gets the category of the first rule below that matches it, or <em>Uncategorized</em>.
	</p>
	{#if data.categories.length}
		<ul>
			{#each data.categories as category (category.id)}
				<li>
					<form class="row" method="POST" action="?/updateCategory" use:enhance>
						<input type="hidden" name="id" value={category.id} />
						<input
							class="color"
							type="color"
							name="color"
							value={category.color}
							aria-label="Color of {category.name}"
						/>
						<input
							class="name"
							name="name"
							value={category.name}
							required
							maxlength="100"
							aria-label="Name"
						/>
						<button type="submit" class="secondary">Save</button>
						<button
							type="submit"
							class="link"
							formaction="?/deleteCategory"
							formnovalidate
							onclick={(event) => {
								if (!confirm(`Delete "${category.name}" and its rules?`)) event.preventDefault();
							}}
						>
							Delete
						</button>
					</form>
				</li>
			{/each}
		</ul>
	{/if}
	<form class="add" method="POST" action="?/addCategory" use:enhance>
		<h3>Add a category</h3>
		<div class="row">
			<label>
				Color
				<input class="color" type="color" name="color" value={data.nextColor} />
			</label>
			<label>
				Name
				<input name="name" required maxlength="100" placeholder="Deep work" />
			</label>
			<button type="submit" class="primary">Add</button>
		</div>
	</form>
	{#if form && 'categoryError' in form && form.categoryError}
		<p class="error" role="alert">{form.categoryError}</p>
	{/if}

	<h3>Rules</h3>
	{#if data.rules.length === 0}
		<p class="muted">No rules yet: every entry is Uncategorized.</p>
	{:else}
		<ol class="rules">
			{#each data.rules as rule, i (rule.id)}
				<li>
					<div class="row">
						<span class="grow">
							If {ruleText(rule)} → <strong>{categoryName(rule.category_id)}</strong>
						</span>
						<form method="POST" action="?/moveRule" use:enhance>
							<input type="hidden" name="id" value={rule.id} />
							<button
								type="submit"
								class="link"
								name="dir"
								value="up"
								disabled={i === 0}
								aria-label="Move up"
							>
								↑
							</button>
							<button
								type="submit"
								class="link"
								name="dir"
								value="down"
								disabled={i === data.rules.length - 1}
								aria-label="Move down"
							>
								↓
							</button>
							<button type="submit" class="link" formaction="?/deleteRule">Delete</button>
						</form>
					</div>
				</li>
			{/each}
		</ol>
	{/if}
	{#if data.categories.length}
		<form class="add" method="POST" action="?/addRule" use:enhance>
			<h3>Add a rule</h3>
			<div class="row">
				<label>
					Field
					<select name="field" bind:value={ruleField}>
						<option value="title">Title</option>
						<option value="project">Project</option>
						<option value="source">Source</option>
					</select>
				</label>
				{#if ruleField === 'source'}
					<label>
						Source
						<select name="pattern">
							{#each Object.entries(SOURCE_LABELS) as [value, label] (value)}
								<option {value}>{label}</option>
							{/each}
						</select>
					</label>
				{:else}
					<label>
						Match
						<select name="mode">
							<option value="keyword">contains</option>
							<option value="regex">regex</option>
						</select>
					</label>
					<label class="grow">
						Pattern
						<input
							name="pattern"
							required
							maxlength="500"
							placeholder="standup"
							value={form && 'pattern' in form ? form.pattern : ''}
						/>
					</label>
				{/if}
				<label>
					Category
					<select name="category_id">
						{#each data.categories as category (category.id)}
							<option value={category.id}>{category.name}</option>
						{/each}
					</select>
				</label>
				<button type="submit" class="primary">Add rule</button>
			</div>
			<p class="muted small">
				Matching ignores case. New rules go last; move them up to take precedence.
			</p>
		</form>
	{/if}
	{#if form && 'ruleError' in form && form.ruleError}
		<p class="error" role="alert">{form.ruleError}</p>
	{/if}
</section>

<style>
	ul {
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--border);
	}

	li p {
		margin: 0.25rem 0 0;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.add {
		margin: 1.5rem 0 1rem;
	}

	.add .row {
		align-items: end;
	}

	h3 {
		margin: 0 0 0.5rem;
		font-size: 1rem;
	}

	label {
		display: grid;
		gap: 0.25rem;
		font-size: 0.875rem;
		color: var(--muted);
	}

	label.check {
		display: flex;
		align-items: center;
		color: var(--fg);
	}

	.grow {
		flex: 1;
		min-width: 16rem;
	}

	select {
		padding: 0.4rem 0.5rem;
		font: inherit;
		color: var(--fg);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	input.color {
		width: 2.5rem;
		height: 2.1rem;
		padding: 0.1rem;
	}

	input.name {
		width: auto;
	}

	.rules {
		padding-left: 1.25rem;
	}

	.rules li {
		padding: 0.4rem 0;
	}

	.rules form {
		display: flex;
		gap: 0.75rem;
	}

	input:not([type='checkbox']) {
		box-sizing: border-box;
		width: 100%;
		padding: 0.4rem 0.5rem;
		font: inherit;
		color: var(--fg);
		background: transparent;
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	button {
		padding: 0.4rem 1.2rem;
		font: inherit;
		border-radius: 6px;
		cursor: pointer;
	}

	button:disabled {
		opacity: 0.6;
		cursor: default;
	}

	.primary {
		color: #fff;
		background: var(--accent);
		border: 0;
	}

	.secondary {
		color: var(--fg);
		background: transparent;
		border: 1px solid var(--border);
	}

	.link {
		padding: 0;
		color: var(--muted);
		background: none;
		border: 0;
		text-decoration: underline;
	}

	.muted {
		color: var(--muted);
	}

	.small {
		font-size: 0.875rem;
	}

	.error {
		color: #cf222e;
		overflow-wrap: anywhere;
	}
</style>
