// view3d 1.1.0: the shared base of 3D parts (a library part, Egatari spec §6.1; handoff #117). It requires nothing and returns
//   math      small vector and 3×3 matrix helpers (row-major arrays of 9): rot(yaw, pitch) = Rx(pitch)·Ry(yaw), mul, add,
//             sub, scl, len, nrm, cross, perp
//   context() the page's one WebGL context, shared by every 3D part (browsers keep about 16 contexts and drop the oldest; a deck
//             may have more models than that), or null where WebGL is not worth using: no WebGL, a software renderer
//             (SwiftShader, llvmpipe: about 8 ms a frame against 0.5 ms for SVG, and copying its picture reads the pixels back),
//             or failIfMajorPerformanceCaveat. Its fields: gl, gen (counts setups; buffers made in an older gen are gone), lost,
//             restored, failed, software, canvas, and program(key, vs, fs) → {program, attrib(name), uniform(name)}, compiled
//             once per gen and key
//   surface(el) the element's own 2D canvas, where a part copies the shared picture (absolute, top left, aria-hidden), or
//             null without a context. surface.size(W, H) sets its pixels (device pixel ratio up to 2) and the shared canvas's;
//             surface.present() copies the shared canvas into it; surface.show(bool). The element is told to draw again
//             (el.redraw()) when the context is lost (draw with SVG then) and when it comes back (draw with WebGL again)
//   usable(el) true while the element may draw with WebGL now: a context, not lost, not printing
//   printing(el) true between beforeprint and afterprint; el.redraw() is called at both (print draws SVG: vectors, and the
//             same picture whatever the printer's GPU)
//   rgb(el, colours) CSS colours (var(--x, fallback) included) as [r, g, b] in 0..1, resolved through a 1×1 canvas
//   orbit(el, o)  the viewer's rotation (spec §8.4 interaction state): drag with a pointer, or the arrow keys while the
//             element has focus (it gets tabindex 0; Home returns to the author's view). It is outside (i, k, t): o.at(k, ctx)
//             is called from render and drops it when the step changes or ctx.reset is set (the runtime enters a step again);
//             it never changes the step, the duration or a colour. Off in video (ctx.mode "video"), in print and with o.off.
//             Returns {yaw, pitch} (degrees, added to the author's view), at(k, ctx), reset(), active().
//             A drag and the keys it handles do not reach the player (no step keys, no link clicks); a tap (moving less
//             than 6 px) does, so a tap on a touch screen still shows the player's toolbar.
//             After a tap or a drag, and while the element has focus, five buttons at its top right turn it without a drag
//             (WCAG 2.5.7): left, right, up, down (one arrow key each) and back to the author's view. A press elsewhere
//             or a new step takes them away. A tap does not move the focus: the arrow keys stay the player's step keys. They are
//             in the DOM only while shown, at least 24 px on the screen however small the slide is (WCAG 2.5.8); never in video or in print. o.buttons: false leaves them out
egatariParts.define({name: "view3d", version: "1.1.0", requires: {}}, function(){
"use strict";

function rot(yaw, pitch){
  var a = yaw * Math.PI / 180, b = pitch * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), cb = Math.cos(b), sb = Math.sin(b);
  return [ca, 0, sa,  sb * sa, cb, -sb * ca,  -cb * sa, sb, cb * ca];
}
function mul(m, p){ return [m[0] * p[0] + m[1] * p[1] + m[2] * p[2], m[3] * p[0] + m[4] * p[1] + m[5] * p[2], m[6] * p[0] + m[7] * p[1] + m[8] * p[2]]; }
function sub(a, b){ return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]; }
function add(a, b){ return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]; }
function scl(a, s){ return [a[0] * s, a[1] * s, a[2] * s]; }
function len(a){ return Math.sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]); }
function nrm(a){ var l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; }
function cross(a, b){ return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function perp(d){ var t = Math.abs(d[0]) < 0.9 ? [1, 0, 0] : [0, 1, 0]; return nrm(cross(d, t)); }

var SHARED = null;
function context(){
  if (SHARED) return SHARED.failed ? null : SHARED;
  var cv = typeof document !== "undefined" && document.createElement ? document.createElement("canvas") : null;
  var opts = {preserveDrawingBuffer: true, antialias: true, alpha: true, premultipliedAlpha: false, failIfMajorPerformanceCaveat: true};
  var gl = cv && cv.getContext ? cv.getContext("webgl", opts) : null;
  // the caveat flag does not catch every software renderer (Chrome with --enable-unsafe-swiftshader): check its name too.
  // (An OffscreenCanvas with transferToImageBitmap was tried: losing its context crashed the page on SwiftShader.)
  var ri = gl && gl.getExtension("WEBGL_debug_renderer_info"), rn = ri ? String(gl.getParameter(ri.UNMASKED_RENDERER_WEBGL)) : "";
  if (gl && /swiftshader|llvmpipe|softpipe|software|basic render/i.test(rn)){ var lc = gl.getExtension("WEBGL_lose_context"); if (lc) lc.loseContext(); gl = null; }
  SHARED = {canvas: cv, gl: gl, users: [], gen: 0, lost: false, restored: 0, failed: !gl, software: !!rn && !gl, progs: {}, program: program};
  if (!gl) return null;
  SHARED.gen = 1;
  function each(){ SHARED.users = SHARED.users.filter(function(e){ return e.isConnected !== false; }); SHARED.users.forEach(function(e){ if (e.redraw) e.redraw(); }); }
  cv.addEventListener("webglcontextlost", function(e){ e.preventDefault(); SHARED.lost = true; each(); });
  cv.addEventListener("webglcontextrestored", function(){ SHARED.lost = false; SHARED.restored++; SHARED.gen++; SHARED.progs = {}; each(); });
  return SHARED;
}
function program(key, vs, fs){
  var S = SHARED, g = S.gl, p = S.progs[key];
  if (p) return p;
  function sh(type, src){ var s = g.createShader(type); g.shaderSource(s, src); g.compileShader(s); if (!g.getShaderParameter(s, g.COMPILE_STATUS)) throw new Error("view3d shader: " + g.getShaderInfoLog(s)); return s; }
  var pr = g.createProgram(); g.attachShader(pr, sh(g.VERTEX_SHADER, vs)); g.attachShader(pr, sh(g.FRAGMENT_SHADER, fs)); g.linkProgram(pr);
  if (!g.getProgramParameter(pr, g.LINK_STATUS)) throw new Error("view3d program: " + g.getProgramInfoLog(pr));
  var A = {}, U = {};
  p = S.progs[key] = {program: pr,
    attrib: function(n){ return n in A ? A[n] : (A[n] = g.getAttribLocation(pr, n)); },
    uniform: function(n){ return n in U ? U[n] : (U[n] = g.getUniformLocation(pr, n)); }};
  return p;
}

// print: every element that asked is drawn again at beforeprint and afterprint
function printing(el){
  if (!el._v3print){
    el._v3print = {on: false};
    var view = typeof document !== "undefined" && document.defaultView;
    if (view && view.addEventListener){
      view.addEventListener("beforeprint", function(){ el._v3print.on = true; if (el._v3print.also) el._v3print.also(); if (el.redraw) el.redraw(); });
      view.addEventListener("afterprint", function(){ el._v3print.on = false; if (el._v3print.also) el._v3print.also(); if (el.redraw) el.redraw(); });
    }
  }
  return el._v3print.on;
}

function surface(el){
  var GL = context(); if (!GL) return null;
  var cv = document.createElement("canvas"), c2 = cv.getContext ? cv.getContext("2d") : null;
  if (!c2) return null;
  cv.style.position = "absolute"; cv.style.left = "0"; cv.style.top = "0"; cv.setAttribute("aria-hidden", "true");
  el.appendChild(cv);
  GL.users.push(el);
  printing(el);
  var s = {canvas: cv, c2: c2, dpr: 1,
    size: function(W, H){
      var dpr = Math.min(2, (document.defaultView && document.defaultView.devicePixelRatio) || 1);
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = W + "px"; cv.style.height = H + "px"; s.dpr = dpr;
    },
    fit: function(){ if (GL.canvas.width !== cv.width || GL.canvas.height !== cv.height){ GL.canvas.width = cv.width; GL.canvas.height = cv.height; } },
    present: function(){ c2.clearRect(0, 0, cv.width, cv.height); c2.drawImage(GL.canvas, 0, 0); },
    show: function(on){ cv.style.display = on ? "block" : "none"; }};
  return s;
}
function usable(el){ return !!(SHARED && SHARED.gl && !SHARED.lost && !printing(el)); }

function rgb(el, colours){
  var probe = document.createElement("span"), cv = document.createElement("canvas"); cv.width = cv.height = 1;
  var c2 = cv.getContext("2d", {willReadFrequently: true}); el.appendChild(probe);
  var out = colours.map(function(c){ probe.style.color = c; c2.clearRect(0, 0, 1, 1); c2.fillStyle = "#000"; c2.fillStyle = getComputedStyle(probe).color; c2.fillRect(0, 0, 1, 1); var p = c2.getImageData(0, 0, 1, 1).data; return [p[0] / 255, p[1] / 255, p[2] / 255]; });
  probe.remove();
  return out;
}

// the viewer's rotation: degrees per pixel dragged and per arrow key (and per press of a button)
var DRAG = 0.5, KEY = 15, PITCH = 89, TAP = 6;   // TAP: px a pointer moves before a press is a drag
var SIDE = 46, MIN = 24;   // a button's side in slide px, and the least it may be on the screen (WCAG 2.5.8)
// the buttons: [name in ja, in en, yaw, pitch (null: back to the author's view), the icon's path in a 24 × 24 box]
var BUTTONS = [
  ["左へ回す", "Turn left", -KEY, 0, "M15 5l-7 7 7 7"], ["右へ回す", "Turn right", KEY, 0, "M9 5l7 7-7 7"],
  ["上へ回す", "Turn up", 0, -KEY, "M5 15l7-7 7 7"], ["下へ回す", "Turn down", 0, KEY, "M5 9l7 7 7-7"],
  ["元の向きに戻す", "Back to the first view", null, null, "M5 4v5h5M5.6 9a7.5 7.5 0 1 1-1 5"]
];
// one bar of buttons; press(yaw, pitch) is called for each press. Nothing it gets reaches the element or the player, and
// pressing keeps the focus where it was
function bar(ja, press){
  var box = document.createElement("div"), NS = "http://www.w3.org/2000/svg";
  box.className = "v3-turn";
  box.setAttribute("style", "position:absolute;right:0;top:0;z-index:2;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:6px;max-width:100%;writing-mode:horizontal-tb;touch-action:manipulation");
  BUTTONS.forEach(function(B){
    var b = document.createElement("button"), s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path");
    b.type = "button"; b.tabIndex = -1; b.title = B[ja ? 0 : 1]; b.setAttribute("aria-label", b.title);
    b.setAttribute("style", "box-sizing:border-box;flex:none;width:" + SIDE + "px;height:" + SIDE + "px;margin:0;padding:8px;border:2px solid var(--fg);border-radius:8px;background:var(--bg);color:var(--fg);cursor:pointer");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("style", "display:block;width:100%;height:100%");
    p.setAttribute("d", B[4]); p.setAttribute("fill", "none"); p.setAttribute("stroke", "currentColor"); p.setAttribute("stroke-width", "2.5"); p.setAttribute("stroke-linecap", "round"); p.setAttribute("stroke-linejoin", "round");
    s.appendChild(p); b.appendChild(s);
    b.addEventListener("click", function(){ press(B[2], B[3]); });
    box.appendChild(b);
  });
  ["pointerdown", "pointerup", "mousedown", "mouseup", "touchstart", "touchend", "click", "dblclick"].forEach(function(n){
    box.addEventListener(n, function(ev){ ev.stopPropagation(); if (n === "mousedown") ev.preventDefault(); });
  });
  return box;
}
// the slide is drawn scaled down on a small screen: the buttons grow by as much as they would fall short of MIN
function fit(el, box){
  var w = el.offsetWidth, r = el.getBoundingClientRect ? el.getBoundingClientRect().width : 0, sc = w && r ? r / w : 1;
  var side = Math.max(SIDE, Math.ceil(MIN / sc + 0.5));
  Array.prototype.forEach.call(box.children, function(b){ b.style.width = b.style.height = side + "px"; b.style.padding = Math.round(side * 8 / SIDE) + "px"; });
}
function orbit(el, o){
  o = o || {};
  var st = {yaw: 0, pitch: 0, k: null, video: false, drag: null, sel: false, focus: false, bar: null, role: null, ja: false};
  function off(){ return !!o.off || st.video || printing(el); }
  function changed(){ if (el.redraw) el.redraw(); }
  function set(y, p){ st.yaw = y; st.pitch = Math.max(-PITCH, Math.min(PITCH, p)); changed(); }
  function turn(y, p){ if (y === null){ api.reset(); changed(); } else set(st.yaw + y, st.pitch + p); }
  // the buttons, after a tap or a drag (sel) and while the element has focus. With them inside, the element is a group: the children of an image are not
  // exposed to assistive technology (voice control)
  function outside(ev){ if (!el.contains(ev.target)){ st.sel = false; buttons(); } }
  function resized(){ if (st.bar) fit(el, st.bar); }
  function buttons(){
    var on = (st.sel || st.focus) && !off() && o.buttons !== false && el.isConnected !== false;
    if (on === !!st.bar) return;
    if (on){
      st.bar = bar(st.ja, turn); el.appendChild(st.bar); resized();
      st.role = el.getAttribute("role"); if (st.role === "img") el.setAttribute("role", "group");
      document.addEventListener("pointerdown", outside, true); document.defaultView.addEventListener("resize", resized);
    } else {
      st.bar.remove(); st.bar = null;
      if (st.role === "img") el.setAttribute("role", "img");
      document.removeEventListener("pointerdown", outside, true); document.defaultView.removeEventListener("resize", resized);
    }
  }
  var api = {
    get yaw(){ return off() ? 0 : st.yaw; },
    get pitch(){ return off() ? 0 : st.pitch; },
    active: function(){ return !off() && (st.yaw !== 0 || st.pitch !== 0); },
    reset: function(){ st.yaw = 0; st.pitch = 0; st.drag = null; },
    // from render(k, t, ctx): a new step or the runtime entering the step again returns to the author's view
    at: function(k, ctx){
      ctx = ctx || {};
      st.video = ctx.mode === "video";
      if (ctx.lang !== undefined) st.ja = /^ja\b/i.test(ctx.lang || "");
      if (st.k !== k || ctx.reset){ api.reset(); st.sel = false; }
      st.k = k;
      if (el.tabIndex !== undefined) el.tabIndex = off() ? -1 : 0;
      buttons();
    }
  };
  printing(el); el._v3print.also = buttons;   // print takes the buttons away and gives them back
  if (el.addEventListener){
    if (el.style){ el.style.touchAction = "none"; }
    var stop = function(ev){ ev.stopPropagation(); };
    el.addEventListener("pointerdown", function(ev){
      if (off() || (ev.button !== undefined && ev.button !== 0)) return;
      st.drag = {id: ev.pointerId, x: ev.clientX, y: ev.clientY, yaw: st.yaw, pitch: st.pitch, moved: false};
      if (el.setPointerCapture && ev.pointerId !== undefined){ try { el.setPointerCapture(ev.pointerId); } catch (e){ /* not capturable */ } }
      ev.preventDefault(); stop(ev);
    });
    el.addEventListener("pointermove", function(ev){
      var d = st.drag; if (!d || off() || (d.id !== undefined && ev.pointerId !== d.id)) return;
      var dx = ev.clientX - d.x, dy = ev.clientY - d.y;
      if (!d.moved && dx * dx + dy * dy < TAP * TAP) return;   // not a drag yet: a tap stays a tap
      d.moved = true; tapped = 0;
      set(d.yaw + dx * DRAG, d.pitch + dy * DRAG);
      stop(ev);
    });
    // a tap (no drag) goes on to the player: a tap on a touch screen shows the player's toolbar. The end of a drag does not
    var tapped = 0;
    var end = function(ev){ var d = st.drag; st.drag = null; if (d && d.moved){ tapped = 0; stop(ev); } else tapped = 1;
      if (d && ev.type === "pointerup"){ st.sel = true; buttons(); } };
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", end);
    el.addEventListener("mousedown", stop); el.addEventListener("touchstart", stop);
    ["mouseup", "click", "dblclick", "touchend"].forEach(function(n){ el.addEventListener(n, function(ev){ if (!tapped) stop(ev); }); });
    el.addEventListener("focus", function(){ st.focus = true; buttons(); });
    el.addEventListener("blur", function(){ st.focus = false; buttons(); });
    // arrow keys only while the element itself has focus: the player's step keys are untouched elsewhere
    el.addEventListener("keydown", function(ev){
      if (off() || ev.target !== el || ev.metaKey || ev.ctrlKey || ev.altKey) return;
      var k = ev.key, dy = k === "ArrowLeft" ? -KEY : k === "ArrowRight" ? KEY : 0, dp = k === "ArrowUp" ? -KEY : k === "ArrowDown" ? KEY : 0;
      if (dy || dp) turn(dy, dp);
      else if (k === "Home") turn(null);
      else return;
      ev.preventDefault(); stop(ev);
    });
  }
  return api;
}

return {math: {rot: rot, mul: mul, add: add, sub: sub, scl: scl, len: len, nrm: nrm, cross: cross, perp: perp},
  context: context, surface: surface, usable: usable, printing: printing, rgb: rgb, orbit: orbit,
  get info(){ return SHARED ? {lost: SHARED.lost, restored: SHARED.restored, users: SHARED.users.length, failed: SHARED.failed, software: SHARED.software} : null; }};
});
