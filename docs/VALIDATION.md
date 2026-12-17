# Inkwell 0.3.0 beta validation

Windows, 17 December 2026. These measurements cover the [extension changes at b2b0e01](https://github.com/craigmccart/inkwell/commit/b2b0e01794c1f7a5f6952982e29e8a7a0f9ec6ca). See the [test guide](../TEST_INFRA.md) for commands, the [release notes](RELEASE_NOTES.md) for installation and the [checklist](RELEASE_CHECKLIST.md) for the remaining manual checks.

## What ran

| Check | Result |
| --- | --- |
| TypeScript, notices and dependency audit | Type checking passed. Bundled notices cover 54 runtime packages and five font families. npm audit reported zero known vulnerabilities. |
| Default Vitest suite | 586 passed. The 11 tests requiring a real model were skipped in this run. |
| Separate model and benchmark run | 15 passed, including those 11 live tests and four checks repeated from the default suite. |
| Google Chrome 159.0.8154.59 | 43 passed on the extracted Chrome candidate. |
| Microsoft Edge 159.0.4402.55 | 43 passed on the extracted Edge candidate. |
| Playwright Chromium 149.0.7827.55 | 43 passed on the extracted Chrome candidate. |
| Offline demo | All three browsers passed editing, correction, dismissal, undo, long samples and keyboard checks with no remote requests. The build verified 86 internal file references. |
| Packaging | Each ZIP, its extracted folder and the corresponding build contained the same 41 files. All file hashes matched, including after browser tests. |

The browser tests used fresh profiles and synthetic writing. They covered consent, sensitive fields, frames, shadow roots, an email-style composer with nested markup and a real Lexical editor with its own undo history. They exercised stale edits, recovery after a failed save, concurrent tabs, import and export, formatting, narrow layouts, keyboard focus, light and dark themes and 200% zoom. Automated checks included axe on all six site pages in a light desktop view and a dark 390-pixel view.

The installed model test discovered Qwen, verified the connection, corrected “The meeting start at nine.” in My Inkwell and undid the change. Other installed tests used controlled responses or no model. A separate local service reporting cloud features enabled received status checks only. The browser kept the offline suggestions and indicated the incomplete review.

## Security checks

Both manifests request storage, extra local storage and active-tab access. The content scripts run on HTTP and HTTPS pages and related frames. Additional host permissions are limited to HTTP on localhost and 127.0.0.1. The [privacy notice](../PRIVACY.md) covers what can enter a check and what stays in browser storage.

Gitleaks found no secrets in either extracted package or the built website. At 02:01 UTC on 17 December 2026, the candidate manifest and lockfile matched none of the 14 open Dependabot alerts on the default branch. This includes the [Vite development server advisory](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). The candidate locks Vite to 8.4.4. Recheck the current alerts before merging.

The public repository's CodeQL workflow was disabled for inactivity. A local run of CodeQL CLI 2.27.7 used the [repository configuration](../.github/codeql/codeql-config.yml) on a Git archive. It covered the five workflow files and 146 JavaScript and TypeScript files in scope. The configuration excludes three HTML test harnesses. There were no Actions findings and one JavaScript warning.

The warning, `js/xss-through-dom`, points to [Word import](../lib/import/docx.ts). The rule treats the first input to `DOMParser.parseFromString` as HTML regardless of the requested format. This call explicitly creates a detached XML document. Inkwell rejects unsupported declarations, extracts text and selected attributes, validates the editor document and never inserts the parsed nodes into a page. On that evidence the warning is a false positive for this path. It remains in the local report.

[Import tests](../tests/import.test.ts) cover markup as literal text, nesting, declarations and hyperlink restrictions. The [installed browser test](../tests/extension/review-tools.pw.ts) imports a Word file containing apparent HTML tags, checks that they create no elements, then reopens the document and checks again. Revisit the assessment if the parser or the editor rendering path changes.

## Time from the last edit

| Browser | First offline field suggestion | First spelling suggestion in My Inkwell with AI enabled | Full offline check, 10,000 words | Full offline check, 400,000 characters |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 575 ms | 545 ms | 824 ms | 824 ms |
| Edge | 567 ms | 552 ms | 828 ms | 839 ms |
| Chromium | 570 ms | 553 ms | 825 ms | 833 ms |

Each cell is one observation on this machine, including the typing pause. The first two columns use different samples, a short web field and a paragraph in the editor. The editor can show a local spelling correction before contextual checking finishes. The two long-document tests recorded zero provider requests.

## Candidate SHA-256 checksums

```text
2882bd5899cad9f1418674a173c76e75f0f1271207b806feb4d113cd08bbabda  inkwell-0.3.0-chrome-candidate.zip
1612a00adbc09ec4f8d753c12bf956e04669a499fb3aaf3cfc5d9aed61fe380c  inkwell-0.3.0-edge-candidate.zip
```

These identify the two local candidates. Repacking can change timestamps and hashes. Neither ZIP has been published.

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
| Proofreading | Offline | 80 ms | <1 ms | <1 ms |
| Proofreading | Offline + Qwen | 2,693 ms | 146 ms | 366 ms |
| Contextual | Offline | <1 ms | <1 ms | <1 ms |
| Contextual | Offline + Qwen | 296 ms | 118 ms | 408 ms |
| Correspondence | Offline | 3 ms | <1 ms | 1 ms |
| Correspondence | Offline + Qwen | 308 ms | 112 ms | 358 ms |

The first assisted proofreading input started with a fresh private Ollama process. Later sets could reuse the loaded model. A local static analysis ran during part of this benchmark. Warm figures exclude the first input of each set. Timings are rounded to the nearest millisecond and exclude the typing pause and rendering.

Ollama 0.40.22 ran Qwen 2.5 7B Instruct on loopback with cloud features disabled. In the earlier qualification run Gemma 4 12B timed out and its longer-context variant missed the second occurrence of a repeated error. Only Qwen completed the full benchmark. The recommendation is specific to this setup.

## Remaining checks

The candidate was not installed in the signed-in browser profile. Browser access restrictions prevented that check. No live Gmail draft or Facebook post was created, sent or published. The test editors cannot verify the sites’ actual event handling, autosave or draft cleanup. A human screen-reader pass is also outstanding. See the [manual checks](RELEASE_CHECKLIST.md#manual-checks).
