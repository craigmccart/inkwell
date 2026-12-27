# Inkwell design

Inkwell is the extension. My Inkwell is the document workspace. The smiling ink pot, tipped lid and ink drop come from [the original mark](public/brand-mark.svg). Use the single-colour version against dark navigation. Keep the logo legible at toolbar size.

Use deep navy for navigation, cool neutral surfaces and teal for action. Keep colour meaningful. Red indicates spelling, blue grammar, amber punctuation and teal style. Pair colour with text, location and a visible edit. Show the proposed change and keep acceptance separate from selection.

Use Space Grotesk for document titles, Nunito for the wordmark, system fonts for controls and Atkinson Hyperlegible for writing. Bundle fonts locally. The demo pairs a dark background with an editable sheet and a short italic headline. The extension follows system appearance. Check keyboard focus, narrow panels, zoom, long labels and paused or offline states in both themes.

The [shared theme](brand-theme.css) defines the extension palette. Run `node docs/store-assets/capture-store-assets.mjs` after building Chrome to refresh screenshots in an isolated profile.
