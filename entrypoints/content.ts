import { startWritingAssistance } from '../lib/content/writingAssistance';
import { startWatcher, type WatcherHandle } from '../lib/content/editableWatcher';
import { PortClient } from '../lib/content/portClient';
import type { FieldEnv } from '../lib/content/fieldController';
import type { ContentBroadcast, FrameCheckState } from '../lib/messaging/protocol';
import { sendTyped } from '../lib/messaging/typed';
import {
  CURRENT_DATA_CONSENT_VERSION,
  DEFAULT_SETTINGS,
  type Settings,
} from '../lib/settings/schema';
import { siteHostListIncludes } from '../lib/settings/sites';

export default defineContentScript({
  // Local files and browser pages are not supported editing surfaces.
  matches: ['http://*/*', 'https://*/*'],
  allFrames: true,
  matchAboutBlank: true,
  matchOriginAsFallback: true,
  runAt: 'document_idle',
  main() {
    let settings: Settings = DEFAULT_SETTINGS;
    let siteHost: string | null = null;
    let watcher: WatcherHandle | null = null;
    let stateSequence = 0;
    let stopAssistance: (() => void) | null = null;
    const port = new PortClient();

    const reportState = (state: Omit<FrameCheckState, 'sequence'>): void => {
      void sendTyped({
        t: 'reportFrameState',
        state: { ...state, sequence: ++stateSequence },
      }).catch(() => {
        // The service worker may be restarting. The next state supersedes this.
      });
    };

    const env: FieldEnv = {
      getSettings: () => settings,
      port,
      // Phase-aware reports below carry the count as well. Keep this narrow
      // hook for controller tests and older callers without duplicating IPC.
      reportCount: () => undefined,
      reportStatus: reportState,
      addToDictionary: (word) => {
        void sendTyped({ t: 'addPersonalDictionaryWord', word }).catch(() => {
          console.warn('[Inkwell] Could not save the personal dictionary word.');
        });
      },
    };

    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    const evaluate = (): void => {
      clearTimeout(resumeTimer);
      const remaining = settings.pauseUntil - Date.now();
      if (remaining > 0) resumeTimer = setTimeout(evaluate, Math.min(remaining, 900_000));
      const host = siteHost;
      const on =
        !(remaining > 0) && settings.enabled &&
        settings.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION &&
        host !== null &&
        !siteHostListIncludes(settings.disabledSites, host);
      const assistOn = on && settings.checkingMode === 'ai-assisted';
      if (assistOn && !stopAssistance) stopAssistance = startWritingAssistance();
      if (!assistOn && stopAssistance) { stopAssistance(); stopAssistance = null; }
      if (on && !watcher) {
        watcher = startWatcher(env);
      } else if (!on && watcher) {
        watcher.stop();
        watcher = null;
        reportState({ phase: 'idle', count: 0 });
      }
    };

    let revision = 0;
    const refreshSite = async (): Promise<void> => {
      const requestedAt = revision;
      try {
        const response = await sendTyped({ t: 'getContentSettings' });
        if (revision !== requestedAt) return;
        if (!response?.settings) throw new Error('Missing content settings');
        settings = response.settings;
        siteHost = response.siteHost;
        evaluate();
      } catch {
        if (revision !== requestedAt) return;
        // Fail closed if the trusted settings boundary is unavailable. Running
        // with defaults could silently enable checking on a disabled site.
        reportState({
          phase: 'error',
          count: 0,
          code: 'network',
          hint: 'Inkwell could not load its settings. Reload the page and try again.',
        });
      }
    };

    chrome.runtime.onMessage.addListener((message: ContentBroadcast) => {
      if (message?.t !== 'contentSettingsChanged') return;
      ++revision;
      stopAssistance?.(); stopAssistance = null;
      settings = message.settings;
      const consented = settings.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION;
      if (!consented) siteHost = null;
      const active = watcher;
      evaluate();
      if (watcher && watcher === active) watcher.settingsChanged();
      // Tabs loaded before setup have no hostname. Resolve it only after
      // opt-in, using the background's trusted top-level tab even in frames.
      if (consented && siteHost === null) void refreshSite();
    });

    void refreshSite();
  },
});
