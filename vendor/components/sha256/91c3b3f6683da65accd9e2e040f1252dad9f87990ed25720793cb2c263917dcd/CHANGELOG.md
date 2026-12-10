# m-market changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each ring is a box (`r1`, `r2`, …); the dot on a ring is a mark, its leader an edge from that mark, and the name, value and basis are labels outside it. The drawing does not change.

## 2.0.5 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.4 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the circles a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).

## 2.0.1 (components 2.1.2)

- Fix: with `scale="area"`, values that were zero, negative, or not strictly decreasing from the outer ring gave NaN radii or rings larger than the element (over the slide title). Such data is now reported (`data`) and the figure falls back to the fixed spacing.
- Fix: the first ring started its entrance at 1.15 times its radius and was briefly drawn outside the element (over the slide title). The starting radius is now capped so the ring stays inside the element.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "market", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-market"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `previewOpacity`; `static partName = "market"`.
  The DOM is byte-identical to 1.13.0 on its demo at every step (tools/test-c2-identity.mjs).
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Reports: none (1.13.0 wrote no warnings). Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
