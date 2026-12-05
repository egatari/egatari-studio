### Fixed

- The quality check no longer reports a false "draws differently depending on call order" (`compOrder`) for a part that draws a screenshot scaled down, such as `m-focus` zooming in (handoff #144): it waits for images to decode before comparing, and when the part DOM is byte-identical and every differing pixel is on an edge of a raster image of the part (`<img>` or SVG `<image>`) in the same place in both renders, it accepts the difference as image-sampling noise over the pixel cap (listed in `renderNoise` with `image: true`)
