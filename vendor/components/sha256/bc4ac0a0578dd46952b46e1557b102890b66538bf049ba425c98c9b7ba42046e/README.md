---
name: chat-core
version: 1.0.0
kind: library
summary: 会話の吹き出し（話す人の名前・色・顔、台詞、真ん中の一言）を描く。m-chat と m-chat-choice が使う。作成者が直接は書かない
requires: cast-face@1.0.1
---

A library part (Egatari spec §6.1): it defines no element. `m-chat` and `m-chat-choice` require it as
`requires: {"chat-core": "1.0.0"}`; `tools/test-chat.mjs` tests it through them.

- `people(people, ctx, name)` returns `who(id)` → `{name, side, colour, face(expression)}`. The author's `people` entry
  comes first, then the document's character of that id (`ctx.cast`, Egatari extension `cast` §2.8). An id that is in
  neither is shown as the name and reported (`data`).
- A field of `people` that does not exist, or a value it cannot take, is reported (`data`) and left out; `colour` is
  answered with "did you mean tone?".
- `face()` draws a drawn look with `cast-face` and a layered look (`layers`) from its images: eyes `open`, mouth `closed`,
  other parts `default`, each in the line's expression when there is an image for it (`open@happy`), else the plain one.
  Blinking and speaking belong to the player's characters beside the slide.
- `said(tag, class, text)` makes an element for what a person says, marked `data-speech` (docs/conventions §6.1); balloons
  use it, notes do not.
- `row(line, who)` returns `{el, set(opacity, shift)}`; `fit(host, box, report)` takes the largest text size from 30 to
  27 px that fits; `show(el, opacity)` also hides an element from screen readers at 0. `LINE` is the shape of a line.
- Colours come from theme roles only: the person's `tone`, the character's `colour`, else `term`, `accent2`, `muted`, `fg`
  in turn. The side and the name say who speaks, so colour is never the only sign.
