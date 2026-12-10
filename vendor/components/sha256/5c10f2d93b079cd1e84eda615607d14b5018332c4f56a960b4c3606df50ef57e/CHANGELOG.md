# m-tape changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each tape segment is a box with its text (outside when it stands above the tape), a brace and a "times" arrow are edges with their names as labels, and a row's name is a label outside the row. The drawing does not change.

## 2.0.5 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.4 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the tape segments a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: label widths use base's measured textWidth in the deck's font (its own estimate took digits and Latin letters as 0.56–0.6 em, about 25–35 % too narrow in BIZ UDPGothic, so long numbers and Latin labels overflowed silently). Row labels, the times arrow labels and the text inside segments follow it ("100000 円" in a narrow segment is now written above it instead of running over its edges).

## 2.0.1 (components 2.1.2)

- Fix: the element had no role, so assistive tech read the labels in the svg in DOM order without saying which row or brace they belong to; it is now role="img" (the svg aria-hidden) named by the final state built from the data (「テープ図：A 12 m、B 12 m＋5 m、B 全体 □ m」: each row's segments, each brace, each times arrow), and an author aria-label is kept.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "tape", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-tape"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `variant` / `previewOpacity`; `static partName = "tape"`.
  The embedded `egatari-variant` block is gone (`base.variant`). The DOM is byte-identical to 1.13.0 on its demo at every
  step (tools/test-c2-identity.mjs).
- Reports (1.13.0: `console.warn("m-tape: …")`): problems with the data or attributes (`unknown` not "?" or "□", a brace
  or times that does not fit the rows, brace `side`, `build`, `kind`) are `ctx.report("data", "[tape] …")`; an element too
  small, `ctx.report("size", "[tape] …")`. A segment whose `v` is not positive still throws; base contains it.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
