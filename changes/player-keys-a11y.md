### Added

- The player's key list (`?`) has a checkbox to turn off the single-character keys (letters, numbers and symbols: `a`, `b`, `f`, `o`, `s`, slide numbers and the others). When it is off, the arrows, Space, Enter, Esc and the toolbar buttons still work, and keys that only act where the focus is (inside a part or an open panel) are not affected. The choice is remembered on that device; in Egatari Viewer the page remembers it, and `m` (the memo view) follows it too. Where the player cannot keep it, the key list does not say it is remembered (WCAG 2.1.4)

### Fixed

- While the player's key list is open, Tab and Shift+Tab move only among its links and controls, and the toolbar behind it cannot be reached, as in the slide overview. Before, Tab left the dialog for the toolbar after the last link (WCAG 2.4.3)
