// m-model3d: 3D shape models read from glTF (.glb) or STL. Each step turns the
// camera to the next view, and may pull the parts apart (explode), cut the model with a plane (section) or bring one part forward.
// <m-model3d style="height:440px"><script type="application/json">
//   {"models": [{"src": "data:model/gltf-binary;base64,…"}],
//    "parts": {"歯車": {"color": "series-1", "explode": [0, 0.4, 0]}},
//    "views": [{"yaw": -30, "pitch": 20}, {"explode": 1, "note": "分けて並べる"}, {"section": {"axis": "z", "at": 0}}]}
// (end of JSON)</m-model3d>
// Files are inside the data (base64, with or without the data: prefix): a part never loads anything. glTF: triangles of every mesh
// node, with the node's transform (positions float, indices 8/16/32 bit; textures, materials, skins, animations, sparse and
// compressed data are left out, and required extensions are reported). STL: binary or ASCII, one part.
// Renderers: WebGL (one static vertex buffer; camera, per-part offsets and the plane are uniforms; the cut shows as the back
// faces in one flat colour) or SVG (triangles clipped by the plane, sorted by depth, eight shades; the cut faces last). SVG draws print, video, a
// device without a GPU and a lost context, as m-molecule does, up to SVG_MAX triangles; over that, print keeps the WebGL
// picture, and with no WebGL at all each part is its bounding box and the size is reported.
// Colours: "obj-…" (object colours, spec §8.4) or "series-…" per part, else series-1 … series-4 in turn, one per name.
// Everything on screen depends on (k, t) and the viewer's rotation (view3d.orbit) only.
egatariParts.define({name: "model3d", version: "2.0.0", requires: {base: "1.3.1", view3d: "1.1.0"}, element: "m-model3d"}, function(deps){
"use strict";
var base = deps.base, V = deps.view3d, M = V.math, rot = M.rot, mul = M.mul, sub = M.sub, add = M.add, scl = M.scl, len = M.len, nrm = M.nrm, cross = M.cross;

var MAXPART = 16, SVG_MAX = 4000, SHADES = 8, DIM = 0.72, CUT = 1.05;
var OBJ = {"obj-white": "#ffffff", "obj-black": "#222222", "obj-red": "#e0242b", "obj-blue": "#1e6fd9", "obj-green": "#2e9e44", "obj-yellow": "#f5d90a",
  "obj-orange": "#f28c1a", "obj-brown": "#8b5a2b", "obj-purple": "#8e44ad", "obj-gray": "#8c8c8c", "obj-pink": "#f27bb0"}, NSER = 4, FAR = 3;
function known(c){ return Object.prototype.hasOwnProperty.call(OBJ, c) || /^series-[1-4]$/.test(c); }
var TEXT = {
  ja: {model: "3D モデル", sep: "、", colon: "：", dot: "。", open: "（", close: "）", cut: "断面"},
  en: {model: "3D model", sep: ", ", colon: ": ", dot: ". ", open: " (", close: ")", cut: "cut"}
};
function css(c){ return OBJ[c] ? "var(--" + c + ", " + OBJ[c] + ")" : "var(--" + c + ")"; }
function detach(e){ var p = e.parentElement; if (!p) return; if (typeof e.remove === "function") e.remove(); else { p.removeChild(e); e.parentElement = null; } }

// --- reading the files ---
var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/", REV = {};
for (var bi = 0; bi < 64; bi++) REV[B64.charCodeAt(bi)] = bi;
REV[45] = 62; REV[95] = 63;   // base64url
function bytes(src){
  var s = String(src || ""), c = s.indexOf(","); if (/^data:/i.test(s) && c >= 0) s = s.slice(c + 1);
  s = s.replace(/[^A-Za-z0-9+/_-]/g, "");
  var n = Math.floor(s.length * 3 / 4), out = new Uint8Array(n), o = 0;
  for (var i = 0; i + 1 < s.length; i += 4){
    var a = REV[s.charCodeAt(i)], b = REV[s.charCodeAt(i + 1)], c2 = REV[s.charCodeAt(i + 2)], d = REV[s.charCodeAt(i + 3)];
    out[o++] = a << 2 | b >> 4; if (c2 !== undefined) out[o++] = (b & 15) << 4 | c2 >> 2; if (d !== undefined) out[o++] = (c2 & 3) << 6 | d;
  }
  return out.subarray(0, o);
}
function utf8(b){ var s = ""; for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]); try { return decodeURIComponent(escape(s)); } catch (e){ return s; } }

// every reader returns [{name, pos: [x, y, z, …] (three corners a triangle), nor: the same length or null}]
function readStl(b, name){
  var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), n = b.length >= 84 ? dv.getUint32(80, true) : -1, pos = [];
  if (n > 0 && b.length >= 84 + 50 * n){
    for (var i = 0; i < n; i++) for (var v = 0; v < 9; v++) pos.push(dv.getFloat32(84 + 50 * i + 12 + 4 * v, true));
  } else {
    var re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, m, s = utf8(b);
    while ((m = re.exec(s))) pos.push(+m[1], +m[2], +m[3]);
    pos.length -= pos.length % 9;
  }
  if (!pos.length || !pos.every(isFinite)) throw new Error("not an STL file with triangles");
  return [{name: name || "", pos: pos, nor: null}];   // STL normals are often wrong: compute them from the corners
}
var COMP = {5120: ["getInt8", 1], 5121: ["getUint8", 1], 5122: ["getInt16", 2], 5123: ["getUint16", 2], 5125: ["getUint32", 4], 5126: ["getFloat32", 4]};
var NUM = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4};
function matOf(nd){   // column-major 4×4
  if (nd.matrix) return nd.matrix;
  var t = nd.translation || [0, 0, 0], q = nd.rotation || [0, 0, 0, 1], s = nd.scale || [1, 1, 1], x = q[0], y = q[1], z = q[2], w = q[3];
  return [(1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0, t[0], t[1], t[2], 1];
}
function mm(a, b){ var o = []; for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++){ var s = 0; for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o.push(s); } return o; }
function xf(m, p, w){ return [m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12] * w, m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13] * w, m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14] * w]; }
function readGlb(b, report){
  var dv = new DataView(b.buffer, b.byteOffset, b.byteLength), end = Math.min(b.length, dv.getUint32(8, true)), o = 12, js = null, bin = null;
  while (o + 8 <= end){ var ln = dv.getUint32(o, true), ty = dv.getUint32(o + 4, true); if (ty === 0x4E4F534A) js = b.subarray(o + 8, o + 8 + ln); else if (ty === 0x004E4942 && !bin) bin = o + 8; o += 8 + ln + (4 - ln % 4) % 4; }
  if (!js) throw new Error("no JSON chunk");
  var g = JSON.parse(utf8(js));
  (g.extensionsRequired || []).forEach(function(x){ report("data", "[model3d] the glTF needs the extension " + x + ", which this part does not read; export it without that extension"); });
  function acc(i){
    var a = g.accessors[i], bv = g.bufferViews[a.bufferView], c = COMP[a.componentType], n = NUM[a.type], st = bv.byteStride || c[1] * n, base0 = bin + (bv.byteOffset || 0) + (a.byteOffset || 0), out = [];
    if (a.sparse || (g.buffers[bv.buffer] || {}).uri) throw new Error("sparse accessors and buffers outside the .glb are not read");
    for (var j = 0; j < a.count; j++) for (var k = 0; k < n; k++) out.push(dv[c[0]](base0 + j * st + k * c[1], true));
    return out;
  }
  var out = [];
  function walk(i, m, depth){
    if (depth > 32) return;
    var nd = g.nodes[i], w = mm(m, matOf(nd));
    // normals turn with the inverse transpose (the cofactors); a mirrored node (negative determinant) reads its triangles the other way round
    var A = [w[0], w[1], w[2]], B = [w[4], w[5], w[6]], C = [w[8], w[9], w[10]], cf = [cross(B, C), cross(C, A), cross(A, B)];
    var sg = A[0] * cf[0][0] + A[1] * cf[0][1] + A[2] * cf[0][2] < 0 ? -1 : 1, turn = sg < 0 ? [0, 2, 1] : [0, 1, 2];
    var norm = function(v){ return scl(add(add(scl(cf[0], v[0]), scl(cf[1], v[1])), scl(cf[2], v[2])), sg); };
    if (nd.mesh !== undefined){
      var me = g.meshes[nd.mesh], P = {name: nd.name || me.name || "", pos: [], nor: []};
      me.primitives.forEach(function(pr){
        if (pr.mode !== undefined && pr.mode !== 4){ report("data", "[model3d] a mesh of \"" + P.name + "\" is not triangles (mode " + pr.mode + ") and is left out"); return; }
        var p = acc(pr.attributes.POSITION), n = pr.attributes.NORMAL !== undefined ? acc(pr.attributes.NORMAL) : null;
        var ix = pr.indices !== undefined ? acc(pr.indices) : p.map(function(_, q){ return q; }).slice(0, p.length / 3);
        if (!p.every(isFinite) || (n && (n.length !== p.length || !n.every(isFinite)))) throw new Error("the positions or normals of \"" + P.name + "\" are not all numbers");
        if (ix.some(function(q){ return q * 3 >= p.length; })) throw new Error("\"" + P.name + "\" points to a corner it does not have");
        for (var t = 0; t + 2 < ix.length; t += 3){
          var tri = turn.map(function(q){ return xf(w, p.slice(ix[t + q] * 3, ix[t + q] * 3 + 3), 1); });
          tri.forEach(function(v){ P.pos.push(v[0], v[1], v[2]); });
          var nn = n ? turn.map(function(q){ return nrm(norm(n.slice(ix[t + q] * 3, ix[t + q] * 3 + 3))); }) : null;
          if (!nn){ var fn = nrm(cross(sub(tri[1], tri[0]), sub(tri[2], tri[0]))); nn = [fn, fn, fn]; }
          nn.forEach(function(v){ P.nor.push(v[0], v[1], v[2]); });
        }
      });
      if (P.pos.length) out.push(P);
    }
    (nd.children || []).forEach(function(c){ walk(c, w, depth + 1); });
  }
  var sc = (g.scenes || [])[g.scene || 0], id = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  (sc ? sc.nodes : (g.nodes || []).map(function(_, i){ return i; })).forEach(function(i){ walk(i, id, 0); });
  if (!out.length) throw new Error("no triangles");
  return out;
}

// --- the scene: parts centred on the assembled model, their colours and the way each moves when exploded ---
function buildScene(d, report){
  var parts = [], over = d.parts || {};
  (Array.isArray(d.models) ? d.models : []).forEach(function(m, mi){
    var list = [];
    try {
      var b = bytes(m.src);
      list = b.length > 12 && b[0] === 0x67 && b[1] === 0x6C && b[2] === 0x54 && b[3] === 0x46 ? readGlb(b, report) : readStl(b, m.name);
    } catch (e){ report("data", "[model3d] models[" + mi + "]: " + e.message + " (give a .glb or an STL file as base64)"); }
    list.forEach(function(p){ p.color = m.color; p.explode = m.explode; parts.push(p); });
  });
  Object.keys(over).forEach(function(n){ if (!parts.some(function(p){ return p.name === n; })) report("data", "[model3d] parts \"" + n + "\" is not the name of a part (" + parts.map(function(p){ return p.name; }).filter(Boolean).join(", ") + ")"); });
  if (parts.length > MAXPART){ report("data", "[model3d] " + parts.length + " parts; at most " + MAXPART + " are drawn"); parts = parts.slice(0, MAXPART); }
  var lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  function grow(p, a, b){ for (var i = 0; i < p.length; i += 3) for (var j = 0; j < 3; j++){ a[j] = Math.min(a[j], p[i + j]); b[j] = Math.max(b[j], p[i + j]); } }
  parts.forEach(function(p){ p.lo = [Infinity, Infinity, Infinity]; p.hi = [-Infinity, -Infinity, -Infinity]; grow(p.pos, p.lo, p.hi); for (var j = 0; j < 3; j++){ lo[j] = Math.min(lo[j], p.lo[j]); hi[j] = Math.max(hi[j], p.hi[j]); } });
  if (!parts.length){ lo = [-1, -1, -1]; hi = [1, 1, 1]; }
  // work in units of the model's half diagonal: whatever the file's unit (m in glTF, usually mm in STL), numbers stay near 1
  var c = scl(add(lo, hi), 0.5), u = len(sub(hi, lo)) / 2 || 1, nT = 0, uniq = [];
  parts.forEach(function(p, pi){
    var o = over[p.name] || {}, i;
    for (i = 0; i < p.pos.length; i += 3) for (var j = 0; j < 3; j++) p.pos[i + j] = (p.pos[i + j] - c[j]) / u;
    p.lo = scl(sub(p.lo, c), 1 / u); p.hi = scl(sub(p.hi, c), 1 / u);
    if (!p.nor){ p.nor = []; for (i = 0; i < p.pos.length; i += 9){ var a = p.pos.slice(i, i + 3), b = p.pos.slice(i + 3, i + 6), e = p.pos.slice(i + 6, i + 9), n = nrm(cross(sub(b, a), sub(e, a))); for (var q = 0; q < 3; q++) p.nor.push(n[0], n[1], n[2]); } }
    // parts with the same name (bolts) are one thing: one default colour, one line in the key
    var id = p.name || "#" + pi; if (uniq.indexOf(id) < 0) uniq.push(id);
    var def = "series-" + (uniq.indexOf(id) % NSER + 1), col = o.color || p.color || def;
    if (!known(col)){ report("data", "[model3d] part \"" + p.name + "\": color \"" + col + "\" is not one of " + Object.keys(OBJ).join(", ") + ", series-1 … series-" + NSER); col = def; }
    p.color = col;
    // explode: given in lengths of the model's diagonal (whatever the file's unit), else away from the centre by 1.2 times the distance of the part's middle
    var ex = o.explode || p.explode;
    p.shift = Array.isArray(ex) ? scl([+ex[0] || 0, +ex[1] || 0, +ex[2] || 0], 2) : scl(add(p.lo, p.hi), 0.6);
    if (len(p.shift) > 2 * FAR) report("size", "[model3d] part \"" + p.name + "\": explode [" + ex.join(", ") + "] moves it more than " + FAR + " times the model's diagonal, so the model gets very small (1 is the diagonal, not a length in the file)");
    p.n = p.pos.length / 9; nT += p.n; p.far = support(p.pos);
  });
  return {parts: parts, n: nT, half: scl(sub(hi, lo), 0.5 / u)};
}

// the corners farthest out in 98 directions (the outside of a 5×5×5 grid): enough to find the model's outline on screen without going through every corner
function support(pos){
  var best = [], seen = {}, out = [];
  for (var a = -2; a <= 2; a++) for (var b = -2; b <= 2; b++) for (var c = -2; c <= 2; c++) if (Math.max(Math.abs(a), Math.abs(b), Math.abs(c)) === 2) best.push({d: [a, b, c], m: -Infinity, i: 0});
  best.forEach(function(q){
    var x = q.d[0], y = q.d[1], z = q.d[2];
    for (var i = 0; i < pos.length; i += 3){ var m = pos[i] * x + pos[i + 1] * y + pos[i + 2] * z; if (m > q.m){ q.m = m; q.i = i; } }
    if (!seen[q.i]){ seen[q.i] = 1; out.push(pos.slice(q.i, q.i + 3)); }
  });
  return out;
}

// --- WebGL ---
var VS = [
  "attribute vec3 aP; attribute vec3 aN; attribute float aI;",
  "uniform mat3 uR; uniform float uD; uniform vec2 uF; uniform vec2 uO; uniform vec2 uZ; uniform vec3 uS[" + MAXPART + "];",
  "varying vec3 vN; varying vec3 vM; varying float vI;",
  "vec3 pick(float m){ vec3 c = vec3(0.0); for (int i = 0; i < " + MAXPART + "; i++) if (abs(m - float(i)) < 0.5) c = uS[i]; return c; }",
  // the plane cuts the assembled model, so it is tested before the parts move apart
  "void main(){ vM = aP; vec3 v = uR * (aP + pick(aI)); vN = uR * aN; vI = aI;",
  "  float w = uD - v.z; gl_Position = vec4(uF.x * v.x + uO.x * w, uF.y * v.y + uO.y * w, ((uZ.y + uZ.x) * w - 2.0 * uZ.x * uZ.y) / (uZ.y - uZ.x), w); }"
].join("\n");
var FS = [
  "precision mediump float;",
  "uniform vec4 uC[" + MAXPART + "]; uniform vec3 uBg; uniform vec3 uCut; uniform vec4 uP; uniform float uSec;",
  "varying vec3 vN; varying vec3 vM; varying float vI;",
  "vec4 part(float r){ vec4 c = uC[0]; for (int i = 1; i < " + MAXPART + "; i++) if (abs(r - float(i)) < 0.5) c = uC[i]; return c; }",
  "void main(){ if (uSec > 0.5 && dot(vM, uP.xyz) > uP.w) discard;",
  "  vec4 pc = part(vI); vec3 n = normalize(vN); vec3 c;",
  "  if (uSec > 0.5 && !gl_FrontFacing) c = mix(pc.rgb, uCut, 0.5);",
  "  else { if (!gl_FrontFacing) n = -n; vec3 L = normalize(vec3(-0.45, 0.6, 0.66)); float df = max(dot(n, L), 0.0); float sp = pow(max(dot(n, normalize(L + vec3(0.0, 0.0, 1.0))), 0.0), 32.0);",
  "    float lum = dot(pc.rgb, vec3(0.299, 0.587, 0.114)); c = pc.rgb * (0.4 + 0.6 * df) + vec3(0.14 * (1.0 - lum) * df * df) + vec3(0.25 * sp); }",
  "  gl_FragColor = vec4(mix(c, uBg, pc.a), 1.0); }"
].join("\n");

return class extends base.MotionElement {
  static partName = "model3d";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["models"], properties: {
      label: {type: "string"},
      models: {type: "array", minItems: 1, items: {type: "object", additionalProperties: false, required: ["src"], properties: {
        src: {type: "string"}, name: {type: "string"}, color: {type: "string"}, explode: {type: "array", minItems: 3, maxItems: 3, items: {type: "number"}}}}},
      parts: {type: "object", additionalProperties: {type: "object", additionalProperties: false, properties: {
        color: {type: "string"}, explode: {type: "array", minItems: 3, maxItems: 3, items: {type: "number"}}}}},
      views: {type: "array", items: {type: "object", additionalProperties: false, properties: {
        yaw: {type: "number"}, pitch: {type: "number"}, zoom: {type: "number"}, focus: {type: "string"}, explode: {type: "number"}, note: {type: "string"},
        section: {type: "object", additionalProperties: false, required: ["axis"], properties: {axis: {enum: ["x", "y", "z"]}, at: {type: "number"}}}}}}}},
    example: {models: [{src: "data:model/stl;base64,…", name: "歯車"}], views: [{yaw: 0, pitch: 20}, {yaw: 60, pitch: 20, section: {axis: "x", at: 0}, note: "真ん中で切る"}]},
    note: {en: "src is a .glb or STL file as base64; parts sets colour and explode by node name (explode [x, y, z] in lengths of the model's diagonal, e.g. 0.4); explode in views is 0..1; section cuts at axis = at (−1..1 of the half size) and removes the side toward the viewer",
           ja: "src は .glb か STL の base64。parts はノードの名前ごとの色と動く向き（モデルの対角線の長さを 1 とする。例 0.4）。views の explode は 0〜1、section は軸の at（半分の大きさに対する −1〜1）で切って見ている側を外す"},
  };
  static preview = "none";
  static props = {
    renderer: {type: "string", default: "webgl", doc: "webgl（既定）か svg"},
    key:      {type: "bool", default: true, doc: "形の色と名前の見本を左に 1 列で出す（名前が 2 つ以上のとき）"},
    dur:      {type: "number", default: 1.5, doc: "1 ステップの秒数"},
  };
  get views(){ var v = (this.data || {}).views; return Array.isArray(v) && v.length ? v : [{yaw: -30, pitch: 20}]; }
  get steps(){ return this.getAttribute("steps") !== null ? +this.getAttribute("steps") : this.views.length - 1; }
  duration(k){ return k >= 1 && k <= this.views.length - 1 ? this.props.dur : 0; }
  mount(ctx){
    var self = this, d = this.data || {};
    this.T = /^ja\b/i.test(ctx.lang || "") ? TEXT.ja : TEXT.en;
    this.scene = buildScene(d, ctx.report);
    var S = this.scene, names = S.parts.map(function(p){ return p.name; });
    this.views.forEach(function(v, i){
      if (v.focus !== undefined && names.indexOf(v.focus) < 0) ctx.report("data", "[model3d] views[" + i + "].focus \"" + v.focus + "\" is not the name of a part (" + names.filter(Boolean).join(", ") + ")");
      if (v.section && !/^[xyz]$/.test(v.section.axis)) ctx.report("data", "[model3d] views[" + i + "].section.axis is x, y or z");
    });
    // the radius that holds the model in every view, pulled apart as far as any view asks
    var ex = Math.max.apply(null, this.views.map(function(v){ return Math.max(0, +v.explode || 0); })), R = 0;
    S.parts.forEach(function(p){ for (var i = 0; i < 8; i++){ var q = [i & 1 ? p.hi[0] : p.lo[0], i & 2 ? p.hi[1] : p.lo[1], i & 4 ? p.hi[2] : p.lo[2]]; R = Math.max(R, len(q), len(add(q, scl(p.shift, ex)))); } });
    S.R = R || 1;
    this.style.display = "block"; this.style.position = "relative"; this.setAttribute("role", "img");
    this._authorLabel = this.getAttribute("aria-label");
    this.video = ctx.mode === "video";
    this.surf = this.props.renderer !== "svg" && !(this.video && S.n <= SVG_MAX) ? V.surface(this) : null;
    this.orb = V.orbit(this);
    this.svg = base.el("svg", {"aria-hidden": "true"}); this.svg.style.position = "absolute"; this.svg.style.left = "0"; this.svg.style.top = "0"; this.svg.style.overflow = "visible";
    this.appendChild(this.svg);
    this.gModel = base.el("g", {}, this.svg); this.gText = base.el("g", {}, this.svg);
    this.paths = []; this.txt = {};
    V.printing(this);
    this.place(ctx);
  }
  // WebGL now? In print a model small enough is drawn with SVG (vectors); a larger one keeps the WebGL picture
  get gl(){
    if (!this.surf || this._forceSvg) return null;
    var c = V.context(); if (!c || !c.gl || c.lost) return null;
    return V.printing(this) && this.scene.n <= SVG_MAX ? null : c.gl;
  }
  get glInfo(){ return V.info; }
  buffer(){
    var GL = V.context(), gl = GL.gl, S = this.scene;
    if (this.buf && this.bufGen === GL.gen) return this.buf;
    var v = new Float32Array(S.n * 3 * 7), o = 0;
    S.parts.forEach(function(p, pi){ for (var i = 0; i < p.pos.length; i += 3){ v[o++] = p.pos[i]; v[o++] = p.pos[i + 1]; v[o++] = p.pos[i + 2]; v[o++] = p.nor[i]; v[o++] = p.nor[i + 1]; v[o++] = p.nor[i + 2]; v[o++] = pi; } });
    this.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    this.bufGen = GL.gen;
    return this.buf;
  }
  layout(ctx){ var W = this.clientWidth, H = this.clientHeight; if (!W || !H || (this.L && W === this.L.W && H === this.L.H)) return; this.place(ctx); this.redraw(); }
  place(ctx){
    var self = this, W = this.clientWidth, H = this.clientHeight, S = this.scene, notes = this.views.some(function(v){ return v.note; });
    var named = this.named().map(function(q){ return q.p; }), capH = notes ? 64 : 0, keyW = 0;
    if (this.props.key && named.length > 1) keyW = Math.max.apply(null, named.map(function(p){ return base.textWidth(p.name, 24, {font: self}); })) + 56;
    var fh = Math.max(1, H - capH), hw = (W - keyW) / 2 - 12, hh = fh / 2 - 12, d = 4 * S.R;
    if (2 * Math.min(hw, hh) < 160 || (keyW && named.length * 36 > fh)) ctx.report("size", "[model3d] the element is " + W + " × " + H + " px; the model gets " + Math.round(2 * Math.min(hw, hh)) + " px" + (keyW ? " and the key needs " + named.length * 36 + " px in height" : "") + " (make the element larger)");
    this.L = {W: W, H: H, fh: fh, capH: capH, keyW: keyW, cx: keyW + (W - keyW) / 2, cy: fh / 2, hw: Math.max(1, hw), hh: Math.max(1, hh), d: d};
    this.svg.setAttribute("width", W); this.svg.setAttribute("height", H); this.svg.setAttribute("viewBox", "0 0 " + W + " " + H);
    if (this.surf){ this.surf.size(W, fh); this.dpr = this.surf.dpr; }
    this.colours = null;
  }
  // one entry for each name (parts that share a name are one line in the key)
  named(){ var seen = []; return this.scene.parts.map(function(p, i){ return {p: p, i: i}; }).filter(function(q){ return q.p.name && seen.indexOf(q.p.name) < 0 && seen.push(q.p.name); }); }
  redraw(){ if (this._k !== undefined) this.paint(this._k, this._t, this._ctx || {}); }
  // (k, t) → rotation, zoom, how far apart, each part's fade, the cutting plane {n, w} or null
  cam(k, t){
    var S = this.scene, VW = this.views, kk = Math.max(0, Math.min(VW.length - 1, k)), to = VW[kk], from = kk > 0 ? VW[kk - 1] : to, s = kk > 0 ? base.prog(t, 0, this.props.dur) : 1;
    function mix(a, b){ return a + (b - a) * s; }
    function num(v, key, def){ return v[key] === undefined ? def : +v[key] || 0; }
    var names = S.parts.map(function(p){ return p.name; }), faded = function(v, i){ return names.indexOf(v.focus) >= 0 && names[i] !== v.focus ? 1 : 0; };
    var dims = S.parts.map(function(_, i){ return mix(faded(from, i), faded(to, i)); });
    // the plane comes in from outside the model on the viewer's side, and goes out again when the next view has none
    var a = from.section || null, b = to.section || null, sec = null;
    if (a || b){
      var ax = function(v){ return Math.max(0, "xyz".indexOf(v.section.axis)); };
      // the side toward the author's view goes: +1 or −1 along the axis (the third row of the rotation is where the viewer is)
      var side = function(v){ return rot(num(v, "yaw", -30), num(v, "pitch", 20))[6 + ax(v)] < 0 ? -1 : 1; };
      // another axis or side: the old plane goes out in the first half, the new one comes in in the second
      var swap = a && b && (ax(from) !== ax(to) || side(from) !== side(to)), v1 = swap ? (s < 0.5 ? from : to) : b ? to : from, i1 = ax(v1), g = side(v1);
      var w0 = a && !(swap && s >= 0.5) ? g * num(a, "at", 0) : CUT, w1 = b && !(swap && s < 0.5) ? g * num(b, "at", 0) : CUT, u = swap ? (s < 0.5 ? 2 * s : 2 * s - 1) : s;
      var at = w0 + (w1 - w0) * u, n = [0, 0, 0]; n[i1] = g;
      if (at < CUT - 1e-9) sec = {n: n, w: at * S.half[i1]};
    }
    var o = this.orb;
    var ex = mix(Math.max(0, num(from, "explode", 0)), Math.max(0, num(to, "explode", 0))), zoom = mix(num(from, "zoom", 1) || 1, num(to, "zoom", 1) || 1);
    var turn = rot(mix(num(from, "yaw", -30), num(to, "yaw", -30)) + o.yaw, mix(num(from, "pitch", 20), num(to, "pitch", 20)) + o.pitch);
    // the size: each view fills the element; between views it goes from one to the other, never larger than what fits now
    // (so a model being turned, by the step or by the viewer, stays inside). The uncut model counts, so a cut keeps the size
    var self = this, end = function(v){ return self.fit(rot(num(v, "yaw", -30), num(v, "pitch", 20)), Math.max(0, num(v, "explode", 0))).f; };
    var now = this.fit(turn, ex), f = Math.min(mix(end(from), end(to)), now.f) * zoom;
    return {R: turn, f: f, x: this.L.cx - now.x * f, y: this.L.cy + now.y * f, ex: ex, dims: dims, sec: sec, note: (s >= 0.5 ? to : from).note || ""};
  }
  // the scale that fills the element with the model turned by R and pulled apart by ex, and the middle of its outline
  fit(R, ex){
    var L = this.L, x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    this.scene.parts.forEach(function(p){
      var o = scl(p.shift, ex);
      p.far.forEach(function(q){ var v = mul(R, add(q, o)), w = L.d - v[2], x = v[0] / w, y = v[1] / w; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); });
    });
    if (!(x1 > x0) || !(y1 > y0)) return {f: 1, x: 0, y: 0};
    return {f: Math.min(2 * L.hw / (x1 - x0), 2 * L.hh / (y1 - y0)), x: (x0 + x1) / 2, y: (y0 + y1) / 2};
  }
  render(k, t, ctx){ ctx = ctx || {}; this.orb.at(k, ctx); this._k = k; this._t = t; this._ctx = Object.assign({}, ctx, {reset: false, entered: false}); this.paint(k, t, ctx); }
  paint(k, t, ctx){
    var c = this.cam(k, t), useGL = !!this.gl;
    if (this.surf) this.surf.show(useGL);
    this.setAttribute("data-renderer", useGL ? "webgl" : "svg");
    this.gModel.style.display = useGL ? "none" : "";
    if (useGL) this.drawGL(c); else this.drawSVG(c);
    this.drawText(c);
  }
  drawGL(c){
    var GL = V.context(), gl = GL.gl, S = this.scene, L = this.L, cv = this.surf.canvas, f = c.f;
    var col = this.colours || (this.colours = V.rgb(this, S.parts.map(function(p){ return css(p.color); }).concat(["var(--bg)"])));
    var P = GL.program("model3d-1", VS, FS), U = function(n){ return P.uniform(n); };
    this.surf.fit();
    gl.useProgram(P.program); gl.enable(gl.DEPTH_TEST);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer());
    [["aP", 3, 0], ["aN", 3, 12], ["aI", 1, 24]].forEach(function(a){ var l = P.attrib(a[0]); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, a[1], gl.FLOAT, false, 28, a[2]); });
    gl.viewport(0, 0, cv.width, cv.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    var R = c.R; gl.uniformMatrix3fv(U("uR"), false, [R[0], R[3], R[6], R[1], R[4], R[7], R[2], R[5], R[8]]);
    gl.uniform1f(U("uD"), L.d); gl.uniform2f(U("uF"), 2 * f / L.W, 2 * f / L.fh); gl.uniform2f(U("uO"), 2 * c.x / L.W - 1, 1 - 2 * c.y / L.fh); gl.uniform2f(U("uZ"), L.d - S.R * 1.5, L.d + S.R * 1.5);
    var sh = [], cc = [];
    for (var i = 0; i < MAXPART; i++){ var p = S.parts[i], q = p ? scl(p.shift, c.ex) : [0, 0, 0], r = p ? col[i] : [0, 0, 0]; sh.push(q[0], q[1], q[2]); cc.push(r[0], r[1], r[2], p ? DIM * c.dims[i] : 0); }
    gl.uniform3fv(U("uS"), sh); gl.uniform4fv(U("uC"), cc); gl.uniform3fv(U("uBg"), col[S.parts.length]); gl.uniform3fv(U("uCut"), col[S.parts.length]);
    gl.uniform1f(U("uSec"), c.sec ? 1 : 0); gl.uniform4f(U("uP"), c.sec ? c.sec.n[0] : 0, c.sec ? c.sec.n[1] : 0, c.sec ? c.sec.n[2] : 0, c.sec ? c.sec.w : 0);
    if (c.sec){
      // the cut faces first (turned-away faces in one colour), then the rest a hair farther, so that a part standing on another
      // does not flicker where the two touch
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT); gl.drawArrays(gl.TRIANGLES, 0, S.n * 3);
      gl.cullFace(gl.BACK); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 4);
    }
    gl.drawArrays(gl.TRIANGLES, 0, S.n * 3);
    gl.disable(gl.CULL_FACE); gl.disable(gl.POLYGON_OFFSET_FILL);   // the context is shared
    this.surf.present();
  }
  proj(c, p){ var L = this.L, v = mul(c.R, p), w = L.d - v[2]; return [c.x + c.f * v[0] / w, c.y - c.f * v[1] / w, v[2]]; }
  // one shade of a part's colour: 0 dark … SHADES−1 light; cut: the inside seen through the cut
  shade(p, s, dim, cut){
    var c = css(p.color), q = cut ? "color-mix(in srgb, " + c + " 50%, var(--bg))" : s < 5 ? "color-mix(in srgb, " + c + " " + (52 + 12 * s) + "%, black)" : "color-mix(in srgb, " + c + " " + (100 - 8 * (s - 4)) + "%, white)";
    return dim > 0.001 ? "color-mix(in srgb, " + q + " " + Math.round(100 - DIM * 100 * dim) + "%, var(--bg))" : q;
  }
  // for SVG: triangles with a long side are halved, so that sorting by the middle's depth puts large and small ones in order
  faces(){
    if (this._faces) return this._faces;
    var out = [], room = 2 * SVG_MAX - this.scene.n;
    this.scene.parts.forEach(function(p, pi){
      for (var i = 0; i < p.pos.length; i += 9){
        var n = nrm([p.nor[i] + p.nor[i + 3] + p.nor[i + 6], p.nor[i + 1] + p.nor[i + 4] + p.nor[i + 7], p.nor[i + 2] + p.nor[i + 5] + p.nor[i + 8]]);
        var todo = [[p.pos.slice(i, i + 3), p.pos.slice(i + 3, i + 6), p.pos.slice(i + 6, i + 9)]];
        while (todo.length){
          var t = todo.pop(), l = [0, 1, 2].map(function(q){ return len(sub(t[(q + 1) % 3], t[q])); }), e = l.indexOf(Math.max(l[0], l[1], l[2]));
          if (l[e] <= 0.3 || room <= 0){ out.push({t: t, n: n, part: pi}); continue; }
          var a = t[e], b = t[(e + 1) % 3], z = t[(e + 2) % 3], m = scl(add(a, b), 0.5); room--;
          todo.push([a, m, z], [m, b, z]);
        }
      }
    });
    return (this._faces = out);
  }
  drawSVG(c){
    var self = this, S = this.scene, faces = [], LT = nrm([-0.45, 0.6, 0.66]), P = function(q){ return q[0].toFixed(1) + " " + q[1].toFixed(1); };
    if (S.n > SVG_MAX){ this.boxes(c); return; }
    var off = S.parts.map(function(p){ return scl(p.shift, c.ex); }), rims = S.parts.map(function(){ return []; });
    // pulled apart, each part carries its own cutting plane. The planes are parallel and slice the space into slabs: drawn from
    // the slab farthest from the eye, with each cut face on top of the slab behind it, no cut face covers what is in front of it
    var dot = function(v){ return v[0] * c.sec.n[0] + v[1] * c.sec.n[1] + v[2] * c.sec.n[2]; }, at = [], lv = [], eye = 0;
    if (c.sec){
      at = off.map(function(o){ return c.sec.w + dot(o); }); eye = dot([c.R[6], c.R[7], c.R[8]]) * this.L.d;
      at.slice().sort(function(a, b){ return a - b; }).forEach(function(w){ if (!lv.length || w - lv[lv.length - 1] > 1e-6) lv.push(w); });
    }
    var level = function(w){ var i = 0; while (i < lv.length - 1 && w - lv[i] > 1e-6) i++; return i; };
    // slab i lies under plane i; a larger number is nearer the eye, and the slab the eye is in comes last
    var here = lv.filter(function(w){ return w <= eye; }).length;
    var order = function(i){ return i < here ? lv.length + i : i > here ? lv.length - 1 - i : 2 * lv.length; };
    this.faces().forEach(function(F){
      var tri = F.t;
      if (c.sec){ tri = clip(tri, c.sec, rims[F.part]); if (tri.length < 3) return; }
      tri = tri.map(function(v){ return add(v, off[F.part]); });
      if (lv.length < 2) face(F, tri, 0);
      else slabs(tri, c.sec.n, lv, function(piece, i){ face(F, piece, order(i)); });
    });
    function face(F, tri, slab){
      var q = tri.map(function(v){ return self.proj(c, v); }), area = 0;
      for (var j = 0; j < q.length; j++){ var a = q[j], b = q[(j + 1) % q.length]; area += a[0] * b[1] - b[0] * a[1]; }
      if (area > -0.02) return;   // turned away (screen y points down, so a face toward the viewer has a negative area)
      var n = mul(c.R, F.n), lit = Math.max(0, n[0] * LT[0] + n[1] * LT[1] + n[2] * LT[2]);
      faces.push({s: slab, z: q.reduce(function(s, v){ return s + v[2]; }, 0) / q.length, i: faces.length, fill: self.shade(S.parts[F.part], Math.min(SHADES - 1, Math.floor(lit * SHADES)), c.dims[F.part], false), d: "M" + q.map(P).join("L") + "Z"});
    }
    // a cut face goes on top of its slab (seen from the other side it is hidden)
    if (c.sec) rims.forEach(function(rim, pi){
      if (rim.length && eye > at[pi]) faces.push({s: lv.length < 2 ? 0 : order(level(at[pi])), z: Infinity, i: faces.length, fill: self.shade(S.parts[pi], 0, c.dims[pi], true), d: loops(rim).map(function(l){ return "M" + l.map(function(v){ return P(self.proj(c, add(v, off[pi]))); }).join("L") + "Z"; }).join("")});
    });
    faces.sort(function(a, b){ return a.s - b.s || (a.z === b.z ? 0 : a.z - b.z) || a.i - b.i; });
    this.put(faces);
  }
  // too many triangles for SVG and no WebGL: each part's bounding box, and a report once
  boxes(c){
    var self = this, faces = [];
    if (!this._bigReported && this._ctx && this._ctx.report){ this._bigReported = true; this._ctx.report("size", "[model3d] " + this.scene.n + " triangles; without WebGL at most " + SVG_MAX + " are drawn, so the parts are shown as boxes (reduce the model)"); }
    this.scene.parts.forEach(function(p, pi){
      var off = scl(p.shift, c.ex), v = []; for (var i = 0; i < 8; i++) v.push(self.proj(c, add(off, [i & 1 ? p.hi[0] : p.lo[0], i & 2 ? p.hi[1] : p.lo[1], i & 4 ? p.hi[2] : p.lo[2]])));
      [[0, 1], [1, 3], [3, 2], [2, 0], [4, 5], [5, 7], [7, 6], [6, 4], [0, 4], [1, 5], [2, 6], [3, 7]].forEach(function(e){ faces.push({fill: "none", stroke: self.shade(p, 3, c.dims[pi], false), d: "M" + v[e[0]].slice(0, 2).map(function(x){ return x.toFixed(1); }).join(" ") + "L" + v[e[1]].slice(0, 2).map(function(x){ return x.toFixed(1); }).join(" ")}); });
    });
    this.put(faces);
  }
  // a pool of paths, reused in depth order; an edge in the face's own colour closes the hairlines between neighbours
  put(faces){
    var P = this.paths, g = this.gModel;
    while (P.length < faces.length) P.push(base.el("path", {"stroke-width": 0.7, "stroke-linejoin": "round", "fill-rule": "evenodd"}, null));
    P.forEach(function(e, i){
      var f = faces[i]; if (!f){ detach(e); return; }
      if (!e.parentElement) g.appendChild(e);
      e.setAttribute("d", f.d); e.style.fill = f.fill; e.style.stroke = f.stroke || f.fill; e.setAttribute("stroke-width", f.stroke ? 2 : 0.7);
    });
  }
  drawText(c){
    var self = this, S = this.scene, L = this.L, T = this.T, g = this.gText;
    Object.keys(this.txt).forEach(function(id){ detach(self.txt[id]); });
    function text(id, x, y, s, anchor, fill){ var e = self.txt[id] || (self.txt[id] = base.el("text", {"font-size": id === "note" ? 26 : 24}, null)); g.appendChild(e); e.setAttribute("x", x.toFixed(1)); e.setAttribute("y", y.toFixed(1)); e.setAttribute("text-anchor", anchor); e.style.fill = fill; e.textContent = s; }
    var named = this.named();
    if (L.keyW){
      var y0 = L.cy - (named.length - 1) * 18;
      named.forEach(function(q, r){
        var y = y0 + r * 36, id = "sw" + q.i, e = self.txt[id] || (self.txt[id] = base.el("rect", {width: 22, height: 22, rx: 3, "stroke-width": 1.5}, null));
        g.appendChild(e); e.setAttribute("x", 8); e.setAttribute("y", (y - 11).toFixed(1)); e.style.fill = self.shade(q.p, 4, c.dims[q.i], false); e.style.stroke = "var(--fg)";
        text("k" + q.i, 40, y + 8.5, q.p.name, "start", c.dims[q.i] >= 0.5 ? "var(--muted)" : "var(--fg)");
      });
    }
    if (L.capH){
      text("note", L.W / 2, L.fh + L.capH / 2 + 9, c.note, "middle", "var(--fg)");
      if (c.note && !this._capReported && base.textWidth(c.note, 26, {font: this}) > L.W - 16 && this._ctx && this._ctx.report){ this._capReported = true; this._ctx.report("size", "[model3d] the note \"" + c.note + "\" is wider than the element at 26 px; shorten it"); }
    }
    if (this._authorLabel === null){
      var nm = named.map(function(q){ return q.p.name; }).join(T.sep);
      this.setAttribute("aria-label", T.model + (nm ? T.colon + nm : "") + (c.sec ? T.open + T.cut + T.close : "") + (c.note ? T.dot + c.note : ""));
    }
  }
};
// the part of a triangle on the kept side of the plane (at most 4 corners); the edge the plane makes goes to rim
function clip(tri, s, rim){
  var out = [], cut = [];
  for (var i = 0; i < 3; i++){
    var a = tri[i], b = tri[(i + 1) % 3], da = a[0] * s.n[0] + a[1] * s.n[1] + a[2] * s.n[2] - s.w, db = b[0] * s.n[0] + b[1] * s.n[1] + b[2] * s.n[2] - s.w;
    if (Math.abs(da) < 1e-7) da = -1e-7; if (Math.abs(db) < 1e-7) db = -1e-7;   // a corner on the plane counts as kept
    if (da < 0) out.push(a);
    if (da < 0 !== db < 0){ var lo = da < 0, p = lo ? a : b, q = lo ? b : a, dp = lo ? da : db, dq = lo ? db : da, m = add(p, scl(sub(q, p), dp / (dp - dq))); out.push(m); cut.push(m); }
  }
  if (cut.length === 2) rim.push(cut);
  return out;
}
// a flat piece divided by the parallel planes n·v = lv[i] (ascending): each(piece, slab), slab i lying under plane i and over plane i − 1
function slabs(poly, n, lv, each){
  for (var i = 0; i < lv.length - 1 && poly.length > 2; i++){
    var under = [], over = [], D = poly.map(function(v){ var d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2] - lv[i]; return Math.abs(d) < 1e-6 ? 0 : d; });
    if (!D.some(function(d){ return d > 0; })){ each(poly, i); return; }
    if (!D.some(function(d){ return d < 0; })) continue;
    for (var j = 0; j < poly.length; j++){
      var k = (j + 1) % poly.length, a = D[j], b = D[k];
      if (a <= 0) under.push(poly[j]); if (a >= 0) over.push(poly[j]);
      if (a * b < 0){ var m = add(poly[j], scl(sub(poly[k], poly[j]), a / (a - b))); under.push(m); over.push(m); }
    }
    each(under, i); poly = over;
  }
  if (poly.length > 2) each(poly, lv.length - 1);
}
// the edges of a cut, joined end to end into closed outlines (the nearest free end within a hair: two triangles round differently)
function loops(edges){
  var left = edges.filter(function(e){ return len(sub(e[0], e[1])) > 1e-6; }), out = [];
  while (left.length){
    var e = left.pop(), l = [e[0]], p = e[1];
    for (;;){
      var best = 1e-4, bi = -1, end = 0;
      for (var i = 0; i < left.length; i++) for (var q = 0; q < 2; q++){ var d = len(sub(left[i][q], p)); if (d < best){ best = d; bi = i; end = q; } }
      l.push(p); if (bi < 0) break;
      p = left.splice(bi, 1)[0][1 - end];
    }
    if (l.length > 2) out.push(l);
  }
  return out;
}
});
