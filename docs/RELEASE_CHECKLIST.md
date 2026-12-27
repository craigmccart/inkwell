# Release checklist for 0.3.1 beta

## 27 December 2026

See the [0.3.1 validation record](VALIDATION.md#031-beta) for package hashes and the [release notes](RELEASE_NOTES.md) for update instructions. This is a Developer mode beta. The [0.3.0 checklist](https://github.com/craigmccart/inkwell/blob/v0.3.0/docs/RELEASE_CHECKLIST.md) covers the previous release.

## Candidate evidence

- [x] Run type checking, unit tests, dependency audit, notice generation and secret scans.
- [x] Exercise the offline demo without remote requests in Chrome, Edge and Chromium.
- [x] Package both extensions, compare every file with the build and check for permission changes.
- [x] Check Gmail-style formatting and undo, including a second keyboard correction.
- [x] Check a scrolling, focus-trapped Lexical dialog with keyboard review, Apply, undo and Dismiss.
- [x] Exercise setup, a web field, spelling review and My Inkwell with Windows Narrator in Edge.
- [ ] Repeat signed-in Facebook and Gmail checks on 0.3.1 with a second writing tool active. Compare with the isolated checks.
- [ ] Ask regular screen reader users about announcement timing and the keyboard route to review. Try other screen readers and investigate Alt+Shift+G with Narrator.
- [ ] Isolate extension network requests on live sites and repeat pause, site exclusion and model unavailability checks there.

## How to repeat the signed-in checks

Use fresh, unsent drafts with invented text and blank recipients. Never alter someone else's draft, send an email or publish a post. Stop if a composer already contains writing.

1. In Gmail, use multiple paragraphs and a bold heading. Apply a spelling correction, wait for checking to finish and undo. Check that the underline returns, the heading stays bold and a second correction works. Discard only the new test draft and verify cleanup.
2. In Facebook, use a post long enough to scroll. Check that underlines track the words and that keyboard review keeps focus inside the dialog. Apply, undo and dismiss. Clear only the test text, verify Post is disabled and close the empty composer.

## Publication

Wait for pull request checks and verify the merge tree. Publish just the tested ZIPs and SHA256SUMS.txt on [GitHub Releases](https://github.com/craigmccart/inkwell/releases). Keep archives.json local because it contains build paths. Verify both downloads against the [recorded hashes](VALIDATION.md#031-beta), check the release tag and test the deployed site. Browser store submission is outside this release.
