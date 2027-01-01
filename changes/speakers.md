### Added

- Script: named speakers. Declare them at the top of `narration.md` with `@speaker <id> <role> <name>`, then start a turn with `<name>:`. `Facilitator:` and `Peer:` join `Expert:` and `Novice:`.
- Player: when a script declares two or more speakers, captions start every turn with the speaker's name, also in steps where only one person speaks. Turns of undeclared speakers start with a word for their role. With one declared speaker, this happens only in steps where someone else also speaks; without declarations, captions are as before. The presenter view and the script pane name speakers in the same way, and passages in another language are marked with that language.
- `egatari tts`: a voice for each named speaker, with `speakers` in `voice.json` or `--voices <id>=<voice>`. The Audio panel has a voice picker for each speaker, for AI voice made on this computer and in Google Colab. Read-aloud with the device's voices also gives each speaker a voice of their own when the device has enough.
- Join: speakers with the same name and role become one, ids that clash are renewed, and audio that was up to date stays so. The editor app asks for a new name when two files have speakers of the same name with different roles.
- Characters (`extensions.cast`): `speakers` gives each named speaker a character. Characters on the same side take turns: the one that spoke last shows.
- Editor: choose the speaker of each turn from the list, and add, rename or delete named speakers with **Speakers…** in the script panel. Renaming changes the declaration and all of that person's turns at once.
- Editor: a notice when a script with speakers is saved into a file whose player does not show their names (with **Update the player and save**), and when an older file has lines that are now read as speaker marks.
- Instructions for the AI: three or more speakers, or named ones, are written with `@speaker` instead of being reduced to two roles.

### Changed

- Editor: the Audio panel, recording mode and the script panel's next step name the roles in the language of the screen (Explainer, Questioner, …) instead of Expert and Novice.
- Japanese screens and captions: the speakers' roles are now 説明役, 質問役, 進行役 and 対話役 (説明する人 and 質問する人 before). Scripts are written as before (`Expert:`, `Novice:`).

### Fixed

- A script line, heading or speaker declaration with tens of thousands of spaces no longer makes the editor or the commands hang for seconds.
