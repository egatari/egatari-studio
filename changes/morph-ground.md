### Fixed

- A morph (`data-morph`) between slides with different grounds (a section slide and an ordinary slide, or the cover and an ordinary slide) no longer switches the ground at its last frame. The next slide's background and its `::before`/`::after` now fade in over the previous slide's ground with its unmatched elements (0–60% of `T.morph`); before, its text appeared over the previous slide's dark ground. When both slides have the same ground nothing changes (handoff #127).
- After a morph, the player no longer leaves the text it wrapped in `span.morph-txt`, and it restores the `filter`, `transform` and `color` an author set in the `style` attribute of morphed elements instead of clearing them (handoff #127).
