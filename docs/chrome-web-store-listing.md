# Inkwell for Chrome

Draft for a possible Chrome Web Store listing. Inkwell 0.3.2 is distributed on [GitHub Releases](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2). The [validation record](VALIDATION.md#032-beta) identifies the tested ZIPs.

- **Name** Inkwell – Offline English Proofreader
- **Summary** Check English spelling and grammar offline as you type. Review longer drafts in My Inkwell or add local AI with Ollama.
- **Suggested category** Workflow & Planning
- **Language** English (UK)
- **Links** [Homepage](https://craigmccart.github.io/inkwell/) · [Privacy](https://craigmccart.github.io/inkwell/privacy.html) · [Support](https://craigmccart.github.io/inkwell/support.html) · [Source](https://github.com/craigmccart/inkwell)

## Detailed description

Type “I will recieve it.” in a supported text box. Inkwell underlines the mistake. Open the suggestion to see “receive”, then apply it or dismiss it. You decide what changes.

Check spelling, punctuation and common grammar mistakes without an account or an internet connection. Choose British, American, Canadian, Australian or Indian English. Add names and specialist terms to your personal dictionary.

For longer pieces, open My Inkwell. Start a draft or import text from a plain text, Markdown, DOCX or PDF file. Review suggestions alongside your writing and back up your documents locally. Scanned PDFs and complex formatting may need extra work.

Use Alt+Shift+G to open review, or Tab to a suggestion and press Space where supported. Escape closes review. Some websites manage their own shortcuts, editing and undo.

How Inkwell uses your writing

Read the notice in Settings and agree before checking starts. Inkwell loads on HTTP and HTTPS pages and embedded frames. It uses addresses locally for site controls and reads labels to recognise writing fields. After an edit it can check the entire field, including earlier text, personal details and private messages.

Inkwell skips recognised password, payment and verification fields. Custom fields can be hard to recognise. Pause checking or turn it off for a site before typing sensitive information. Websites can still save what you type.

Your preferences, personal dictionary, saved documents and recovery copies stay in your browser profile. Inkwell adds no encryption to that storage or your backups. It sends no writing to the developer and has no advertising or analytics.

Optional local AI

For contextual checks and rewrites, you can connect a separately installed Ollama model on your computer. Chrome requests access to localhost and 127.0.0.1 at installation. AI starts off. Fetch models contacts the local service. With AI enabled, Inkwell automatically sends passages, writing preferences and goals to that service. Requested rewrites and tone reviews can include surrounding text. Only connect a service you trust. Select Offline dictionary and rules and save to stop sending writing to Ollama.

## Single purpose

Proofread English writing in supported website fields and the My Inkwell editor, with corrections the writer can review, apply or dismiss.

## storage

Save consent, proofreading preferences, excluded sites, personal dictionary entries, drafts, document versions and recovery copies in this browser profile. Keep per-tab checking status and suggestion counts for the current browser session.

## unlimitedStorage

Imported document text, formatting, saved drafts, Trash and recovery versions together can exceed the normal local extension storage quota. Inkwell keeps this library on the device so users can continue editing offline.

## activeTab

When the user opens the toolbar after setup, identify the active website so the user can see the hostname and turn proofreading on or off for that site.

## Host permissions and content scripts

Content scripts run on HTTP and HTTPS pages and embedded editors, including related child frames. After consent, they identify supported fields, read edited text, show suggestions and apply chosen changes. Site addresses support exclusions and request checks. Install-time access to http://localhost/* and http://127.0.0.1/* supports optional Ollama discovery, connection tests, contextual checks, rewrites and tone review on the same computer. The extension rejects redirects and checks local model availability and cloud-disabled status before sending writing.

## Remote code

No. Executable code ships in the extension, including the PDF.js worker. PDF imports use local bytes with WebAssembly and worker fetching disabled. Optional Ollama responses are treated as data and never executed as code.

## Reviewer instructions

No sign-in, key, payment or model is needed for the default checks.

1. Open Inkwell Settings. Review Before you start, tick consent, select Offline dictionary and rules and choose Save settings. Open a fresh HTTPS page with an ordinary text area.
2. Type “I will recieve it.” and pause. Click the marked word or use Alt+Shift+G. In recent Chrome versions you can also Tab to the marked word and press Space. Try Escape, reopen review and apply “receive”. Undo, wait for the suggestion and dismiss it. No need to send anything.
3. Use the toolbar to disable checking for that website, then enable it again. Open My Inkwell, create a draft and repeat the spelling test. Reload to check local saving.
4. Optional AI needs a separate local Ollama installation with a local model and cloud features disabled. The Windows instructions under Optional AI setup use the origin of this specific installation. Use private address, Fetch models, select a local model and choose Save & test. Turn AI off again by saving Offline dictionary and rules, even if the connection test failed.

## Publisher review

Compare the uploaded manifest with these answers. Include local use in the [data disclosures](https://developer.chrome.com/docs/webstore/program-policies/user-data-faq). Review website content, personal communications, web history (site addresses), user activity (edits and selections) and personal data present in drafts. Check the current form for other applicable categories. Inkwell does not keep a record of visited pages or a keystroke log.

Confirm the [privacy disclosures](https://developer.chrome.com/docs/webstore/cws-dashboard-privacy), [Limited Use](https://developer.chrome.com/docs/webstore/program-policies/limited-use) commitments, account details and distribution choices before submitting. Keep publishing under manual control until the approved version has been checked.
