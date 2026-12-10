# m-tree changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.2.1 (components 2.27.0)

- Requires base 1.3.1, markup-reader 1.0.4 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.2.0 (components 2.19.0)

- A node can have `dash: true`: its box is outlined dashed and not filled (a premise a study drops, something not yet there). Boxes without it draw as before. The README shows a contrast of premises (fictional) for positioning a study (handoff #71).

## 2.1.2 (components 2.14.0)

- Requires base 1.3.0, markup-reader 1.0.3 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.1.1 (components 2.9.0)

- Fix: a TeX label's box is sized from KaTeX's glyph widths (long arrows 1.64–1.86 em, W and M, `\text{…}`, fractions, sub- and superscripts), never narrower than before, and the formula is centred in its box after KaTeX's fonts load. Before, wide symbols stuck out of the box by up to 63 px (Studio's geometry check, geoLabelOutsideBox). Nothing is measured on screen, so the layout does not depend on when the fonts load. Demos without TeX draw the same pixels as 2.1.0. Checked by tools/test-tex-width.mjs.

## 2.1.0 (components 2.8.0)

- Marks what it draws for Studio's geometry check (as m-flow 2.1.0): each box `<rect>` has `data-part="box"` and `data-part-id` (the node id); each parent–child line is now wrapped in a `<g>` with `data-part="edge"`, `data-part-id` (`parent→child`), `data-part-from` and `data-part-to`, and the line `<path>` has `data-part-line`; the other connections' `<g>` are marked the same way (their arrowhead is not a line). Texts have `data-part="label"`, `data-part-id` and `data-part-of`: a node's name (and TeX frame) belongs to its box, its notes too with `data-part-at="outside"`, a branch name and a connection's label to their edge. Edge ids repeat with `#2`, `#3` … The path highlight is not marked. Drawing is unchanged.

## 2.0.4 (components 2.7.0)

- Requires base 1.2.0 and markup-reader 1.0.2 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.3 (components 2.5.0)

- static shape.note is {en, ja}, so English instruction packs show the data-shape note in English.

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate) and markup-reader 1.0.1.
- Fix: node, branch and edge label widths use base's measured textWidth in the deck's font (digits and Latin were 0.6 em, so labels with numbers or English could run out of their boxes).
- Fix: a node label with sub- or superscripts gets room for the 24px sub- and superscripts of base 1.1.0: lines are moved apart where a subscript meets a superscript, and the box grows for a superscript in the first line or a subscript in the last (they overlapped, or reached the box's edge in English decks); other labels are unchanged.

## 2.0.1 (components 2.1.2)

- Fix: duplicate node ids were accepted silently; they are now reported as `data` (parent, edges and path use the last node with that id, as before).
- Fix: the element had no role or accessible name, and screen readers read the raw svg text; it now has role="img" and an aria-label that states the final state in one sentence (the root, the children of each node with their branch labels, the other links and the highlighted path). An author's aria-label is kept, and the svg is aria-hidden.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "tree", version: "2.0.0", requires: {base: "1.0.0", "markup-reader": "1.0.0"}, element: "m-tree"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `variant` / `previewOpacity`; `static partName = "tree"`. The embedded variant block is gone (`base.variant`).
  The DOM is byte-identical to 1.13.0 at every step (tools/test-c2-identity.mjs, with the formulas rendered at build time on the 2.0 side).
- Formulas are rendered at build time (Egatari spec §6.2), no longer by KaTeX at play time: `static build = {fields: {"nodes[].tex": "katex"}, options: {katex: {output: "html"}}}`. The producer adds `texHtml` beside each `tex` and `renderers: {katex: {version, options}}` at the top of the data (the shape now allows both). The part reads `texHtml` through `markup-reader` 1.0.0 (exactly the elements, attributes and style declarations of egatari-spec's `schema/rendered-markup-1.json`; anything else is dropped, an element with its subtree, an attribute or style declaration by itself, and reported at the end of mount once per kind with its count as `ctx.report("data", "[tree] …")`) into the same frame 1.13.0 drew (`foreignObject.smath` with an inline-block `div`), so the formula's DOM is that of 1.13.0's.
- Without `texHtml` (a file built without the renderer, or after a tier A edit of a `tex`) the `tex` source is shown as plain text in the same frame and reported once with the count: `ctx.report("data", "[tree] N tex field(s) not rendered at build time, e.g. … (the source is shown as text)")` (1.13.0 showed the source as text only when KaTeX was missing).
- Known differences from 1.13.0, all inside formulas and only through `tex`, as egatari-spec 56ae5da documents (§6.2: colours come only from classes and the theme): the colour of `\color` and `\textcolor`, the background and frame colour of `\colorbox` and `\fcolorbox`, `\pmb`'s shadow, and KaTeX's error colour for untrusted commands are dropped and reported; use `\hlE` `\hlT` `\hlM` (classes, spec §8.0), which are kept. Phantoms (`color: transparent`), boxes and their borders are kept. KaTeX writes `class=""` on some spans and an `<svg>`'s style as text when it draws in the page (1.13.0), and neither when it renders to markup: the identity test compares these as equal (`KATEX_EMPTY_CLASS`, `KATEX_SVG_STYLE`, approved in egatari-spec 56ae5da). The `\htmlClass` `\htmlId` `\htmlData` commands of spec §8.0 now work (1.13.0 drew them as errors: no trust at play time).
- A tree that does not fit is reported with `ctx.report("size", "[tree] …")` (1.13.0: `console.warn`).
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Identity fixture `tools/fixtures/c2-identity/tree.html` (the v1.13.0 demo has no `tex`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
