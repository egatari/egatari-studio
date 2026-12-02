### Fixed

- Editor: **Export working folder…** now also writes the file's record of its library parts (`.cache/unpacked/components.json`), as `npm run portable -- unpack` does, so the folder is the same as the command line's. Exporting that folder again (in the editor or with `--portable`) now stops when this Studio's copy of a recorded part version has a different hash, instead of writing different code under that version (format spec §3.3, handoff #121).
