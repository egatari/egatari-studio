---
summary: Close-ups: the whole, then one place per step; overview beside, name below
steps: max view step (default 1 view = 1 step; step 0 is the whole)
props:
  dur: seconds to move to the next place
  map: overview while zoomed
  size: label px (≥ 24)
example: {"views": [{"box": [0.05, 0.1, 0.4, 0.3], "label": "Name"}, {"box": [0.55, 0.62, 0.4, 0.3], "label": "Refund"}]}
---

Child `<img src alt width height>` (all required), at full size (a shrunk one blurs).

- **No real personal data**: made-up or blurred.

Child JSON: `{"views": [...]}`; view: `box` (`[x, y, w, h]`, 0–1 of the picture), `label`, `mark` (a key spot framed in the place), `step`.
<!-- llm: omit -->
- The overview sits beside the picture, never over it.
<!-- llm: end -->
