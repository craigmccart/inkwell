import { validateProviderEndpoint } from './validation';
import {
  ensureOk,
  fetchWithTimeout,
  ProviderError,
  type CompletionRequest,
  type Provider,
  type ResolvedProviderConfig,
  type TestResult,
} from './types';

function originHint(): string {
  let extensionOrigin = 'the exact chrome-extension:// origin shown in Inkwell Settings';
  try {
    extensionOrigin = chrome.runtime.getURL('').replace(/\/$/, '');
  } catch {
    // Keep the fallback useful in non-extension test and diagnostic contexts.
  }
  return (
    'Ollama rejected the extension (HTTP 403). Restart it with the environment variable ' +
    `OLLAMA_ORIGINS=${extensionOrigin}. Do not use a wildcard.`
  );
}

const NETWORK_HINT = 'Could not reach Ollama. Is it running? Try "ollama serve" in a terminal.';

async function requireLocal(cfg: ResolvedProviderConfig, signal?: AbortSignal) {
  const { baseUrl } = validateProviderEndpoint(cfg.kind, cfg.baseUrl);
  const status = await fetchWithTimeout(baseUrl + '/api/status', {}, signal, NETWORK_HINT);
  await ensureOk(status, { 403: { code: 'cors_origin', hint: originHint() } });
  if ((await status.json())?.cloud?.disabled !== true) {
    throw new ProviderError('bad_response', 'Local AI paused. Start Ollama with OLLAMA_NO_CLOUD=1 or follow the private setup in Settings.');
  }
  const res = await fetchWithTimeout(baseUrl + '/api/tags', {}, signal, NETWORK_HINT);
  await ensureOk(res, { 403: { code: 'cors_origin', hint: originHint() } });
  const json = await res.json();
  const models: unknown[] = Array.isArray(json?.models) ? json.models : [];
  return models.flatMap(value => {
    const m = value as Record<string, unknown> | null;
    if (!m || typeof m.name !== 'string' || !m.name || m.remote_host || m.remote_model ||
        /(?:[:\-/]cloud(?:$|[-:])|@cloud)/i.test(m.name) ||
        !Number.isSafeInteger(m.size) || Number(m.size) <= 0) return [];
    return [m.name];
  });
}

export const ollamaProvider: Provider = {
  async complete(cfg: ResolvedProviderConfig, req: CompletionRequest) {
    const installed = await requireLocal(cfg, req.signal);
    if (!installed.includes(cfg.model)) throw new ProviderError('not_found', 'Choose an installed local model in Settings.');
    const res = await fetchWithTimeout(
      `${validateProviderEndpoint(cfg.kind, cfg.baseUrl).baseUrl}/api/chat`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: cfg.model,
          messages: req.messages,
          stream: false,
          // Proofreading needs the final structured answer within a small token
          // budget. Reasoning models otherwise spend that budget on thinking.
          think: false,
          ...(req.jsonSchema ? { format: req.jsonSchema } : {}),
          options: { temperature: req.temperature, num_predict: req.maxTokens },
        }),
      },
      req.signal,
      NETWORK_HINT,
    );
    await ensureOk(res, {
      403: { code: 'cors_origin', hint: originHint() },
      404: {
        code: 'not_found',
        hint: `Model "${cfg.model}" not found. Pull it first: ollama pull ${cfg.model}`,
      },
    });
    const json = await res.json();
    const text = json?.message?.content;
    if (json?.done_reason === 'length') {
      throw new ProviderError('bad_response',
        'Ollama reached the response limit before finishing its answer. Try a non-reasoning instruct model such as qwen2.5:7b-instruct.');
    }
    if (typeof text !== 'string') {
      throw new ProviderError('bad_response', 'Ollama returned an unexpected response shape.');
    }
    if (!text.trim()) {
      throw new ProviderError('bad_response',
        'Ollama returned no final answer. Try a non-reasoning instruct model such as qwen2.5:7b-instruct.');
    }
    return { text };
  },

  async listModels(cfg: ResolvedProviderConfig) {
    return requireLocal(cfg);
  },

  async testConnection(cfg: ResolvedProviderConfig): Promise<TestResult> {
    try {
      const models = await this.listModels(cfg);
      if (cfg.model && !models.includes(cfg.model)) {
        return {
          ok: false,
          code: 'not_found',
          hint: `Connected, but model "${cfg.model}" isn't pulled. Run: ollama pull ${cfg.model}`,
        };
      }
      return { ok: true };
    } catch (err) {
      if (err instanceof ProviderError) return { ok: false, code: err.code, hint: err.message };
      return { ok: false, code: 'network', hint: NETWORK_HINT };
    }
  },
};
