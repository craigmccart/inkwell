import { defineConfig } from 'wxt';

export default defineConfig({
  manifest: {
    name: 'Inkwell – Offline English Proofreader',
    short_name: 'Inkwell',
    description:
      'Check English spelling and grammar offline as you type. Review longer drafts in My Inkwell or add local AI with Ollama.',
    // PDF export uses Chromium's page margin boxes for a footer on every page.
    minimum_chrome_version: '131',
    // unlimitedStorage lifts chrome.storage.local off its 10 MB cap, which an
    // imported PDF can exhaust on its own. It shows no extra install warning.
    permissions: ['storage', 'unlimitedStorage', 'activeTab'],
    host_permissions: [
      // Chrome match patterns ignore ports, so this covers local Ollama servers
      'http://localhost/*',
      'http://127.0.0.1/*',
    ],
  },
});
