# Inkwell privacy notice

Applies to the 0.3.0 beta. Updated 27 December 2026.

## What is checked

The website demo runs UK spelling and rules in memory. It makes no requests containing your draft and saves no writing. A website host can receive normal asset requests and browser metadata. Other browser extensions with access to the page may still be able to read what you type.

The extension runs on HTTP and HTTPS pages and related frames to find editable fields and show corrections. Once you consent, an edit starts automatic checking. Focusing a prefilled field does not start it. You can separately request help with selected text. Inkwell skips recognised sensitive fields, search inputs and code editors. It checks controls and labels for signs of passwords, verification codes, payment details and similar data. Custom fields can hide their purpose. Disable checking on sensitive sites. The page you are writing on can still receive or autosave your work.

Offline mode uses bundled dictionaries and rules. In optional AI mode, Inkwell can send text from supported fields and open documents to Ollama running on the same computer. Rewrites can include nearby context and document goals. Tone review can include a selection or document text. Skipping corrections inside an address or code sample does not remove it from the surrounding passage. Model discovery and connection tests contact the local service. Inkwell checks that Ollama reports cloud features disabled and that the model is installed locally. Only use a local process you trust.

## Storage and controls

The browser profile holds settings, site exclusions, personal dictionary entries, documents, trash, recovery copies and unsaved edit journals. Checked text can remain in memory during a session. Inkwell has no account, analytics service or advertising. It does not create a document from every web field.

Pause for 15 minutes, disable a site or turn checking off from the toolbar. Switch to offline mode to stop model checks.

Deleting a document from Trash removes the current copy. Earlier versions saved during upgrades and unsaved drafts can remain in browser storage and appear in later backups. Treat backup files as private.

Export a backup before removing the extension. Removing it can erase local settings and documents. Exports, backups and copies in a user-selected folder remain separate. A folder may be synchronised by other software.

Updating from older versions removes Inkwell’s saved provider credentials locally. It cannot revoke keys with their issuers or remove copies held elsewhere.

Use [private reporting](SECURITY.md) for sensitive concerns. Please use invented examples in [public issues](https://github.com/craigmccart/inkwell/issues).
