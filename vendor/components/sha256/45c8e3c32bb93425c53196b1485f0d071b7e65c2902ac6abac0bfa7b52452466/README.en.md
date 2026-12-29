---
summary: A conversation in speech balloons, line by line, with names and faces
steps: lines (per-step, or a line's step)
props:
  per-step: lines per step (0 = all)
  fade: seconds
  stagger: offset in a step (s)
example: {"people": {"a": {"name": "Staff"}, "b": {"name": "Customer"}}, "lines": [{"who": "a", "text": "Good morning."}, {"who": "b", "text": "Good morning."}]}
---

For talk (service, interviews). If learners choose the reply: `m-chat-choice`.

Child JSON: `{"people": {id: {"name", "side"?, "tone"?, "look"?}}, "lines": [{"who", "text", "face"?} or {"note"}]}`

- people: `side` `left`/`right` (default in turn), `look` `round`/`square`/`drop`. A `cast` id brings its name, colour and face
- lines: `face` `neutral`, `happy`, `sad`, `angry`, `surprised`, `fear`, `relaxed`; `{"note": "…"}` for what happens; `step`, `at`
- About 6 lines in 440 px
- The script explains, not reads, the lines. To voice them: `cast`, `form: face` or none (`band` repeats lines)

<!-- llm: omit -->
- Earlier lines never move or go away. Text is 30–27 px; if it still does not fit, `size` is reported
- Faces: eyes open, mouth closed; layered characters are drawn from their images
- An unknown id is shown as the name and reported (`data`); so are unknown fields and values in people, which are left out
- Preview shows later lines faintly
<!-- llm: end -->

The demo is `demo.html` (a fictional shop).
