### Fixed

- In the editor, ⌘S / Ctrl+S pressed while the focus is in the preview no longer saves at once: the focus returns to the editor and a notice says to press it again, and the second press saves. The preview runs the document's own scripts, and before, a script there could send the same request and save the file without the author pressing anything
