### Added

- Quality check: `imgMeta` warns when an image embedded from the working folder still carries Exif (other than orientation), GPS, XMP, IPTC,
  text notes, SVG metadata or drawing-tool data (format §3.3); the name of the software alone, as matplotlib writes it, is not reported.
  The CLI and the editor app report it alike. Building does not strip it
- `egatari strip-meta <image> [-o out] [--replace]` removes that information the same way Insert image… does, without changing the pixels
