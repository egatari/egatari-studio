### Changed

- Presenter view: the slide overview (`o`) draws its thumbnails in about 30 player frames that it reuses, instead of one for every slide it has shown, so a file with many slides uses less memory. Thumbnails in view are never taken away, and those passed quickly (for example with End) are not drawn.
