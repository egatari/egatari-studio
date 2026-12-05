# m-fieldmap changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.0 (components 2.25.0)

- New part (handoff #131, the e-Tax guide): a field on a document and the field on an input screen, joined by numbered boxes and a line, one pair per step. Two child images (document, then screen), `layout` row or col, the latest pair's text in a strip below. Reports a missing image, alt or size, boxes outside their image (clamped), images drawn very small and text too wide.
