### Changed

- Parts library 2.28.1 is the default catalogue (2.28.0 and 2.28.1 since the last release): every 2.0 part has a new patch version. `shape` 1.0.1 is the shape code of Studio v0.6.26, on `base` 1.3.1. The parts handle keys as format spec §8.4 says: a part calls `preventDefault` only for the keys it handles and never stops them from reaching the player. The parts' descriptions, and the instructions for the AI built from them, use the v0.6.26 glossary terms.
- New part `<m-molecule>` 2.0.0 (paid plan, extra set): a 3D ball-and-stick model of a molecule that turns to a new view at each step. Learners can rotate it by dragging or with the arrow keys. It is built on the new `view3d` 1.0.0 library part.
- Parts library 2.28.1 changes no part code. The parts manifest gives `<m-molecule>` its display name (Molecule model), so the editor's parts list reads it from the parts library.
