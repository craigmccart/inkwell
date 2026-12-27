# Inkwell 0.3.0 beta validation

Windows, 27 December 2026. These measurements cover the [extension at 11bd61c](https://github.com/craigmccart/inkwell/commit/11bd61ccb9b626e0c5a9bfe3926685667dfeef3a). See the [test guide](../TEST_INFRA.md) for commands, the [release notes](RELEASE_NOTES.md) for installation and the [checklist](RELEASE_CHECKLIST.md) for the remaining manual checks.

## What ran

| Check | Result |
| --- | --- |
| TypeScript, notices and dependency audit | Clean install with Node.js 22.20.0 and npm 10.9.3. Type checking passed. Bundled notices include Inkwell’s MIT licence, 54 runtime packages, the embedded core-js licence and five font families. npm audit reported zero known vulnerabilities. |
| Default Vitest suite | 588 passed. The 11 tests requiring a real model were skipped in this run. The backup tests simulate files at the 50 MiB limit and one byte over. |
| Separate model and benchmark run | 15 passed, including those 11 live tests and four checks repeated from the default suite. |
| Google Chrome 159.0.8154.113 | 43 passed on the extracted Chrome ZIP. |
| Microsoft Edge 159.0.4402.78 | 43 passed on the extracted Edge ZIP. |
| Playwright Chromium 149.0.7827.55 | 43 passed on the extracted Chrome ZIP. |
| Offline demo | All three browsers passed editing, correction, dismissal, undo, long samples and keyboard checks with no remote requests. The build verified 86 internal file references. |
| Packaging | Each ZIP, its extracted folder and the corresponding build contained the same 42 files. All file hashes matched, including after browser tests. |

The browser tests used fresh profiles and synthetic writing. They covered consent, sensitive fields, frames, shadow roots, an email-style composer with nested markup and a real Lexical editor with its own undo history. They exercised stale edits, recovery after a failed save, concurrent tabs, import and export, formatting, narrow layouts, keyboard focus, light and dark themes and 200% zoom. Automated checks included axe on all six site pages in a light desktop view and a dark 390-pixel view.

The installed model test discovered Qwen, verified the connection, corrected “The meeting start at nine.” in My Inkwell and undid the change. Other installed tests used controlled responses or no model. A separate local service reporting cloud features enabled received status checks only. The browser kept the offline suggestions and indicated the incomplete review.

## Security checks

Both manifests request storage, extra local storage and active-tab access. The content scripts run on HTTP and HTTPS pages and related frames. Additional host permissions are limited to HTTP on localhost and 127.0.0.1. The [privacy notice](../PRIVACY.md) covers what can enter a check and what stays in browser storage.

Gitleaks found no secrets in either extracted package or the built website. At 16:33 UTC on 27 December 2026 the beta dependencies matched none of the 15 open Dependabot alerts on the default branch. A build-only override for linkedom uses htmlparser2 12.0.0 so the build uses domutils 4.1.2 throughout. Revisit the override when linkedom updates its dependency.

The repository’s CodeQL workflow was re-enabled. GitHub scanned Actions and JavaScript/TypeScript for [PR #10](https://github.com/craigmccart/inkwell/pull/10/checks). It reported one high-severity alert, [#9](https://github.com/craigmccart/inkwell/security/code-scanning/9), which was reviewed and dismissed as a false positive. The [configuration](../.github/codeql/codeql-config.yml) still excludes only the same three test harnesses. Both analyses and the result check passed after triage.

The warning, `js/xss-through-dom`, traces the selected file to the [Word importer](../lib/import/docx.ts). The call uses `application/xml` to create a [separate XML document](https://developer.mozilla.org/en-US/docs/Web/API/DOMParser/parseFromString). Inkwell rejects unsupported declarations, extracts text and recognised formatting, validates the [editor document](../lib/editor/document.ts) and never inserts the parsed nodes into a page. The editor loads structured JSON and the HTML exporter escapes the text.

[Import tests](../tests/import.test.ts) cover markup as literal text, nesting, declarations and hyperlink restrictions. The [installed browser test](../tests/extension/review-tools.pw.ts) imports a Word file containing apparent HTML tags, checks that they create no elements, then reopens the document and checks again. Revisit the assessment if the parser or the editor rendering path changes.

## Time from the last edit

| Browser | First offline field suggestion | First spelling suggestion in My Inkwell with AI enabled | Full offline check, 10,000 words | Full offline check, 400,000 characters |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 627 ms | 812 ms | 832 ms | 1,398 ms |
| Edge | 570 ms | 623 ms | 835 ms | 833 ms |
| Chromium | 626 ms | 607 ms | 861 ms | 903 ms |

Each cell is one observation on this machine, including the typing pause. The first two columns use different samples, a short web field and a paragraph in the editor. The editor can show a local spelling correction before contextual checking finishes. The two long-document tests recorded zero provider requests.

## Beta ZIP SHA-256 checksums

```text
0aee276ad17ce01bbc2c9581f663624c5c5b40d817595af09dc82199bc2f302e  inkwell-0.3.0-chrome-beta.zip
32220f5ed1e01763a046ff529c3f9bd58874cfd0ea1edaad8c31f8bb3c5aaf0e  inkwell-0.3.0-edge-beta.zip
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

## Remaining checks

The tests used disposable browser profiles. No live Gmail draft or Facebook post was created, sent or published. The test editors cannot verify the sites’ actual event handling, autosave or draft cleanup. A human screen-reader pass is also outstanding. See the [manual checks](RELEASE_CHECKLIST.md#manual-checks).
