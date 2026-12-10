# m-cycle changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- Requires base 1.3.1, markup-reader 1.0.4 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.15.0)

- Marks what it draws for Studio's geometry check (R-geometry): each box (`data-part="box"`, id = the node's id, else `box1`, `box2` …) and its lines (text or formula) as labels of it; the arrows along the circle and the edges as `data-part="edge"` from box to box, their lines with `data-part-line` (the heads are left out); edge names as labels of the edge. The drawing does not change.

## 2.0.6 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.5 (components 2.9.0)

- Fix: a TeX label is sized from KaTeX's glyph widths (long arrows, W and M, `\text{…}`, fractions, sub- and superscripts), never narrower than 0.62 em per character, instead of being measured at mount: KaTeX's fonts may not have loaded then, so the measured width was too small (by up to 21 px with wide symbols) and depended on when the fonts loaded. The formula is placed in a frame of that width and aligned in it by CSS. Demos without TeX draw the same pixels as before. Checked by tools/test-tex-width.mjs.

## 2.0.4 (components 2.7.0)

- Requires base 1.2.0 and markup-reader 1.0.2 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.3 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate) and markup-reader 1.0.1.
- Fix: box and edge-label widths use base's measured textWidth in the deck's font (digits 0.6 em and Latin 0.62 em were too narrow, so boxes could be narrower than their text).

## 2.0.2 (components 2.1.2)

- Fix: an edge label was centred on its own line, so it straddled a vertical line and the centre name; it is now placed beside the line, clear of the boxes and the centre name, and `layout` is reported when there is no clear place.
- Fix: a box at 12 or 6 o'clock wider than the element was not checked; it now makes the layout fail and `size` is reported.
- Fix: a size below 24 was used as written, and a size that is not a number never stopped shrinking; a size below 24 is now 24, a non-number is the default 26, and both report `attr`.
- Fix: the element had no role or accessible name, and screen readers read the raw svg text; it now has role="img" and an aria-label that states the final state in one sentence (the centre name, the stages in order and the other links). An author's aria-label is kept, and the svg is aria-hidden.

## 2.0.1 (components 2.0.0)

- Render writes an attribute only when its value changes (the 1.13.1 fix): writing the same value again made Chrome repaint, and on macOS re-entering a step moved two pixels. The DOM at every step is unchanged (tools/test-cycle-rewrite.mjs).

## 2.0.0 (components 2.0.0-rc.1)

- Moved to `egatariParts.define({name: "cycle", version: "2.0.0", requires: {base: "1.0.0", "markup-reader": "1.0.0"}, element: "m-cycle"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `variant` / `previewOpacity`; `static partName = "cycle"`. The embedded variant block is gone (`base.variant`).
  The DOM is byte-identical to 1.13.0 at every step (tools/test-c2-identity.mjs, with the formulas rendered at build time on the 2.0 side).
- Formulas are rendered at build time (Egatari spec §6.2), no longer by KaTeX at play time: `static build = {fields: {"nodes[].tex": "katex", "center.tex": "katex"}, options: {katex: {output: "html"}}}`. The producer adds `texHtml` beside each `tex` and `renderers: {katex: {version, options}}` at the top of the data (the shape now allows both). The part reads `texHtml` through `markup-reader` 1.0.0 (exactly the elements, attributes and style declarations of egatari-spec's `schema/rendered-markup-1.json`; anything else is dropped, an element with its subtree, an attribute or style declaration by itself, and reported at the end of mount once per kind with its count as `ctx.report("data", "[cycle] …")`) into the same frame 1.13.0 drew (`foreignObject.smath` with an inline-block `div`), so the formula's DOM is that of 1.13.0's.
- Without `texHtml` (a file built without the renderer, or after a tier A edit of a `tex`) the `tex` source is shown as plain text in the same frame and reported once with the count: `ctx.report("data", "[cycle] N tex field(s) not rendered at build time, e.g. … (the source is shown as text)")` (1.13.0 showed the source as text only when KaTeX was missing).
- Known differences from 1.13.0, all inside formulas and only through `tex`, as egatari-spec 56ae5da documents (§6.2: colours come only from classes and the theme): the colour of `\color` and `\textcolor`, the background and frame colour of `\colorbox` and `\fcolorbox`, `\pmb`'s shadow, and KaTeX's error colour for untrusted commands are dropped and reported; use `\hlE` `\hlT` `\hlM` (classes, spec §8.0), which are kept. Phantoms (`color: transparent`), boxes and their borders are kept. KaTeX writes `class=""` on some spans and an `<svg>`'s style as text when it draws in the page (1.13.0), and neither when it renders to markup: the identity test compares these as equal (`KATEX_EMPTY_CLASS`, `KATEX_SVG_STYLE`, approved in egatari-spec 56ae5da). The `\htmlClass` `\htmlId` `\htmlData` commands of spec §8.0 now work (1.13.0 drew them as errors: no trust at play time).
- An edge to an unknown node is reported with `ctx.report("data", "[cycle] …")` from mount (1.13.0: `console.warn` while planning the steps), and a cycle that does not fit even at 24 px with `ctx.report("size", "[cycle] …")`.
- The internal method `layout(size)` is renamed `arrange(size)`: in 2.0 `layout(ctx)` is the player's optional method (spec §8.4), which base calls with a ctx.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Identity fixture `tools/fixtures/c2-identity/cycle.html` (the v1.13.0 demo has no `tex`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
