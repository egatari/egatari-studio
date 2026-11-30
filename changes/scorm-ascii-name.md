### Fixed

- The default file name of a SCORM package (`--scorm` and the editor's **For an LMS (SCORM)…**) now uses only ASCII letters, digits, `-`, `_` and `.` (other characters in an ASCII title become `-`), because ILIAS refused a package whose name had Japanese characters. The name is the title (in the editor, the file's name) if it is ASCII, otherwise the working folder's name, otherwise `egatari-` and the first 8 characters of the docId. A name given with `-o` is used as it is. The title the LMS shows (`imsmanifest.xml`) is unchanged.
