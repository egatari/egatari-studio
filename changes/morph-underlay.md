### Fixed

- During a morph (`data-morph`), elements that are not matched no longer leave a nearly white frame mid-transition. The next slide's elements now start fading in (0–60% of `T.morph`) before the previous slide's fade out (40–100%), so a heading band or background that both slides have stays drawn, as contract §1 and §8 say (the previous slide is drawn underneath in its final state). Before, the previous slide's elements faded out completely before the next slide's appeared, and a dark heading band (theme sumi) went white for a few frames (handoff #126).
