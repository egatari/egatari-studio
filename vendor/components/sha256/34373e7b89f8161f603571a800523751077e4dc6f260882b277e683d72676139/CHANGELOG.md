# m-syntax changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.5 (components 2.27.0)

- The style element it writes is named with this version (syntax-2-0-3-… → syntax-2-0-5-…; spec §6.1 Identifiers, handoff #177).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.4 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.3 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).

## 2.0.1 (components 2.1.2)

- Fix: a `size` that is not a number (for example size="big") made the size NaN and the words ran together. It is now reported (`attr`) and the default 36 is used. The style element is now syntax-2-0-1-css.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "syntax", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-syntax"})`,
  extending `base.MotionElement` with `base.el` / `prog` / `variant` / `previewOpacity`; `static partName = "syntax"`.
  The embedded egatari-variant block is gone (`base.variant`). The DOM is byte-identical to 1.13.0 on its demo and on `tools/fixtures/c2-identity/syntax.html` at every
  step (tools/test-c2-identity.mjs).
- Reports instead of `console.warn("m-syntax: …")`: writing errors `ctx.report("data", "[syntax] …")`, `build` other than
  steps / whole `ctx.report("attr", …)`, `size` below 27 `ctx.report("range", …)` (all from `mount`), and an arrow across
  lines or an element too low `ctx.report("size", …)` (from `render`, once, after the fonts have loaded, as in 1.13.0).
  The messages are the same.
- The reader and the steps for tests are `static testing = {parse, plan, durationOf, POS, KIND}` on the class, read
  through the registry or `partClass` (1.13.0: `DECK.syntax`); no part reads it.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: its style element is `syntax-2-0-0-css` (1.13.0: `m-syntax-css`); it is in `<head>`, not in the component's DOM,
  so no id rewrite is needed in the identity test.

## 1.13.0

As released in the library's 1.13.0.
