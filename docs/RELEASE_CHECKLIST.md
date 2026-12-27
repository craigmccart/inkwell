# Release checklist for 0.3.0 beta

## 27 December 2026

[PR #10](https://github.com/craigmccart/inkwell/pull/10) merged and the [demo](https://craigmccart.github.io/inkwell/#try) is live. The [validation record](VALIDATION.md) identifies the final ZIPs, automated checks and the results from signed-in Chrome. Remaining checks are listed below. The beta uses Developer mode.

## Candidate evidence

- [x] Build the offline site and exercise it without remote requests.
- [x] Check types, run unit tests, audit dependencies and regenerate bundled notices.
- [x] Score the paired development fixtures offline and with local Qwen.
- [x] Build and extract both ZIPs and compare every file to its build.
- [x] Verify the installed browser harness in a fresh stable Chrome profile as well as Chromium and Edge.
- [x] Exercise keyboard navigation, automated accessibility rules, narrow windows and 200% zoom.
- [x] Confirm all seven [PR #10 checks](https://github.com/craigmccart/inkwell/pull/10/checks) passed before merging.
- [x] Verify the final extracted files against the ZIPs and builds after browser tests.

## Manual checks

Use only new, unsent drafts containing invented text. Leave recipients blank. Never send a message or publish a post. Avoid any composer with pre-existing content. Remove only the new test draft you created and verify cleanup. Stop if ownership of a draft is unclear.

- [x] Test Gmail with multiple paragraphs, bold formatting, mouse and keyboard review, Apply, undo and Dismiss.
- [x] Test Facebook with a fresh post, multiple paragraphs, scrolling, Apply, undo and Dismiss.
- [x] Record [signed-in Chrome results and cleanup](VALIDATION.md#signed-in-checks). Both sites have limitations.
- [ ] Investigate missed rechecks after undo, the disappearing Facebook keyboard card and scrolling in longer posts. Compare a clean profile with a second writing tool active.
- [ ] Use a screen reader to navigate setup, the active field, a correction and the review sidebar. Verify that quiet checking is understandable without repeated interruption.
- [ ] Isolate extension network requests on live sites and repeat pause, site exclusion and model unavailability checks there.

## Publication

The [GitHub release](https://github.com/craigmccart/inkwell/releases) assets are the tested Chrome and Edge ZIPs and SHA256SUMS.txt. Keep archives.json local because it contains build paths. Verify downloaded files against the [recorded checksums](VALIDATION.md#beta-zip-sha-256-checksums) and confirm the tag points to the reviewed merge. Check the live demo, installation guide and support links after deploying Pages. Browser store submission is outside this release.
