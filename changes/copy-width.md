### Fixed

- Editor: a Copy button no longer widens once the first time it shows “✓ Copied” (for example Copy in the Live panel, 121 → 137 px on macOS). It measured its width before the font for the “✓ Copied” characters had loaded; it now asks for that font first and measures after it arrives (handoff #110).
