### Added

- Quality check: a warning when a part's data is written as an attribute the part does not read, such as `<m-bars line='{…}'>` (`partDataAttr`). The part ignored it without a word, so a line or a series was simply missing.

### Fixed

- Leftover tags such as `</narration.md>` before or after the script in an AI's reply are removed on import. They used to become spoken text, and the quality check reported an equation in the script.
