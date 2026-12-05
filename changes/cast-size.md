### Added

- Characters (format extension `cast`, handoff #150): `extensions.cast.size` sets the size of the heads with `form: face` for the whole file: `small` (default, the theme's `--cast-head`), `medium` (1.5 times) or `large` (2 times). The build writes `medium` or `large` into `<html data-cast>`; the heads the player draws, the space taken from the conclusion line and the vertical columns, and the quality check's head square (`castHeadBody`, CLI and editor) follow it. Any other value is the error `castInvalid` (at `extensions.cast.size`), which leaves the characters out. `band` ignores `size`. The default `--cast-head` is 160 px (the space the slide layout leaves below the body, so a small head reaches up to the body's bottom edge), so medium and large heads are 240 and 320 px.
- Editor: File info has Character size (Small, Medium, Large) when the working folder's characters have `form: face`; changing it writes `extensions.cast.size` (Small removes it) and rebuilds.

