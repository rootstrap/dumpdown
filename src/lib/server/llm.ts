import { z } from 'zod';

export const DEFAULT_LLM_BASE_URL = 'http://ollama:11434/v1';
export const DEFAULT_LLM_MODEL = 'llama3.2';
export const DEFAULT_LLM_TIMEOUT_SECONDS = 120;

export interface LlmConfig {
	/** OpenAI-compatible API root, e.g. `http://ollama:11434/v1`. */
	baseUrl: string;
	model: string;
	apiKey?: string;
	timeoutMs: number;
}

export interface ChatMessage {
	role: 'system' | 'user' | 'assistant';
	content: string;
}

/** Send a conversation and get the assistant's reply text. */
export type Chat = (messages: ChatMessage[]) => Promise<string>;

/** A failure talking to the LLM, with a message fit to show the user. */
export class LlmError extends Error {
	override name = 'LlmError';
}

/** LLM settings from `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` and `LLM_TIMEOUT_SECONDS`. */
export function resolveLlmConfig(env: NodeJS.ProcessEnv = process.env): LlmConfig {
	const seconds = Number(env.LLM_TIMEOUT_SECONDS);
	return {
		baseUrl: (env.LLM_BASE_URL?.trim() || DEFAULT_LLM_BASE_URL).replace(/\/+$/, ''),
		model: env.LLM_MODEL?.trim() || DEFAULT_LLM_MODEL,
		apiKey: env.LLM_API_KEY?.trim() || undefined,
		timeoutMs: (seconds > 0 ? seconds : DEFAULT_LLM_TIMEOUT_SECONDS) * 1000
	};
}

const completionSchema = z.object({
	choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1)
});

/** A {@link Chat} backed by `POST {baseUrl}/chat/completions`. */
export function createChatClient(config: LlmConfig, fetchFn: typeof fetch = fetch): Chat {
	const url = `${config.baseUrl}/chat/completions`;
	return async (messages) => {
		const headers: Record<string, string> = { 'content-type': 'application/json' };
		if (config.apiKey) headers.authorization = `Bearer ${config.apiKey}`;

		let body: unknown;
		try {
			const response = await fetchFn(url, {
				method: 'POST',
				headers,
				body: JSON.stringify({ model: config.model, messages, temperature: 0, stream: false }),
				signal: AbortSignal.timeout(config.timeoutMs)
			});
			if (!response.ok) {
				const detail = (await response.text()).trim().slice(0, 200);
				throw new LlmError(
					`LLM at ${url} returned HTTP ${response.status}${detail ? `: ${detail}` : ''}`
				);
			}
			body = await response.json();
		} catch (error) {
			if (error instanceof LlmError) throw error;
			if (error instanceof Error && error.name === 'TimeoutError') {
				throw new LlmError(`LLM at ${url} did not answer within ${config.timeoutMs / 1000}s`);
			}
			if (error instanceof SyntaxError) {
				throw new LlmError(`LLM at ${url} returned a response that is not JSON`);
			}
			const cause = error instanceof Error ? (error.cause ?? error) : error;
			const reason = cause instanceof Error ? cause.message : String(cause);
			throw new LlmError(`Could not reach LLM at ${url}: ${reason}`);
		}

		const parsed = completionSchema.safeParse(body);
		if (!parsed.success) {
			throw new LlmError(`LLM at ${url} returned no message content (is it OpenAI-compatible?)`);
		}
		return parsed.data.choices[0].message.content;
	};
}
