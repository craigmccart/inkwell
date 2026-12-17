# Security policy

Report suspected vulnerabilities through the [private security advisory form](https://github.com/craigmccart/inkwell/security/advisories/new). Include the browser version, extension version, safe reproduction steps and likely impact. Use synthetic data. Please keep unpatched issues, real drafts and credentials out of public reports.

## Scope

The review target is the 0.3.0 candidate. Fixes belong on the current development branch. Historical launch notes describe older builds and may refer to retired features.

Inkwell treats page content and model replies as untrusted. The worker checks caller context, site controls, consent and request budgets. The local provider validates literal loopback origins, checks cloud status and installed model metadata and rejects redirects. A trusted local process remains essential. No browser extension can guarantee that a different process listening on the chosen port handles data responsibly.

The extension validates suggested edits against the source and requires a user action to apply them. It cannot guarantee the quality of the advice or prevent a website from saving its own form data. The local browser profile and exported files are outside an encrypted vault.

Read the [case study](site/security.html), [privacy notice](PRIVACY.md) and [validation record](docs/VALIDATION.md). Please test only with your own data, services and accounts.
