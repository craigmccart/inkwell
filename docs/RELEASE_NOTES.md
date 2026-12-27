# Inkwell 0.3.0 beta

27 December 2026 · Chrome and Edge for desktop

## What you can try

- **Write in a web page.** Start typing in an ordinary text field, pause and click a marked word. Alt+Shift+G opens a suggestion from the keyboard. Escape closes the card. Apply changes one at a time, dismiss an occurrence or ignore a spelling in that field. Ctrl+Z uses the website’s own undo history.
- **Work on a longer draft.** My Inkwell supports headings, formatting, search, undo, backups and imports from plain text, Markdown, DOCX and text-based PDFs. Documents can contain up to 400,000 characters.
- **Import Word files.** Text that looks like HTML stays literal. The reader only turns an explicit external Word hyperlink into a link if it uses HTTP, HTTPS or mailto. Images, comments and page layout are omitted.
- **Use it offline.** The default checks use bundled dictionaries and rules. The [browser demo](https://craigmccart.github.io/inkwell/#try) uses the UK version of the same checker and saves no drafts.
- **Ask a local model.** The optional Ollama mode checks context after a pause. Select text and press Alt+Shift+R to see writing tools. Applying a rewrite takes a separate action. Qwen 2.5 7B Instruct passed our local checks.

## Installing or upgrading

Follow the [installation guide](../README.md#install-the-extension). Choose the matching Chrome or Edge ZIP, extract it to a folder you intend to keep and use **Load unpacked**. Complete the privacy setup and refresh existing tabs.

Export your drafts before updating. In 0.3.0, **My Inkwell → Settings → Download backup** supports backups up to 50 MiB. With older versions or larger collections, export individual documents. Keep the same folder and reload the extension so the browser keeps the same installation identity. A different folder can get a different ID, which affects access to stored drafts and the local AI origin. Removing the extension can erase local data.

This version retires cloud providers, LM Studio and saved API keys. Unsupported configurations move to offline checking. The migration removes stored credentials from the extension. Revoke old keys with their issuers if you no longer need them.

## Known limits

The checker can miss mistakes or propose a poor change. Long web fields are checked around the cursor. Some custom editors block native edits. Scanned PDFs need text recognition before import. A human screen-reader pass remains outstanding.

Gmail and Facebook both supported applying, undoing and dismissing a correction in Chrome. After undo, a suggestion may need another edit to reappear. Facebook's keyboard review and highlighting in scrolling posts are inconsistent. Try clicking the marked word or drafting in My Inkwell.

See the [validation record](VALIDATION.md), [privacy notice](../PRIVACY.md) and [release checklist](RELEASE_CHECKLIST.md). This beta uses Developer mode. It has no browser store listing.
