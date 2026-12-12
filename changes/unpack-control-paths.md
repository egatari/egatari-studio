### Fixed

- `npm run portable -- unpack` and Studio's **Export working folder…** refuse a file whose source has a path inside a version control folder (`.git`, `.hg`, `.svn`, `.bzr`, `_darcs`, `CVS`, `.jj`, `.pijul`, in any case, and the Windows short name `GIT~1`), before writing anything (handoff #189). Unpacked with `--force` into an existing checkout, such a file could rewrite the repository's settings or hooks, and the next git command would run its code. Opening the file is not refused
