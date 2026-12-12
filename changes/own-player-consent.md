### Fixed

- Studio asks before it plays a file in the player inside the file: a file made before 1.0, and a file whose parts need a version this Studio does not have. Studio cannot rebuild such a file, so the preview runs the file's own player, which is code from the file. Before, it started without asking unless the file also had its own parts or scripts. If you cancel, a file made before 1.0 is not opened, and a file with missing parts opens without the preview
