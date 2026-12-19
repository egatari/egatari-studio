# m-molecule changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.0 (not released yet)

- On the shared 3D base `view3d` 1.0.0. Element colours are object colours (`--obj-*`, spec §8.4, owner 2026-11-29) with literal fallbacks; every sphere has an outline in `--fg`; a key of the elements (`key`). The viewer turns the model by dragging or with the arrow keys while it has focus; entering a step returns to the author's view. Print and video draw with SVG. `data-renderer` says which renderer drew it.

- Prototype for handoff #117: ball-and-stick molecules, a camera view per step, a focused molecule, WebGL with one context shared by the page (copied to each element's 2D canvas) and an SVG renderer for no WebGL, a lost context and print.
