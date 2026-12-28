### Fixed

- `egatari video <folder | .ega.html>` accepts `--music <file>` and `--no-characters`. Before, with either option it only printed the usage.
- An `egatari` command run without the arguments it needs prints its usage as `egatari …`, not as `npm run …` or `node …`. The usage of `egatari video` also shows the form that takes a folder.
