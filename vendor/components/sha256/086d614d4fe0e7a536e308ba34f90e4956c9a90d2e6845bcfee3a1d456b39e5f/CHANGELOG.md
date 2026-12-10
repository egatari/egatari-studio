# m-classify2d changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.0.2 (components 2.27.0)

- The ids it writes are named with this version (classify2d-2-0-0-… → classify2d-2-0-2-…; spec §6.1 Identifiers, handoff #177).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.0.1 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.0 (components 2.13.0)

- New part: 2-D classification drawn from scikit-learn's output (tools/sk2ega.py), with no model maths in the part.
  - Regions from predict over a meshgrid, with the staircase boundary; probability and decision-function contours (contour-core) with level labels; support-vector rings.
  - Voronoi cells computed from seed points (1-NN).
  - Decision-tree splits one per step inside the parent cell, then the leaves; node ids shared with m-tree.
  - k-means: assignment and update steps, the centroids' Voronoi cells following the moving centroids; assignments and means checked.
