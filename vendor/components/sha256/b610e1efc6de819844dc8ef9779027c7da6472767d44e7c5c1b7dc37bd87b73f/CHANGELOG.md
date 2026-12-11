# m-callout changelog

The part's own versions (Egatari spec §6.1). Releases of the whole library are in the repository's CHANGELOG.md.

## 2.2.1 (components 2.27.0)

- The ids it writes are named with this version (callout-2-2-0-… → callout-2-2-1-…; spec §6.1 Identifiers, handoff #177).
- Requires base 1.3.1 (shape 1.0.1: data problems describe each field's type, as Egatari Studio v0.6.26 does). The drawing does not change.

## 2.2.0 (components 2.25.0)

- Touch gestures and a phone frame (handoff #131, phone procedures): a callout's `gesture` (`tap`, `double-tap`, `long-press`, `swipe-left`, `swipe-right`, `swipe-up`, `swipe-down`) draws at its circle, after the circle appears, a mark that moves for 1.2 s and then rests: rings that spread and fade (tap; two for double-tap), a ring that fills (long press), a dot running along an arrow a third of the image's short side long, kept inside the image (swipe). Earlier steps and print show the resting marks; the spoken name adds （タップ）/ (tap) and so on. `device="phone"` draws a thick rounded frame around the image, rounds the image's corners to it and centres it in its area. An unknown gesture is reported (`data`), an unknown device (`attr`). Callouts without `gesture` and images without `device` draw as before.

## 2.1.0 (components 2.16.0)

- Marks what it draws for Studio's geometry check (R-geometry, spec §8.4): each numbered circle is a mark, the leader an edge from it to its text, the number and the text its labels (the text outside), and the highlight rectangle a box. The drawing does not change.

## 2.0.1 (components 2.14.0)

- Requires base 1.3.0 (sub- and superscripts in `mtext` at 0.7 of the text, at least 17 px).

## 2.0.0 (components 2.9.0)

- New part: screen steps. A child `<img>` (alt required, a `data` report otherwise; an inlined image over 1 MiB is a `size` report) with numbered circles, leader lines that never cross and labels beside it, one per step. The size report ends with `[image bytes=N]` (the decoded size), so Studio's lesson-wide image check can skip an image already reported. The README says screenshots must not show real personal data.
