# m-fieldmap changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.2 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.1 (components 2.25.1)

- The numbers no longer sit on the images (they hid the figures in the fields, such as the 2 on 3,420,000). Each number sits in a column outside its image (row: left of the document, right of the screen; col: right of both) at the height of its box; numbers that would touch are spread apart vertically around their boxes' mean height, within the image's height. The images are 46 px narrower to make room.

## 2.0.0 (components 2.25.0)

- New part (handoff #131, the e-Tax guide): a field on a document and the field on an input screen, joined by numbered boxes and a line, one pair per step. Two child images (document, then screen), `layout` row or col, the latest pair's text in a strip below. Reports a missing image, alt or size, boxes outside their image (clamped), images drawn very small and text too wide.
