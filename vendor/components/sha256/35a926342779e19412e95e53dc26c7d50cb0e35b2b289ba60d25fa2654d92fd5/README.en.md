---
summary: Bars grow from 0 by step (vertical, horizontal, grouped, stacked, climate graph, population pyramid); axis max can widen
steps: max group/scale step (default 1 group per step)
props:
  orient: v or h
  max: axis max (0 = auto)
  unit: value unit
  digits: decimals
  per-step: groups per step (0 = all)
  dur: grow seconds
  stagger: group offset (s)
  count: count values up
  ticks: ticks and grid
  zoom: scale-change seconds
  al: axis title
  stack: stack values; "percent" = 100 %
  mark: bar or dot (a point with its error bar)
  mirror: 2 series back to back
example: {"series": [{"label": "Sales"}], "groups": [{"label": "Year 1", "value": 1.2}, {"label": "Year 2", "value": 3.4}]}
---

For quantities shown and compared one at a time: yearly sales, ranked answers, before/after.

Child JSON: `{"series": [...], "groups": [...], "scale": [...], "sig": [...]}`.

- group: `label` (`\n` = 2 lines), `value` or `values` (one per series), `step`, `at` (start s), `tone` (bar and value colour)
- err: ± number or `[low, high]`; per series for `values`
- sig: `[{"from": 0, "to": 2, "label": "**"}]` brackets groups 0 and 2 (`group`: series in a group); vertical, unstacked only
<!-- llm: omit -->
- Error bars and values appear once a bar is grown; values sit beyond the error bar's end. `mark="dot"` points appear without growing. Brackets stack from the shortest
<!-- llm: end -->
- series: `label` (2+ series: on the first group's bars; no legend), `tone` (default `--series-1..4`)
- scale: `[{"step": 3, "max": 27, "at": 0.4}]`: the max moves to `max` over `zoom` s; the old range stays as a faint band; taller bars stop at the top and grow as it widens
<!-- llm: omit -->
- Auto max: 1.12 × the largest value (before the first scale), rounded
<!-- llm: end -->
- `orient="h"`: names left, values right; `ticks="false"` for ranks
- `stack="true"` (`"percent"` = 100 %): a group's `values` in one bar; total at the end, values inside segments; values ≥ 0
<!-- llm: omit -->
- Values: `digits` decimals, thousands separators, `unit` appended
- Negatives (not stacked): the axis includes 0; bars grow down/left from a `--fg` baseline; values outside the bar end
- `stack="percent"`: axis 0–100 %, no `max`/`scale`, segment values in % when they fit, no total
- Show later steps faintly (`ctx.preview`): later bars fully grown at `--preview-opacity`; no axis change or over-max bar shown ahead
<!-- llm: end -->

- Climate graph: `"line": {"label": "Temperature", "unit": "°C", "values": [3.2, …], "range": [-10, 30]}` over bars (with `al`, `unit`); line axis left, bar axis right; one value per group (`null` = gap); drawn one step after the bars (`step`). Same `max` and `range` across cities. Only for charts read this way by convention; otherwise use two charts
- Population pyramid: `mirror="true"`, 2 series, positive values; **the first group is at the bottom** (youngest first, unlike `orient="h"`); all in step 1. Same `max` across charts
- `line` and `mirror` hide values except in groups with `"show": "value"`
<!-- llm: omit -->
- `line`: a given `max` or `range` is kept; the other side gets the same number of ticks. If both are given and cannot share round ticks, they are drawn as written and a fitting pair is reported. No `tone: emph` on the bars (the line's colour in some themes). One series of vertical bars ≥ 0; not with `stack`, `scale`, `sig`, `err`, `mark="dot"`
- `mirror`: one max for both sides; `--series-1` and `--series-3`. Names are thinned to fit, keeping the bottom one, then groups with `show`, then `tone`. Not with `line`, `orient="v"`, `stack`, `scale`, `sig`, `err`, `mark="dot"`
<!-- llm: end -->

The demo is `demo.html`. All numbers are fictional.

Notes

- Values appear once a bar is fully grown; `count="true"` counts them up
- Series names sit on the first group's bars: keep to 2–3 series

<!-- llm: omit -->
- `examples/tmlr2026-calibration` keeps its own deck-local `components/bars/`
<!-- llm: end -->
