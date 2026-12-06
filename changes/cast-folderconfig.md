### Fixed

- Characters (format extension `cast`): opening a single file whose `egatari.json` has no `extensions.cast` (a file from another producer) in the editor or with `egatari portable unpack` now writes the index's `extensions.cast` into the working folder's `egatari.json`, without `faces` and `timing` (the export writes them again from the narration and the audio), so the characters stay when the folder is exported again. Before, only `live` and `embed` were copied and the characters were lost. A config that already has `extensions.cast` is left as it is.
