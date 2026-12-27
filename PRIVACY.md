# Inkwell privacy notice

27 December 2026 · [GitHub beta 0.3.2](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2)

Inkwell checks English writing in web forms and in the My Inkwell editor. The default checks run in your browser. The extension has no account, analytics or advertising and sends no drafts to the developer.

## What happens before you agree

The browser loads Inkwell on HTTP and HTTPS pages and their embedded frames. It can supply page addresses with extension messages. Proofreading starts only after you agree in Settings.

- **0.3.1** can read the tab address before setup to prepare site controls.
- **0.3.2** waits until you agree and save before identifying the site. If you upgrade from 0.3.1, it asks again. You can download a local backup from Settings before deciding.

## On websites

Inkwell uses the tab address locally to show the hostname and apply your site exclusions. Turning a site off covers its embedded frames. Subdomains need separate entries. Inkwell uses page and frame addresses to verify the source of requests and limit their frequency. It keeps no browsing history.

Inkwell reads field labels and attributes to recognise writing areas and skip sensitive fields such as passwords, payment details and verification codes. It also skips recognised search boxes and code editors. Custom fields can hide their purpose.

After an edit, Inkwell can read the whole field, including earlier text, private messages and personal details. Focus alone does not start automatic checking. You can also request help with a selection. Websites can still autosave your writing. Other extensions with page access can read it too.

Use the toolbar to pause for 15 minutes, disable a site or switch off **Check my writing**. Disable checking before entering sensitive text.

## Optional local AI

**Fetch models** contacts Ollama on your computer. You can do this in Settings after ticking the consent box, before saving. Connection tests can send built-in sample sentences.

If you enable AI, Inkwell automatically sends passages from supported fields and open documents to Ollama, along with writing preferences and goals. Rewrites and tone reviews can include selected text, nearby context or document text. Skipping corrections inside an address or code sample does not remove it from a passage.

Inkwell contacts Ollama over HTTP at `localhost` or `127.0.0.1`. It rejects redirects and checks that Ollama reports cloud features disabled and the model installed locally. Only use a service you trust. It can see the passages it receives and controls its own logs.

Choose **Offline dictionary and rules** in Settings to stop sending writing to Ollama.

## What is saved

- **Browser session.** Inkwell keeps per-tab check status and suggestion counts. Recent passages can remain in memory. It does not turn web forms into saved documents.
- **Browser profile.** Inkwell stores your settings, exclusions, dictionary, drafts, imported document text and formatting, goals, Trash and recovery copies. It can retain unsaved edits after a crash.
- **Files you choose.** Full backups can include preferences, trashed documents, older versions and unsaved drafts. If you choose a folder, Inkwell remembers access so you can save Markdown copies. A sync service managing that folder may upload them.

Inkwell adds no encryption to these records, backups or exports. Keep copies somewhere private.

## How to remove data

Delete a document from **Trash** to remove its current copy. Older versions and unsaved edits can remain and appear in later backups. Choose **Forget** in folder settings to disconnect a folder. Delete exported files, backups and synced copies separately.

Save anything you need before uninstalling. [Removing the extension clears its local Chrome storage](https://developer.chrome.com/docs/extensions/reference/api/storage). Upgrades remove old cloud credentials from Inkwell storage. Revoke old keys with their issuers.

## Limited Use

Inkwell 0.3.2 uses and transfers user data, including information received through Google APIs, in accordance with the Chrome Web Store User Data Policy and its [Limited Use requirements](https://developer.chrome.com/docs/webstore/program-policies/limited-use).

Inkwell uses this data only to provide and protect its proofreading and editing features. It does not sell user data, use it for advertising or credit decisions, or send writing to people for review.

## Website demo and support

The demo checks text in memory without AI. It saves no drafts and sends no writing to the host. [GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages#data-collection) receives page requests and logs visitor IP addresses for security.

For privacy questions, use [Inkwell support](https://craigmccart.github.io/inkwell/support.html). GitHub receives what you submit. Public issues are visible to everyone. Use invented examples and [report suspected data exposure privately](https://github.com/craigmccart/inkwell/security/advisories/new).
