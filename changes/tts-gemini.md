### Added

- Local audio (`egatari tts`) can use the Gemini API. In `tts.json`, an engine with `"api": "gemini"` sends each line to the Interactions API (`POST {url}/v1beta/interactions`) with a prebuilt voice chosen by name (`voiceBy: "name"`, such as `Kore`), and sends the API key in the `x-goog-api-key` header. The narration goes to Google's servers only when you select that engine in the CLI; the editor app still keeps it on your computer. Without `api`, engines work as before (`"openai"`, `POST /v1/audio/speech`), and their audio is not made again
