---
summary: Screen steps: numbered circles on a screenshot, leader lines to labels beside it, one per step
steps: max callout step (default 1 callout = 1 step)
props:
  side: labels on right, left or both
  label-width: label column share
  per-step: callouts per step (0 = all)
  dur: seconds per callout
  size: label px (≥ 24)
  device: phone (frame)
example: {"callouts": [{"x": 0.12, "y": 0.08, "text": "Open the menu"}, {"x": 0.7, "y": 0.62, "text": "Press Send"}]}
---

Where to click or tap, in order.

The screenshot is a child `<img src="figs/…" alt width height>` (all required) or a `data:` URL. Without it, write a figure frame and the steps; place circles later.

- **No real personal data on a screenshot** (names, ID numbers, records): made-up or blurred.

Child JSON: `{"callouts": [...]}`; callout: `x`, `y` (0–1 of the image), `text`, `box` (`[x, y, w, h]`, highlighted during its step), `step`, `at`, `gesture` (`tap`, `double-tap`, `long-press`, `swipe-left|right|up|down`).
<!-- llm: omit -->
- Labels follow the circles' vertical order, so leader lines never cross.
<!-- llm: end -->
