### Added

- The quality check warns when the file's CSS repeats an animation forever (`motionLoop`, R-motion): an `infinite` animation (the word on its own; a name such as `infinite-scroll` does not count) in a `<style>` or `style` attribute of `deck.html`, or in the CSS of a part in the working folder (`components/<name>/index.js`; once per part, with its name; JS comments in the part are skipped), with no `@media (prefers-reduced-motion: reduce)` that stops it. The warning says how to stop it, and the editor's quality check shows it too (WCAG 2.3.3)

### Changed

- On devices set to reduce motion, the player jumps the author's CSS animations on the slides to their end without moving, including ones that repeat forever, as it already did for parts. Without the setting nothing changes
