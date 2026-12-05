### Changed

- Player: on Chrome and Edge with a second screen (a projector) connected, p now puts the slides fullscreen on the other screen and opens the presenter view on this screen, sized to it, as a PowerPoint slide show does; before, the presenter view opened on the same screen and the main window had to be dragged to the projector and made fullscreen by hand. It uses the Window Management API (`getScreenDetails()`; the browser asks for permission to manage windows the first time). With one screen, mirroring, the permission refused, Safari, Firefox, or inside Egatari Viewer, p opens the presenter view as before. While a presentation started this way is on, p (on the main window or in the presenter view) ends it: the presenter view closes and the slides leave fullscreen, back on the screen they came from. The presenter view's close button and Esc only close the presenter view; the slides stay fullscreen (handoff #143).
- Player: for a file opened as it is (`file://`), Chrome does not remember the permission, so p uses the second screen only when the permission is already granted, which takes a site exception `file:///*` in chrome://settings/content/windowManagement. Otherwise p opens the presenter view as before, and the presenter view says once how to add that exception (handoff #143).

### Added

- Player: a **Show slides on the second screen** button in the presenter view (Chrome and Edge, two or more screens, a file opened over http(s)) does the same for a presenter view that is already open (handoff #143).
