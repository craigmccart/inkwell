# Inkwell

Inkwell checks English spelling and grammar in Chrome and Edge. Pause after typing, click an underline and choose whether to apply the suggestion. For longer drafts, open the built-in editor, **My Inkwell**.

**The 0.3.0 beta works offline by default.** No account or API key is needed. Optional contextual checks and rewriting run on your computer through Ollama.

[Install the extension](#install-the-extension) · [Try the demo](#try-the-demo) · [Beta notes](docs/RELEASE_NOTES.md) · [Privacy](PRIVACY.md) · [Test results and limitations](docs/VALIDATION.md)

![Inkwell showing a selected spelling correction and a grammar suggestion](docs/store-assets/screenshot-writing-workspace-1280x800.png)

## Install the extension

Use desktop Chrome or Edge. Inkwell loads as an unpacked extension in Developer mode. If you already have Inkwell, [back up your drafts before updating](#updating-inkwell).

**If you have a beta ZIP**, extract `inkwell-0.3.0-chrome-beta.zip` or `inkwell-0.3.0-edge-beta.zip` into a folder you intend to keep. You can [verify its SHA-256 checksum](docs/VALIDATION.md#beta-zip-sha-256-checksums). The source archive GitHub generates needs a build first.

**To build from source**, use Node.js 22.13 or newer and npm 10 or newer. Download the [0.3.0 source snapshot](https://github.com/craigmccart/inkwell/archive/11bd61ccb9b626e0c5a9bfe3926685667dfeef3a.zip) or use this checkout. Run the following commands from the extracted project folder.

```sh
npm ci
npm run build
```

Chrome uses `.output/chrome-mv3`. For Edge, run `npm run build:edge` in place of `npm run build` and use `.output/edge-mv3`.

1. Open `chrome://extensions` or `edge://extensions`. Switch on **Developer mode** and choose **Load unpacked**. Select the extracted extension or build folder containing `manifest.json`.
2. Read the privacy notice, leave checking offline, tick the box and choose **Save settings**. Refresh any tabs that were already open.
3. Type “We should of left earlier.” in a text area. Pause, then click the marked word or press **Alt+Shift+G**. Choose **Apply** and try **Ctrl+Z**. Press **Escape** to close a card without changing the text.

Use the toolbar popup to pause checking for 15 minutes or disable it on one site. If two assistants underline the same text, pause one of them for that site. The built-in demo runs its own checker.

## Try the demo

To try the checker without installing the extension, use the same Node.js and npm versions. From the project folder run the following commands.

```sh
npm ci
npm run build:site
```

Open `.output/site/index.html` directly. Try accepting the first correction, dismissing the next and undoing a change. Replace the example with your own words. The demo uses the extension’s UK dictionary and rules. It makes no model requests and saves no drafts.

## My Inkwell

Start a draft or import TXT, Markdown, DOCX or PDF text. Follow the underlines or review suggestions in the side panel. The editor supports formatting, document recovery and local backups. Complex layouts and scanned PDFs may need manual work.

## Updating Inkwell

Export your drafts before updating. In 0.3.0, **My Inkwell → Settings → Backup and recovery → Download backup** saves up to 50 MiB. If you have an earlier version or exceed the limit, export each document individually. Check that your files open before proceeding.

Replace the extension files in the same folder and choose **Reload** on the extensions page. Moving the folder can change the extension ID. Removing the extension can erase its data.

Upgrades remove saved cloud credentials from extension storage and move unsupported provider configurations to offline checking. Any old keys remain valid with their issuers until revoked.

## Add local AI

Install [Ollama](https://ollama.com/) and run `ollama pull qwen2.5:7b-instruct` once. The download is about 4.7 GB. The model is separate from the extension.

1. In extension Settings, choose **AI-assisted** checking. Expand the Windows instructions under **Optional AI setup**.
2. Read the commands, choose **Copy commands** and run them together in a fresh PowerShell window. They start a separate session on port 11439 with cloud features disabled and the exact origin of this installation allowed. Moving an unpacked extension can change its ID.
3. Choose **Use private address**, then **Fetch models**. Select Qwen and click **Save & test**. Leave the PowerShell window open while writing. Close it to end the private session.

In AI mode, automatic checks can pass text to Ollama after a pause. Select a passage and press Alt+Shift+R for writing tools, or choose **Rewrite** in the editor. Applying a change always takes a separate action. If the model is unavailable, offline spelling and rules still work. Rewriting and tone estimates require a working local model.

## Scope

Desktop Chrome and Edge from version 131 are the build target. Automated tests exercise nested email composers and a real Lexical editor with formatting and undo. Signed-in Gmail, Facebook and human screen-reader checks remain open. Review every suggested change, especially names, technical terms and dialect choices.

## Contributing

To [report a problem](https://github.com/craigmccart/inkwell/issues), include the browser and extension versions, what you expected and a made-up example that reproduces it. Please leave out personal drafts and credentials. For code changes, include a regression test and follow the [build and test guide](TEST_INFRA.md). A proofreading rule should cover both a mistake and a similar sentence that should stay unchanged.

[MIT licence](LICENSE) · [Bundled notices](public/THIRD_PARTY_NOTICES.txt) · [Report a security issue](SECURITY.md)
