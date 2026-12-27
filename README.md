# Inkwell

Inkwell checks English spelling and grammar in Chrome and Edge. Pause after typing, click an underline and choose whether to apply the suggestion. For longer drafts, open the built-in editor, **My Inkwell**.

**The 0.3.2 beta works offline by default.** No account or API key is needed. Optional contextual checks and rewriting run on your computer through Ollama.

**[Try the live demo](https://craigmccart.github.io/inkwell/#try)** · **[Get the beta on GitHub Releases](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2)** · [Installation guide](#install-the-extension)

[Release notes](docs/RELEASE_NOTES.md) · [Privacy](PRIVACY.md) · [Test results and limitations](docs/VALIDATION.md)

![Inkwell showing a selected spelling correction and a grammar suggestion](docs/store-assets/screenshot-writing-workspace-1280x800.png)

## Install the extension

Use desktop Chrome or Edge 131 or newer. This beta uses Developer mode. Already using Inkwell? [Back up your drafts before updating](#updating-inkwell).

Inkwell waits until you agree and save your settings before it identifies sites for the toolbar or checks text in web forms and messages. Read [how Inkwell handles your writing](PRIVACY.md) before installing.

Choose your browser below or expand **Assets** on the [0.3.2 release page](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2). The **Source code** downloads need a [separate build](#build-from-source).

| Browser | Download | Open in the address bar |
| --- | --- | --- |
| Chrome | [inkwell-0.3.2-chrome-beta.zip](https://github.com/craigmccart/inkwell/releases/download/v0.3.2/inkwell-0.3.2-chrome-beta.zip) | `chrome://extensions` |
| Edge | [inkwell-0.3.2-edge-beta.zip](https://github.com/craigmccart/inkwell/releases/download/v0.3.2/inkwell-0.3.2-edge-beta.zip) | `edge://extensions` |

1. Extract the ZIP to a folder you’ll keep, such as `Documents/Inkwell`. [SHA-256 checksums](docs/VALIDATION.md#032-beta) are available to verify the download.
2. Open the extensions page for your browser. Switch on **Developer mode** and choose **Load unpacked**. Select the folder containing `manifest.json`. For example, if the file is `Documents/Inkwell/manifest.json`, select `Documents/Inkwell`.
3. In Inkwell Settings, read **Before you start**, tick the consent box if you agree, leave **Offline dictionary and rules** selected and choose **Save settings**. Refresh any tabs that were already open.
4. In a regular text box on a website, type “I will recieve it.” Pause, then click **recieve** or press **Alt+Shift+G**. Choose **Apply** to change it to **receive**. Try **Ctrl+Z** to undo.

Use the toolbar popup to pause checking for 15 minutes or disable it on one site. If two assistants underline the same text, pause one of them for that site.

## Build from source

Use Node.js 22.13 or newer and npm 10 or newer. Download the [current source](https://github.com/craigmccart/inkwell/archive/refs/heads/main.zip) and extract it, or use this checkout. From the folder containing `package.json`, run the following commands.

```sh
npm ci
npm run build
```

Chrome uses `.output/chrome-mv3`. For Edge, run `npm run build:edge` in place of `npm run build` and use `.output/edge-mv3`. Follow [steps 2 to 4 above](#install-the-extension) with that folder.

## Try the demo

[Try the live demo](https://craigmccart.github.io/inkwell/#try) without installing anything. Accept the first correction, dismiss the next and try **Undo**. The demo uses the extension’s UK dictionary and rules. It makes no model requests and saves no drafts.

To run the demo locally, use the Node.js and npm versions above. From the project folder run the following commands.

```sh
npm ci
npm run build:site
```

Open `.output/site/index.html` directly.

## My Inkwell

Start a draft or import TXT, Markdown, DOCX or PDF text. Follow the underlines or review suggestions in the side panel. The editor supports formatting, document recovery and local backups. Complex layouts and scanned PDFs may need manual work.

## Updating Inkwell

Export your drafts before updating. From 0.3.0 onwards, **My Inkwell → Settings → Backup and recovery → Download backup** saves up to 50 MiB. If you have an earlier version or exceed the limit, export each document individually. Check that your files open before proceeding.

Replace the extension files in the same folder and choose **Reload** on the extensions page. Save any writing in open tabs before refreshing them. Moving the folder can change the extension ID. Removing the extension can erase its data.

When you upgrade to 0.3.2, open Inkwell Settings and review **Before you start** again. You can download a backup before deciding. Checking resumes once you agree and choose **Save settings**.

Upgrades remove saved cloud credentials from extension storage and move unsupported provider configurations to offline checking. Any old keys remain valid with their issuers until revoked.

## Add local AI

Install [Ollama](https://ollama.com/) and run `ollama pull qwen2.5:7b-instruct` once. The download is about 4.7 GB. The model is separate from the extension.

1. In extension Settings, choose **AI-assisted** checking. Expand the Windows instructions under **Optional AI setup**.
2. Read the commands, choose **Copy commands** and run them together in a fresh PowerShell window. They start a separate session on port 11439 with cloud features disabled and the exact origin of this installation allowed. Moving an unpacked extension can change its ID.
3. Choose **Use private address**, then **Fetch models**. Select Qwen and click **Save & test**. Leave the PowerShell window open while writing. Close it to end the private session.

In AI mode, automatic checks can pass text to Ollama after a pause. Select a passage and press Alt+Shift+R for writing tools, or choose **Rewrite** in the editor. Applying a change always takes a separate action. If the model is unavailable, offline spelling and rules still work. Rewriting and tone estimates require a working local model.

## Scope

Press **Alt+Shift+G** from a writing field to review a suggestion. In recent Chrome and Edge versions, you can also Tab to a marked word and press Space. If Windows Narrator intercepts Space in scan mode, press Narrator key + Space to switch scan mode off. We heard Narrator spell out “receive” in Chrome, both on a web page and in My Inkwell. See the [0.3.2 checks and limitations](docs/VALIDATION.md#032-beta).

In the [signed-in 0.3.1 retest](docs/VALIDATION.md#signed-in-retest-on-031) with Grammarly active, review returned after undo on both sites. Gmail kept rich text intact. In Facebook, Inkwell kept focus inside the composer and restored an underline after scrolling back to the word. These results cover one desktop Chrome setup. For longer drafts, try My Inkwell.

Review every suggested change, especially names, technical terms and dialect choices.

## Contributing

To [report a problem](https://github.com/craigmccart/inkwell/issues), include the browser and extension versions, what you expected and a made-up example that reproduces it. Please leave out personal drafts and credentials. For code changes, include a regression test and follow the [build and test guide](TEST_INFRA.md). A proofreading rule should cover both a mistake and a similar sentence that should stay unchanged.

[MIT licence](LICENSE) · [Bundled notices](public/THIRD_PARTY_NOTICES.txt) · [Report a security issue](SECURITY.md)
