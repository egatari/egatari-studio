### Changed

- Quality check: an emphasis `{mark:ID|effect}` whose effect is not `underline`, `circle`, `box`, `spot` or `laser` is an error (`markEffect`, R-marks; format §8.5, handoff #185), in the command line and in Studio. It used to be only a build notice, and the player drew it as an underline
- Opening a file, Studio checks §3.4 *Agreement of the two layers* and treats any difference like a source hash mismatch: it warns and makes no tier A edit. It compares the members both layers carry (`format`, `version`, `contracts`, `generator`, `docId`, `sourceSha256`, `player`; a member inside them that only one layer has, added by a later version, is not a difference), the members copied from `metadata` into `deck-meta` (`license`, `copyright`, `attribution`, `creators`, `primary`; missing from one layer is a difference) and the extension data copied into `deck-extensions` (`embed`, and `cast` with its images). Before, only `sourceSha256` was compared
- A one-file export copies `metadata.primary` into `deck-meta` (§4). Only files made by Studio up to v0.7.0-rc.1 may lack it in `deck-meta` (not treated as a difference); for later files and other producers a missing `deck-meta.primary` is a difference

### Fixed

- The player draws a mark effect it does not know exactly as `underline` (format §8.5), with the underline's stroke width and opacity; it used the underline's shape with the thinner stroke of the other effects
