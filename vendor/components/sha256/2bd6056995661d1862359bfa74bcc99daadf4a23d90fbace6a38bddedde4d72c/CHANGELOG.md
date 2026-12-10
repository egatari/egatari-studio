# m-quad changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.3 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.2 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.1.1 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the quadrant fills a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.1.0 (components 2.8.0)

- Marks what it draws for Studio's geometry check (as m-flow 2.1.0): each point's circle has `data-part="mark"` and `data-part-id="p<n>"` (n = its place in `items`, from 1); its name and its move target's name have `data-part="label"`, the same id, `data-part-of="mark"` and `data-part-at="outside"`; a move is a `<g data-part="edge">` from `p<n>` to `@moved` holding the dashed line (`data-part-line`) and the arrowhead. Axes and quadrant names are not marked. Drawing is unchanged.

## 2.0.4 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.3 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: point, axis and quadrant name widths use base's measured textWidth in the deck's font (0.58–0.6 em before), so the placer avoids the real text.

## 2.0.2 (components 2.1.2)

- Fix: after a `to` move the final state lost where the point started (the dashed trail had no start mark or direction), so a print did not read as a move; the start point now keeps a hollow dot in the point colour and the trail ends in an arrowhead just before the point.
- Fix: the element had no role, so assistive tech read the axis words and labels in DOM order and ignored an aria-label on the element; it is now role="img" (the svg aria-hidden) with a one-sentence name of the final state (axes, and each point's quadrant, from where to where for a move), and an author aria-label is kept.

## 2.0.1 (components 2.0.0)

- Text kept clear (#140): a quadrant name goes to the first of its quadrant's four corners (the outer one first, as before) that no point, point name or axis-end word touches; when none is free it stays in the outer corner and point names that touch it move (`ctx.report("layout", …)` when one cannot). The demos draw as in 2.0.0 (tools/test-c2-identity.mjs, tools/test-overlap.mjs).

## 2.0.0 (components 2.0.0-rc.1)

- Moved to `egatariParts.define({name: "quad", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-quad"})`,
  extending `base.MotionElement` with `base.el` / `prog` / `lerp` / `clamp` / `previewOpacity`; `static partName = "quad"`.
  The DOM is byte-identical to 1.13.0 on its demo at every step (tools/test-c2-identity.mjs).
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
