### Changed

- Local audio (`egatari tts`) now uses Irodori-TTS v5 (`mlx-community/Irodori-TTS-v5-Small-fp16`) for Japanese by default, instead of v4.1. The server needs mlx-audio 0.6.11 or later. Because the model is part of each step's audio cache key, the next run makes the audio of every Japanese step again. To keep v4.1, set it as the model of an engine named `irodori` in `tts.json`
