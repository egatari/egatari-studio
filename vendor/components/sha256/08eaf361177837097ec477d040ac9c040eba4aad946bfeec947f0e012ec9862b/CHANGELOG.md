# m-checklist changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.2 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.1 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.0 (components 2.9.0)

- New part: a checklist. Items are listed (or, with `reveal`, appear by step) and one mark is drawn per step: ✓ (`--term`), × (`--emph`) or none. The marks are the author's slide content; nothing a viewer does is stored.
