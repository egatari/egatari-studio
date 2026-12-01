### Fixed

- A file whose `metadata.derivedFrom` lists two or more sources as an array is now read (format spec §3.6.1: one source is an object, several are an array of two or more). The check used to refuse the array as "not an object". An array with one source, with the same docId twice, or with an item that is not a source, is still refused.

### Changed

- The tests now confirm that a file whose `extensions.live.v` is not 1 plays as a file without live: no panel, no connection (format spec, live extension). The player already ignored such a room.
