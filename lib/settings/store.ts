import { DEFAULT_SETTINGS, settingsSchema, type Settings } from './schema';

const SETTINGS_KEY = 'settings';
import { validateProviderEndpoint } from '../providers/validation';

export function migrateSettings(raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return settingsSchema.parse({});
  const saved = raw as Partial<Settings>;
  let provider = saved.provider;
  let checkingMode = saved.checkingMode ?? (provider ? 'ai-assisted' : 'offline');
  if (provider) {
    try {
      validateProviderEndpoint(provider.kind, provider.baseUrl ?? DEFAULT_SETTINGS.provider.baseUrl);
      if (typeof provider.model !== 'string') throw new Error();
    } catch {
      provider = undefined;
      checkingMode = 'offline';
    }
  }
  const parsed = settingsSchema.safeParse({ ...saved, provider, checkingMode,
    writingGoals: saved.writingGoals ?? { formality: saved.formality } });
  return parsed.success ? parsed.data : DEFAULT_SETTINGS;
}

export async function restrictLocalStorageToTrustedContexts(): Promise<void> {
  if (typeof chrome.storage.local.setAccessLevel !== 'function') return;
  await chrome.storage.local.setAccessLevel({ accessLevel: 'TRUSTED_CONTEXTS' });
}

export async function loadSettings(): Promise<Settings> {
  const raw = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY];
  return migrateSettings(raw);
}

export async function retireLegacyProviders(): Promise<void> {
  const raw = (await chrome.storage.local.get(SETTINGS_KEY))[SETTINGS_KEY];
  if (raw && typeof raw === 'object' && (raw.provider?.kind !== 'ollama' || 'cloudAllowedSites' in raw)) {
    await saveSettings(migrateSettings(raw));
  }
  await chrome.storage.local.remove('secrets');
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

let dictionaryWriteQueue: Promise<void> = Promise.resolve();

/** Adds one page-supplied spelling token without allowing arbitrary text into
 * settings. Writes are serialised so simultaneous frames cannot lose words. */
export async function addPersonalDictionaryWord(rawWord: string): Promise<boolean> {
  const word = rawWord.trim();
  if (
    word.length < 1 ||
    word.length > 80 ||
    !/^[\p{L}]+(?:['’\-][\p{L}]+)*$/u.test(word)
  ) {
    return false;
  }

  let added = false;
  const write = dictionaryWriteQueue.then(async () => {
    const settings = await loadSettings();
    if (settings.personalDictionary.length >= 1_000) return;
    const normalised = word.toLocaleLowerCase('en');
    if (settings.personalDictionary.some(
      (entry) => entry.toLocaleLowerCase('en') === normalised,
    )) return;
    settings.personalDictionary = [...settings.personalDictionary, word];
    await saveSettings(settings);
    added = true;
  });
  dictionaryWriteQueue = write.catch(() => undefined);
  await write;
  return added;
}

/** Removes one dictionary word without allowing a stale options page to
 * overwrite a word added by another tab or frame. */
export async function removePersonalDictionaryWord(rawWord: string): Promise<boolean> {
  const word = rawWord.trim();
  if (!word) return false;

  let removed = false;
  const write = dictionaryWriteQueue.then(async () => {
    const settings = await loadSettings();
    const normalised = word.toLocaleLowerCase('en');
    const next = settings.personalDictionary.filter(
      (entry) => entry.toLocaleLowerCase('en') !== normalised,
    );
    if (next.length === settings.personalDictionary.length) return;
    settings.personalDictionary = next;
    await saveSettings(settings);
    removed = true;
  });
  dictionaryWriteQueue = write.catch(() => undefined);
  await write;
  return removed;
}

/** Clears the personal dictionary through the same serialised write path used
 * by page-level Add to dictionary actions. */
export async function clearPersonalDictionary(): Promise<void> {
  const write = dictionaryWriteQueue.then(async () => {
    const settings = await loadSettings();
    if (settings.personalDictionary.length === 0) return;
    settings.personalDictionary = [];
    await saveSettings(settings);
  });
  dictionaryWriteQueue = write.catch(() => undefined);
  await write;
}

export function watchSettings(cb: (settings: Settings, previousConsent: number) => void): void {
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[SETTINGS_KEY]) return;
    const change = changes[SETTINGS_KEY];
    cb(migrateSettings(change.newValue), change.oldValue?.dataConsentVersion ?? 0);
  });
}
