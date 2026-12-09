---
name: cast-face
version: 1.0.1
kind: library
summary: 拡張 cast の描いた顔（3 つの形 × 7 つの表情、目 3 つ・口 2 つの状態）。プレーヤーと m-chat が使う。作成者が直接は書かない
---

A library part (Egatari spec §6.1): it defines no element. It draws the simple faces of the `cast` extension
(spec extensions/cast.md §2.1, `"look": {"kind": "face", "style": …}`), the same in players (the speaking character beside the
slide) and in parts (`m-chat`, `requires: {"cast-face": "1.0.1"}`). Handoff #148.

```js
var F = deps["cast-face"];
var face = F.make("round", {colour: "var(--term)"});   // style: round | square | drop (else round)
parent.appendChild(face.el);                             // <svg viewBox="0 0 100 100" class="cast-face" aria-hidden="true">
face.set("half", true, "happy");                         // eye open | half | closed, mouth open (true) or closed, expression
F.styles; F.expressions; F.eyes;                         // the lists of cast §2.1
```

**Interface (for players: spec extensions/cast.md §2.1 `facePart`, core §6.1 `egatariParts.get("cast-face@1.0.1")`).**
The value is frozen: `{make, styles, expressions, eyes}`. `make(style, opts?)` returns `{el, style, set}` synchronously:
`el` an `<svg>` to place and size; `set(eye, open, expr)` draws that state at once (`eye` `"open"` | `"half"` | `"closed"`,
`open` truthy for the open mouth, `expr` one of the seven expressions). Players use `el` and `set` only. Any later 1.x keeps
this interface.

- Expressions: `neutral`, `happy`, `sad`, `angry`, `surprised`, `fear`, `relaxed`. Unknown values fall back to `neutral`,
  `open` and `round`.
- It draws the state it is given and nothing else: blinking (open → half → closed → half → open) and the mouth's timing
  belong to the caller (cast §2.1, §2.2), from the time. No clock, randomness, transition or animation; `set` is synchronous,
  and the same state draws the same DOM whatever was drawn before (`set` does nothing when the state has not changed).
- Colours: the head's outline, eyes, brows and mouth in `opts.colour` (a CSS value, default `var(--cast-colour)`, which players
  set on the parent from the character's `colour` role); the face fill and the cheeks (happy, relaxed) are that colour mixed
  with `var(--bg)`. Nothing else is hard-coded.
- The svg has no width, height, style or id: the caller sizes it (players: `kit/cast.css`). It stays readable down to about
  48 px.

`tools/test-cast-face.mjs` tests it and writes a sheet of every face.
