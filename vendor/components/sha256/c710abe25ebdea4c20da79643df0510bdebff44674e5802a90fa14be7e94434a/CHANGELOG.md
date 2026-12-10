# m-kpi changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.8 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.7

- The number and unit stay inside the card (handoff #137: "852.1 M トークン" ran out of a 3-card row). When they are wider than
  the card less 20 px each side, every card's number shrinks by the same ratio (not below 40 px); a card that would need less
  goes on alone, with its unit on the line below (and its number smaller still if it must). The width of the starting value
  (`from`) counts too. Numbers that fitted keep their size.
- In one row, the numbers sit at one height when any card has a delta or a note (before, a card with neither put its number lower).

## 2.0.6 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.5 (components 2.13.0)

- Japanese wording of the property descriptions and data notes (no change to the drawing).

## 2.0.4 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the cards a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: the number, unit and change line are centred by base's measured textWidth in the deck's font (digits were 0.58 em, so long numbers sat off centre).

## 2.0.1 (components 2.1.2)

- Fix: the element had no role, so assistive tech read the card texts in DOM order and ignored an aria-label on the element; it is now role="img" (the svg aria-hidden) named by each card's final value in one sentence (label, value and unit, then the change and note), and an author aria-label is kept.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "kpi", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-kpi"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `lerp` / `clamp` / `previewOpacity`;
  `static partName = "kpi"`. The DOM is byte-identical to 1.13.0 on its demo at every step (tools/test-c2-identity.mjs).
- Variants: `base.variant(this)` (names from `static variants`) instead of the embedded `egatari-variant` block.
- `DECK.ease(x)` (the flip variant's settling digit) is `base.prog(x, 0, 1)`, the same function.
- The note that `count="false"` shows a counting variant as `rise` stays a `console.info`, now prefixed `[kpi]`
  (1.13.0: `m-kpi:`); it is not a problem with the lesson, so it is not a `ctx.report`.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
