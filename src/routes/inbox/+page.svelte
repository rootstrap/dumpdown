<script lang="ts">
	import { enhance } from '$app/forms';
	import { relativeTime } from '#lib/time.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	let textarea: HTMLTextAreaElement | undefined = $state();
	let now = $state(new Date());

	$effect(() => {
		textarea?.focus();
		const timer = setInterval(() => (now = new Date()), 30_000);
		return () => clearInterval(timer);
	});

	function onkeydown(event: KeyboardEvent) {
		if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
			event.preventDefault();
			textarea?.form?.requestSubmit();
		}
	}
</script>

<svelte:head>
	<title>Inbox · dumpdown</title>
</svelte:head>

<h1>Inbox</h1>

<form
	method="POST"
	action="?/create"
	use:enhance={() =>
		async ({ update }) => {
			await update();
			textarea?.focus();
		}}
>
	<textarea
		bind:this={textarea}
		name="text"
		rows="8"
		aria-label="Dump everything on your mind"
		placeholder="Dump everything on your mind…"
		required
		{onkeydown}
		value={typeof form?.text === 'string' ? form.text : ''}></textarea>
	<div class="actions">
		<span class="muted">Ctrl/⌘ + Enter to save</span>
		{#if form?.error}<span class="error" role="alert">{form.error}</span>{/if}
		<button type="submit">Save</button>
	</div>
</form>

<h2>Recent dumps</h2>
{#if data.dumps.length === 0}
	<p class="muted">Nothing here yet.</p>
{:else}
	<ul>
		{#each data.dumps as dump (dump.id)}
			<li>
				<p class="content">{dump.content}</p>
				<div class="meta">
					<time datetime={dump.created_at} title={new Date(dump.created_at).toLocaleString()}>
						{relativeTime(dump.created_at, now)}
					</time>
					<span class="status">{dump.status}</span>
					<form method="POST" action="?/delete" use:enhance>
						<input type="hidden" name="id" value={dump.id} />
						<button type="submit" class="link">Delete</button>
					</form>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<style>
	textarea {
		box-sizing: border-box;
		width: 100%;
		padding: 0.75rem;
		font: inherit;
		color: inherit;
		background: transparent;
		border: 1px solid var(--border);
		border-radius: 6px;
		resize: vertical;
	}

	textarea:focus {
		outline: 2px solid var(--accent);
		outline-offset: -1px;
	}

	.actions,
	.meta {
		display: flex;
		align-items: center;
		gap: 1rem;
	}

	.actions {
		margin-top: 0.5rem;
	}

	.actions button {
		margin-left: auto;
		padding: 0.4rem 1.2rem;
		font: inherit;
		color: #fff;
		background: var(--accent);
		border: 0;
		border-radius: 6px;
		cursor: pointer;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--border);
	}

	.content {
		margin: 0 0 0.25rem;
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.meta {
		font-size: 0.875rem;
	}

	.muted,
	.meta {
		color: var(--muted);
	}

	.error {
		color: #cf222e;
	}

	.link {
		padding: 0;
		font: inherit;
		color: var(--muted);
		background: none;
		border: 0;
		cursor: pointer;
		text-decoration: underline;
	}

	.link:hover {
		color: #cf222e;
	}
</style>
