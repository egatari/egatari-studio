// cast-face 1.0.1: the simple drawn faces of the cast extension (spec extensions/cast.md §2.1, handoff #148), a library part
// (Egatari spec §6.1) shared by players (the speaking character) and parts (m-chat). Three head styles (round, square, drop),
// seven expressions (neutral, happy, sad, angry, surprised, fear, relaxed), eyes open / half / closed, mouth closed / open.
// The face draws the state it is given: blinking and the mouth's timing belong to the caller (cast §2.1, §2.2). No clock,
// no randomness, no state beyond the last state drawn; colours are the character's colour role and the theme background.
//   F.make(style, {colour}) → {el, set(eye, open, expr)}   el: <svg viewBox="0 0 100 100" aria-hidden="true">
egatariParts.define({name: "cast-face", version: "1.0.1", requires: {}}, function(){
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var STYLES = ["round", "square", "drop"];
  var EXPRESSIONS = ["neutral", "happy", "sad", "angry", "surprised", "fear", "relaxed"];
  var EYES = ["open", "half", "closed"];
  // where the features sit on each head (viewBox 0 0 100 100): eye centres at 50 ± dx, ey; brows above; mouth at my
  var LAYOUT = {
    round: {head: ["circle", {cx: 50, cy: 54, r: 40}], dx: 13, ey: 52, my: 70},
    square: {head: ["rect", {x: 12, y: 14, width: 76, height: 76, rx: 14}], dx: 14, ey: 50, my: 69},
    drop: {head: ["path", {d: "M50 8C66 30 90 46 90 62A40 32 0 0 1 10 62C10 46 34 30 50 8Z"}], dx: 12, ey: 60, my: 76}
  };
  var n1 = function(v){ return String(Math.round(v * 10) / 10); };
  var P = function(){ return Array.prototype.map.call(arguments, function(a){ return typeof a === "number" ? n1(a) : a; }).join(" "); };
  // an ellipse as a path, so that every eye state is one <path>
  var oval = function(cx, cy, rx, ry){ return P("M", cx - rx, cy, "A", rx, ry, 0, 1, 0, cx + rx, cy, "A", rx, ry, 0, 1, 0, cx - rx, cy, "Z"); };

  // one eye. s = +1 for the eye on the viewer's right (its inner side is −x), −1 for the left one. → {d, fill}
  function eye(L, s, state, expr){
    var cx = 50 + s * L.dx, cy = L.ey;
    if (state === "closed") return expr === "happy" || expr === "relaxed"
      ? {d: P("M", cx - 5, cy + 1, "Q", cx, cy - 3, cx + 5, cy + 1), fill: false}          // a content arc
      : {d: P("M", cx - 5, cy, "Q", cx, cy + 2.5, cx + 5, cy), fill: false};             // a lid
    var half = state === "half";
    if (expr === "happy") return {d: P("M", cx - 5, cy + 2, "Q", cx, cy - (half ? 2 : 6), cx + 5, cy + 2), fill: false};
    var rx = 4.5, ry = 5.5;
    if (expr === "surprised"){ rx = 5.5; ry = 6.5; }
    else if (expr === "fear"){ rx = 4.5; ry = 6.2; }
    else if (expr === "angry") ry = 4.2;
    else if (expr === "sad") ry = 5;
    else if (expr === "relaxed") ry = 3.4;
    if (half) ry = Math.max(1.6, ry * 0.45);
    return {d: oval(cx, cy, rx, ry), fill: true};
  }
  // one brow: x from the outer end (o) to the inner end (i); heights relative to by (above the eye)
  function brow(L, s, expr){
    var cx = 50 + s * L.dx, by = L.ey - 11, o = cx + s * 6, i = cx - s * 6;
    switch (expr){
      case "happy": return P("M", o, by, "Q", cx, by - 4, i, by);
      case "relaxed": return P("M", o, by + 1, "Q", cx, by - 1, i, by + 1);
      case "sad": return P("M", o, by + 2, "Q", cx, by, i, by - 3);
      case "fear": return P("M", o, by, "Q", cx, by - 1, i, by - 6);
      case "angry": return P("M", o, by - 3, "L", i, by + 3);
      case "surprised": return P("M", o, by - 2, "Q", cx, by - 8, i, by - 2);
      default: return P("M", o, by, "Q", cx, by - 2, i, by);
    }
  }
  // the mouth → {d, fill}
  function mouth(L, open, expr){
    var y = L.my;
    if (!open) switch (expr){
      case "happy": return {d: P("M", 40, y - 2, "Q", 50, y + 7, 60, y - 2), fill: false};
      case "relaxed": return {d: P("M", 43, y - 1, "Q", 50, y + 4, 57, y - 1), fill: false};
      case "sad": return {d: P("M", 42, y + 3, "Q", 50, y - 4, 58, y + 3), fill: false};
      case "angry": return {d: P("M", 42, y + 2, "Q", 50, y - 2, 58, y + 2), fill: false};
      case "surprised": return {d: oval(50, y, 3.5, 4.5), fill: true};
      case "fear": return {d: P("M", 41, y + 1, "Q", 44, y - 2, 47, y + 1, "T", 53, y + 1, "T", 59, y + 1), fill: false};
      default: return {d: P("M", 43, y, "Q", 50, y + 1.5, 57, y), fill: false};
    }
    switch (expr){
      case "happy": return {d: P("M", 39, y - 3, "L", 61, y - 3, "Q", 50, y + 13, 39, y - 3, "Z"), fill: true};
      case "relaxed": return {d: P("M", 43, y - 1, "L", 57, y - 1, "Q", 50, y + 8, 43, y - 1, "Z"), fill: true};
      case "sad": return {d: P("M", 43, y + 5, "Q", 50, y - 4, 57, y + 5, "Q", 50, y + 3, 43, y + 5, "Z"), fill: true};
      case "angry": return {d: P("M", 41, y - 2, "L", 59, y - 2, "L", 56, y + 6, "L", 44, y + 6, "Z"), fill: true};
      case "surprised": return {d: oval(50, y + 1, 6, 8), fill: true};
      case "fear": return {d: P("M", 42, y, "Q", 50, y - 4, 58, y, "L", 58, y + 4, "Q", 50, y + 1, 42, y + 4, "Z"), fill: true};
      default: return {d: P("M", 42, y - 1, "Q", 50, y - 3, 58, y - 1, "Q", 50, y + 9, 42, y - 1, "Z"), fill: true};
    }
  }

  function make(style, opts){
    opts = opts || {};
    var st = STYLES.indexOf(style) >= 0 ? style : "round", L = LAYOUT[st];
    var ink = typeof opts.colour === "string" && opts.colour ? opts.colour : "var(--cast-colour)";
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("class", "cast-face");
    svg.setAttribute("data-style", st); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    // colours go in style (a var() in a presentation attribute is not resolved)
    function add(tag, a, css){ var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); if (css) e.setAttribute("style", css); svg.appendChild(e); return e; }
    add(L.head[0], L.head[1], "fill:color-mix(in srgb, " + ink + " 16%, var(--bg));stroke:" + ink + ";stroke-width:4");
    var cheekCss = "fill:color-mix(in srgb, " + ink + " 30%, var(--bg));stroke:none";
    var cheeks = [-1, 1].map(function(s){ return add("ellipse", {cx: 50 + s * (L.dx + 10), cy: L.ey + 10, rx: 5, ry: 3, opacity: 0}, cheekCss); });
    var line = "stroke:" + ink + ";stroke-width:3;stroke-linecap:round;stroke-linejoin:round;";
    var brows = [-1, 1].map(function(){ return add("path", {d: ""}, line + "fill:none"); });
    var eyes = [-1, 1].map(function(){ return add("path", {d: ""}, line); });
    var m = add("path", {d: ""}, line);
    var last = "";
    function set(eyeState, open, expr){
      var e = EYES.indexOf(eyeState) >= 0 ? eyeState : "open", x = EXPRESSIONS.indexOf(expr) >= 0 ? expr : "neutral", o = !!open;
      var key = e + "|" + o + "|" + x;
      if (key === last) return;
      last = key;
      [-1, 1].forEach(function(s, j){
        var ey = eye(L, s, e, x);
        eyes[j].setAttribute("d", ey.d);
        eyes[j].setAttribute("style", line + "fill:" + (ey.fill ? ink : "none"));
        brows[j].setAttribute("d", brow(L, s, x));
        cheeks[j].setAttribute("opacity", x === "happy" || x === "relaxed" ? 1 : 0);
      });
      var mo = mouth(L, o, x);
      m.setAttribute("d", mo.d);
      m.setAttribute("style", line + "fill:" + (mo.fill ? ink : "none"));
      svg.setAttribute("data-eye", e); svg.setAttribute("data-mouth", o ? "open" : "closed"); svg.setAttribute("data-expr", x);
    }
    set("open", false, "neutral");
    return {el: svg, style: st, set: set};
  }
  return Object.freeze({make: make, styles: Object.freeze(STYLES.slice()), expressions: Object.freeze(EXPRESSIONS.slice()), eyes: Object.freeze(EYES.slice())});
});
