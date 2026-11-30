<script lang="ts">
	import { enhance } from '$app/forms';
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
