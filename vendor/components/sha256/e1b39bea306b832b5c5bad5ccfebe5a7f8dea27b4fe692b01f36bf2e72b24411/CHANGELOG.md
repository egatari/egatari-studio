# m-map-japan changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.3.1 (components 2.27.0)

- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.3.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): an island drawn as a point, a point the author wrote and the dot of a leader are marks, a leader is an edge from its mark, and a name chip's text is a label outside its mark. The drawing does not change.

## 2.2.1 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.2.0 (components 2.11.0)

- Island names only when needed (owner decision, docs/map-design.md §4.5.1). In the default `layout="inset"`, the names of 竹島 and 尖閣諸島 are no longer written, and neither are their leader lines; the islands' shapes, points and fills are unchanged.
  - Names are written with `layout="true"`, in the 小笠原諸島 inset, or with the new `territory-islands="show"`. `"hide"` writes none.
  - The readable layer lists an island only when its name is written; 北方領土 is always listed.
  - The space a name would take is still reserved, so every other label stays where it was: with `territory-islands="show"` the map paints the same pixels as 2.1.0.

## 2.1.0 (components 2.7.0)

- Colour ramps (spec §8.4 `--ramp-1` … `--ramp-5`): on a theme with ramps, class i of `values` takes the ramp at t = i/(n−1) (base `ramp`), in the map and the legend; the legend with values and the readable list stay. Every stop falls back to the 2.0 class colour (mixed from --bg, --term and --fg), so themes without ramps give the same colours. The lightness-gap report is not made on ramp themes (the theme chooses the stops). Uses base 1.2.0 (ramp, rampStops).
- Requires base 1.2.0 (mtext keeps a lone `*` literal and draws `\*` `\_` `\^` as the character).

## 2.0.4 (components 2.5.0)

- In an English lesson the prefecture and region names, the legend ("200 to under 500", "500 and over"), the readable summary and the default aria-label are English (MLIT/GSI romanisation: Hokkaido … Okinawa; Hokkaido, Tohoku, Kanto, Chubu, Kinki, Chugoku, Shikoku, Kyushu), so assistive technology reads the lesson's language (WCAG 3.1.2). Data keys are unchanged. Japanese lessons draw the same.

## 2.0.3 (components 2.4.4)

- In an English lesson (ctx.lang not ja) the built-in names are English: Takeshima, Senkaku Islands, Okinotorishima, Minamitorishima, Chichijima, Iwo To, and the inset captions Nansei Islands / Ogasawara Islands (different scale). The Japanese names overflowed their label boxes in the English font. Japanese lessons draw the same as before.
- Declares static glyphs (built-in names, captions and figures, including the English names), so a built lesson keeps those characters when it subsets its fonts. Without them, built-in names such as Takeshima were drawn in a fallback font and overflowed their label boxes.
- In an English lesson, name and value chips are as tall as the English font's text box (Source Sans 3: 1.43 em) with the baseline set inside it. They were 32 px for 24 px text, and the quality check reported the text 3 px outside (svgTextBox). Japanese lessons draw the same as before.

## 2.0.2 (components 2.2.0)

- Requires base 1.1.0 (sub- and superscripts at least 24px, a measured text-width estimate).
- Fix: legend, caption and chip widths use base's measured textWidth in the deck's font (0.6 em before, with a second, wider 0.72 em pass for the legend, which is gone: the legend is placed once with 4 px of room). In a small element the 南西諸島 caption or the legend can now fit where it was dropped before.

## 2.0.1 (components 2.1.2)

- Fix: in a dark theme the value classes collapsed (the lightest class was set below the darkest). When --bg is darker than --fg the lightness ramp now runs the other way, from just above the background and the land colour up toward --fg, so the classes stay apart; the light theme is unchanged.
- Fix: one unknown prefecture key in `values` or `regions`, an unknown region group, a value that is not a number, or `classes` that do not increase threw, and the whole map became a placeholder. Each is now reported (`data`) and skipped (classes fall back to the quartiles), and the rest is drawn.
- Fix: the host had an aria-label but no role, so the name was never exposed. It now has role="figure" (its readable paragraph stays readable).

## 2.0.0 (components 2.0.0-rc.1 and 2.0.0)

- Moved to `egatariParts.define({name: "map-japan", version: "2.0.0", requires: {base: "1.0.0"}, element: "m-map-japan"})`,
  extending `base.MotionElement` with `base.el` / `prog` / `variant` / `previewOpacity`; `static partName = "map-japan"`.
  The DOM is byte-identical to 1.13.0 on its demo and on `tools/fixtures/c2-identity/map-japan.html` (the inset redraw,
  `layout="true"`, small elements, reported cases) at every step (tools/test-c2-identity.mjs).
- The map data (`map-japan-data`, from Natural Earth 5.1.1, public domain, with its credit lines) is byte-for-byte as in
  1.13.0.
- Variants: `base.variant(this)` instead of the embedded `egatari-variant` block.
- Drawing moved from `mount(ctx, retry)` to `draw(ctx, retry)`, called by `mount(ctx)`: the redraw without the 小笠原諸島
  inset calls `draw` again (in 2.0 the instance's `mount` is base's contained wrapper, which takes only `ctx`).
- Reports (1.13.0: `console.warn("m-map-japan: …")`, same English text, now `[map-japan] …`):
  `ctx.report("attr", …)` for a `layout`, `islands` or `show` value it does not know; `ctx.report("data", …)` for more
  than 5 classes, a value below the first class, and a point, arrow or shape in the 小笠原諸島 area that is not drawn;
  `ctx.report("size", …)` for a label with no room or overlapping another, the inset left out for lack of room and pieces
  dropped from a small element; `ctx.report("theme", …)` when the theme's colours give classes too close in lightness.
- The preview view is `ctx.preview` alone (1.13.0 also accepted `ctx.mode === "lecture"`).
- Ids: none written.

## 1.13.0

As released in the library's 1.13.0.
