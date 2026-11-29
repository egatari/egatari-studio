### Added

- `egatari tts` can select OpenAI-compatible speech engines from a personal `tts.json`, with per-run URL and model overrides, optional Bearer authentication (with a warning when the key would go over plain http to a non-local host), and support for servers that take a voice name.
- `egatari check` warns when a working folder's configuration files may contain API keys. This CLI-only warning reports the file and line.
