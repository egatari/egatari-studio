---
name: view3d
version: 1.1.0
kind: library
summary: 3D のパーツが共有する土台（WebGL の文脈の共有・失ったとき・GPU のない端末・印刷・学習者が回す操作）。作成者が直接は書かない
---

A library part (Egatari spec §6.1): it defines no element. 3D parts (today `m-molecule`) require it as
`requires: {view3d: "1.1.0"}` and receive:

- `math`: `rot(yaw, pitch)` (Rx(pitch)·Ry(yaw), a row-major 3×3), `mul`, `add`, `sub`, `scl`, `len`, `nrm`, `cross`, `perp`
- `context()`: the page's one WebGL context, shared by every 3D part (browsers keep about 16 contexts a page and drop the
  oldest; a lesson with one context per element lost 8 of 24 models), or `null`. It is `null` without WebGL and with a
  software renderer (SwiftShader, llvmpipe: about 8 ms a frame against 0.5 ms for SVG, and every copy reads the pixels back),
  so such devices draw with SVG. `program(key, vs, fs)` compiles once per key and per context; `gen` changes when the context
  comes back (buffers from an older `gen` are gone)
- `surface(el)`: the element's own 2D canvas, where the part copies the shared picture (`size(W, H)`, `fit()`, `present()`,
  `show(bool)`); the element's `redraw()` is called when the context is lost (draw with SVG) and when it comes back
- `usable(el)`: WebGL may be used now (a context, not lost, not printing); `printing(el)`: between `beforeprint` and
  `afterprint`, when `redraw()` is called too
- `rgb(el, colours)`: CSS colours (`var(--obj-red, #e0242b)` included) as RGB in 0..1 for the shaders
- `orbit(el, o)`: **the viewer's rotation** (spec §8.4 interaction state). A drag, or the arrow keys while the element itself
  has focus (Home: back to the author's view), adds yaw and pitch to the author's view. It is outside (i, k, t): the part calls
  `at(k, ctx)` from `render`, which drops it when the step changes or the runtime enters the step again (`ctx.reset`). It never
  changes a step, a duration or a colour; a drag and the keys it handles do not reach the player, and without focus the arrow
  keys are the player's step keys. A tap (the pointer moves less than 6 px) does reach the player: on a touch screen a tap on
  the model shows the player's toolbar, as a tap anywhere else does. After a tap or a
  drag, and while the element has focus, five buttons at its top right turn it without a drag (WCAG 2.5.7): left, right, up,
  down (the same 15° as one arrow key) and back to the author's view. A press elsewhere or a new step takes them away. A tap
  does not move the focus, so the arrow keys stay the player's step keys. They are in the DOM only while shown, are
  at least 24 px on the screen however small the slide is (WCAG 2.5.8), and
  `o.buttons: false` leaves them out (the part must then offer another way without dragging). Off in video (`ctx.mode` "video"), in print and with `o.off`

Rules for the parts that use it (handoff #117, standards 2026-11-30):

- Print and video draw with SVG at the author's view: vectors, and the same picture on any machine (WebGL pixels differ
  between GPUs). A device without a usable GPU draws the same SVG; the element says which renderer drew it
  (`data-renderer="webgl"` or `"svg"`)
- The picture depends on (k, t) only, plus the viewer's rotation until the next step is entered

`tools/test-view3d.mjs` tests it through `m-molecule`'s demo.
