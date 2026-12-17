# Inkwell 0.3.0 beta validation

Windows, 17 December 2026. These measurements cover the [extension changes at 2e58a0d](https://github.com/craigmccart/inkwell/commit/2e58a0d). See the [test guide](../TEST_INFRA.md) for commands, the [release notes](RELEASE_NOTES.md) for installation and the [checklist](RELEASE_CHECKLIST.md) for the remaining manual checks.

## What ran

| Check | Result |
| --- | --- |
| TypeScript, notices and dependency audit | Type checking passed. Bundled notices cover 54 runtime packages and five font families. npm audit reported zero known vulnerabilities. |
| Default Vitest suite | 580 passed. The 11 tests requiring a real model were skipped in this run. |
| Separate model and benchmark run | 15 passed, including those 11 live tests and four checks repeated from the default suite. |
| Google Chrome 159.0.8154.59 | 42 passed on the extracted Chrome candidate. |
| Microsoft Edge 159.0.4402.55 | 42 passed on the extracted Edge candidate. |
| Playwright Chromium 149.0.7827.55 | 42 passed on the extracted Chrome candidate. |
| Offline demo | All three browsers passed editing, correction, dismissal, undo, long samples and keyboard checks with no remote requests. The build verified 85 internal file references. |
| Packaging | Each ZIP, its extracted folder and the corresponding build contained the same 41 files. All file hashes matched, including after browser tests. |

The browser tests used fresh profiles and synthetic writing. They covered consent, sensitive fields, frames, shadow roots, an email-style composer with nested markup and a real Lexical editor with its own undo history. They exercised stale edits, recovery after a failed save, concurrent tabs, import and export, formatting, narrow layouts, keyboard focus, light and dark themes and 200% zoom. Automated checks included axe on all six site pages in a light desktop view and a dark 390-pixel view.

The installed model test discovered Qwen, verified the connection, corrected “The meeting start at nine.” in My Inkwell and undid the change. Other installed tests used controlled responses or no model. A separate local service reporting cloud features enabled received status checks only. The browser kept the offline suggestions and indicated the incomplete review.

### Time from the last edit

| Browser | First offline field suggestion | First spelling suggestion in My Inkwell with AI enabled | Full offline check, 10,000 words | Full offline check, 400,000 characters |
| --- | ---: | ---: | ---: | ---: |
| Chrome | 565 ms | 553 ms | 821 ms | 1,338 ms |
| Edge | 578 ms | 598 ms | 831 ms | 838 ms |
| Chromium | 575 ms | 568 ms | 826 ms | 831 ms |

Each cell is one observation on this machine, including the typing pause. The first two columns use different samples, a short web field and a paragraph in the editor. The editor can show a local spelling correction before contextual checking finishes. The two long-document tests recorded zero provider requests.

### Candidate SHA-256 checksums

```text
6e64c6e259bf669c889f4c68c46286b7abff1383eb208ce600ad1a65b873951d  inkwell-0.3.0-chrome-candidate.zip
9e947cd7fa0d33319995d7a29ad611f4d3cead9edc5e9cb3fb8036e0974cd9e1  inkwell-0.3.0-edge-candidate.zip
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
| Proofreading | Offline | 81 ms | <1 ms | <1 ms |
| Proofreading | Offline + Qwen | 2,678 ms | 105 ms | 341 ms |
| Contextual | Offline | <1 ms | <1 ms | <1 ms |
| Contextual | Offline + Qwen | 269 ms | 102 ms | 370 ms |
| Correspondence | Offline | 2 ms | <1 ms | 2 ms |
| Correspondence | Offline + Qwen | 301 ms | 100 ms | 355 ms |

The first assisted proofreading input started with a fresh private Ollama process. Later sets could reuse the loaded model. Warm figures exclude the first input of each set. Timings are rounded to the nearest millisecond and exclude the typing pause and rendering.

Ollama 0.40.22 ran Qwen 2.5 7B Instruct on loopback with cloud features disabled. In the earlier qualification run Gemma 4 12B timed out and its longer-context variant missed the second occurrence of a repeated error. Only Qwen completed the full benchmark. The recommendation is specific to this setup.

## Remaining checks

The candidate was not installed in the signed-in browser profile. Browser access restrictions prevented that check. No live Gmail draft or Facebook post was created, sent or published. The test editors cannot verify the sites’ actual event handling, autosave or draft cleanup. A human screen-reader pass is also outstanding. See the [manual checks](RELEASE_CHECKLIST.md#manual-checks).
