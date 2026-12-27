# Inkwell release checklist

## 0.3.2 Chrome Web Store candidate

27 December 2026. The public GitHub beta remains 0.3.1. [Candidate checks](VALIDATION.md#032-store-candidate) cover a separate build. No Store upload or approval is implied.

- [x] Gate site identification and web checks on saved consent. Require renewed consent on upgrade and offer a backup first. Check both fresh and upgraded profiles.
- [x] Verify Tab, Space, Escape and reverse navigation in a field with no room for a badge and another control immediately after it.
- [x] Test the extracted upload package in Chrome and the matching Edge build in Edge. Check the offline site, dependency audit, licences and secret scan.
- [x] Prepare the [listing and reviewer instructions](chrome-web-store-listing.md) and current screenshots using invented examples.
- [x] Listen for all seven letters of “receive” and the result count in Chrome with Narrator. Check Alt+Shift+G with and without the physical key code.
- [ ] Get feedback from regular screen reader users on their own keyboards. Record differences with other screen readers.
- [ ] Verify the deployed homepage, privacy and support links and review the Limited Use statement against the upload.
- [ ] Confirm the publisher account, contact address, trader status and two-step verification. Check any applicable fee with the publisher.
- [ ] Upload only the Chrome extension ZIP. Compare permissions, descriptions and data-use answers against the package. The publisher reviews and makes the certifications before submitting.

For additional accessibility feedback, use the [screen reader checks](#screen-reader-checks). Keep independent user feedback separate from the automated and Windows checks.

### Screen reader checks

Use a disposable profile and sample text. Record browser, operating system, screen reader, speech settings and input method. Avoid recording personal content.

1. Read the setup notice. Confirm the checkbox has a label, try saving without consent, then choose offline checking. Verify that the message about the result is audible.
2. In a text area followed by another control, type “I will recieve it.” Pause. Check for one result. Try Alt+Shift+G. If the shortcut is unavailable, Tab to the spelling suggestion and press Space. If Narrator intercepts Space, try turning off scan mode with Narrator key + Space. Check whether the correction and all seven letters of “receive” are clear.
3. Press Escape and check where focus goes. Return to the field, then test Apply, undo and Dismiss. Confirm a person can still tab out to the next page control.
4. Repeat in My Inkwell. Check a new draft, the review area and the correction button. Note missing or repeated speech, interruptions and any unexpected focus changes.
5. Invite regular screen reader users to report what they actually hear via the support page. Use invented examples and leave private drafts out of reports.

## 0.3.1 beta

## 27 December 2026

See the [0.3.1 validation record](VALIDATION.md#031-beta) for package hashes and the [release notes](RELEASE_NOTES.md) for update instructions. This is a Developer mode beta. The [0.3.0 checklist](https://github.com/craigmccart/inkwell/blob/v0.3.0/docs/RELEASE_CHECKLIST.md) covers the previous release.

## Candidate evidence

- [x] Run type checking, unit tests, dependency audit, notice generation and secret scans.
- [x] Exercise the offline demo without remote requests in Chrome, Edge and Chromium.
- [x] Package both extensions, compare every file with the build and check for permission changes.
- [x] Check Gmail-style formatting and undo, including a second keyboard correction.
- [x] Check a scrolling, focus-trapped Lexical dialog with keyboard review, Apply, undo and Dismiss.
- [x] Exercise setup, a web field, spelling review and My Inkwell with Windows Narrator in Edge.
- [x] Repeat [signed-in Facebook and Gmail checks](VALIDATION.md#signed-in-retest-on-031) on 0.3.1 with Grammarly active. Both matched the isolated checks. Cleanup verified.
- [ ] Ask regular screen reader users about announcement timing and the keyboard route to review. Try other screen readers and investigate Alt+Shift+G with Narrator.
- [ ] Isolate extension network requests on live sites and repeat pause, site exclusion and model unavailability checks there.

## How to repeat the signed-in checks

Use fresh, unsent drafts with invented text and blank recipients. Never alter someone else's draft, send an email or publish a post. Stop if a composer already contains writing.

1. In Gmail, use multiple paragraphs and a bold heading. Apply a spelling correction, wait for checking to finish and undo. Check that the underline returns, the heading stays bold and a second correction works. Discard only the new test draft and verify cleanup.
2. In Facebook, use a post long enough to scroll. Check that underlines track the words and that keyboard review keeps focus inside the dialog. Apply, undo and dismiss. Clear only the test text, verify Post is disabled and close the empty composer.

## 0.3.1 publication

The [0.3.1 GitHub beta](https://github.com/craigmccart/inkwell/releases/tag/v0.3.1) includes both browser ZIPs and SHA256SUMS.txt. Check the [recorded hashes](VALIDATION.md#031-beta) before use. Keep archives.json local because it contains build paths.
