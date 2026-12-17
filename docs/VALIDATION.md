# Inkwell 0.3.0 beta validation

Local Windows run on 17 December 2026. These results cover the review candidate. For reproduction steps see [the test guide](../TEST_INFRA.md).

## Extension and browser demo

| Check | Observation |
| --- | --- |
| TypeScript and dependency audit | Passed. npm reported zero known vulnerabilities in the locked dependencies. |
| Default Vitest suite | 488 passed, 9 live tests skipped. |
| Live model and benchmark run | 10 passed including the offline benchmark that also runs in the default suite. |
| Chrome candidate in Playwright Chromium | 38 passed using the extracted ZIP. |
| Edge candidate in Microsoft Edge | 38 passed using the extracted ZIP. |
| Website | 85 local references validated. Typing, correction, keyboard acceptance, dismissal, undo, reset, protected addresses and narrow pages passed in both browsers with no remote requests. |
| Archive integrity | Each ZIP extracted to 40 files matching the corresponding build by SHA-256. |

The installed extension tests exercised consent, text inputs, text areas, nested editable paragraphs, a Lexical-style editor, controlled fields, dynamically created fields, frames, open shadow roots and site exclusion. A separate installed-browser test connected to real local Qwen, applied an agreement correction in My Inkwell and undid it. Other model interactions use deterministic fixtures. Document tests include recovery, import and export, stale edits, keyboard focus, theme changes and 200% zoom.

From the last synthetic edit, complete offline checks took 824 ms in Chromium and 835 ms in Edge on the 10,000-word fixture. On the 400,000-character fixture the times were 839 ms and 833 ms. These are single measurements, including the pause before checking. They are not a service guarantee.

### Local candidate fingerprints

```text
Chrome  1d182bad42155dfee13948935c345ccbac02b58a1cb0a3d2636a8d00bdf9e6c7
Edge    6768fc22a0a50bc0972e0552515f7b180436bede83fa4a79a297de661bfe5e3f
```

These identify the tested ZIPs. Repacking may change timestamps and therefore hashes.

## What the checker caught

The [development corpus](../tests/fixtures/proofreading.txt) has 112 marked sentences with one reference correction each, their 112 clean counterparts and 40 further controls. The [scorer](../tests/proofreading.benchmark.test.ts) compares actual applied edits to the target. It counts extra suggestions even on sentences containing a real error. The checks require at least 95% precision and 85% recall.

| Mode | Correct edits | Extra edits | Missed | Precision | Recall | Warm p95 per case |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Offline UK English | 98 | 0 | 14 | 100% | 87.5% | under 1 ms |
| Offline plus Qwen 2.5 7B Instruct | 112 | 0 | 0 | 100% | 100% | 337 ms |

One Qwen result contained rejected output. Only validated suggestions reached the scorer. Timings exclude typing debounce and browser rendering. This is an English development set used to refine the rules. It is too small and too closely tied to development to estimate accuracy on unseen writing. The assisted row measures the combined checker, including dictionary edits.

The local service was Ollama 0.40.22 with cloud features disabled. In initial qualification Gemma 4 12B timed out and a longer-context variant missed the second occurrence of a repeated error. Qwen passed the qualification probes. Only Qwen completed the full benchmark. This is a local configuration decision, not a ranking of models.

## Remaining checks

No live Gmail messages or Facebook posts were created, sent or published. Browser policy prevented loading the candidate into the signed-in profile. Synthetic fixtures cannot verify the actual sites’ event handling, autosave or changes to their editors. The Chrome ZIP was exercised in Chromium, not in a signed-in Google Chrome session. Keyboard and zoom tests do not replace a human screen-reader check. See [the remaining release checks](RELEASE_CHECKLIST.md).
