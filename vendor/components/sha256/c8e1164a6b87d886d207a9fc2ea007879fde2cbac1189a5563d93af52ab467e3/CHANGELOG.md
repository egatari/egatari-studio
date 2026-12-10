# m-ci changelog

## 2.0.4 (components 2.27.0)

- Requires base 1.3.1, plot 1.1.4 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.3

- Each interval sits on a whole pixel row. Before, the rows fell between pixels, so the edge row of a line was anti-aliased, and on macOS without a GPU its shade depended on the steps shown before (handoff #139: 462 px differed in the determinism test, DOM identical). Lines move by at most half a pixel.

## 2.0.2 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.1 (components 2.7.0)

- Requires base 1.2.0 and plot 1.1.2 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.0 (components 2.6.0)

- Repeated z intervals; deterministic steps and Japanese/English labels.
- Accessible final summary, preserved author labels, data/size reports and no answer preview.
