// Egatari Studio（旧 motion-academic-slides）の実行系（deck.js）
// 約束事は docs/contract.md
// - 画面は (スライド i, 段階 k, 段階の開始からの秒数 t) だけで決まる。DECK.seek(i, k, t) が唯一の描画の入口
// - 手動の発表は実時間で seek を呼び、動画の書き出しは仮想の時刻で呼ぶ
// - 操作：→ / Space / PageDown で次の段階、← / PageUp で前の段階、Shift+→ / Shift+← でスライド単位、
//   Home / End、数字＋Enter でそのページ、f で全画面、p で発表者ビュー、a で自動再生、l で先のステップを薄く見せる、b で暗転、s で字幕、Shift+s で字幕の大きさ
// - 読み上げソフト向け（動画では作らない）：隠れたスライドは aria-hidden と inert、今のスライドは role="group"、
//   位置と新しく出た段階の文字を aria-live の領域（#deck-live、画面には出ない）で知らせる
(function(){
"use strict";
var DECK = window.DECK = window.DECK || {};
var Q = new URLSearchParams(location.search);
var NS = "http://www.w3.org/2000/svg";
var T = DECK.T = {fade: .45, draw: .7, drawSlow: 1.4, drawDelay: .1, slide: .35, morph: .9, lead: .25, padAfter: .6, hold: 1.2};

// 表示のモード（Player P1）：talk と video だけ。「先のステップを薄く見せる」は talk の選択肢（preview）で、
// 内部では DECK.mode = "lecture" と書く（?mode=lecture は古い呼び方のまま通す。?mode=talk&preview=1 も同じ。Player P8）。
// 部品に渡す ctx では mode:"talk"・preview:true（format spec §8.4。ctxMode）
// 前の版の learn（自習）はなくなった：?mode=learn・offer・埋め込みの命令の learn は talk と読む（Player P1）。自習は talk の再生で行う：
// 再生・一時停止（一時停止はその所から続く）・帯の前へ・次へと跳ぶ（再生中なら再生を続ける）・再生速度（0.75〜2 倍、声の高さは保つ）。
// 発表者の送りのキー（→・Space など）は再生を止める。発表者の道具（発表者ビュー・レーザー・ペン）はそのまま
// 開くモードの決め方（Player P1）：?mode=（埋め込みの指定も） ＞ deck-meta.offer.open.mode（なく、offer.modes に talk がなければその初め） ＞ <html data-mode> ＞ talk
function normMode(m){ m = m === null || m === undefined ? "" : String(m); return m === "learn" ? "talk" : m; }
var MODES = {talk: 1, video: 1, lecture: 1};
// deck-meta.offer（format spec §1.2。作者の意図で、決まりではない）：{modes, faces, open:{mode, face}}。learn は talk に、知らない値は捨てる。
// modes・faces が空か無いときは null（全部）。open は offer にあるものだけ
function readOffer(){
  var o = null;
  try { var e = document.getElementById("deck-meta"); o = e ? JSON.parse(e.textContent) : null; o = o && typeof o === "object" ? o.offer : null; } catch (err) { o = null; }
  var out = {modes: null, faces: null, open: {}};
  if (!o || typeof o !== "object" || Array.isArray(o)) return out;
  function list(a, ok){
    if (!Array.isArray(a)) return null;
    var r = [];
    a.forEach(function(x){ x = normMode(x); if (ok[x] && r.indexOf(x) < 0) r.push(x); });
    return r.length ? r : null;
  }
  out.modes = list(o.modes, {talk: 1, video: 1});
  out.faces = list(o.faces, {talk: 1, read: 1});
  var op = o.open && typeof o.open === "object" && !Array.isArray(o.open) ? o.open : {};
  var om = normMode(op.mode);
  if ((om === "talk" || om === "video") && (!out.modes || out.modes.indexOf(om) >= 0)) out.open.mode = om;
  if ((op.face === "talk" || op.face === "read") && (!out.faces || out.faces.indexOf(op.face) >= 0)) out.open.face = op.face;
  return out;
}
DECK.OFFER = readOffer();
DECK.offer = function(){ return JSON.parse(JSON.stringify(DECK.OFFER)); };
// 発表者ビューとその中の画面（?presenter・?view）は offer.open を使わない（開いた窓のモードのまま）
(function(){
  var q = normMode(Q.get("mode")), d = normMode(document.documentElement.getAttribute("data-mode"));
  var O = DECK.OFFER, om = Q.get("presenter") || Q.get("view") ? "" : O.open.mode || (O.modes && O.modes.indexOf("talk") < 0 ? O.modes[0] : "");
  DECK.modeFrom = MODES[q] ? "query" : om ? "offer" : MODES[d] ? "html" : "default";
  DECK.mode = MODES[q] ? q : om || (MODES[d] ? d : "talk");
})();
if (DECK.mode === "talk" && Q.get("preview") === "1") DECK.mode = "lecture";
var REDUCE = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches && DECK.mode !== "video";
function previewOn(){ return DECK.mode === "lecture"; }
DECK.previewOn = previewOn;
// 先のステップを薄く見せるの入り切り（l・帯のボタン・発表者ビュー）
function togglePreview(){
  DECK.mode = DECK.mode === "lecture" ? "talk" : "lecture"; document.documentElement.setAttribute("data-mode", DECK.mode);
  document.documentElement.classList.toggle("deck-preview", previewOn());
}
DECK.togglePreview = function(){ togglePreview(); if (DECK.ready) seek(POS.i, POS.k, Infinity); };
// 再生速度（talk の再生。Player P1）：タイムラインの時計と声の速さ。声の高さは保つ（preservesPitch）
var RATES = DECK.RATES = [.75, 1, 1.25, 1.5, 2], RATE = 1;
// 画面に出す言葉の言語：<html lang> が ja か、lang が無ければ日本語。それ以外は英語
DECK.ja = /^ja\b/i.test(document.documentElement.lang || "ja");
DECK.view = Q.get("view") || "";   // "", "follow"（発表者ビューの中の現在の画面）, "next"（次の画面）

// ---------------------------------------------------------------- 時間の部品
function clamp01(x){ return x < 0 ? 0 : x > 1 ? 1 : x; }
function ease(x){ x = clamp01(x); return x < .5 ? 2 * x * x : 1 - Math.pow(-2 * x + 2, 2) / 2; }
// t 秒のときの、start から dur 秒かける動きの進み具合（0〜1、イージング付き）
function prog(t, start, dur){ if (t === Infinity) return 1; if (dur <= 0) return t >= start ? 1 : 0; return ease((t - start) / dur); }
function lerp(a, b, e){ return a + (b - a) * e; }
DECK.ease = ease; DECK.prog = prog; DECK.lerp = lerp; DECK.clamp01 = clamp01;
// 段階の番号（data-step / steps / data-steps / data-from）：有限の整数で min 以上。そうでなければ警告して null
function stepInt(v, what, min){
  if (v === null || v === undefined) return null;
  var n = typeof v === "number" ? v : String(v).trim() === "" ? NaN : +v;
  if (!isFinite(n) || n !== Math.floor(n) || n < (min || 0)){ console.warn("deck.js: " + what + "=" + JSON.stringify(v) + " は 0 以上の整数でないので無視 / ignored (not a non-negative integer)"); return null; }
  return n;
}
// 時間の上書き（dur / hold / lead / pad_after）：有限で 0 以上。そうでなければ警告して undefined
function secOk(v, what){
  if (v === undefined || v === null) return undefined;
  if (typeof v !== "number" || !isFinite(v) || v < 0){ console.warn("deck.js: " + what + "=" + JSON.stringify(v) + " は 0 以上の秒数でないので無視 / ignored"); return undefined; }
  return v;
}

// ---------------------------------------------------------------- SVG の部品
// 色は CSS 変数で書けるように、fill / stroke / color に var( があれば style に回す（属性では var() が効かない）
function el(tag, attrs, parent){
  var e = document.createElementNS(NS, tag), st = "";
  for (var k in attrs){
    var v = attrs[k];
    if ((k === "fill" || k === "stroke" || k === "color" || k === "stop-color") && String(v).indexOf("var(") >= 0) st += k + ":" + v + ";";
    else e.setAttribute(k, v);
  }
  if (st) e.setAttribute("style", st + (attrs.style || ""));
  if (parent) parent.appendChild(e);
  return e;
}
// @legacy-part-base:start
// SVG の中の簡単な数式記法：*..* は斜体、_x は下付き、^x は上付き。本格的な式は DECK.svgMath を使う
// * は部品庫の base 1.2.0 の mtext と同じ規則（#199）：開く * の直後と閉じる * の直前が空白でない対のときだけ斜体（markdown と同じ）。
// 「A* 探索」「5*3」「注*」の * はそのまま。\* \_ \^ \\ はその字そのもの。下付き・上付きの大きさ（17）は前のまま
function mtext(parent, x, y, str, attrs){
  var t = el("text", Object.assign({x: x, y: y, "font-size": 24}, attrs || {}), parent);
  var it = false, i = 0, buf = "";
  str = String(str == null ? "" : str);
  function flush(extra){
    if (!buf) return;
    var s = el("tspan", extra || {}, t);
    if (it){ s.setAttribute("font-style", "italic"); s.setAttribute("class", "mi"); }
    s.textContent = buf; buf = "";
  }
  function closer(from){
    for (var j = from; j < str.length; j++){
      if (str[j] === "\\"){ j++; continue; }
      if (str[j] === "*" && !/\s/.test(str[j - 1])) return true;
    }
    return false;
  }
  while (i < str.length){
    var c = str[i];
    if (c === "\\" && i + 1 < str.length && "*_^\\".indexOf(str[i + 1]) >= 0){ buf += str[i + 1]; i += 2; }
    else if (c === "*" && (it ? !/\s/.test(str[i - 1]) : i + 1 < str.length && !/[\s*]/.test(str[i + 1]) && closer(i + 2))){ flush(); it = !it; i++; }
    else if ((c === "_" || c === "^") && i + 1 < str.length){
      flush(); buf = str[i + 1];
      flush({"baseline-shift": c === "_" ? "sub" : "super", "font-size": "17"});
      i += 2;
    } else { buf += c; i++; }
  }
  flush();
  return t;
}
// SVG の中に KaTeX の式を置く（foreignObject）。本文の式と同じ字形になる
// o = {size: 24, anchor: "start"|"middle"|"end", color: "var(--fg)", w: 400, h: 60}
function svgMath(parent, x, y, tex, o){
  o = o || {};
  var w = o.w || 600, h = o.h || 80, size = o.size || 24;
  var fo = el("foreignObject", {x: 0, y: 0, width: w, height: h, class: "smath"}, parent);
  var div = document.createElement("div");
  div.setAttribute("xmlns", "http://www.w3.org/1999/xhtml");
  div.style.cssText = "display:inline-block;vertical-align:top;white-space:nowrap;line-height:1;font-size:" + size + "px;color:" + (o.color || "var(--fg)");
  if (window.katex) window.katex.render(tex, div, {throwOnError: false, strict: "ignore", output: "html", macros: Object.assign({}, window.katex.__macros || {})});
  else div.textContent = tex;
  fo.appendChild(div);
  // 位置合わせ：x は anchor の位置、y はベースライン
  var bw = div.offsetWidth || 0, base = size * 0.78;
  var dx = o.anchor === "middle" ? -bw / 2 : o.anchor === "end" ? -bw : 0;
  fo.setAttribute("x", x + dx); fo.setAttribute("y", y - base);
  fo.setAttribute("width", Math.max(bw + 4, 1));
  return fo;
}
// 座標軸つきの図（キットの Plot。色はテーマの変数）
// o = {xr:[min,max], yr:[min,max], xt:[目盛り], yt:[目盛り], xf:小数桁, yf:小数桁, xl:"横軸名", xl2:"横軸の補足", yl:"縦軸名", noY:true, m:{l,r,t,b}}
function Plot(box, o){
  if (typeof box === "string") box = document.getElementById(box);
  var W = box.clientWidth, H = box.clientHeight, m = o.m || {l: 86, r: 20, t: 16, b: 64};
  var svg = el("svg", {viewBox: "0 0 " + W + " " + H, class: "plotsvg"}, box);
  var p = {svg: svg, W: W, H: H, m: m,
    x: function(v){ return m.l + (v - o.xr[0]) / (o.xr[1] - o.xr[0]) * (W - m.l - m.r); },
    y: function(v){ return H - m.b - (v - o.yr[0]) / (o.yr[1] - o.yr[0]) * (H - m.t - m.b); }};
  var cid = "clip" + (++Plot.n);
  var cp = el("clipPath", {id: cid}, el("defs", {}, svg));
  el("rect", {x: m.l, y: m.t - 4, width: Math.max(0, W - m.l - m.r), height: Math.max(0, H - m.t - m.b + 4)}, cp);
  p.clip = "url(#" + cid + ")";
  var ax = el("g", {class: "axes"}, svg);
  var K = "var(--fg)";
  el("line", {x1: m.l, y1: H - m.b, x2: W - m.r, y2: H - m.b, stroke: K, "stroke-width": 1.5}, ax);
  if (!o.noY) el("line", {x1: m.l, y1: m.t, x2: m.l, y2: H - m.b, stroke: K, "stroke-width": 1.5}, ax);
  var fmt = function(v, f){ return (f !== undefined ? v.toFixed(f) : String(v)).replace("-", "−"); };
  (o.xt || []).forEach(function(v){
    el("line", {x1: p.x(v), y1: H - m.b, x2: p.x(v), y2: H - m.b + 6, stroke: K, "stroke-width": 1.5}, ax);
    mtext(ax, p.x(v), H - m.b + 30, fmt(v, o.xf), {"text-anchor": "middle"});
  });
  (o.yt || []).forEach(function(v){
    el("line", {x1: m.l - 6, y1: p.y(v), x2: m.l, y2: p.y(v), stroke: K, "stroke-width": 1.5}, ax);
    mtext(ax, m.l - 10, p.y(v) + 8, fmt(v, o.yf), {"text-anchor": "end"});
  });
  if (o.xl) mtext(ax, (m.l + W - m.r) / 2, H - (o.xl2 ? 38 : 6), o.xl, {"text-anchor": "middle"});
  if (o.xl2) mtext(ax, (m.l + W - m.r) / 2, H - 6, o.xl2, {"text-anchor": "middle", fill: "var(--muted)"});
  if (o.yl) mtext(ax, 22, (m.t + H - m.b) / 2, o.yl, {"text-anchor": "middle", transform: "rotate(-90 22 " + (m.t + H - m.b) / 2 + ")"});
  // 関数 f を [a,b] で n 分割した折れ線の d 属性
  p.d = function(f, a, b, n){
    var s = "";
    for (var i = 0; i <= n; i++){ var v = a + (b - a) * i / n; s += (i ? "L" : "M") + p.x(v).toFixed(1) + "," + p.y(f(v)).toFixed(1); }
    return s;
  };
  // 点列 [[x,y],…] の折れ線
  p.poly = function(pts){ return pts.map(function(q, i){ return (i ? "L" : "M") + p.x(q[0]).toFixed(1) + "," + p.y(q[1]).toFixed(1); }).join(""); };
  return p;
}
Plot.n = 0;
DECK.el = el; DECK.mtext = mtext; DECK.svgMath = svgMath; DECK.Plot = Plot;
DECK.color = function(name){ return getComputedStyle(document.documentElement).getPropertyValue("--" + name).trim(); };

// ---------------------------------------------------------------- 部品の基底クラス
class MotionElement extends HTMLElement {
  get steps(){ var a = stepInt(this.getAttribute("steps"), this.tagName.toLowerCase() + " steps"); return a !== null ? a : (this.constructor.steps || 1); }
  get from(){ var a = stepInt(this.getAttribute("data-from"), this.tagName.toLowerCase() + " data-from", 1); return a !== null ? a : 1; }
  // static props の宣言に従って属性を読む
  get props(){
    if (this._props) return this._props;
    var decl = this.constructor.props || {}, out = {};
    for (var name in decl){
      var d = decl[name], a = this.getAttribute(name);
      if (a === null){ out[name] = d.default; continue; }
      out[name] = d.type === "number" ? +a : d.type === "bool" ? a !== "false" : d.type === "json" ? JSON.parse(a) : a;
    }
    return (this._props = out);
  }
  // 子の <script type="application/json"> の中身。選び方は kit/core/code-scan.mjs の isDataBlock と同じ（type の前後の空白を除いて
  // 大文字小文字を区別せずに application/json、id によらない）。子に 2 つ以上あれば、どれを使うか決められないので使わない（null）。
  // 「コードを動かせるか」の判定（code-scan.mjs）は同じ規則で同じものを選び、2 つ以上なら判定できない（コードとみなす）
  get data(){
    if (this._data !== undefined) return this._data;
    var c = [].filter.call(this.children, function(x){ return x.localName === "script" && String(x.getAttribute("type") || "").trim().toLowerCase() === "application/json"; });
    if (c.length > 1) console.warn("[deck] " + this.tagName.toLowerCase() + ": more than one <script type=\"application/json\"> child (ignored)");
    return (this._data = c.length === 1 ? JSON.parse(c[0].textContent) : null);
  }
  mount(ctx){}
  render(k, t, ctx){}
  duration(k){ return 0; }
  cues(k){ return null; }
}
DECK.MotionElement = MotionElement;
function isLegacyPart(e){ return e instanceof MotionElement; }
// 登録簿のない 2.0 のパーツ（手で作ったファイルだけ。組み立ては 1.x の教材に 2.0 のパーツを書かずに断る：kit/core/parts2.mjs の catalogueHint）：
// egatariParts.define を投げずに受け（ReferenceError で後ろの部品の定義まで止めない）、要素を定義せずに失敗として記録する。
// partFailures がその要素を字の代わりにし、DECK.componentErrors に積む。本物の登録簿（kit/parts-registry.js）が後から書かれれば、これを置き換える
if (!window.egatariParts) (function(){
  var failed = [];
  var guard = {define: function(meta){
    var m = meta && typeof meta === "object" ? meta : {};
    var f = {name: String(m.name), version: String(m.version), reason: "registry", why: "no parts registry in this file: a parts library 2.x part needs a file built with \"componentsCatalogue\": \"2\" in egatari.json"};
    if (typeof m.element === "string") f.element = m.element;
    failed.push(f);
    try { console.warn("[deck] " + f.name + "@" + f.version + ": " + f.why); } catch (e) { /* 知らせに失敗しても続ける */ }
  }};
  Object.defineProperty(guard, "status", {value: function(){ return {defined: [], failed: failed.map(function(f){ return Object.assign({}, f); })}; }});
  Object.defineProperty(guard, "get", {value: function(){ return null; }});
  Object.defineProperty(guard, "playerGuard", {value: true});
  Object.defineProperty(window, "egatariParts", {value: guard, configurable: true, writable: true, enumerable: false});
})();
// @legacy-part-base:end

// ---------------------------------------------------------------- 部品のデータの形（static shape。確かめるのは kit/shape.js の DECK.shape）
// 段階を数える前に確かめ、違えば（または mount・render が例外を出したら）部品を描かず、その場に知らせの札を出す（ほかのスライドは動く）。
// 知らせは DECK.componentErrors に積む（品質チェック（コマンド版・ブラウザ版）が読む）：
//   {slide, key, id, tag, label, index, phase: data | steps | mount | render, kind, …}
//   kind：shape（path・why・expected・got）、missing（JSON がない）、json（JSON が読めない。msg）、attr・attrJson（属性 attr の値）、
//         notText・empty（字で書く部品）、notLinks・noLinks（<a href> で書く部品）、exception（msg、dataLike：データの形が違うときによく出る言葉か）
//   shape・example：部品の宣言した形と見本（あれば）
DECK.componentErrors = [];
function compText(c){
  var t = "";
  [].forEach.call(c.childNodes, function(n){ if (!(n.nodeType === 1 && n.localName === "script")) t += n.textContent; });
  return t.trim();
}
function compProblem(c){
  var C = c.constructor, decl = C.props || {}, sh = C.shape, SH = DECK.shape;
  for (var name in decl){
    var d = decl[name], a = c.getAttribute(name);
    if (d.type !== "json" || a === null) continue;
    var v;
    try { v = JSON.parse(a); } catch (e) { return {kind: "attrJson", attr: name, msg: String(e && e.message || e), example: JSON.stringify(d.default)}; }
    var ea = d.shape && SH ? SH.check(d.shape, v) : null;
    if (ea) return Object.assign({kind: "attr", attr: name, example: JSON.stringify(d.example !== undefined ? d.example : d.default)}, ea);
  }
  var data;
  try { data = c.data; } catch (e) { return {kind: "json", msg: String(e && e.message || e)}; }
  if (!sh || !SH) return null;
  if (sh.text){ if (data !== null) return {kind: "notText"}; if (!compText(c)) return {kind: "empty"}; return null; }
  if (sh.links){ if (data !== null) return {kind: "notLinks"}; if (!c.querySelector("a[href]")) return {kind: "noLinks"}; return null; }
  if (sh.schema){
    if (data === null) return {kind: "missing"};
    var e2 = SH.check(sh.schema, data);
    if (e2 && e2.path === "" && e2.why === "type" && SH.typeOf(data) === "object" && [].concat(sh.schema.type)[0] === "array"){
      // 配列のはずが object：よくある書き方（{"series": [...], "xr": [...]}）なら、どれが属性で、どの配列が中身かを言う
      var ks = Object.keys(data);
      e2.keys = ks;
      e2.attrKeys = ks.filter(function(k){ return Object.prototype.hasOwnProperty.call(decl, k); });
      // 中身らしい配列：object の並び（{"series": [{…}]}）を先に、なければ属性でない配列
      var arr = ks.filter(function(k){ return Array.isArray(data[k]); });
      e2.arrayKey = arr.filter(function(k){ return SH.typeOf(data[k][0]) === "object"; })[0] || arr.filter(function(k){ return e2.attrKeys.indexOf(k) < 0; })[0] || null;
      var it = e2.arrayKey && data[e2.arrayKey][0];
      if (it && SH.typeOf(it) === "object" && sh.schema.items){ var ei = SH.check(sh.schema.items, it, "[0]"); if (ei) e2.inner = ei; }
    }
    if (e2) return Object.assign({kind: "shape"}, e2);
  }
  return null;
}
function errText(e){ return e && e.message !== undefined ? (e.name && e.name !== "Error" ? e.name + ": " : "") + e.message : String(e); }
function compFail(c, s, i, p, phase){
  if (c._bad) return;
  var tag = c.tagName.toLowerCase(), sh = c.constructor.shape || {}, SH = DECK.shape;
  var rec = Object.assign({slide: i, key: s._key || s.getAttribute("data-key") || s.id || ("s" + (i + 1)), id: s.id || null, tag: tag,
    label: c.getAttribute("aria-label") || "", index: [].indexOf.call(s.querySelectorAll(tag), c), phase: phase}, p);
  if (rec.kind === "exception") rec.dataLike = !!(SH && SH.dataLike(rec.msg));
  if (sh.schema && SH && rec.shape === undefined) rec.shape = SH.brief(sh.schema);
  if (sh.example !== undefined && rec.example === undefined) rec.example = typeof sh.example === "string" ? sh.example : JSON.stringify(sh.example);
  c._bad = rec;
  DECK.componentErrors.push(rec);
  console.warn("[deck] " + tag + " (" + (s.id || rec.key) + "): " + compSummary(rec, false));
  // 描かない：段階は属性 steps（なければ 0）、mount は札を出すだけ、render・duration・cues は何もしない
  var n = stepInt(c.getAttribute("steps"), tag + " steps");
  Object.defineProperty(c, "steps", {value: n !== null ? n : 0, configurable: true});
  c.mount = function(){ compPlaceholder(c, rec); };
  c.render = function(){}; c.duration = function(){ return 0; }; c.cues = function(){ return null; };
}
// 札の 1 行（実行系の言葉。くわしい知らせは品質チェックの言葉 kit/check-messages.mjs の compData）
function compSummary(r, ja){
  var at = r.path ? r.path : (ja ? "データ" : "data");
  switch (r.kind){
    case "shape": return r.why === "required" ? (ja ? at + " がない（" + r.expected + "）" : at + " is missing (" + r.expected + ")")
      : r.why === "unknown" ? (ja ? "知らない欄 " + r.key : "unknown field " + r.key)
      : r.why === "anyOf" ? (ja ? (r.path || "データ") + " に " + r.expected + " がない" : (r.path || "data") + " needs " + r.expected)
      : (ja ? at + "：" + r.expected + " のはずが " + r.got : at + ": expected " + r.expected + ", got " + r.got);
    case "missing": return ja ? "データ（子の <script type=\"application/json\">）がない" : "no data (child <script type=\"application/json\">)";
    case "json": return (ja ? "データの JSON が読めない：" : "the data is not valid JSON: ") + r.msg;
    case "attrJson": return (ja ? "属性 " + r.attr + " の JSON が読めない：" : "attribute " + r.attr + " is not valid JSON: ") + r.msg;
    case "attr": return (ja ? "属性 " + r.attr + (r.path ? " の " + r.path : "") + "：" + r.expected + " のはずが " + r.got : "attribute " + r.attr + (r.path ? " at " + r.path : "") + ": expected " + r.expected + ", got " + r.got);
    case "notText": return ja ? "JSON ではなく要素の中の字で書く" : "write it as text inside the element, not JSON";
    case "empty": return ja ? "中身の字がない" : "no text inside";
    case "notLinks": return ja ? "JSON ではなく子の <a href> で書く" : "write it as child <a href> links, not JSON";
    case "noLinks": return ja ? "子の <a href> がない" : "no child <a href> links";
    default: return (ja ? "描けない：" : "cannot draw: ") + r.msg;
  }
}
function compPlaceholder(c, r){
  [].slice.call(c.childNodes).forEach(function(n){ if (!(n.nodeType === 1 && n.localName === "script")) c.removeChild(n); });
  var box = document.createElement("div");
  box.className = "m-error"; box.setAttribute("role", "note");
  box.textContent = "<" + r.tag + "> " + (DECK.ja ? "のデータの形が違う：" : "data problem: ") + compSummary(r, DECK.ja);
  c.appendChild(box);
}

// キットの形式（<section data-anim="名前">、DECK.ANIM.名前 = function(slide, k, instant)）の互換。
// 実時間の補間に頼るので、動画の書き出しでは段階ごとの最終状態になる。新しい図は部品で書く
// @legacy-part-helpers:start
var ANIM = DECK.ANIM = DECK.ANIM || {};
DECK.tween = function(slide, ms, f){
  var tok = slide._tok;
  return new Promise(function(res){
    if (REDUCE || ms <= 0 || DECK.mode === "video"){ f(1); res(); return; }
    var t0 = performance.now();
    (function loop(now){
      if (slide._tok !== tok){ res(); return; }
      var t = Math.min(1, (now - t0) / ms); f(ease(t));
      if (t < 1) requestAnimationFrame(loop); else res();
    })(t0);
  });
};
DECK.wait = function(slide, ms){ var tok = slide._tok; return new Promise(function(r){ setTimeout(function(){ r(slide._tok === tok); }, REDUCE || DECK.mode === "video" ? 0 : ms); }); };
DECK.COL = {red: "var(--emph)", blue: "var(--term)", k: "var(--fg)", gray: "var(--line)", gtxt: "var(--muted)"};
// @legacy-part-helpers:end
function legacy(s, k, instant){
  var a = s.getAttribute("data-anim");
  if (!a || !ANIM[a]) return;
  if (s._legacyAt === k) return;
  s._legacyAt = k;
  try { ANIM[a](s, k, instant); } catch (e) { console.error(a, e); }
}
DECK.define = function(name, cls){ if (!customElements.get(name)) customElements.define(name, cls); };

// ---------------------------------------------------------------- 部品庫 2.0 のパーツ（format spec §6.1・§8.4）
// 2.0 のパーツは DECK.define ではなく、組み立てが書き込む登録簿（kit/parts-registry.js、globalThis.egatariParts）で定義される。
// 登録簿の status() は {defined: ["name@version"], failed: [{name, version, element?, reason}]}（§6.1）。失敗の要素は failed[].element で引く。
// 再生器は 2.0 のパーツ（定義された要素のうち 1.x の DECK.MotionElement でないもの）に ctx だけを渡す（ctx.deck は渡さない）。1.x の部品は今までどおり
function parts2(){
  var R = window.egatariParts;
  if (!R || typeof R.status !== "function") return null;
  var st;
  try { st = R.status(); } catch (e) { return null; }
  if (R.playerGuard && !(st && st.failed && st.failed.length)) return null;   // 登録簿の代わりの受け（上）が何も受けていない：1.x だけのファイル
  return st && Array.isArray(st.defined) && Array.isArray(st.failed) ? st : null;
}
var P2 = null;   // init で読む：登録簿の status()
function isPart2(e){
  if (!P2 || !e.localName || isLegacyPart(e)) return false;
  var C = customElements.get(e.localName);
  return !!C && e instanceof C && typeof e.render === "function" && typeof e.mount === "function";
}
// 登録簿が失敗を記録したパーツ（と、それに頼るパーツ）の要素：最後の状態の字の代わり（aria-label）を出し、品質チェックに知らせる。
// duplicate（2 度目の define）と、その要素の名前がほかのパーツで定義できているもの（element）は、最初のものが動くので字の代わりにしない
function partFailures(s, i){
  if (!P2) return;
  P2.failed.forEach(function(f){
    var tag = f.element;
    if (typeof tag !== "string" || !tag || f.reason === "duplicate" || customElements.get(tag)) return;
    var list;
    try { list = s.querySelectorAll(tag); } catch (e) { return; }   // 名前でない element（meta の失敗）
    [].forEach.call(list, function(e){
      if (e._partFailed) return;
      e._partFailed = true;
      var rec = {slide: i, key: s._key || s.getAttribute("data-key") || s.id || ("s" + (i + 1)), id: s.id || null, tag: tag, label: e.getAttribute("aria-label") || "",
        index: [].indexOf.call(list, e), phase: "define", kind: "exception", reason: f.reason, msg: f.name + "@" + f.version + ": " + f.reason + (f.why ? " (" + f.why + ")" : "")};
      DECK.componentErrors.push(rec);
      console.warn("[deck] " + tag + " (" + (s.id || rec.key) + "): " + rec.msg);
      [].slice.call(e.childNodes).forEach(function(n){ if (!(n.nodeType === 1 && n.localName === "script")) e.removeChild(n); });
      var box = document.createElement("div");
      box.className = "m-error"; box.setAttribute("role", "note"); box.setAttribute("data-part-failure", "define");
      box.textContent = (e.getAttribute("aria-label") || "").trim() || "<" + tag + ">";
      e.appendChild(box);
    });
  });
}

// ---------------------------------------------------------------- 外から渡されるデータ（build が埋め込む）
function json(id){ var s = document.getElementById(id); try { return s ? JSON.parse(s.textContent) : null; } catch (e) { console.error(id, e); return null; } }
// 鍵（スライドの鍵・段階の鍵）で引く表は原型のない object にする（鍵が __proto__ や constructor でも取り違えない）
function dict(o){ var d = Object.create(null); if (o && typeof o === "object") for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) d[k] = o[k]; return d; }
DECK.NARRATION = dict(json("deck-narration"));   // {slideKey: {stepKey: [{role, text, ttsParts?, ttsSegments?}]}}（ttsParts：読みを当てた話す部品。ttsSegments：言語の区切りのある発言の片ごとの [{lang?, text}]。読み上げが使う。字幕は text）
for (var narrKey in DECK.NARRATION) DECK.NARRATION[narrKey] = dict(DECK.NARRATION[narrKey]);
DECK.AUDIO = dict(json("deck-audio"));           // {"slideKey:stepKey": {src, dur, cues:[秒…]}}
DECK.MARKS = dict(json("deck-marks"));           // {"slideKey:stepKey": [{type:"cue"} | {type:"mark", id, effect, hold, label?} | {type:"clear"}]}
DECK.TIMING = dict(json("deck-timing"));         // {"slideKey:stepKey": {dur, hold, lead, pad_after}}
// deck-meta：持ち運べる形式の書き出しでは {format:<形式の名前>, version:{major,minor}, player:{name, version, title}, generator:{name, version, title}, docId, …}、
// ふつうの build では {version:"0.2.1"}。DECK.VERSION は今動いている実行系（プレーヤー）の版：player.version（format spec §4.1）。
// player のない前の版のファイル（§7.1）では、実行系を入れた generator.version。ふつうの build では Studio の版（package.json の version）。
// 作ったソフトの版（generator.version）は DECK.MADE_WITH（? の窓の「作成」の行は deck-meta から直に出す）
DECK.META = json("deck-meta") || {};
DECK.MADE_WITH = (DECK.META.generator && typeof DECK.META.generator.version === "string" && DECK.META.generator.version) || "";
DECK.VERSION = (DECK.META.player && typeof DECK.META.player.version === "string" && DECK.META.player.version) || DECK.MADE_WITH || (typeof DECK.META.version === "string" ? DECK.META.version : "");
// 持ち運べる形式の音声の参照（<scheme><blobId>）を data: URI にする：塊 <prefix><blobId>-0, -1, … を、次が無くなるまで順に復号してつなぐ
// （format spec §3.7・§4。形式の識別子は build が DECK.FORMAT に入れる（kit/core/format.mjs）。塊の境が 3 バイトの倍数（= を含まない）なら base64 の文字列をそのままつなげる）
var FMT = DECK.FORMAT || null;
function blobB64(id){
  if (!FMT) return null;
  var parts = [], n = 0, el, pad = false, P = FMT.blobPrefix + id + "-";
  while ((el = document.getElementById(P + n))){ var t = (el.textContent || "").trim(); if (t.indexOf("=") >= 0 && document.getElementById(P + (n + 1))) pad = true; parts.push(t); n++; }
  if (!n) return null;
  return pad ? btoa(parts.map(function(t){ return atob(t); }).join("")) : parts.join("");
}
function blobUri(id, known){
  var b64 = blobB64(id);
  if (b64 === null) return null;
  // deck-audio の mime があればそれを使い、なければ中身の先頭から推し量る
  if (typeof known === "string" && /^audio\/[a-z0-9.+-]+$/.test(known)) return "data:" + known + ";base64," + b64;
  var head = atob(b64.slice(0, 16)), mime = "audio/mpeg";
  if (head.slice(0, 4) === "RIFF") mime = "audio/wav";
  else if (head.slice(4, 8) === "ftyp") mime = "audio/mp4";
  else if (head.slice(0, 4) === "OggS") mime = "audio/ogg";
  return "data:" + mime + ";base64," + b64;
}
DECK.blobUri = blobUri;
for (var audioKey in DECK.AUDIO){
  var au = DECK.AUDIO[audioKey], am = FMT && au && typeof au.src === "string" && au.src.indexOf(FMT.uriScheme) === 0 && au.src.slice(FMT.uriScheme.length);
  if (am && /^[A-Za-z0-9_]{1,32}$/.test(am)){ var uri = null; try { uri = blobUri(am, au.mime); } catch (e) { console.warn("audio blob is not base64: " + am); } if (uri) au.src = uri; else { console.warn("audio blob not found: " + am); delete DECK.AUDIO[audioKey]; } }
}
// 発表者だけが原稿の控えを読む。実行用の台本には指示を入れない（format spec §8.2）。
// 通常の build は元の台本の控え、持ち運べる形式は索引と塊。再生専用には控えがない。
DECK.scriptSource = async function(){
  var source = json("studio-script-source");
  if (typeof source === "string") return source;
  if (!FMT) return null;
  var el = document.getElementById(FMT.indexId);
  if (!el) return null;
  async function checked(bytes, want){
    if (!window.crypto || !crypto.subtle) return false;
    var d = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(d, function(b){ return b.toString(16).padStart(2, "0"); }).join("") === want;
  }
  try {
    var text = el.textContent || "";
    var indexHash = el.getAttribute("data-sha256");
    var ix = JSON.parse(text), id = ix.files && ix.files["narration.md"], b = ix.blobs && ix.blobs[id];
    if (!b || !Array.isArray(b.chunks) || b.bytes > 16 * 1024 * 1024) return null;
    var bytes = new Uint8Array(b.bytes), at = 0;
    for (var chunk of b.chunks){
      var node = document.getElementById(chunk);
      if (!node) return null;
      var part = atob(node.textContent.trim());
      if (at + part.length > bytes.length) return null;
      for (var j = 0; j < part.length; j++) bytes[at++] = part.charCodeAt(j);
    }
    if (at !== bytes.length || !await checked(new TextEncoder().encode(text), indexHash) || !await checked(bytes, b.sha256)) return null;
    return new TextDecoder("utf-8", {fatal: true}).decode(bytes);
  } catch (e) { return null; }
};
// 音声の作り方（format spec §5.2 の kind：tts・recorded・imported）。まず deck-audio の kind（build がどの出力にも写す。再生専用の派生は索引を持たない）、
// なければ索引の音声の記録の kind（古い 1 ファイル。索引の data-sha256 を確かめてから読み、DECK.AUDIO_KIND に入れて deck:aiaudio を知らせる）。
// dry-run の無音は何も示さない。§7.3：合成した声（tts）は操作の帯の小さな札「AI 音声」・キーの一覧・発表者ビューで、
// 作り方の記録がない音声（imported）はキーの一覧と発表者ビューだけで示す（舞台と字幕には何も出さない）
var KINDS = {tts: 1, recorded: 1, imported: 1};
DECK.AUDIO_KIND = dict(null);
DECK.AI_AUDIO = dict(null);
DECK.audioKind = function(key){
  var a = DECK.AUDIO[key];
  if (!a) return null;
  if (typeof a.kind === "string" && KINDS[a.kind] === 1) return a.kind;
  return DECK.AUDIO_KIND[key] || null;
};
DECK.aiVoice = function(key){ return DECK.audioKind(key) === "tts"; };
DECK.unknownVoice = function(key){ return DECK.audioKind(key) === "imported"; };
DECK.hasAiVoice = function(){ for (var k in DECK.AUDIO) if (DECK.aiVoice(k)) return true; return false; };
DECK.hasUnknownVoice = function(){ for (var k in DECK.AUDIO) if (DECK.unknownVoice(k)) return true; return false; };
(function(){
  var el = FMT && FMT.indexId && document.getElementById(FMT.indexId);
  if (!el || el.tagName !== "SCRIPT") return;
  var t = el.textContent || "", want = (el.getAttribute("data-sha256") || "").trim();
  if (t.indexOf('"audio"') < 0) return;
  function read(){
    var ix; try { ix = JSON.parse(t); } catch (e) { return; }
    var au = ix && typeof ix.audio === "object" && ix.audio ? ix.audio : null, n = 0;
    if (!au) return;
    for (var k in au){
      if (!Object.prototype.hasOwnProperty.call(au, k) || !DECK.AUDIO[k] || !au[k] || KINDS[au[k].kind] !== 1) continue;
      if (au[k].recipe && au[k].recipe.engine === "dry-run") continue;
      DECK.AUDIO_KIND[k] = au[k].kind;
      if (DECK.audioKind(k) === "tts") DECK.AI_AUDIO[k] = true;
      if (DECK.audioKind(k) !== "recorded") n++;
    }
    if (n) document.dispatchEvent(new CustomEvent("deck:aiaudio", {detail: {n: n}}));
  }
  // 確かめられない環境（安全でない http: など。crypto.subtle がない）では確かめずに読む：印は多めに出る方へ倒す（出し忘れるより良い）
  if (!window.crypto || !crypto.subtle || typeof TextEncoder === "undefined"){ setTimeout(read, 0); return; }
  crypto.subtle.digest("SHA-256", new TextEncoder().encode(t)).then(function(d){
    var u = new Uint8Array(d), hx = ""; for (var i = 0; i < u.length; i++) hx += (u[i] < 16 ? "0" : "") + u[i].toString(16);
    if (hx === want) read();
  }).catch(function(){});
})();
// スクリプトなしで読める層（format spec §2.1。全段階の口述原稿の文字）は、実行系が動くときは隠す
(function(){ var r = FMT && document.getElementById(FMT.readableId); if (r) r.hidden = true; })();

// ---------------------------------------------------------------- フィードバックの宛先（? の一覧と発表者ビューのリンク）
// <html data-feedback-url="…"> で宛先を変え、data-feedback="off" で消す（DECK.FEEDBACK_URL = null）
// 付けるのは版・ブラウザ・OS・言語・モードだけ。デッキの中身は送らない
DECK.FEEDBACK_URL = (function(){
  var h = document.documentElement;
  if (/^(off|false|no|0)$/i.test(h.getAttribute("data-feedback") || "")) return null;
  return h.getAttribute("data-feedback-url") || "https://github.com/egatari/egatari-studio/issues/new";
})();
function shortUA(){
  var u = navigator.userAgent || "", m;
  if ((m = u.match(/Edg\/(\d+)/))) return "Edge " + m[1];
  if ((m = u.match(/Firefox\/(\d+)/))) return "Firefox " + m[1];
  if ((m = u.match(/(?:Chrome|CriOS)\/(\d+)/))) return (/HeadlessChrome/.test(u) ? "HeadlessChrome " : "Chrome ") + m[1];
  if ((m = u.match(/Version\/(\d+(?:\.\d+)?).*Safari/))) return "Safari " + m[1];
  return u.slice(0, 60);
}
function shortOS(){
  var u = navigator.userAgent || "";
  return /Windows/.test(u) ? "Windows" : /iPhone|iPad/.test(u) ? "iOS" : /Mac OS X|Macintosh/.test(u) ? "macOS" : /Android/.test(u) ? "Android" : /Linux/.test(u) ? "Linux" : "";
}
// 送り先の URL（GitHub の issue form なら feedback.yml を選び、欄に値を入れる）。無効なら null
DECK.feedbackUrl = function(){
  if (!DECK.FEEDBACK_URL) return null;
  var u;
  try { u = new URL(DECK.FEEDBACK_URL, location.href); } catch (e) { return null; }
  if (/\/issues\/new\/?$/.test(u.pathname) && !u.searchParams.has("template")) u.searchParams.set("template", "feedback.yml");
  // version はプレーヤーの版。作ったソフトの版が別にあれば context に添える（made=…）
  var v = {version: DECK.VERSION, browser: shortUA(), os: shortOS(),
    context: "lang=" + (document.documentElement.lang || "ja") + ", mode=" + DECK.mode + (Q.get("presenter") ? ", presenter" : "") +
      (DECK.MADE_WITH && DECK.MADE_WITH !== DECK.VERSION ? ", made=" + DECK.MADE_WITH : "")};
  for (var k in v) if (v[k] && !u.searchParams.has(k)) u.searchParams.set(k, v[k]);
  return u.href;
};

// ---------------------------------------------------------------- 段階表示
// 位置と再生の状態（i, k、知らせる t、再生中か、位置が変わったわけ cause：control・link・seek・play、リンクの「戻る」の跡）は
// PositionStore（kit/core/position.mjs。build が DECK.PositionStore として前に入れる）が持つ。舞台は描いた位置を書き、知らせは購読者が送る
if (typeof DECK.PositionStore !== "function") throw new Error("deck.js: DECK.PositionStore がない（kit/core/position.mjs を先に読み込む） / missing DECK.PositionStore (load kit/core/position.mjs first)");
var POS = DECK.PositionStore();
var slides = [], fadeFrom = -1, raf = 0, auto = null, lastPos = null, lastT = Infinity;
// ctx.entered（format spec §8.4）：別のスライドから入ったか、跳んで入った（リンク・一覧・ページ番号・発表者ビューや編集の goto・開いたとき）あとの最初の描画で true。
// jumpTo：跳んだ先のスライド（go が step でない動きで書き、seek の最初の描画が読んで消す）
var jumpTo = -1;

function setupSlide(s, i, mainEnd){
  // 小さい注記の印は部品が mount で付けたものにだけ効く：書き手がデッキに書いたものは、部品の中に手で書いた子も含め、部品が作る前にここで外す
  // （名前は kit/core/layout-scan.mjs の ANNOT_ATTR と同じ。tools/test-check-overflow.mjs が合っているか確かめる）
  [].forEach.call(s.querySelectorAll("[data-annot]"), function(e){ e.removeAttribute("data-annot"); });
  var autoList = !s.classList.contains("static") && !s.classList.contains("nostep") && !s.querySelector("[data-step]") && !s.querySelector("[data-from]");
  if (autoList) [].slice.call(s.querySelectorAll(".body > ul > li, .body > ol > li")).forEach(function(li, k){ li.setAttribute("data-step", k + 1); });
  var items = [].slice.call(s.querySelectorAll("[data-step]")).filter(function(e){
    var n = stepInt(e.getAttribute("data-step"), "data-step（" + (s.id || "s" + (i + 1)) + "）");
    if (n === null) e.removeAttribute("data-step");   // 段階表示の外に出す（常に見える）
    return n !== null;
  });
  var comps = [].slice.call(s.querySelectorAll("*")).filter(function(e){ return isLegacyPart(e) || isPart2(e); });
  // 部品庫 2.0 のパーツ（format spec §6.1）：登録簿が失敗を記録したパーツの要素は、字の代わりを出して知らせる
  partFailures(s, i);
  // データの形を先に確かめる（段階の数はデータから決まる部品が多い）。違えば描かない。
  // 2.0 のパーツは自分で確かめる（§6.1 Data shapes：再生器は確かめない）。ここでは段階の数を読むときの例外だけを止める（2 段目の守り）
  comps.forEach(function(c){
    c._slide = s; c._i = i;
    if (c._v2 === undefined) c._v2 = !(isLegacyPart(c));
    var p = c._v2 ? null : compProblem(c);
    if (p){ compFail(c, s, i, p, "data"); return; }
    try { var n = c.steps; if (typeof n !== "number" || !isFinite(n)) throw new TypeError("steps is " + n); }
    catch (e) { compFail(c, s, i, {kind: "exception", msg: errText(e)}, "steps"); }
  });
  var max = 0;
  items.forEach(function(e){ max = Math.max(max, +e.getAttribute("data-step")); });
  comps.forEach(function(c){ max = Math.max(max, c.from + c.steps - 1); });
  max = Math.max(max, stepInt(s.getAttribute("data-steps"), "data-steps（" + (s.id || "s" + (i + 1)) + "）") || 0);   // キットの形式（data-anim）の互換
  var c = s.querySelector(".concl");
  if (s.classList.contains("static")){ max = 0; }
  else if (c){ max += 1; c.setAttribute("data-step", max); c.setAttribute("data-concl", ""); items.push(c); }
  s._tok = 0;
  s._max = max; s._items = items; s._comps = comps; s._cstep = c && !s.classList.contains("static") ? max : -1;
  // 答えの印（format spec §8.4、Player P1）：data-preview="none" の要素と、static preview = "none" を宣言した部品（部品庫の manifest の
  // preview: "none" と同じ宣言）。先のステップを薄く見せるときも、その中は薄くせず先の段階を隠す。部品は自分で先の段階を描かない
  var npRoots = [].slice.call(s.querySelectorAll('[data-preview="none"]')).concat(comps.filter(function(x){ return x.constructor && x.constructor.preview === "none"; }));
  var inNp = function(e){ return npRoots.some(function(r){ return r === e || r.contains(e); }); };
  items.forEach(function(e){ e._noPrev = inNp(e); });
  comps.forEach(function(x){ x._ctxNoPrev = !!x.closest('[data-preview="none"]'); });   // 書き手が印を付けた部品には preview:false を渡す
  s._npHide = npRoots.filter(function(r){ return !(r.hasAttribute("data-step") && items.indexOf(r) >= 0); }).map(function(r){
    var host = r.parentElement && r.parentElement.closest("[data-step]");
    return host && s.contains(host) && items.indexOf(host) >= 0 ? {el: r, step: +host.getAttribute("data-step"), op: r.style.opacity, hidden: false} : null;
  }).filter(Boolean);
  s._key = s.getAttribute("data-key") || s.id || ("s" + (i + 1));
  s._morph = s.hasAttribute("data-morph") ? s.getAttribute("data-morph") : null;   // "" なら前のスライドから
  // 線を描く要素（.draw）は、それを含む段階の要素に紐づける
  s._draws = [].slice.call(s.querySelectorAll(".draw")).map(function(d){
    var host = d.closest("[data-step]");
    return {el: d, noPrev: inNp(d), step: host && s.contains(host) ? +host.getAttribute("data-step") : (d.hasAttribute("data-step") ? +d.getAttribute("data-step") : 0),
            dur: d.classList.contains("drawslow") ? T.drawSlow : T.draw, at: +(d.getAttribute("data-at") || 0)};
  });
  if (i > 0 && !s.querySelector(":scope > .pn")){
    var pn = document.createElement("div"); pn.className = "pn";
    pn.textContent = (i < mainEnd) ? (i + 1) + "/" + mainEnd : (DECK.ja ? "付録" : "Appendix");
    s.appendChild(pn);
  }
}

function stepKey(s, k){ return k === s._cstep ? "concl" : String(k); }
DECK.stepKey = function(i, k){ return slides[i]._key + ":" + stepKey(slides[i], k); };

// 部品の段階と時刻。音声の cue と部品の cues が両方あれば、部品の時刻を区分線形に伸縮する
function compPos(c, K, t, audioCues){
  var k = Math.max(0, Math.min(c.steps, K - c.from + 1));
  var inRange = K - c.from + 1 === k && k >= 1;
  if (!inRange) return {k: k, t: Infinity};
  var cc = safeCues(c, k);
  if (t !== Infinity && cc && audioCues && cc.length && cc.length === audioCues.length){
    var src = [0].concat(audioCues), dst = [0].concat(cc), j = src.length - 1;
    while (j > 0 && t < src[j]) j--;
    var tc = j < src.length - 1 ? lerp(dst[j], dst[j + 1], (t - src[j]) / Math.max(1e-6, src[j + 1] - src[j])) : dst[j] + (t - src[j]);
    return {k: k, t: tc};
  }
  return {k: k, t: t};
}

// compPos の逆：部品の時刻 D になる実時間。伸縮しない（cue の数が合わない）ときは D のまま
function compRealTime(c, k, D, audioCues){
  var cc = safeCues(c, k);
  if (!(cc && audioCues && cc.length && cc.length === audioCues.length)) return D;
  var src = [0].concat(audioCues), dst = [0].concat(cc), n = src.length - 1;
  for (var j = 0; j < n; j++){
    if (D <= dst[j + 1]){
      var span = dst[j + 1] - dst[j];
      return span > 1e-9 ? src[j] + (D - dst[j]) * (src[j + 1] - src[j]) / span : src[j + 1];
    }
  }
  return src[n] + (D - dst[n]);
}

// 経た時間そのものを見せる部品（時計・カウントダウン）：部品の class の static clock = true（format spec §8.4。manifest は読まない）。
// 動きを減らす設定（prefers-reduced-motion）でも、この部品にだけ実際の t を渡す（Player P3）。ほかはすべて最後の状態
function isClock(c){ return !!(c.constructor && c.constructor.clock === true); }
// 段階 k の動きの長さ（秒、実時間）。部品の時刻が音声の cue で伸縮されるなら、その伸縮後の終わり。動きを減らす設定では時計の部品の長さだけ
function animDur(i, k){
  var s = slides[i], d = 0;
  if (REDUCE && !s._comps.some(isClock)) return 0;
  if (!REDUCE && k === 0 && i > 0) d = morphSrc(i) === i - 1 ? T.morph : T.slide;
  if (!REDUCE){
    s._items.forEach(function(e){ if (+e.getAttribute("data-step") === k) d = Math.max(d, +(e.getAttribute("data-at") || 0) + T.fade); });
    s._draws.forEach(function(w){ if (w.step === k) d = Math.max(d, w.at + T.drawDelay + w.dur); });
  }
  var ac = null;
  if (s._comps.length){
    ac = compCues(i, k);
    if (ac){ var lead = timing(i, k).lead || 0; ac = ac.map(function(x){ return x + lead; }); }
  }
  s._comps.forEach(function(c){
    if (REDUCE && !isClock(c)) return;
    var p = compPos(c, k, 0);
    if (p.t === Infinity) return;
    var D = safeDur(c, p.k);
    d = Math.max(d, D > 0 ? compRealTime(c, p.k, D, ac) : 0);
  });
  return d;
}

// 部品に渡す ctx.mode（format spec §8.4："talk" | "video"）：内部の "lecture" は talk（preview は別に渡す）
// ctx.slide はスライドの鍵（文字列。format spec §8.1・§8.4）。要素は渡さない（部品が要るなら自分で探す）
function ctxMode(){ return DECK.mode === "lecture" ? "talk" : DECK.mode; }
// ctx の残りの欄（format spec §8.4）：lang・slides・go・report・answer・visited。1.x の部品にも渡す（読まないだけ）。ctx.deck は 1.x の部品にだけ
var CTX_SLIDES = null, CTX_LANG = "ja";
var REPORT_CODES = {data: 1, attr: 1, range: 1, size: 1, layout: 1, theme: 1, error: 1};
var REPORT_ERRORS = {data: 1, attr: 1, error: 1};   // 品質チェックの誤り（ほかは DECK.componentReports にだけ。見た目の知らせ）
DECK.componentReports = [];
function ctxSlides(){
  return Object.freeze(slides.map(function(s){
    var conc = s._cstep >= 0;
    return Object.freeze({key: s._key, title: titleOf(s), steps: conc ? s._max - 1 : s._max, concl: conc});
  }));
}
// ctx.go(slideKey, stepKey?)：スライドへのリンクと同じ（format spec §9.1A。埋め込みのホストは止められる、Player P8）。動画では動かない
function ctxGo(slideKey, stepKey){
  if (!started || DECK.mode === "video") return false;
  var f = String(slideKey == null ? "" : slideKey) + (stepKey === undefined || stepKey === null ? "" : ":" + String(stepKey));
  var r = resolveFragment(f);
  if (r.error){ console.warn("deck.js: ctx.go(" + JSON.stringify(f) + "): " + r.error); return false; }
  return followLink(r);
}
function ctxVisited(key){ return DECK.visited(String(key)); }
// ctx.report(code, message)：部品ごとに同じ知らせは 1 回。code が語彙の外なら error として扱う（format spec §8.4）
function reporter(c){
  return function(code, message){
    var s = c._slide, i = c._i;
    if (!s) return;
    var given = String(code), cd = Object.prototype.hasOwnProperty.call(REPORT_CODES, given) ? given : "error", msg = String(message == null ? "" : message).slice(0, 1000);
    var seen = c._reports || (c._reports = Object.create(null)), sig = cd + "\n" + msg;
    if (seen[sig]) return;
    seen[sig] = true;
    var tag = c.tagName.toLowerCase();
    var rec = {slide: i, key: s._key, id: s.id || null, tag: tag, label: c.getAttribute("aria-label") || "", index: [].indexOf.call(s.querySelectorAll(tag), c),
      phase: "report", kind: "report", code: cd, msg: msg};
    if (cd !== given) rec.given = given.slice(0, 40);
    DECK.componentReports.push(rec);
    if (REPORT_ERRORS[cd]) DECK.componentErrors.push(rec);
    console.warn("[deck] " + tag + " (" + (s.id || s._key) + ") " + cd + ": " + msg);
  };
}
// ctx.answer(id, correct, value?)（format spec §8.4）：問いを持つパーツが見る人の答えを知らせる。見る人の状態でファイルには書かない。
// 記録（kit/track.js、Player P6 の answer）に deck:answer で渡す：{slideKey, index（スライドの中のパーツの番号）, id, correct, value?}。
// 動画・横に置く描画・発表者ビューなどの写し（DECK.view）・始まる前は渡さない。形の違う知らせ（correct が true・false・null でない）は捨てる。
// クラスの questions（format spec §8.4）にない id の答えは使わない（仕様：宣言していない id への答えは無視する）
function questionsOf(c){
  var q = c && c.constructor && c.constructor.questions;
  return Array.isArray(q) ? q.filter(function(x, j){ return typeof x === "string" && x !== "" && q.indexOf(x) === j; }) : [];
}
function answerer(c){
  return function(id, correct, value){
    var s = c._slide;
    if (!s || !started || ASIDE || DECK.mode === "video" || DECK.view) return;
    var a = DECK.Checks ? DECK.Checks.answerValue(correct, value) : null, ix = s._comps ? s._comps.indexOf(c) : -1;
    if (!a || ix < 0 || id === undefined || id === null || String(id) === ""){ console.warn("[deck] " + c.tagName.toLowerCase() + ": ctx.answer: not an answer (" + String(id) + ", " + String(correct) + ")"); return; }
    if (questionsOf(c).indexOf(String(id)) < 0){ console.warn("[deck] " + c.tagName.toLowerCase() + ": ctx.answer: \"" + String(id) + "\" is not in the part's questions; ignored"); return; }
    var d = {slideKey: s._key, index: ix, id: String(id).slice(0, 200), correct: a.correct};
    if ("value" in a) d.value = a.value;
    document.dispatchEvent(new CustomEvent("deck:answer", {detail: d}));
  };
}
// ファイルの問い（format spec §9.2）：どのスライドのパーツの要素も、クラスが宣言した questions を 1 組ずつ持つ（見たかどうかによらない）。
// 読み込めなかったパーツ（登録簿の失敗：要素が定義されず s._comps に入らない）と、包んだ失敗（c._bad：描けず最後の状態の代わりを出す）は問いを持たない。
// 返すもの：[{slideKey, index（スライドの中のパーツの番号）, id}]（kit/track.js が開いたときに数える）
DECK.questions = function(){
  var out = [];
  (slides || []).forEach(function(s){
    (s._comps || []).forEach(function(c, ix){ if (!c._bad) questionsOf(c).forEach(function(id){ out.push({slideKey: s._key, index: ix, id: id}); }); });
  });
  return out;
};
// Viewer input (format §8.4): totals belong to slide steps, never to duration()/the authored timeline.
var viewerStep = null, stepExtensions = Object.create(null), liveRun = null;
var inputEntry = 0, mirrorEntry = null, inputRendering = 0, inputMirroring = false;
function viewerAt(i, k, entered){
  if (ASIDE || DECK.mode === "video" || (DECK.view && DECK.view !== "follow")) return;
  if (entered){ stepExtensions = Object.create(null); inputEntry++; }
  viewerStep = {i: i, k: k};
}
function viewerInput(){ return !ASIDE && DECK.mode !== "video" && (!DECK.view || DECK.view === "follow"); }
// Sound timing uses this total at the live playback hook below. Video/aside renders use authored times.
DECK.stepExtension = function(i, k){
  if (!viewerInput() || !viewerStep) return 0;
  if (i === undefined){ i = viewerStep.i; k = viewerStep.k; }
  return i === viewerStep.i ? stepExtensions[k] || 0 : 0;
};
function ctxExtend(s, seconds, c){
  if (!started || !viewerInput() || !viewerStep || slides[viewerStep.i] !== s) return 0;
  var i = viewerStep.i, k = viewerStep.k, before = DECK.stepExtension(i, k);
  if (typeof seconds !== "number" || !isFinite(seconds) || seconds === 0) return before;
  var seg = DECK.timeline().find(function(g){ return g.i === i && g.k === k; });
  // The part clamps first (m-timer: remaining >= 0, total <= 1 hour); the player keeps the step length >= 0 and the total <= 1 hour.
  var elapsed = liveRun && liveRun.i === i && liveRun.k === k ?
    Math.min(Math.max(0, (seg ? seg.dur : 0) + before), Math.max(liveRun.t, runT(liveRun))) : 0;
  var total = Math.max(elapsed - (seg ? seg.dur : 0), Math.min(3600, before + seconds));
  total = Math.min(3600, total) || 0;
  stepExtensions[k] = total;
  if (DECK.view === "follow"){
    if (total !== before) post({type: "deck-cmd", cmd: "input", input: {type: "input", key: inputKey(s, c), id: "extend", value: total - before}});
    return total;
  }
  if (total !== before){
    queueInputState();
    // Events scheduled ahead were timed for the old length: drop them and cross again with the new timing.
    soundCancelAhead(liveRun && liveRun.i === i && liveRun.k === k ? liveRun : null, elapsed);
    // A finished/manual step can start its clock again; an active clock keeps its elapsed time.
    if (!liveRun) liveRun = {i: i, k: k, base: animDur(i, k), start: performance.now(), t0: 0, t: 0, first: false, from: -1};
    if (liveRun.i === i && liveRun.k === k && !raf){
      liveRun.start = performance.now(); liveRun.t0 = liveRun.t;
      raf = requestAnimationFrame(tickLive);
    }
  }
  scheduleAutoEnd();
  return total;
}
// Input keys use the slide key and the index in its component list (including non-input parts).
function inputKey(s, c){ return s._key + ":" + s._comps.indexOf(c); }
function inputPart(c){
  var C = c && c.constructor, meta = C && C.meta;
  return !!(c && ((DECK.VIEWER_INPUT || {})[c.localName] === true || (C && C.viewerInput === true) || (meta && meta.viewerInput === true)));
}
function inputTarget(e){
  var path = e.composedPath ? e.composedPath() : [], t = e.target;
  if (path.some(inputPart)) return true;
  for (; t; t = t.parentElement) if (inputPart(t)) return true;
  return false;
}
function inputElement(key){
  if (typeof key !== "string" || !viewerStep) return null;
  var s = slides[viewerStep.i];
  return s._comps.find(function(c){ return inputPart(c) && inputKey(s, c) === key; }) || null;
}
function validInput(m, c){
  if (!m || m.type !== "input" || !c || typeof m.value !== "number" || !isFinite(m.value)) return false;
  if (c.localName === "m-predict") return typeof c.input === "function" && Number.isInteger(m.id) && m.id >= 0 &&
    m.id < c.author.length && Number.isInteger(m.value) && m.value >= 0 && m.value <= 9999;
  if (c.localName === "m-timer") return m.id === "extend" && viewerStep.k >= c.from && viewerStep.k < c.from + c.steps;
  return false;
}
function applyInput(m){
  if (!started || !viewerInput() || DECK.view) return;
  var c = inputElement(m && m.key);
  if (!validInput(m, c)) return;
  if (c.localName === "m-predict") c.input(m.id, m.value);
  else ctxExtend(c._slide, m.value, c);
  queueInputState();
}
function inputState(){
  if (!viewerInput() || !viewerStep) return null;
  var s = slides[viewerStep.i], r = liveRun;
  return {entry: inputEntry, i: viewerStep.i, k: viewerStep.k,
    counts: s._comps.filter(function(c){ return inputPart(c) && c.localName === "m-predict" && typeof c.counts === "function"; })
      .map(function(c){ return {key: inputKey(s, c), counts: c.counts()}; }),
    extensions: Object.assign({}, stepExtensions),
    clock: r && r.i === viewerStep.i && r.k === viewerStep.k ? {t: r.t, base: r.base, running: !!raf} : null};
}
var inputQueued = false;
function queueInputState(){
  if (inputQueued || !DECK.ready || DECK.view || !viewerInput()) return;
  inputQueued = true;
  Promise.resolve().then(function(){
    inputQueued = false;
    var msg = {type: "deck-input-state", viewer: inputState()};
    if (presenter && !presenter.closed) presenter.postMessage(msg, "*");
    if (editorParent() && presenter !== window.parent) window.parent.postMessage(msg, "*");
  });
}
function mirrorInput(v){
  if (!v || !viewerInput() || DECK.view !== "follow" || !viewerStep || v.i !== viewerStep.i || v.k !== viewerStep.k) return;
  inputMirroring = true;
  try {
    mirrorEntry = v.entry;
    stepExtensions = Object.create(null);
    Object.keys(v.extensions || {}).forEach(function(k){
      var n = v.extensions[k];
      if (/^[0-9]+$/.test(k) && typeof n === "number" && isFinite(n) && n <= 3600) stepExtensions[k] = n;
    });
    (v.counts || []).forEach(function(p){
      var c = inputElement(p.key);
      if (!c || !Array.isArray(p.counts)) return;
      p.counts.forEach(function(n, i){ var m = {type: "input", id: i, value: n}; if (validInput(m, c)) c.input(i, n); });
    });
    stopLoop();
    var r = v.clock;
    if (r && typeof r.t === "number" && isFinite(r.t) && typeof r.base === "number" && isFinite(r.base)){
      liveRun = {i: v.i, k: v.k, t: r.t, base: r.base, start: performance.now() - r.t * 1000, first: false, from: -1};
      seek(v.i, v.k, r.t, undefined, true);
      if (r.running) raf = requestAnimationFrame(tickLive);
    } else seek(v.i, v.k, Infinity, undefined, true);
  } finally { inputMirroring = false; }
}
document.addEventListener("egatari-input", function(e){
  if (!started || !viewerInput() || inputRendering || inputMirroring) return;
  var c = e.target, s = viewerStep && slides[viewerStep.i];
  if (!s || s._comps.indexOf(c) < 0 || !inputPart(c)) return;
  if (!DECK.view){ queueInputState(); return; }
  // Timer changes already went through ctx.extend; its outgoing event contains a total, not a delta.
  if (c.localName !== "m-predict" || !e.detail || !Array.isArray(e.detail.counts)) return;
  e.detail.counts.forEach(function(n, i){
    var m = {type: "input", key: inputKey(s, c), id: i, value: n};
    if (validInput(m, c)) post({type: "deck-cmd", cmd: "input", input: m});
  });
});
var CTX_LIVE = Object.freeze({poll: function(id){
  if (!viewerInput() || DECK.view || !DECK.live || typeof DECK.live.poll !== "function") return null;
  var counts = DECK.live.poll(id);
  // Enforce the privacy floor even with a host-supplied live client; never pass identities through.
  if (!Array.isArray(counts) || !counts.length || !Array.from(counts).every(function(n){ return Number.isSafeInteger(n) && n >= 0; }) ||
      counts.reduce(function(a, b){ return a + b; }, 0) < 3) return null;
  return counts.slice();
}});
document.addEventListener("deck:live", function(){
  if (!started || !viewerInput() || !viewerStep) return;
  var v = viewerStep, r = liveRun;
  seek(v.i, v.k, r && raf ? runT(r) : Infinity, undefined, true);
});
function ctxFor(c, s, o){
  var x = {mode: ctxMode(), preview: previewOn() && !c._ctxNoPrev, slide: s._key, lang: CTX_LANG, slides: CTX_SLIDES,
    go: ctxGo, report: c._reportFn || (c._reportFn = reporter(c)), answer: c._answerFn || (c._answerFn = answerer(c)), visited: ctxVisited, extend: function(seconds){ return ctxExtend(s, seconds, c); },
    live: viewerInput() && !DECK.view && DECK.live && typeof DECK.live.poll === "function" ? CTX_LIVE : null};
  // 拡張 cast（§8.4 ctx.cast）：ファイルにキャラクターがあるときだけ
  if (CAST) x.cast = ctxCast();
  for (var k in o) x[k] = o[k];
  if (!c._v2) x.deck = DECK;
  return x;
}
// 2 段目の守り（format spec §6.1 Containment）：部品の duration・cues・layout が投げた例外は、再生器の外に出さない
function safeDur(c, k){ try { return c.duration(k) || 0; } catch (e) { compFail(c, c._slide, c._i, {kind: "exception", msg: errText(e)}, "duration"); c.mount(ctxFor(c, c._slide, {instant: true, entered: false})); return 0; } }
function safeCues(c, k){ try { return c.cues(k); } catch (e) { compFail(c, c._slide, c._i, {kind: "exception", msg: errText(e)}, "cues"); c.mount(ctxFor(c, c._slide, {instant: true, entered: false})); return null; } }
// layout(ctx)（format spec §8.4 Layout）：舞台の大きさが変わった・使う字が読み込まれた・隠れていたスライドが見えた・隠れていた文書が見えた（visibilitychange）ときに呼ぶ。
// 持つ部品だけ。投げたら 2 段目の守り。返すもの：呼んだ部品があったか
function layoutComps(list){
  var any = false;
  list.forEach(function(c){
    if (typeof c.layout !== "function" || c._bad) return;
    any = true;
    try { c.layout(ctxFor(c, c._slide, {instant: true, entered: false})); }
    catch (e) { compFail(c, c._slide, c._i, {kind: "exception", msg: errText(e)}, "layout"); c.mount(ctxFor(c, c._slide, {instant: true, entered: false})); }
  });
  return any;
}
// 大きさ・字が変わった：全部のスライドの部品の layout を呼び、呼んだものがあれば今の位置で描き直す（段階に入るのではない：entered・reset なし）
function relayout(){
  if (!started || !DECK.ready) return;
  var all = [];
  slides.forEach(function(s){ all = all.concat(s._comps); });
  if (layoutComps(all) && lastPos) seek(lastPos.i, lastPos.k, Infinity, undefined, true);
}
// 横に置く描画（format spec §8.4 entered）：印刷・書き出し・縮図（スライド一覧・品質チェック）のための描画と、その後の見ている位置への戻りは、
// スライドに入ったことにしない（ctx.entered は false、見る人の入力は消えない、触った部品の印も残す）。入れ子にしてよい。動画のコマは mode で（seek）
var ASIDE = 0, asideBack = null;
function asideBegin(){ if (ASIDE++ === 0) asideBack = {last: lastPos, jump: jumpTo}; }
function asideEnd(back){
  if (ASIDE === 0 || --ASIDE > 0) return;
  var b = asideBack; asideBack = null;
  lastPos = b.last; jumpTo = b.jump;
  if (back && lastPos) seek(lastPos.i, lastPos.k, Infinity, undefined, true);
}
// fn の中の DECK.seek は横に置く描画。終わったら見ている位置に戻して描く
DECK.aside = function(fn){ asideBegin(); try { return fn(); } finally { asideEnd(true); } };
// 先のステップを薄く見せるときの濃さ：テーマの --preview-opacity（format spec §8.4。base.css が 0.45 を置く）。
// 無いか範囲の外なら --lecture-dim（古い名前。base.css では --preview-opacity と同じ）、それも無ければ 0.45
function previewOpacity(){
  var cs = getComputedStyle(document.documentElement), v = parseFloat(cs.getPropertyValue("--preview-opacity"));
  if (!(v >= 0 && v <= 1)) v = parseFloat(cs.getPropertyValue("--lecture-dim"));
  return v >= 0 && v <= 1 ? v : .45;
}
// (i, k, t) の画面を描く。唯一の描画の入口。cont：実時間の再生の 2 コマ目から（同じ段階の続き。段階に入るのではない）
function seek(i, k, t, from, cont){
  i = Math.max(0, Math.min(slides.length - 1, i));
  var entered = !cont && !ASIDE && DECK.mode !== "video" && (lastPos === null || lastPos.i !== i || jumpTo === i);
  if (!cont && !ASIDE && jumpTo === i) jumpTo = -1;
  var shown = lastPos === null || lastPos.i !== i;   // 隠れていたスライドが見える（layout。format spec §8.4）
  var s = slides[i];
  k = Math.max(0, Math.min(s._max, k));
  var tReal = t;   // 時計の部品には、動きを減らす設定でも実際の t（isClock）
  if (REDUCE && t !== Infinity) t = Infinity;
  var mode = ctxMode(), lecture = previewOn();
  var dim = lecture ? previewOpacity() : 1;
  var entering = k === 0 && from !== undefined && from >= 0 && from !== i && t !== Infinity;
  var morph = entering && t < T.morph && morphSrc(i) === from;
  var fading = entering && !morph && t < T.slide;
  // 前の画面のモーフの跡を消す
  // 同じモーフの続きのコマなら覚えた計画を使い回し、書き手の値だけ戻す。ほかへ移るなら包んだ字と地の層も外す
  var mkey = morph ? from + ">" + i : null;
  slides.forEach(function(x){ if (x._morphOn) clearMorph(x._morphOn, mkey !== null && morphCache[mkey] === x._morphOn); });
  // 下に残す前のスライドは最終状態で描く（(i, 0, t, from) が呼び出し順によらず決まるように）
  if ((fading || morph) && !(slides[from]._final)){
    asideBegin(); try { seek(from, slides[from]._max, Infinity); } finally { asideEnd(false); }
  }
  // 強調の吹き出しの置き場所は (i, k, ∞) の配置で決める（format spec §8.5）：まだなら、最後の姿を 1 度描いて測っておく（drawMarks が覚える）
  if (t !== Infinity && labelsPending(i, k)){
    var la = s._legacyAt;
    asideBegin(); try { seek(i, k, Infinity); } finally { asideEnd(false); }
    s._legacyAt = la;
  }
  viewerAt(i, k, entered);
  slides.forEach(function(x, j){
    var on = j === i, under = (fading || morph) && j === from;
    x.classList.toggle("active", on);
    if (A11Y && x._ah !== !on){ x._ah = !on; if (on){ x.removeAttribute("aria-hidden"); x.inert = false; } else { x.setAttribute("aria-hidden", "true"); x.inert = true; } }
    x.style.visibility = on || under ? "visible" : "hidden";
    x.style.zIndex = on ? 2 : under ? 1 : 0;
    x.style.opacity = on ? (fading ? prog(t, 0, T.slide) : 1) : under ? 1 : 0;
  });
  if (!s.classList.contains("static")){
    s._items.forEach(function(e){
      var n = +e.getAttribute("data-step"), at = +(e.getAttribute("data-at") || 0);
      var p = n < k ? 1 : n > k ? 0 : prog(t, at, T.fade);
      var lift = !(e instanceof SVGElement) && e.tagName !== "TR" && !e.closest("svg");
      // 答えの印（data-preview="none"、preview:"none" の部品。e._noPrev）は薄く見せず、発表と同じく先の段階を隠す
      var faint = lecture && !e._noPrev;
      // 持ち上げない要素（SVG の中・表の行）の transform には触れない：style.transform は SVG の transform 属性に勝つので、
      // "none" を書くと書き手の <g data-step transform="translate(…)"> が原点に飛ぶ（handoff #128）
      if (faint){
        e.style.opacity = n <= k ? 1 : dim;
        if (lift) e.style.transform = "none";
      } else {
        e.style.opacity = p;
        if (lift) e.style.transform = p < 1 ? "translateY(" + ((1 - p) * 14).toFixed(2) + "px)" : "none";
      }
      e.classList.toggle("on", n <= k);
      // 発表では、まだ出ていない段階を読み上げない（授業モードでは薄く見えているので読む）
      if (A11Y){ var ah = !faint && n > k; if (e._ah !== ah){ e._ah = ah; if (ah) e.setAttribute("aria-hidden", "true"); else e.removeAttribute("aria-hidden"); } }
    });
  }
  s._draws.forEach(function(w){
    var p = s.classList.contains("static") || (lecture && !w.noPrev) || w.step < k ? 1 : w.step > k ? 0 : prog(t, w.at + T.drawDelay, w.dur);
    w.el.style.strokeDashoffset = (1 - p).toFixed(4);
  });
  // 薄く見せる段階の要素の中にある答えの印（段階を持たない data-preview="none" の要素・preview:"none" の部品）は、その段階まで隠す
  s._npHide.forEach(function(x){
    var hide = lecture && x.step > k;
    if (x.hidden !== hide){ x.hidden = hide; x.el.style.opacity = hide ? "0" : x.op; if (A11Y){ if (hide) x.el.setAttribute("aria-hidden", "true"); else x.el.removeAttribute("aria-hidden"); } }
  });
  // 部品の伸縮に使うのは {cue} の区切りの時刻だけ（{mark} の時刻は注目の演出が使う）
  var ac = compCues(i, k);
  if (shown && started) layoutComps(s._comps);
  s._comps.forEach(function(c){
    var tc = REDUCE && isClock(c) ? tReal : t;
    // Keep a shortened/extended clock at its actual live endpoint, including a later layout redraw.
    if (isClock(c) && viewerInput() && tc === Infinity && liveRun && liveRun.i === i && liveRun.k === k && DECK.stepExtension(i, k)) tc = liveRun.t;
    var lead = tc === Infinity ? 0 : (timing(i, k).lead || 0);
    var p = compPos(c, k, tc, ac && ac.map(function(x){ return x + lead; }));
    var ctx = ctxFor(c, s, {instant: p.t === Infinity, entered: entered});
    inputRendering++;
    try {
      // 見ている人が触った部品は、段階に入るとき（同じ段階に入り直すときも）宣言どおりの画面に戻す（docs/contract.md §3）。横に置く描画では戻さない
      if (c._touched && !cont && !ASIDE){ c._touched = false; untouch(c, p.k, ctx); }
      c.render(p.k, p.t, ctx);
    }
    catch (e) { compFail(c, s, i, {kind: "exception", msg: errText(e)}, "render"); c.mount(ctxFor(c, s, {instant: true, entered: false})); }
    finally { inputRendering--; }
  });
  if (lastPos && lastPos.i !== i){ var ls = slides[lastPos.i]; ls._tok++; ls._legacyAt = undefined; }
  legacy(s, k, t === Infinity);
  drawMarks(s, i, k, lecture ? Infinity : t, t === Infinity);
  if (morph) applyMorph(morphPlan(from, i), t);
  s._final = k === s._max && t === Infinity;
  POS.at(i, k);
  if (CAP.on) drawCaption(i, k, t);
  if (CST.el && CAST_ON) castDraw(i, k, t);
  var bar = document.getElementById("bar");
  if (bar) bar.style.width = ((i + 1) / slides.length * 100) + "%";
  lastPos = {i: i, k: k}; if (!ASIDE) lastT = tReal;
}
// 見ている人が部品を手で変えた状態（m-kobun の札を開く、回す、値をずらす）は (i, k, t) の外（format spec §8.4）。
// 部品の中で押す・触る・キーを打つ・ホイールを回すと印を付け、次に段階に入るとき（seek。実時間の再生の続きのコマは除く）に
// 別の段階を描いてから（段階が動いたら手で変えた状態を捨てる、の決まりで捨てさせる）、ctx.reset を付けてその段階を描く。
// 触っていない部品は今までどおり 1 回だけ描く（動画の書き出しと送りの手間は変わらない）
var TOUCH_EVENTS = ["pointerdown", "keydown", "wheel", "input", "change"];
function watchTouch(c){
  var mark = function(){ c._touched = true; };
  TOUCH_EVENTS.forEach(function(n){ c.addEventListener(n, mark, {capture: true, passive: true}); });
}
function untouch(c, k, ctx){
  ctx.reset = true;
  var n = c.steps, other = k > 0 ? 0 : n > 0 ? 1 : -1;
  if (other >= 0){ var o = {}; for (var m in ctx) o[m] = ctx[m]; o.instant = true; o.entered = false; c.render(other, Infinity, o); }
}
// 起動の前（部品の mount の前）に頼まれた seek は覚えておき、mount の後に描く（最後の 1 つ）
var started = false, pendingSeek = null, pendingGo = null;   // started：start() に入った（mount を始めた）
DECK.seek = function(i, k, t, from){ if (!started){ pendingSeek = [i, k, t, from]; return; } if (!ASIDE){ soundStop(); stopLoop(); } return seek(i, k, t, from); };

// ---------------------------------------------------------------- モーフ（docs/contract.md §8）
// data-morph のスライドに段階 0 で入るとき、元のスライドと同じ data-id の要素が元の位置から滑ってくる。
// 画面は (i, 0, t, from) だけで決まる：位置は元の最終状態と先の段階 0 の配置から測って (from, i) ごとに覚える
var morphCache = {};
function morphSrc(i){
  var s = slides[i], m = s && s._morph;
  if (m === null || m === undefined) return -1;
  if (m === "") return i - 1;
  for (var j = 0; j < slides.length; j++) if (slides[j]._key === m) return j === i ? -1 : j;
  return -1;
}
function idMap(s){
  var m = {}, dup = [];
  [].forEach.call(s.querySelectorAll("[data-id]"), function(e){
    if (e.closest("svg")) return;
    var id = e.getAttribute("data-id");
    if (m[id]){ if (dup.indexOf(id) < 0) dup.push(id); return; }
    m[id] = e;
  });
  return {map: m, dup: dup};
}
// 段階 0 で見えているか（data-step > 0 の中にあれば、後で普通に現れる）
function shownAt0(s, e){ for (var a = e; a && a !== s; a = a.parentElement) if (a.hasAttribute("data-step") && +a.getAttribute("data-step") > 0) return false; return true; }
function morphMatch(from, i){
  var A = idMap(slides[from]), B = idMap(slides[i]), pairs = [], later = [];
  Object.keys(B.map).forEach(function(id){
    if (!A.map[id]) return;
    if (!shownAt0(slides[i], B.map[id])){ later.push(id); return; }
    pairs.push({id: id, src: A.map[id], dst: B.map[id]});
  });
  // 入れ子は外側だけを動かす
  pairs = pairs.filter(function(p){ return !pairs.some(function(q){ return q !== p && (q.dst.contains(p.dst) || q.src.contains(p.src)); }); });
  return {pairs: pairs, later: later, dupSrc: A.dup, dupDst: B.dup};
}
// 消える／現れる部分：対応する要素を含まない部分木のいちばん上。対応する要素と並ぶ地の文字は span で包む
function fadeList(root, keep){
  var out = [];
  (function walk(n){
    [].slice.call(n.childNodes).forEach(function(c){
      if (c.nodeType === 3){
        if (!c.textContent.trim() || n === root) return;
        var w = document.createElement("span"); w.className = "morph-txt";
        n.insertBefore(w, c); w.appendChild(c); out.push(w); return;
      }
      if (c.nodeType !== 1 || keep.indexOf(c) >= 0 || (c.classList && c.classList.contains("marks"))) return;
      if (keep.some(function(k){ return c.contains(k); })) walk(c); else out.push(c);
    });
  })(root);
  return out;
}
// 字の外形（舞台の座標）。測る間は要素とその祖先の transform を外す
function stageBox(s, e, glyphs){
  var chain = [], sr = s.getBoundingClientRect(), sc = sr.width / 1280 || 1;
  for (var a = e; a && a !== s; a = a.parentElement){ chain.push([a, a.style.transform]); a.style.transform = "none"; }
  var r = glyphs ? boxOf(e, sr, sc) : null;
  if (!glyphs){ var b = e.getBoundingClientRect(); r = {x: (b.left - sr.left) / sc, y: (b.top - sr.top) / sc, w: b.width / sc, h: b.height / sc}; }
  chain.forEach(function(c){ c[0].style.transform = c[1]; });
  return r;
}
function morphPlan(from, i){
  var key = from + ">" + i;
  if (morphCache[key]) return morphCache[key];
  var S = slides[from], D = slides[i], m = morphMatch(from, i);
  var plan = {key: key, S: S, D: D, pairs: [], srcFade: fadeList(S, m.pairs.map(function(p){ return p.src; })),
              dstFade: fadeList(D, m.pairs.map(function(p){ return p.dst; }))};
  // 先のスライドの地（背景）は、層に写して対応しない要素と同じ時間で重ねる（元の地は下に残す。handoff #127）。
  // スライドそのものの背景は透明にし、::before・::after は --morph-in で薄める（base.css）
  // 地が同じ（背景と ::before・::after の見た目が同じ）なら層は作らない：同じ地を半透明で重ねると、元の地の上の帯が透けて明るくなる（#126）
  var BG = ["backgroundColor", "backgroundImage", "backgroundSize", "backgroundPosition", "backgroundRepeat", "backgroundOrigin", "backgroundClip"];
  var PS = ["content", "display", "position", "left", "top", "right", "bottom", "width", "height", "backgroundColor", "backgroundImage", "borderTopWidth", "borderLeftWidth", "opacity"];
  var sig = function(x){
    var c = getComputedStyle(x), a = BG.map(function(k){ return c[k]; });
    ["::before", "::after"].forEach(function(ps){ var q = getComputedStyle(x, ps); a.push(PS.map(function(k){ return q[k]; }).join("|")); });
    return a.join("\n");
  };
  plan.ground = null;
  if (sig(S) !== sig(D)){
    var cs = getComputedStyle(D), g = document.createElement("div");
    g.className = "morph-ground"; g.setAttribute("aria-hidden", "true");
    BG.forEach(function(k){ g.style[k] = cs[k]; });
    plan.ground = g;
  }
  // 書き手が直接付けた値は、モーフの後に戻す（handoff #127）
  plan.saved = [];
  var save = function(e){ plan.saved.push([e, e.style.filter, e.style.transform, e.style.transformOrigin, e.style.color]); };
  plan.srcFade.concat(plan.dstFade).forEach(save);
  m.pairs.forEach(function(p){ save(p.src); save(p.dst); });
  plan.bg = D.style.background;
  m.pairs.forEach(function(p){
    var g0 = stageBox(S, p.src, true), g1 = stageBox(D, p.dst, true), b1 = stageBox(D, p.dst, false);
    if (!g0 || !g1 || !g1.w || !g1.h) return;
    // 先の要素を、字の中心が元の字の中心に重なるように縮めて置く（transform-origin は左上）
    var sc = Math.sqrt((g0.w / g1.w) * (g0.h / g1.h));
    var c0x = g0.x + g0.w / 2, c0y = g0.y + g0.h / 2, c1x = g1.x + g1.w / 2, c1y = g1.y + g1.h / 2;
    var c0 = getComputedStyle(p.src).color, c1 = getComputedStyle(p.dst).color;
    plan.pairs.push({id: p.id, src: p.src, dst: p.dst, s: sc,
      dx: c0x - b1.x - sc * (c1x - b1.x), dy: c0y - b1.y - sc * (c1y - b1.y), c0: c0, c1: c1});
  });
  return (morphCache[key] = plan);
}
function applyMorph(plan, t){
  // 対応しない要素：先の分を先に出し始め（0〜0.6）、元の分は遅れて消す（0.4〜1）。重なる間は両方がほぼ不透明なので、
  // 両方にある見出しの帯や地は途中で白く抜けない（元のスライドを下に描いたまま先を重ねる。contract §1・§8、handoff #126）
  var Tm = T.morph, e = prog(t, 0, Tm), inn = prog(t, 0, Tm * .6), out = 1 - prog(t, Tm * .4, Tm * .6);
  plan.pairs.forEach(function(p){
    p.src.style.filter = "opacity(0)";
    p.dst.style.transformOrigin = "0 0";
    p.dst.style.transform = "translate(" + (p.dx * (1 - e)).toFixed(2) + "px," + (p.dy * (1 - e)).toFixed(2) + "px) scale(" + lerp(p.s, 1, e).toFixed(4) + ")";
    if (p.c0 !== p.c1) p.dst.style.color = "color-mix(in oklab, " + p.c0 + " " + ((1 - e) * 100).toFixed(1) + "%, " + p.c1 + ")";
  });
  plan.srcFade.forEach(function(x){ x.style.filter = "opacity(" + out.toFixed(4) + ")"; });
  plan.dstFade.forEach(function(x){ x.style.filter = "opacity(" + inn.toFixed(4) + ")"; });
  if (plan.S._mksvg) plan.S._mksvg.style.opacity = out.toFixed(4);
  if (plan.D._mksvg) plan.D._mksvg.style.opacity = inn.toFixed(4);
  plan.D.style.background = "transparent";   // 背景は層（plan.ground）が受け持ち、下の元のスライドの地に重ねる
  if (plan.ground){
    if (plan.ground.parentNode !== plan.D) plan.D.insertBefore(plan.ground, plan.D.firstChild);
    plan.ground.style.opacity = inn.toFixed(4);
    plan.D.setAttribute("data-morph-in", ""); plan.D.style.setProperty("--morph-in", inn.toFixed(4));
  }
  plan.S._morphOn = plan.D._morphOn = plan;
}
// keep：同じモーフの続きのコマ（計画を使い回すので、包んだ字は残す）。そうでなければ包んだ字をほどき、計画を捨てる
function clearMorph(plan, keep){
  plan.saved.forEach(function(v){ var st = v[0].style; st.filter = v[1]; st.transform = v[2]; st.transformOrigin = v[3]; st.color = v[4]; });
  [plan.S, plan.D].forEach(function(s){ if (s._mksvg) s._mksvg.style.opacity = ""; s._morphOn = null; });
  plan.D.style.background = plan.bg;
  plan.D.removeAttribute("data-morph-in"); plan.D.style.removeProperty("--morph-in");
  if (plan.ground && plan.ground.parentNode) plan.ground.parentNode.removeChild(plan.ground);
  if (keep) return;
  plan.srcFade.concat(plan.dstFade).forEach(function(w){
    if (!w.classList || !w.classList.contains("morph-txt") || !w.parentNode) return;
    while (w.firstChild) w.parentNode.insertBefore(w.firstChild, w);
    w.parentNode.removeChild(w);
  });
  if (morphCache[plan.key] === plan) delete morphCache[plan.key];
}
// 検査用：スライド i のモーフの対応（data-morph がなければ null）
DECK.morph = function(i){
  var s = slides[i];
  if (!s || s._morph === null) return null;
  var j = morphSrc(i);
  if (j < 0) return {src: null, want: s._morph, ids: [], later: [], dupSrc: [], dupDst: idMap(s).dup};
  var m = morphMatch(j, i);
  return {src: slides[j]._key, ids: m.pairs.map(function(p){ return p.id; }), later: m.later, dupSrc: m.dupSrc, dupDst: m.dupDst};
};

// ---------------------------------------------------------------- 注目の演出（口述原稿の {mark:…}。docs/contract.md §7）
// 印は段階ごとに決まる。時刻は音声の cue（+ lead）、音声がなければ動きの終わりから gap 秒おき。
// 画面は (i, k, t) だけで決まる：seek のたびに重ね描きの SVG を作り直す
var MK = DECK.MK = {draw: .5, fadeOut: .3, gap: .9, laserHold: 1.5};
function boundsOf(i, k){ return DECK.MARKS[DECK.stepKey(i, k)] || null; }
// 部品の伸縮に使う音声の cue（{cue} の区切りの分だけ）。区切りの数が合わない古い音声なら使わない
function compCues(i, k){
  var a = DECK.AUDIO[DECK.stepKey(i, k)], b = boundsOf(i, k);
  if (!a || !a.cues || a.sync === "none") return null;   // sync:"none"（区切りをまだ置いていない収録）は同期しない
  if (!b) return a.cues;
  if (a.cues.length !== b.length) return null;
  return a.cues.filter(function(_, j){ return b[j].type === "cue"; });
}
// 段階 (i, k) の印の予定：[{id, effect, start, end, from}]、end は消え始める時刻（Infinity なら段階の終わりまで）
function markPlan(i, k){
  var s = slides[i];
  s._mk = s._mk || {};
  if (s._mk[k]) return s._mk[k];
  var b = boundsOf(i, k), out = {marks: [], end: 0, audio: false};
  s._mk[k] = out;
  if (!b || !b.some(function(x){ return x.type !== "cue"; })) return out;
  var a = DECK.AUDIO[DECK.stepKey(i, k)], times;
  if (a && a.cues && a.sync !== "none" && a.cues.length === b.length){
    var lead = timing(i, k).lead || 0;
    times = a.cues.map(function(x){ return x + lead; });
    out.audio = true;
  } else {
    var t0 = animDur(i, k), n = 0;
    times = b.map(function(x){ return x.type === "cue" ? null : t0 + MK.gap * n++; });
  }
  b.forEach(function(x, j){
    if (x.type !== "mark") return;
    // 知らない効果（後のマイナーバージョンが足すもの）は underline として描く（format spec §8.5。線の太さ・濃さも underline と同じ）
    if (MARK_EFFECT_NAMES.indexOf(x.effect) < 0) x = {type: x.type, id: x.id, effect: "underline", hold: x.hold, label: x.label};
    var st = times[j], hold = x.hold != null ? x.hold : x.effect === "laser" ? MK.laserHold : null;
    var en = hold != null ? st + Math.max(hold, MK.draw) : Infinity;
    for (var c = j + 1; c < b.length; c++) if (b[c].type === "clear" && times[c] < en){ en = Math.max(st, times[c]); break; }
    out.marks.push({id: x.id, effect: x.effect, start: st, end: en, n: j});
    if (typeof x.label === "string" && x.label.trim()){ out.marks[out.marks.length - 1].label = x.label.trim(); out.labels = true; }
  });
  // スポットとレーザーは 1 つずつ：次のものが出たら前のものはそこから動いていく
  ["spot", "laser"].forEach(function(ef){
    var prev = null;
    out.marks.forEach(function(m){
      if (m.effect !== ef) return;
      if (prev && prev.end > m.start){ prev.end = m.start; prev.handoff = true; m.from = prev; }
      prev = m;
    });
  });
  out.marks.forEach(function(m){
    out.end = Math.max(out.end, m.start + MK.draw, m.end !== Infinity && !m.handoff ? m.end + MK.fadeOut : 0);
  });
  return out;
}
function marksEnd(i, k){ return markPlan(i, k).end; }

// 決まった乱数（印の手描きの揺れ）
function rng(seed){
  var h = 2166136261;
  for (var c = 0; c < seed.length; c++){ h ^= seed.charCodeAt(c); h = Math.imul(h, 16777619); }
  return function(){ h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
}
function markTarget(s, id){
  var q = '[id="' + String(id).replace(/["\\]/g, "\\$&") + '"], [data-mark="' + String(id).replace(/["\\]/g, "\\$&") + '"]';
  var es = s.querySelectorAll(q);
  return es.length ? es[0] : null;
}
// 対象の字の外形（文字の箱の和）。KaTeX の span は字の下がり（y や p）を含まないことがあるので、文字から測る
function boxOf(e, sr, sc){
  var x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  var add = function(r){ if (!r.width && !r.height) return; x0 = Math.min(x0, r.left); y0 = Math.min(y0, r.top); x1 = Math.max(x1, r.right); y1 = Math.max(y1, r.bottom); };
  var tw = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), n, rg = document.createRange();
  while ((n = tw.nextNode())){
    if (!n.textContent.trim() || (n.parentElement && n.parentElement.closest(".katex-mathml"))) continue;
    rg.selectNodeContents(n);
    [].forEach.call(rg.getClientRects(), add);
  }
  [].forEach.call(e.querySelectorAll("svg, img, canvas"), function(g){ add(g.getBoundingClientRect()); });
  if (x0 === Infinity) add(e.getBoundingClientRect());
  if (x0 === Infinity) return null;
  return {x: (x0 - sr.left) / sc, y: (y0 - sr.top) / sc, w: (x1 - x0) / sc, h: (y1 - y0) / sc};
}
function f1(x){ return x.toFixed(1); }
// 形（スライドの座標、1280×720）
var MARK_EFFECT_NAMES = ["underline", "circle", "box", "spot", "laser"];   // format spec §8.5（kit/core/narration-parse.mjs の MARK_EFFECTS と同じ）
var SHAPE = {
  underline: function(r, R){
    var x0 = r.x - 4, x1 = r.x + r.w + 4, y = r.y + r.h + 6, w = x1 - x0;
    var y0 = y + (R() - .5) * 2, y1 = y - 1.5 - R() * 2;
    return "M" + f1(x0) + "," + f1(y0) + "C" + f1(x0 + w * .3) + "," + f1(y0 + 2.2) + " " + f1(x0 + w * .7) + "," + f1(y1 + 1.6) + " " + f1(x1) + "," + f1(y1);
  },
  circle: function(r, R){
    // 角の丸い楕円（超楕円）。横の余白を小さくして、式の中で隣の記号にかからないようにする
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var rx = r.w / 2 + 7, ry = r.h / 2 + 8, ex = 2 / 3.2;
    var th0 = -Math.PI * (.62 + R() * .1), span = Math.PI * 2 + .5, ph = R() * 6.28, N = 120, d = "";
    var sp = function(c){ return (c < 0 ? -1 : 1) * Math.pow(Math.abs(c), ex); };
    for (var n = 0; n <= N; n++){
      var u = n / N, th = th0 + span * u;
      var k = 1 + .025 * Math.sin(2 * th + ph) + .06 * u - .025;   // 少し揺れて、終わりは外へずれる
      d += (n ? "L" : "M") + f1(cx + rx * k * sp(Math.cos(th))) + "," + f1(cy + ry * k * sp(Math.sin(th)));
    }
    return d;
  },
  box: function(r, R){
    var x0 = r.x - 3, y0 = r.y - 6, x1 = r.x + r.w + 3, y1 = r.y + r.h + 6, q = 10;
    var j = function(){ return (R() - .5) * 3; };
    return "M" + f1(x0 + q - 2) + "," + f1(y0 + 1 + j()) + "L" + f1(x1 - q) + "," + f1(y0 + j()) +
      "Q" + f1(x1) + "," + f1(y0) + " " + f1(x1 + j() * .5) + "," + f1(y0 + q) + "L" + f1(x1 + j()) + "," + f1(y1 - q) +
      "Q" + f1(x1) + "," + f1(y1) + " " + f1(x1 - q) + "," + f1(y1 + j() * .5) + "L" + f1(x0 + q) + "," + f1(y1 + j()) +
      "Q" + f1(x0) + "," + f1(y1) + " " + f1(x0 + j() * .5) + "," + f1(y1 - q) + "L" + f1(x0 + j()) + "," + f1(y0 + q) +
      "Q" + f1(x0) + "," + f1(y0) + " " + f1(x0 + q) + "," + f1(y0 - 1) + "L" + f1(x0 + q + 8) + "," + f1(y0 - 2.5);
  }
};
function rr(x, y, w, h, q){
  return "M" + f1(x + q) + "," + f1(y) + "H" + f1(x + w - q) + "Q" + f1(x + w) + "," + f1(y) + " " + f1(x + w) + "," + f1(y + q) +
    "V" + f1(y + h - q) + "Q" + f1(x + w) + "," + f1(y + h) + " " + f1(x + w - q) + "," + f1(y + h) + "H" + f1(x + q) +
    "Q" + f1(x) + "," + f1(y + h) + " " + f1(x) + "," + f1(y + h - q) + "V" + f1(y + q) + "Q" + f1(x) + "," + f1(y) + " " + f1(x + q) + "," + f1(y) + "Z";
}
// ---- 強調の吹き出し（{mark:ID|効果|label=字}。format spec §8.5 Labels）
// 置き場所はその段階の最後の姿（t = ∞）の配置だけで決め、s._lp[k] に覚える（seek の初めの labelsPending）。字の読み込みで捨てる
var LB = {size: 24, pad: 11, h: 38, edge: 8};
// 強調の形が目印の外へ出る分（上・右・下・左）：吹き出しの線は形の外から出す
var LB_OUT = {underline: [4, 6, 13, 6], circle: [13, 14, 13, 14], box: [10, 7, 10, 7], spot: [10, 8, 10, 8], laser: [4, 6, 30, 6]};
function labelsPending(i, k){ return !!markPlan(i, k).labels && !(slides[i]._lp && slides[i]._lp[k]); }
// 吹き出しの字を先に読み込む（初めて出たときに読み始めると、幅を測り直して動く）
function labelFonts(){
  var t = "";
  for (var key in DECK.MARKS) (DECK.MARKS[key] || []).forEach(function(b){ if (b && typeof b.label === "string") t += b.label; });
  if (!t || !document.fonts || !document.fonts.load) return;
  try { document.fonts.load("600 " + LB.size + "px " + (getComputedStyle(document.documentElement).getPropertyValue("--font-sans").trim() || "sans-serif"), t).catch(function(){}); } catch (e) { /* 端末の字で出る */ }
}
function labelsForget(){ slides.forEach(function(s){ s._lp = null; }); }
// 避ける字の枠：段階 k で見えている字（見出し・結論の行は重く）。目印の中の字は目印の枠として避ける
function labelObstacles(s, k, sr, sc){
  var out = [], memo = new Map(), rg = document.createRange(), n;
  var seen = function(e){
    if (e === s) return true;
    if (memo.has(e)) return memo.get(e);
    var n = e.getAttribute("data-step"), cs = getComputedStyle(e);
    var v = !(n !== null && +n > k) && cs.display !== "none" && cs.visibility !== "hidden" && +cs.opacity > .05 && seen(e.parentElement);
    memo.set(e, v); return v;
  };
  var tw = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
  while ((n = tw.nextNode())){
    var p = n.parentElement;
    if (!n.textContent.trim() || !p || p.closest("svg.marks,.katex-mathml,.sr-only,script,style,template") || !seen(p)) continue;
    rg.selectNodeContents(n);
    var heavy = p.closest("h1,h2,.concl") ? 3 : 1;
    [].forEach.call(rg.getClientRects(), function(r){
      if (r.width && r.height) out.push({x: (r.left - sr.left) / sc, y: (r.top - sr.top) / sc, w: r.width / sc, h: r.height / sc, q: heavy, text: true});
    });
  }
  // 式の外枠（見えている字の和）：字のないすき間（分母の横など）に置くと、吹き出しが式の一部に見える
  [].forEach.call(s.querySelectorAll(".katex-html"), function(e){
    if (!seen(e)) return;
    var L = Infinity, T = Infinity, R = -Infinity, B = -Infinity, w = document.createTreeWalker(e, NodeFilter.SHOW_TEXT), m;
    while ((m = w.nextNode())){
      if (!seen(m.parentElement)) continue;
      rg.selectNodeContents(m);
      var r = rg.getBoundingClientRect();
      if (r.width && r.height){ L = Math.min(L, r.left); T = Math.min(T, r.top); R = Math.max(R, r.right); B = Math.max(B, r.bottom); }
    }
    if (R > L) out.push({x: (L - sr.left) / sc, y: (T - sr.top) / sc, w: (R - L) / sc, h: (B - T) / sc, q: 0, math: true});
  });
  // 見出しの帯と結論の行は、字のない所も避ける
  [].forEach.call(s.querySelectorAll(":scope > h1, :scope > h2, :scope > .concl"), function(e){
    var r = e.getBoundingClientRect();
    if (r.width && seen(e)) out.push({x: (r.left - sr.left) / sc, y: (r.top - sr.top) / sc, w: r.width / sc, h: r.height / sc, q: .006, band: true});
  });
  [].forEach.call(s.querySelectorAll("img, canvas, video"), function(e){
    var r = e.getBoundingClientRect();
    if (r.width && seen(e)) out.push({x: (r.left - sr.left) / sc, y: (r.top - sr.top) / sc, w: r.width / sc, h: r.height / sc, q: .05});
  });
  return out;
}
function interArea(a, b){ return Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)); }
// 線分 a→z が枠 q の中を通る長さ
function lineIn(a, z, q){
  var u0 = 0, u1 = 1, dx = z.x - a.x, dy = z.y - a.y;
  var cut = function(p, d, lo, hi){
    if (Math.abs(d) < 1e-9) return p > lo && p < hi;
    var u = (lo - p) / d, v = (hi - p) / d;
    u0 = Math.max(u0, Math.min(u, v)); u1 = Math.min(u1, Math.max(u, v)); return u0 < u1;
  };
  return cut(a.x, dx, q.x, q.x + q.w) && cut(a.y, dy, q.y, q.y + q.h) ? (u1 - u0) * Math.hypot(dx, dy) : 0;
}
function clampTo(v, lo, hi){ return Math.max(lo, Math.min(Math.max(lo, hi), v)); }
function placeLabels(s, k, plan, svg, rect, sr, sc){
  var obs = labelObstacles(s, k, sr, sc), out = [], W = 1280, H = 720;
  // ほかの吹き出しの目印も、隠さないように避ける
  plan.marks.forEach(function(m){ var r = m.label && rect(m.id); if (r) obs.push({x: r.x, y: r.y, w: r.w, h: r.h, q: 1}); });
  plan.marks.forEach(function(m, n){
    var r = m.label && rect(m.id);
    if (!r) return;
    var tx = el("text", {style: "font:600 " + LB.size + "px var(--font-sans,sans-serif)"}, svg);
    tx.textContent = m.label;
    var tw = tx.getComputedTextLength(), most = W - 2 * (LB.edge + LB.pad), fs = tw > most ? LB.size * most / tw : LB.size;
    svg.removeChild(tx);
    var w = Math.min(tw, most) + 2 * LB.pad, h = LB.h, o = LB_OUT[m.effect] || LB_OUT.underline, best = null;
    var cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    var tryAt = function(x, y, side, bias){
      x = clampTo(x, LB.edge, W - LB.edge - w); y = clampTo(y, LB.edge, H - LB.edge - h);
      var b = {x: x, y: y, w: w, h: h}, hit = interArea(b, r), text = 0, line = 0, cost = bias, a, z;
      // つなぐ線：目印の側の端（a）→ 吹き出しの縁（z）
      if (side === "up" || side === "down"){
        var ax = clampTo(x + w / 2, r.x + Math.min(6, r.w / 2), r.x + r.w - Math.min(6, r.w / 2));
        a = {x: ax, y: side === "up" ? r.y - o[0] : r.y + r.h + o[2]}; z = {x: clampTo(ax, x + 12, x + w - 12), y: side === "up" ? y + h : y};
        if (side === "up" ? z.y > a.y : z.y < a.y) cost += 4000;
      } else {
        a = {x: side === "right" ? r.x + r.w + o[1] : r.x - o[3], y: cy}; z = {x: side === "right" ? x : x + w, y: clampTo(cy, y + 8, y + h - 8)};
        if (side === "right" ? z.x < a.x : z.x > a.x) cost += 4000;
      }
      obs.forEach(function(q){
        var v = interArea({x: x - 4, y: y - 3, w: w + 8, h: h + 6}, q);
        if (v > 0) cost += (q.q >= 1 ? 300 : q.band ? 50 : 0) + v * q.q;
        if (q.math && interArea(b, q) > 0) cost += 3000 + interArea(b, q) * .05;   // 外に置けるなら、線が長くなっても式の外へ
        if (q.text) text += interArea(b, q);
        if (q.q >= 1 && !(q.x >= r.x - 2 && q.y >= r.y - 2 && q.x + q.w <= r.x + r.w + 2 && q.y + q.h <= r.y + r.h + 2))
        {
          // 字の枠は行の高さなので、上下を 2 割ずつ除いて、線が字を通るかを見る
          var n = lineIn(a, z, {x: q.x, y: q.y + q.h * .2, w: q.w, h: q.h * .6});
          if (n > 0) cost += (200 + n * 4) * q.q;
          if (q.text) line += n;
        }
      });
      cost += hit * 1000 + Math.hypot(z.x - a.x, z.y - a.y) * .8 + (hit > 0 ? 1e7 : 0);
      if (!best || cost < best.cost - 1e-6) best = {cost: cost, x: x, y: y, a: a, z: z, hit: hit, text: text, line: line};
    };
    var gaps = [14, 24, 36, 50, 70, 95, 125, 160, 200, 250, 310, 380, 460, 550], dxs = [0, -.25, .25, -.5, .5, -.75, .75];
    gaps.forEach(function(g){
      dxs.forEach(function(d){
        var x = cx - w / 2 + d * w, off = Math.abs(d) * 8;
        tryAt(x, r.y - o[0] - g - h, "up", off);
        tryAt(x, r.y + r.h + o[2] + g, "down", 2 + off);
      });
      [0, -1, 1, -2, 2].forEach(function(d){
        tryAt(r.x + r.w + o[1] + g, cy - h / 2 + d * h * .8, "right", 12 + Math.abs(d) * 4);
        tryAt(r.x - o[3] - g - w, cy - h / 2 + d * h * .8, "left", 14 + Math.abs(d) * 4);
      });
    });
    out[n] = {id: m.id, label: m.label, x: best.x, y: best.y, w: w, h: h, fs: fs, a: best.a, z: best.z,
      problem: best.hit > 1 ? "target" : best.text > 12 ? "text" : best.line > 3 ? "line" : fs < LB.size ? "wide" : null};
    obs.push({x: best.x, y: best.y, w: w, h: h, q: 2});
  });
  return out;
}
function drawLabel(p, o, g){
  g = el("g", {class: "mk-label", opacity: o.toFixed(3)}, g);
  el("line", {x1: f1(p.a.x), y1: f1(p.a.y), x2: f1(p.z.x), y2: f1(p.z.y), stroke: "var(--term)", "stroke-width": 2.5, "stroke-linecap": "round"}, g);
  el("rect", {x: f1(p.x), y: f1(p.y), width: f1(p.w), height: f1(p.h), rx: 8, fill: "var(--bg)", stroke: "var(--term)", "stroke-width": 2}, g);
  el("text", {x: f1(p.x + p.w / 2), y: f1(p.y + p.h / 2 + p.fs * .35), "text-anchor": "middle", fill: "var(--term)",
    style: "font:600 " + p.fs.toFixed(2) + "px var(--font-sans,sans-serif)"}, g).textContent = p.label;
}
// 読み上げソフト：吹き出しが出たら知らせ、出ている間は読める（Player P9）。svg.marks は aria-hidden なので、同じ字を画面の外に置く
function sayLabels(s, list){
  if (!A11Y || ASIDE) return;
  if (!s._mksr){
    s._mksr = document.createElement("div"); s._mksr.className = "sr-only";
    s._mksr.setAttribute("aria-live", "polite"); s.appendChild(s._mksr);
  }
  var key = JSON.stringify(list);
  if (s._mksr._key === key) return;
  s._mksr._key = key; s._mksr.textContent = "";
  list.forEach(function(x){ var p = document.createElement("p"); p.textContent = x; s._mksr.appendChild(p); });
}
// final：この描画が (i, k, ∞) の配置か（吹き出しの置き場所を測ってよいか）
function drawMarks(s, i, k, t, final){
  var plan = markPlan(i, k), svg = s._mksvg;
  if (s._mksr && !plan.labels) sayLabels(s, []);
  if (!plan.marks.length){ if (svg){ svg.textContent = ""; svg.classList.remove("lab"); } return; }
  if (!svg){
    svg = s._mksvg = el("svg", {class: "marks", viewBox: "0 0 1280 720", "aria-hidden": "true"}, s);
  }
  svg.textContent = "";
  var sr = s.getBoundingClientRect(), sc = sr.width / 1280 || 1, cache = {};
  function rect(id){
    if (cache[id] !== undefined) return cache[id];
    var e = markTarget(s, id);
    return (cache[id] = e ? boxOf(e, sr, sc) : null);
  }
  function state(m){
    if (t === Infinity) return m.end === Infinity ? {p: 1, o: 1} : null;
    if (t < m.start) return null;
    var o = t < m.end ? 1 : m.handoff ? 0 : 1 - clamp01((t - m.end) / MK.fadeOut);
    return o > 0 ? {p: prog(t, m.start, MK.draw), o: o} : null;
  }
  var places = null, said = [];
  if (plan.labels){
    places = s._lp && s._lp[k];
    if (!places){ places = placeLabels(s, k, plan, svg, rect, sr, sc); if (final && sr.width) (s._lp = s._lp || {})[k] = places; }
  }
  var C = "var(--emph)", all = {spot: el("g", {}, svg), line: el("g", {}, svg), laser: el("g", {}, svg), label: el("g", {}, svg)}, layers = all;
  svg.classList.toggle("lab", false);
  // スポットが沈めるのは本文（.body）だけ。見出しの帯・結論の行・テーマの飾りは覆わない（handoff #128）。.body のないスライドは全体
  var veilClip = null;
  function veilArea(){
    if (veilClip !== null) return veilClip;
    var b = s.querySelector(":scope > .body");
    if (!b) return (veilClip = "");
    var br = b.getBoundingClientRect(), x0 = (br.left - sr.left) / sc - 16, y0 = (br.top - sr.top) / sc - 12;
    var id = "mk-veil-" + i, cp = el("clipPath", {id: id}, svg);
    el("rect", {x: f1(x0), y: f1(y0), width: f1(br.width / sc + 32), height: f1(br.height / sc + 24)}, cp);
    return (veilClip = "url(#" + id + ")");
  }
  plan.marks.forEach(function(m, mi){
    var st = state(m), r = rect(m.id);
    if (!st || !r) return;
    // 吹き出しのある段階では、吹き出しのない強調に .nolab を付ける（印刷では吹き出しのある強調だけを刷る：base.css）
    layers = all;
    if (places && !m.label){ var ln = m.effect === "spot" || m.effect === "laser" ? m.effect : "line"; layers = {}; layers[ln] = el("g", {class: "nolab"}, all[ln]); }
    if (places && places[mi] && st.p * st.o > 0){ svg.classList.add("lab"); drawLabel(places[mi], st.p * st.o, all.label); said.push(m.label); }
    var R = rng(s._key + ":" + k + ":" + m.n + ":" + m.id);
    if (m.effect === "spot"){
      // 対象のまわりだけ残して、本文のほかを白く沈める。前のスポットがあれば穴がそこから動く
      var f = m.from && rect(m.from.id), e = st.p, px = 6, py = 9;
      var x = r.x - px, y = r.y - py, w = r.w + 2 * px, h = r.h + 2 * py;
      if (f){ x = lerp(f.x - px, x, e); y = lerp(f.y - py, y, e); w = lerp(f.w + 2 * px, w, e); h = lerp(f.h + 2 * py, h, e); }
      var veil = f ? 1 : e;
      var vp = {d: "M-10,-10H1290V730H-10Z" + rr(x, y, w, h, 12), "fill-rule": "evenodd", fill: "var(--bg)", "fill-opacity": (.78 * veil * st.o).toFixed(3)};
      if (veilArea()) vp["clip-path"] = veilArea();
      el("path", vp, layers.spot);
      el("path", {d: rr(x, y, w, h, 12), fill: "none", stroke: C, "stroke-width": 2, "stroke-opacity": (.35 * veil * st.o).toFixed(3)}, layers.spot);
      return;
    }
    if (m.effect === "laser"){
      var tx = r.x + r.w / 2, ty = r.y + r.h + 13, g = m.from && rect(m.from.id);
      var sx = g ? g.x + g.w / 2 : tx - 70, sy = g ? g.y + g.h + 13 : ty + 40;
      var e2 = st.p, px = lerp(sx, tx, e2), py = lerp(sy, ty, e2), o2 = (g ? 1 : clamp01(e2 * 2.5)) * st.o;
      if (!svg.querySelector("filter")){
        var flt = el("filter", {id: "mkglow-" + i, x: "-1", y: "-1", width: "3", height: "3"}, el("defs", {}, svg));
        el("feGaussianBlur", {stdDeviation: 5}, flt);
        svg.insertBefore(flt.parentNode, svg.firstChild);
      }
      if (e2 < 1) el("line", {x1: f1(lerp(sx, tx, Math.max(0, e2 - .25))), y1: f1(lerp(sy, ty, Math.max(0, e2 - .25))), x2: f1(px), y2: f1(py), stroke: C, "stroke-width": 4, "stroke-linecap": "round", "stroke-opacity": (.25 * o2).toFixed(3)}, layers.laser);
      el("circle", {cx: f1(px), cy: f1(py), r: 13, fill: C, "fill-opacity": (.55 * o2).toFixed(3), filter: "url(#mkglow-" + i + ")"}, layers.laser);
      el("circle", {cx: f1(px), cy: f1(py), r: 6, fill: C, "fill-opacity": o2.toFixed(3)}, layers.laser);
      el("circle", {cx: f1(px - 1.5), cy: f1(py - 1.5), r: 2, fill: "#fff", "fill-opacity": (.8 * o2).toFixed(3)}, layers.laser);
      return;
    }
    if (st.p <= 0) return;
    var mk = SHAPE[m.effect] || SHAPE.underline;
    var wdt = m.effect === "underline" ? 5 : 3.5;
    el("path", {d: mk(r, R), pathLength: 1, fill: "none", stroke: C, "stroke-width": wdt, "stroke-linecap": "round", "stroke-linejoin": "round",
      "stroke-dasharray": "1 2", "stroke-dashoffset": (1 - st.p).toFixed(4), "stroke-opacity": ((m.effect === "underline" ? .85 : .9) * st.o).toFixed(3)}, layers.line);
  });
  if (places) sayLabels(s, said);
}
// 検査用：段階 (i, k) の印の予定と、目印が見つかるか
DECK.marks = function(i, k){
  return markPlan(i, k).marks.map(function(m){ return Object.assign({id: m.id, effect: m.effect, start: m.start, end: m.end, found: !!markTarget(slides[i], m.id)}, m.label ? {label: m.label} : {}); });
};
// 検査用：段階 (i, k) の吹き出しの置き場所（スライドの座標）。problem は "target"（目印に重なる）・"text"（ほかの字に重なる）・"line"（つなぐ線がほかの字を通る）・"wide"（幅に入らず字を小さくした）・null
DECK.markLabels = function(i, k){
  if (!markPlan(i, k).labels) return [];
  return DECK.aside(function(){
    seek(i, k, Infinity);
    return ((slides[i]._lp && slides[i]._lp[k]) || []).filter(Boolean).map(function(p){ return {id: p.id, label: p.label, x: p.x, y: p.y, w: p.w, h: p.h, problem: p.problem}; });
  });
};

// ---------------------------------------------------------------- タイムライン（自動再生と動画の書き出しが共有する）
var TIMING_OK = {};   // 確かめた時間の上書き（警告を 1 度だけ出す）
function timing(i, k){
  var key = DECK.stepKey(i, k), a = DECK.AUDIO[key], o = DECK.TIMING[key] || {};
  if (TIMING_OK[key] === undefined || TIMING_OK[key].src !== o){
    TIMING_OK[key] = {src: o, v: {dur: secOk(o.dur, key + " dur"), hold: secOk(o.hold, key + " hold"), lead: secOk(o.lead, key + " lead"),
                                  pad_after: secOk(o.pad_after, key + " pad_after")}};
  }
  o = TIMING_OK[key].v;
  return {key: key, audio: a || null, lead: o.lead !== undefined ? o.lead : (a ? T.lead : 0),
          pad: o.pad_after !== undefined ? o.pad_after : T.padAfter, hold: o.hold !== undefined ? o.hold : T.hold, dur: o.dur};
}
// 音声の符号化の遅れ（format spec §5.2 startOffset。秒、0〜1）：その時刻から鳴らし、そこを音声の 0 秒（dur と cues の 0）とみなす
function audioOffset(a){ var x = a && a.startOffset; return typeof x === "number" && isFinite(x) && x > 0 && x <= 1 ? x : 0; }
// 段階の長さ（format spec §5.5。タイムラインと、キャラクターの動きのスライドの時刻が使う）
function stepLen(i, k){
  var tm = timing(i, k), anim = animDur(i, k), me = marksEnd(i, k);
  // 音声のない段階では、注目の演出が出そろうまで（+ pad_after）止まる
  var dur = tm.dur !== undefined ? tm.dur : Math.max(anim, tm.audio ? tm.lead + tm.audio.dur + tm.pad : Math.max(tm.hold, me ? me + tm.pad : 0));
  return {tm: tm, anim: anim, me: me, dur: dur};
}
DECK.timeline = function(){
  var out = [], start = 0;
  slides.forEach(function(s, i){
    for (var k = 0; k <= s._max; k++){
      var L = stepLen(i, k), tm = L.tm, anim = L.anim, me = L.me, dur = L.dur;
      out.push({i: i, k: k, key: tm.key, slideKey: s._key, title: titleOf(s), anim: anim, motion: Math.max(anim, me), lead: tm.lead,
                audio: tm.audio ? tm.audio.src : null, audioDur: tm.audio ? tm.audio.dur : 0, audioOffset: audioOffset(tm.audio), dur: dur, start: start,
                chapter: chapterOf(i)});
      start += dur;
    }
  });
  return out;
};
function titleOf(s){ var h = s.querySelector("h2, h1"); return h ? (h.getAttribute("data-title") || h.textContent.replace(/\s+/g, " ").trim()) : s._key; }
function chapterOf(i){ for (var j = i; j >= 0; j--) if (slides[j].classList.contains("sec") || slides[j].hasAttribute("data-chapter")) return slides[j].getAttribute("data-chapter") || titleOf(slides[j]); return ""; }

// ---------------------------------------------------------------- 読み上げソフト向け（docs/reference.md「Accessibility」）
// 動画では何も作らない（画面の画素は変えない。#deck-live は画面の外、aria-* と inert は描画に効かない）
var A11Y = DECK.mode !== "video" && !DECK.view;
var live = null, lastSaid = null;
function L10N(ja, en){ return DECK.ja ? ja : en; }
// 音声について示す文（format spec §7.3。キーの一覧・操作の帯の札の説明・発表者ビューで共通）。録音と音声のない段階は ""
DECK.VOICE_NOTE = {tts: L10N("音声は AI で合成したものです", "The audio is AI-generated"),
  imported: L10N("音声の作り方は記録されていません", "How the audio was made is not recorded")};
function voiceNote(key){ return DECK.VOICE_NOTE[DECK.audioKind(key)] || ""; }
DECK.voiceNote = voiceNote;
// ---------------------------------------------------------------- 話者の名前（format spec §8.2、Player P3。字幕・発表者ビュー・「台本で読む」で共通）
// 宣言した話者（deck-meta の speakers）。役の言葉は編集アプリと同じ（docs/terms.md）
DECK.SPEAKERS = dict(null);
(Array.isArray(DECK.META.speakers) ? DECK.META.speakers : []).forEach(function(s){
  if (s && typeof s === "object" && typeof s.id === "string" && typeof s.name === "string" && s.name.trim()) DECK.SPEAKERS[s.id] = s.name.trim();
});
var ROLE_WORDS = {expert: L10N("説明役", "Explainer"), novice: L10N("質問役", "Questioner"), facilitator: L10N("進行役", "Facilitator"), peer: L10N("対話役", "Peer")};
function roleOfTurn(t){ return t && typeof t.role === "string" && Object.prototype.hasOwnProperty.call(ROLE_WORDS, t.role) ? t.role : "expert"; }   // 知らない役は expert（§1.3）
function declared(t){ return !!t && typeof t.speaker === "string" && !!DECK.SPEAKERS[t.speaker]; }
// 発言の話し手の名前。宣言した話者は名前、そのほか（一覧にない speaker も）は役の言葉
DECK.turnName = function(t){ return declared(t) ? DECK.SPEAKERS[t.speaker] : ROLE_WORDS[roleOfTurn(t)]; };
DECK.turnKey = function(t){ return declared(t) ? "@" + t.speaker : roleOfTurn(t); };
DECK.turnDeclared = declared;
// 2 人以上を宣言した教材か。そこでは、1 人だけが話す段階でも名前を出す（途中から見ても誰の話か分かるように）
DECK.manySpeakers = Object.keys(DECK.SPEAKERS).length > 1;
// 名前を出す段階か：2 人以上を宣言した教材ではどの段階でも。宣言が 1 人なら、ほかの人も話し、宣言した話者もいる段階だけ。宣言がなければ出さない
DECK.namesTurns = function(turns){
  if (DECK.manySpeakers) return !!(turns && turns.length);
  var k = dict(null), n = 0, d = false;
  (turns || []).forEach(function(t){ var x = DECK.turnKey(t); if (!k[x]){ k[x] = 1; n++; } if (declared(t)) d = true; });
  return n > 1 && d;
};
// 表示の文の from 字目からの len 字を、言語の区切り（textSegments）ごとの [{lang?, text}] にする。
// 区切りをつないだ字が表示の文と違うとき・区切りがないときは、全体を 1 つで返す
DECK.textRuns = function(text, segs, from, len){
  text = String(text || ""); from = from || 0;
  var to = len === undefined ? text.length : from + len, out = [], at = 0;
  if (!Array.isArray(segs) || segs.map(function(x){ return x && typeof x.text === "string" ? x.text : ""; }).join("") !== text) return [{text: text.slice(from, to)}];
  segs.forEach(function(x){
    var s = x && typeof x.text === "string" ? x.text : "", a = Math.max(from, at), b = Math.min(to, at + s.length);
    if (a < b) out.push(typeof x.lang === "string" && /^[a-z]{2,8}(-[a-z0-9]{1,8})*$/i.test(x.lang) ? {lang: x.lang, text: text.slice(a, b)} : {text: text.slice(a, b)});
    at += s.length;
  });
  return out;
};
DECK.appendRuns = function(parent, runs){
  runs.forEach(function(r){
    if (!r.lang){ parent.appendChild(document.createTextNode(r.text)); return; }
    var e = document.createElement("span"); e.lang = r.lang; e.textContent = r.text; parent.appendChild(e);
  });
};
// 読み上げる文字：aria-hidden と TeX の原文（annotation）は除く。式は MathML があればその字、
// なければ（build は KaTeX の html だけを出す）見た目の部分の字（f(θ) など）を使う
function speakText(e){
  var out = "";
  (function walk(n){
    if (n.nodeType === 3){ out += n.textContent; return; }
    if (n.nodeType !== 1 || /^(annotation|script|style)$/i.test(n.tagName)) return;
    if (n !== e && n.getAttribute("aria-hidden") === "true" &&
        !(n.classList.contains("katex-html") && !(n.parentNode && n.parentNode.querySelector(":scope > .katex-mathml")))) return;
    for (var c = n.firstChild; c; c = c.nextSibling) walk(c);
    if (/^(P|LI|DIV|TR|TD|TH|BR)$/.test(n.tagName)) out += " ";
  })(e);
  return out.replace(/\s+/g, " ").trim();
}
function slideLabel(i){
  var h = slides[i].querySelector("h2, h1"), t = h ? (h.getAttribute("data-title") || speakText(h)) : "";
  return L10N("スライド " + (i + 1) + " / " + slides.length + (t ? "：" + t : ""),
              "Slide " + (i + 1) + " of " + slides.length + (t ? ": " + t : ""));
}
function announce(i, k){
  if (!live) return;
  var s = slides[i], msg;
  if (!lastSaid || lastSaid.i !== i) msg = slideLabel(i);
  else if (lastSaid.k === k) return;
  else {
    var txt = k > lastSaid.k ? s._items.filter(function(e){ return +e.getAttribute("data-step") === k; }).map(speakText).join(" ").trim() : "";
    msg = txt || L10N("ステップ " + k + " / " + s._max, "Step " + k + " of " + s._max);
  }
  lastSaid = {i: i, k: k};
  // 同じ文でも読み直されるように、いったん空にしてから入れる
  live.textContent = "";
  setTimeout(function(){ if (live) live.textContent = msg; }, 30);
}
function setupA11y(){
  if (!A11Y) return;
  slides.forEach(function(s, i){
    s.setAttribute("role", "group");
    s.setAttribute("aria-roledescription", L10N("スライド", "slide"));
    s.setAttribute("aria-label", slideLabel(i));
  });
  live = document.createElement("div");
  live.id = "deck-live"; live.className = "sr-only";
  live.setAttribute("aria-live", "polite"); live.setAttribute("aria-atomic", "true");
  document.body.appendChild(live);
}
DECK.announce = function(){ return live ? live.textContent : null; };

// ---------------------------------------------------------------- キャラクターのデータ（拡張 cast。format spec の extensions/cast.md §2・§4・§8、handoff #142 の 4）
// deck-extensions の cast を読む（組み立てが書く。1 ファイルの画像は egatari:<blobId>、ほかは data URI）。形の崩れたものは使わない（描かないだけで、ほかは止めない）。
// 画像は中身の先頭が PNG か WebP の印のものだけ（§8。SVG やほかの形式は読まない）。描くのは下の「キャラクター」の節
var CAST_ID = /^[a-z][a-z0-9-]{0,31}$/, CAST_EXPR = {neutral: 1, happy: 1, sad: 1, angry: 1, surprised: 1, fear: 1, relaxed: 1};
function castObj(v){ return v !== null && typeof v === "object" && !Array.isArray(v); }
function castOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
// 画像の参照 → data URI（PNG か WebP の印を確かめる）。読めなければ null
function castImage(ref){
  if (typeof ref !== "string") return null;
  var b64 = null;
  if (FMT && ref.indexOf(FMT.uriScheme) === 0){ var id = ref.slice(FMT.uriScheme.length); if (/^[A-Za-z0-9_]{1,32}$/.test(id)) try { b64 = blobB64(id); } catch (e) { b64 = null; } }
  else { var m = /^data:image\/(?:png|webp);base64,([A-Za-z0-9+\/=\s]+)$/.exec(ref); if (m) b64 = m[1].replace(/\s+/g, ""); }
  if (!b64) return null;
  var head;
  try { head = atob(b64.slice(0, 24)); } catch (e) { return null; }
  if (head.length >= 8 && head.slice(0, 8) === "\x89PNG\r\n\x1a\n") return "data:image/png;base64," + b64;
  if (head.length >= 12 && head.slice(0, 4) === "RIFF" && head.slice(8, 12) === "WEBP") return "data:image/webp;base64," + b64;
  return null;
}
// 名前：文書の言語、その主の部分（ja-JP → ja）、en、最初のもの
function castName(nm, lang){
  if (typeof nm === "string") return nm;
  if (!castObj(nm)) return "";
  var l = String(lang || "").toLowerCase(), keys = Object.keys(nm), pick = null;
  keys.forEach(function(k){ if (pick === null && k.toLowerCase() === l) pick = k; });
  keys.forEach(function(k){ if (pick === null && k.toLowerCase() === l.split("-")[0]) pick = k; });
  if (pick === null && castOwn(nm, "en")) pick = "en";
  if (pick === null) pick = keys[0];
  return pick !== undefined && typeof nm[pick] === "string" ? nm[pick] : "";
}
function castRole(r){ return r === "novice" || r === "peer" ? "novice" : "expert"; }   // キャラクターの側（facilitator は expert、peer は novice）
// 発言の話し手の頭（CAST.cast の番号。なければ -1）。話者の割り当て → 役の順
function castHead(t){
  if (!t) return -1;
  var k = DECK.turnDeclared(t) ? t.speaker : t.role;
  return CAST.who && CAST.who[k] !== undefined ? CAST.who[k] : CAST.roles[castRole(t.role) === "novice" ? 1 : 0];
}
// 同じ側に頭がいくつもあるとき、その側に出す 1 つ（§2）：今の発言までに、そのスライドのその側で最後に話した人。まだだれも話していなければ、初めに話す人（いなければ初めの頭）
function castShown(i, k, j){
  var out = [], max = slides[i]._max;
  ["left", "right"].forEach(function(sd){
    var hs = []; CAST.cast.forEach(function(x, h){ if (x.side === sd) hs.push(h); });
    if (!hs.length) return;
    if (hs.length === 1){ out.push(hs[0]); return; }
    var a, x, T, h;
    for (x = k; x >= 0; x--){ T = capTurns(i, x); for (a = x === k ? Math.min(j, T.length - 1) : T.length - 1; a >= 0; a--){ h = castHead(T[a]); if (hs.indexOf(h) >= 0){ out.push(h); return; } } }
    for (x = k; x <= max; x++){ T = capTurns(i, x); for (a = 0; a < T.length; a++){ h = castHead(T[a]); if (hs.indexOf(h) >= 0){ out.push(h); return; } } }
    out.push(hs[0]);
  });
  return out;
}
function readCast(){
  var ext = json("deck-extensions"), c = castObj(ext) ? ext.cast : null;
  if (!castObj(c) || c.v !== 1 || !castObj(c.characters)) return null;
  var lang = (typeof DECK.META.lang === "string" && DECK.META.lang) || document.documentElement.lang || "ja";
  var chars = Object.create(null), n = 0;
  Object.keys(c.characters).forEach(function(id){
    var x = c.characters[id];
    if (n >= 8 || !CAST_ID.test(id) || !castObj(x) || !castObj(x.look)) return;
    var name = castName(x.name, lang).trim(), colour = typeof x.colour === "string" && /^[a-z0-9-]{1,32}$/.test(x.colour) ? x.colour : "fg", look = null;
    if (x.look.kind === "face") look = {kind: "face", style: x.look.style === "square" || x.look.style === "drop" ? x.look.style : "round"};
    else if (x.look.kind === "layers" && Array.isArray(x.look.layers) && Array.isArray(x.look.size) && x.look.size.length === 2 && x.look.size.every(function(v){ return Number.isInteger(v) && v > 0 && v <= 1024; })){
      var layers = [];
      x.look.layers.forEach(function(l){
        if (!castObj(l) || !castObj(l.images) || ["base", "eyes", "mouth", "brows", "other"].indexOf(l.part) < 0) return;
        var im = {}, any = false;
        Object.keys(l.images).forEach(function(st){ var u = castImage(l.images[st]); if (u && /^[a-z]+(@[a-z]+)?$/.test(st)){ im[st] = u; any = true; } });
        if (any) layers.push({part: l.part, images: im});
      });
      if (layers.length) look = {kind: "layers", size: [x.look.size[0], x.look.size[1]], layers: layers};
    }
    if (!name || !look) return;
    var mo = castObj(x.motion) ? x.motion : {};
    chars[id] = {id: id, name: name, colour: colour, look: look, blink: castObj(mo.blink) ? mo.blink : null, sway: castObj(mo.sway) ? mo.sway : null,
      credit: typeof x.credit === "string" ? x.credit.trim().slice(0, 300) : "", license: typeof x.license === "string" ? x.license.trim().slice(0, 300) : ""};
    n++;
  });
  if (!n) return null;
  var roles = castObj(c.roles) ? c.roles : {}, side = castObj(c.side) ? c.side : {}, DEF = {expert: "right", novice: "left"}, cast = [];
  ["expert", "novice"].forEach(function(r){
    if (typeof roles[r] === "string" && chars[roles[r]]) cast.push({role: r, id: roles[r], side: side[r] === "left" || side[r] === "right" ? side[r] : DEF[r]});
  });
  // 話者ごとのキャラクター（§2 speakers。format 1.2）：宣言した話者の id か facilitator・peer → heads の番号。ほかの鍵は使わない。
  // 立つ側はその話者の役の側（facilitator は expert、peer は novice の側）。同じ側に同じキャラクターが重なれば 1 つの頭
  var who = null, sp = castObj(c.speakers) ? c.speakers : {}, roleOf = {facilitator: "facilitator", peer: "peer"};
  (Array.isArray(DECK.META.speakers) ? DECK.META.speakers : []).forEach(function(s){ if (s && DECK.SPEAKERS[s.id]) roleOf[s.id] = s.role; });
  Object.keys(sp).forEach(function(k){
    if (!castOwn(roleOf, k) || typeof sp[k] !== "string" || !chars[sp[k]]) return;
    var r = castRole(roleOf[k]), sd = side[r] === "left" || side[r] === "right" ? side[r] : DEF[r], h = -1;
    cast.forEach(function(x, j){ if (h < 0 && x.id === sp[k] && x.side === sd) h = j; });
    if (h < 0) h = cast.push({role: r, id: sp[k], side: sd}) - 1;
    who = who || dict(null); who[k] = h;
  });
  var form = (c.form === "face" || c.form === "band") && cast.length ? c.form : null;
  // facePart（§2）：描いた顔を描くライブラリのパーツの name@version。形が違えば使わない（自分の顔を描く）
  var facePart = typeof c.facePart === "string" && /^[a-z][a-z0-9-]{0,63}@\d{1,6}\.\d{1,6}\.\d{1,6}(?:-[0-9A-Za-z][0-9A-Za-z.-]{0,31})?(?:\+[0-9A-Za-z.-]{1,32})?$/.test(c.facePart) ? c.facePart : null;
  return {form: form, chars: chars, cast: cast, who: who, roles: [0, 1].map(function(n){ var r = ["expert", "novice"][n], h = -1; cast.forEach(function(x, j){ if (h < 0 && x.role === r && x.id === roles[r]) h = j; }); return h; }), faces: dict(castObj(c.faces) ? c.faces : null), timing: dict(castObj(c.timing) ? c.timing : null), facePart: facePart};
}
var CAST = readCast();
// 見る人の選び（§2.6）：キャラクターと台詞（字幕）を、ファイルごとにこの端末に覚える（kit/track.js の進み具合と同じ鍵の作り方）。
// 動画（?mode=video）と発表者ビューの中の画面は覚えない。動画は ?characters=0 で出さない（書き出しの「キャラクターなし」。§2.7）
var CAST_KEY = ((FMT && FMT.id) || "deck") + "-player-cast:" + ((DECK.META && typeof DECK.META.docId === "string" && DECK.META.docId) || location.pathname);
var CAST_STORE = !!(CAST && CAST.form) && DECK.mode !== "video" && !DECK.view;
function castStored(){ if (!CAST_STORE) return {}; try { var o = JSON.parse(localStorage.getItem(CAST_KEY) || "null"); return castObj(o) ? o : {}; } catch (e) { return {}; } }
function castQuery(name){ var v = Q.get(name); return v === null ? null : /^(1|true|on|yes)$/i.test(v) ? true : /^(0|false|off|no)$/i.test(v) ? false : null; }
var CAST_ON = (function(){
  if (!CAST || !CAST.form) return false;
  var q = castQuery("characters");
  if (q !== null) return q;
  var st = castStored();
  return typeof st.characters === "boolean" ? st.characters : true;   // face・band とも、初めはキャラクターを出す
})();
function castSave(){
  if (!CAST_STORE) return;
  try { localStorage.setItem(CAST_KEY, JSON.stringify({characters: CAST_ON, captions: !!CAP.on})); } catch (e) {}
}

// ---------------------------------------------------------------- 字幕（s。動画では ?captions=1 のときだけ）
// 今の段階の口述原稿（表示用の文字）を舞台の下に、文のまとまり（およそ 2 行）を 1 つずつ出す
// - 動画では (i, k, t) だけで決まる：区切りの時刻は音声の長さを字数で按分する（音声がなければ全部を重ねて出す）
// - 自動再生で音声があれば、音声の進みに合わせる
// - 手で送っているとき（と音声のない自動再生）は、読む速さ（ja 7 字/秒、en 15 字/秒。--cap-rate か DECK.captionRate で変える）で
//   段階が変わるたびに最初から送り、最後のまとまりはそのまま残す
// - 大きさ：テーマの --cap-size / --cap-bottom / --cap-side / --cap-max-lines。Shift+s で S / M / L（22 / 27 / 34px）、?capsize=s|m|l、
//   最後に選んだ大きさは localStorage に覚える（動画では使わない）。字が大きいほど 1 まとまりを短くする
var CAP = {on: /^(1|true|on|yes)$/i.test(Q.get("captions") || ""), el: null, key: null, lv: null, timer: 0, size: null};
if (DECK.mode === "video" || DECK.view) CAP.allowed = CAP.on; else CAP.allowed = true;
var CAP_SIZES = {s: 22, m: 27, l: 34}, CAP_LIVE = DECK.mode !== "video" && !DECK.view;
if (CAP_LIVE){
  var qs = (Q.get("capsize") || "").toLowerCase();
  if (CAP_SIZES[qs]) CAP.size = qs;
  else { try { var ls = localStorage.getItem("deck-capsize"); if (CAP_SIZES[ls]) CAP.size = ls; } catch (e) {} }
}
// キャラクターのいるファイル（拡張 cast の form）の台詞の初め（§2.6）：?captions があればそれ、なければこの端末にファイルごとに覚えた値、なければ face は出さず band は出す
if (CAST_STORE && Q.get("captions") === null){ var castSt = castStored(); CAP.on = typeof castSt.captions === "boolean" ? castSt.captions : CAST.form === "band"; }
function capTurns(i, k){
  var s = slides[i], key = stepKey(s, k);
  return ((DECK.NARRATION[s._key] || {})[key]) || [];
}
// 1 まとまりの字数の上限（2 行）。既定の大きさ（27px、左右 96px）で ja 64 字・en 120 字。字が大きく幅が狭いほど短く
function capMax(){
  var cs = CAP.el ? getComputedStyle(CAP.el) : null;
  var size = cs ? parseFloat(cs.fontSize) || 27 : 27;
  var w = cs ? 1280 - (parseFloat(cs.left) || 96) - (parseFloat(cs.right) || 96) : 1088;
  var lines = cs ? parseFloat(cs.getPropertyValue("--cap-max-lines")) || 3 : 3;
  var max = Math.max(12, Math.round((DECK.ja ? 64 : 120) * (27 / size) * (w / 1088)));
  return {max: max, lim: Math.round(max * Math.max(1, lines) / 2)};
}
// lim 字を超える文を、読点・語の切れ目（なければ字数）で max 字ほどに分ける
function capSplit(p, max, lim){
  if (p.length <= lim) return [p];
  var toks = DECK.ja ? p.match(/[^、，,；;：:]+[、，,；;：:]*\s*/g) : p.match(/\S+\s*/g), out = [], buf = "";
  (toks || [p]).forEach(function(t){
    while (t.length > lim){ if (buf){ out.push(buf); buf = ""; } out.push(t.slice(0, max)); t = t.slice(max); }
    if (buf && (buf + t).length > max){ out.push(buf); buf = ""; }
    buf += t;
  });
  if (buf) out.push(buf);
  return out;
}
// 文に分けて（「.」は後ろが空白か末尾のときだけ文末。0.5・e.g.・a.b.c は文の中）、短い文は次とつなぐ（1 まとまりがおよそ 2 行に収まるように）。長すぎる文は分ける（--cap-max-lines 行まで）
function capChunks(i, k){
  var s = slides[i], m = capMax(), ck = k + ":" + m.max + ":" + m.lim;
  s._cap = s._cap || {};
  if (s._cap[ck]) return s._cap[ck];
  var out = [];
  var turns = capTurns(i, k), names = DECK.namesTurns(turns);
  turns.forEach(function(t, n){
    var full = String(t.text || ""), at = 0, first = true;
    // name：話し手の名前（出す段階は DECK.namesTurns）。続きのまとまりにも付ける（1 つずつ出すので、そこだけ見ても誰の話か分かるように）
    function push(s){
      s = s.trim();
      var p = full.indexOf(s, at); if (p >= 0) at = p + s.length;
      out.push({text: s, role: t.role, t: t, turn: n, first: first, name: names ? DECK.turnName(t) : null, declaredName: DECK.turnDeclared(t) ? DECK.turnName(t) : null, runs: p >= 0 ? DECK.textRuns(full, t.textSegments, p, s.length) : [{text: s}]});
      first = false;
    }
    var parts = String(t.text || "").match(/(?:[^。！？!?.]|\.(?!\s|$))+(?:[。！？!?]+|\.(?=\s|$)|$)\s*/g) || [];
    // 名前の分だけ短く（名前を足しても 2 行に収まるように）
    var nl = names ? DECK.turnName(t).length + 1 : 0, max = Math.max(12, m.max - nl), lim = Math.max(12, m.lim - nl);
    var buf = "";
    [].concat.apply([], parts.map(function(p){ return capSplit(p, max, lim); })).forEach(function(p){
      if (buf && (buf + p).length > max){ push(buf); buf = ""; }
      buf += p;
    });
    if (buf.trim()) push(buf);
  });
  return (s._cap[ck] = out);
}
// 読む速さ（字/秒）
function capRate(){
  var r = +DECK.captionRate;
  if (!(r > 0) && CAP.el) r = parseFloat(getComputedStyle(CAP.el).getPropertyValue("--cap-rate"));
  return r > 0 ? r : DECK.ja ? 7 : 15;
}
// 手で送っているときの区切り：段階が変わったら最初から、読む速さで次へ。最後のまとまりは残す
function capRestart(i, k, j){
  clearTimeout(CAP.timer);
  CAP.lv = {i: i, k: k, j: j || 0};
  capSchedule();
}
function capSchedule(){
  clearTimeout(CAP.timer);
  var lv = CAP.lv;
  if (!CAP.on || !lv) return;
  var ch = capChunks(lv.i, lv.k);
  if (lv.j >= ch.length - 1) return;
  CAP.timer = setTimeout(function(){
    if (CAP.lv !== lv) return;
    lv.j++;
    if (POS.i === lv.i && POS.k === lv.k) drawCaption(POS.i, POS.k, Infinity);
    capSchedule();
  }, Math.max(1.2, ch[lv.j].text.length / capRate()) * 1000);
}
// 区切りの番号（-1 なら全部）
function capIndex(i, k, t){
  var ch = capChunks(i, k);
  if (ch.length < 2) return -1;
  var tm = timing(i, k), a = tm.audio, tt;
  if (DECK.mode === "video"){ if (!a || !a.dur) return -1; if (t === Infinity) return ch.length - 1; tt = t - tm.lead; }
  else if (a && a.dur && auto && audioEl && auto.tl[auto.idx] && auto.tl[auto.idx].i === i && auto.tl[auto.idx].k === k) tt = auto.playing === tm.key ? Math.max(0, (audioEl.currentTime || 0) - audioOffset(a)) : 0;
  else return CAP.lv && CAP.lv.i === i && CAP.lv.k === k ? Math.min(CAP.lv.j, ch.length - 1) : 0;
  var total = ch.reduce(function(n, c){ return n + c.text.length; }, 0), acc = 0, x = Math.max(0, tt) / a.dur * total;
  for (var j = 0; j < ch.length; j++){ acc += ch[j].text.length; if (x < acc) return j; }
  return ch.length - 1;
}
function drawCaption(i, k, t){
  var e = CAP.el;
  if (!e) return;
  var ch = capChunks(i, k), j = capIndex(i, k, t);
  var shown = j < 0 ? ch : [ch[j]];
  // キャラクターのいるファイル（拡張 cast §2.2）：台詞はその役のキャラクターの色の枠で、band でキャラクターを出していれば帯の中の頭の横に。
  // そのほか（face・キャラクターを隠した band）は、ふつうの字幕の頭に話し手の名前。
  // 宣言した話者のいる段階（c.name）では、キャラクターの有無によらず名前を出す。宣言した名前はキャラクターの名前より先
  var who = CAST_HAS_FORM ? function(t){ var r = CAST.cast[castHead(t)]; return r ? CAST.chars[r.id] : null; } : null;
  var named = !!who && !(CAST.form === "band" && CAST_ON);
  var key = i + ":" + k + ":" + j + ":" + (CAP.size || "") + ":" + (named ? 1 : 0);
  if (CAP.key === key) return;
  CAP.key = key;
  e.textContent = "";
  shown.forEach(function(c){
    var p = document.createElement("span");
    p.className = "cap-line" + (c.role === "novice" ? " novice" : "");
    var ch = who && who(c.t);
    if (ch){
      p.style.setProperty("--cast-colour", "var(--" + ch.colour + ")");
    }
    // 全部を重ねて出すときは、発言の初めのまとまりだけに付ける
    var nm = c.name ? (c.declaredName || (ch ? ch.name : c.name)) : ch && named ? c.declaredName || ch.name : "";
    if (nm && (c.first || shown.length === 1 || !c.name)){ var b = document.createElement("b"); b.className = "cap-name"; b.textContent = nm; p.appendChild(b); p.appendChild(document.createTextNode(DECK.ja ? "　" : " ")); }
    DECK.appendRuns(p, c.runs);
    e.appendChild(p);
  });
  e.classList.toggle("empty", !shown.length);
  // --cap-max-lines 行を超えたら、後ろの行を見せる
  [].forEach.call(e.children, function(p){ if (p.scrollHeight > p.clientHeight + 1) p.scrollTop = p.scrollHeight; });
}
function capApplySize(){
  if (CAP.el && CAP.size) CAP.el.style.setProperty("--cap-size", CAP_SIZES[CAP.size] + "px");
}
function setCaptions(on){
  if (!CAP.allowed) return false;
  var capWas = CAP.on;
  CAP.on = on === undefined ? !CAP.on : !!on;
  if (capWas !== CAP.on) castSave();
  if (CAP.on && !CAP.el){
    var st = document.getElementById("stage");
    CAP.el = document.createElement("div"); CAP.el.id = "deck-cap"; CAP.el.className = "empty";
    // 字幕は口述原稿を見せるもの。読み上げは #deck-live が受け持つので、二重に読ませない
    CAP.el.setAttribute("aria-hidden", "true");
    (st || document.body).appendChild(CAP.el);
    capApplySize();
  }
  if (CAP.el) CAP.el.hidden = !CAP.on;
  document.documentElement.classList.toggle("captions", CAP.on);
  CAP.key = null;
  if (CAP.on && CAP_LIVE && slides.length) capRestart(POS.i, POS.k);
  if (!CAP.on) clearTimeout(CAP.timer);
  if (CAP.on && slides.length) drawCaption(POS.i, POS.k, Infinity);
  document.dispatchEvent(new CustomEvent("deck:captions", {detail: {on: CAP.on}}));
  return CAP.on;
}
// 字幕の大きさ：s / m / l。引数なしなら S → M → L → S と回す（字幕が出ていなければ出す）
function capSize(z){
  if (!CAP_LIVE) return null;
  if (z === undefined){ var o = ["s", "m", "l"]; z = o[(o.indexOf(CAP.size || "m") + 1) % 3]; }
  z = String(z).toLowerCase();
  if (!CAP_SIZES[z]) return CAP.size;
  // 今読んでいる字の位置を保ったまま区切りを変える
  var off = 0, lv = CAP.lv;
  if (CAP.on && lv && lv.i === POS.i && lv.k === POS.k){ var ch0 = capChunks(POS.i, POS.k); for (var a = 0; a < Math.min(lv.j, ch0.length); a++) off += ch0[a].text.length; }
  CAP.size = z;
  try { localStorage.setItem("deck-capsize", z); } catch (e) {}
  if (!CAP.on) setCaptions(true);
  capApplySize();
  if (CAP.on && slides.length){
    var ch = capChunks(POS.i, POS.k), j = 0, acc = 0;
    while (j < ch.length - 1 && acc + ch[j].text.length <= off){ acc += ch[j].text.length; j++; }
    capRestart(POS.i, POS.k, j);
    CAP.key = null; drawCaption(POS.i, POS.k, Infinity);
  }
  DECK.toast(L10N("字幕の大きさ：", "Caption size: ") + z.toUpperCase());
  document.dispatchEvent(new CustomEvent("deck:captions", {detail: {on: CAP.on, size: z}}));
  return z;
}
DECK.captions = function(on){ if (on === undefined) return CAP.on; return setCaptions(on); };
DECK.caption = function(){ return CAP.on && CAP.el ? CAP.el.textContent : null; };
DECK.captionSize = function(z){ return z === undefined ? (CAP_LIVE ? CAP.size || "m" : null) : capSize(z); };

// ---------------------------------------------------------------- キャラクター（k。拡張 cast §2.1・§2.2・§2.6・§2.7、handoff #142 の 4）
// 話し手のキャラクターを、組み立てがあけた場所（kit/cast.css の data-cast。face は下の隅の頭の四角、band は下の帯）に描く。計算は kit/core/cast-play.mjs（DECK.CastPlay）
// - 描く入口は seek と同じ (i, k, t)：動画は seek の t（仮想の時刻）で描き、同じ (i, k, t) は同じ絵。手で見ているときは、段階に入った時からの実時間を t にして
//   瞬きと揺れを続け（段階の長さを過ぎても）、声は自動再生の音声の時刻から（鳴っていない間は口を閉じる）
// - 動きの時刻はスライドの時刻（そのスライドの前の段階の長さ（§5.5）＋ t）。瞬きの種はキャラクターの id とスライドの鍵
// - 話している役のキャラクターは濃く、ほかは薄く。口は timing.mouth の区間で開く。timing がなければ、話しているターンの間 1 秒に 8 回開閉（§2.2）。
//   timing は audio が今の音声の sha256 と同じときだけ使う（data URI の音声は読んで確かめる。ファイルを指す音声は組み立てが同じ時に書いたものとして使う）
// - 動きを減らす設定（prefers-reduced-motion。動画は除く）：§2.1 のとおり止まった絵（目は開き、口は閉じ、揺れない）。話している役の濃さだけ変える
// - 読み上げソフトからは隠す（aria-hidden）。印刷・本の形（本だけの並べ方）には出さない（kit/cast.css）
// - 描いた顔（look.kind "face"）は、ファイルが顔のパーツを名指せば（CAST.facePart、§2）、登録簿の get で受けたその make で描く（castFace）。
//   名指さない・get が null・make がない・make か set が投げたときは、自分の顔（下の TempFace。丸い頭・目 2 つ・口。キャラクターの色で）
var CP = DECK.CastPlay || null, CAST_LIVE = DECK.mode !== "video";
var CST = {el: null, chars: [], loop: 0, clock: null, frame: null, sha: Object.create(null), off: Object.create(null)};
var CAST_HAS_FORM = !!(CAST && CAST.form && CP);

// ---- 自分の顔（顔のパーツがないとき）：make(style) → {el, set(eye, open, expr)}。顔のパーツ cast-face と同じ口
var TempFace = {
  make: function(style){
    var svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 100 100"); svg.setAttribute("class", "cast-temp");
    function add(tag, a){ var e = document.createElementNS(NS, tag); for (var k in a) e.setAttribute(k, a[k]); svg.appendChild(e); return e; }
    var head = {fill: "color-mix(in srgb, var(--cast-colour) 16%, var(--bg))", stroke: "var(--cast-colour)", "stroke-width": 4};
    if (style === "square") add("rect", Object.assign({x: 12, y: 14, width: 76, height: 76, rx: 14}, head));
    else if (style === "drop") add("path", Object.assign({d: "M50 8C66 30 90 46 90 62A40 32 0 0 1 10 62C10 46 34 30 50 8Z"}, head));
    else add("circle", Object.assign({cx: 50, cy: 54, r: 40}, head));
    var ink = {fill: "var(--cast-colour)", stroke: "var(--cast-colour)", "stroke-width": 3, "stroke-linecap": "round"};
    var brows = [add("path", Object.assign({d: "", fill: "none"}, ink)), add("path", Object.assign({d: "", fill: "none"}, ink))];
    var eyes = [add("ellipse", Object.assign({cx: 37, cy: 52, rx: 4.5, ry: 5.5}, ink)), add("ellipse", Object.assign({cx: 63, cy: 52, rx: 4.5, ry: 5.5}, ink))];
    var mouth = add("path", Object.assign({d: ""}, ink));
    var last = "";
    return {el: svg, set: function(eye, open, expr){
      var key = eye + (open ? 1 : 0) + expr;
      if (key === last) return;
      last = key;
      eyes.forEach(function(e){ e.setAttribute("ry", eye === "closed" ? 0.6 : eye === "half" ? 2.5 : 5.5); });
      var b = expr === "angry" ? ["M30 40L43 45", "M70 40L57 45"] : expr === "sad" || expr === "fear" ? ["M30 45L43 40", "M70 45L57 40"] : expr === "surprised" ? ["M30 39Q36 35 43 39", "M57 39Q64 35 70 39"] : ["", ""];
      brows[0].setAttribute("d", b[0]); brows[1].setAttribute("d", b[1]);
      var m = open ? (expr === "surprised" ? "M50 64a6 8 0 1 0 0.01 0Z" : "M41 69Q50 64 59 69Q50 80 41 69Z")
        : expr === "happy" || expr === "relaxed" ? "M40 69Q50 77 60 69" : expr === "sad" || expr === "fear" ? "M40 74Q50 67 60 74" : expr === "surprised" ? "M50 67a3.5 4.5 0 1 0 0.01 0Z" : "M41 71L59 71";
      mouth.setAttribute("d", m);
      mouth.setAttribute("fill", open || expr === "surprised" ? "var(--cast-colour)" : "none");
    }};
  }
};

// ---- 重ねた絵（look.kind "layers"）：層ごとに状態の絵を全部置き、見せる 1 枚だけ visible にする（動画のコマで読み込みを待たない）
function castLayers(look){
  var box = document.createElement("div"); box.className = "cast-layers";
  var parts = look.layers.map(function(l){
    var imgs = {};
    Object.keys(l.images).forEach(function(st){
      var im = document.createElement("img"); im.alt = ""; im.decoding = "sync"; im.src = l.images[st]; im.style.visibility = "hidden";
      box.appendChild(im); imgs[st] = im;
    });
    return {part: l.part, imgs: imgs, shown: null};
  });
  var has = function(p, st){ return parts.some(function(x){ return x.part === p && (x.imgs[st] || Object.keys(x.imgs).some(function(k){ return k.indexOf(st + "@") === 0; })); }); };
  var last = "";
  return {el: box, half: has("eyes", "half"), closed: has("eyes", "closed"), set: function(eye, open, expr){
    var key = eye + (open ? 1 : 0) + expr;
    if (key === last) return;
    last = key;
    parts.forEach(function(x){
      var want = x.part === "eyes" ? [eye, eye === "closed" ? "half" : "open", "open"] : x.part === "mouth" ? (open ? ["open", "closed"] : ["closed"]) : ["default"];
      var pick = null;
      want.forEach(function(st){ if (!pick) pick = x.imgs[st + "@" + expr] || x.imgs[st] || null; });
      if (!pick){ var k0 = Object.keys(x.imgs)[0]; pick = x.imgs[k0]; }
      if (x.shown === pick) return;
      if (x.shown) x.shown.style.visibility = "hidden";
      pick.style.visibility = "visible"; x.shown = pick;
    });
  }};
}
// 描いた顔：顔のパーツ（CAST.facePart の name@version を登録簿の get で）の make(style) → {el, set(eye, open, expr)}。色は opts で渡さない
// （既定の var(--cast-colour)。castBuild が親に置く）。make・set が投げたら、その場で自分の顔に替える（set が投げたら el も入れ替える）
function castFace(style){
  var F = null, id = CAST.facePart, R = window.egatariParts;
  if (id && R && typeof R.get === "function"){ try { F = R.get(id); } catch (e) { F = null; } }
  var own = function(){ return TempFace.make(style); };
  if (!F || typeof F.make !== "function") return own();
  var f;
  try { f = F.make(style); } catch (e) { f = null; }
  if (!f || typeof f.set !== "function" || !f.el || f.el.nodeType !== 1) return own();
  var w = {el: f.el, set: function(eye, open, expr){
    if (f){
      try { return f.set(eye, open, expr); }
      catch (e){
        var t = own(), old = w.el;
        try { console.warn("[deck] " + id + ": set threw; drawing the player's own face"); } catch (e2) { /* 続ける */ }
        if (old && old.parentNode) old.parentNode.replaceChild(t.el, old);
        f = null; w.el = t.el; w.set = t.set;
      }
    }
    return w.set(eye, open, expr);
  }};
  return w;
}
function castBuild(){
  if (!CAST_HAS_FORM || CST.el) return;
  var st = document.getElementById("stage");
  if (!st) return;
  var el = CST.el = document.createElement("div");
  el.id = "deck-cast"; el.className = "cast-" + CAST.form;
  el.setAttribute("aria-hidden", "true");
  CAST.cast.forEach(function(r){
    var c = CAST.chars[r.id], d = document.createElement("div"), sw = document.createElement("div");
    d.className = "cast-char"; d.setAttribute("data-role", r.role); d.setAttribute("data-side", r.side); d.setAttribute("data-id", r.id);
    d.style.setProperty("--cast-colour", "var(--" + c.colour + ")");
    sw.className = "cast-sway"; d.appendChild(sw);
    var face = c.look.kind === "layers" ? castLayers(c.look) : castFace(c.look.style);
    sw.appendChild(face.el);
    el.appendChild(d);
    // 揺れ：書いていなければ、描いた顔は小さく、重ねた絵は揺れない（§2.1）
    CST.chars.push({role: r.role, id: r.id, c: c, el: d, sway: sw, face: face, blinks: c.look.kind === "face" || face.closed, half: c.look.kind === "face" || face.half,
      swayM: c.sway || (c.look.kind === "face" ? CP.CAST_PLAY.swayFace : null), last: ""});
  });
  st.appendChild(el);
  castShow();
}
function castShow(){
  if (CST.el) CST.el.hidden = !CAST_ON;
  var de = document.documentElement, on = CAST_HAS_FORM && CAST_ON;
  de.classList.toggle("cast-on", on);
  de.classList.toggle("cast-left", on && CAST.cast.some(function(r){ return r.side === "left"; }));
  de.classList.toggle("cast-right", on && CAST.cast.some(function(r){ return r.side === "right"; }));
}
// timing（§2.3）：audio が今の音声の sha256 と同じときだけ。data URI は読んで確かめる（段階ごとに 1 度）
function castTiming(key){
  var t = CAST && CAST.timing[key], a = DECK.AUDIO[key];
  if (!castObj(t) || !a || typeof t.audio !== "string") return null;
  var src = typeof a.src === "string" ? a.src : "", m = CST.sha[key];
  if (!m || m.src !== src){
    var ok = true;
    if (/^data:/i.test(src)){
      try {
        var b = atob(src.slice(src.indexOf(",") + 1)), u = new Uint8Array(b.length);
        for (var x = 0; x < b.length; x++) u[x] = b.charCodeAt(x);
        ok = CP.sha256Sync(u) === t.audio;
      } catch (e) { ok = false; }
    }
    m = CST.sha[key] = {src: src, ok: ok};
  }
  return m.ok ? t : null;
}
// そのスライドの、段階 k より前の段階の長さの和（§5.5）
function castOffset(i, k){
  var s = slides[i], o = CST.off[s._key];
  if (!o){ o = CST.off[s._key] = [0]; for (var j = 0; j < s._max; j++) o.push(o[j] + stepLen(i, j).dur); }
  return o[Math.min(k, o.length - 1)] || 0;
}
// 手で見ているときの時計：段階に入った時（play。自動再生ではその段階の予定の開始）から
function castClock(i, k, start, t0){ CST.clock = {i: i, k: k, start: start, t0: t0 || 0}; castLoop(); }
function castClockT(){ var c = CST.clock; return c ? c.t0 + (performance.now() - c.start) / 1000 * RATE : 0; }
// (i, k, t) の絵。動画：t は seek の t。ほかは時計と声の時刻
function castDraw(i, k, t){
  if (!CST.el || ASIDE) return;
  var s = slides[i], key = DECK.stepKey(i, k), a = DECK.AUDIO[key], tm = timing(i, k), motion, audioT = null, speaking = false;
  if (!CAST_LIVE){
    motion = t === Infinity ? castOffset(i, k) + stepLen(i, k).dur : castOffset(i, k) + t;
    if (a && t !== Infinity){ audioT = t - tm.lead; speaking = audioT >= 0 && audioT < (a.dur || 0); }
  } else {
    var c = CST.clock;
    if (!(c && c.i === i && c.k === k)) castClock(i, k, performance.now(), 0);
    motion = castOffset(i, k) + castClockT();
    if (a && audioEl && auto && auto.playing === key){ audioT = (audioEl.currentTime || 0) - audioOffset(a); speaking = !audioEl.paused && !audioEl.ended; }
    else if (a && paused && paused.key === key && paused.audio !== null) audioT = paused.audio - audioOffset(a);
  }
  var turns = capTurns(i, k), n = turns.length, tg = castTiming(key), tt = tg && tg.turns, j = CP.speakingTurn(tt, n, audioT);
  var role = n ? castRole(turns[j] && turns[j].role) : null, head = n ? castHead(turns[j]) : -1, up = castShown(i, k, j);
  var expr = CP.faceAt(CAST.faces[key], tt, a && a.cues, audioT, j);
  if (!CAST_EXPR[expr]) expr = "neutral";
  var open = !REDUCE && CP.mouthOpen({mouth: tg && tg.mouth, turns: tt, n: n, audioT: audioT, speaking: speaking});
  var frame = {key: key, slideTime: motion, audioT: audioT, speaking: speaking, role: role, chars: {}};
  CST.chars.forEach(function(x, h){
    var on = up.indexOf(h) >= 0;
    if (x.el.hidden === on) x.el.hidden = !on;
    if (!on) return;   // 同じ側のほかの人
    var me = h === head, eye = REDUCE || !x.blinks ? "open" : CP.eyesAt(x.c.blink, x.id, s._key, motion, x.half);
    var sw = REDUCE ? {x: 0, y: 0} : CP.swayAt(x.swayM, motion), ex = me ? expr : "neutral", mo = me && open;
    var dim = role !== null && !me;
    x.face.set(eye, mo, ex);
    var tr = "translate(" + sw.x.toFixed(2) + "px," + sw.y.toFixed(2) + "px)";
    if (x.last !== tr + dim){ x.last = tr + dim; x.sway.style.transform = tr; x.el.classList.toggle("speaking", !dim); x.el.classList.toggle("dim", dim); }
    if (!frame.chars[x.id] || me) frame.chars[x.id] = {eyes: eye, mouth: mo ? "open" : "closed", expression: ex, dim: dim, x: +sw.x.toFixed(2), y: +sw.y.toFixed(2)};
  });
  CST.frame = frame;
}
// 手で見ているときは毎コマ描き直す（瞬き・揺れ・声に合わせた口）。隠しているとき・動画・印刷の間は回さない
function castLoop(){
  if (!CAST_LIVE || !CST.el || !CAST_ON || CST.loop) return;
  CST.loop = requestAnimationFrame(function tick(){
    CST.loop = 0;
    if (!CAST_ON || !CST.el || !started) return;
    if (!document.documentElement.classList.contains("printing")) castDraw(POS.i, POS.k, Infinity);
    CST.loop = requestAnimationFrame(tick);
  });
}
function setCharacters(on){
  if (!CAST_HAS_FORM) return false;
  var was = CAST_ON;
  CAST_ON = on === undefined ? !CAST_ON : !!on;
  castShow();
  if (CAST_ON && started){ castDraw(POS.i, POS.k, Infinity); castLoop(); }
  if (CAST_ON !== was){ castSave(); document.dispatchEvent(new CustomEvent("deck:characters", {detail: {on: CAST_ON}})); }
  if (CAP.on){ CAP.key = null; drawCaption(POS.i, POS.k, Infinity); }
  return CAST_ON;
}
DECK.characters = function(on){ if (on === undefined) return CAST_HAS_FORM && CAST_ON; return setCharacters(on); };
DECK.castForm = function(){ return CAST_HAS_FORM ? CAST.form : null; };
// 今描いているキャラクターの様子（試験と発表者の道具が読む）。描いていなければ null
DECK.castFrame = function(){ return CST.el && CAST_ON && CST.frame ? JSON.parse(JSON.stringify(CST.frame)) : null; };
// 動画の書き出し（render/render.mjs）の、段階の入力の印に入れるキャラクターのデータ（描き方が変われば撮り直す）。
// 画像は大きいので印（FNV-1a）だけ。スライドの時刻の始まり（前の段階の長さ）も入れる
var CAST_SIG = null;
DECK.castStep = function(key){
  if (!CAST_HAS_FORM) return null;
  if (CAST_SIG === null) CAST_SIG = CP.fnv1a32(JSON.stringify({chars: CAST.chars, cast: CAST.cast, form: CAST.form, who: CAST.who || undefined}));
  var c = String(key).lastIndexOf(":"), i = slides.findIndex(function(s){ return s._key === String(key).slice(0, c); });
  var k = i < 0 ? -1 : stepIndexOf(slides[i], String(key).slice(c + 1));
  // 同じ側に頭がいくつもあれば、だれを出すかがほかのステップの台本でも変わる
  var many = k >= 0 && ["left", "right"].some(function(sd){ return CAST.cast.filter(function(x){ return x.side === sd; }).length > 1; });
  return {sig: CAST_SIG, shown: many ? (capTurns(i, k).length ? capTurns(i, k) : [null]).map(function(t, j){ return castShown(i, k, j); }) : undefined, faces: CAST.faces[key] || null, timing: CAST.timing[key] || null, off: typeof k === "number" && k >= 0 ? castOffset(i, k) : null};
};
// ファイルの情報に出すクレジットとライセンス（§8。kit/tools.js の ? の窓）
DECK.castCredits = function(){
  if (!CAST) return [];
  return Object.keys(CAST.chars).map(function(id){ var c = CAST.chars[id]; return {name: c.name, credit: c.credit, license: c.license}; }).filter(function(x){ return x.credit || x.license; });
};
// 部品に渡すキャラクター（format spec §8.4 ctx.cast・§2.8）：{id: {name, colour, look}}。名前は文書の言語、画像は data URI
var CTX_CAST = null;
function ctxCast(){
  if (!CAST) return null;
  if (CTX_CAST) return CTX_CAST;
  var o = {};
  Object.keys(CAST.chars).forEach(function(id){
    var c = CAST.chars[id], look = JSON.parse(JSON.stringify(c.look));
    if (look.layers) look.layers.forEach(function(l){ Object.freeze(l.images); Object.freeze(l); });
    if (look.size) Object.freeze(look.size);
    if (look.layers) Object.freeze(look.layers);
    o[id] = Object.freeze({name: c.name, colour: c.colour, look: Object.freeze(look)});
  });
  return (CTX_CAST = Object.freeze(o));
}

// ---------------------------------------------------------------- 短い知らせ（字幕の大きさ・ペンの色など）。動画と埋め込みでは出さない
var toastEl = null, toastT = 0;
DECK.toast = function(msg){
  if (DECK.mode === "video" || DECK.view) return;
  if (!toastEl){
    toastEl = document.createElement("div"); toastEl.id = "deck-toast";
    toastEl.setAttribute("role", "status"); toastEl.setAttribute("aria-live", "polite");
    document.body.appendChild(toastEl);
  }
  toastEl.textContent = msg;
  toastEl.classList.add("show");
  clearTimeout(toastT);
  toastT = setTimeout(function(){ toastEl.classList.remove("show"); }, 1400);
};

// Component sounds (§8.4): only the live clock crosses events. Drawing/seek never schedules audio.
var soundContext = null, soundHandles = [], soundForced = false, soundResuming = false;
// Events are scheduled ahead on the Web Audio clock at their exact times (not "now" when a frame passes them):
// the whole step when it starts (up to SOUND_AHEAD seconds ahead, rolling for longer steps), and in autoplay the next
// step as well, so a stalled main thread (no frames for a while) never makes a note late.
// Each handle remembers its run and step time so that a step change, extension or pause can cancel what has not sounded.
var SOUND_AHEAD = 30, soundClock = null, soundNext = null, autoGo = null, seekAt = null;   // seekAt：埋め込みの seek の {i, k, t}（play が使う）
var soundMute = DECK.SoundPreferences ? DECK.SoundPreferences.createMuteSetting() : null;
DECK.hasComponentSounds = function(){
  return !!slides && slides.some(function(s){ return s._comps.some(function(c){ return !!(c.constructor && c.constructor.sounds) || typeof c.events === "function"; }); });
};
function soundEnabled(){
  return !ASIDE && !printAside && !Q.get("presenter") && !DECK.view && ctxMode() === "talk";
}
function soundStop(){
  soundHandles.forEach(function(h){ h.handle.stop(); }); soundHandles = []; soundNext = null;
}
// Stop what was scheduled ahead: run r's events after step time t, and the next step's pre-scheduled start (autoplay).
function soundCancelAhead(r, t){
  soundHandles = soundHandles.filter(function(h){
    if (!(h.next || (r && h.run === r && h.t > t + 1e-9))) return true;
    h.handle.stop(); return false;
  });
  soundNext = null;
  if (r && r.soundT > t) r.soundT = t;
}
// performance.now() (ms) → AudioContext time (s). One mapping, renewed only when the clocks drift apart
// (a suspended context, a long run), so that times planned on one clock keep their spacing on the other.
// Returns whether the mapping was renewed; the caller then schedules what is pending again, on the new grid.
// The grid of scheduled notes is kept whenever it can be: an audio clock that falls behind (a stalled device
// callback) still plays them in order and on time relative to each other, so the mapping stays while notes are
// pending and the lag is under a second. It is renewed when the audio clock is ahead (notes would be in the past),
// when nothing is pending, when the lag is long (a suspended context), and once the clock first moves after
// resume() (a mapping made while it still read 0).
function soundClockCheck(){
  var now = performance.now(), ct = soundContext.currentTime;
  if (soundClock){
    var lag = soundClock.ctx + (now - soundClock.perf) / 1000 - ct;
    // The first reading after the clock moves settles a mapping made while it read 0: either it agrees, or it is renewed.
    var first = soundClock.zero && ct > 0;
    if (first) soundClock.zero = false;
    if (Math.abs(lag) <= .05) return false;
    var pending = soundHandles.some(function(h){ return h.start > ct; });
    if (lag > 0 && lag < 1 && pending && !first) return false;
  }
  soundClock = {perf: now, ctx: ct, zero: ct === 0};
  return true;
}
function soundTime(ms){ return soundClock.ctx + (ms - soundClock.perf) / 1000; }
// The step's events in step time (lead, audio cues and the viewer's extension applied).
function stepSoundEvents(i, k, base, extension){
  var ac = compCues(i, k), lead = timing(i, k).lead || 0, events = [];
  if (ac) ac = ac.map(function(x){ return x + lead; });
  slides[i]._comps.forEach(function(c){
    var kk = k - c.from + 1;
    if (c._bad || kk < 1 || kk > c.steps || typeof c.events !== "function") return;
    try {
      var es = DECK.Sounds.normalize(c.events(kk)).map(function(e){ return Object.assign({}, e, {t: compRealTime(c, kk, e.t, ac)}); });
      // Recompute from authored times, never compound the last extension. Sound durations do not stretch.
      if (base > 0) es = DECK.Sounds.retime(es, {duration: base, extension: extension});
      events = events.concat(es);
    } catch (e) { reporter(c)("error", "[" + c.tagName.toLowerCase() + "] events: " + errText(e)); }
  });
  return events;
}
// Schedule events {t: step time} for a step whose t = 0 is AudioContext time `at` (step time runs at the playback rate). Same-time events (a chord) share one call.
// An event whose time has already passed (a late frame, a resume) sounds now, whole, without replaying an earlier tail.
function soundPlay(events, at, run, next){
  var now = soundContext.currentTime, groups = [];
  DECK.Sounds.normalize(events).forEach(function(e){
    var when = Math.max(now, at + e.t / RATE), g = groups.find(function(x){ return x.when === when; });
    if (!g) groups.push(g = {when: when, t: e.t, events: []});
    g.events.push(Object.assign({}, e, {t: 0}));
  });
  groups.forEach(function(g){
    var end = Math.max.apply(null, g.events.map(function(e){ return e.sound === "note" ? e.dur : e.sound === "bell" ? (e.count - 1) * .6 + .95 : .82; }));
    soundHandles.push({start: g.when, end: g.when + end, t: g.t, run: run, next: !!next, handle: DECK.Sounds.schedule(soundContext, g.events, g.when)});
  });
}
DECK.muteSounds = function(value){
  if (soundMute && value !== undefined){ soundMute.set(value); if (soundMute.get()) soundStop(); document.dispatchEvent(new CustomEvent("deck:sounds")); }
  return !!(soundMute && soundMute.get());
};
// Recording is a temporary override: never write the viewer's stored preference.
DECK.silenceSounds = function(value){
  soundForced = !!value;
  if (soundForced) soundStop();
};
function soundGesture(){
  if (!DECK.Sounds || !soundEnabled() || !DECK.hasComponentSounds()) return;
  try {
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!soundContext && AC) soundContext = new AC();
    if (soundContext && soundContext.state === "suspended") {
      soundResuming = true;
      Promise.resolve(soundContext.resume()).then(function(){
        soundResuming = false;
        // resume() is asynchronous: preserve the first step's zero-time crossing until it is ready.
        if (liveRun) soundTick(liveRun, liveRun.t);
      }, function(){ soundResuming = false; });
    }
  } catch (e) { soundResuming = false; /* Audio is optional, including unavailable/blocked Web Audio. */ }
}
["pointerdown", "keydown", "click"].forEach(function(type){
  window.addEventListener(type, function(e){ if (e.isTrusted) soundGesture(); }, true);
});
window.addEventListener("pagehide", function(){ soundStop(); stopLoop(); });
function soundTick(r, t){
  if (r.sounds && soundEnabled() && !soundForced && !DECK.muteSounds() && soundContext && soundContext.state === "suspended" && soundResuming) return;
  var prev = r.soundT;
  if (!r.sounds || !soundEnabled() || soundForced || DECK.muteSounds() || !soundContext || soundContext.state !== "running"){ r.soundT = t; return; }
  var ext = DECK.stepExtension(r.i, r.k), end = Math.max(0, r.base + ext);
  // Crossings are (prev, horizon]: the clock's time plus the look-ahead, never past the step's end.
  // A renewed mapping would put later events off the grid of those already scheduled: schedule them all again.
  if (soundClockCheck()){ soundCancelAhead(r, t); prev = r.soundT; }
  var h = Math.max(t, Math.min(end, t + SOUND_AHEAD)), at = soundTime(r.start - (r.t0 || 0) / RATE * 1000), now = soundContext.currentTime;
  r.soundT = Math.max(prev, h);
  soundHandles = soundHandles.filter(function(x){ return x.end > now; });
  soundPlay(DECK.Sounds.crossed(stepSoundEvents(r.i, r.k, r.base, ext), prev, r.soundT), at, r, false);
  // Autoplay: the next step starts exactly at this step's planned end, so its events are scheduled from here too.
  var p = r.plan;
  if (!p || !p.next) return;
  var ends = Math.max(0, p.dur + ext), n = p.next, hn = Math.min(t + SOUND_AHEAD - ends, n.dur);
  if (!(hn >= 0) || DECK.stepExtension(n.i, n.k)) return;
  var prevN = soundNext && soundNext.i === n.i && soundNext.k === n.k ? soundNext.t : -1;
  if (hn <= prevN) return;
  soundNext = {i: n.i, k: n.k, t: hn};
  soundPlay(DECK.Sounds.crossed(stepSoundEvents(n.i, n.k, n.dur, 0), prevN, hn), at + ends / RATE, null, true);
}

// ---------------------------------------------------------------- 実時間での再生
function stopLoop(){ if (raf) cancelAnimationFrame(raf); raf = 0; liveRun = null; }
// 段階の中の時刻（秒）：実時間 × 再生速度（速さを変えたら t0・start を今に付け替える：rebaseRate）
function runT(r){ return (r.t0 || 0) + (performance.now() - r.start) / 1000 * RATE; }
function tickLive(){
  var r = liveRun;
  if (!r) return;
  raf = 0;
  var t = runT(r), cont = !r.first;
  // The first render performs slide-entry reset before we read the new step's extension.
  if (r.first){ r.first = false; seek(r.i, r.k, 0, r.from, false); cont = true; }
  var end = Math.max(0, r.base + DECK.stepExtension(r.i, r.k));
  r.t = Math.min(t, end);
  if (DECK.Sounds) soundTick(r, r.t);
  if (t >= end){ seek(r.i, r.k, Infinity, undefined, true); return; }
  seek(r.i, r.k, t, r.from, cont);
  raf = requestAnimationFrame(tickLive);
}
function play(i, k, animate, from, sounds){
  stopLoop();
  announce(i, k);
  if (CAP.on && CAP_LIVE) capRestart(i, k);
  // 埋め込みの seek（Player P8）で段階の中の時刻 t を頼まれたら、その t で描き、位置の知らせも t にする（seekAt）
  var at = seekAt && seekAt.i === i && seekAt.k === k ? seekAt.t : null;
  POS.setT(at !== null ? at : !animate || REDUCE ? null : 0);
  // キャラクターの時計（瞬き・揺れ）：段階に入った時から。自動再生ではその段階の予定の開始から
  var agc = autoGo && autoGo.i === i && autoGo.k === k ? autoGo : null;
  if (CST.el) castClock(i, k, agc ? agc.start : performance.now(), agc ? agc.e0 : at !== null ? at : 0);
  if (!animate || (REDUCE && !(animDur(i, k) > 0) && !sounds)){ seek(i, k, at !== null ? at : Infinity); POS.publish(); return; }
  if (i !== POS.i){ slides[POS.i]._tok++; slides[POS.i]._legacyAt = undefined; }
  legacy(slides[i], k, REDUCE);   // 動きを減らす設定で時計の部品のために回すときも、ほかは最後の状態
  var d = REDUCE ? animDur(i, k) : Math.max(animDur(i, k), previewOn() ? 0 : marksEnd(i, k), k === 0 && from >= 0 && morphSrc(i) === from ? T.morph : 0);
  // Sounds follow the whole step, including narration/hold after its visible motion.
  if (sounds && DECK.hasComponentSounds()){
    var segment = DECK.timeline().find(function(g){ return g.i === i && g.k === k; });
    if (segment) d = Math.max(d, segment.dur);
  }
  // Autoplay starts the step at its planned (absolute) time, so that timing errors never add up from step to step.
  var ag = autoGo && autoGo.i === i && autoGo.k === k ? autoGo : null;
  liveRun = {i: i, k: k, base: d, start: ag ? ag.start : performance.now(), t0: ag ? ag.e0 : 0, t: 0, first: true, from: from, sounds: !!sounds, soundT: -1, plan: ag && sounds ? ag : null};
  if (ag && sounds && soundNext && soundNext.i === i && soundNext.k === k){
    // The previous step already scheduled this one's first events.
    liveRun.soundT = soundNext.t;
    soundHandles.forEach(function(h){ if (h.next){ h.next = false; h.run = liveRun; } });
  }
  soundNext = null;
  tickLive();
  POS.publish();
}
function go(i, k, animate, stepMove){
  var from = POS.i;
  // 一時停止した所は、見る人が動いたら捨てる（戻ってきて再生したら、その段階の初めから。再生が自分で進むときは autoGo）
  if (paused && !autoGo) paused = null;
  setQuestionWait(null);
  i = Math.max(0, Math.min(slides.length - 1, i));
  if (!stepMove) jumpTo = i;   // 1 段階ずつの送り・戻し（自動再生を含む）でない動きは跳ぶ（ctx.entered）
  var sounds = !!(stepMove && animate && DECK.Sounds && DECK.hasComponentSounds());
  // Autoplay's end timer can beat the final animation frame: include its endpoint crossing.
  if (sounds && DECK.Sounds && liveRun) soundTick(liveRun, Math.min(runT(liveRun), Math.max(0, liveRun.base + DECK.stepExtension(liveRun.i, liveRun.k))));
  if (!sounds) soundStop();
  // A forward step keeps the tails that already sound, but not what was scheduled ahead, unless autoplay reaches its planned next step.
  else if (!(autoGo && autoGo.i === i && autoGo.k === k && soundNext && soundNext.i === i && soundNext.k === k))
    soundCancelAhead(liveRun, liveRun ? Math.min(runT(liveRun), liveRun.soundT) : 0);
  LINKS.seen[i] = true;
  if (!auto) paused = null;   // 一時停止した段階から離れたら、次の再生はその段階の初めから
  play(i, Math.max(0, Math.min(slides[i]._max, k)), animate, animate && i !== from ? from : -1, sounds);
  // 履歴の項目の state（リンクの深さ）は残し、その項目の中の今の位置（at：ブラウザの「進む」で戻る先）を書く（format spec §9.1A の「戻る」）
  try {
    if (!DECK.view){
      var hs = history.state;
      if (hs && typeof hs.egatariLink === "number") hs = Object.assign({}, hs, {at: {i: i, k: Math.max(0, Math.min(slides[i]._max, k))}});
      // # はスライドの id（と段階の鍵）：#<id>・#<id>:<段階の鍵>（format spec §9.1A）。開くときは番号（#N）も今までどおり読む
      history.replaceState(hs, "", location.pathname + location.search + "#" + fragmentOf(i, Math.max(0, Math.min(slides[i]._max, k))));
    }
  } catch (e) {}
}
function next(){ var i = POS.i, k = POS.k; if (k < slides[i]._max) go(i, k + 1, true, true); else if (i < slides.length - 1) go(i + 1, 0, true, true); }
function prev(){ var i = POS.i, k = POS.k; if (k > 0) go(i, k - 1, false, true); else if (i > 0) go(i - 1, slides[i - 1]._max, false, true); }
// 起動の前（部品の mount の前）の go は開く位置にする（最後の 1 つ。その前に頼まれた seek は捨てる）。送り・戻しは何もしない
DECK.go = function(i, k, animate){ if (!started){ pendingGo = [i, k]; pendingSeek = null; return; } go(i, k, animate); };
DECK.next = function(){ if (started) next(); }; DECK.prev = function(){ if (started) prev(); };
// 再生の操作（Player P1）：帯の前へ・次へと跳ぶ（番号＋Enter・スライド一覧）は再生の状態を保つ。再生中なら送った先の段階の初めから続ける（P4.1 のリンクと同じ）
function keepPlaying(move){ var was = !!auto; move(); if (was) startAuto(true); }
DECK.playStep = function(d){ if (started) keepPlaying(function(){ if (d < 0) prev(); else next(); }); };
DECK.jump = function(i, k){ if (!started){ pendingGo = [i, k || 0]; pendingSeek = null; return; } keepPlaying(function(){ go(i, k || 0, false); }); };
// 窓（kit/panes.js）からの移動：本の窓のスクロール（cause "seek"、Player P8）・「スライドで見る」（"link"）。同じスライドの中なら跳ばない（ctx.entered）。
// animate：その段階の動きを初めから見せる（スクロールで入った段階・重ねて見せるとき）
DECK.move = function(i, k, animate, cause){
  if (!started) return;
  POS.setCause(cause || "seek"); go(i, k, !!animate, i === POS.i); POS.setCause(null);
};
DECK.state = function(){ var i = POS.i, k = POS.k; return {slide: i + 1, step: k, max: slides[i]._max, key: DECK.stepKey(i, k), mode: DECK.mode, playing: !!auto, rate: RATE, preview: previewOn()}; };

// ---------------------------------------------------------------- 自動再生（音声があれば流し、タイムラインで進む）
// 再生（Player P1）：一時停止（stopAuto(true)）はその段階の中の時刻と声の所を覚え、同じ段階で再生し直せばそこから続ける。
// 段階の中の時刻は実時間 × 再生速度（segT）。速さを変えたら今の時刻で付け替える（rebaseRate）
var audioEl = null;
var paused = null;
function segT(){ return auto && auto.segStart !== undefined ? auto.e0 + (performance.now() - auto.segStart) / 1000 * RATE : 0; }
function stopAuto(pause){
  if (!auto) return;
  paused = pause && auto.tl[auto.idx] ? {key: auto.tl[auto.idx].key, e: segT(), audio: auto.playing === auto.tl[auto.idx].key && audioEl ? audioEl.currentTime : null} : null;
  clearTimeout(auto.timer); clearTimeout(auto.atimer);
  if (audioEl){ audioEl.pause(); }
  // The current step plays on; the next step's events scheduled ahead do not.
  if (liveRun) liveRun.plan = null;
  soundHandles = soundHandles.filter(function(h){ if (h.next) h.handle.stop(); return !h.next; }); soundNext = null;
  auto = null; POS.setPlaying(false); document.documentElement.classList.remove("autoplay");
  POS.publish(); turnTick(); postState();
}
// 読み上げ中の話（台本のステップの中の 1 つの話。字数の割合を音声の時刻に当てる。字幕の capIndex と同じ考え）。
// 変わったら deck:turn {i, k, j}（再生していなければ j = -1）。kit/panes.js が本の窓（台本で読む）で強調する（Player P2）
var turnNow = null;
function turnTick(){
  var g = auto && auto.tl[auto.idx], j = -1;
  if (g && g.i === POS.i && g.k === POS.k){
    var ts = capTurns(POS.i, POS.k), tm = timing(POS.i, POS.k), a = tm.audio;
    j = 0;
    if (ts.length > 1 && a && a.dur && audioEl && auto.playing === tm.key){
      var total = ts.reduce(function(n, t){ return n + String(t.text || "").length; }, 0), acc = 0;
      var x = Math.max(0, (audioEl.currentTime || 0) - audioOffset(a)) / a.dur * total;
      for (j = 0; j < ts.length - 1; j++){ acc += String(ts[j].text || "").length; if (x < acc) break; }
    }
  }
  var key = j < 0 ? null : POS.i + ":" + POS.k + ":" + j;
  if (key === turnNow) return;
  turnNow = key;
  document.dispatchEvent(new CustomEvent("deck:turn", {detail: {i: POS.i, k: POS.k, j: j}}));
}
// 問いで止まる（docs/contract.md §5）：問いのあるパーツが答えを出す段階の、1 つ前の段階を流し終えたら再生を止める。
// 問いのあるパーツ＝questions を宣言したパーツと m-predict（宣言の前の版も）。答えの段階＝パーツの最後の段階（m-predict は answer-step）。
// 止まらない：動画（?mode=video。見る人の video も書き出しも）、答えがスライドの最初の段階で出るとき、答えの段階までパーツが見えていないとき。
// questionWait：止まっている段階 {i, k}。次の再生は次の段階の初めから。位置が動いたら（go）捨てる。知らせは deck:wait（kit/tools.js の札）
var questionWait = null;
function answerStepOf(c){
  if (c.localName !== "m-predict") return questionsOf(c).length ? c.from + c.steps - 1 : 0;
  var a = Math.max(1, Math.round(+c.getAttribute("answer-step")) || 2);   // kit/core/predict-steps.mjs と同じ読み方
  return a <= c.steps ? c.from + a - 1 : 0;
}
function stopsForQuestion(i, k){
  var s = slides[i];
  return DECK.mode !== "video" && k < s._max && s._comps.some(function(c){
    if (c._bad || answerStepOf(c) !== k + 1) return false;
    var host = c.closest("[data-step]");
    return !(host && s.contains(host) && +host.getAttribute("data-step") > k);
  });
}
function setQuestionWait(w){
  if (!w && !questionWait) return;
  questionWait = w;
  document.dispatchEvent(new CustomEvent("deck:wait", {detail: {on: !!w}}));
}
// here：今の位置（もう描いた段階）から始める。go で描き直さない（再生中に帯の前へ・次へ・跳ぶで送ったとき）
function startAuto(here){
  var rec = paused, w = questionWait; paused = null;
  setQuestionWait(null);
  if (auto){ clearTimeout(auto.timer); clearTimeout(auto.atimer); if (audioEl) audioEl.pause(); auto = null; }
  var tl = DECK.timeline(), idx = tl.findIndex(function(x){ return x.i === POS.i && x.k === POS.k; });
  if (idx < 0) idx = 0;
  // 問いで止まった所から：その段階はもう流したので、次の段階（答え）の初めから
  if (w && w.i === POS.i && w.k === POS.k && tl[idx + 1]){ idx++; rec = null; here = false; }
  auto = {tl: tl, idx: idx, e0: 0}; POS.setPlaying(true);
  document.documentElement.classList.add("autoplay");
  if (rec && tl[idx] && rec.key === tl[idx].key){ auto.started = true; runSeg(rec); }
  else { if (here) auto.started = true; runSeg(); }
  postState();
}
function ensureAudio(){
  if (!audioEl){
    audioEl = new Audio();
    audioEl.addEventListener("timeupdate", function(){ if (CAP.on && auto) drawCaption(POS.i, POS.k, Infinity); turnTick(); });
  }
}
// at：声の所（一時停止から続けるとき。src はそのまま）。load：src を入れ直して at から（埋め込みの seek で段階の途中から再生するとき）
function playAudio(g, at, load){
  ensureAudio();
  if (auto) auto.playing = g.key;
  if (at === undefined || load){ audioEl.src = g.audio; audioEl.currentTime = at === undefined ? g.audioOffset || 0 : at; }
  audioEl.preservesPitch = true; audioEl.mozPreservesPitch = true; audioEl.webkitPreservesPitch = true;
  audioEl.playbackRate = RATE;
  var pr = audioEl.play();
  if (pr && pr.catch) pr.catch(function(e){ if (e && e.name === "NotAllowedError" && EMBED) post({egatari: "playBlocked"}); });
}
// rec：一時停止した所 {e：段階の中の秒, audio：声の所（まだ鳴らしていなければ null）}
function runSeg(rec){
  if (!auto) return;
  clearTimeout(auto.atimer);
  if (audioEl && !rec) audioEl.pause();
  var g = auto.tl[auto.idx];
  // タイムラインの最後の段階を流し終えた。埋め込み（Player P8）では state（止まった）の後に {egatari:"ended"}
  if (!g){ if (videoViewer()) videoEnded = true; stopAuto(); if (EMBED) post({egatari: "ended"}); return; }
  // Step ends are on one absolute clock: autoplay's start plus the planned lengths (and extensions) of the steps before.
  // A timer that fires late shortens the next step instead of delaying everything after it. After a long stall
  // (a background tab throttles timers), start again from now rather than rushing through steps, unless this
  // step's sounds are already scheduled on the plan (then the screen catches up with the sound).
  // A step resumed after a pause (rec) starts from now at the paused step time e0; every other step starts at its time 0.
  var now = performance.now();
  if (rec){ auto.segStart = now; auto.e0 = rec.e; }
  else {
    auto.e0 = 0;
    if (auto.segStart === undefined || (now - auto.segStart > 250 && !(soundNext && soundNext.i === g.i && soundNext.k === g.k))) auto.segStart = now;
  }
  if (!(g.i === POS.i && g.k === POS.k && auto.started)){
    var c0 = POS.cause; POS.setCause(c0 || "play");
    autoGo = {i: g.i, k: g.k, start: auto.segStart, e0: auto.e0, dur: g.dur,
      next: stopsForQuestion(g.i, g.k) ? null : auto.tl[auto.idx + 1] || null};   // 問いで止まるなら、次の段階の音は予約しない
    try { go(g.i, g.k, true, true); } finally { autoGo = null; }
    POS.setCause(c0);
  }
  auto.started = true;
  turnTick();
  if (g.audio){
    ensureAudio();
    if (rec && rec.audio !== null) playAudio(g, rec.audio, !!rec.load);
    else auto.atimer = setTimeout(function(){ if (auto) playAudio(g); }, Math.max(0, auto.segStart + Math.max(0, g.lead - auto.e0) / RATE * 1000 - performance.now()));
  }
  scheduleAutoEnd();
}
function scheduleAutoEnd(){
  if (!auto || auto.segStart === undefined) return;
  clearTimeout(auto.timer);
  var g = auto.tl[auto.idx];
  if (!g) return;
  var remaining = Math.max(0, g.dur + DECK.stepExtension(g.i, g.k) - segT()) / RATE;
  auto.timer = setTimeout(function(){
    if (!auto) return;
    // Long extensions may exceed a browser timer's maximum delay.
    if (remaining > 2147483){ scheduleAutoEnd(); return; }
    auto.segStart += Math.max(0, g.dur + DECK.stepExtension(g.i, g.k) - auto.e0) / RATE * 1000;
    // 埋め込み（Player P8）：再生でこの段階を終わりまで流した（飛ばした段階・手で送った段階には送らない）
    if (EMBED) post({egatari: "stepEnded", slideKey: g.slideKey, stepKey: stepKey(slides[g.i], g.k)});
    if (stopsForQuestion(g.i, g.k)){ stopAuto(); setQuestionWait({i: g.i, k: g.k}); return; }
    auto.idx++; runSeg();
  }, Math.min(remaining * 1000, 2147483000));
}
DECK.autoplay = function(on){ if (!started) return; if (on === false || (on === undefined && auto)) stopAuto(true); else startAuto(); };
DECK.playing = function(){ return !!auto; };
// 再生速度を変える：段階の動き（liveRun）と自動再生の時刻を今の所で付け替え、声の速さも替える
function rebaseRate(v){
  var now = performance.now();
  if (CST.clock){ CST.clock.t0 = castClockT(); CST.clock.start = now; }
  if (liveRun){ liveRun.t0 = runT(liveRun); liveRun.start = now; }
  // Sounds scheduled ahead were placed at the old rate: drop them; the next frame schedules them again.
  if (liveRun) soundCancelAhead(liveRun, liveRun.t0);
  if (auto && auto.segStart !== undefined){
    auto.e0 = segT(); auto.segStart = now;
    var g = auto.tl[auto.idx];
    RATE = v;
    if (g && g.audio && auto.playing !== g.key){ clearTimeout(auto.atimer); auto.atimer = setTimeout(function(){ if (auto) playAudio(g); }, Math.max(0, g.lead - auto.e0) / RATE * 1000); }
    scheduleAutoEnd();
  }
  RATE = v;
  if (audioEl) audioEl.playbackRate = v;
}
DECK.rate = function(v){
  if (v === undefined) return RATE;
  v = +v;
  if (!(v > 0) || RATES.indexOf(v) < 0) return RATE;
  if (v !== RATE){ rebaseRate(v); postState(); document.dispatchEvent(new CustomEvent("deck:rate", {detail: {rate: RATE}})); }
  return RATE;
};
function stepRate(d){ var j = RATES.indexOf(RATE); DECK.rate(RATES[Math.max(0, Math.min(RATES.length - 1, (j < 0 ? 1 : j) + d))]); if (DECK.toast) DECK.toast(rateLabel()); }
function rateLabel(){ return (DECK.ja ? "再生速度 " : "Playback speed ") + RATE + "×"; }
DECK.rateLabel = rateLabel;
// 埋め込み（Player P8）：再生の状態と速さが変わるたびに {egatari:"state", playing, rate}
function postState(){ if (EMBED) post({egatari: "state", playing: !!auto, rate: RATE}); }
// 埋め込み（Player P8）：読み込んで命令を受けられるようになったら 1 度だけ {egatari:"ready", version, docId, sourceSha256?, timeline}。
// version は動いているプレーヤーの版（DECK.VERSION）。docId・sourceSha256 は deck-meta から（docId のないふつうの build では null、sourceSha256 は持ち運べる形式だけ）。
// timeline は段階ごとに {slideIndex, slideKey, stepKey, slideTitle, dur}（DECK.timeline と同じ順と長さ）。start() が部品の mount と並べの後、
// 初めの position より前に送る。親がこれを受けて送る命令は後のタスクで届くので、そのときには DECK.ready が立っている
var readySent = false;
function postReady(){
  if (!EMBED || readySent) return;
  readySent = true;
  var m = DECK.META, msg = {egatari: "ready", version: DECK.VERSION, formats: ((FMT && FMT.versions) || ["1.0", "1.1", "1.2"]).slice(), player: (FMT && FMT.playerSpec) || "1.2",
    commands: EMBED_CMDS.slice(), docId: typeof m.docId === "string" ? m.docId : null};
  if (typeof m.sourceSha256 === "string") msg.sourceSha256 = m.sourceSha256;
  // タイムラインを作れなくても起動は止めない（空のタイムラインで知らせる）
  try { msg.timeline = DECK.timeline().map(function(x){
    return {slideIndex: x.i, slideKey: x.slideKey, stepKey: stepKey(slides[x.i], x.k), slideTitle: x.title, dur: x.dur};
  }); } catch (e) { console.warn("deck.js: ready: " + errText(e)); msg.timeline = []; }
  post(msg);
}
// 文書が隠れたら再生を止める（Player P3。一時停止なので、見えてから再生し直せばそこから続く）
document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "hidden" && auto && DECK.mode !== "video") stopAuto(true); });

// ---------------------------------------------------------------- 発表者ビューとの連携（postMessage。file:// でも動く）
var presenter = null, presenterOpened = null;   // presenter：位置を送る相手（hello の送り元）。presenterOpened：この窓が開いた発表者ビュー
// 編集のプレビューか：開発サーバー・編集アプリが入れる server/hints.js が DECK_DEV を立て、親の窓（編集の画面）が発表者ビューとキーを中継する
function editorParent(){ return !!window.DECK_DEV && window.parent !== window && !DECK.view; }
// deck-cmd を受けてよい送り手：この窓が開いた発表者ビューと、編集のプレビューの親の窓だけ（ほかの窓・枠からは動かされない）
function trustedCmd(src){ return !!src && ((presenterOpened && src === presenterOpened) || (editorParent() && src === window.parent)); }
// PositionStore の購読者：位置を知らせるたびに（POS.publish）発表者ビュー・埋め込みの親・deck:pos へ送る
function broadcast(p){
  var cur = p.i, step = p.k;
  var ni = step < slides[cur]._max ? cur : cur + 1, nk = step < slides[cur]._max ? step + 1 : 0;
  var msg = {type: "deck-pos", i: cur, k: step, max: slides[cur]._max, n: slides.length, key: DECK.stepKey(cur, step),
             nextKey: ni < slides.length ? DECK.stepKey(ni, nk) : null, auto: p.playing, cause: p.cause || "control",
             back: p.top ? titleOf(slides[p.top.i]) : null, black: isBlack(), viewer: inputState(),
             bookmarks: DECK.bookmarks(), bm: !!(p.top && p.top.bm)};
  if (presenter && !presenter.closed) presenter.postMessage(msg, "*");
  // 編集のプレビュー（server/hints.js が DECK_DEV を立てた枠）では、中継する親の窓にも送る。ほかの親（埋め込み・知らない枠）には送らない（埋め込みは下の position だけ）
  if (editorParent() && presenter !== window.parent) window.parent.postMessage(msg, "*");
  // 埋め込み（Player P8）：段階が変わるたびに位置を知らせる
  if (EMBED) post({egatari: "position", slideKey: slides[cur]._key, stepKey: stepKey(slides[cur], step), t: p.t, cause: p.cause || "control"});
  document.dispatchEvent(new CustomEvent("deck:pos", {detail: msg}));
}
POS.subscribe(broadcast);
// 発表者ビューに送る（tools.js がペンの色を知らせるのに使う）
DECK.toPresenter = function(msg){ if (presenter && !presenter.closed) presenter.postMessage(msg, "*"); };
function openPresenter(){
  // もう開いていれば閉じる（p で入り切り。発表者ビューから抜けられないとき、本体の窓に戻って p）。
  // 編集アプリのプレビューでは presenter は中継する親の窓（hello の送り元）なので閉じない。下の window.open（frame-shim.js）でアプリに頼み、アプリが入り切りする
  // p で別の画面に出した発表（homeScreen）の間は「発表を終える」：発表者ビューを閉じ、全画面も出る（PowerPoint のスライドショーを終えるのと同じ）
  if (presenter && !presenter.closed && presenter !== window.parent){ var end = !!homeScreen; try { presenter.close(); } catch (e) {} presenter = null; if (end) endShow(); return; }
  // 2 つ目の画面があれば（handoff #143）、本体をそちらで全画面にし、発表者ビューは今の画面に開く。できなければ今までどおり
  if (screensMaybe()){ presentOnScreens(); return; }
  openPresenterWindow("width=1400,height=820");
}
function presenterUrl(){ var u = new URL(location.href); u.searchParams.set("presenter", "1"); u.hash = ""; return u.href; }
function openPresenterWindow(features){
  presenter = presenterOpened = window.open(presenterUrl(), "deck-presenter", features);
  setTimeout(POS.publish, 800);
  return presenter;
}
// ---------------------------------------------------------------- 発表者ビューと 2 つ目の画面（handoff #143。PowerPoint のスライドショーと同じ置き方）
// Window Management API（window.getScreenDetails。Chrome・Edge）で画面の一覧を取り、今の窓のない画面（主でない画面を先に）で本体を
// requestFullscreen({screen}) にし、発表者ビューは今の画面の位置と大きさで開く。初めての 1 回は、ブラウザが「ウィンドウの管理」の許可を聞く。
// 順番：requestFullscreen と window.open はどちらも使う人の操作（p の押下）が要り、どちらもそれを使い切る。Chrome は「別の画面で全画面に
// したあとの窓 1 つ」を同じ操作で開くのを許す（fullscreen companion window：許可と 2 つ以上の画面が条件。全画面が先、窓が後）。
// そこで p では (1) 画面の一覧を待つ（許可済みならすぐ。初めては許可を聞く。待つ間も操作の効き目は数秒残る）(2) 別の画面で全画面
// (3) 覚えた今の画面の位置と大きさで発表者ビューを開く。窓を先に開くと、そこで操作を使い切り、全画面にできない。
// 今までどおり（すぐ window.open）にするとき：API がない（Safari・Firefox）・いちばん上の窓でない（Viewer の枠・編集のプレビュー）・
// screen.isExtended が false（画面が 1 つ、ミラーリング。このときは許可も聞かない）。一覧を待ったあと今までどおりの窓にするとき：
// 許可を断られた・一覧に別の画面がない・全画面を断られた・何かの失敗。どれも投げない
var homeScreen = null;   // 全画面を別の画面に出す前の、今の画面の位置と大きさ（全画面のあとは currentScreen がプロジェクターになる）
function screensApi(){ return typeof window.getScreenDetails === "function" && window.top === window; }
function screensMaybe(){ try { return screensApi() && window.screen.isExtended === true; } catch (e) { return false; } }
function geom(s){ return {left: s.availLeft, top: s.availTop, width: s.availWidth, height: s.availHeight}; }
function featuresFor(g){ return "left=" + Math.round(g.left) + ",top=" + Math.round(g.top) + ",width=" + Math.round(g.width) + ",height=" + Math.round(g.height); }
// 画面の一覧から、本体を出す画面（other）と今の画面（cur）を選ぶ。許可を断られた・別の画面がない・失敗は null
// file:// の許可（handoff #143、作者の実機）：Chrome は file:// のページで許可したことを覚えず、毎回 prompt に戻る。そのまま画面の一覧を
// 取ると、許可を聞いている間に p の効き目が切れ、requestFullscreen({screen}) は成功と返しながら今の画面で全画面になり、窓も開かない。
// そこで file:// では、許可の状態が granted（Chrome の設定のサイトの例外 file:///* を入れたとき）でなければ一覧を取らず、今までどおりの窓にして、
// 設定の仕方を発表者ビューに 1 度だけ出す（noFileGrant）。granted なら http(s) と同じ
var fileHint = 0;   // 0：出していない、1：次に開く発表者ビューに出す、2：出した（このページを開いている間は、もう出さない）
function pickScreens(){
  var perm, file = location.protocol === "file:";
  try { perm = navigator.permissions && navigator.permissions.query ? navigator.permissions.query({name: "window-management"}).then(function(s){ return s.state; }, function(){ return "prompt"; }) : Promise.resolve("prompt"); }
  catch (e) { perm = Promise.resolve("prompt"); }
  return perm.then(function(state){
    if (state === "denied" && !file) return null;
    if (file && state !== "granted"){ if (!fileHint) fileHint = 1; return null; }
    return window.getScreenDetails().then(function(d){
      var list = (d && d.screens) || [], cur = d && d.currentScreen;
      if (list.length < 2 || !cur) return null;
      var other = list.filter(function(s){ return s !== cur && !s.isPrimary; })[0] || list.filter(function(s){ return s !== cur; })[0];
      return other ? {other: other, cur: cur} : null;
    });
  }).catch(function(){ return null; });
}
function fsOnScreen(scr){
  var d = document.documentElement;
  if (typeof d.requestFullscreen !== "function" || !DECK.canFullscreen()) return Promise.reject(new Error("no fullscreen"));
  try { return Promise.resolve(d.requestFullscreen({screen: scr})); } catch (e) { return Promise.reject(e); }
}
function openFailed(){ if (DECK.toast) DECK.toast(L10N("発表者ビューを開けませんでした。もう一度 p を押してください", "Could not open the presenter view. Press p again")); }
function presentOnScreens(){
  // もう本体を別の画面で全画面にしてあれば（窓を開けなかった・窓だけ閉じた）、窓だけを覚えた画面に開く（この p の操作で開ける）
  if (homeScreen && fsOn()){ if (!openPresenterWindow(featuresFor(homeScreen))) openFailed(); return; }
  pickScreens().then(function(p){
    if (!p){ if (!openPresenterWindow("width=1400,height=820")) openFailed(); return; }
    var home = geom(p.cur);
    return fsOnScreen(p.other).then(function(){
      homeScreen = home;
      if (!openPresenterWindow(featuresFor(home))) openFailed();
    }, function(){
      if (!openPresenterWindow("width=1400,height=820")) openFailed();
    });
  }).catch(function(e){ console.warn("deck.js: presenter screens: " + errText(e)); });
}
// 発表者ビューの「スライドを 2 つ目の画面に出す」（presenter.js）：ボタンの押下を、全画面の委任（postMessage の delegate: "fullscreen"）として
// 受け、p と同じ置き方にする。発表者ビューの窓は開いたまま。今の画面の位置と大きさを返し、発表者ビューが自分をそこへ動かす
function screenFromPresenter(src){
  var answer = function(m){ try { src.postMessage(Object.assign({type: "deck-screen"}, m), "*"); } catch (e) { /* closed */ } };
  if (!screensApi()){ answer({ok: false}); return; }
  pickScreens().then(function(p){
    if (!p){ answer({ok: false}); return; }
    var home = geom(p.cur);
    return fsOnScreen(p.other).then(function(){ homeScreen = home; answer({ok: true, place: home}); screenState(); }, function(){ answer({ok: false}); });
  }).catch(function(){ answer({ok: false}); });
}
// 発表者ビューに今の置き方を知らせる：end（別の画面に出した発表の間。発表者ビューの p は「発表を終える」）、fileHint（file:// の設定の案内を出す）
function screenState(){
  if (!presenter || presenter.closed || presenter === window.parent) return;
  var m = {type: "deck-screen-state", end: !!homeScreen};
  if (fileHint === 1){ m.fileHint = true; fileHint = 2; }
  try { presenter.postMessage(m, "*"); } catch (e) { /* closed */ }
}
document.addEventListener("deck:presenter", screenState);
// 発表を終える（別の画面に出した発表の間の p：本体の p と、発表者ビューの p の deck-cmd "end"）：全画面を出る。Chrome は全画面の前の窓の位置
// （元の画面）に戻す。発表者ビューの × で閉じたときは呼ばない（発表中に誤って閉じても投影は続く）
function endShow(){
  homeScreen = null;
  if (fsOn()){ kbLock(false); fsExit(); }
}
// 全画面を出たら（f・外から）、覚えた画面は忘れる（次の p はまた画面の一覧から選ぶ）
document.addEventListener("fullscreenchange", function(){ if (!fsOn() && homeScreen){ homeScreen = null; screenState(); } });
window.addEventListener("message", function(e){
  var m = e.data || {};
  // 発表者ビュー自身（スライドを持たない）や起動前の窓に届いた命令は無視する
  if (!DECK.ready) return;
  if (m.type === "deck-cmd"){
    if (!trustedCmd(e.source)) return;   // 知らない窓・枠からの命令は受けない
    // A presenter step key is a gesture too; resume may still be blocked by the browser.
    if (["next", "prev", "auto", "key", "jump"].indexOf(m.cmd) >= 0) soundGesture();
    // 発表者ビューで手で送ったら、自動再生は止める（本体のキー操作と同じ）
    // 暗転の間の「次」「前」（発表者ビューの矢印・PageUp/PageDown・Space）は、本体のキーと同じく暗転を終えるだけで送らない
    if ((m.cmd === "next" || m.cmd === "prev") && isBlack()) setBlack(false);
    else if (m.cmd === "next"){ stopAuto(); next(); } else if (m.cmd === "prev"){ stopAuto(); prev(); }
    else if (m.cmd === "goto"){ POS.setCause("seek"); go(m.i, m.k, !!m.animate); POS.setCause(null); }
    else if (m.cmd === "link" && typeof m.frag === "string") DECK.follow(m.frag);   // 発表者ビューの中の画面で押したリンク
    // 発表者ビューのスライド一覧・番号＋Enter（handoff #200）：本体だけをそのスライドの初めへ。リンクと同じ流れ（followLink）で「戻る」の跡を積むので、
    // 質疑で飛んだ後も 戻る（発表者ビューのボタン・Backspace）で元の位置へ帰れる。今のスライド・範囲の外は動かない（位置を知らせ直すだけ）
    else if (m.cmd === "jump"){
      var ji = m.i;
      if (typeof ji === "number" && ji === Math.floor(ji) && ji >= 0 && ji < slides.length && ji !== POS.i) followLink({i: ji, k: 0});
      else POS.publish();
    }
    else if (m.cmd === "back") back();
    else if (m.cmd === "bookmark"){ if (m.next) bookmarkNext(); else if (typeof m.n === "number") bookmarkGo(m.n); }   // 発表者ビューのしおりのボタンと q
    else if (m.cmd === "blackout"){ if (!EDIT) setBlack(!isBlack()); else e.source.postMessage({type: "deck-black", on: false}, "*"); }   // 発表者ビューの b（編集中は入らない）
    else if (m.cmd === "auto"){ if (!EDIT) DECK.autoplay(); else POS.publish(); }   // 編集中は始めない（発表者ビューのボタンは今の状態に戻す）
    // 編集の画面から送られたキー：編集のプレビュー（server/hints.js が DECK_DEV を立てる）で、親の窓から届いたものだけ。ほかの送り手（自分・子の枠・別の窓）は無視する
    else if (m.cmd === "key" && typeof m.key === "string"){ if (window.DECK_DEV && window.parent !== window && e.source === window.parent) forwardedKey(m.key); }
    else if (m.cmd === "input") applyInput(m.input);
    else if (m.cmd === "screen") screenFromPresenter(e.source);
    else if (m.cmd === "end"){ if (homeScreen){ try { if (presenter && !presenter.closed) presenter.close(); } catch (x) {} presenter = null; endShow(); } }   // 発表者ビューの p（発表を終える）   // 発表者ビューの「スライドを 2 つ目の画面に出す」
    else if (m.cmd === "hello"){ presenter = e.source; POS.publish(); document.dispatchEvent(new CustomEvent("deck:presenter", {detail: {source: e.source}})); }
  } else if (m.type === "deck-goto" && DECK.view && slides.length && e.source === window.parent){   // 発表者ビューの中の画面：発表者ビュー（親）からだけ
    var newEntry = m.viewer && m.viewer.entry !== mirrorEntry;
    if (newEntry || m.i !== POS.i || m.k !== POS.k) go(m.i, m.k, !!m.animate, !newEntry && m.i === POS.i);
    if (m.viewer) mirrorInput(m.viewer);
    if (m.ack) e.source.postMessage({type: "deck-shown", i: POS.i}, "*");   // 発表者ビューの一覧が枠を見せてよいと知る（presenter.js の ovGoto）
    // 同じスライドの中の送りは跳ばない（ctx.entered。本体の位置についていくだけ）
  } else if (m.type === "deck-input-state" && DECK.view === "follow" && e.source === window.parent){
    mirrorInput(m.viewer);
  } else if (EMBED && e.source === window.parent && m.egatari === "links"){
    // 親がリンクで動くのを止める・許す（format spec §9.1A。止めている間は linkRefused を送る）
    if (typeof m.follow !== "boolean"){ post({egatari: "error", id: m.id, code: "links", message: "follow must be true or false"}); return; }
    LINKS.follow = m.follow;
    post({egatari: "links", id: m.id, follow: LINKS.follow});
  } else if (EMBED && e.source === window.parent && m.egatari === "seek"){
    // 位置へ（Player P8）：{egatari:"seek", id?, slide, step, t}。当てたら position の後に {egatari:"seeked", id?, slideKey, stepKey, t}
    var sp = resolveSeek(m);
    if (sp.error){ post({egatari: "error", id: m.id, code: "seek", message: sp.error}); return; }
    var st = seekTo(sp.i, sp.k, sp.t);
    post({egatari: "seeked", id: m.id, slideKey: slides[sp.i]._key, stepKey: stepKey(slides[sp.i], sp.k), t: st});
  } else if (EMBED && e.source === window.parent && m.egatari === "preview"){
    // 先のステップを薄く見せる（Player P1・P8）：{egatari:"preview", id?, on}。l と同じ入り切り。同じ形で答える
    if (typeof m.on !== "boolean"){ post({egatari: "error", id: m.id, code: "preview", message: "on must be true or false"}); return; }
    if (DECK.mode === "video"){ post({egatari: "error", id: m.id, code: "preview", message: "no preview in video mode"}); return; }
    if (previewOn() !== m.on) DECK.togglePreview();
    post({egatari: "preview", id: m.id, on: previewOn()});
  } else if (EMBED && e.source === window.parent && m.egatari === "controls"){
    // プレーヤー自身の操作（帯・取っ手・出し方の 1 行・窓の再生と表示のボタン）を隠す・出す（Player P8。?controls=0 と同じもの）。同じ形で答える
    if (typeof m.visible !== "boolean"){ post({egatari: "error", id: m.id, code: "controls", message: "visible must be true or false"}); return; }
    setControls(m.visible);
    post({egatari: "controls", id: m.id, visible: m.visible});
  } else if (EMBED && e.source === window.parent && m.egatari === "prefs"){
    // 見る人の設定をホストから（Player P5・P8）：{egatari:"prefs", id?, prefs}。当てたら同じ形で今の値を答える
    if (!m.prefs || typeof m.prefs !== "object" || Array.isArray(m.prefs)){ post({egatari: "error", id: m.id, code: "prefs", message: "prefs must be an object"}); return; }
    applyPrefs(m.prefs);
    post({egatari: "prefs", id: m.id, prefs: prefsNow()});
  } else if (EMBED && e.source === window.parent && m.egatari === "snapshot"){
    // 位置の画像（Player P8 では OPTIONAL）：このプレーヤーは作らない
    post({egatari: "error", id: m.id, code: "unsupported", message: "snapshot is not supported by this player"});
  } else if (EMBED && e.source === window.parent && typeof m.egatari === "string" && EMBED_CMDS.indexOf(m.egatari) < 0){
    // 知らない命令（Player P8 の turn は知らせで、命令ではない）
    post({egatari: "error", id: m.id, code: "unsupported", message: "unknown command: " + m.egatari.slice(0, 40)});
  } else if (EMBED && e.source === window.parent && (m.egatari === "play" || m.egatari === "pause")){
    // 再生・一時停止（Player P8）。声を始められなければ playBlocked（playAudio）
    if (m.egatari === "play"){ if (!auto && !EDIT) startAuto(); } else if (auto) stopAuto(true);
  } else if (EMBED && e.source === window.parent && m.egatari === "mode"){
    // 表示のモード（Player P8）：learn は talk と読む（P1）。今のモードなら同じ形で答える。読み込んだ後にモードを替えることはしない（?mode= で読み込み直す）
    var want = normMode(m.mode), now = ctxMode();
    if (want === now) post({egatari: "mode", id: m.id, mode: now});
    else post({egatari: "error", id: m.id, code: "mode", message: want === "talk" || want === "video" ? "the mode is chosen when the file loads (?mode=)" : "unknown mode"});
  } else if (EMBED && e.source === window.parent && m.egatari === "rate"){
    var rv = DECK.rate(m.value);
    if (rv !== +m.value) post({egatari: "error", id: m.id, code: "rate", message: "unsupported rate"});
  }
});

// 埋め込みの命令（Player P8）。layout は kit/panes.js が受ける。ほかの名前には error（unsupported）で答える
var EMBED_CMDS = ["seek", "play", "pause", "rate", "mode", "layout", "preview", "controls", "prefs", "snapshot", "links"];
// 見る人の設定（Player P5・P8 prefs）：layout・textSize・textBackground は kit/panes.js（DECK.panes.prefs / applyPrefs）、captions・captionSize はここ。
// 値：layout "slides"|"flow"|"split"、textSize は本の窓の字の倍率（持つ段の一番近いもの）、textBackground "white"|"sepia"|"black"、captions true|false、captionSize "s"|"m"|"l"
// （egatari-spec 3d3cdde、Player P8 の表の下の段落）。知らない名前も、知らない値の名前も無視する。見る人が自分で変えたときだけ {egatari:"prefs", prefs} を送る（ホストの命令で変えたときは送らない。同じ値は 2 度送らない）
var prefsQuiet = 0, prefsSent = "";
function prefsNow(){
  var p = {};
  if (DECK.panes && DECK.panes.prefs) { var q = DECK.panes.prefs(); for (var x in q) p[x] = q[x]; }
  if (CAP_LIVE){ p.captions = !!CAP.on; p.captionSize = CAP.size || "m"; }
  if (CAST_HAS_FORM) p.characters = !!CAST_ON;   // 拡張 cast（Player P8 prefs の characters）
  return p;
}
function postPrefs(){
  if (!EMBED || !DECK.ready || prefsQuiet) return;
  var p = prefsNow(), j = JSON.stringify(p);
  if (j === prefsSent) return;
  prefsSent = j;
  post({egatari: "prefs", prefs: p});
}
DECK.prefsChanged = postPrefs;
document.addEventListener("deck:captions", postPrefs);
document.addEventListener("deck:characters", postPrefs);
function applyPrefs(p){
  prefsQuiet++;
  try {
    if (DECK.panes && DECK.panes.applyPrefs) DECK.panes.applyPrefs(p);
    if (CAP_LIVE && typeof p.captionSize === "string" && Object.prototype.hasOwnProperty.call(CAP_SIZES, p.captionSize)){
      if (CAP.on) capSize(p.captionSize);
      else { CAP.size = p.captionSize; try { localStorage.setItem("deck-capsize", CAP.size); } catch (e) {} capApplySize(); }
    }
    if (CAP_LIVE && typeof p.captions === "boolean" && p.captions !== CAP.on) setCaptions(p.captions);
    if (CAST_HAS_FORM && typeof p.characters === "boolean" && p.characters !== CAST_ON) setCharacters(p.characters);
  } finally { prefsQuiet--; }
  prefsSent = JSON.stringify(prefsNow());
}
// seek の slide（スライドの鍵か 0 からの番号）・step（段階の鍵。数字でもよい。なければ 0）・t（秒。null・なしは ∞）を {i, k, t} に。読めなければ {error}
function resolveSeek(m){
  var i = typeof m.slide === "string" ? slideIndexOf(m.slide) : typeof m.slide === "number" && Math.floor(m.slide) === m.slide && m.slide >= 0 && m.slide < slides.length ? m.slide : -2;
  if (i === -2) return {error: "slide must be a slideKey or an index from 0 to " + (slides.length - 1)};
  if (i < 0) return {error: "unknown slide"};
  var sk = m.step == null ? "0" : typeof m.step === "string" ? m.step : typeof m.step === "number" && Math.floor(m.step) === m.step ? String(m.step) : null;
  if (sk === null) return {error: "step must be a stepKey"};
  var k = stepIndexOf(slides[i], sk);
  if (typeof k === "string") return {error: k};
  if (!(m.t == null || (typeof m.t === "number" && isFinite(m.t) && m.t >= 0))) return {error: "t must be seconds (0 or more) or null"};
  return {i: i, k: k, t: m.t == null ? null : m.t};
}
// (i, k, t) へ（t null は最終状態）。再生の状態は保つ：再生中なら t から（t null なら段階の初めから。帯の跳ぶと同じ）続ける。当てた t を返す
function seekTo(i, k, t){
  var was = !!auto;
  if (was) stopAuto();
  POS.setCause("seek");
  try {
    if (!was || t === null){ seekAt = t === null ? null : {i: i, k: k, t: t}; go(i, k, false); }
    else {
      // 段階の動きを t から実時間で流す（自動再生と同じ autoGo の入口。e0 = t）
      var g = DECK.timeline().find(function(x){ return x.i === i && x.k === k; });
      seekAt = {i: i, k: k, t: t};
      autoGo = {i: i, k: k, start: performance.now(), e0: t, dur: g ? g.dur : 0, next: null};
      try { go(i, k, true); } finally { autoGo = null; }
      // 一時停止から続けるのと同じ道で再生を始める：段階の中の時刻 t、声は lead を過ぎていればその所から
      if (g) paused = {key: g.key, e: t, audio: g.audio && t >= g.lead ? (g.audioOffset || 0) + t - g.lead : null, load: true};
    }
  } finally { seekAt = null; POS.setCause(null); }
  if (was) startAuto(true);
  syncBack();
  return was && t === null ? 0 : t;
}
function setControls(on){
  document.documentElement.classList.toggle("deck-nocontrols", !on);
  document.dispatchEvent(new CustomEvent("deck:controls", {detail: {visible: on}}));
}
// ---------------------------------------------------------------- スライドへのリンク（format spec §9.1A。docs/contract.md §9）
// <a href="#<スライドの id>"> はそのスライドの段階 0、<a href="#<id>:<段階の鍵>"> はその段階（段階の鍵は 0・1・… か concl）。
// 段階の鍵は最後の : で切る（旧来の鍵は : を含みうる）。数字だけの #N（1 から）はこれまでどおりスライドの番号。
// 同じ書き方の URL の # は開いたときの位置。リンクを押すと：自動再生していなければその段階の最終状態へ、自動再生中ならそこから
// 再生を続ける。直前のリンクの前の位置へ「戻る」（Backspace・Alt+←・左上の戻るボタン・ブラウザの戻る）。
// 上の窓（top-level）は動かさない：リンクは文書の中で動き、ほかのファイルへのリンク（other.ega.html#…）だけがふつうに開く。
// 埋め込み（?embed=1、親の窓あり）では位置の知らせ {egatari:"position", …, cause:"link"} を送り、親が ?links=0 か
// {egatari:"links", follow:false} で止めていれば動かずに {egatari:"linkRefused", slideKey, stepKey} を送る
var TOP = window.parent === window && !DECK.view;
var EMBED = !TOP && !DECK.view && Q.get("embed") === "1";
var LINKS = {follow: !(EMBED && /^(0|false|no|off)$/i.test(Q.get("links") || "")), seen: Object.create(null), btn: null};   // 戻るの跡は POS（PositionStore）
function slideIndexOf(key){
  for (var j = 0; j < slides.length; j++) if (slides[j].id === key) return j;
  for (j = 0; j < slides.length; j++) if (slides[j]._key === key) return j;
  return -1;
}
// 位置の書き方（# の後ろ）を {i, k} にする。読めなければ {error}（品質チェックも使う）
function resolveFragment(f){
  f = String(f == null ? "" : f).replace(/^#/, "");
  if (!f) return {error: "empty"};
  try { f = decodeURIComponent(f); } catch (e) {}
  if (/^[0-9]+$/.test(f)){
    var n = +f;
    return n >= 1 && n <= slides.length ? {i: n - 1, k: 0, legacy: true} : {error: "slide number out of range", slide: f};
  }
  var i = slideIndexOf(f), sk = null;
  if (i < 0){ var p = f.lastIndexOf(":"); if (p > 0){ i = slideIndexOf(f.slice(0, p)); if (i >= 0) sk = f.slice(p + 1); } }
  if (i < 0) return {error: "unknown slide", slide: f.lastIndexOf(":") > 0 ? f.slice(0, f.lastIndexOf(":")) : f};
  var s = slides[i], out = {i: i, k: 0, key: s._key, id: s.id || null};
  if (sk === null) return out;
  var k = stepIndexOf(s, sk);
  if (typeof k === "string") return k === "step out of range" ? {error: k, slide: s._key, step: sk, i: i, max: s._cstep >= 0 ? s._cstep - 1 : s._max} : {error: k, slide: s._key, step: sk, i: i};
  out.k = k;
  return out;
}
// 段階の鍵（0・1・… か concl）を段階の番号に。読めなければわけの文字列
function stepIndexOf(s, sk){
  if (sk === "concl") return s._cstep < 0 ? "no concl step" : s._cstep;
  if (!/^(0|[1-9][0-9]{0,2})$/.test(sk)) return "not a step key";
  var k = +sk;
  // 結論の段階の鍵は concl（数字では指さない）
  if (k > s._max || k === s._cstep) return "step out of range";
  return k;
}
DECK.resolveFragment = resolveFragment;
// 読める層に写すパーツの中身（format spec §2.1 Readable content of components、backlog #216）：スライドを最後の状態にして、パーツ（m-*）の中の
// 印の付いた要素（いちばん外のものだけ、並びの順）を、使ってよい要素（RD_TAGS）と属性（colspan・rowspan・lang）だけの HTML の字にする。
// ほかの要素はその字に置き換える。{スライドの鍵: [HTML の字…]}（印のないスライドは入れない）。見えている画面は変えない（DECK.aside）。
// 1 ファイルへの書き出し（kit/core/portable.mjs）が、コマンド版はヘッドレスのブラウザ（kit/readable-parts.mjs）、編集アプリはプレビューで呼ぶ。
// 印の名前は分けて書く：再生器の字に印の名前がそのまま入ると、書き出しが「印がありそう」と見てブラウザを起動してしまう
var RD_ATTR = "data-" + "readable", RD_TAGS = {pre: 1, code: 1, table: 1, thead: 1, tbody: 1, tr: 1, th: 1, td: 1, caption: 1, ol: 1, ul: 1, li: 1, p: 1, span: 1};
function rdEsc(t, attr){ t = String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"); return attr ? t.replace(/"/g, "&quot;") : t; }
function rdHtml(n){
  if (n.nodeType === 3) return rdEsc(n.nodeValue);
  if (n.nodeType !== 1) return "";
  var tag = n.localName;
  if (!RD_TAGS[tag]) return rdEsc(n.textContent || "");
  var a = "";
  ["colspan", "rowspan", "lang"].forEach(function(k){ if (n.hasAttribute(k)) a += " " + k + '="' + rdEsc(n.getAttribute(k), true) + '"'; });
  var inner = "";
  for (var c = n.firstChild; c; c = c.nextSibling) inner += rdHtml(c);
  return "<" + tag + a + ">" + inner + "</" + tag + ">";
}
DECK.readableParts = function(){
  var out = {};
  DECK.aside(function(){
    slides.forEach(function(s, i){
      seek(i, s._max, Infinity);
      var got = [];
      [].forEach.call(s.querySelectorAll("[" + RD_ATTR + "]"), function(e){
        for (var p = e.parentElement, inPart = false; p && p !== s; p = p.parentElement){
          if (p.hasAttribute(RD_ATTR)) return;   // 印の中の印は外のものに含まれる
          if (/^m-/.test(p.localName)) inPart = true;
        }
        if (inPart) got.push(rdHtml(e));
      });
      if (got.length) out[s._key] = got;
    });
  });
  return out;
};
// 位置の書き方（id があれば <id>[:<段階の鍵>]。id のない旧来のスライドは段階 0 なら <番号>、ほかは <鍵>:<段階の鍵>）
function fragmentOf(i, k){
  var s = slides[i];
  if (!s.id) return k ? s._key + ":" + stepKey(s, k) : String(i + 1);
  return k ? s.id + ":" + stepKey(s, k) : s.id;
}
DECK.fragment = fragmentOf;
// 同じ文書の中を指すリンクなら # の後ろ、ほかのファイルなら null
function inDocFragment(a){
  var h = a.getAttribute("href");
  if (h == null) return null;
  if (h.charAt(0) === "#") return h.slice(1);
  try {
    var u = new URL(h, location.href), here = new URL(location.href);
    if (u.hash && u.origin === here.origin && u.pathname === here.pathname && u.search === here.search) return u.hash.slice(1);
  } catch (e) {}
  return null;
}
DECK.linkFragment = inDocFragment;
function post(msg){ try { window.parent.postMessage(msg, "*"); } catch (e) {} }
// 見たスライド（m-menu の「見た」の印。セッションの中だけ、保存しない）
DECK.visited = function(i){ return typeof i === "number" ? !!LINKS.seen[i] : !!LINKS.seen[slideIndexOf(String(i))]; };
// リンクで (i, k) へ。opts = {el, keyboard}
function followLink(pos, opts){
  opts = opts || {};
  if (DECK.view){ post({type: "deck-link", frag: fragmentOf(pos.i, pos.k)}); return false; }   // 発表者ビューの中の画面：本体に任せる
  var target = {slideKey: slides[pos.i]._key, stepKey: stepKey(slides[pos.i], pos.k)};
  if (!LINKS.follow){ post(Object.assign({egatari: "linkRefused"}, target)); return false; }
  var depth = POS.push({i: POS.i, k: POS.k, el: opts.keyboard ? opts.el : null, bm: !!opts.bm});
  if (TOP) try { history.pushState({egatariLink: depth, to: {i: pos.i, k: pos.k}}, "", "#" + fragmentOf(pos.i, pos.k)); } catch (e) {}
  moveTo(pos.i, pos.k, "link");
  return true;
}
// 再生の状態を保ったまま (i, k) へ：自動再生中なら段階の初めから続け、そうでなければ最終状態
function moveTo(i, k, cause){
  var playing = POS.playing;
  POS.setCause(cause);
  if (playing){ stopAuto(); go(i, k, false); startAuto(); }
  else go(i, k, false);
  POS.setCause(null);
  syncBack();
}
function back(){
  if (!POS.depth) return false;
  // 上の窓では履歴で戻る（ブラウザの戻ると同じ。popstate で動く）
  if (TOP && history.state && history.state.egatariLink === POS.depth){ history.back(); return true; }
  backTo(POS.depth - 1);
  return true;
}
function backTo(depth){
  var e = null;
  while (POS.depth > depth) e = POS.pop();
  if (!e) return;
  moveTo(e.i, e.k, "link");
  if (e.el && e.el.isConnected) try { e.el.focus({preventScroll: true}); } catch (err) {}
}
DECK.back = function(){ return started ? back() : false; };
DECK.links = function(){ return {depth: POS.depth, follow: LINKS.follow, back: POS.depth ? Object.assign({}, POS.top(), {el: undefined}) : null}; };
DECK.follow = function(frag){ if (!started) return false; var r = resolveFragment(frag); if (r.error){ console.warn("deck.js: link #" + frag + ": " + r.error); return false; } return followLink(r); };
window.addEventListener("popstate", function(e){
  if (!DECK.ready) return;
  var st = e.state || {}, d = typeof st.egatariLink === "number" ? st.egatariLink : 0;
  if (d < POS.depth) backTo(d);
  else if (d > POS.depth && (st.at || st.to) && slides[(st.at || st.to).i]){   // 進む：もう一度そのリンクをたどり、その先で最後にいた位置へ
    var at = st.at || st.to;
    POS.push({i: POS.i, k: POS.k, el: null});
    moveTo(at.i, at.k, "link");
  }
});
// ---------------------------------------------------------------- しおり（format spec §8.0 Bookmarks、Player P4.3）
// data-bookmark="名前" の付いたスライド（section.slide）へ、操作の帯・発表者ビューのボタンと q で飛ぶ。飛ぶ先はそのスライドの最終状態
// （#<id>:concl のリンクと同じ。結論の行のないスライドは最後のステップ）。飛ぶのはリンクと同じ流れ（followLink）で、「戻る」の跡に bm の印を付ける。
// 跡のいちばん上が bm の間は「しおりで来ている」：続けて飛んでも（ボタン・q）跡を積まず、「元の位置に戻る」（back）はしおりを使い始める前の位置へ。
// q は今の位置より後の次のしおりへ。最後のしおりより後で押すと、しおりで来ていれば元の位置へ戻り、そうでなければ最初のしおりへ。
// 動画（?mode=video）・発表者ビューの中の画面では使わない（ボタンも作らない。印刷では帯ごと隠れる）
var BM = null;
function bookmarkList(){
  if (BM) return BM;
  BM = [];
  slides.forEach(function(s, i){ var n = (s.getAttribute("data-bookmark") || "").replace(/\s+/g, " ").trim(); if (n) BM.push({i: i, name: n}); });
  return BM;
}
function bmAllowed(){ return started && DECK.mode !== "video" && !DECK.view && !videoViewer(); }
function bmPos(b){ var s = slides[b.i]; return {i: b.i, k: s._cstep >= 0 ? s._cstep : s._max}; }
function bmOn(){ var t = POS.top(); return !!(t && t.bm); }
function bookmarkGo(n){
  var b = bmAllowed() ? bookmarkList()[n] : null;
  if (!b) return false;
  var p = bmPos(b);
  if (!bmOn()) return followLink(p, {bm: true});
  // しおりで来ている：跡は積まない（戻る先は元の位置のまま）。上の窓の履歴は今の項目の行き先だけを書き換える
  if (TOP && history.state && history.state.egatariLink === POS.depth) try { history.replaceState({egatariLink: POS.depth, to: {i: p.i, k: p.k}}, "", "#" + fragmentOf(p.i, p.k)); } catch (e) {}
  moveTo(p.i, p.k, "link");
  return true;
}
function bookmarkNext(){
  var L = bmAllowed() ? bookmarkList() : [];
  if (!L.length) return false;
  for (var n = 0; n < L.length; n++){ var p = bmPos(L[n]); if (p.i > POS.i || (p.i === POS.i && p.k > POS.k)) return bookmarkGo(n); }
  if (bmOn()) return back();   // 最後のしおりの後：元の位置へ
  return bookmarkGo(0);
}
DECK.bookmarks = function(){ return bmAllowed() ? bookmarkList().map(function(b){ return {i: b.i, name: b.name}; }) : []; };
DECK.bookmark = function(n){ return bookmarkGo(n); };
DECK.nextBookmark = function(){ return bookmarkNext(); };
DECK.bookmarkActive = function(){ return bmAllowed() && bmOn(); };
DECK.bookmarkBack = function(){ return bmAllowed() && bmOn() ? back() : false; };

// ---------------------------------------------------------------- 授業の外へ出るリンク（format spec §11。決まりは kit/core/link-policy.mjs の LinkPolicy）
// 外へ出るときは、行き先の host と全体を見せて確かめる（https: の普通のリンクは、同じ閲覧のあいだ同じ host に一度同意すれば再び聞かない）。
// 見える字が別の host を名指す・https: でない・ダウンロード・userinfo・punycode の host は、毎回確かめる。http(s)・mailto・tel 以外は開かない。
// 開くのは新しい閲覧文脈（noopener・noreferrer）。授業の窓そのものは移らない。動画・発表者ビューの中の画面・編集のプレビューでは開かない
var EXT = {hosts: new Set(), dlg: null};
var EXT_LP = DECK.LinkPolicy();
function extText(a){ return (a.textContent || "") + " " + (a.getAttribute("aria-label") || a.getAttribute("alt") || ""); }
function extOpen(url){ try { window.open(url, "_blank", EXT_LP.OPEN_FEATURES); } catch (e) {} }
function extClose(el){
  var d = EXT.dlg; if (!d) return;
  EXT.dlg = null;
  if (d.parentNode) d.parentNode.removeChild(d);
  var st = document.getElementById("stage"); if (st) st.inert = d._stageWasInert === true;
  var f = d._from;
  if (f && f.isConnected && f.focus) try { f.focus({preventScroll: true}); } catch (e) {}
}
// 確認の箱。opts = {title, host, url, notes: [文], open: 開く処理 | null（なければ「閉じる」だけ）, from: 戻すフォーカス}
function extDialog(opts){
  extClose();
  var d = document.createElement("div"); d.id = "deck-extlink"; d.setAttribute("role", "alertdialog"); d.setAttribute("aria-modal", "true");
  var box = document.createElement("div"); box.className = "box"; d.appendChild(box);
  box.tabIndex = -1;   // 箱の字（ボタンでない所）を押しても、フォーカスは箱の中に残る（body に落ちると Esc・Tab が箱に届かない）
  function add(tag, cls, text){ var e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; box.appendChild(e); return e; }
  var h = add("h2", "t", opts.title); h.id = "deck-extlink-t"; d.setAttribute("aria-labelledby", h.id);
  if (opts.host) add("p", "host", opts.host);
  if (opts.url) add("p", "url", opts.url);
  var nid = "deck-extlink-n";
  if (opts.notes.length){ var ul = document.createElement("ul"); ul.id = nid; opts.notes.forEach(function(n){ var li = document.createElement("li"); li.textContent = n; ul.appendChild(li); }); box.appendChild(ul); d.setAttribute("aria-describedby", nid); }
  var row = document.createElement("div"); row.className = "row"; box.appendChild(row);
  function btn(label, cls, fn){ var b = document.createElement("button"); b.type = "button"; b.className = cls; b.textContent = label; b.addEventListener("click", function(ev){ ev.preventDefault(); fn(); }); row.appendChild(b); return b; }
  var first = btn(opts.open ? L10N("やめる", "Cancel") : L10N("閉じる", "Close"), "cancel", function(){ extClose(); });
  if (opts.open) btn(L10N("開く（新しいタブ）", "Open (new tab)"), "go", function(){ var f = opts.open; extClose(); f(); });
  d._from = opts.from || null;
  var st = document.getElementById("stage"); d._stageWasInert = !!(st && st.inert); if (st) st.inert = true;
  // 箱の中のキー・ポインターは授業に届かせない（スライドは進まない）。Tab と Esc は文書の capture で受ける（下。フォーカスがどこにあっても効く）
  ["keydown", "keyup", "keypress", "pointerdown", "pointerup", "mousedown", "mouseup", "click", "dblclick", "touchstart", "touchend", "wheel", "contextmenu"].forEach(function(n){ d.addEventListener(n, function(ev){ ev.stopPropagation(); }); });
  d.addEventListener("click", function(ev){ if (ev.target === d) extClose(); });   // 外側を押すと「やめる」（開くことにはならない）
  document.body.appendChild(d);
  EXT.dlg = d;
  first.focus();   // 既定の焦点は「やめる」（Enter や Space の押しすぎで開かない）
}
// 箱を開いている間の Esc（やめる）と Tab（箱のボタンの中で回す）：文書の capture で受ける。フォーカスが箱の外（body など）に落ちていても効く
document.addEventListener("keydown", function(ev){
  var d = EXT.dlg;
  if (!d || ev.metaKey || ev.ctrlKey || ev.altKey) return;
  if (ev.key === "Escape"){ ev.preventDefault(); ev.stopImmediatePropagation(); extClose(); return; }
  if (ev.key !== "Tab") return;
  var bs = d.querySelectorAll("button"), a0 = bs[0], z = bs[bs.length - 1], a = document.activeElement;
  if (!a0) return;
  ev.stopImmediatePropagation();
  if (!d.contains(a) || a === d.querySelector(".box")){ ev.preventDefault(); (ev.shiftKey ? z : a0).focus(); }
  else if (ev.shiftKey && a === a0){ ev.preventDefault(); z.focus(); }
  else if (!ev.shiftKey && a === z){ ev.preventDefault(); a0.focus(); }
}, true);
var EXT_WHY = {
  mismatch: ["リンクの字が、行き先と別のサイトを名指しています", "The link text names a different site than where it goes"],
  insecure: ["https: ではない行き先です（通信が守られません）", "The destination is not https: (the connection is not protected)"],
  local: ["このファイルの隣のファイルを開きます", "Opens a file next to this one on this computer"],
  download: ["ファイルをダウンロードします", "It downloads a file"],
  userinfo: ["行き先のアドレスに、ユーザー名やパスワードの形の部分があります", "The address contains a user name or password part"],
  punycode: ["サイト名に、見た目の似た別の文字が使われているかもしれません", "The site name may use look-alike characters"]
};
function extLink(a){
  if (DECK.mode === "video" || DECK.view) return;   // 動画・発表者ビューの中の画面：開かない
  var d = EXT_LP.decide({href: a.getAttribute("href"), text: extText(a), download: a.hasAttribute("download")}, {base: location.href, hosts: EXT.hosts});
  var from = a;
  if (d.verdict === "refuse"){
    extDialog({title: L10N("このリンクは開けません", "This link cannot be opened"), host: "", url: String(a.getAttribute("href") || "").slice(0, 300),
      notes: [d.reason === "scheme" ? L10N("http(s)・mailto・tel 以外のリンクは開きません", "Only http(s), mailto and tel links are opened") : L10N("アドレスとして読めません", "It is not a valid address")], open: null, from: from});
    return;
  }
  if (window.DECK_DEV){   // 編集のプレビュー：授業の絵は作者のコードが描ける。外へは出ず、ここでは確かめもしない（書き出したデッキで確かめる）
    extDialog({title: L10N("プレビューでは外のページを開きません", "The preview does not open outside pages"), host: d.host, url: d.url,
      notes: [L10N("ビルドした HTML・Egatari ファイルで開くと、行き先を確かめてから開きます", "In the built HTML or an Egatari file, it asks before opening")], open: null, from: from});
    return;
  }
  if (d.verdict === "open"){ extOpen(d.url); return; }
  var notes = d.reasons.map(function(r){ return L10N(EXT_WHY[r][0], EXT_WHY[r][1]); });
  var ttl = d.must ? L10N("このリンクを開いてよいか確認してください", "Check before opening this link") : L10N("このファイルの外のページを開きます", "This opens a page outside this file");
  extDialog({title: ttl, host: d.host || d.scheme + ":", url: d.url, notes: notes, from: from,
    open: function(){ EXT_LP.remember(EXT.hosts, d); extOpen(d.url); }});
}
DECK.extLink = function(href, text, download){ var a = document.createElement("a"); a.setAttribute("href", href); a.textContent = text || ""; if (download) a.setAttribute("download", ""); extLink(a); };
function linkOf(e){
  var a = e.target && e.target.closest && e.target.closest("a[href],area[href]");
  if (a) return a;
  var p = e.composedPath ? e.composedPath() : [];   // 部品の影の木の中のリンク
  for (var i = 0; i < p.length; i++) if (p[i] && p[i].nodeType === 1 && (p[i].localName === "a" || p[i].localName === "area") && p[i].hasAttribute("href")) return p[i];
  return null;
}
document.addEventListener("click", function(e){
  if (e.defaultPrevented) return;
  var a = linkOf(e);
  if (!a || a.__egaOwn) return;            // __egaOwn：再生器自身が作ったリンク（添付の保存。kit/tools.js）。授業の HTML は JS の印を付けられない
  var f = inDocFragment(a);
  if (f === null){ e.preventDefault(); extLink(a); return; }   // 授業の外：新しい窓は開かず、確かめてから（修飾キーでも同じ）
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !DECK.ready) return;
  e.preventDefault();                     // # で要素の位置へ動かさない（舞台がずれる）
  if (DECK.mode === "video" || !f) return;
  var r = resolveFragment(f);
  if (r.error){ console.warn("deck.js: link #" + f + ": " + r.error); return; }
  // マウスで押したリンクにはフォーカスを残さない（戻ったときにフォーカスの枠が出ない）。キーボード（detail = 0）なら戻るときに戻す
  if (e.detail !== 0) try { a.blur(); } catch (err) {}
  followLink(r, {el: a, keyboard: e.detail === 0});
});
// 中ボタン：ブラウザの標準では確かめずに新しいタブが開く
document.addEventListener("auxclick", function(e){
  if (e.button !== 1) return;
  var a = linkOf(e);
  if (!a || inDocFragment(a) !== null) return;
  e.preventDefault(); extLink(a);
});
// 戻るボタン：リンクで来たときだけ、左上に小さく出す（動画・印刷・発表者ビューの中の画面では作らない）
function syncBack(){
  if (DECK.mode === "video" || DECK.view) return;
  var t = POS.top();
  if (!t){ if (LINKS.btn) LINKS.btn.hidden = true; return; }
  if (!LINKS.btn){
    var b = LINKS.btn = document.createElement("button");
    b.type = "button"; b.id = "deck-back";
    b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M9.5 3.5L5 8l4.5 4.5M5.4 8H13"/></svg><span class="lab"></span><span class="to"></span><kbd aria-hidden="true">⌫</kbd>';
    b.addEventListener("click", function(ev){ ev.preventDefault(); ev.stopPropagation(); back(); if (ev.detail !== 0) b.blur(); });
    ["pointerdown", "mousedown"].forEach(function(n){ b.addEventListener(n, function(ev){ ev.stopPropagation(); }); });
    document.body.appendChild(b);
  }
  var to = titleOf(slides[t.i]);
  if (t.bm){   // しおりで来ている：元の位置に戻る（Player P4.3）
    LINKS.btn.querySelector(".lab").textContent = L10N("元の位置に戻る", "Back to where you were");
    LINKS.btn.querySelector(".to").textContent = "";
    LINKS.btn.title = L10N("元の位置に戻る（Backspace）", "Back to where you were (Backspace)");
    LINKS.btn.setAttribute("aria-label", L10N("元の位置に戻る", "Back to where you were"));
    LINKS.btn.setAttribute("aria-keyshortcuts", "Backspace Alt+ArrowLeft");
    LINKS.btn.hidden = false;
    return;
  }
  LINKS.btn.querySelector(".lab").textContent = L10N("戻る", "Back");
  LINKS.btn.querySelector(".to").textContent = to;
  LINKS.btn.title = L10N("戻る：", "Back to ") + to + L10N("（Backspace / Alt+←）", " (Backspace / Alt+←)");
  LINKS.btn.setAttribute("aria-label", L10N("戻る：", "Back to ") + to);
  LINKS.btn.setAttribute("aria-keyshortcuts", "Backspace Alt+ArrowLeft");
  LINKS.btn.hidden = false;
}

// ---------------------------------------------------------------- 起動
// 舞台を置く箱：ふつうは窓全体。窓（ペイン）の並べ方（kit/panes.js の DECK.stageBox）が {x, y, w, h, clip?} を返せばその箱
// （スライドと本の横並びの左、「スライドで見る」の重ね、台本の縮図の場所）。clip は箱の外に出る分を舞台の座標（1280×720）で切る {top, bottom}
function fit(){
  var st = document.getElementById("stage");
  if (!st) return;
  var b = typeof DECK.stageBox === "function" ? DECK.stageBox() : null;
  if (!b){
    st.style.left = st.style.top = st.style.clipPath = "";
    st.style.transform = "translate(-50%,-50%) scale(" + Math.min(window.innerWidth / 1280, window.innerHeight / 720) + ")";
    return;
  }
  var k = Math.max(.01, Math.min(b.w / 1280, b.h / 720));
  st.style.left = (b.x + b.w / 2) + "px"; st.style.top = (b.y + b.h / 2) + "px";
  st.style.transform = "translate(-50%,-50%) scale(" + k + ")";
  st.style.clipPath = b.clip ? "inset(" + Math.max(0, b.clip.top / k).toFixed(1) + "px 0 " + Math.max(0, b.clip.bottom / k).toFixed(1) + "px 0)" : "";
}
DECK.fit = function(){ fit(); };
function init(){
  if (Q.get("presenter") && DECK.presenterView){ DECK.presenterView(); return; }
  slides = [].slice.call(document.querySelectorAll("#stage > .slide"));
  P2 = parts2();
  var mainEnd = slides.findIndex(function(s){ return s.classList.contains("sec") && s.classList.contains("appendix"); });
  if (mainEnd < 0) mainEnd = slides.findIndex(function(s){ return s.classList.contains("sec") && /付録|Appendix/i.test(s.textContent); });
  if (mainEnd < 0) mainEnd = slides.length;
  DECK.mainEnd = mainEnd;   // 本編の枚数（付録の章の扉より前）。隅の番号と操作の帯の番号が同じ決まりで数える（handoff #135）
  slides.forEach(function(s, i){ setupSlide(s, i, mainEnd); });
  // モーフで動く要素は transform が効くように inline-block にしておく（測る前から同じ配置にするため、初めに）
  slides.forEach(function(s){
    if (s._morph === null) return;
    [].forEach.call(s.querySelectorAll("[data-id]"), function(e){ if (!e.closest("svg") && getComputedStyle(e).display === "inline") e.style.display = "inline-block"; });
  });
  document.documentElement.setAttribute("data-mode", DECK.mode);
  // 部品の mount は舞台が並べ終わってから（docs/contract.md §3）。並んでいれば今すぐ（ふつうの起動は順序もコマも変えない）、
  // display:none の iframe・後で出すタブの中など、まだ並んでいなければ大きさが付くまで待つ
  labelFonts();
  if (laidOut()) start(); else whenLaidOut(start);
}
// 舞台が並んでいるか：大きさ（transform の前の、レイアウトの幅と高さ）があり、描かれる箱がある
function laidOut(){
  var st = document.getElementById("stage") || document.body;
  return !!st && st.offsetWidth > 0 && st.offsetHeight > 0 && st.getClientRects().length > 0;
}
function whenLaidOut(fn){
  var st = document.getElementById("stage") || document.body, ro = null, done = false;
  function check(){
    if (done || !laidOut()) return;
    done = true;
    if (ro) ro.disconnect();
    window.removeEventListener("resize", check);
    fonts();
  }
  // 隠れていた文書はまだ字（Web フォント）を読んでいない（並べて初めて読み始める）。読み終えてから mount する（ふつうの起動の load と同じく、測る字が揃ってから）
  // 字を待つ間にまた隠れたら（出してすぐ閉じた窓・取り替えた iframe）、mount せずにもう一度並ぶのを待つ。隠れたまま mount すると部品は幅 0 で
  // 描く（m-folds の角の丸みが負の rx になり、Windows の CI でコンソールのエラーになった）
  function fonts(){
    if (document.fonts && document.fonts.status === "loading") document.fonts.ready.then(fonts, go);
    else go();
  }
  function go(){ if (laidOut()) fn(); else whenLaidOut(fn); }
  if (typeof ResizeObserver === "function"){ ro = new ResizeObserver(check); ro.observe(st); }
  window.addEventListener("resize", check);   // ResizeObserver のない環境と、窓の大きさが 0 から付いたとき
}
// 起動の後半：部品の mount → 開いたときの位置 → 起動の知らせ（DECK.ready）。待っている間に頼まれた seek はその後に描く
function start(){
  started = true;
  CTX_SLIDES = ctxSlides();
  CTX_LANG = (typeof DECK.META.lang === "string" && DECK.META.lang) || document.documentElement.lang || "ja";
  slides.forEach(function(s, i){
    s._comps.forEach(function(c){
      try { c.mount(ctxFor(c, s, {})); watchTouch(c); }
      catch (e) { compFail(c, s, i, {kind: "exception", msg: errText(e)}, "mount"); c.mount(ctxFor(c, s, {})); }
    });
  });
  DECK.slides = slides;
  setupA11y();
  castBuild();
  if (CAP.on) setCaptions(true);
  fit();
  if (DECK.view) document.documentElement.classList.add("embedded");
  // 開いたときの位置：#N（番号、範囲の外は端へ）、#<スライドの id>、#<id>:<段階の鍵>（format spec §9.1A）
  var hs = (location.hash || "").slice(1), h0 = /^[0-9]+$/.test(hs) ? {i: Math.max(1, +hs) - 1, k: 0} : hs ? resolveFragment(hs) : {i: 0, k: 0};
  if (h0.error){ console.warn("deck.js: #" + hs + ": " + h0.error); h0 = {i: 0, k: 0}; }
  DECK.openHash = hs;   // 開いたときの #（kit/panes.js の「前回の続きから」は、# で場所を指して開いたときには使わない）
  if (pendingGo){ h0 = {i: pendingGo[0], k: pendingGo[1]}; pendingGo = null; }
  postReady();   // 埋め込み（Player P8）：初めの position の前に
  POS.setCause("seek"); go(h0.i, h0.k, false); POS.setCause(null);
  if (pendingSeek){ var ps = pendingSeek; pendingSeek = null; seek.apply(null, ps); }
  DECK.ready = true;
  document.dispatchEvent(new CustomEvent("deck:ready"));
  if (videoViewer()) videoStart(true);
}

// ---------------------------------------------------------------- 見る人が video で開いたとき（Player P1）
// offer.open.mode や ?mode=video で、書き出しでなく人が開いたとき：開始のボタンを 1 つだけ出し（声には操作が要る。P3）、押したらタイムラインに沿って
// 最後まで進む。ほかの操作はない。書き出し（render/render.mjs・kit/browser.mjs の captureUrl など）は自動操作のブラウザ（navigator.webdriver）で
// DECK.seek を呼んで撮るので、そこではボタンを出さず、何も変えない（出力はこれまでと同じ）。発表者ビューの中の画面・編集のプレビューも除く
function videoViewer(){
  var wd = false; try { wd = !!navigator.webdriver; } catch (e) {}
  return DECK.mode === "video" && !wd && !DECK.view && !Q.get("presenter") && !window.DECK_DEV;
}
DECK.videoViewer = videoViewer;
var vStart = null;
function videoStart(on){
  if (!on){ if (vStart){ vStart.remove(); vStart = null; } return; }
  if (vStart) return;
  var b = vStart = document.createElement("button");
  b.type = "button"; b.id = "deck-vstart";
  var lab = DECK.ja ? "再生" : "Play";
  b.setAttribute("aria-label", lab); b.title = lab;
  b.innerHTML = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M5 3.2v9.6L13 8z" fill="currentColor"/></svg><span>' + lab + "</span>";
  var st = document.getElementById("deck-vstart-css");
  if (!st){
    st = document.createElement("style"); st.id = "deck-vstart-css";
    st.textContent = "#deck-vstart{position:fixed;left:50%;top:50%;transform:translate(-50%,-50%);z-index:60;display:inline-flex;align-items:center;gap:10px;" +
      "padding:16px 28px;border:0;border-radius:999px;background:rgba(20,20,20,.78);color:#fff;font:600 20px/1 -apple-system,BlinkMacSystemFont,'Hiragino Sans','Segoe UI',sans-serif;cursor:pointer;box-shadow:0 4px 18px rgba(0,0,0,.25)}" +
      "#deck-vstart:hover{background:rgba(20,20,20,.9)}#deck-vstart:focus-visible{outline:3px solid #fff;outline-offset:2px;box-shadow:0 0 0 6px rgba(0,0,0,.55)}#deck-vstart svg{width:22px;height:22px}" +
      "@media print{#deck-vstart{display:none}}";
    document.head.appendChild(st);
  }
  b.addEventListener("click", function(e){
    e.preventDefault(); e.stopPropagation();
    videoStart(false);
    soundGesture();
    // 最後まで来ていたら初めから
    var tl = DECK.timeline(), last = tl[tl.length - 1];
    if (last && POS.i === last.i && POS.k === last.k && videoEnded){ videoEnded = false; go(0, 0, false); }
    startAuto();
  });
  document.body.appendChild(b);
  try { b.focus({preventScroll: true}); } catch (e) {}
}
var videoEnded = false;
// 文書が隠れたら一時停止し（P3）、開始のボタンをもう一度出す（声を始め直すには操作が要る）
document.addEventListener("visibilitychange", function(){
  if (document.visibilityState === "hidden" && auto && videoViewer()){ stopAuto(true); videoStart(true); }
});

// ---------------------------------------------------------------- 暗転（b）
// 窓全体を真っ黒（#000）の覆いで隠す：舞台・ペンの線・字幕・操作の帯・知らせ・キーの一覧のどれよりも上。もう一度 b・クリック・Esc で戻る。
// 覆いの間はフォーカスを覆いに置き（Tab で下のボタンに抜けない）、戻すときは前のフォーカスに返す。動画（?mode=video）・発表者ビューの中の画面では入らない。
// 印刷は覆いを出さない（base.css）。外へのリンクの確認の箱は、暗転に入るときに「やめる」にする。状態は deck-pos の black と deck-black で発表者ビューに知らせる
// （これまでの .blackout #stage{visibility:hidden} は、今のスライドの visibility:visible が上書きして、スライドが見えたままだった）
var BLACK = null;
function isBlack(){ return !!BLACK; }
function setBlack(on){
  on = !!on;
  if (on === isBlack()) return;
  if (on && (DECK.mode === "video" || DECK.view)) return;
  var de = document.documentElement;
  if (on){
    extClose();   // 覆いの下に箱を残すと、キーが箱に取られて b・Esc で戻れない
    var c = document.createElement("div");
    c.id = "deck-black"; c.tabIndex = -1;
    c.setAttribute("role", "img"); c.setAttribute("aria-label", L10N("暗転中（b・クリック・Esc で戻る）", "Blacked out (b, click or Esc to return)"));
    var prev = document.activeElement;
    BLACK = {el: c, prev: prev && prev !== document.body ? prev : null};
    // 押した点では送らない・描かない：押したら戻すだけ
    c.addEventListener("pointerdown", function(ev){ ev.preventDefault(); ev.stopPropagation(); setBlack(false); });
    ["mousedown", "click", "pointerup", "mouseup", "contextmenu"].forEach(function(n){ c.addEventListener(n, function(ev){ ev.preventDefault(); ev.stopPropagation(); }); });
    // 隅の薄い知らせ（約 2 秒）。入ったときと、暗転の間にマウスを動かしたときに出す
    var hint = document.createElement("div");
    hint.id = "deck-black-hint"; hint.setAttribute("aria-hidden", "true");
    hint.textContent = L10N("暗転中 — b か Esc で戻る", "Black screen — press b or Esc to return");
    c.appendChild(hint);
    BLACK.hint = hint;
    c.addEventListener("pointermove", function(ev){ if (ev.pointerType !== "touch") blackHint(); });
    document.body.appendChild(c);
    de.classList.add("blackout");
    blackHint();
    try { c.focus({preventScroll: true}); } catch (e) {}
  } else {
    var b = BLACK; BLACK = null;
    clearTimeout(b.hintT);
    de.classList.remove("blackout");
    var back = b.prev, had = document.activeElement === b.el;
    b.el.remove();
    if (had){
      if (back && back.isConnected && !back.closest("[inert]")){ try { back.focus({preventScroll: true}); } catch (e) {} }
      else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    }
  }
  if (presenter && !presenter.closed) presenter.postMessage({type: "deck-black", on: isBlack()}, "*");
}

function blackHint(){
  var b = BLACK; if (!b || !b.hint) return;
  b.hint.classList.add("show");
  clearTimeout(b.hintT);
  b.hintT = setTimeout(function(){ if (b.hint) b.hint.classList.remove("show"); }, 2000);
}
// 暗転を終えるキー：b・Esc・矢印・Space・PageUp/PageDown・Home/End（どれも暗転を終えるだけで、スライドは動かさない）
var BLACK_EXIT = /^(b|Escape|ArrowRight|ArrowLeft|ArrowUp|ArrowDown| |Spacebar|PageUp|PageDown|Home|End)$/;

var buf = "";
// 1 文字のキー（字・数字・記号。Space は含めない）の操作を切る（WCAG 2.1.4）。キーの一覧（kit/tools.js）で選び、この端末の localStorage に覚える。
// 切ったときは、プレーヤーの全体のキー（送りの番号・a・b・f・p など、道具・本の窓の r）を使わない。矢印・Space・Enter・Esc・Tab と、ボタンは今までどおり。
// フォーカスのある所だけで効くキー（パーツが受けるキー・開いた窓の中のキー）は切らない
var CHARKEYS_KEY = "deck-charkeys";
var CHAR_OFF = (function(){ try { return localStorage.getItem(CHARKEYS_KEY) === "off"; } catch (e) { return false; } })();
// 選んだことを覚えられるか（キーの一覧の「この端末に覚えます」）：この文書の localStorage が使えるか。使えない枠（Egatari Viewer の教材の枠など）では、
// 外の側が覚えて渡すときだけ true にする（play/lesson-shim.js 8）
DECK.charKeysKept = (function(){ try { localStorage.setItem(CHARKEYS_KEY + "-t", "1"); localStorage.removeItem(CHARKEYS_KEY + "-t"); return true; } catch (e) { return false; } })();
DECK.charKeys = function(on){
  if (on === undefined) return !CHAR_OFF;
  CHAR_OFF = !on;
  try { if (on) localStorage.removeItem(CHARKEYS_KEY); else localStorage.setItem(CHARKEYS_KEY, "off"); } catch (e) {}
  return !CHAR_OFF;
};
// 切っているときの 1 文字のキーか（修飾キー付きは 1 文字のキーでない）
// ツールバーのボタンが投げるキー（kit/tools.js の press() が egatariButton の印を付ける）は止めない。Egatari Viewer が中継するキーは送りのキーだけで、印はない
DECK.charKeyOff = function(e){ return CHAR_OFF && !!e && !e.egatariButton && typeof e.key === "string" && e.key.length === 1 && e.key !== " " && !e.metaKey && !e.ctrlKey && !e.altKey; };
// キーを受けた要素（影の木の中の欄も composedPath の先頭で見る）
function keyTarget(e){
  var t = e.composedPath ? e.composedPath()[0] : e.target;
  return t && t.nodeType === 1 ? t : e.target;
}
// 字を打つ欄：textarea・select・contenteditable と、ボタン・チェックボックス・ラジオ以外の input（range を含む）
function editableEl(t){
  if (!t || t.nodeType !== 1) return false;
  if (t.isContentEditable || t.tagName === "TEXTAREA" || t.tagName === "SELECT") return true;
  return t.tagName === "INPUT" && !/^(button|submit|reset|image|checkbox|radio)$/i.test(t.type || "");
}
// プレーヤーが使わないキー（format spec §8.4 Keys）：パーツが印を付けた（preventDefault した）キーと、字を打つ欄の中のキー。
// それ以外は、焦点がパーツの中にあっても送りと道具に使う
function typingIn(e){
  return !!e.defaultPrevented || editableEl(keyTarget(e));
}
// Space・Enter は、焦点のあるボタン・リンク・チェックボックス・ラジオがそれ自身を押すのに使う（送りに使わない）
var PRESS_SEL = "button, a[href], [role=button], [role=link], [role=checkbox], [role=radio], input[type=button], input[type=submit], input[type=reset], input[type=image], input[type=checkbox], input[type=radio]";
function pressKey(e){
  var t = keyTarget(e);
  return (e.key === "Enter" || e.key === " ") && !!(t && t.closest && t.closest(PRESS_SEL));
}
// キーがパーツの中で起きたか（パーツは文書の bubbling でパーツの後に読む。kit/tools.js の道具のキーも）
function partKey(e){
  var path = e.composedPath ? e.composedPath() : [];
  return path.some(function(n){ return !!(n && n._slide); });
}
DECK.inputTarget = inputTarget; DECK.typingIn = typingIn; DECK.partKey = partKey;
// 編集モード（開発サーバー・編集アプリのプレビュー。server/hints.js が document に deck:edit {on} を送る）：
// 入るときに自動再生と音声・暗転・全画面・打ちかけのページ番号をやめ、編集している間は a・b・f（編集の画面から送られたキーも）と発表者ビューからの自動再生を受けない。
// 出るときは何も戻さない。ふつうのデッキ（hints.js のない書き出し・再生専用の 1 ファイル・発表者ビュー）では起きない
var EDIT = false;
document.addEventListener("deck:edit", function(e){
  EDIT = !!(e.detail && e.detail.on);
  if (!EDIT) return;
  setQuestionWait(null);
  stopAuto(); if (audioEl) audioEl.pause();
  buf = ""; var j = document.getElementById("jump"); if (j) j.textContent = "";
  setBlack(false);
  extClose();
  if (fsOn()) fsExit();
});
// 全画面（f・帯の「全画面」）：documentElement を全画面にする。古い iPadOS の Safari は接頭辞付きの API（webkitRequestFullscreen）だけ。
// 断られたら（枠の中で許されていない・ブラウザが断った）短い知らせ。要素の全画面がない所（iPhone の Safari、全画面を許さない枠の中）では
// DECK.canFullscreen() が false：帯は全画面のボタンを出さず、キーの一覧にも f を載せない（tools.js）。Egatari Viewer の中では
// Viewer の先頭部分（play/lesson-shim.js）がこの API を Viewer のページへの頼みに置き換え、枠そのものを全画面にする
function fsOn(){ return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function fsRefused(){ if (DECK.toast) DECK.toast(L10N("全画面にできませんでした", "Could not go fullscreen")); }
function fsExit(){
  var ex = document.exitFullscreen || document.webkitExitFullscreen;
  try { var p = ex && ex.call(document); if (p && p.catch) p.catch(function(){}); } catch (e) { /* already left */ }
}
var fsNoPromise = false;
DECK.canFullscreen = function(){
  var d = document.documentElement, en = document.fullscreenEnabled;
  if (en === undefined) en = document.webkitFullscreenEnabled;
  return !!(d.requestFullscreen || d.webkitRequestFullscreen) && en !== false;
};
DECK.isFullscreen = fsOn;
// 全画面の間の Esc（handoff #143）：使えるブラウザ（Chrome・Edge の navigator.keyboard.lock）では、全画面に入ったら Esc を押さえてページに渡す。
// Esc はツールの解除・一覧などを閉じるのにだけ使い、全画面は残す（抜けるのは f・Esc の長押し・ブラウザの案内）。全画面を出たら（f・外から）放す。
// 使えないブラウザ（Safari・Firefox）では今までどおり Esc で全画面も解ける。lock はいちばん上の窓だけで効くので、枠の中では呼ばない
// （Egatari Viewer では枠を全画面にするページの側が押さえる：play/main.js・play/site-player.mjs）
var kbLocked = false;
function kbLock(on){
  var kb = navigator.keyboard;
  if (!kb || typeof kb.lock !== "function" || window.top !== window) return;
  if (on && !kbLocked){
    kbLocked = true;
    try { var p = kb.lock(["Escape"]); if (p && p.catch) p.catch(function(){ kbLocked = false; }); } catch (e) { kbLocked = false; }
  } else if (!on && kbLocked){
    kbLocked = false;
    try { if (typeof kb.unlock === "function") kb.unlock(); } catch (e) { /* ignore */ }
  }
}
document.addEventListener("fullscreenchange", function(){ kbLock(fsOn()); });
DECK.toggleFullscreen = function(){
  if (fsOn()){ kbLock(false); fsExit(); return; }
  var d = document.documentElement, go = d.requestFullscreen || d.webkitRequestFullscreen, p;
  if (!go || !DECK.canFullscreen()){ fsRefused(); return; }
  try { p = go.call(d); } catch (e){ fsRefused(); return; }
  if (p && p.then) p.then(null, fsRefused); else fsNoPromise = true;   // 古い Safari：何も返さず、webkitfullscreenerror が届く
};
document.addEventListener("webkitfullscreenchange", function(){ fsNoPromise = false; });
document.addEventListener("webkitfullscreenerror", function(){ if (fsNoPromise){ fsNoPromise = false; fsRefused(); } });
// 送りのキー（矢印・PageUp/PageDown・Home・End）。押したら true
function navKey(k, shift){
  var nav = true;
  if ((k === "ArrowRight" || k === "ArrowDown") && shift) go(POS.i + 1, 0, false);
  else if ((k === "ArrowLeft" || k === "ArrowUp") && shift) go(POS.i - 1, 0, false);
  else if (k === "ArrowRight" || k === "PageDown" || k === " " || k === "ArrowDown") next();
  else if (k === "ArrowLeft" || k === "PageUp" || k === "ArrowUp") prev();
  else if (k === "Home") go(0, 0, false);
  else if (k === "End") go(slides.length - 1, 0, false);
  else nav = false;
  // 発表者の送りのキーは再生を止める（Player P1。帯の前へ・次へは再生を続ける：DECK.playStep）
  if (nav) stopAuto();
  return nav;
}
// 編集の画面（信頼する親。server/editor-ui.js）から送られたキー：編集の画面の枠（見出し・状態の行・ボタン）にフォーカスがあるときに
// 押した矢印・PageUp/PageDown・Home・End・b・a。キーの出来事は作らず、同じ処理を呼ぶ。外へのリンクの箱・スライド一覧の間は受けない。
// 編集モードの間は送りだけ受け、a・b は受けない（手で押したキーと同じ）
var FWD_KEYS = /^(ArrowRight|ArrowLeft|ArrowUp|ArrowDown|PageUp|PageDown|Home|End|b|a)$/;
function forwardedKey(k){
  if (!FWD_KEYS.test(k) || EXT.dlg || document.getElementById("dt-ov")) return;
  if (isBlack()){ if (BLACK_EXIT.test(k)) setBlack(false); return; }
  buf = ""; var j = document.getElementById("jump"); if (j) j.textContent = "";
  if (navKey(k, false)) return;
  if (EDIT) return;
  if (k === "a") DECK.autoplay();
  else if (k === "b") setBlack(true);
}
document.addEventListener("keydown", function(e){
  // パーツの中のキーは、道具（kit/tools.js）もここで読む（window の capture ではパーツより先になる）
  if (DECK.toolKey && partKey(e)){ DECK.toolKey(e); if (e.defaultPrevented) return; }
  if (DECK.view || !DECK.ready) return;
  if (vStart || videoViewer()) return;   // 見る人の video：開始のボタンのほかに操作はない（Player P1）
  if (typingIn(e)) return;
  // 暗転の間：b・Esc・矢印・Space・PageUp/PageDown・Home/End で戻る（戻すだけで送らない。ほかの道具の Esc にしない）。Tab は下のボタンに抜けない
  if (isBlack() && !e.metaKey && !e.ctrlKey && !e.altKey && (BLACK_EXIT.test(e.key) || e.key === "Tab")){
    e.preventDefault(); e.stopImmediatePropagation();
    if (e.key !== "Tab") setBlack(false);
    return;
  }
  // 戻る（リンクの前の位置へ）：Backspace（ペンのときは tools.js が書き込みを消すのに使う）か Alt+←
  if (!e.metaKey && !e.ctrlKey && !e.shiftKey && ((e.key === "Backspace" && !e.altKey) || (e.key === "ArrowLeft" && e.altKey))){
    if (back()) e.preventDefault();
    return;
  }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (DECK.charKeyOff(e)) return;   // 1 文字のキーを切っている（キーの一覧で選ぶ。WCAG 2.1.4）
  var k = e.key, j = document.getElementById("jump");
  // フォーカスのあるボタン・リンク・チェックボックス・ラジオは、Enter と Space でそれ自身を押す（送りに使わない）
  if (!buf && pressKey(e)) return;
  if (/^[0-9]$/.test(k)){ buf += k; if (j) j.textContent = buf; return; }
  // 番号＋Enter は跳ぶ：再生中なら再生を続ける（Player P1）
  if (k === "Enter" && buf){ var n = parseInt(buf, 10) - 1; keepPlaying(function(){ go(n, 0, false); }); buf = ""; if (j) j.textContent = ""; return; }
  buf = ""; if (j) j.textContent = "";
  if (navKey(k, e.shiftKey)){ e.preventDefault(); return; }
  if (EDIT && (k === "a" || k === "b" || k === "f")) return;
  if (k === "f") DECK.toggleFullscreen();
  else if (k === "p") openPresenter();
  else if (k === "q"){ if (bookmarkNext()) e.preventDefault(); }   // 次のしおりへ（Player P4.3）
  else if (k === "a") DECK.autoplay();
  else if (k === "l") DECK.togglePreview();
  else if (k === ">" || k === "<") stepRate(k === ">" ? 1 : -1);
  else if (k === "b") setBlack(true);
  else if (k === "s") setCaptions();
  else if (k === "S") capSize();
  else if (k === "k" && CAST_HAS_FORM) setCharacters();   // キャラクターを出す・隠す（拡張 cast §2.6）
});

// 印刷（PDF 化）では、すべての段階を出した最終状態にする
var printPos = null;
// 印刷のための描画とその後の戻りはスライドに入ったことにしない（format spec §8.4 entered：見る人の入力は残る）
var printAside = false;
window.addEventListener("beforeprint", function(){
  if (!DECK.ready) return;
  soundStop(); stopLoop(); printPos = {i: POS.i, k: POS.k};
  if (!printAside){ printAside = true; asideBegin(); }
  slides.forEach(function(s, i){ seek(i, s._max, Infinity); });
  document.documentElement.classList.add("printing");
});
window.addEventListener("afterprint", function(){
  document.documentElement.classList.remove("printing");
  if (printAside){ printAside = false; asideEnd(false); }
  if (printPos && DECK.ready) seek(printPos.i, printPos.k, Infinity, undefined, true);
});
window.addEventListener("resize", function(){ fit(); morphCache = {}; relayout(); });
// 隠れていた文書（別のタブ・最小化）が見えた（format spec §8.4 Layout：隠れている間は字の大きさが測れないことがある）
document.addEventListener("visibilitychange", function(){ if (document.visibilityState === "visible") relayout(); });
if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener("loadingdone", function(){
  morphCache = {}; labelsForget(); relayout();
  // 今の段階に吹き出しがあれば、新しい字の幅で置き直す（時刻はそのまま。動画の書き出しのコマも変えない。流れている間は次のコマが描く）
  if (started && DECK.ready && lastPos && labelsPending(lastPos.i, lastPos.k) && !liveRun) seek(lastPos.i, lastPos.k, lastT, undefined, true);
});
// 手で書き換えた #（番号・スライドの id・id:段階）へ。リンクの「戻る」の履歴とは別（popstate が先に位置を戻すので、ここでは動かない）
window.addEventListener("hashchange", function(){
  if (!DECK.ready) return;
  var hs = location.hash.slice(1), r = /^[0-9]+$/.test(hs) ? {i: +hs - 1, k: 0, legacy: true} : resolveFragment(hs);
  if (r.error || r.i < 0) return;
  if (r.i !== POS.i || (!r.legacy && r.k !== POS.k)) go(r.i, r.k, false);
});
// 部品のスクリプトは deck.js の後に読まれるので、load まで待つ
if (document.readyState === "complete") setTimeout(init, 0); else window.addEventListener("load", init);
})();
