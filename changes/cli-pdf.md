### Added

- `egatari pdf <folder | deck.html | file.ega.html> [out.pdf]` saves a PDF with each slide in its final state, one 1280×720 page per slide, as the browser prints it. It uses the same browser as `egatari check` (CHROME_PATH, Chrome, Edge, then Playwright's Chromium), so nobody needs to write a PDF script with another Playwright. The default output is `<folder>/out/deck.pdf`, or `<name>.pdf` next to a built `.html` or `.ega.html`. The egatari-studio skill now uses it when asked for a PDF.
