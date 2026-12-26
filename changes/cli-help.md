### Fixed

- `egatari <command> --help` (or `-h`) prints the usage of that command, written as `egatari …`, and exits with 0 for every command. `egatari build --help` used to stop with a Node.js error, `dev`, `sheet` and `comment-shots` took `--help` for a file or an unknown option, and `skills update --help` started the update.
