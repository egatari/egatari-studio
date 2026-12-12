### Fixed

- The book page written next to the build (`<name>.article.html`) copies the deck's colour variables (`--fg`, `--bg` and the others) only when their values are written with the characters of a colour (letters, digits, `#`, `%`, `.`, `,`, parentheses, `/`, `+`, `*`, `-` and spaces, with balanced parentheses, up to 200 characters). Before, a value was copied as written, so a value with `</style><script>` put a script into the page, which runs on the learner's device. The same applies to the book page that Studio exports
