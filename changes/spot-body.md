### Fixed

- A spot (`{mark:…|spot}`) now veils only the slide's body (`.body`): the heading band, the conclusion line and the theme's decoration stay as they are, so the slide's title and conclusion remain readable (in sumi the heading band went from dark to nearly white). A slide without a body is veiled as before (handoff #128).
- The player no longer clears the `transform` attribute of SVG elements with `data-step` (it wrote `style.transform = "none"`, which wins over the attribute, so a `<g data-step="1" transform="translate(…)">` jumped to the origin); print and PDF keep it too. HTML elements still rise into place as before (handoff #128).

### Added

- Quality check `stepStyleLost` (warning): `transform` or `opacity` written on a `data-step` element (its `style` attribute, the SVG `opacity` attribute, or a rule in the deck's `<style>`) has no effect, because the player rewrites them as the step appears; the message says to wrap the element in an outer box with the `data-step`. The motion is unchanged (handoff #128).
