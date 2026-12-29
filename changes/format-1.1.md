### Changed

- Files now follow [Egatari 1.1](https://github.com/egatari/egatari-spec/releases/tag/v1.1.0) (`version` 1.1 in the index and `deck-meta`), which adds labels on emphasis marks. Files of version 1.0 open, play and save as before. A 1.1 file also opens in Studio 0.7.1, but that version does not know labels: its quality check reports `label=…` as an unknown effect, it may call the step's audio out of date, and a file exported again from it draws the mark as an underline without the label. The text in the script is kept.
- The embedded player reports `formats: ["1.0", "1.1"]` and `player: "1.1"` in its `ready` message.
