import '../../brand-theme.css';
import './style.css';
import { bindModelPicker } from '../../lib/ui/modelPicker';
import { sendTyped } from '../../lib/messaging/typed';
import {
  CURRENT_DATA_CONSENT_VERSION,
  DEFAULT_BASE_URLS,
  DIALECTS,
  type Settings,
} from '../../lib/settings/schema';
import { parseSiteHostList } from '../../lib/settings/sites';
import {
  addPersonalDictionaryWord,
  clearPersonalDictionary,
  loadSettings,
  removePersonalDictionaryWord,
  saveSettings,
} from '../../lib/settings/store';
import {
  ProviderEndpointError,
  validateProviderEndpoint,
} from '../../lib/providers/validation';

const form = document.getElementById('settings-form') as HTMLFormElement;
const consentPanel = document.getElementById('privacy-consent') as HTMLDetailsElement;
const preferences = document.getElementById('preferences') as HTMLDetailsElement;
const nextSteps = document.getElementById('next-steps')!;
const consentTitle = document.getElementById('privacy-consent-title')!;
const consentCheckbox = document.getElementById('data-consent') as HTMLInputElement;
const consentState = document.getElementById('consent-state')!;
const backupExisting = document.getElementById('download-existing-backup') as HTMLButtonElement;
const modeSelect = document.getElementById('checking-mode') as HTMLSelectElement;
const audienceSelect = document.getElementById('writing-audience') as HTMLSelectElement;
const purposeSelect = document.getElementById('writing-purpose') as HTMLSelectElement;
const baseUrlInput = document.getElementById('base-url') as HTMLInputElement;
const baseUrlHint = document.getElementById('base-url-hint')!;
const modelInput = document.getElementById('model') as HTMLInputElement;
const modelList = document.getElementById('model-list') as HTMLSelectElement;
const modelPicker = bindModelPicker(modelInput, modelList);
let modelListGeneration = 0;
const fetchModelsBtn = document.getElementById('fetch-models') as HTMLButtonElement;
const modelsHint = document.getElementById('models-hint')!;
const formalitySelect = document.getElementById('formality') as HTMLSelectElement;
const strictnessSelect = document.getElementById('strictness') as HTMLSelectElement;
const blocklistArea = document.getElementById('blocklist') as HTMLTextAreaElement;
const dictionaryInput = document.getElementById('dictionary-word') as HTMLInputElement;
const dictionaryAdd = document.getElementById('dictionary-add') as HTMLButtonElement;
const dictionaryClear = document.getElementById('dictionary-clear') as HTMLButtonElement;
const dictionaryList = document.getElementById('dictionary-list') as HTMLUListElement;
const dictionaryEmpty = document.getElementById('dictionary-empty')!;
const dictionaryStatus = document.getElementById('dictionary-status')!;
const saveBtn = document.getElementById('save-btn') as HTMLButtonElement;
const saveResult = document.getElementById('save-result')!;

const categoryBoxes = {
  spelling: document.getElementById('cat-spelling') as HTMLInputElement,
  grammar: document.getElementById('cat-grammar') as HTMLInputElement,
  punctuation: document.getElementById('cat-punctuation') as HTMLInputElement,
  style: document.getElementById('cat-style') as HTMLInputElement,
};


let current: Settings;
let editVersion = 0;

function updateCheckingMode(): void {
  const ai = modeSelect.value === 'ai-assisted';
  document.getElementById('ai-section')!.hidden = !ai;
  (document.getElementById('ai-setup') as HTMLDetailsElement).open = ai;
  document.getElementById('checking-hint')!.textContent = ai
    ? 'Offline checks run first. Local AI reviews your writing after a pause.'
    : 'Check spelling and common mistakes without connecting to a model.';
  saveBtn.textContent = ai ? 'Save & test' : 'Save settings';
}

function updateConsentUi(accepted: boolean): void {
  const upgrading = !accepted && current.dataConsentVersion > 0;
  document.getElementById('upgrade-backup')!.hidden = !upgrading;
  consentPanel.setAttribute('data-state', accepted ? 'accepted' : 'pending');
  consentTitle.textContent = accepted ? 'Privacy and local processing' : upgrading ? 'Review the updated privacy notice' : 'Before you start';
  consentCheckbox.checked = accepted;
  consentCheckbox.disabled = accepted;
  consentState.textContent = accepted
    ? 'Privacy choice saved. Inkwell can now check writing when you enable it.'
    : 'Required before Inkwell can check text or open documents in My Inkwell.';
}

// Keep manual backup available on upgrade without reading documents at startup.
backupExisting.addEventListener('click', async () => {
  const status = document.getElementById('upgrade-backup-status')!;
  if (backupExisting.getAttribute('aria-disabled') === 'true') return;
  backupExisting.setAttribute('aria-disabled', 'true');
  status.textContent = 'Preparing your backup…';
  try {
    const { downloadBackup } = await import('../../lib/storage/backup');
    await downloadBackup();
    status.textContent = 'Download requested. Check the file before removing Inkwell.';
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Could not create a backup. Keep this installation and try again.';
  } finally {
    backupExisting.removeAttribute('aria-disabled');
  }
});

function extensionOrigin(): string {
  return chrome.runtime.getURL('').replace(/\/$/, '');
}


function selectedDialect(): Settings['dialect'] {
  const checked = form.querySelector<HTMLInputElement>('input[name="dialect"]:checked');
  const value = checked?.value;
  return value && (DIALECTS as readonly string[]).includes(value)
    ? value as Settings['dialect']
    : 'en-GB';
}

function renderDictionary(): void {
  dictionaryList.replaceChildren(...current.personalDictionary.map((word) => {
    const item = document.createElement('li');
    item.className = 'dictionary-item';
    const label = document.createElement('span');
    label.textContent = word;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'dictionary-remove';
    remove.dataset.removeWord = word;
    remove.textContent = 'Remove';
    remove.setAttribute('aria-label', `Remove ${word} from personal dictionary`);
    item.append(label, remove);
    return item;
  }));
  const empty = current.personalDictionary.length === 0;
  dictionaryEmpty.hidden = !empty;
  dictionaryList.hidden = empty;
  dictionaryClear.hidden = empty;
}

async function refreshDictionary(message: string): Promise<void> {
  current = await loadSettings();
  renderDictionary();
  dictionaryStatus.textContent = message;
}

function showResult(tone: 'ok' | 'error' | 'busy', message: string): void {
  saveResult.textContent = message;
  saveResult.setAttribute('data-tone', tone);
  if (document.activeElement === saveBtn) {
    (nextSteps.hidden ? saveResult : nextSteps).scrollIntoView({ block: 'nearest' });
  }
}

function privateSetup(origin: string): string {
  return [
    '$env:OLLAMA_NO_CLOUD = "1"',
    '$env:OLLAMA_HOST = "127.0.0.1:11439"',
    '$env:OLLAMA_ORIGINS = "' + origin + '"',
    'ollama serve',
  ].join('\n');
}

async function persist(): Promise<boolean> {
  const alreadyAccepted = current.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION;
  if (!alreadyAccepted && !consentCheckbox.checked) {
    showResult('error', 'Review the privacy disclosure and tick the consent box before saving.');
    consentPanel.open = true;
    consentCheckbox.focus();
    return false;
  }

  const blocklist = parseSiteHostList(blocklistArea.value);
  if (blocklist.invalid.length > 0) {
    preferences.open = true;
    showResult(
      'error',
      `Use a hostname or web URL for each blocked site. Check: ${blocklist.invalid.slice(0, 3).join(', ')}`,
    );
    blocklistArea.focus();
    return false;
  }

  const kind = 'ollama';
  let endpoint: ReturnType<typeof validateProviderEndpoint>;
  try {
    endpoint = validateProviderEndpoint(kind, modeSelect?.value === 'offline' ? DEFAULT_BASE_URLS[kind] : baseUrlInput.value || DEFAULT_BASE_URLS[kind]);
  } catch (err) {
    (document.getElementById('ai-setup') as HTMLDetailsElement).open = true;
    baseUrlInput.focus();
    showResult(
      'error',
      err instanceof ProviderEndpointError ? err.message : 'That server address is not valid.',
    );
    return false;
  }

  const fresh=await loadSettings();
  const blocklistEdited=JSON.stringify(blocklist.hosts)!==JSON.stringify(current.disabledSites);
  const settings: Settings = {
    ...fresh,
    checkingMode: modeSelect?.value === 'ai-assisted' ? 'ai-assisted' : 'offline',
    writingGoals: { audience: (audienceSelect?.value || 'general') as Settings['writingGoals']['audience'], purpose: (purposeSelect?.value || 'inform') as Settings['writingGoals']['purpose'], formality: formalitySelect.value as Settings['formality'] },
    dataConsentVersion: consentCheckbox.checked
      ? CURRENT_DATA_CONSENT_VERSION
      : fresh.dataConsentVersion,
    provider: modeSelect?.value === 'offline' ? fresh.provider : {
      kind,
      baseUrl: endpoint.baseUrl,
      model: modelInput.value.trim() || current.provider.model,
    },
    dialect: selectedDialect(),
    formality: formalitySelect.value as Settings['formality'],
    strictness: strictnessSelect.value as Settings['strictness'],
    categories: {
      spelling: categoryBoxes.spelling.checked,
      grammar: categoryBoxes.grammar.checked,
      punctuation: categoryBoxes.punctuation.checked,
      style: categoryBoxes.style.checked,
    },
    disabledSites: blocklistEdited ? blocklist.hosts : fresh.disabledSites,
  };

  await saveSettings(settings);
  current = settings;
  blocklistArea.value=settings.disabledSites.join('\n');
  updateConsentUi(current.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION);

  return true;
}

form.addEventListener('input', e => {
  if (e.target === dictionaryInput) return; // The dictionary is saved separately.
  editVersion++;
  // Leave the empty live region mounted so the next save can be announced.
  saveResult.textContent = '';
  nextSteps.hidden = true;
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  if (saveBtn.disabled || saveBtn.getAttribute('aria-disabled') === 'true') return;
  const version = editVersion;
  void (async () => {
    // Retain keyboard focus so the next Tab reaches the workspace link.
    saveBtn.setAttribute('aria-disabled', 'true');
    const saved = await persist();
    if (version !== editVersion) return;
    if (saved) nextSteps.hidden = false;
    if (saved && current.checkingMode === 'offline') {
      showResult('ok', 'Saved. Offline dictionary and rules are ready. No connection was made.');
    } else if (saved) {
      showResult('busy', 'Saved. Testing the connection…');
      const result = await sendTyped({ t: 'testConnection' }).catch(() => ({
        ok: false as const,
        code: 'network' as const,
        hint: 'Could not reach the background service.',
      }));
      if (version !== editVersion) return;
      if (result.ok) showResult('ok', 'Saved and connected. You’re all set.');
      else showResult('error', `Saved, but the connection test failed: ${result.hint}`);
    }
  })().catch(() => {
    showResult('error', 'Could not save your settings. Try again before leaving this page.');
  }).finally(() => {
    saveBtn.removeAttribute('aria-disabled');
  });
});

fetchModelsBtn.addEventListener('click', () => {
  void (async () => {
    if (modeSelect?.value === 'offline') { modelsHint.hidden = false; modelsHint.textContent = 'Select AI-assisted mode before connecting to a model provider.'; return; }
    const generation = modelListGeneration;
    modelPicker.reset();
    fetchModelsBtn.disabled = true;
    modelsHint.textContent = 'Fetching…';
    modelsHint.hidden = false;
    if (!consentCheckbox.checked && current.dataConsentVersion < CURRENT_DATA_CONSENT_VERSION) {
      consentPanel.open = true;
      modelsHint.textContent = 'Read the privacy notice and tick the box before connecting.';
      fetchModelsBtn.disabled = false;
      consentCheckbox.focus();
      return;
    }
    const setupUrl = baseUrlInput.value.trim() || DEFAULT_BASE_URLS.ollama;
    const result = await sendTyped({ t: 'listModels', setupUrl }).catch(() => ({
      ok: false as const,
      code: 'network' as const,
      hint: 'Could not reach the background service.',
    }));
    fetchModelsBtn.disabled = false;
    if (generation !== modelListGeneration) return;
    if (!result.ok) {
      modelsHint.textContent = result.hint;
      return;
    }
    modelPicker.showModels(result.models);
    modelsHint.textContent =
      result.models.length > 0
        ? `${result.models.length} model${result.models.length === 1 ? '' : 's'} available. Choose one from the Model dropdown, then save.`
        : 'The server responded but listed no models.';
  })();
});

baseUrlInput.addEventListener('input', () => { modelPicker.reset(); modelListGeneration++; modelsHint.hidden = true; });
modeSelect.addEventListener('change', () => {
  updateCheckingMode();
  modelPicker.reset();
  modelListGeneration++;
  modelsHint.hidden = true;
  saveResult.textContent = '';
});

dictionaryAdd.addEventListener('click', () => {
  void (async () => {
    const word = dictionaryInput.value.trim();
    if (!word || !/^[\p{L}]+(?:['’\-][\p{L}]+)*$/u.test(word)) {
      dictionaryStatus.textContent = 'Enter a single word. Apostrophes and hyphens are allowed.';
      dictionaryInput.focus();
      return;
    }
    dictionaryAdd.disabled = true;
    const added = await addPersonalDictionaryWord(word);
    dictionaryAdd.disabled = false;
    if (!added) {
      dictionaryStatus.textContent = 'That word is already saved, or the dictionary is full.';
      return;
    }
    dictionaryInput.value = '';
    await refreshDictionary(`${word} added.`);
  })();
});

dictionaryInput.addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  event.preventDefault();
  dictionaryAdd.click();
});

dictionaryList.addEventListener('click', (event) => {
  const button = (event.target as Element).closest<HTMLButtonElement>('[data-remove-word]');
  if (!button?.dataset.removeWord) return;
  void (async () => {
    const word = button.dataset.removeWord!;
    button.disabled = true;
    await removePersonalDictionaryWord(word);
    await refreshDictionary(`${word} removed.`);
  })();
});

dictionaryClear.addEventListener('click', () => {
  void (async () => {
    dictionaryClear.disabled = true;
    await clearPersonalDictionary();
    dictionaryClear.disabled = false;
    await refreshDictionary('Personal dictionary cleared.');
  })();
});

async function init(): Promise<void> {
  current = await loadSettings();
  const accepted = current.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION;
  updateConsentUi(accepted);
  consentPanel.open = !accepted;
  preferences.open = accepted;
  if (!accepted) {
    requestAnimationFrame(() => consentTitle.focus({ preventScroll: true }));
  }
  modeSelect.value = current.checkingMode;
  updateCheckingMode();
  if (audienceSelect) audienceSelect.value = current.writingGoals.audience;
  if (purposeSelect) purposeSelect.value = current.writingGoals.purpose;
  baseUrlInput.value = current.provider.baseUrl;
  modelInput.value = current.provider.model;
  const dialectRadio = form.querySelector<HTMLInputElement>(
    `input[name="dialect"][value="${current.dialect}"]`,
  );
  if (dialectRadio) dialectRadio.checked = true;
  formalitySelect.value = current.writingGoals.formality;
  strictnessSelect.value = current.strictness;
  categoryBoxes.spelling.checked = current.categories.spelling;
  categoryBoxes.grammar.checked = current.categories.grammar;
  categoryBoxes.punctuation.checked = current.categories.punctuation;
  categoryBoxes.style.checked = current.categories.style;
  blocklistArea.value = current.disabledSites.join('\n');
  renderDictionary();
  modelPicker.reset();
  baseUrlHint.textContent = 'Allow only this extension with OLLAMA_ORIGINS=' + extensionOrigin();
  document.getElementById('private-setup')!.textContent = privateSetup(extensionOrigin());
  const controls=document.getElementById('settings-controls') as HTMLFieldSetElement|null;if(controls)controls.disabled=false;
  form.setAttribute('aria-busy','false');
}

void init().catch(()=>{form.setAttribute('aria-busy','false');showResult('error','Could not load your settings. Reload this page to try again.');});

document.getElementById('copy-private-setup')?.addEventListener('click', async () => {
  const commands = document.getElementById('private-setup')!;
  const feedback = document.getElementById('private-setup-status')!;
  feedback.hidden = false;
  try {
    await navigator.clipboard.writeText(commands.textContent ?? '');
    feedback.textContent = 'Copied. Paste into a fresh PowerShell window and press Enter.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(commands);
    const selection = document.getSelection();
    selection?.removeAllRanges();
    selection?.addRange(range);
    feedback.textContent = 'The commands are selected. Press Ctrl+C to copy them.';
  }
});

document.getElementById('private-address')?.addEventListener('click', () => {
  baseUrlInput.value = 'http://127.0.0.1:11439';
  baseUrlInput.dispatchEvent(new Event('input', {bubbles: true}));
  const feedback = document.getElementById('private-setup-status')!;
  feedback.hidden = false;
  feedback.textContent = 'Private address selected. Choose Fetch models when Ollama is running.';
});
