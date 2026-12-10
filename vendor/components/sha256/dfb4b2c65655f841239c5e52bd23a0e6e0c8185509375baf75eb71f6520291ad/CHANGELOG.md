# m-folds changelog

## 2.1.3 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.2 (components 2.16.0)

- A group's name stands in the middle of its frame. Its baseline was 0.85 of the text size below the row's top, so the top of the letters stood about 5 px above the frame (Studio's svgTextBox found it in the demo's GroupKFold slide). The frames, the legend and the rows do not move.
- A cell's corner radius is never negative. In an element narrower than about 250 px the cell width went below 0 and the radius with it (`rx` -1.56 in a Windows CI run); the browser rejects a negative `rx`. The radius is now at least 0. `tools/test-shape.mjs` draws m-folds 20 px wide and checks that no `rect` has a negative `rx`, `width` or `height`.

## 2.1.1 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.1.0 (components 2.13.0)

- Per-sample splits: with `splits` (and `samples`), each sample is a cell and each row one split from a scikit-learn splitter (KFold, StratifiedKFold, GroupKFold, TimeSeriesSplit, ShuffleSplit, holdout); class colours and names, group runs, time ends; unused samples in a dashed outline.
- Checks per splitter: each sample tested once (KFold types), groups kept together, the past before the test for time series, stratified class counts, one holdout split.
- The k mode draws exactly as 2.0.1.

## 2.0.1 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.0 (components 2.6.0)

- Rotate validation folds; deterministic steps and Japanese/English labels.
- Accessible final summary, preserved author labels, data/size reports and no answer preview.
