// End-to-end pipeline test against a real local Ollama: prompt building →
// /api/chat → JSON extraction → anchor matching. Skips itself when Ollama
// is not explicitly requested. Explicit live runs fail when the model is unavailable.
import { describe, expect, it, vi } from 'vitest';
import { locateIssues } from '../lib/checker/anchor';
import { buildMessages } from '../lib/checker/prompt';
import { ISSUE_JSON_SCHEMA, parseIssues } from '../lib/checker/schema';
import { ollamaProvider } from '../lib/providers/ollama';
import { qualifyProofreadingProvider } from '../lib/providers/qualification';
import { DEFAULT_MODELS, DEFAULT_SETTINGS } from '../lib/settings/schema';

import { runAssistance } from '../lib/checker/writingAssistance';
import type { AssistanceAction } from '../lib/messaging/protocol';
vi.mock('../lib/settings/store',()=>({loadSecret:async()=>undefined}));

const BASE_URL = process.env.INKWELL_TEST_URL || 'http://localhost:11434';
const recommended = process.env.INKWELL_TEST_MODEL || DEFAULT_MODELS.ollama;

async function firstModel(): Promise<string | null> {
  try {
    const models = await ollamaProvider.listModels({
      kind: 'ollama',
      baseUrl: BASE_URL,
      model: '',
    });
    return models.includes(recommended) ? recommended : null;
  } catch {
    return null;
  }
}

const model = process.env.RUN_REAL_MODELS === '1' ? await firstModel() : null;
if(process.env.RUN_REAL_MODELS==='1' && !model)throw new Error(`Live qualification requires the recommended ${recommended} model on ${BASE_URL}. This release gate did not run.`);

describe.skipIf(model === null)('Ollama end-to-end', () => {
  it.each(['clarity','shorten','formal','casual','alternatives','tone'] as AssistanceAction[])('returns a validated %s result from the recommended local model',{timeout:120000},async action=>{
    const source=action==='alternatives'?'useful':action==='formal'?'Hey, just a quick note to say the report is ready for you.':'I am writing to let you know that we will send the report tomorrow.';
    const response=await runAssistance({t:'assist',requestId:'live-'+action,action,source,context:'Before selection: An update about a report.\nAfter selection: Thank you.'},{...DEFAULT_SETTINGS,checkingMode:'ai-assisted',provider:{kind:'ollama',baseUrl:BASE_URL,model:model!}},new AbortController().signal);
    if(action==='tone'){expect(response.tone?.estimate).toBe(true);expect(response.tone?.explanation.length).toBeGreaterThan(5);}
    else if(action==='alternatives')expect(response.alternatives?.length).toBeGreaterThanOrEqual(2);
    else{expect(response.text).toBeTruthy();expect(response.text).not.toBe(source);expect(response.text?.toLowerCase()).toContain('report');if(action==='shorten')expect(response.text!.length).toBeLessThan(source.length);}
  });
  it(
    'qualifies the selected model across the release acceptance corpus',
    { timeout: 120_000 },
    async () => {
      const provider = {
        kind: 'ollama' as const,
        baseUrl: BASE_URL,
        model: model!,
      };
      const result = await qualifyProofreadingProvider(
        ollamaProvider,
        provider,
        { ...DEFAULT_SETTINGS, provider },
      );

      expect(result).toEqual({ ok: true });
    },
  );

  it(
    'finds and anchors real issues in a faulty sentence',
    { timeout: 120_000 },
    async () => {
      const text = 'Their going to recieve the package tommorow, I beleive.';
      const { text: response } = await ollamaProvider.complete(
        { kind: 'ollama', baseUrl: BASE_URL, model: model! },
        {
          messages: buildMessages(DEFAULT_SETTINGS, text),
          temperature: 0,
          maxTokens: 2048,
          jsonSchema: ISSUE_JSON_SCHEMA,
          signal: new AbortController().signal,
        },
      );
      const raw = parseIssues(response);
      const located = locateIssues(text, raw, DEFAULT_SETTINGS.categories);

      // The model must find at least a couple of the four planted errors, and
      // every located issue must anchor to text that genuinely exists.
      expect(raw.length).toBeGreaterThanOrEqual(2);
      expect(located.length).toBeGreaterThanOrEqual(1);
      for (const issue of located) {
        expect(text.slice(issue.start, issue.end)).toBe(issue.original);
      }
      // eslint-disable-next-line no-console
      console.log(
        `model ${model}: ${raw.length} raw, ${located.length} anchored →`,
        located.map((i) => `${i.original} → ${i.replacement}`).join('; '),
      );
    },
  );
});
