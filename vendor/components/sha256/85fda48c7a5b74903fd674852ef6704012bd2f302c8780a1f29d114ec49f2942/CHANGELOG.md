# m-timer changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.8 (components 2.27.0)

- The style element it writes is named with this version (timer-2-0-6-… → timer-2-0-8-…; spec §6.1 Identifiers, handoff #177).
- Keys (spec §8.4, handoff #162): + and − on a button are marked, no longer stopped.
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.7 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.6 (components 2.13.0)

- Japanese wording of the property descriptions and data notes (no change to the drawing).

## 2.0.5 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the phase rows a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.0.4 (components 2.7.0)

- Fix: the aria-live announcement at the end of a phase joined the title and "done" with a hardcoded full-width colon even when `ctx.lang` was not `ja` (e.g. "Warm-up：Time's up"); it now follows `ctx.lang` like the rest of the part ("Warm-up: Time's up"). Style id timer-2-0-4-css.
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.3 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: the title and text are fitted and wrapped by base's measured textWidth in the deck's font (0.56 em before).

## 2.0.2 (components 2.1.2)

- Fix: the element had no role or name, so assistive tech met the clock, the list and the buttons without knowing what they belong to; it is now role="group" named by the phases and their durations (「タイマー：① 付箋に書く 1分30秒、② …」; the role="status" announcements and the ±1 min buttons stay inside it), and an author aria-label is kept. Style id timer-2-0-2-css.

## 2.0.1 (components 2.0.0)

- `layout(ctx)` (spec §8.4 Layout): at a new laid-out size the part redraws its picture at that size; the ±1 min buttons are moved, not rebuilt, so focus and the extension are kept. Same size or a box of size 0: nothing changes (tools/test-layout.mjs).

## 2.0.0 (components 2.0.0-rc.1)

- Moved to `egatariParts.define({name: "timer", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-timer"})`,
  extending `base.MotionElement` with `base.el` / `prog`; `static partName = "timer"`. The DOM is byte-identical to 1.13.0
  on its demo and on `tools/fixtures/c2-identity/timer.html` (the demo as an English lesson) at every step
  (tools/test-c2-identity.mjs).
- Viewer input (spec §8.4): the extension (`ctx.extend`, ±1 min) is cleared only on the render where `ctx.entered` is true;
  `ctx.reset` still only blurs a focused button. The `deck:pos` listener (1.13.0's fallback for players without
  `ctx.entered`) is gone. Bells (`events(k)`) are unchanged.
- `render(k, t, ctx)` handles `ctx.entered` / `ctx.reset`, keeps the ctx without them and draws with `paint(k, t, ctx)`; a
  redraw after viewer input (±1 min, print) calls `paint` with the last (k, t), so it never goes through the player's or
  base's `render` again (1.13.0 called `render` with the kept ctx).
- Language: `/^ja\b/i.test(ctx.lang)`, read in `mount` and kept as `this.ja` (1.13.0: `DECK.ja`), for the built-in
  strings, the phase list and the durations ("1分30秒" / "1 min 30 s"). Video: `ctx.mode === "video"` (1.13.0: `DECK.mode`).
- Print: `beforeprint` / `afterprint` on `document.defaultView` (1.13.0: `window`).
- Reports: a title or a phase-list entry that does not fit at 24 px, a text longer than 2 lines, an element too low for the
  clock and too many phases for the list are `ctx.report("size", "[timer] …")` (1.13.0: `console.warn("m-timer: …")`).
- Ids: its style element is `timer-2-0-0-css` (1.13.0: `m-timer-css`); it is in `<head>`, not in the component's DOM, so
  no id rewrite is needed in the identity test.

## 1.13.0

As released in the library's 1.13.0.
