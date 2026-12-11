### Changed

- Quality check: an emphasis `{mark:ID|effect}` whose effect is not `underline`, `circle`, `box`, `spot` or `laser` is an error (`markEffect`, R-marks; format §8.5, handoff #185), in the command line and in Studio. It used to be only a build notice, and the player drew it as an underline
- Opening a file, Studio compares the members that both layers carry (§3.4 *Agreement of the two layers*: `format`, `version`, `contracts`, `generator`, `docId`, `sourceSha256`, `player`) and treats any difference like a source hash mismatch: it warns and makes no tier A edit. Before, only `sourceSha256` was compared. A member only one layer has (added by a later version) is not a difference
