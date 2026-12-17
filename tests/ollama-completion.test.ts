import { afterEach, expect, it, vi } from 'vitest';
import { ollamaProvider } from '../lib/providers/ollama';

const cfg = { kind: 'ollama' as const, baseUrl: 'http://localhost:11434', model: 'gemma4:12b' };
const request = { messages: [], temperature: 0, maxTokens: 512, jsonSchema: { type: 'object' }, signal: new AbortController().signal };
afterEach(() => vi.unstubAllGlobals());
function stubChat(chat: () => Promise<Response>) {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) => {
    expect(init.redirect).toBe('error');
    if (url.endsWith('/status')) return Response.json({cloud:{disabled:true}});
    if (url.endsWith('/tags')) return Response.json({models:[{name:cfg.model,size:100}]});
    return Reflect.apply(chat, null, [url, init]);
  });
}

it('requests a final answer without reasoning while retaining the schema and token limit', async () => {
  const fetch = vi.fn(async () => new Response(JSON.stringify({ message: { content: '{"issues":[]}' }, done_reason: 'stop' })));
  stubChat(fetch);
  await expect(ollamaProvider.complete(cfg, request)).resolves.toEqual({ text: '{"issues":[]}' });
  expect(JSON.parse((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body as string)).toMatchObject({
    think: false, format: request.jsonSchema, options: { num_predict: 512 },
  });
});

it.each(['', '{"issues":[]}', '{"issues":['])('rejects a truncated response even when its JSON looks complete: %j', async content => {
  stubChat(vi.fn(async () => new Response(JSON.stringify({ message: { content, thinking: 'hidden' }, done_reason: 'length' }))));
  await expect(ollamaProvider.complete(cfg, request)).rejects.toMatchObject({ code: 'bad_response', message: expect.stringContaining('response limit') });
});

it('explains an empty final answer without exposing the thinking trace', async () => {
  stubChat(vi.fn(async () => new Response(JSON.stringify({ message: { content: '', thinking: 'private reasoning' }, done_reason: 'stop' }))));
  await expect(ollamaProvider.complete(cfg, request)).rejects.toMatchObject({ code: 'bad_response', message: expect.stringContaining('no final answer') });
});
