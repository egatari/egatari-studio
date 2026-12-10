# m-pie changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each slice is a box (`s1`, …), its text a label (outside the slice when it stands beside the pie), and a leader an edge from the slice to its text. The drawing does not change.

## 2.0.4 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.3 (components 2.7.0)

- Fix: `show="both"`'s sub-label (value and percent under the slice name) wrote the percent in full-width parentheses `（…）` even when `ctx.lang` was not `ja`; it now follows `ctx.lang` like the aria-label already did (" (…)" in English).
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: label widths use base's measured textWidth in the deck's font (its own estimate took digits and Latin letters as 0.56–0.6 em, about 25–35 % too narrow in BIZ UDPGothic, so long numbers and Latin labels overflowed silently). Inside/outside placement of slice labels and the donut centre text follow it.

## 2.0.1 (components 2.1.2)

- Fix: a slice of about 99.999 % or more vanished, because the two ends of its arc became the same point after rounding (and its inside label was then drawn in --bg on the blank background); such a slice is now drawn as a full circle.
- Fix: when long outside labels shrank the pie to the smallest radius (40 px), nothing was reported; it now reports `size` with the width that is missing.
- Fix: the element had no role or accessible name, and screen readers read the raw svg text; it now has role="img" and an aria-label that states the final state in one sentence (each slice with its share, and the centre text). An author's aria-label is kept, and the svg is aria-hidden.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "pie", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-pie"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `variant` / `previewOpacity`; `static partName = "pie"`.
  The embedded `egatari-variant` block is gone (`base.variant`). The DOM is byte-identical to 1.13.0 on its demo at every
  step (tools/test-c2-identity.mjs).
- Reports (1.13.0: `console.warn("m-pie: …")`): a negative value, `ctx.report("data", "[pie] …")`; labels outside that do
  not fit the height, a label wider than the space beside the pie, and a center text wider than the hole,
  `ctx.report("size", "[pie] …")`. Values that add up to 0 still throw; base contains it.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
