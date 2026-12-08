# cast-face changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 1.0.1 (components 2.26.1)

- `styles`, `expressions` and `eyes` are frozen too (in 1.0.0 only the returned object was). Drawing is unchanged.

## 1.0.0 (components 2.26.0)

- New library part (handoff #148): the drawn faces of the cast extension (§2.1), 3 styles × 7 expressions, eyes open / half / closed, mouth closed / open, for players and `m-chat`. Replaces Studio's temporary face (TempFace) with the same `make(style, opts) → {el, set(eye, open, expr)}`.
