// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { CURRENT_DATA_CONSENT_VERSION, DEFAULT_SETTINGS } from '../lib/settings/schema';
import { setupChromeMock } from './helpers/chrome-mock';

async function loadOptions(preconsented = false, version = CURRENT_DATA_CONSENT_VERSION) {
  const html = fs.readFileSync(path.resolve('entrypoints/options/index.html'), 'utf8');
  document.documentElement.innerHTML = html;
  const chromeMock = setupChromeMock();
  if (preconsented) {
    chromeMock.store.set('settings', {
      ...DEFAULT_SETTINGS,
      dataConsentVersion: version,
    });
  }
  const request = vi.fn(async () => true);
  (chrome as unknown as { permissions: { request: typeof request } }).permissions = { request };
  const sendMessage = vi.fn(async () => ({ ok: true }));
  chrome.runtime.sendMessage = sendMessage as typeof chrome.runtime.sendMessage;
  await import('../entrypoints/options/main');
  await vi.waitFor(() => {
    expect(document.getElementById('settings-form')?.getAttribute('aria-busy')).toBe('false');
  });
  return { ...chromeMock, request, sendMessage };
}

function submit(): void {
  document.getElementById('settings-form')?.dispatchEvent(
    new SubmitEvent('submit', { bubbles: true, cancelable: true }),
  );
}

describe('options privacy consent', () => {
  beforeEach(() => {
    vi.resetModules();
    document.documentElement.innerHTML = '';
  });

  it('preserves fresh non-form preferences when an older options tab saves',async()=>{
    const {store}=await loadOptions(true);
    store.set('settings',{...store.get('settings'),enabled:false,disabledSites:['private.example'],personalDictionary:['AppSec']});
    submit();await vi.waitFor(()=>expect(document.getElementById('save-result')?.textContent).toMatch(/offline dictionary and rules are ready/i));
    expect(store.get('settings')).toEqual(expect.objectContaining({enabled:false,disabledSites:['private.example'],personalDictionary:['AppSec']}));
    submit();await vi.waitFor(()=>expect(document.getElementById('save-result')?.textContent).toMatch(/offline dictionary and rules are ready/i));
    expect(store.get('settings').disabledSites).toEqual(['private.example']);
  });
  it('shows the complete disclosure prominently with an unchecked consent control', async () => {
    await loadOptions();

    const panel = document.getElementById('privacy-consent');
    const copy = panel?.textContent ?? '';
    const checkbox = document.getElementById('data-consent') as HTMLInputElement;

    expect(panel).not.toBeNull();
    expect(copy).toMatch(/form text|user-generated text/i);
    expect(copy).toMatch(/local AI/i);
    expect(copy).toMatch(/cloud features are off/i);
    expect(copy).toMatch(/Ollama on your computer/i);
    expect(copy).toMatch(/documents and settings.*locally|stored locally/i);
    expect(copy).toMatch(/no account/i);
    expect(copy).toMatch(/no telemetry/i);
    expect(copy).toMatch(/no ads/i);
    expect(copy).toMatch(/tab URL.*site exclusions/i);
    expect(copy).toMatch(/messages/i);
    expect(copy).toMatch(/pause checks/i);
    expect(copy).toMatch(/nearby text/i);
    expect(copy).toMatch(/does not encrypt/i);
    expect(document.getElementById('upgrade-backup')?.hidden).toBe(true);
    expect(checkbox.checked).toBe(false);
  });

  it('offers a manual backup to upgrading users while keeping checking gated', async () => {
    const { store, local, sendMessage } = await loadOptions(true, 1);
    expect(document.getElementById('upgrade-backup')?.hidden).toBe(false);
    expect(document.getElementById('privacy-consent-title')?.textContent).toMatch(/updated privacy/i);
    expect((document.getElementById('data-consent') as HTMLInputElement).checked).toBe(false);
    expect(local.get.mock.calls.every(([key]) => key === 'settings')).toBe(true);
    submit();
    await vi.waitFor(() => expect(document.getElementById('save-result')?.textContent).toMatch(/consent/i));
    expect(store.get('settings').dataConsentVersion).toBe(1);
    expect(sendMessage).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(document.getElementById('save-btn')?.hasAttribute('aria-disabled')).toBe(false));
    (document.getElementById('data-consent') as HTMLInputElement).checked = true;
    submit();
    await vi.waitFor(() => expect(store.get('settings').dataConsentVersion).toBe(CURRENT_DATA_CONSENT_VERSION));
    expect(document.getElementById('upgrade-backup')?.hidden).toBe(true);
  });

  it('does not save, request provider access or test while consent is unchecked', async () => {
    const { local, request, sendMessage } = await loadOptions();

    submit();

    await vi.waitFor(() => {
      expect(document.getElementById('save-result')?.textContent).toMatch(/privacy|consent|agree/i);
    });
    expect(local.set).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
    expect(sendMessage).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(document.getElementById('data-consent'));
  });

  it('persists the current disclosure version only after explicit acceptance', async () => {
    const { store, sendMessage } = await loadOptions();
    const checkbox = document.getElementById('data-consent') as HTMLInputElement;
    checkbox.checked = true;
    checkbox.dispatchEvent(new Event('change', { bubbles: true }));

    submit();

    await vi.waitFor(() => {
      expect(document.getElementById('save-result')?.textContent).toMatch(/offline dictionary and rules are ready/i);
    });
    expect(store.get('settings')).toEqual(expect.objectContaining({
      dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,
    }));
    expect(sendMessage).not.toHaveBeenCalledWith({ t: 'testConnection' });
  });

  it('shows an already accepted disclosure as completed on later visits', async () => {
    await loadOptions(true);
    const checkbox = document.getElementById('data-consent') as HTMLInputElement;

    expect(checkbox.checked).toBe(true);
    expect(checkbox.disabled).toBe(true);
    expect(document.getElementById('privacy-consent')?.getAttribute('data-state')).toBe('accepted');
  });
});
