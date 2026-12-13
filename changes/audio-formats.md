### Fixed

- An Egatari file now carries narration audio only as MP3, AAC in MP4 (`.m4a`) or WAV, the formats of the format spec (§5.1). Audio in another format (such as `.flac`, `.ogg`, `.opus`, `.webm` or `.aac`) is left out of the file, and the export names the file and shows how to convert it; those steps play without audio. Before, such audio was written under a wrong or non-standard type, and a `.webm` file made the exported file unreadable by Studio itself
