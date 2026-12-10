# m-focus changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.2 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.1 (components 2.25.1)

- Step 0 no longer leaves the overview's column empty: while the overview is hidden, the picture is centred in the element, and it moves to the left as the overview fades in.

## 2.0.0 (components 2.25.0)

- New part (handoff #131, the e-Tax guide; the zoom that left the format on 10/25 as a component effect): a child image shown whole at step 0, then one place per step, moving there in `dur` seconds (the size interpolated by ratio). A place whose aspect differs from the element's is widened around its centre, never past the picture. While zoomed, an overview of the whole with the current place framed sits in a column beside the picture (never over it); the place's name is in a strip below and `mark` frames a key spot. Reports a missing image or alt, an image over 1 MiB, boxes outside the picture (clamped), places with too few pixels for the element (blurred) and names too wide.
