### Fixed

- Editor: a submenu (File ▸ Export) no longer closes while the mouse moves to it. Moving diagonally from Export to an item further down passed over the items below it, and the 4 px gap between Export and the submenu also counted as leaving; either closed the submenu at once. The gap is now covered, and when the mouse leaves, the submenu waits 300 ms and stays open if the mouse comes back or reaches it. Keyboard use (→, ←, Esc) is unchanged (handoff #140).
