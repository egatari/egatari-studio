### Fixed

- The quality check now finds text in a part's figure that overflows its box when the text sits in a nested group, as the number and unit of `m-kpi` do (for its rise). It looked only for a box among the text's siblings, so “852.1 M トークン” could run past its card with no warning; it now also looks in the enclosing groups up to the part's `svg` (the smallest box containing the text's centre, as before). The message now names the part and, outside `m-flow`, says to shorten the text or make the part larger instead of “a larger w”. The examples get no new warnings (handoff #137).
