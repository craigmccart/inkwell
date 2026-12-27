// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { setupChromeMock } from './helpers/chrome-mock';
import {
  CURRENT_DATA_CONSENT_VERSION,
  DEFAULT_BASE_URLS,
  DEFAULT_SETTINGS,
  type Settings,
} from '../lib/settings/schema';

async function loadOptions(permissionGranted: boolean, initialSettings?: Settings) {
  const html = fs.readFileSync(path.resolve('entrypoints/options/index.html'), 'utf8');
  document.documentElement.innerHTML = html;
  const chromeMock = setupChromeMock();
  if (initialSettings) chromeMock.store.set('settings', initialSettings);
  const request = vi.fn(async () => permissionGranted);
  (chrome as unknown as { permissions: { request: typeof request } }).permissions = { request };
  chrome.runtime.sendMessage = vi.fn(async (message: unknown) =>
    (message as { t?: string })?.t === 'testConnection'
      ? { ok: true }
      : { ok: true, models: [] },
  ) as typeof chrome.runtime.sendMessage;
  await import('../entrypoints/options/main');
  await vi.waitFor(() => expect(document.getElementById('settings-form')?.getAttribute('aria-busy')).toBe('false'));
  const consent = document.getElementById('data-consent') as HTMLInputElement;
  (document.getElementById('checking-mode') as HTMLSelectElement).value = 'ai-assisted';
  consent.checked = true;
  consent.dispatchEvent(new Event('change', { bubbles: true }));
  return { ...chromeMock, request };
}

function submit(): void {
  document.getElementById('settings-form')?.dispatchEvent(
    new SubmitEvent('submit', { bubbles: true, cancelable: true }),
  );
}

describe('options endpoint security', () => {
  beforeEach(() => {
    vi.resetModules();
    document.documentElement.innerHTML = '';
  });
  it('blocks plaintext remote model servers before requesting permission or saving', async () => {
    const { local, request } = await loadOptions(true);
    (document.getElementById('base-url') as HTMLInputElement).value = 'http://192.168.1.20:1234';

    submit();
    await vi.waitFor(() => {
      expect(document.getElementById('save-result')?.textContent).toMatch(/this computer/i);
    });
    expect(request).not.toHaveBeenCalled();
    expect(local.set).not.toHaveBeenCalled();
  });

  it('offers every fetched model in a select and persists a choice without typing', async () => {
    const { store } = await loadOptions(true);
    chrome.runtime.sendMessage = vi.fn(async (message: {t:string}) => message.t === 'listModels'
      ? {ok:true,models:['alpha:latest','beta:small','gamma:large','delta:instruct','epsilon:latest']}
      : {ok:true}) as unknown as typeof chrome.runtime.sendMessage;
    document.getElementById('fetch-models')!.click();
    await vi.waitFor(() => expect(document.querySelectorAll('#model-list option[data-available-model]')).toHaveLength(5));
    expect(store.get('settings')).toBeUndefined();
    const chooser = document.getElementById('model-list') as HTMLSelectElement;
    expect(chooser.tagName).toBe('SELECT');
    chooser.value='beta:small'; chooser.dispatchEvent(new Event('change'));
    submit();
    await vi.waitFor(() => expect(store.get('settings')?.provider.model).toBe('beta:small'));
  });

  it('discards model lists arriving after a provider change', async () => {
    await loadOptions(true);
    let finish!: (value:unknown) => void;
    const request = vi.fn(() => new Promise(resolve => {finish=resolve;}));
    chrome.runtime.sendMessage=request as typeof chrome.runtime.sendMessage;
    document.getElementById('fetch-models')!.click();
    await vi.waitFor(() => expect(request).toHaveBeenCalled());
    const provider=document.getElementById('base-url') as HTMLInputElement;
    provider.value='http://localhost:11439';provider.dispatchEvent(new Event('input'));
    finish({ok:true,models:['old-server-model']});
    await vi.waitFor(() => expect((document.getElementById('fetch-models') as HTMLButtonElement).disabled).toBe(false));
    expect(document.querySelectorAll('#model-list option[data-available-model]')).toHaveLength(0);
    expect(document.getElementById('models-hint')!.hidden).toBe(true);
  });

});
