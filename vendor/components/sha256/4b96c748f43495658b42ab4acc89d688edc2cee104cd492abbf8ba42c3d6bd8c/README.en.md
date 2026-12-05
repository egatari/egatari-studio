---
summary: Field mapping: numbered boxes and lines join a field on a document (a tax slip) to the field on the input screen, one pair per step
steps: max pair step (default 1 pair = 1 step)
props:
  layout: row (document left, screen right) or col (stacked)
  per-step: pairs per step (0 = all)
  dur: seconds per pair
  size: text px (≥ 24)
example: {"labels": ["Tax slip", "Input screen"], "pairs": [{"from": [0.3, 0.2, 0.22, 0.08], "to": [0.55, 0.32, 0.3, 0.07], "text": "Amount paid → Income"}]}
---

For procedure guides: which number on the paper goes into which field on the screen.

Two child `<img src alt width height>`: first the document, then the screen (inlined at build). `alt`, `width` and `height` are required (else data).

- **Never show real personal data** (names, numbers, amounts). Use a made-up example, or blur it first.

Child JSON: `{"labels": [...], "pairs": [...]}`; pair: `from`, `to` (`[x, y, w, h]`, 0–1 of each image), `text` (shown in the strip below), `step`, `at`.
<!-- llm: omit -->
- Each step: the document box and number, the line, then the screen box and number. Only the latest pair's text is in the strip; the spoken name lists all.
<!-- llm: end -->
