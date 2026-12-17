// m-molecule (handoff #117): ball-and-stick molecular models in 3D. Each step turns the camera to
// the next view and may bring one molecule forward (the others fade toward the background).
// <m-molecule style="height:440px"><script type="application/json">
//   {"molecules": [{"name": "水", "atoms": [["O", 0, 0, 0], ["H", 0.76, 0.59, 0], ["H", -0.76, 0.59, 0]]}],
//    "views": [{"yaw": 0, "pitch": 0}, {"yaw": 90, "pitch": 20, "note": "横から見る"}]}
// (end of JSON)</m-molecule>
// Renderers: WebGL (default; one static vertex buffer built at mount, one draw call a frame; the camera is a uniform), or SVG
// (circles and sticks sorted by depth). The SVG renderer is used when WebGL is unavailable, while the WebGL context is lost,
// for print (vector), and when renderer="svg". Both draw from the same scene and camera, which depend on (k, t) only.
// Colours: the element colours are object colours (spec §8.4: the convention of the field, owner 2026-11-29): H --obj-white,
// C --obj-black, N --obj-blue, O --obj-red, S --obj-yellow, Cl --obj-green, P --obj-orange, …, each with a literal fallback;
// every sphere has an outline in --fg (WebGL: a rim), so white and black ones stand out on any background, and its symbol is
// written on it. Resolved to RGB for WebGL through view3d.rgb. Text (names, symbols, the note) is SVG over the canvas.
// The 3D base (shared context, loss, no GPU, print, the viewer's drag and arrow keys) is the library part view3d.
// Video and print always use SVG: the same picture on any machine (WebGL pixels differ between GPUs).
egatariParts.define({name: "molecule", version: "2.0.0", requires: {base: "1.3.1", view3d: "1.0.0"}, element: "m-molecule"}, function(deps){
"use strict";
var base = deps.base, V = deps.view3d;

// element: [display radius (Å), object colour (CPK convention), covalent radius (Å, for bonds the data leaves out)]
var ELEM = {
  H: [0.25, "white", 0.31], C: [0.36, "black", 0.76], N: [0.34, "blue", 0.71], O: [0.34, "red", 0.66], F: [0.30, "green", 0.57],
  P: [0.42, "orange", 1.07], S: [0.42, "yellow", 1.05], Cl: [0.40, "green", 1.02], Br: [0.44, "brown", 1.20], I: [0.48, "purple", 1.39],
  Na: [0.50, "purple", 1.66], K: [0.55, "purple", 2.03], Mg: [0.46, "green", 1.41], Ca: [0.52, "gray", 1.76], Si: [0.44, "gray", 1.11]
};
// object colours with literal fallbacks (spec §8.4 allows a literal of that name), then the two roles the shader needs
var OBJ = {white: "#ffffff", black: "#222222", red: "#e0242b", blue: "#1e6fd9", green: "#2e9e44", yellow: "#f5d90a", orange: "#f28c1a",
  brown: "#8b5a2b", purple: "#8e44ad", gray: "#8c8c8c", unknown: "#8c8c8c"};
var ROLES = Object.keys(OBJ).concat(["bg", "fg"]), BG = ROLES.indexOf("bg"), FG = ROLES.indexOf("fg");
var css = function(r){ return r === "unknown" ? "var(--obj-gray, " + OBJ.gray + ")" : OBJ[r] ? "var(--obj-" + r + ", " + OBJ[r] + ")" : "var(--" + r + ")"; };
// symbols on light spheres are dark, on dark spheres light (object colours keep their lightness in every theme)
var LIGHT = {white: 1, yellow: 1, orange: 1, green: 1, gray: 1, unknown: 1};
var BOND_R = 0.075, BOND_GAP = 0.1, FOV = 30, DIM = 0.72, MAXMOL = 8;
var TEXT = {
  ja: {model: "分子の模型", sep: "、", step: function(k, n){ return "（" + k + "/" + n + "）"; }, atoms: "原子の色",
    col: {white: "白", black: "黒", red: "赤", blue: "青", green: "緑", yellow: "黄", orange: "橙", brown: "茶", purple: "紫", gray: "灰", unknown: "灰"}},
  en: {model: "Molecular model", sep: ", ", step: function(k, n){ return " (" + k + "/" + n + ")"; }, atoms: "atom colours",
    col: {white: "white", black: "black", red: "red", blue: "blue", green: "green", yellow: "yellow", orange: "orange", brown: "brown", purple: "purple", gray: "grey", unknown: "grey"}}
};

// --- vector and matrix helpers from view3d (row-major arrays of 9) ---
var M = V.math, rot = M.rot, mul = M.mul, sub = M.sub, add = M.add, scl = M.scl, len = M.len, nrm = M.nrm, cross = M.cross, perp = M.perp;
function lerpAngle(a, b, s){ return a + (b - a) * s; }
// take an element out of its parent (the test harness nodes have no remove() and keep parentElement unless told)
function detach(e){ var p = e.parentElement; if (!p) return; if (typeof e.remove === "function") e.remove(); else { p.removeChild(e); e.parentElement = null; } }

// --- scene: atoms in Å, centred; molecules laid out along x unless they say where (at) ---
function buildScene(d, report){
  var mols = Array.isArray(d.molecules) ? d.molecules : [], atoms = [], bonds = [], names = [];
  if (mols.length > MAXMOL){ report("data", "[molecule] " + mols.length + " molecules; at most " + MAXMOL + " are drawn"); mols = mols.slice(0, MAXMOL); }
  var x = 0, placed = [];
  mols.forEach(function(m, mi){
    var list = (m.atoms || []).map(function(a, ai){
      var e = ELEM[a[0]];
      if (!e){ report("data", "[molecule] molecule " + (m.name || mi) + " atom " + ai + ": unknown element \"" + a[0] + "\" (write H, C, N, O, S, P, F, Cl, Br, I, Na, K, Mg, Ca, Si)"); e = [0.4, "unknown", 1.0]; }
      return {el: a[0], p: [+a[1] || 0, +a[2] || 0, +a[3] || 0], r: e[0], role: e[1], cov: e[2], mol: mi};
    });
    var c = [0, 0, 0]; list.forEach(function(a){ c = add(c, a.p); }); c = scl(c, 1 / (list.length || 1));
    var R = 0; list.forEach(function(a){ a.p = sub(a.p, c); R = Math.max(R, len(a.p) + a.r); });
    placed.push({m: m, list: list, R: R});
    var bl = Array.isArray(m.bonds) ? m.bonds : null;
    if (!bl){   // infer single bonds from distances
      bl = [];
      for (var i = 0; i < list.length; i++) for (var j = i + 1; j < list.length; j++)
        if (len(sub(list[i].p, list[j].p)) < (list[i].cov + list[j].cov) * 1.15) bl.push([i, j, 1]);
    }
    bl.forEach(function(b, bi){
      if (!(b[0] >= 0 && b[0] < list.length && b[1] >= 0 && b[1] < list.length) || b[0] === b[1]){ report("data", "[molecule] molecule " + (m.name || mi) + " bond " + bi + ": atoms " + b[0] + " and " + b[1] + " are not two of its " + list.length + " atoms (0-based)"); return; }
      placed[mi].bonds = (placed[mi].bonds || []).concat([[b[0], b[1], Math.max(1, Math.min(3, Math.round(b[2] || 1)))]]);
    });
  });
  // place: given at, else side by side along x with a gap
  var total = placed.reduce(function(s, q){ return s + 2 * q.R; }, 0) + Math.max(0, placed.length - 1) * 0.8;
  x = -total / 2;
  placed.forEach(function(q, mi){
    var at = Array.isArray(q.m.at) ? [+q.m.at[0] || 0, +q.m.at[1] || 0, +q.m.at[2] || 0] : [x + q.R, 0, 0];
    x += 2 * q.R + 0.8;
    var base0 = atoms.length;
    q.list.forEach(function(a){ a.p = add(a.p, at); atoms.push(a); });
    (q.bonds || []).forEach(function(b){ bonds.push({a: base0 + b[0], b: base0 + b[1], order: b[2], mol: mi}); });
    names.push({name: q.m.name || "", c: at, R: q.R, mol: mi});
  });
  var Rb = 0; atoms.forEach(function(a){ Rb = Math.max(Rb, len(a.p) + a.r); });
  // sticks: each bond is split at the middle (each half takes its atom's colour); double and triple bonds are parallel sticks
  // offset in the plane of a neighbouring atom (fixed in model space, so the picture depends on the camera only)
  var sticks = [];
  bonds.forEach(function(b, bi){
    var A = atoms[b.a], B = atoms[b.b], dir = nrm(sub(B.p, A.p)), off = null;
    if (b.order > 1){
      var nb = null;
      bonds.forEach(function(o){ if (nb === null && o !== b && (o.a === b.a || o.b === b.a)) nb = o.a === b.a ? o.b : o.a; });
      if (nb === null) bonds.forEach(function(o){ if (nb === null && o !== b && (o.a === b.b || o.b === b.b)) nb = o.a === b.b ? o.b : o.a; });
      var v = nb !== null ? sub(atoms[nb].p, A.p) : perp(dir);
      off = nrm(sub(v, scl(dir, v[0] * dir[0] + v[1] * dir[1] + v[2] * dir[2])));
      if (!isFinite(off[0]) || len(off) < 0.5) off = perp(dir);
    }
    var shifts = b.order === 1 ? [0] : b.order === 2 ? [-0.5, 0.5] : [-1, 0, 1];
    var r = b.order === 1 ? BOND_R : BOND_R * 0.7;
    shifts.forEach(function(s, si){
      var o = off ? scl(off, s * BOND_GAP * (b.order === 2 ? 1.6 : 1.4)) : [0, 0, 0];
      var p0 = add(A.p, o), p1 = add(B.p, o), mid = scl(add(p0, p1), 0.5);
      sticks.push({key: bi + ":" + si + ":a", p0: p0, p1: mid, r: r, role: A.role, mol: b.mol, atom: b.a});
      sticks.push({key: bi + ":" + si + ":b", p0: mid, p1: p1, r: r, role: B.role, mol: b.mol, atom: b.b});
    });
  });
  return {atoms: atoms, sticks: sticks, names: names, R: Rb || 1, nmol: placed.length, Rm: Math.max.apply(null, names.map(function(n){ return n.R; }).concat([0.5]))};
}

// --- WebGL: geometry baked once (world positions, normals, colour role, molecule) ---
var VS = [
  "attribute vec3 aP; attribute vec3 aN; attribute float aRole; attribute float aMol;",
  "uniform mat3 uR; uniform float uD; uniform vec2 uF; uniform vec2 uZ; uniform vec3 uMc[" + MAXMOL + "];",
  "varying vec3 vN; varying float vRole; varying float vMol;",
  "vec3 mc(float m){ vec3 c = vec3(0.0); for (int i = 0; i < " + MAXMOL + "; i++) if (abs(m - float(i)) < 0.5) c = uMc[i]; return c; }",
  "void main(){ vec3 c = mc(aMol); vec3 v = uR * (aP - c) + c; vN = uR * aN; vRole = aRole; vMol = aMol;",
  "  float w = uD - v.z; gl_Position = vec4(uF.x * v.x, uF.y * v.y, (w - uZ.x) / (uZ.y - uZ.x) * 2.0 * w - w, w); }"
].join("\n");
var FS = [
  "precision mediump float;",
  "uniform vec3 uC[" + ROLES.length + "]; uniform float uDim[" + MAXMOL + "];",
  "varying vec3 vN; varying float vRole; varying float vMol;",
  "vec3 role(float r){ vec3 c = uC[0]; for (int i = 1; i < " + ROLES.length + "; i++) if (abs(r - float(i)) < 0.5) c = uC[i]; return c; }",
  "float dim(float m){ float d = 0.0; for (int i = 0; i < " + MAXMOL + "; i++) if (abs(m - float(i)) < 0.5) d = uDim[i]; return d; }",
  "void main(){ vec3 n = normalize(vN); vec3 L = normalize(vec3(-0.45, 0.6, 0.66));",
  // shading that shows on black and white too (owner, Android 11/30: "no shade"): white is not clipped flat (at most 1.0 before
  // the highlight), black gets a broad grey sheen and a clear highlight
  "  float df = max(dot(n, L), 0.0); float sp = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 24.0);",
  "  vec3 b = role(vRole); float lum = dot(b, vec3(0.299, 0.587, 0.114));",
  "  vec3 c = b * (0.38 + 0.62 * df) + vec3(0.16 * (1.0 - lum) * df * df) + vec3(0.5 * sp);",
  // the outline (spec §8.4: white and black objects carry one in --fg): the rim, where the surface turns away from the viewer
  "  c = mix(c, uC[" + FG + "], 1.0 - smoothstep(0.2, 0.42, abs(n.z)));",
  "  gl_FragColor = vec4(mix(c, uC[" + BG + "], " + DIM.toFixed(2) + " * dim(vMol)), 1.0); }"
].join("\n");
function sphere(out, c, r, role, mol){
  var ns = 18, nr = 12;
  function pt(i, j){ var th = Math.PI * i / nr, ph = 2 * Math.PI * j / ns; return [Math.sin(th) * Math.cos(ph), Math.cos(th), Math.sin(th) * Math.sin(ph)]; }
  for (var i = 0; i < nr; i++) for (var j = 0; j < ns; j++){
    var a = pt(i, j), b = pt(i + 1, j), e = pt(i + 1, j + 1), f = pt(i, j + 1);
    [a, b, e, a, e, f].forEach(function(n){ out.push(c[0] + r * n[0], c[1] + r * n[1], c[2] + r * n[2], n[0], n[1], n[2], role, mol); });
  }
}
function cylinder(out, p0, p1, r, role, mol){
  var ns = 14, d = nrm(sub(p1, p0)), u = perp(d), w = cross(d, u);
  for (var j = 0; j < ns; j++){
    var a0 = 2 * Math.PI * j / ns, a1 = 2 * Math.PI * (j + 1) / ns;
    var n0 = add(scl(u, Math.cos(a0)), scl(w, Math.sin(a0))), n1 = add(scl(u, Math.cos(a1)), scl(w, Math.sin(a1)));
    var q = [[p0, n0], [p1, n0], [p1, n1], [p0, n0], [p1, n1], [p0, n1]];
    q.forEach(function(s){ var p = add(s[0], scl(s[1], r)); out.push(p[0], p[1], p[2], s[1][0], s[1][1], s[1][2], role, mol); });
  }
}

return class extends base.MotionElement {
  static partName = "molecule";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["molecules"], properties: {
      label: {type: "string"},
      molecules: {type: "array", minItems: 1, items: {type: "object", additionalProperties: false, required: ["atoms"], properties: {
        name: {type: "string"}, at: {type: "array", items: {type: "number"}},
        atoms: {type: "array", minItems: 1, items: {type: "array", minItems: 4, maxItems: 4}},
        bonds: {type: "array", items: {type: "array", minItems: 2, maxItems: 3, items: {type: "integer"}}}}}},
      views: {type: "array", items: {type: "object", additionalProperties: false, properties: {
        yaw: {type: "number"}, pitch: {type: "number"}, zoom: {type: "number"}, focus: {type: "string"}, note: {type: "string"}}}}}},
    example: {molecules: [{name: "水", atoms: [["O", 0, 0, 0], ["H", 0.76, 0.59, 0], ["H", -0.76, 0.59, 0]]}], views: [{yaw: 0, pitch: 0}, {yaw: 90, pitch: 20, note: "横から見る"}]},
    note: {en: "atoms are [element, x, y, z] in Å; bonds (optional, else from distances) are [i, j, order] with 0-based atom indices in that molecule; focus names a molecule",
           ja: "atoms は [元素, x, y, z]（Å）。bonds（省略可。なければ距離から）は [i, j, 次数] で、その分子の中の原子の番号（0 から）。focus は分子の name"},
  };
  static preview = "none";   // the steps only turn the camera: nothing to show in advance
  static props = {
    renderer: {type: "string", default: "webgl", doc: "webgl（既定）か svg"},
    key:      {type: "bool", default: true, doc: "図の上に元素の色と記号の見本を 1 行で出す（小さい球・薄い分子には記号を書かないので、色だけで元素を伝えないため）"},
    symbols:  {type: "bool", default: true, doc: "原子の記号（O、H など）を球の上に書く（球が小さい・隠れているときは書かない）"},
    dur:      {type: "number", default: 1.5, doc: "1 ステップの秒数"},
    spin:     {type: "string", default: "", doc: "each（分子ごとにその場で回す。分子が 2 つ以上のときの既定）か all（全体を 1 つとして回す。1 つのときの既定）"},
  };
  get views(){ var v = (this.data || {}).views; return Array.isArray(v) && v.length ? v : [{yaw: 0, pitch: 0}]; }
  get steps(){ return this.getAttribute("steps") !== null ? +this.getAttribute("steps") : this.views.length - 1; }
  duration(k){ return k >= 1 && k <= this.views.length - 1 ? this.props.dur : 0; }
  mount(ctx){
    var self = this, D = base, d = this.data || {};
    this.T = /^ja\b/i.test(ctx.lang || "") ? TEXT.ja : TEXT.en;
    this.scene = buildScene(d, ctx.report);
    var names = {}; this.scene.names.forEach(function(n){ if (n.name) names[n.name] = n.mol; });
    this.focusOf = function(v){ return v && v.focus !== undefined ? (v.focus in names ? names[v.focus] : -2) : -1; };
    this.views.forEach(function(v, i){ if (self.focusOf(v) === -2) ctx.report("data", "[molecule] views[" + i + "].focus \"" + v.focus + "\" is not the name of a molecule (" + Object.keys(names).join(", ") + ")"); });
    this.style.display = "block"; this.style.position = "relative";
    this.setAttribute("role", "img");
    this._authorLabel = this.getAttribute("aria-label");
    this.video = ctx.mode === "video";
    // WebGL draws into the page's shared context and copies the picture to this element's own canvas (view3d.surface);
    // without one (no WebGL, a software renderer) the element draws with SVG: the same picture, flatter
    this.surf = this.props.renderer !== "svg" && !this.video ? V.surface(this) : null;
    this.canvas = this.surf ? this.surf.canvas : null;
    // the viewer's rotation (drag, arrow keys while focused): outside (i, k, t); back to the author's view on entering a step
    this.orb = V.orbit(this);
    this.svg = D.el("svg", {"aria-hidden": "true"}); this.svg.style.position = "absolute"; this.svg.style.left = "0"; this.svg.style.top = "0"; this.svg.style.overflow = "visible";
    this.appendChild(this.svg);
    this.gModel = D.el("g", {}, this.svg); this.gText = D.el("g", {}, this.svg);
    this.pool = {};
    V.printing(this);   // print draws SVG at the author's view
    this.place(ctx);
  }
  get gl(){ return this.surf && V.usable(this) && !this._forceSvg ? V.context().gl : null; }
  // for tests and measurements: the shared context's state, and which renderer drew last
  get glInfo(){ return V.info; }
  // this element's vertices in the shared context (built again after the context comes back)
  buffer(){
    var GL = V.context(), gl = GL.gl;
    if (this.buf && this.bufGen === GL.gen) return this.buf;
    var S = this.scene, v = [];
    S.atoms.forEach(function(a){ sphere(v, a.p, a.r, ROLES.indexOf(a.role), a.mol); });
    S.sticks.forEach(function(s){ cylinder(v, s.p0, s.p1, s.r, ROLES.indexOf(s.role), s.mol); });
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.STATIC_DRAW);
    this.nVert = v.length / 8; this.bufGen = GL.gen;
    return this.buf;
  }
  // theme colours as RGB (view3d.rgb resolves any CSS colour the computed style gives, oklch included)
  rgb(){ return this.colours || (this.colours = V.rgb(this, ROLES.map(css))); }
  layout(ctx){ var W = this.clientWidth, H = this.clientHeight; if (!W || !H || (this.L && W === this.L.W && H === this.L.H)) return; this.place(ctx); this.redraw(); }
  place(ctx){
    var W = this.clientWidth, H = this.clientHeight, notes = this.views.some(function(v){ return v.note; });
    var S = this.scene, capH = notes ? 64 : 0, nameH = S.names.some(function(n){ return n.name; }) ? 44 : 0, keyW = this.props.key ? 72 : 0;
    var each = this.props.spin ? this.props.spin === "each" : S.nmol > 1;
    var fh = Math.max(1, H - capH), hw = W / 2 - 10 - keyW, hh = (fh - nameH) / 2 - 10;
    // the camera's distance and the scale (pixels per Å at that distance) fit every view: with each, a molecule turns in its own
    // bounding sphere around a fixed centre; with all, the whole scene turns in its bounding sphere. Perspective enlarges the near
    // side by d / (d − R), so the fit uses that. The scale depends on the data and the element's size only, not on (k, t)
    var d, f = Infinity;
    if (each){
      d = 4 * S.Rm;
      S.names.forEach(function(n){ f = Math.min(f, hw * (d - n.R) / (Math.abs(n.c[0]) + n.R), hh * (d - n.R) / (Math.abs(n.c[1]) + n.R)); });
    } else { d = 4 * S.R; f = Math.min(hw, hh) * (d - S.R) / S.R; }
    var px = 2 * Math.min(hw, hh);
    if (px < 120 || f / d * 0.25 < 10) ctx.report("size", "[molecule] the element is " + W + " × " + H + " px; the model gets " + Math.round(px) + " px (make it at least about " + (140 + capH + nameH) + " px high and 140 px wide)");
    // names on one row under the lowest molecule (each), else under each molecule as it turns
    var nameY = 0; if (each) S.names.forEach(function(n){ nameY = Math.max(nameY, (n.R - n.c[1]) * f / (d - n.R)); });
    this.L = {W: W, H: H, fh: fh, capH: capH, nameH: nameH, keyW: keyW, cx: W / 2, cy: (fh - nameH) / 2 + 4, d: d, f: f, each: each, nameY: nameY};
    this.svg.setAttribute("width", W); this.svg.setAttribute("height", H); this.svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    if (this.surf){ this.surf.size(W, fh); this.dpr = this.surf.dpr; }
    this.colours = null;
  }
  redraw(){ if (this._k !== undefined) this.paint(this._k, this._t, this._ctx || {}); }
  // camera and emphasis at (k, t): between views[k-1] and views[k]
  // plus the viewer's rotation, if any (none in video and print)
  cam(k, t){
    var VW = this.views, n = VW.length, kk = Math.max(0, Math.min(n - 1, k));
    var to = VW[kk], from = kk > 0 ? VW[kk - 1] : to, s = kk > 0 ? base.prog(t, 0, this.props.dur) : 1;
    var z0 = from.zoom || 1, z1 = to.zoom || 1;
    var dims = [], f0 = this.focusOf(from), f1 = this.focusOf(to);
    for (var m = 0; m < MAXMOL; m++){
      var a = f0 >= 0 && m !== f0 ? 1 : 0, b = f1 >= 0 && m !== f1 ? 1 : 0;
      dims.push(a + (b - a) * s);
    }
    var o = this.orb || {yaw: 0, pitch: 0};
    return {R: rot(lerpAngle(from.yaw || 0, to.yaw || 0, s) + o.yaw, lerpAngle(from.pitch || 0, to.pitch || 0, s) + o.pitch), zoom: z0 + (z1 - z0) * s, dims: dims, note: s >= 0.5 ? to.note : from.note, kk: kk};
  }
  proj(c, p, mol){ var L = this.L, m = L.each ? this.scene.names[mol].c : null, v = m ? add(mul(c.R, sub(p, m)), m) : mul(c.R, p), w = L.d - v[2], f = L.f * c.zoom; return {x: L.cx + f * v[0] / w, y: L.cy - f * v[1] / w, z: v[2], s: f / w}; }
  // redraw (the viewer turning the model, a lost context, print) keeps this ctx without reset
  render(k, t, ctx){ ctx = ctx || {}; this.orb.at(k, ctx); this._k = k; this._t = t; this._ctx = Object.assign({}, ctx, {reset: false, entered: false}); this.paint(k, t, ctx); }
  paint(k, t, ctx){
    var c = this.cam(k, t), useGL = !!this.gl;
    if (this.surf) this.surf.show(useGL);
    this.setAttribute("data-renderer", useGL ? "webgl" : "svg");
    if (useGL) this.drawGL(c); else this.drawSVG(c);
    if (!useGL && this.gModel.style) this.gModel.style.display = "";
    if (useGL && this.gModel.style) this.gModel.style.display = "none";
    this.drawText(c, k);
  }
  drawGL(c){
    var GL = V.context(), gl = GL.gl, L = this.L, col = this.rgb(), f = L.f * c.zoom, Rb = this.scene.R, cv = this.canvas;
    var P = GL.program("molecule-2", VS, FS), U = {};
    ["uR", "uD", "uF", "uZ", "uC", "uDim", "uMc"].forEach(function(n){ U[n] = P.uniform(n); });
    this.surf.fit();
    gl.useProgram(P.program); gl.enable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer());
    [["aP", 3, 0], ["aN", 3, 12], ["aRole", 1, 24], ["aMol", 1, 28]].forEach(function(a){ var l = P.attrib(a[0]); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, 32, a[2]); });
    var oy = Math.round((L.fh / 2 - L.cy) * this.dpr);   // shift the viewport so the model's centre sits at cy
    gl.viewport(0, oy, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    // uR as column-major mat3 (transpose of the row-major R)
    var R = c.R; gl.uniformMatrix3fv(U.uR, false, [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
    gl.uniform1f(U.uD, L.d);
    gl.uniform2f(U.uF, 2 * f / L.W, 2 * f / L.fh);
    gl.uniform2f(U.uZ, L.d - Rb * 1.5, L.d + Rb * 1.5);
    gl.uniform3fv(U.uC, [].concat.apply([], col));
    gl.uniform1fv(U.uDim, c.dims);
    var mc = []; for (var m = 0; m < MAXMOL; m++){ var n = L.each && this.scene.names[m]; mc.push(n ? n.c[0] : 0, n ? n.c[1] : 0, n ? n.c[2] : 0); }
    gl.uniform3fv(U.uMc, mc);
    gl.drawArrays(gl.TRIANGLES, 0, this.nVert);
    this.surf.present();
  }
  key(k, tag, parent){
    var e = this.pool[k];
    if (!e){ e = this.pool[k] = base.el(tag, {}, null); }
    e._used = this._gen;
    if (parent) parent.appendChild(e);
    return e;
  }
  setA(e, attrs){ for (var a in attrs){ var v = attrs[a]; if ((a === "fill" || a === "stroke") && String(v).indexOf("var(") >= 0){ e.style ? (e.style[a] = v) : e.setAttribute(a, v); if (e.getAttribute(a) !== null && e.removeAttribute) e.removeAttribute(a); } else e.setAttribute(a, v); } return e; }
  colour(role, dim){ var p = Math.round(100 - DIM * 100 * dim); return dim > 0.001 ? "color-mix(in srgb, " + css(role) + " " + p + "%, var(--bg))" : css(role); }
  drawSVG(c){
    var self = this, S = this.scene, items = [];
    this._gen = (this._gen || 0) + 1;
    S.atoms.forEach(function(a, i){ var q = self.proj(c, a.p, a.mol); items.push({z: q.z, kind: "a", i: i, q: q, a: a}); });
    S.sticks.forEach(function(s){ var q0 = self.proj(c, s.p0, s.mol), q1 = self.proj(c, s.p1, s.mol); items.push({z: (q0.z + q1.z) / 2 - 0.001, kind: "s", s: s, q0: q0, q1: q1}); });
    items.sort(function(x, y){ return x.z - y.z || (x.kind < y.kind ? -1 : 1); });
    var g = this.gModel;
    // detach all, re-append in depth order (identity kept by key)
    Object.keys(this.pool).forEach(function(k){ var e = self.pool[k]; if (k.charAt(0) !== "t") detach(e); });
    items.forEach(function(it){
      if (it.kind === "s"){
        var s = it.s, w = Math.max(1.5, 2 * s.r * (it.q0.s + it.q1.s) / 2), dim = c.dims[s.mol];
        var o = self.key("s" + s.key + "o", "line", g), e = self.key("s" + s.key, "line", g);
        self.setA(o, {x1: it.q0.x.toFixed(1), y1: it.q0.y.toFixed(1), x2: it.q1.x.toFixed(1), y2: it.q1.y.toFixed(1), "stroke-width": (w + 2).toFixed(1), stroke: self.colour("fg", Math.max(dim, 0.55)), "stroke-linecap": "butt"});
        self.setA(e, {x1: it.q0.x.toFixed(1), y1: it.q0.y.toFixed(1), x2: it.q1.x.toFixed(1), y2: it.q1.y.toFixed(1), "stroke-width": w.toFixed(1), stroke: self.colour(s.role, dim), "stroke-linecap": "round"});
      } else {
        var a = it.a, r = a.r * it.q.s, dm = c.dims[a.mol];
        var b = self.key("a" + it.i, "circle", g), h = self.key("a" + it.i + "h", "circle", g);
        self.setA(b, {cx: it.q.x.toFixed(1), cy: it.q.y.toFixed(1), r: r.toFixed(1), fill: self.colour(a.role, dm), stroke: self.colour("fg", dm), "stroke-width": 1.5});
        self.setA(h, {cx: (it.q.x - r * 0.35).toFixed(1), cy: (it.q.y - r * 0.38).toFixed(1), r: (r * 0.32).toFixed(1), fill: "var(--bg)", opacity: (0.35 * (1 - dm * 0.7)).toFixed(2)});
      }
    });
  }
  // names under each molecule, atom symbols, and the view's note
  drawText(c, k){
    var self = this, S = this.scene, L = this.L, P = this.props, D = base, g = this.gText, T = this.T, tx = [];
    Object.keys(this.pool).forEach(function(kk){ var e = self.pool[kk]; if (kk.charAt(0) === "t") detach(e); });
    // atom symbols: on spheres at least 15 px in radius whose centre no nearer sphere comes within 14 px of, 40 px from symbols already placed
    if (P.symbols){
      var q = S.atoms.map(function(a){ var p = self.proj(c, a.p, a.mol); return {x: p.x, y: p.y, z: p.z, r: a.r * p.s, a: a}; });
      var order = q.map(function(_, i){ return i; }).sort(function(i, j){ return q[j].z - q[i].z; }), placed = [];
      order.forEach(function(i){
        var A = q[i]; if (A.r < 15) return;
        if (q.some(function(B){ return B !== A && B.z > A.z && Math.hypot(B.x - A.x, B.y - A.y) < B.r + 14; })) return;
        if (placed.some(function(p){ return Math.hypot(p.x - A.x, p.y - A.y) < 40; })) return;
        // faded molecules (half way or more) carry no symbols: a symbol is either readable or not drawn
        var dm = c.dims[A.a.mol]; if (dm >= 0.5) return;
        placed.push(A);
        var col = LIGHT[A.a.role] ? css("black") : css("white");
        var e = self.key("ts" + i, "text", g);
        // a halo in the sphere's colour: the symbol reads against it whatever renderer drew the sphere (and the contrast test sees it)
        self.setA(e, {x: A.x.toFixed(1), y: (A.y + 8.5).toFixed(1), "font-size": 24, "font-weight": 700, "text-anchor": "middle", fill: col,
          stroke: css(A.a.role), "stroke-width": 3, "stroke-linejoin": "round", "paint-order": "stroke", opacity: (1 - 2 * dm).toFixed(2)});
        e.textContent = A.a.el;
        tx.push({x: A.x, y: A.y, w: 16 * A.a.el.length, h: 24, s: A.a.el});
      });
    }
    // the key: one swatch and symbol per element in the scene, in a column at the left, in a fixed order, the same in every frame
    if (L.keyW){
      var seen = {}, els = [];
      Object.keys(ELEM).forEach(function(x){ if (S.atoms.some(function(a){ return a.el === x; })) els.push(x); });
      S.atoms.forEach(function(a){ if (!ELEM[a.el] && !seen[a.el]){ seen[a.el] = 1; els.push(a.el); } });
      var rowH = 36, ky = L.cy - (els.length - 1) * rowH / 2;
      els.forEach(function(x, i){
        var role = ELEM[x] ? ELEM[x][1] : "unknown", cy = ky + i * rowH, w = D.textWidth(x, 24, {font: self});
        var ci = self.key("tkc" + i, "circle", g), te = self.key("tkt" + i, "text", g);
        self.setA(ci, {cx: 20, cy: cy.toFixed(1), r: 12, fill: css(role), stroke: "var(--fg)", "stroke-width": 1.5});
        self.setA(te, {x: 40, y: (cy + 8.5).toFixed(1), "font-size": 24, "text-anchor": "start", fill: "var(--fg)"});
        te.textContent = x;
        tx.push({x: 40 + w / 2, y: cy, w: w, h: 24, s: x});
      });
    }
    // molecule names: under the lowest point of the molecule's bounding sphere as projected now
    S.names.forEach(function(n){
      if (!n.name) return;
      var p = self.proj(c, n.c, n.mol), y = Math.min(L.fh - 12, L.each ? L.cy + L.nameY * c.zoom + 32 : p.y + n.R * p.s + 32), dm = c.dims[n.mol];
      var e = self.key("tn" + n.mol, "text", g);
      self.setA(e, {x: p.x.toFixed(1), y: y.toFixed(1), "font-size": 26, "font-weight": 700, "text-anchor": "middle", fill: dm >= 0.5 ? "var(--muted)" : "var(--fg)"});   // faded: muted, still readable
      e.textContent = n.name;
      tx.push({x: p.x, y: y - 9, w: D.textWidth(n.name, 26, {font: self}), h: 26, s: n.name});
    });
    if (L.capH){
      var note = c.note || "", e2 = self.key("tc", "text", g);
      self.setA(e2, {x: (L.W / 2).toFixed(1), y: (L.fh + L.capH / 2 + 9).toFixed(1), "font-size": 26, "text-anchor": "middle", fill: "var(--fg)"});
      e2.textContent = note;
      if (note && D.textWidth(note, 26, {font: self}) > L.W - 16 && !this._capReported && this._ctx && this._ctx.report){ this._capReported = true; this._ctx.report("size", "[molecule] the note \"" + note + "\" is wider than the element at 26 px; shorten it"); }
    }
    // accessible name: the author's, else the molecules and the current note
    if (this._authorLabel === null){
      var mol = S.names.map(function(n){ return n.name; }).filter(Boolean).join(T.sep);
      // the key in words (element and colour), so the label says what the colours mean; the renderer is not mentioned
      var ja = T.sep === "、", seenE = {}, key = [];
      // the same order as the key on screen: the fixed element order, then unknown elements as they come
      S.atoms.forEach(function(a){ seenE[a.el] = 1; });
      Object.keys(ELEM).concat(Object.keys(seenE).filter(function(x){ return !ELEM[x]; })).forEach(function(x){ if (seenE[x]) key.push(x + " " + T.col[ELEM[x] ? ELEM[x][1] : "unknown"]); });
      this.setAttribute("aria-label", T.model + (mol ? (ja ? "：" : ": ") + mol : "") + (key.length ? (ja ? "（" + T.atoms + "：" + key.join("、") + "）" : " (" + T.atoms + ": " + key.join(", ") + ")") : "") + (c.note ? (ja ? "。" : ". ") + c.note : ""));
    }
    this.textBoxes = tx;
  }
};
});
