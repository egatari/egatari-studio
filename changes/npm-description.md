### Fixed

- npm shows a description for the package. `package.json` had no `description` or `keywords`, so npm used the top of the README, an HTML comment, as the description in search results and on the package page (handoff #172).
