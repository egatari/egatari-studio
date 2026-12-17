### Changed

- Local audio (`egatari tts`) now uses Irodori-TTS v5 (`mlx-community/Irodori-TTS-v5-Small-fp16`) for Japanese by default, instead of v4.1. The server needs mlx-audio 0.6.11 or later. Because the model is part of each step's audio cache key, the next run makes the audio of every Japanese step again. To keep v4.1, define an engine named `irodori` in `tts.json` with its url, model (`mlx-community/Irodori-TTS-v4.1-Small-fp16`) and voiceBy (`"ref"`), or use `--tts-model` for a single run
