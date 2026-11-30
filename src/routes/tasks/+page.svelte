<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
</script>

<svelte:head>
	<title>Tasks · dumpdown</title>
</svelte:head>

<h1>Tasks</h1>

<form method="GET" class="filter">
	<label>
		Project
		<select
			name="project"
			value={data.project ?? ''}
			onchange={(event) => event.currentTarget.form?.requestSubmit()}
		>
			<option value="">All projects</option>
			{#each data.projects as project (project)}
				<option value={project}>{project}</option>
			{/each}
		</select>
	</label>
	<noscript><button type="submit">Filter</button></noscript>
</form>

{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}

{#if data.tasks.length === 0}
	<p class="muted">No tasks yet. Accept proposals on the Review page to add some.</p>
{:else}
	<ul>
		{#each data.tasks as task (task.id)}
			{@const done = task.status === 'done'}
			<li class:done>
				<form method="POST" action="?/toggle" use:enhance>
					<input type="hidden" name="id" value={task.id} />
					<input type="hidden" name="done" value={String(!done)} />
					<button
						type="submit"
						class="check"
						role="checkbox"
						aria-checked={done}
						aria-label={done ? `Mark “${task.title}” as not done` : `Mark “${task.title}” as done`}
					>
						{done ? '✓' : ''}
					</button>
				</form>
				<div>
					<p class="title">{task.title}</p>
					{#if task.notes}<p class="notes">{task.notes}</p>{/if}
					<p class="meta">
						{#if task.project}<span class="tag">{task.project}</span>{/if}
						{#if task.due_date}<time datetime={task.due_date}>due {task.due_date}</time>{/if}
					</p>
				</div>
			</li>
		{/each}
	</ul>
{/if}

<style>
	.filter label {
		display: inline-flex;
		align-items: center;
		gap: 0.5rem;
		color: var(--muted);
	}

	select {
		padding: 0.3rem 0.5rem;
		font: inherit;
		color: var(--fg);
		background: var(--bg);
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	ul {
		padding: 0;
		list-style: none;
	}

	li {
		display: flex;
		align-items: flex-start;
		gap: 0.75rem;
		padding: 0.75rem 0;
		border-bottom: 1px solid var(--border);
	}

	p {
		margin: 0;
	}

	.check {
		width: 1.4rem;
		height: 1.4rem;
		padding: 0;
		font: inherit;
		line-height: 1;
		color: #fff;
		background: transparent;
		border: 2px solid var(--border);
		border-radius: 4px;
		cursor: pointer;
	}

	.done .check {
		background: var(--accent);
		border-color: var(--accent);
	}

	.done .title {
		color: var(--muted);
		text-decoration: line-through;
	}

	.notes {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.notes,
	.meta,
	.muted {
		color: var(--muted);
	}

	.meta {
		display: flex;
		gap: 0.75rem;
		font-size: 0.875rem;
	}

	.tag {
		padding: 0 0.5rem;
		border-radius: 999px;
		background: color-mix(in srgb, var(--accent) 15%, transparent);
	}

	.error {
		color: #cf222e;
	}
</style>
