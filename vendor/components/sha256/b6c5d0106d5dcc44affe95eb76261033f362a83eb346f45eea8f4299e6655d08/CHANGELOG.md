# m-heatmap changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.4 (components 2.27.0)

- The ids it writes are named with this version (heatmap-2-1-3-… → heatmap-2-1-4-…; spec §6.1 Identifiers, handoff #177).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.3 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.1.2 (components 2.13.0)

- Japanese wording of the property descriptions and data notes (no change to the drawing).

## 2.1.1 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the cells a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.1.0 (components 2.7.0)

- Colour ramps (spec §8.4 `--ramp-1` … `--ramp-5`): with scale="sequential" and no `tone` attribute, cells and the legend band use the theme's ramp (base `ramp`). Every stop falls back to the 2.0.2 colour, so themes without ramps give the same colours. A `tone` the author wrote keeps that role; diverging keeps its two roles. Text colour and halo are chosen from the resolved ramp colour. Uses base 1.2.0 (ramp, rampStops). Ids heatmap-2-1-0-.
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).

## 2.0.1 (components 2.1.2)

- Fix: `range` with the same two values turned every cell black (a division by 0), and a reversed range silently inverted the colours. A `range` that is not [min, max] with min < max is now reported (`attr`) and the data's range (0 to 1 with normalize="row") is used. The legend gradient id is now heatmap-2-0-1-legend-<n>.
- Fix: long column labels made the layout keep one label for every second column, with a report that there were too many columns. The part now cuts long column labels with … to the width that gives the largest cells, so every column has its label, and reports `size`; the readable table keeps the full labels.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "heatmap", version: "2.0.0", requires: {base: "1.0.0", "heatmap-core": "1.0.0"},
  element: "m-heatmap"})`, extending `base.MotionElement` with `base.el` / `prog` / `variant` / `previewOpacity`;
  `static partName = "heatmap"`. The DOM is byte-identical to 1.13.0 on its demo at every step, but for the id below
  (tools/test-c2-identity.mjs).
- The calculations (1.13.0: the class's `static calc`) moved to the library part `heatmap-core` 1.0.0, which tests read
  (tools/test-heatmap.mjs); `layout`'s notes there no longer start with `m-heatmap: `. The class has no `calc` any more.
- Reports (1.13.0: `console.warn("m-heatmap: …")`), from `mount`: attribute values it cannot use (`normalize`, `scale`,
  `build`, `show`, `tone`, `lowtone`, `numbers`, `diag`, tone = lowtone in a diverging scale) as
  `ctx.report("attr", "[heatmap] …")`; a highlight outside the grid, a row summing to 0 as `ctx.report("data", …)`; thinned
  labels, an element too small, numbers turned off (more than 12×12, cells too small) as `ctx.report("size", …)`. The
  English messages are unchanged. Data that fits the shape but not the rules still throws (base contains it).
- Language: `/^ja\b/i.test(ctx.lang)`, read in `mount` (1.13.0: `DECK.ja`). Variants through `base.variant` (the copied
  `egatari-variant` block is gone); the preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids (spec §6.1 Identifiers): the legend's gradient is `heatmap-2-0-0-legend-<n>`, numbered by this part's own counter
  (1.13.0: `m-heatmap-legend-<n>`).

## 1.13.0

As released in the library's 1.13.0.
