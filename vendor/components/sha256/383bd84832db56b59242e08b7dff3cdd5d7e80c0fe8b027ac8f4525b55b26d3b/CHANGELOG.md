# m-numeric changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.1 (components 2.27.0)

- The style element it writes is named with this version (numeric-2-0-0-… → numeric-2-0-1-…; spec §6.1 Identifiers, handoff #177).
- Keys (spec §8.4, handoff #162): Enter and Esc, which leave the field, are marked (`preventDefault`); no key is stopped any more (before, every key in the field was stopped from reaching the player).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.0 (unreleased)

- New: a question answered with a number. The viewer types a number (full-width digits, minus signs, decimals, digit separators and the declared unit are read); the answer step shows the right answer, a right/wrong mark beside the viewer's number and the note, and reports the answer to the player once on arrival (`ctx.answer("q", correct, number)`, spec §8.4; `static questions = ["q"]`). `tolerance` accepts answers within ± that much. Nothing ahead under preview; no field in video; the author's state in print.
