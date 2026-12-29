# m-order changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.0 (unreleased)

- The cards move without dragging (WCAG 2.5.7): press a card to pick it up, then press the card in the place it should go to; the same card again, or a press anywhere else, puts it down. Dragging and the keys work as before. The style element and the help text's id are named with this version. The drawing does not change.

## 2.0.1 (components 2.27.0)

- The style element it writes is named with this version (order-2-0-0-… → order-2-0-1-…; spec §6.1 Identifiers, handoff #177).
- The hidden help text's id (`aria-describedby`) is named with this version too: `od-help-<n>` → `order-2-0-1-help-<n>`, so two versions of m-order in one file do not share it (spec §6.1 Identifiers, handoff #177).
- Keys (spec §8.4, handoff #162): only the keys the part acts on are marked: Space and Enter, and ↑ ↓ Esc while a card is held (before, every key but Tab while a card was held); no key is stopped any more, so → and the other keys reach the player.
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.0 (unreleased)

- New: an ordering question. `items` are written in the right order; the cards start in `start` or rotated by one (no card in its place, no randomness). The viewer drags the cards or moves them from the keyboard (Space picks up and drops, ↑ ↓ move, Esc puts back; moves announced). The answer step moves the cards into the right order, marks the cards the viewer had in place and reports the answer to the player once on arrival (`ctx.answer("q", correct, "2,0,1,3")`, spec §8.4; `static questions = ["q"]`). Nothing ahead under preview; no controls in video; the start order in print.
