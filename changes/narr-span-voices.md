### Changed

- AI voice in the editor, on this computer and in Colab, now reads a language span `{lang:<tag>|<text>}` with a voice for its language, chosen the same way as `egatari tts` (`voices` in `voice.json`, else `<name>_<language>` such as `bob_en`, else the script's voice), and records it in `recipe.voices`. Narration without spans gives the same audio and records as before.
