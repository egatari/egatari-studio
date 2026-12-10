# m-sampling changelog

## 2.0.3 (components 2.27.0)

- Requires base 1.3.1, plot 1.1.4 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.2 (components 2.14.0)

- Requires base 1.3.0, plot 1.1.3 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.1 (components 2.7.0)

- Requires base 1.2.0 and plot 1.1.2 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.0 (components 2.6.0)

- Seeded sampling with or without replacement: named balls/proportions or numbered cards/means; four deterministic steps.
- Stacked dot plot, population marker, latest sample, Japanese/English text and accessible final summary.
- Report invalid input and insufficient space; clamp sample size and repetition limits, preserve author labels, hide answer preview.
- Space stacked text by font boxes; use nice mean ticks, omit card composition, and reserve plot height for dots of at least 5px radius.
