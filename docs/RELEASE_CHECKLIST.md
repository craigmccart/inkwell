# Release checklist for 0.3.0 beta

A draft PR, a public website deployment, publication of a beta and submission to a store are separate decisions.

## 27 December 2026

The [tested code](https://github.com/craigmccart/inkwell/commit/11bd61ccb9b626e0c5a9bfe3926685667dfeef3a) passed all seven GitHub checks after review of one CodeQL false positive. The [validation record](VALIDATION.md) identifies the two tested ZIPs, the restored CodeQL schedule, the dependency audit and the tests on three browsers. The manual checks below remain open. Confirm the release scope before merging or publishing.

## Candidate evidence

- [x] Build the offline site and exercise it without remote requests.
- [x] Check types, run unit tests, audit dependencies and regenerate bundled notices.
- [x] Score the paired development fixtures offline and with local Qwen.
- [x] Build and extract both ZIPs and compare every file to its build.
- [x] Verify the installed browser harness in a fresh stable Chrome profile as well as Chromium and Edge.
- [x] Exercise keyboard navigation, automated accessibility rules, narrow windows and 200% zoom.
- [ ] Check the [current PR checks](https://github.com/craigmccart/inkwell/pull/10/checks) again immediately before merging.
- [ ] Complete the manual checks below and record outcomes in [validation](VALIDATION.md).

## Manual checks

Use only new, unsent drafts containing invented text. Leave recipients blank. Never send a message or publish a post. Avoid any composer with pre-existing content. Remove only the new test draft you created and verify cleanup. Stop if ownership of a draft is unclear.

- [ ] In signed-in Gmail, test a new message with paragraphs and bold formatting. Type a typo, pause, review by mouse and keyboard, apply, undo and dismiss. Check that the cursor, formatting and draft text survive.
- [ ] In the signed-in Facebook composer, repeat the checks with a fresh unsent post. Check undo, multiple paragraphs, scrolling and dismissal. Discard only this test.
- [ ] Complete the signed-in journeys in stable Google Chrome. Record the browser and site, the date, the outcome and whether cleanup was verified.
- [ ] Use a screen reader to navigate setup, the active field, a correction and the review sidebar. Verify that quiet checking is understandable without repeated interruption.
- [ ] Confirm no unexpected network requests, console errors or draft loss during these journeys. Check pause, site exclusion and model unavailability.

## Publication

Review the PR and request explicit approval before merge. After approval, recheck the final commit, candidate hashes, licence files and support links. Ask separately before deploying Pages or uploading release binaries. Update links only when the named artifacts exist. Store listing drafts carry no permission to submit.

The candidate directory contains a SHA256SUMS.txt for the two ZIPs. Its archives.json includes local paths and should stay on the build machine. Review the [beta notes](RELEASE_NOTES.md) and update their publication status when a release exists.
