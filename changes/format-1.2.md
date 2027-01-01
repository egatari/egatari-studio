### Changed

- Files now follow Egatari 1.2 (`version` 1.2 in the index and `deck-meta`), which adds named speakers and the language of passages in the script's display text. Files of versions 1.0 and 1.1 open, play and save as before. Studio 0.8 opens 1.2 files, but refuses to edit a file that has named speakers.
- The embedded player reports `formats: ["1.0", "1.1", "1.2"]` and `player: "1.2"` in its `ready` message.
