---
summary: Compass-and-straightedge constructions step by step (the part finds the meeting points); or a quantity that stays the same as a point moves
steps: steps: one per op; invariant: one per visit
props:
  mode: steps or invariant
  size: point names and angle values px (≥ 24)
  trail: invariant: keep earlier positions faint
  dur: s per step
example: {"points": {"A": [-3, 0], "B": [3, 0]}, "ops": [{"seg": ["A", "B"]}, {"arc": {"c": "A", "r": 4}, "note": "Arc about A"}, {"arc": {"c": "B", "r": 4}, "note": "Same radius about B"}, {"meet": ["arc1", "arc2"], "name": ["P", "Q"], "note": "They meet at P and Q"}, {"line": ["P", "Q"], "tone": "emph", "note": "PQ bisects AB at right angles"}]}
---

For school geometry: constructions (bisectors, perpendiculars), inscribed angles, angle sums. No proofs (use the text or m-flow).

Child JSON: `{"points": {name: [x, y]}, "ops": [...]}`; x right, y up, scaled to fit. **Never write meeting points**: `{"meet": [id, id], "name": ["P", "Q"]}` computes them.

- ops: `point` (`at` [x, y], or `on` a circle at `deg`), `seg`, `line`, `ray`, `circle` (`c`, `r` or `through`), `arc`, `meet`, `angle` [A, P, B], `equal`, `polygon`; any op: `note`, `tone`, `id` (default `arc1`, `line2`, …)
- `mode="invariant"`: all ops drawn; `move` a point to each `visit` (degrees on a circle, else [x, y]); `measure`: `{"angle": [A, P, B]}` or `{"sum": [[…], …]}`
- Reports: circles that do not meet (with the radius needed), unknown names (`data`); overlapping text (`layout`)

The demo is `demo.html`.

<!-- llm: omit -->
Notes

- Point names go where lines, circles and other points are farthest; angle values on the bisector
- Under preview, steps shows later ops faint; invariant shows later positions faint (no values)
- Circles that just touch meet in one point; two names then report `data`
<!-- llm: end -->
