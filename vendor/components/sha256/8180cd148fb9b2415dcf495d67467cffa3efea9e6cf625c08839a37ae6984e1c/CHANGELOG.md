# m-compare changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.6 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.5 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.4 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the columns and the "better" frame a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: cell texts wrap by base's measured textWidth in the deck's font (digits and Latin were 0.6 em, so a cell with numbers or English could overflow its column). Bold text keeps its 1.04 factor. A line may exceed its width by 0.5 px before it wraps, so the longest label no longer breaks off its last character (結果が届くま／で) through rounding.

## 2.0.1 (components 2.1.2)

- Fix: a size that is not a number (size="abc") threw a TypeError; it is now the default 28 and `attr` is reported.
- Fix: the element had no role or accessible name, and screen readers read the raw svg text; it now has role="img" and an aria-label that states the final state in one sentence (the sides, and each row with its values, the better side and the difference). An author's aria-label is kept, and the svg is aria-hidden.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "compare", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-compare"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `variant` / `previewOpacity`;
  `static partName = "compare"`. The embedded `egatari-variant` block is gone (`base.variant`). The DOM is byte-identical
  to 1.13.0 on its demo and on `tools/fixtures/c2-identity/compare.html` (an English lesson) at every step
  (tools/test-c2-identity.mjs).
- Language: the default heading of the difference column ("違い" / "Difference") follows `/^ja\b/i.test(ctx.lang)`,
  read in `mount` (1.13.0: `DECK.ja`).
- A table that does not fit even at 24 px is reported with `ctx.report("size", "[compare] …")` (1.13.0:
  `console.warn("m-compare: …")`). The checks of `values` and `better` still throw; base contains them.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
