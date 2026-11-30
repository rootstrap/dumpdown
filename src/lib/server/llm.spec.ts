import { describe, expect, it, vi } from 'vitest';
import { LlmError, createChatClient, resolveLlmConfig, type LlmConfig } from './llm';

const config: LlmConfig = {
	baseUrl: 'http://llm.test/v1',
	model: 'test-model',
	timeoutMs: 1000
};

const reply = (content: string) =>
	Response.json({ choices: [{ message: { role: 'assistant', content } }] });

describe('resolveLlmConfig', () => {
	it('uses defaults when unset', () => {
		expect(resolveLlmConfig({})).toEqual({
			baseUrl: 'http://ollama:11434/v1',
			model: 'llama3.2',
			apiKey: undefined,
			timeoutMs: 120_000
		});
	});

	it('reads the environment and trims a trailing slash', () => {
		expect(
			resolveLlmConfig({
				LLM_BASE_URL: 'https://api.example/v1/',
				LLM_MODEL: 'gpt-x',
				LLM_API_KEY: 'k',
				LLM_TIMEOUT_SECONDS: '5'
			})
		).toEqual({ baseUrl: 'https://api.example/v1', model: 'gpt-x', apiKey: 'k', timeoutMs: 5000 });
		expect(resolveLlmConfig({ LLM_TIMEOUT_SECONDS: 'soon' }).timeoutMs).toBe(120_000);
	});
});

describe('createChatClient', () => {
	it('posts an OpenAI-compatible chat request and returns the reply', async () => {
		const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(reply('hi'));
		const chat = createChatClient(config, fetchFn);
		expect(await chat([{ role: 'user', content: 'hello' }])).toBe('hi');

		const [url, init] = fetchFn.mock.calls[0];
		expect(url).toBe('http://llm.test/v1/chat/completions');
		expect(init?.method).toBe('POST');
		expect(init?.headers).not.toHaveProperty('authorization');
		expect(JSON.parse(init?.body as string)).toMatchObject({
			model: 'test-model',
			messages: [{ role: 'user', content: 'hello' }],
			stream: false
		});
	});

	it('sends the API key as a bearer token when set', async () => {
		const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(reply('ok'));
		await createChatClient({ ...config, apiKey: 'sk-1' }, fetchFn)([]);
		expect(fetchFn.mock.calls[0][1]?.headers).toMatchObject({ authorization: 'Bearer sk-1' });
	});

	it('explains HTTP errors', async () => {
		const fetchFn = vi
			.fn<typeof fetch>()
			.mockResolvedValue(new Response('model "x" not found', { status: 404 }));
		await expect(createChatClient(config, fetchFn)([])).rejects.toThrow(
			new LlmError(
				'LLM at http://llm.test/v1/chat/completions returned HTTP 404: model "x" not found'
			)
		);
	});

	it('explains an unreachable server', async () => {
		const fetchFn = vi
			.fn<typeof fetch>()
			.mockRejectedValue(
				new TypeError('fetch failed', { cause: new Error('getaddrinfo ENOTFOUND llm.test') })
			);
		await expect(createChatClient(config, fetchFn)([])).rejects.toThrow(
			/Could not reach LLM at .*: getaddrinfo ENOTFOUND llm.test/
		);
	});

	it('times out', async () => {
		const fetchFn = vi.fn<typeof fetch>(
			(_url, init) =>
				new Promise((_resolve, reject) =>
					init?.signal?.addEventListener('abort', () => reject(init.signal!.reason as Error))
				)
		);
		await expect(createChatClient({ ...config, timeoutMs: 20 }, fetchFn)([])).rejects.toThrow(
			/did not answer within 0.02s/
		);
	});

	it('rejects responses that are not chat completions', async () => {
		const notJson = vi.fn<typeof fetch>().mockResolvedValue(new Response('<html>'));
		await expect(createChatClient(config, notJson)([])).rejects.toThrow(/not JSON/);
		const noContent = vi.fn<typeof fetch>().mockResolvedValue(Response.json({ choices: [] }));
		await expect(createChatClient(config, noContent)([])).rejects.toThrow(/no message content/);
	});
});
