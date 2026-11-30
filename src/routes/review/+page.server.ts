import { fail } from '@sveltejs/kit';
import { getDb } from '#lib/server/db/index.ts';
import { getDump } from '#lib/server/dumps.ts';
import { createChatClient, resolveLlmConfig } from '#lib/server/llm.ts';
import {
	acceptProposal,
	dismissDump,
	listReviewQueue,
	listUntriagedDumps,
	rejectProposal
} from '#lib/server/proposals.ts';
import { proposalSchema, triageDump, triageNewDumps } from '#lib/server/triage.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const db = getDb();
	const { baseUrl, model } = resolveLlmConfig();
	return {
		queue: listReviewQueue(db),
		untriaged: listUntriagedDumps(db).length,
		llm: { baseUrl, model }
	};
};

const chat = () => createChatClient(resolveLlmConfig());

function readId(form: FormData, name = 'id'): number | undefined {
	const id = Number(form.get(name));
	return Number.isInteger(id) && id > 0 ? id : undefined;
}

export const actions = {
	triageAll: async () => ({ summary: await triageNewDumps(getDb(), chat()) }),

	/** Ask the LLM again; the new proposals replace the pending ones only if it succeeds. */
	retry: async ({ request }) => {
		const db = getDb();
		const dumpId = readId(await request.formData(), 'dumpId');
		const dump = dumpId ? getDump(db, dumpId) : undefined;
		if (!dump || dump.status !== 'new') return fail(404, { error: 'Dump not found' });
		try {
			const proposed = await triageDump(db, dump, chat(), { replace: true });
			if (proposed === null) return fail(404, { error: 'Dump not found' });
			return { retried: dump.id, proposed };
		} catch (error) {
			return fail(502, { error: error instanceof Error ? error.message : String(error), dumpId });
		}
	},

	accept: async ({ request }) => {
		const form = await request.formData();
		const id = readId(form);
		const fields = Object.fromEntries(
			['title', 'notes', 'project', 'due'].map((key) => [key, form.get(key) ?? undefined])
		);
		const parsed = proposalSchema.safeParse(fields);
		if (!parsed.success) {
			return fail(400, { error: parsed.error.issues[0].message, id });
		}
		const task = id && acceptProposal(getDb(), id, parsed.data);
		if (!task) return fail(404, { error: 'Proposal not found or already reviewed', id });
		return { accepted: id, task };
	},

	reject: async ({ request }) => {
		const id = readId(await request.formData());
		if (!id || !rejectProposal(getDb(), id)) {
			return fail(404, { error: 'Proposal not found or already reviewed', id });
		}
		return { rejected: id };
	},

	/** Reject everything left for a dump and mark it triaged. */
	dismiss: async ({ request }) => {
		const dumpId = readId(await request.formData(), 'dumpId');
		if (!dumpId || !dismissDump(getDb(), dumpId)) return fail(404, { error: 'Dump not found' });
		return { dismissed: dumpId };
	}
} satisfies Actions;
