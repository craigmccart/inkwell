// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import path from 'path';
import { setupChromeMock } from './helpers/chrome-mock';
import { CURRENT_DATA_CONSENT_VERSION, DEFAULT_SETTINGS } from '../lib/settings/schema';

const chromeMock = setupChromeMock();

describe('popup workspace navigation', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    chromeMock.store.clear();
    const htmlPath = path.resolve(__dirname, '../entrypoints/popup/index.html');
    document.body.innerHTML = fs.readFileSync(htmlPath, 'utf8').replace(/<script.*<\/script>/g, '');
  });

  it('opens the workspace when the primary popup action is clicked', async () => {
    await import('../entrypoints/popup/main');

    const workspaceButton = document.getElementById('open-workspace') as HTMLButtonElement | null;
    expect(workspaceButton).not.toBeNull();

    workspaceButton?.click();

    expect(chromeMock).toBeDefined();
    expect(chrome.tabs.create).toHaveBeenCalledWith({
      url: chrome.runtime.getURL('dashboard.html'),
    });
  });

  it('recognises its own document editor and reuses that tab', async () => {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION } });
    vi.mocked(chrome.tabs.query).mockResolvedValueOnce([{ id: 42, url: chrome.runtime.getURL('dashboard.html') + '?source=bookmark' }] as chrome.tabs.Tab[]);
    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('editor-notice')?.hidden).toBe(false));
    expect(document.getElementById('page-controls')?.hidden).toBe(true);
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    document.getElementById('open-workspace')?.click();
    await vi.waitFor(() => expect(chrome.tabs.update).toHaveBeenCalledWith(42, { active: true }));
    expect(chrome.tabs.create).not.toHaveBeenCalled();
  });

  it.each([
    'chrome-extension://another-extension/dashboard.html',
    'https://example.com/dashboard.html',
    'chrome-extension://mock-extension-id/options.html',
    'chrome-extension://mock-extension-id/dashboard.html.evil',
  ])('keeps ordinary controls for a different page: %s', async url => {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION } });
    vi.mocked(chrome.tabs.query).mockResolvedValueOnce([{ id: 42, url }] as chrome.tabs.Tab[]);
    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(chrome.runtime.sendMessage).toHaveBeenCalled());
    expect(document.getElementById('editor-notice')?.hidden).toBe(true);
    expect(document.getElementById('page-controls')?.hidden).toBe(false);
  });

  it('keeps paused checking clear in the editor popup', async () => {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, enabled: false, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION } });
    vi.mocked(chrome.tabs.query).mockResolvedValueOnce([{ id: 42, url: chrome.runtime.getURL('dashboard.html') }] as chrome.tabs.Tab[]);
    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('editor-notice')?.hidden).toBe(false));
    expect(document.getElementById('editor-notice-copy')?.textContent).toContain('paused');
  });

  it('persists a quick spelling toggle and dialect choice', async () => {
    await import('../entrypoints/popup/main');
    await Promise.resolve();

    const spelling = document.getElementById('quick-cat-spelling') as HTMLInputElement | null;
    const dialect = document.getElementById('quick-dialect') as HTMLSelectElement | null;
    expect(spelling).not.toBeNull();
    expect(dialect).not.toBeNull();

    if (spelling) {
      spelling.checked = false;
      spelling.dispatchEvent(new Event('change'));
    }
    if (dialect) {
      dialect.value = 'en-US';
      dialect.dispatchEvent(new Event('change'));
    }
    await Promise.resolve();
    await Promise.resolve();

    await vi.waitFor(async () => {
      const savedSettings = (await chrome.storage.local.get('settings')).settings;
      expect(savedSettings?.categories.spelling).toBe(false);
      expect(savedSettings?.dialect).toBe('en-US');
    });
  });

  it('does not describe a failed page check as clean writing', async () => {
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION },
    });
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      enabled: true,
      host: 'example.test',
      siteDisabled: false,
      issueCount: 0,
      checkPhase: 'error',
      checkHint: 'Could not reach the local model.',
    });

    await import('../entrypoints/popup/main');
    await vi.waitFor(() => {
      expect(document.getElementById('issue-line')?.hidden).toBe(false);
    });

    expect(document.getElementById('issue-line')?.textContent).toContain('Checker unavailable');
    expect(document.getElementById('issue-line')?.textContent).not.toContain('No suggestions');
  });

  it.each([0, 1])('keeps the active tab private until the current disclosure is accepted (consent v%s)', async dataConsentVersion => {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, dataConsentVersion } });
    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('issue-line')?.hidden).toBe(false));

    expect(document.getElementById('issue-line')?.textContent).toContain('privacy setup');
    expect((document.getElementById('toggle-global') as HTMLInputElement).checked).toBe(false);
    expect(chrome.tabs.query).not.toHaveBeenCalled();
    expect(chrome.runtime.getContexts).not.toHaveBeenCalled();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalled();
    expect(document.getElementById('site-row')?.hidden).toBe(true);
  });

  it('pauses checks temporarily without overriding blocked sites', async () => {
    await chrome.storage.local.set({settings:{...DEFAULT_SETTINGS,dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,disabledSites:['private.test']}});
    vi.spyOn(window, 'close').mockImplementation(() => {});
    await import('../entrypoints/popup/main');
    const pause = document.getElementById('pause-checks')!;
    await vi.waitFor(() => expect(pause.onclick).toBeTruthy());
    pause.click();
    await vi.waitFor(() => expect(chromeMock.store.get('settings').pauseUntil).toBeGreaterThan(Date.now()));
    expect(chromeMock.store.get('settings').disabledSites).toEqual(['private.test']);
    expect(document.getElementById('toggle-cloud')).toBeNull();
  });

  it('shows offline readiness and never offers or performs a connection test', async () => {
    await chrome.storage.local.set({ settings: { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION } });
    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('provider-line')?.textContent).toBe('Offline dictionary and rules'));
    expect(document.getElementById('test-btn')?.hidden).toBe(true);
    expect(document.getElementById('status-hint')?.textContent).toContain('Offline ready');
    document.getElementById('test-btn')?.click(); await Promise.resolve();
    expect(chrome.runtime.sendMessage).not.toHaveBeenCalledWith({ t: 'testConnection' });
    expect(document.getElementById('status-dot')?.dataset.state).toBe('ok');
  });

  it('shows a dotted active-tab hostname in canonical form', async () => {
    await chrome.storage.local.set({
      settings: { ...DEFAULT_SETTINGS, dataConsentVersion: CURRENT_DATA_CONSENT_VERSION },
    });
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      enabled: true,
      host: 'Writer.Example.',
      siteDisabled: false,
      issueCount: 0,
      checkPhase: 'idle',
    });

    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('site-row')?.hidden).toBe(false));

    expect(document.getElementById('site-host')?.textContent).toBe('writer.example');
  });

  it('removes an equivalent stored block entry when the dotted site is enabled', async () => {
    await chrome.storage.local.set({
      settings: {
        ...DEFAULT_SETTINGS,
        dataConsentVersion: CURRENT_DATA_CONSENT_VERSION,
        disabledSites: ['WRITER.EXAMPLE.'],
      },
    });
    (chrome.runtime.sendMessage as ReturnType<typeof vi.fn>).mockResolvedValueOnce({
      enabled: true,
      host: 'Writer.Example.',
      siteDisabled: true,
      issueCount: 0,
      checkPhase: 'idle',
    });

    await import('../entrypoints/popup/main');
    await vi.waitFor(() => expect(document.getElementById('site-row')?.hidden).toBe(false));
    const toggle = document.getElementById('toggle-site') as HTMLInputElement;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change'));

    await vi.waitFor(async () => {
      const saved = (await chrome.storage.local.get('settings')).settings;
      expect(saved.disabledSites).toEqual([]);
    });
  });
});
