### Fixed

- In Egatari Viewer, the 全画面 (Fullscreen) button comes back when the viewer page reports fullscreen available again, even if its earlier report that fullscreen was unavailable arrived before the player's bar was built. Before, the bar left the button out when it was built and had nothing to show later. The player now always creates the button and hides it where fullscreen is unavailable; the bar and the key list look the same as before (handoff #80).
