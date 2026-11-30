### Changed

- Egatari files now carry the parts registry in `<script data-egatari-registry>` and each part in its own `<script data-egatari-part="name@version">`, in dependency order and before the bundled player's script (format spec §6.1 Placement). Another player or tool can find each part without knowing how Studio writes files, and can check a part against its recorded hash by undoing the two escapes (`<\/script` and `<\!--`). Parts library 1.x components stay after the player, as before.
- `subset.sha256` in the index is now taken over the subset code before escaping, as the spec now says. Today's parts give the same values.

### Fixed

- A part in a working folder whose code contains `<\/script` or `<\!--` is not written, and the build says why: a file could not carry it so that readers get the code back. A part saved with Windows line ends (CRLF) is written with LF, as before. `components:update` refuses a parts release with such a part or with a carriage return.
