---
summary: Close-ups: the whole, then one place per step on a screenshot or large figure; overview beside, name below
steps: max view step (default 1 view = 1 step; step 0 is the whole)
props:
  dur: seconds to move to the next place
  map: overview map beside the picture while zoomed
  size: label px (≥ 24)
example: {"views": [{"box": [0.05, 0.1, 0.4, 0.3], "label": "Name"}, {"box": [0.55, 0.62, 0.4, 0.3], "label": "Refund"}]}
---

Child `<img src alt width height>` (all required; else data), at full size: a shrunk one blurs (size).

- **No real personal data**: made-up or blurred.

Child JSON: `{"views": [...]}`; view: `box` (`[x, y, w, h]`, 0–1 of the picture), `label`, `mark` (a key spot framed in the place), `step`. `map="false"` hides the overview.
<!-- llm: omit -->
- The overview sits beside the picture, never over it.
<!-- llm: end -->
