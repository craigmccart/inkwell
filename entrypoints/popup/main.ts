import '../../brand-theme.css';
import './style.css';
import { blottySvg, type BlottyMood } from '../../lib/ui/blotty';
import { sendTyped } from '../../lib/messaging/typed';
import {
  CURRENT_DATA_CONSENT_VERSION,
  PROVIDER_LABELS,
  type Settings,
} from '../../lib/settings/schema';
import { canonicaliseSiteHost, siteHostListIncludes } from '../../lib/settings/sites';
import { loadSettings, saveSettings } from '../../lib/settings/store';

const blottyEl = document.getElementById('blotty')!;
const toggleGlobal = document.getElementById('toggle-global') as HTMLInputElement;
const siteRow = document.getElementById('site-row') as HTMLLabelElement;
const siteHost = document.getElementById('site-host')!;
const toggleSite = document.getElementById('toggle-site') as HTMLInputElement;
const statusDot = document.getElementById('status-dot')!;
const providerLine = document.getElementById('provider-line')!;
const testBtn = document.getElementById('test-btn') as HTMLButtonElement;
const statusHint = document.getElementById('status-hint')!;
const issueLine = document.getElementById('issue-line')!;
const openWorkspace = document.getElementById('open-workspace') as HTMLButtonElement;
const openSettings = document.getElementById('open-settings') as HTMLButtonElement;
const quickStrictness = document.getElementById('quick-strictness') as HTMLSelectElement;
const quickDialect = document.getElementById('quick-dialect') as HTMLSelectElement;
const quickCategories = document.querySelectorAll<HTMLInputElement>('[data-category]');

let currentHost: string | null = null;
let lastTestFailed = false;
let currentSettings: Settings | null = null;
let myInkwellTabId: number | null = null;

function setMood(mood: BlottyMood): void {
  blottyEl.innerHTML = blottySvg(mood, 44); // static SVG, no user data
}

function refreshMood(enabled: boolean): void {
  setMood(!enabled ? 'asleep' : lastTestFailed ? 'dizzy' : 'happy');
}

async function init(): Promise<void> {
  // Toolbar popups have no tab. Their root needs an intrinsic size before
  // Chrome can size the action window; ordinary tabs remain responsive.
  if (!(await chrome.tabs.getCurrent())) {
    document.documentElement.classList.add('toolbar-popup');
  }
  const [settings, tabs] = await Promise.all([
    loadSettings(),
    chrome.tabs.query({ active: true, currentWindow: true }).catch(() => []),
  ]);
  currentSettings = settings;
  const consented = settings.dataConsentVersion >= CURRENT_DATA_CONSENT_VERSION;
  const tab = tabs[0];
  try {
    // Chrome may omit even our own page's URL from tabs.query. Extension
    // contexts identify our pages without requesting access to browsing history.
    const contexts = tab?.id != null
      ? await chrome.runtime.getContexts({ tabIds: [tab.id], contextTypes: ['TAB' as chrome.runtime.ContextType] }).catch(() => [])
      : [];
    const currentUrl = new URL(contexts.find(context => context.frameId === 0)?.documentUrl ?? tab?.url ?? '');
    const editorUrl = new URL(chrome.runtime.getURL('dashboard.html'));
    // Compare the complete extension host and page, never a title or loose suffix.
    if (tab?.id != null && currentUrl.protocol === editorUrl.protocol && currentUrl.host === editorUrl.host && currentUrl.pathname === editorUrl.pathname) {
      myInkwellTabId = tab.id;
      document.querySelector('.popup')?.classList.add('popup-in-editor');
      document.getElementById('page-controls')!.hidden = true;
      document.getElementById('editor-notice')!.hidden = false;
      document.querySelector('.popup-content')?.setAttribute('aria-label', 'My Inkwell');
      openWorkspace.title = 'Return to your open My Inkwell tab';
      if (!consented) {
        document.getElementById('editor-notice-title')!.textContent = 'Make yourself at home.';
        document.getElementById('editor-notice-copy')!.textContent = 'Finish the privacy setup in Settings before opening your documents.';
        document.querySelector<HTMLElement>('.editor-notice-detail')!.hidden = true;
      } else if (!settings.enabled) {
        document.getElementById('editor-notice-copy')!.textContent = 'You’re already in My Inkwell. Writing checks are currently paused. Turn them back on in Settings when you’re ready.';
        document.querySelector<HTMLElement>('.editor-notice-detail')!.hidden = true;
      }
      return;
    }
  } catch { /* A restricted or unavailable tab keeps the standard popup. */ }
  toggleGlobal.checked = settings.enabled && consented;
  quickStrictness.value = settings.strictness;
  quickDialect.value = settings.dialect;
  quickCategories.forEach((input) => {
    input.checked = settings.categories[input.dataset.category as keyof typeof settings.categories];
  });
  const offline = settings.checkingMode === 'offline';
  providerLine.textContent = offline ? 'Offline dictionary and rules' : `${PROVIDER_LABELS[settings.provider.kind]} / ${settings.provider.model}`;
  testBtn.hidden = offline;
  if (offline) {
    statusHint.textContent = consented ? 'Offline ready. No model connection needed.' : 'Offline checking is ready after privacy setup.';
    statusHint.hidden = false; statusDot.dataset.state = consented ? 'ok' : 'idle';
  }
  if (!offline && consented) {
    statusHint.textContent = 'Select text and press Alt+Shift+R for rewrites.';
    statusHint.hidden = false;
  }
  const pause = document.getElementById('pause-checks') as HTMLButtonElement;
  pause.hidden = !settings.enabled || !consented;
  pause.textContent = settings.pauseUntil > Date.now() ? 'Resume checking' : 'Pause for 15 minutes';
  pause.onclick = async () => {
    await updateQuickSettings(fresh => {
      fresh.pauseUntil = fresh.pauseUntil > Date.now() ? 0 : Date.now() + 900_000;
    });
    window.close();
  };
  refreshMood(settings.enabled);

  const state = await sendTyped({ t: 'getTabState' }).catch(() => null);
  const activeHost = canonicaliseSiteHost(state?.host ?? '');
  if (state && activeHost) {
    currentHost = activeHost;
    siteHost.textContent = activeHost;
    toggleSite.checked = !state.siteDisabled;
    siteRow.hidden = false;
  }
  if (!consented) {
    issueLine.textContent = 'Finish the privacy setup before Inkwell checks any writing.';
    issueLine.hidden = false;
  } else if (settings.pauseUntil > Date.now()) {
    issueLine.hidden = false; issueLine.textContent = 'Paused until ' + new Date(settings.pauseUntil).toLocaleTimeString('en-GB', {hour:'2-digit',minute:'2-digit'});
  } else if (state && settings.enabled && !activeHost) {
    issueLine.hidden = false;
    issueLine.textContent = 'Use a writing field on a web page or open My Inkwell.';
  } else if (state?.siteDisabled && settings.enabled) {
    issueLine.hidden = false;
    issueLine.textContent = 'Checking is off for this site.';
  } else if (state && settings.enabled) {
    if (state.checkPhase === 'error') {
      issueLine.textContent = 'Checker unavailable on this page. Open settings to reconnect.';
    } else if (state.checkPhase === 'checking') {
      issueLine.textContent = 'Checking this page…';
    } else if (state.checkPhase === 'partial') {
      issueLine.textContent = state.issueCount > 0
        ? `${state.issueCount} suggestion${state.issueCount === 1 ? '' : 's'}, but part of the check could not be verified`
        : 'Check incomplete. Some writing could not be verified.';
    } else if (state.checkPhase === 'checked') {
      issueLine.textContent = state.issueCount > 0
        ? `${state.issueCount} suggestion${state.issueCount === 1 ? '' : 's'} on this page`
        : 'No suggestions on this page right now';
    } else {
      issueLine.textContent = 'Start typing, then click a marked word or press Alt+Shift+G.';
    }
    if (state.checkHint) issueLine.textContent += ` ${state.checkHint}`;
    issueLine.hidden = false;
  }
}

let settingsWriteQueue: Promise<void> = Promise.resolve();
async function updateQuickSettings(mutator: (settings: Settings) => void | Promise<void>): Promise<void> {
  const write = settingsWriteQueue.then(async () => {
    const settings = await loadSettings();
    await mutator(settings);
    await saveSettings(settings);
    currentSettings = settings;
  });
  settingsWriteQueue = write.catch(() => undefined);
  await write;
}

toggleGlobal.addEventListener('change', () => {
  const checked = toggleGlobal.checked;
  void updateQuickSettings(async (settings) => {
    if (checked && settings.dataConsentVersion < CURRENT_DATA_CONSENT_VERSION) {
      toggleGlobal.checked = false; await chrome.runtime.openOptionsPage(); return;
    }
    settings.enabled = checked; refreshMood(settings.enabled);
  });
});

toggleSite.addEventListener('change', () => {
  if (!currentHost) return;
  const host = canonicaliseSiteHost(currentHost); const checked = toggleSite.checked;
  void updateQuickSettings((settings) => {
    const disabled = new Set(settings.disabledSites.map(canonicaliseSiteHost).filter(Boolean));
    if (checked) disabled.delete(host); else disabled.add(host);
    settings.disabledSites = [...disabled];
  });
});


quickCategories.forEach((input) => {
  input.addEventListener('change', () => {
    void (async () => {
      await updateQuickSettings((settings) => {
        const category = input.dataset.category as keyof typeof settings.categories;
        settings.categories[category] = input.checked;
      });
    })();
  });
});

quickStrictness.addEventListener('change', () => {
  void (async () => {
    await updateQuickSettings((settings) => {
      settings.strictness = quickStrictness.value as typeof settings.strictness;
    });
  })();
});

quickDialect.addEventListener('change', () => {
  void (async () => {
    await updateQuickSettings((settings) => {
      settings.dialect = quickDialect.value as typeof settings.dialect;
    });
  })();
});

testBtn.addEventListener('click', () => {
  void (async () => {
    if ((await loadSettings()).checkingMode === 'offline') return;
    testBtn.disabled = true;
    testBtn.textContent = 'Testing…';
    statusDot.dataset.state = 'busy';
    statusHint.hidden = true;
    const result = await sendTyped({ t: 'testConnection' }).catch(() => ({
      ok: false as const,
      code: 'network' as const,
      hint: 'Could not reach the background service. Try reopening the popup.',
    }));
    testBtn.disabled = false;
    testBtn.textContent = 'Test';
    lastTestFailed = !result.ok;
    statusDot.dataset.state = result.ok ? 'ok' : 'error';
    if (result.ok) {
      statusHint.textContent = 'Connected and ready.';
      statusHint.setAttribute('data-ok', 'true');
    } else {
      statusHint.textContent = result.hint;
      statusHint.removeAttribute('data-ok');
    }
    statusHint.hidden = false;
    refreshMood(toggleGlobal.checked);
  })();
});

openSettings.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage();
  window.close();
});

openWorkspace.addEventListener('click', () => {
  void (async () => {
    if (myInkwellTabId !== null) {
      try { await chrome.tabs.update(myInkwellTabId, { active: true }); }
      catch { await chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') }); }
    } else {
      await chrome.tabs.create({ url: chrome.runtime.getURL('dashboard.html') });
    }
    window.close();
  })();
});

void init();
