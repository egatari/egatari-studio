### Changed

- The instructions for the AI ask for slide text in words and phrases, with the sentences in the script (R-style, handoff #170). In Japanese: one thing per line, no 「。」, lines that end in a noun or a short verb phrase, 体言止め made by dropping only the final 「する」 and keeping 「が」「は」「を」, no predicate moved in front of a noun, no 「の」 between an object and its verb, and headings that are noun phrases. In English: short phrases with no final period. Text inside parts follows the same rule. The detailed instructions and the skills carry the full rule; the light (free plan) instructions carry a shorter form with the same three Japanese rules.
- The detailed instructions show how to write a narration language span `{lang:<tag>|<text>}` (handoff #169).
- The Japanese instructions' common example is now a short Japanese lesson written in the new style (two slides, a three-box `m-flow`) instead of the English one.
- When light instructions with one part set are over the size limit, the set's least-used specialized parts first get only their catalogue line, before any standard part is left out (`egatari llm-pack` names them). Every part keeps its name and data shape in the pack.

### Changed (API)

- `assemble` in `kit/core/llm-pack-assemble.mjs` (called by `buildPack`) takes `briefSet`: the parts that get only their catalogue line (light instructions only)
