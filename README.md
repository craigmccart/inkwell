# Inkwell

A private English proofreader for Chrome and Edge. The 0.3.0 beta candidate combines a browser extension, a document editor called **My Inkwell** and a small web demo. It works offline by default. Contextual review and rewriting use an optional local Ollama model.

[Security case study](site/security.html) · [Test results and limitations](docs/VALIDATION.md) · [Privacy](PRIVACY.md) · [Build and test](TEST_INFRA.md)

![Inkwell showing a selected spelling correction and a grammar suggestion](docs/store-assets/screenshot-writing-workspace-1280x800.png)

## Try the demo

Use Node.js 22.13 or newer and npm 10 or newer. From this checkout run the following commands.

```sh
npm ci
npm run build:site
```

Open `.output/site/index.html` directly. Try accepting the first correction, dismissing the next and undoing a change. Replace the example with your own words. The demo uses the extension’s UK dictionary and rules. It makes no model requests and saves no drafts.

## Install the extension

1. Run `npm run build` for Chrome or `npm run build:edge` for Edge. Alternatively extract the matching candidate ZIP into a folder you intend to keep.
2. Open `chrome://extensions` or `edge://extensions`, switch on Developer mode and choose **Load unpacked**. Select `.output/chrome-mv3`, `.output/edge-mv3` or the extracted folder containing `manifest.json`.
3. Read the privacy notice, leave checking offline, tick the box and save. Refresh tabs that were already open.
4. Type “We should of left earlier.” in a text area. Pause, then click the underline. Try **Accept** and Ctrl+Z. The toolbar popup can pause checking for 15 minutes or disable it for a site.

In **My Inkwell**, start a draft or import TXT, Markdown, DOCX or PDF text. Follow the underlines or review suggestions in the side panel. The editor supports formatting, document recovery and local backups. Complex layouts and scanned PDFs may need manual work. Export a backup before changing installations. Removing an extension can erase its data.

Upgrades remove saved cloud credentials from extension storage and move unsupported provider configurations to offline checking. Any old keys remain valid with their issuers until revoked.

## Add local AI

Install [Ollama](https://ollama.com/) and run `ollama pull qwen2.5:7b-instruct` once. The download is about 4.7 GB. The model is separate from the extension.

In extension Settings, choose AI-assisted checking. Expand the Windows instructions under **Optional AI setup**. Run the displayed commands together in a fresh PowerShell window. They start a separate session on port 11439 with cloud features disabled and the exact origin of your installed extension allowed. Keep that window open while writing. Choose **Use private address**, then **Fetch models**, select Qwen and click **Save & test**. Moving an unpacked extension can change its ID. Use the origin displayed by the current installation.

In AI mode, automatic checks can pass text to Ollama after a pause. Select a passage and press Alt+Shift+R for writing tools, or choose **Rewrite** in the editor. Applying a change always takes a separate action. If the model is unavailable, offline spelling and rules still work. Rewriting and tone estimates require a working local model.

## Scope

Desktop Chromium browsers from version 131 are the build target. Automated fixtures include nested email composers and Lexical-style editors. Signed-in Gmail and Facebook checks remain open. Review every suggested change, especially names, technical terms and dialect choices.

This branch is a review candidate. It does not publish a website, store listing or release automatically. See the [release checklist](docs/RELEASE_CHECKLIST.md).

[MIT licence](LICENSE) · [Bundled notices](public/THIRD_PARTY_NOTICES.txt) · [Report a security issue](SECURITY.md)
