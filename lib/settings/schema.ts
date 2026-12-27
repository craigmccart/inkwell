import { z } from 'zod';

export const PROVIDER_KINDS = ['ollama'] as const;
export type ProviderKind = 'ollama';
export const PROVIDER_LABELS = { ollama: 'Ollama (local)' };
export const DEFAULT_BASE_URLS = { ollama: 'http://localhost:11434' };
export const DEFAULT_MODELS = { ollama: 'qwen2.5:7b-instruct' };
// Version 2 explains how site URLs, messages and local model requests are used.
// Keep prior consent on disk so an upgrade can offer a backup before opt-in.
export const CURRENT_DATA_CONSENT_VERSION = 2;
export const DIALECTS = ['en-GB', 'en-US', 'en-CA', 'en-AU', 'en-IN'] as const;

export const writingGoalsSchema = z.object({
  audience: z.enum(['general', 'knowledgeable', 'expert']).default('general'),
  purpose: z.enum(['inform', 'persuade', 'describe']).default('inform'),
  formality: z.enum(['neutral', 'formal', 'casual']).default('neutral'),
});
export type WritingGoals = z.infer<typeof writingGoalsSchema>;

export const settingsSchema = z.object({
  checkingMode: z.enum(['offline', 'ai-assisted']).default('offline'),
  writingGoals: writingGoalsSchema.prefault({}),
  enabled: z.boolean().default(true),
  dataConsentVersion: z
    .number()
    .int()
    .min(0)
    .max(CURRENT_DATA_CONSENT_VERSION)
    .default(0),
  provider: z
    .object({
      kind: z.enum(PROVIDER_KINDS).default('ollama'),
      baseUrl: z.string().default(DEFAULT_BASE_URLS.ollama),
      model: z.string().default(DEFAULT_MODELS.ollama),
    })
    .prefault({}),
  dialect: z.enum(DIALECTS).default('en-GB'),
  formality: z.enum(['neutral', 'formal', 'casual']).default('neutral'),
  strictness: z.enum(['standard', 'picky']).default('standard'),
  categories: z
    .object({
      spelling: z.boolean().default(true),
      grammar: z.boolean().default(true),
      punctuation: z.boolean().default(true),
      style: z.boolean().default(true),
    })
    .prefault({}),
  disabledSites: z.array(z.string()).default([]),
  pauseUntil: z.number().finite().nonnegative().default(0),
  personalDictionary: z
    .array(z.string().trim().min(1).max(80))
    .max(1_000)
    .default([]),
});

export type Settings = z.infer<typeof settingsSchema>;

export const DEFAULT_SETTINGS: Settings = settingsSchema.parse({});

/** Normalises a base URL: trims, drops trailing slashes. */
export function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}
