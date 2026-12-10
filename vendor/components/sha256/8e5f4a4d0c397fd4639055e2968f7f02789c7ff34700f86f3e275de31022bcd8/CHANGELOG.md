# m-timeline changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.2.1 (components 2.27.0)

- Requires base 1.3.1, markup-reader 1.0.4 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.2.0 (components 2.25.0)

- Times of day: `when` and `end` may be `"HH:MM"` (`"9:30"`, `"13:00"`, up to `"24:00"`) for a day's schedule or timetable. The axis is ticked every 5 minutes to 6 hours, the finest step whose labels ("9:00") do not overlap; dates show as "9:30". A file must not mix times of day with dates or numbers: nodes of the other kind than the first are skipped and reported (`data`). `unit` is ignored with times of day (`attr`). `today="10:15"` draws the current-time line, labelled 今 / Now; a date `today` with times of day (or the reverse) is reported and not drawn. The spoken summary starts with 1 日の流れ / Schedule. Files without `"HH:MM"` draw as before.

## 2.1.0 (components 2.15.0)

- Marks what it draws for Studio's geometry check (R-geometry): each event box (`data-part="box"`, id = the event's id, else `event1`, `event2` …) with its lines (text or formula) as labels, the dot on the axis as a mark, the line from the axis to the box as an edge from `@axis`, and the `edges` and `after` arrows as edges (heads left out) with their names. Lanes, milestones and the today line are not marked. The drawing does not change.

## 2.0.5 (components 2.14.0)

- Requires base 1.3.0, markup-reader 1.0.3 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.4 (components 2.9.0)

- Fix: a TeX label is sized from KaTeX's glyph widths (long arrows, W and M, `\text{…}`, fractions, sub- and superscripts), never narrower than 0.62 em per character, instead of being measured at mount: KaTeX's fonts may not have loaded then, so the measured width was too small (by up to 21 px with wide symbols) and depended on when the fonts loaded. The formula is placed in a frame of that width and aligned in it by CSS. Demos without TeX draw the same pixels as before. Checked by tools/test-tex-width.mjs.

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 and markup-reader 1.0.2 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate) and markup-reader 1.0.1.
- Fix: label, tick and lane-name widths use base's measured textWidth in the deck's font (digits were 0.6 em and Latin 0.62 em). Bold and tick factors (1.05, 1.1) are kept.

## 2.0.1 (components 2.1.2)

- Fix: an edge label was centred on its own line, so it straddled a vertical line and the axis; it is now placed beside the line, clear of the axis (and its ticks), the event boxes and the bands, and `layout` is reported when there is no clear place.
- Fix: a size below 24 was used as written, and a size that is not a number never stopped shrinking; a size below 24 is now 24, a non-number is the default 26, and both report `attr`.
- Fix: unit with plain numeric years gave meaningless day / week / month ticks; when every when / end is a plain number, unit is now ignored (automatic ticks) and `attr` is reported.
- Fix: the element had no role or accessible name, and screen readers read the raw svg text; it now has role="img" and an aria-label that states the final state in one sentence (every event and period in time order, with lanes, notes and progress, the other links, the order of work and today). An author's aria-label is kept, and the svg is aria-hidden.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "timeline", version: "2.0.0", requires: {base: "1.0.0", "markup-reader": "1.0.0"}, element: "m-timeline"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `variant` / `previewOpacity`; `static partName = "timeline"`. The embedded variant block is gone (`base.variant`).
  The DOM is byte-identical to 1.13.0 at every step (tools/test-c2-identity.mjs, with the formulas rendered at build time on the 2.0 side).
- Formulas are rendered at build time (Egatari spec §6.2), no longer by KaTeX at play time: `static build = {fields: {"nodes[].tex": "katex"}, options: {katex: {output: "html"}}}`. The producer adds `texHtml` beside each `tex` and `renderers: {katex: {version, options}}` at the top of the data (the shape now allows both). The part reads `texHtml` through `markup-reader` 1.0.0 (exactly the elements, attributes and style declarations of egatari-spec's `schema/rendered-markup-1.json`; anything else is dropped, an element with its subtree, an attribute or style declaration by itself, and reported at the end of mount once per kind with its count as `ctx.report("data", "[timeline] …")`) into the same frame 1.13.0 drew (`foreignObject.smath` with an inline-block `div`), so the formula's DOM is that of 1.13.0's.
- Without `texHtml` (a file built without the renderer, or after a tier A edit of a `tex`) the `tex` source is shown as plain text in the same frame and reported once with the count: `ctx.report("data", "[timeline] N tex field(s) not rendered at build time, e.g. … (the source is shown as text)")` (1.13.0 showed the source as text only when KaTeX was missing).
- Known differences from 1.13.0, all inside formulas and only through `tex`, as egatari-spec 56ae5da documents (§6.2: colours come only from classes and the theme): the colour of `\color` and `\textcolor`, the background and frame colour of `\colorbox` and `\fcolorbox`, `\pmb`'s shadow, and KaTeX's error colour for untrusted commands are dropped and reported; use `\hlE` `\hlT` `\hlM` (classes, spec §8.0), which are kept. Phantoms (`color: transparent`), boxes and their borders are kept. KaTeX writes `class=""` on some spans and an `<svg>`'s style as text when it draws in the page (1.13.0), and neither when it renders to markup: the identity test compares these as equal (`KATEX_EMPTY_CLASS`, `KATEX_SVG_STYLE`, approved in egatari-spec 56ae5da). The `\htmlClass` `\htmlId` `\htmlData` commands of spec §8.0 now work (1.13.0 drew them as errors: no trust at play time).
- Data problems found while planning the steps (`when` / `end` not a time, `end` before `when`, an edge or `after` to an unknown node, `after` between points) are reported with `ctx.report("data", "[timeline] …")` from mount; `today` and `unit` values with `ctx.report("attr", …)`, `progress` outside 0–100 with `ctx.report("range", …)`, a timeline that does not fit with `ctx.report("size", …)`, each once (1.13.0: `console.warn`, repeated for every size tried).
- The language is `ctx.lang` (`/^ja\b/i`, read in mount; 1.13.0 read `<html lang>`).
- The internal method `layout(size)` is renamed `arrange(size)` (in 2.0 `layout(ctx)` is the player's, spec §8.4).
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Identity fixture `tools/fixtures/c2-identity/timeline.html` (the v1.13.0 demo has no `tex`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
