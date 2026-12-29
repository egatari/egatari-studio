### Added

- New parts `<m-chat>` and `<m-chat-choice>` (set `tools`): a conversation in speech balloons, and one in which the learner chooses what to say next and compares how the talk goes on. Names, colours and faces can come from the document's characters (`cast`).
- New part `<m-model3d>` (paid plan, extra set): a 3D model from a glTF (`.glb`) or STL file. Each step turns it, pulls its parts apart, cuts it with a plane or makes one part stand out.
- `<m-bars>` draws climate graphs (`line`: a line in another unit over the bars) and population pyramids (`mirror="true"`).
- `equal` for `<m-curves>` and `<m-scatter>`: one unit is the same length on both axes.

### Changed

- Parts library 2.29.0 is the default catalogue. No part needs dragging any more (WCAG 2.5.7): the cards of `<m-order>` also move with two presses, and `<m-molecule>` and `<m-model3d>` show buttons that turn the model after a tap on it. Drawings that use none of the new options do not change.
- The make skill's list of extra parts says in one line what each part draws.

### Fixed

- The parts list described `<m-kakijun>` as the stroke order of kanji; it draws kana only, and now says so.
