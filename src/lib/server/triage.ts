import type Database from 'better-sqlite3';
import { z } from 'zod';
import type { Dump } from './dumps';
import { LlmError, type Chat, type ChatMessage } from './llm';
import { listUntriagedDumps, saveProposals } from './proposals';

export const TRIAGE_SYSTEM_PROMPT = `You turn a messy brain dump into a list of concrete, actionable tasks.

Reply with ONLY a JSON array, no prose and no code fences. Each element is an object:
{"title": string, "notes": string, "project": string, "due": "YYYY-MM-DD"}

Rules:
- "title": short imperative action, at most 120 characters. Required.
- "notes": useful context from the dump, or "" if none.
- "project": a short project or area name only if the dump clearly implies one; otherwise omit it.
- "due": only if the dump states or clearly implies a date; resolve relative dates against today's date. Otherwise omit it.
- One task per distinct action. Skip feelings, observations and anything not actionable.
- If nothing is actionable, reply with [].`;

export const MAX_TITLE_LENGTH = 200;
export const MAX_NOTES_LENGTH = 2000;
export const MAX_PROJECT_LENGTH = 100;
const MAX_PROPOSALS = 50;

/** A trimmed optional string: blank, null or missing all become `null`. */
const optionalText = (max: number) =>
	z
		.string()
		.nullish()
		.transform((value) => value?.trim() || null)
		.pipe(z.string().max(max).nullable());

/** A `YYYY-MM-DD` date that exists; anything else (e.g. "next week") becomes `null`. */
const dueDate = z
	.string()
	.nullish()
	.transform((value) => {
		const date = value?.trim().slice(0, 10) ?? '';
		if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
		const parsed = new Date(`${date}T00:00:00Z`);
		return !isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date) ? date : null;
	});

/** One proposed task, from the LLM or from the review form. */
export const proposalSchema = z.object({
	title: z.string().trim().min(1, 'title must not be empty').max(MAX_TITLE_LENGTH),
	notes: optionalText(MAX_NOTES_LENGTH),
	project: optionalText(MAX_PROJECT_LENGTH),
	due: dueDate
});

export type ProposalDraft = z.output<typeof proposalSchema>;

const responseSchema = z.preprocess(
	// Some models wrap the array in `{ "tasks": [...] }` despite the instructions.
	(value) =>
		value && typeof value === 'object' && 'tasks' in value && Array.isArray(value.tasks)
			? value.tasks
			: value,
	z.array(proposalSchema).max(MAX_PROPOSALS)
);

/** Pull the JSON out of a reply that may include reasoning tags or a Markdown code fence. */
export function extractJson(reply: string): string {
	const text = reply.replace(/<think>[\s\S]*?<\/think>/gi, '');
	const fenced = /```[\w-]*\s*([\s\S]*?)```/.exec(text);
	return (fenced ? fenced[1] : text).trim();
}

/** Parse and validate an LLM reply into proposals, or explain what is wrong with it. */
export function parseProposals(reply: string): { proposals: ProposalDraft[] } | { error: string } {
	let json: unknown;
	try {
		json = JSON.parse(extractJson(reply));
	} catch {
		return { error: 'The reply is not valid JSON.' };
	}
	const result = responseSchema.safeParse(json);
	if (!result.success) {
		const issue = result.error.issues[0];
		const path = issue.path.length ? ` at ${issue.path.join('.')}` : '';
		return { error: `The JSON does not match the expected shape${path}: ${issue.message}.` };
	}
	return { proposals: result.data };
}

/** The LLM replied, twice, with something that is not a valid task list. */
export class TriageError extends Error {
	override name = 'TriageError';
}

/**
 * Ask the LLM for tasks hidden in a dump. If the first reply is invalid, explain the problem and
 * ask once more; a second invalid reply throws a {@link TriageError}. LLM errors propagate.
 */
export async function proposeTasks(
	chat: Chat,
	dumpText: string,
	today: string = new Date().toISOString().slice(0, 10)
): Promise<ProposalDraft[]> {
	const messages: ChatMessage[] = [
		{ role: 'system', content: TRIAGE_SYSTEM_PROMPT },
		{ role: 'user', content: `Today is ${today}.\n\nBrain dump:\n${dumpText}` }
	];
	const first = await chat(messages);
	const attempt = parseProposals(first);
	if ('proposals' in attempt) return attempt.proposals;

	const retry = await chat([
		...messages,
		{ role: 'assistant', content: first },
		{
			role: 'user',
			content: `${attempt.error} Reply again with ONLY the JSON array described in the instructions.`
		}
	]);
	const second = parseProposals(retry);
	if ('proposals' in second) return second.proposals;
	throw new TriageError(`The LLM did not return a valid task list: ${second.error}`);
}

/**
 * Propose tasks for one dump and queue them for review. Returns how many were proposed, or
 * `null` if the dump was claimed, triaged or deleted while the LLM was thinking. With `replace`,
 * the dump's pending proposals are swapped for the new ones, but only once the LLM succeeded.
 */
export async function triageDump(
	db: Database.Database,
	dump: Dump,
	chat: Chat,
	{ replace = false }: { replace?: boolean } = {}
): Promise<number | null> {
	const proposals = await proposeTasks(chat, dump.content);
	return saveProposals(db, dump.id, proposals, { replace }) ? proposals.length : null;
}

export interface TriageSummary {
	triaged: number;
	proposed: number;
	failed: { dumpId: number; error: string }[];
}

/** Consecutive LLM failures (unreachable, timeout, HTTP error) after which triage gives up. */
const MAX_CONSECUTIVE_LLM_ERRORS = 2;

/**
 * Triage every `new` dump that has not been sent to the LLM yet, oldest first. Failing dumps
 * are reported and skipped, so one bad dump does not block the rest. After repeated LLM errors
 * in a row it stops, since the remaining dumps would most likely fail the same way.
 */
export async function triageNewDumps(db: Database.Database, chat: Chat): Promise<TriageSummary> {
	const summary: TriageSummary = { triaged: 0, proposed: 0, failed: [] };
	let llmErrors = 0;
	for (const dump of listUntriagedDumps(db)) {
		try {
			const proposed = await triageDump(db, dump, chat);
			llmErrors = 0;
			if (proposed === null) continue;
			summary.proposed += proposed;
			summary.triaged++;
		} catch (error) {
			summary.failed.push({
				dumpId: dump.id,
				error: error instanceof Error ? error.message : String(error)
			});
			llmErrors = error instanceof LlmError ? llmErrors + 1 : 0;
			if (llmErrors >= MAX_CONSECUTIVE_LLM_ERRORS) break;
		}
	}
	return summary;
}
