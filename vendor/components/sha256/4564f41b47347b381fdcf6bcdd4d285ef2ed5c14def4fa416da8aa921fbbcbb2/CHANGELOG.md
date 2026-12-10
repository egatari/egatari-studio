# m-codetree changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each node's circle is a box (id = the node id), each branch an edge from its parent with its bit (or colour) as label, and a leaf's run length a label outside its node.
- The bits no longer collide in a dense summary. When the summary shows every decoded path with less than 40 px between levels (a 12-bit code, for one), it wrote 0 and 1 on both children of every node on the paths, beside the branch; the levels were closer than a 24 px digit, so the digits lay on the neighbouring branches and on each other (the check found 25 such overlaps in the demo). Now such a summary writes only the bit that was taken, on the middle of its branch, and moves it further along when it would meet its parent's bit. Every bit has a halo in the background colour. Views with 40 px or more between levels are drawn as before.

## 2.0.7 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.6 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the scan line's cells a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.5 (components 2.7.0)

- Fix: the built-in labels (tree/leaf names, the right-corner notes, the "so far" crumb, the run-length "+"/"=" and the "Code" heading above the bit sequence) were always Japanese regardless of `ctx.lang`; they now follow it (`ja` gets the Japanese table, anything else English), as the header comment always said. A child JSON `labels` still overrides them. The lookup moved from the memoized `model()` (built once, before `ctx` exists) to `mount(ctx)` (`this.Lb`), since `ctx.lang` is only known there.
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.4 (components 2.4.1)

- On a short element the tree window shows fewer levels (down to 2) so that levels are at least 40 px apart and the 0/1 labels stay off the edges (was 24 px, crowded at about 380 px high).

## 2.0.3 (components 2.3.0)

- The element's text equivalent (aria-label, shown by print and screen readers) says ハフマン木 / Huffman tree, matching the display name (#168).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Display name ハフマン木 / Huffman tree (was 文脈木 / Context tree): the part draws Modified Huffman decoding, and "context tree" reads as CTW (#168). The tag stays m-codetree.
- Fix: the codeword labels (白 3, 黒 30 …) are placed by base's measured textWidth (digits were 0.6 em, so neighbouring labels could touch).

## 2.0.1 (components 2.1.2)

- Fix: in window mode the summary step drew only the deepest codeword path (the other paths had opacity 0), although the summary promises all decoded paths; the summary now lays out the whole tree of all decoded paths without the window when its levels are at least 20 px apart, and otherwise keeps the deepest-path window and reports `layout`.
- Fix: the fade at the edges of the tree window still applied at t = Infinity, so nodes and labels at the window edge stayed half-faded in the final (printed) state; at t = Infinity they are now either drawn solid or not at all.
- Fix: a tree window whose levels are less than 24 px apart (a short element) drew squeezed levels silently; it now reports `layout` with the spacing and asks for a taller element or fewer levels at a time.
- Fix: the element had no role, so assistive tech read the bits and tree labels in DOM order and ignored an aria-label on the element; it is now role="img" (the svg aria-hidden) named by the final state (the bits and the decoded runs, then "done" or the error), and an author aria-label is kept.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "codetree", version: "2.0.0", requires: {base: "1.0.0", "codetree-core": "1.0.0"},
  element: "m-codetree"})`, extending `base.MotionElement` with `base.el` / `prog` / `lerp` / `previewOpacity`;
  `static partName = "codetree"`. The DOM is byte-identical to 1.13.0 on its demo and on `tools/fixtures/c2-identity/codetree.html` at every step
  (tools/test-c2-identity.mjs).
- The code tables, code trees and decoding moved to the library part `codetree-core` 1.0.0 (1.13.0: `DECK.codetree`, which
  no longer exists); the code is unchanged.
- The part's code now runs in strict mode (1.13.0's had no `"use strict"`).
- `DECK.clamp01` → `base.clamp`.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
