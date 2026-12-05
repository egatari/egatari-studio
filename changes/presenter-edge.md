### Changed

- Player: on Edge, the presenter view's notice for a file opened as it is (`file://`) now points to Edge's settings (`edge://settings/content/windowManagement`, "add a site to the list of sites allowed to manage windows and enter `file:///*`") instead of Chrome's (handoff #145). Edge is told from `navigator.userAgentData.brands`, or from `Edg/` in the user agent when there are no brands.
