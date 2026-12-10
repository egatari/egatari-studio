---
summary: Field mapping: numbered boxes and a line join a document field to its screen field, one pair per step
steps: max pair step (default 1 pair = 1 step)
props:
  layout: row or col (stacked)
  per-step: pairs per step (0 = all)
  dur: seconds per pair
  size: text px (≥ 24)
example: {"labels": ["Tax slip", "Input screen"], "pairs": [{"from": [0.3, 0.2, 0.22, 0.08], "to": [0.55, 0.32, 0.3, 0.07], "text": "Amount paid → Income"}]}
---

Which number on the paper goes into which screen field.

Two child `<img src alt width height>` (all required): the document, then the screen.

- **No real personal data**: made-up or blurred.

Child JSON: `{"labels": [...], "pairs": [...]}`; pair: `from`, `to` (`[x, y, w, h]`, 0–1 of each image), `text` (strip below), `step`, `at`.
<!-- llm: omit -->
- Each step: the document box and number, the line, then the screen box and number. Only the latest pair's text is in the strip; the spoken name lists all.
<!-- llm: end -->
