### Fixed

- While the version is a candidate for a new minor version (such as 0.7.0-rc.1), the install steps and the skills name `npx egatari@~0.7.0-0`, not `npx egatari@0.7.x`: npm's `0.7.x` matches no pre-release, so it found no version until 0.7.0 itself was out. `egatari doctor` names the same range in its update hint, and the release tooling sets it with the version (`X.Y.x` again at the release).
