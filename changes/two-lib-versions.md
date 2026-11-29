### Fixed

- When an Egatari file carries two versions of one parts library (for example `base` 1.0.0 and 1.3.0, each needed by a different part), the copy of `egatari.json` inside the file now records both versions as an ascending list. Before, it recorded only one of them. A name with one version is still written as a string, so other files keep their bytes. Unpacking and rebuilding already kept both versions and still does.
- Exporting no longer replaces a pinned part version that this Studio does not have with the catalogue's version. The export stops, names the part and version, and says that the original file still plays as it is. To use another version, change `components` in `egatari.json`. Previews still build with the catalogue's version and show a warning. The editor allows only narration and timing edits for such a file.
- The copy of `egatari.json` inside an Egatari file lists only the parts the file uses. Pins for unused parts stay in the working folder.
- Warnings when unpacking a file now name library parts and say that the file still plays as it is when this Studio lacks a part's version.
