### Changed

- 画像を挿入… in the editor now also strips what Adobe Illustrator writes into an SVG, as it already did for Inkscape: the `<i:pgf>` element that "Preserve Illustrator Editing Capabilities" adds (a copy of the original Illustrator file inside CDATA, often larger than the drawing and not drawn), the other `i:*` elements such as `<i:pgfRef>`, the `i:*` attributes such as `i:layer`, and the then unused `xmlns:i` declaration. The drawing is unchanged: the `<switch>` that Illustrator writes still shows the same group (handoff #153).
