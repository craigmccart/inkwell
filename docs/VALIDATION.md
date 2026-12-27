# Inkwell beta validation

## 0.3.2 beta

Windows, 27 December 2026. The [public beta](https://github.com/craigmccart/inkwell/releases/tag/v0.3.2) uses the same permissions as 0.3.1. Upgraders need to accept the revised privacy notice before checking resumes. The [signed-in Facebook and Gmail results](#signed-in-retest-on-031) cover the previous version.

### Package tests

Both ZIPs contained 43 files. Each extracted file matched its browser build. These [SHA-256 checksums](https://github.com/craigmccart/inkwell/releases/download/v0.3.2/SHA256SUMS.txt) identify the exact tested archives. Rebuilding can change ZIP metadata.

```text
b8820625815e46b20671a08d97478b061b1a3b70559d863d671d4b4fa273e24c  inkwell-0.3.2-chrome-beta.zip
b7365558090ea30a89d5d96c68183989f75ef5ec60343b44be6d372993a99e65  inkwell-0.3.2-edge-beta.zip
```

- TypeScript passed and 602 unit tests passed. Eleven optional local-model tests were skipped. The dependency audit reported no known vulnerabilities and the generated third-party notices matched the checked-in file. Gitleaks found no secrets in either packaged build or the site.
- In fresh profiles, Chrome 159 and Playwright Chromium each passed 48 installed-extension tests on the extracted Chrome upload. Edge 159 passed 48 on the corresponding Edge package. Each skipped the optional live Ollama test. Tests included a local service reporting cloud features enabled, offline fallback, site controls, a Gmail-style message and a scrolling Lexical editor. These are controlled examples. We did not repeat the signed-in tests on this build.
- The upgrade test started with previous consent and a saved document. Checking stayed off, a backup was available and the document survived renewed consent. A page open during setup could start checking after opt-in.
- Chrome, Edge and Chromium passed the offline demo tests, including keyboard use and light and dark accessibility checks. Screenshots use invented writing in a disposable Chrome profile.

The first Edge run had 47 passes and a race between two navigations to Settings. We changed the install test to use the tab opened by the extension. Two retries in other browsers timed out waiting for editor controls while Narrator was active in another profile. With the speech session closed, the revised install test passed separately in Edge, Chrome and Chromium on the same extracted packages. The full Edge rerun passed all 48 offline checks.

### Keyboard and speech

In the [installed keyboard check](../tests/extension/review-tab.pw.ts), the page reserved Alt+Shift+G and left no space for a badge. Tab reached the underlined suggestion before the next page control. Space opened review with focus on Apply. Escape restored focus to the mark. Shift+Tab returned to the editor, and forward navigation could continue to the next control. The enhanced ordering uses browser support for a popover source. Older browsers and custom editors may differ.

The screen reader status now has a persistent live region separate from the changing button. Keyboard and axe checks cover setup, settings, toolbar, library, document review and offline fallback. Automated checks cannot establish how an announcement sounds. See the [manual test script](RELEASE_CHECKLIST.md#screen-reader-checks).

In an earlier candidate on Edge 159 with Windows Narrator, Tab reached the spelling mark for “recieve”. Space opened the dialog and focused Apply. Escape returned to the mark and Shift+Tab reached the field. Windows input simulation delivered the letter G with both modifiers but no physical key code in Chrome. The revised shortcut accepts the letter when the code is missing, while retaining the original physical shortcut.

On the final extracted Chrome ZIP in a fresh Chrome 159 profile, Alt+Shift+G from the writing field opened review with Narrator both on and off. With Windows Narrator running, we heard “Spelling suggestion dialog”, the Apply action and all seven letters of “receive” in order. Space applied the correction. Ctrl+Z restored “recieve” and Narrator announced one suggestion. Dismiss left the text unchanged and Tab reached the next page control.

Narrator also read the consent label and the offline save confirmation. In My Inkwell, it announced the writing suggestions region and pronounced each letter of “receive” on Accept. Enter applied the correction and the draft saved.

With Narrator scan mode on, waiting on the spelling mark before pressing Space sometimes left it unopened. After Narrator announced “Scan off”, Space opened review on the same mark. Use Alt+Shift+G from the field or turn off scan mode for this interaction. The check used simulated Windows input, the existing speech settings and invented text. Physical keyboard testing, NVDA and feedback from regular screen reader users are still outstanding.

## 0.3.1 beta

Windows, 27 December 2026. See the [release notes](RELEASE_NOTES.md) for installation and update instructions.

### Downloads

Each extracted ZIP matched all 42 files in its browser build. The extension permissions are unchanged from 0.3.0.

```text
d96a9f484e6a3eb9074b2fe853d4dffe8e6213d8c529a1a64a9c3eeeb03a31d1  inkwell-0.3.1-chrome-beta.zip
66a23e423253c2aa8733977c7037cd0d3c2394a6609c2cb449130c62ccdc99eb  inkwell-0.3.1-edge-beta.zip
```

### Checks on 0.3.1

- TypeScript passed. The default unit suite passed 596 tests and skipped 11 that require a model. The paired model benchmarks further down this page are historical.
- Each browser passed 47 installed tests in fresh profiles. Chrome and Playwright Chromium used the extracted Chrome ZIP. Edge used the extracted Edge ZIP. Each run covered 46 tests, including a private local Qwen check through Ollama, plus the scrolling Lexical test run separately. We compared all 42 files per package again after testing.
- The offline demo passed editing, undo, keyboard, long sample and light and dark accessibility checks in Chrome, Edge and Chromium without remote requests. The site build checked 87 internal file references.
- npm audit reported zero known vulnerabilities. Gitleaks found no secrets in the extracted extensions or built site. The regenerated third-party notices matched the packaged copy.

### Web editors

The [Gmail test](../tests/extension/gmail-body.pw.ts) serves a local page at the Gmail origin. It checks that the message body keeps bold text through Apply, undo, a second Apply and another correction. It excludes the recipient field, a security code, a disabled field and a lookalike origin.

The [dialog test](../tests/extension/modal-review.pw.ts) reproduces a composer that redirects focus to Close when a control sits outside it. It checks keyboard review, a focused underline during scrolling, the card closing when its word leaves view and focus returning to the editor. The [managed input test](../tests/extension/managed-input.pw.ts) covers late editor setup, cancelled typing, untrusted events and prefilled text.

The [scrolling Lexical test](../tests/extension/lexical-modal.pw.ts) uses a real Lexical editor with ten paragraphs, a bold heading and a dialog that keeps keyboard focus inside it. In Chrome, Edge and Chromium the underline returned after scrolling back. Alt+Shift+G opened review, Apply updated the editor's saved text, and Ctrl+Z restored the original wording and suggestion. Dismiss left the text, paragraphs, heading and keyboard focus intact.

### Signed-in retest on 0.3.1

On 27 December 2026 we repeated the editor checks in a signed-in Chrome profile on Windows. All 42 unpacked files matched the released Chrome package before reload. Grammarly was active in both editors. We identified Inkwell by its own review card, keyboard focus and suggestion count. Both editors opened empty and we used invented text.

- **Facebook.** In a 13-paragraph post, Alt+Shift+G focused Apply inside the composer. Scrolling the marked word out of view closed the card and returned focus to the editor. The underline returned under the same word on scrolling back. Applying “should have” changed only “of” to “have”. After checking settled, Ctrl+Z restored the exact original text and the suggestion returned. Tab and Space dismissed it without changing the text or losing editor focus. Inkwell flagged a new occurrence of the same error and left the dismissed one alone. We cleared the sample, verified Post was disabled and closed the empty composer.
- **Gmail.** Clicking the bold word “recieve” opened Inkwell’s spelling card. Apply corrected it to “receive”. After checking settled, Ctrl+Z restored the original spelling and underline. Alt+Shift+G and Space reapplied the correction. We then corrected a new grammar error, undid just that change and dismissed the suggestion. The heading and corrected word stayed bold, paragraph breaks survived and focus returned to the message body. Recipients and subject stayed blank. Gmail retained an autosaved copy after closing the composer. We moved that test message to the Bin and verified there were no matching messages in Drafts or Sent.

These results agree with the isolated editor tests. The [0.3.0 issues](#signed-in-checks) with undo, scrolling and keyboard focus did not recur in this run. This covers one Chrome setup. We did not isolate network traffic or test pause, site exclusions or model outages on these live sites.

### Windows Narrator

We used Windows Narrator in a disposable Edge profile with invented text. On development builds of 0.3.1 we heard the consent and mode controls, the active draft field, a one-suggestion result, the spelling dialog and its Apply button. Tab and Space opened review and applied a spelling correction. In My Inkwell we heard the suggestions region and used the keyboard to accept a grammar correction. The direct Alt+Shift+G shortcut did not open review during the Narrator check. Tab to the review control and press Space as an alternative.

“Recieve” and “receive” sounded almost identical. Narrator did not read the separate button description in our sample. The packaged build puts the suggested letters in the button name for single words of 2 to 24 letters. Automated checks inspect that name on the page and in My Inkwell. We also confirmed that Windows exposed “Spelt r, e, c, e, i, v, e” on the final Edge build. A spoken recheck and feedback from regular screen reader users were outstanding at release.

## 0.3.0 beta

Windows, 27 December 2026. The installed tests and browser timings below cover the two 0.3.0 beta ZIPs identified by their checksums. We ran the separate model benchmark on [11bd61c](https://github.com/craigmccart/inkwell/commit/11bd61ccb9b626e0c5a9bfe3926685667dfeef3a). The subsequent Gmail and Lexical changes affect the content script and leave that checker unchanged. See the [test guide](../TEST_INFRA.md), [installation notes](RELEASE_NOTES.md) and [release checklist](RELEASE_CHECKLIST.md).

## What ran

| Check | Result |
| --- | --- |
| TypeScript, notices and dependency audit | Clean install with Node.js 22.20.0 and npm 10.9.3. Type checking passed. Bundled notices include Inkwell’s MIT licence, 54 runtime packages, the embedded core-js licence and five font families. npm audit reported zero known vulnerabilities. |
| Default Vitest suite | 588 passed. The 11 tests requiring a real model were skipped in this run. The backup tests simulate files at the 50 MiB limit and one byte over. |
| Separate model and benchmark run | 15 passed, including those 11 live tests and four checks repeated from the default suite. |
| Google Chrome 159.0.8154.113 | 44 passed on the extracted Chrome ZIP. |
| Microsoft Edge 159.0.4402.78 | 44 passed on the extracted Edge ZIP. |
| Playwright Chromium 149.0.7827.55 | 44 passed on the extracted Chrome ZIP. |
| Offline demo | All three browsers passed editing, correction, dismissal, undo, long samples and keyboard checks with no remote requests. The build verified 87 internal file references. |
| Packaging | Each ZIP, its extracted folder and the corresponding build contained the same 42 files. All file hashes matched, including after browser tests. |

The browser tests used fresh profiles and synthetic writing. They covered consent, sensitive fields, frames, shadow roots, an email-style composer with nested markup and a real Lexical editor with its own undo history. They exercised stale edits, recovery after a failed save, concurrent tabs, import and export, formatting, narrow layouts, keyboard focus, light and dark themes and 200% zoom. Automated checks included axe on all six site pages in a light desktop view and a dark 390-pixel view.

The installed model test discovered Qwen, verified the connection, corrected “The meeting start at nine.” in My Inkwell and undid the change. Other installed tests used controlled responses or no model. A separate local service reporting cloud features enabled received status checks only. The browser kept the offline suggestions and indicated the incomplete review.

## Security checks

Both manifests request storage, extra local storage and active-tab access. The content scripts run on HTTP and HTTPS pages and related frames. Additional host permissions are limited to HTTP on localhost and 127.0.0.1. The [privacy notice](../PRIVACY.md) covers what can enter a check and what stays in browser storage.

Gitleaks found no secrets in either extracted package or the built website. After PR #10 merged, the default branch had zero open Dependabot or code scanning alerts. A build-only override for linkedom uses htmlparser2 12.0.0 so the build uses domutils 4.1.2 throughout. Revisit the override when linkedom updates its dependency.

The repository’s CodeQL workflow was re-enabled. GitHub scanned Actions and JavaScript/TypeScript for [PR #10](https://github.com/craigmccart/inkwell/pull/10/checks). It reported one high-severity alert, [#9](https://github.com/craigmccart/inkwell/security/code-scanning/9), which was reviewed and dismissed as a false positive. The [configuration](../.github/codeql/codeql-config.yml) still excludes only the same three test harnesses. Both analyses and the result check passed after triage.

The warning, `js/xss-through-dom`, traces the selected file to the [Word importer](../lib/import/docx.ts). The call uses `application/xml` to create a [separate XML document](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString). Inkwell rejects unsupported declarations, extracts text and recognised formatting, validates the [editor document](../lib/editor/document.ts) and never inserts the parsed nodes into a page. The editor loads structured JSON and the HTML exporter escapes the text.

[Import tests](../tests/import.test.ts) cover markup as literal text, nesting, declarations and hyperlink restrictions. The [installed browser test](../tests/extension/review-tools.pw.ts) imports a Word file containing apparent HTML tags, checks that they create no elements, then reopens the document and checks again. Revisit the assessment if the parser or the editor rendering path changes.

## Time from the last edit

| Browser | First offline field suggestion | First spelling suggestion in My Inkwell with AI enabled | Full offline check, 10,000 words | Full offline check, 400,000 characters |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 571 ms | 590 ms | 1,370 ms | 1,377 ms |
| Edge | 580 ms | 632 ms | 852 ms | 841 ms |
| Chromium | 579 ms | 574 ms | 891 ms | 837 ms |

Each cell is one observation on this machine, including the typing pause. The first two columns use different samples, a short web field and a paragraph in the editor. The editor can show a local spelling correction before contextual checking finishes. The two long-document tests recorded zero provider requests.

## Beta ZIP SHA-256 checksums

```text
d951ccb7a4cc3031bba5e3775b7e7878da5fa8f28523ecba365ae0072147ac3c  inkwell-0.3.0-chrome-beta.zip
1bc896ff8d38e5ef42802fc6ebd6d5796c156f9abd787bbfa690e42286bfb2b9  inkwell-0.3.0-edge-beta.zip
```

These hashes identify the exact ZIPs tested above. Repacking can change timestamps and hashes.

## What the checker caught

The [proofreading](../tests/fixtures/proofreading.txt), [contextual](../tests/fixtures/contextual.txt) and [correspondence](../tests/fixtures/correspondence.txt) sets contain 500 distinct short English inputs. There are 192 sentences with a single planted mistake, their 192 correct counterparts and 116 additional clean controls. The [scorer](../tests/proofreading.benchmark.test.ts) applies each proposed edit and compares the whole sentence to its target. It also counts extra suggestions on sentences containing a real error.

| Set | Inputs | Offline correct | Offline recall | With Qwen correct | With Qwen recall |
| --- | ---: | ---: | ---: | ---: | ---: |
| Proofreading | 264 | 110 / 112 | 98.2% | 112 / 112 | 100% |
| Contextual | 130 | 43 / 50 | 86.0% | 48 / 50 | 96.0% |
| Correspondence | 106 | 29 / 30 | 96.7% | 29 / 30 | 96.7% |
| **Total** | **500** | **182 / 192** | **94.8%** | **189 / 192** | **98.4%** |

Neither mode offered extra edits in this run, giving 100% observed precision on each set. The checker discarded part of one model response during validation. Each set passed the thresholds of 95% precision and 85% recall separately in both modes. The assisted figures include offline edits.

These are development examples used to refine the checker. They cannot establish how accurate it will be on unseen writing. An earlier assisted run offered five extra edits on the correspondence set, including changing valid British usage such as “the jury have”. The combined checker still missed two missing articles (“for company” and “at station”) and a possessive (“if there plans change”).

### Time inside the checking service

| Set | Mode | First input | Warm median | Warm 95th percentile |
| --- | --- | ---: | ---: | ---: |
| Proofreading | Offline | 310 ms | <1 ms | 1 ms |
| Proofreading | Offline + Qwen | 39,446 ms | 415 ms | 2,761 ms |
| Contextual | Offline | 4 ms | <1 ms | <1 ms |
| Contextual | Offline + Qwen | 1,228 ms | 307 ms | 1,165 ms |
| Correspondence | Offline | 4 ms | <1 ms | 2 ms |
| Correspondence | Offline + Qwen | 305 ms | 121 ms | 386 ms |

The first assisted proofreading input started with a fresh private Ollama process. Later sets could reuse the loaded model. Three installed browser suites ran alongside part of the benchmark. The first assisted request took 39.4 seconds under that load. The editor can still show spelling suggestions while it waits. Warm figures exclude the first input of each set. Timings are rounded to the nearest millisecond and exclude the typing pause and rendering.

Ollama 0.40.26 ran Qwen 2.5 7B Instruct on loopback with cloud features disabled. In the earlier qualification run Gemma 4 12B timed out and its longer-context variant missed the second occurrence of a repeated error. Only Qwen completed the full benchmark. The recommendation is specific to this setup.

## Signed-in checks

On 27 December 2026 we used desktop Chrome 159 on Windows with offline checking and invented text in new, empty composers. The unpacked files matched the Chrome ZIP. Another writing assistant was active, so we checked Inkwell’s own review card and status. No email was sent and no post was published.

- **Gmail.** The message body disabled native spellchecking, which had prevented Inkwell from attaching. The exception now requires the Gmail origin and the rich message body attributes. A [local fixture](../tests/extension/gmail-body.pw.ts) checks lookalike origins, recipients and excluded fields. In the live editor, clicking a marked word and pressing Alt+Shift+G both opened review. Apply corrected “recieve” to “receive”. Ctrl+Z restored the original spelling. Bold text and paragraph breaks survived. Dismiss left the text unchanged and the caret in the editor. After undo the suggestion did not always return. The recipient and subject stayed empty. The test drafts were discarded and a search found no matching drafts.
- **Facebook.** Inkwell detected two issues across paragraphs. Clicking the marked word on the final line of a 13-line post and applying “teh” to “the” changed just that word. Ctrl+Z restored the original text. Dismiss worked in a fresh post. The keyboard card could disappear, scrolling a longer post could lose the highlight and the review did not consistently refresh after undo or repeated edits. We cleared the samples, checked that Post was disabled and closed the empty composers.

These observations cover a single browser setup. We checked the extension for reported errors but did not isolate traffic from the signed-in sites and other extensions. A human screen-reader pass and further checks of scrolling and keyboard focus remain open. See the [manual checks](https://github.com/craigmccart/inkwell/blob/v0.3.0/docs/RELEASE_CHECKLIST.md#manual-checks).
