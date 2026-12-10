# m-kakijun changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.1.1 (components 2.27.0)

- The ids it writes are named with this version (kakijun-2-0-2-… → kakijun-2-1-1-…; spec §6.1 Identifiers, handoff #177).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each stroke number's circle is a mark, the line to the stroke's start an edge from it, and the number its label; the name of a stroke's end is a haloed label outside, with its dashed line an edge. The drawing does not change.

## 2.0.3 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.2 (components 2.7.0)

- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.1 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Tier extra instead of the kokugo set (#170): kana stroke order is too narrow for a subject set, so instruction packs no longer carry it.

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "kakijun", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-kakijun"})`,
  extending `base.MotionElement` with `base.el` / `prog` / `variant` / `previewOpacity`; `static partName = "kakijun"`.
  The embedded egatari-variant block is gone (`base.variant`). The DOM is byte-identical to 1.13.0 on its demo and on
  `tools/fixtures/c2-identity/kakijun.html` at every step (tools/test-c2-identity.mjs).
- The two data blocks are now data blocks in the spec's form (egatari-spec ce96072, §6.2): `var KANA =
  /*@egatari-block stroke-meta*/{…}/*@egatari-block-end*/` (MIT; was between `// ---- BEGIN kakijun-data` and
  `// ---- END kakijun-data ----`), and `var STROKES = /* OFL-1.1 data: … */ /*@egatari-block strokes*/{…}/*@egatari-block-end*/`
  (OFL-1.1; was between `/* BEGIN OFL-1.1 data … */` and `/* END OFL-1.1 data */`), the OFL notice comment directly
  before its marker. The strokes block holds `data/kana/strokes.ofl.json`'s values with the characters as its own
  members: `"_license"` first, the file's other fields as `_source`, `_box`, `_brush`, `_format`, `_derived`, then one
  member per character (was: under `chars`). `tools/kana-embed.mjs` writes both. The licence stays `MIT AND OFL-1.1`.
- Reports instead of `console.warn("m-kakijun: …")`, all from `mount` with the 1.13.0 messages: a character without stroke
  data and ー in vertical writing `ctx.report("data", "[kakijun] …")`, `per`, `writing` or `grid` values it does not take
  `ctx.report("attr", …)`, and boxes that do not fit or small-kana labels that do not fit beside them
  `ctx.report("size", …)`. `plan()`, which gives the step count, still reads only the attributes and collects its notes
  for `mount`.
- Subset at build time (spec §6.2): `static build = {subset: [{data: "block:strokes", key: "char"}, {data:
  "block:stroke-meta", key: "char"}]}` and `static glyphs = "0123456789とめはねらい"` (the stroke numbers and ending
  labels it draws). A producer keeps only the characters the lesson uses in both blocks (`"_"` members stay) and records
  `subset: {keys, sha256}` (`tools/subset-produce.mjs` is the stand-in; `tools/test-subset.mjs`). A character a subset
  left out (e.g. after a tier A edit of `text`) is drawn plainly, like a character without data, and reported as `data`
  with "(not in this lesson's subset: …)" after the character. The stroke-meta block starts with `"_keys"`, every
  character of the published data; a producer keeps `"_"` members unchanged, so the part tells a character the subset
  left out (in `_keys`) from one without data (the 1.13.0 message, unchanged).
- The collected notes are forwarded with a literal code per `ctx.report` call (lint checks each); no change in what is
  reported.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- The part's code now runs in strict mode (1.13.0's had no `"use strict"`).
- Ids: the clip paths are renamed `kakijun-2-0-0-clip-<n>` (1.13.0: `m-kakijun-clip-<n>`), and their start-cap masks
  `kakijun-2-0-0-clip-<n>h` (1.13.0: `m-kakijun-clip-<n>h`), from the part's own counter (deterministic; spec §6.1
  Identifiers). The rewrite is in the identity test's `ID_REWRITES` (`kakijun`).

## 1.13.0

As released in the library's 1.13.0.
