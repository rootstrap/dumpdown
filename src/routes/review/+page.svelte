<script lang="ts">
	import { enhance } from '$app/forms';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();
	let triaging = $state(false);
</script>

<svelte:head>
	<title>Review · dumpdown</title>
</svelte:head>

<h1>Review</h1>

<section class="toolbar">
	<p class="muted">
		{data.untriaged} new {data.untriaged === 1 ? 'dump' : 'dumps'} to triage with
		<code>{data.llm.model}</code> at <code>{data.llm.baseUrl}</code>.
	</p>
	<form
		method="POST"
		action="?/triageAll"
		use:enhance={() => {
			triaging = true;
			return async ({ update }) => {
				await update();
				triaging = false;
			};
		}}
	>
		<button type="submit" class="primary" disabled={triaging || data.untriaged === 0}>
			{triaging ? 'Triaging…' : 'Triage all new dumps'}
		</button>
	</form>
</section>

{#if form && 'summary' in form && form.summary}
	<p role="status">
		Proposed {form.summary.proposed}
		{form.summary.proposed === 1 ? 'task' : 'tasks'} from {form.summary.triaged}
		{form.summary.triaged === 1 ? 'dump' : 'dumps'}.
	</p>
	{#each form.summary.failed as failure (failure.dumpId)}
		<p class="error" role="alert">Dump #{failure.dumpId}: {failure.error}</p>
	{/each}
{/if}
{#if form && 'error' in form && form.error && !('id' in form && form.id)}
	<p class="error" role="alert">{form.error}</p>
{/if}

{#if data.queue.length === 0}
	<p class="muted">
		Nothing to review. Proposed tasks show up here; nothing is saved until you accept it.
	</p>
{/if}

{#each data.queue as { dump, proposals } (dump.id)}
	<article>
		<blockquote>{dump.content}</blockquote>

		{#if proposals.length === 0}
			<p class="muted">No tasks proposed for this dump.</p>
		{/if}

		{#each proposals as proposal (proposal.id)}
			<form class="proposal" method="POST" action="?/accept" use:enhance>
				<input type="hidden" name="id" value={proposal.id} />
				<label>
					Title
					<input name="title" value={proposal.title} required maxlength="200" />
				</label>
				<label>
					Notes
					<textarea name="notes" rows="2" maxlength="2000">{proposal.notes ?? ''}</textarea>
				</label>
				<div class="row">
					<label>
						Project
						<input name="project" value={proposal.project ?? ''} maxlength="100" />
					</label>
					<label>
						Due
						<input type="date" name="due" value={proposal.due_date ?? ''} />
					</label>
				</div>
				<div class="row">
					{#if form && 'id' in form && form.id === proposal.id && 'error' in form}
						<span class="error" role="alert">{form.error}</span>
					{/if}
					<button type="submit" formaction="?/reject" formnovalidate class="secondary">
						Reject
					</button>
					<button type="submit" class="primary">Accept</button>
				</div>
			</form>
		{/each}

		<div class="row dump-actions">
			<form method="POST" action="?/retry" use:enhance>
				<input type="hidden" name="dumpId" value={dump.id} />
				<button type="submit" class="link">Ask the LLM again</button>
			</form>
			<form method="POST" action="?/dismiss" use:enhance>
				<input type="hidden" name="dumpId" value={dump.id} />
				<button type="submit" class="link">
					{proposals.length ? 'Reject all and mark triaged' : 'Mark triaged'}
				</button>
			</form>
		</div>
	</article>
{/each}

<style>
	.toolbar,
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0.5rem 1rem;
	}

	.toolbar form,
	.row .primary {
		margin-left: auto;
	}

	article {
		padding: 1rem 0;
		border-bottom: 1px solid var(--border);
	}

	blockquote {
		margin: 0 0 0.75rem;
		padding-left: 0.75rem;
		border-left: 3px solid var(--border);
		color: var(--muted);
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}

	.proposal {
		display: grid;
		gap: 0.5rem;
		margin-bottom: 0.75rem;
		padding: 0.75rem;
		border: 1px solid var(--border);
		border-radius: 6px;
	}

	label {
		display: grid;
		gap: 0.25rem;
		font-size: 0.875rem;
		color: var(--muted);
	}

	.row label {
		flex: 1;
	}

	input,
	textarea {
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

	.primary {
		color: #fff;
		background: var(--accent);
		border: 0;
	}

	.primary:disabled {
		opacity: 0.6;
		cursor: default;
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

	.dump-actions {
		font-size: 0.875rem;
	}

	.muted {
		color: var(--muted);
	}

	.error {
		color: #cf222e;
	}
</style>
