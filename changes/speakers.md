### Added

- Script: named speakers. Declare them at the top of `narration.md` with `@speaker <id> <role> <name>`, then start a turn with `<name>:`. `Facilitator:` and `Peer:` join `Expert:` and `Novice:`.
- Player: in a step with two or more speakers, captions start each turn with the name of a declared speaker, or with a word for the role of the others. The presenter view and the script pane name speakers in the same way, and passages in another language are marked with that language.
- `egatari tts`: a voice for each named speaker, with `speakers` in `voice.json` or `--voices <id>=<voice>`. The Audio panel has a voice picker for each speaker, for AI voice made on this computer and in Google Colab. Read-aloud with the device's voices also gives each speaker a voice of their own when the device has enough.
- Join: speakers with the same name and role become one, ids that clash are renewed, and audio that was up to date stays so. The editor app asks for a new name when two files have speakers of the same name with different roles.
