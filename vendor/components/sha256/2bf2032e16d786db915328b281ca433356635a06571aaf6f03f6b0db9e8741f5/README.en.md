---
summary: Lines drawn one by one on shared axes, named at their ends (no legend)
steps: largest step (default: number of series)
props:
  xr: x range
  yr: y range
  xt: x ticks
  yt: y ticks
  xf: x tick decimals
  yf: y tick decimals
  xl: x title
  yl: y title
  equal: equal units
  n: samples
  dur: draw seconds
  lw: line width
  size: text px (≥ 24; 0 = default)
example: [{"label": "Demand D", "f": "10 - x"}, {"label": "Supply S", "f": "2 + x"}, {"label": "Equilibrium", "pts": [[4, 0], [4, 6]], "dash": true}]
---

One comparison at a time: mean, median, quantiles; losses.

Series: a JSON array in a child script. One series = one step; same `step` = together.

| Field | Meaning |
|---|---|
| `label` | line name |
| `f` | expression in x (see below) |
| `pts` | points `[[x, y], …]` |
| `tone` | `term` `emph` `accent2` `muted` `fg` `series-1..4` |
| `dash` | dashed |
| `area` / `areaLabel` | shaded span `[a, b]` (several; null = edge), labels |
| `labelAt` / `anchor` / `dx` / `dy` / `ly` | name at x = `labelAt` (default: end); `anchor` `right` `left` `above` `below`; `ly` = y |

`equal`: x and y units equally long (a square for 0–1). For calibration, ROC; text beside. Keep line names short: they go to the right of the axes.

Text ticks: `xt='["Apr","May"]'` (x = 1, 2) or `[[0, "FY2023"], …]`.

`f` is arithmetic, not code: numbers, `x`, `Math` functions/constants (`sin(x)`, `PI`; no `random`), `N(x, mean, sd)`, `+ - * / % **`, comparisons, `&& || !`, `? :`. Powers: `**`. An unreadable `f` shows a card.

<!-- llm: omit -->
- `xr` and `yr` default to `[0, 1]`. When one is not written and a line goes outside it, the line is cut flat at the edge, so the part reports it per series and axis (`ctx.report`; Studio's check warns; from 2.3.0). A written range that cuts a line is taken as intended.
- `area`: shades to y = 0; several spans; rejection regions, p-values; `areaLabel` per span
Older forms (still work; not described to the AI)

- `color` = `tone`; `at` = `labelAt` (only without `labelAt`)
- `anchor` `start` `middle` `end`: raw text-anchor
- Without `step`, series i is step i + 1. Showing later steps faintly draws later lines at `--preview-opacity`
- The demo is `demo.html`. Series fields match `m-scatter` (conventions §3)
<!-- llm: end -->
