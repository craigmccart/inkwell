# Inkwell 0.3.2 beta

27 December 2026 · [Download the Chrome or Edge beta](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2) · [Installation guide](../README.md#install-the-extension)

**Updating from an earlier beta?** [Back up your drafts](../README.md#updating-inkwell) first. Replace the extracted files in the same folder, choose **Reload** on the extensions page and refresh open tabs after saving your work. Removing the extension can erase your local documents.

**Privacy choice.** Inkwell now waits for your agreement before identifying a website for site controls. Open Settings, review **Before you start** and save your choice. If you already have documents, you can download a backup before deciding. The permissions are unchanged.

**Keyboard review.** In recent Chrome and Edge versions, Tab can move from the writing field to a marked suggestion even when there is no space for a review button. Press Space to open review. Escape closes it. If the marked word regains focus, Shift+Tab takes you back towards the writing field. The checker announces status separately from its review button.

**Windows Narrator.** Press Alt+Shift+G from the writing field. This now works with input tools that send a letter without a physical key code. If Space does not open a marked word, try Narrator key + Space to switch off scan mode first.

See the [test record and checksums](VALIDATION.md#032-beta) for both downloads and the remaining limits.

## Inkwell 0.3.1 beta

27 December 2026 · Chrome and Edge for desktop

## What changed

- **Typing and undo.** Some web editors handle keystrokes and pastes themselves. Inkwell now checks for text inserted at the cursor in supported editors and refreshes suggestions after undo or redo. The website still controls its own undo history.
- **Keyboard review.** Press **Alt+Shift+G** in a writing field to open a suggestion. In a pop-up editor, Inkwell keeps the review buttons inside the same dialog. Underlines follow the text as you scroll. If the selected word scrolls out of view, review closes and focus returns to the field.
- **Spelling descriptions.** A screen reader may pronounce “recieve” and “receive” alike. For suggested words of 2 to 24 letters, the correction button now includes the individual letters in its accessible name, both on web pages and in My Inkwell.
- **Interrupted checks.** If the browser stops the background checker, Inkwell tries to reconnect and resumes pending checks. If it cannot reconnect, save your writing before reloading the tab.

## Get the update

Choose **v0.3.1** on [GitHub Releases](https://github.com/craigmccart/inkwell/releases). Under **Assets**, download `inkwell-0.3.1-chrome-beta.zip` or `inkwell-0.3.1-edge-beta.zip`. Follow the [installation guide](../README.md#install-the-extension) for a first install.

Already using Inkwell? [Back up your drafts](../README.md#updating-inkwell), replace the extracted files in the same folder and choose **Reload** on the extensions page. Save your writing and refresh open tabs.

## Web editor limits

In 0.3.0, suggestions sometimes disappeared after undo in Gmail and Facebook. On Facebook the keyboard review card could close unexpectedly and scrolling could hide highlights. If review disappears, try clicking a marked word or use My Inkwell for a longer draft. See the [0.3.1 test results and download checksums](VALIDATION.md#031-beta).

## Inkwell 0.3.0 beta

27 December 2026 · [Original release](https://github.com/craigmccart/inkwell/releases/tag/v0.3.0) · [0.3.0 validation record](https://github.com/craigmccart/inkwell/blob/v0.3.0/docs/VALIDATION.md)

### What you can try

- **Write in a web page.** Start typing in an ordinary text field, pause and click a marked word. Alt+Shift+G opens a suggestion from the keyboard. Escape closes the card. Apply changes one at a time, dismiss an occurrence or ignore a spelling in that field. Ctrl+Z uses the website’s own undo history.
- **Work on a longer draft.** My Inkwell supports headings, formatting, search, undo, backups and imports from plain text, Markdown, DOCX and text-based PDFs. Documents can contain up to 400,000 characters.
- **Import Word files.** Text that looks like HTML stays literal. The reader only turns an explicit external Word hyperlink into a link if it uses HTTP, HTTPS or mailto. Images, comments and page layout are omitted.
- **Use it offline.** The default checks use bundled dictionaries and rules. The [browser demo](https://craigmccart.github.io/inkwell/#try) uses the UK version of the same checker and saves no drafts.
- **Ask a local model.** The optional Ollama mode checks context after a pause. Select text and press Alt+Shift+R to see writing tools. Applying a rewrite takes a separate action. Qwen 2.5 7B Instruct passed our local checks.

### Installing or upgrading

Follow the [0.3.0 installation guide](https://github.com/craigmccart/inkwell/blob/v0.3.0/README.md#install-the-extension). Choose the matching Chrome or Edge ZIP, extract it to a folder you intend to keep and use **Load unpacked**. Complete the privacy setup and refresh existing tabs.

Export your drafts before updating. In 0.3.0, **My Inkwell → Settings → Download backup** supports backups up to 50 MiB. With older versions or larger collections, export individual documents. Keep the same folder and reload the extension so the browser keeps the same installation identity. A different folder can get a different ID, which affects access to stored drafts and the local AI origin. Removing the extension can erase local data.

This version retires cloud providers, LM Studio and saved API keys. Unsupported configurations move to offline checking. The migration removes stored credentials from the extension. Revoke old keys with their issuers if you no longer need them.

### Known limits

The checker can miss mistakes or propose a poor change. Long web fields are checked around the cursor. Some custom editors block native edits. Scanned PDFs need text recognition before import. A human screen-reader pass remains outstanding.

Gmail and Facebook both supported applying, undoing and dismissing a correction in Chrome. After undo, a suggestion may need another edit to reappear. Facebook's keyboard review and highlighting in scrolling posts are inconsistent. Try clicking the marked word or drafting in My Inkwell.

See the [validation record](VALIDATION.md), [privacy notice](../PRIVACY.md) and [release checklist](RELEASE_CHECKLIST.md). This beta uses Developer mode. It has no browser store listing.
