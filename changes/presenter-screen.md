### Changed

- Player: on Chrome and Edge with a second screen (a projector) connected, p now puts the slides fullscreen on the other screen and opens the presenter view on this screen, sized to it, as a PowerPoint slide show does; before, the presenter view opened on the same screen and the main window had to be dragged to the projector and made fullscreen by hand. It uses the Window Management API (`getScreenDetails()`; the browser asks for permission to manage windows the first time). With one screen, mirroring, the permission refused, Safari, Firefox, or inside Egatari Viewer, p opens the presenter view as before. While the presenter view is open, p still only closes it; leave fullscreen with f (handoff #143).

### Added

- Player: a **Show slides on the second screen** button in the presenter view (Chrome and Edge, two or more screens, a file opened over http(s)) does the same for a presenter view that is already open (handoff #143).
