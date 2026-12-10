# m-predict changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.3.1 (components 2.27.0)

- The style element it writes is named with this version (predict-2-1-1-… → predict-2-3-1-…; spec §6.1 Identifiers, handoff #177).
- Keys (spec §8.4, handoff #162): only + − ↑ ↓ (and ← → on the ±1 buttons) and, in the field, Enter and Esc are marked; no key is stopped any more (before, every key in the field). Space and Enter on a ±1 button stay the button's own click.
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.3.0 (components 2.21.0)

- Declares its question (handoff #84, spec §8.4 `questions`, egatari-spec 638f99a): `static questions = ["q"]`, the one id it passes to `ctx.answer`. Players count declared questions when the file is opened (spec §9.2), so `completion.checks` and the SCORM score also hold back a viewer who passed the answer step without a guess. Nothing else changes.

## 2.2.0 (components 2.20.0)

- Reports the viewer's answer to the player (handoff #84, spec §8.4 `ctx.answer`, WD candidate 2026-11-22): when the viewer reaches the answer step with a guess, the part calls `ctx.answer("q", correct, label)` once with `true` or `false` and the guessed label (again after going back and reaching it again); not without a guess, not in video or print, and not at all when the player passes no `ctx.answer`. The drawing does not change.

## 2.1.2 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.1.1 (components 2.9.0)

- Hardening: an element too small for its drawing (0 px wide, or 0 × 0) no longer gives the rows and bars a negative SVG size (Chrome logged "A negative value is not valid"); the sizes are clamped at 0. Drawing at normal sizes is unchanged (tools/test-same-paint.mjs, 4 themes). Checked by tools/test-zero-size.mjs.

## 2.1.0 (components 2.7.0)

- Every built-in UI text (the correct mark, the live poll heading, the pick/count aria-labels, the −1/+1 aria-labels, the note's right/wrong prefix and the aria-live announcements) now follows `ctx.lang` (TEXT.ja / TEXT.en in index.js); only `ja` gets the Japanese text, anything else (including no `lang`) gets English. Question, choice labels and `note` stay the author's own text either way.
- Added the optional child JSON field `labels.correct`, overriding the correct mark's text (default "✓ Correct"/「✓ 正解」); the mark's width estimate (okW) follows whichever string is drawn. Style id predict-2-1-0-css.
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.5 (components 2.6.2)

- The answer-step doc is shorter in English (`2 or more (default 2); after the step-1 count`) so the English pack text is not longer than the Japanese (Studio's check); the Japanese says ステップ (the glossary term) instead of 段階.

## 2.0.4 (components 2.6.1)

- The answer-step doc (in the AI instructions) says 2 or more (default 2): the answer opens after step 1, where the class counts (it said 1 was allowed, so AIs chose 1 and the counts opened together with ✓ 正解). A value of 1 still works as before.

## 2.0.3 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: choice labels, the count column and the ✓ after each count use base's measured textWidth in the deck's font (0.56 em before, so a large count ran into ✓ 正解).

## 2.0.2 (components 2.1.2)

- Fix: in an element narrower than about 590 px the bar axis got a negative length, so the bars vanished and the ticks piled up, silently; it is now reported (size), the axis keeps at least 120 px and the ticks are spaced so their numbers do not overlap.
- Fix: counts above 9999 were accepted and drawn, then the first +1 clamped them to 9999; they are now reported (data) at mount and shown as 9999 from the start, the most the −1/+1 buttons and the field take. Style id predict-2-0-2-css.

## 2.0.1 (components 2.0.0)

- `layout(ctx)` (spec §8.4 Layout): at a new laid-out size the part redraws its picture and controls at that size, keeping the viewer's counts and prediction, and puts focus back on the rebuilt control in the same row and place (a field keeps its caret). Same size or a box of size 0: nothing changes (tools/test-layout.mjs).

## 2.0.0 (components 2.0.0-rc.1)

- Moved to `egatariParts.define({name: "predict", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-predict"})`,
  extending `base.MotionElement` with `base.el` / `mtext` / `prog` / `variant`; `static partName = "predict"`.
  The DOM is byte-identical to 1.13.0 on its demo at every step (tools/test-c2-identity.mjs).
- Viewer input (spec §8.4): the counts and the learner's prediction are reset only on the render where `ctx.entered` is
  true; `ctx.reset` still only blurs a focused field or button. The `deck:pos` listener (1.13.0's fallback for players
  without `ctx.entered`) is gone.
- `render(k, t, ctx)` handles `ctx.entered` / `ctx.reset` and then draws with `paint(k, t, {mode, preview, live})`; a
  redraw after viewer input (buttons, field, `input()`, prediction, print) calls `paint` with the last (k, t), so it never
  goes through the player's or base's `render` again (1.13.0 called `render` with a reduced ctx).
- Video: `ctx.mode === "video"` read in `mount` (1.13.0: `DECK.mode`), also for `input()`.
- Print: `beforeprint` / `afterprint` on `document.defaultView` (1.13.0: `window`).
- Reports: rows too low for the buttons and a question, label or note that does not fit at 24 px are
  `ctx.report("size", "[predict] …")` (1.13.0: `console.warn("m-predict: …")`). An ignored `input(choice, count)` stays a
  `console.warn`, now `[predict] input(…) ignored …` (a developer's call, not the lesson's data).
- Variants: `base.variant(this)` instead of the embedded `egatari-variant` block.
- Ids: its style element is `predict-2-0-0-css` (1.13.0: `m-predict-css`); it is in `<head>`, not in the component's DOM,
  so no id rewrite is needed in the identity test.

## 1.13.0

As released in the library's 1.13.0.
