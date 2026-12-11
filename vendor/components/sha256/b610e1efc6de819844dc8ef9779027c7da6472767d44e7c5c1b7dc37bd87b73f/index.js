// m-callout：画面の手順。画面の画像の上に番号の丸を置き、引き出し線で横の説明につなぐ。ステップごとに 1 つずつ
// <m-callout style="height:460px">
//   <img src="screens/apply.png" alt="申請の画面" width="1280" height="800">
//   <script type="application/json">{"callouts": [{"x": 0.12, "y": 0.08, "text": "メニューを開く"},
//     {"x": 0.70, "y": 0.62, "text": "「送る」を押す", "box": [0.62, 0.57, 0.16, 0.1]}]}</script>
// （JSON の終わり）</m-callout>
// 画像は子の <img>（src・alt・width・height）。組み立てが作業フォルダの画像を教材に埋め込む。alt がなければ data で知らせる。
// width と height は画像の縦横比（px の数。なければ data で知らせて 16:10 で描く）。x・y・box は画像の幅と高さに対する割合（0〜1）
// 説明は画像の横（side：right（既定）・left・both）に、丸と同じ上下の順に並べ、重ならないようにずらす。
// 引き出し線は丸から画像の端まで水平に、そこから説明まで斜めにつなぐ。説明の順が丸の上下の順と同じなので、線どうしは交わらない
// ステップ k で k 番目の丸・線・説明が出る（今の丸は --emph、前の丸は --term）
// 指の操作（2.2.0）：callout の gesture（tap・double-tap・long-press・swipe-left・swipe-right・swipe-up・swipe-down）で、丸の場所に
// 広がる輪（タップ）・満ちる輪（長押し）・動く点と矢印（スワイプ）。(k, t) だけで決まり、最後の姿（印刷）は輪か矢印が止まった形。
// device="phone"：画像のまわりにスマートフォンの枠（角の丸い太い縁）。縦の写しに
egatariParts.define({name: "callout", version: "2.2.1", requires: {base: "1.3.1"}, element: "m-callout"}, function(deps){
"use strict";
var base = deps.base;
var CLIPS = 0;   // スマートフォンの枠の切り抜きの id の番号（mount の順。同じファイルなら毎回同じ）
var BIG = 1048576;   // 埋め込んだ画像がこれ（1 MiB）より大きければ size で知らせる
function imgOf(el){ return [].filter.call(el.children, function(x){ return x.localName === "img"; })[0] || null; }
return class extends base.MotionElement {
  static partName = "callout";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["callouts"], properties: {
      callouts: {type: "array", minItems: 1, items: {type: "object", required: ["x", "y", "text"], properties: {
        x: {type: "number"}, y: {type: "number"}, text: {type: "string"}, box: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4}, step: {type: "integer"}, at: {type: "number"},
        gesture: {type: "string"}}}}}},
    example: {callouts: [{x: 0.12, y: 0.08, text: "メニューを開く"}, {x: 0.7, y: 0.62, text: "「送る」を押す"}]},
  };
  static props = {
    side:       {type: "string", default: "right", doc: "説明を置く側：right・left・both（both は画像の左半分の丸を左に、右半分の丸を右に）"},
    "label-width": {type: "number", default: 0.32, doc: "説明の列の幅（要素の幅に対する割合。both なら片側の幅）"},
    "per-step": {type: "number", default: 1, doc: "1 ステップに出す説明の数（0 = 全部をステップ 1 で）"},
    dur:        {type: "number", default: 0.7, doc: "1 つの説明が出る秒数（丸、線、説明の順）"},
    size:       {type: "number", default: 28, doc: "説明の字の大きさ（px、24 以上）"},
    device:     {type: "string", default: "", doc: "phone で画像のまわりにスマートフォンの枠"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var m = 0;
    this.plan().forEach(function(p){ m = Math.max(m, p.step); });
    return m;
  }
  plan(){
    if (this._plan) return this._plan;
    var d = this.data || {}, per = this.props["per-step"], seen = {};
    return (this._plan = (d.callouts || []).map(function(c, i){
      var step = c.step !== undefined ? c.step : per > 0 ? Math.floor(i / per) + 1 : 1;
      var j = seen[step] = (seen[step] || 0) + 1;
      return {c: c, n: i + 1, step: step, at: c.at !== undefined ? c.at : +((j - 1) * 0.2).toFixed(3)};
    }));
  }
  mount(ctx){
    var P = this.props, D = base, self = this, pl = this.plan();
    this.style.display = "block"; this.style.position = "relative";
    var W = this.clientWidth, H = this.clientHeight, img = imgOf(this);
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    if (!img){ ctx.report("data", "[callout] put the screenshot in as a child <img src alt width height>"); return; }
    img.style.display = "none";
    var src = img.getAttribute("src") || "", alt = (img.getAttribute("alt") || "").trim();
    if (!alt) ctx.report("data", "[callout] the <img> needs alt: say what the screen is (it is read aloud and shown when the image cannot be)");
    // 埋め込んだ画像（data:）の大きさ。base64 なら 4 字で 3 バイト。知らせの終わりの [image bytes=N] は、Studio の教材全体の画像の
    // 確かめ（backlog #207）が同じ画像を 2 度知らせないための目印（ctx.report には文しか渡せない）
    var m = /^data:[^,]*?(;base64)?,/i.exec(src);
    if (m){
      var bytes = m[1] ? Math.floor((src.length - m[0].length) * 3 / 4) : src.length - m[0].length;
      if (bytes > BIG) ctx.report("size", "[callout] the screenshot is " + (bytes / BIG).toFixed(1) + " MiB inside the lesson file; crop it to the part that matters, or save it smaller (JPEG or WebP, about 1600 px wide) [image bytes=" + bytes + "]");
    }
    var iw = +img.getAttribute("width"), ih = +img.getAttribute("height");
    if (!(iw > 0 && ih > 0)){ ctx.report("data", "[callout] the <img> needs width and height (the screenshot's pixel size), so the callouts land in the right place"); iw = 16; ih = 10; }
    var fs = Math.max(24, P.size), lh = fs * 1.3;
    var est = function(s){ return D.textWidth(s, fs, {font: self, mark: true}); };
    var both = P.side === "both", left = P.side === "left";
    var lw = Math.max(200, W * Math.min(0.45, Math.max(0.15, P["label-width"]))), gut = 48;
    // 画像の場所：説明の列とすきま（gut）を除いた範囲に、縦横比を保って入れる
    var ax0 = both ? lw + gut : left ? lw + gut : 0, ax1 = both ? W - lw - gut : left ? W : W - lw - gut;
    var phone = P.device === "phone";
    if (P.device && !phone) ctx.report("attr", "[callout] device=\"" + P.device + "\" is not phone; no frame");
    var fp = phone ? 14 : 0;   // スマートフォンの枠の太さ（画像の外）
    var aw = Math.max(0, ax1 - ax0 - 2 * fp), sc = Math.max(0, Math.min(aw / iw, (H - 2 * fp) / ih)), dw = iw * sc, dh = ih * sc;   // 0 × 0 の要素でも負の大きさにしない
    // スマートフォンの枠は細いので、画像の場所の真ん中に置く（説明までの線が短くなる）。ほかは今まで通り端に寄せる
    var ix = both ? (W - dw) / 2 : phone ? ax0 + fp + (aw - dw) / 2 : left ? W - dw : 0, iy = (H - dh) / 2;
    var gI = D.el("g", {}, svg);
    if (phone){
      var rr = Math.min(dw, dh) * 0.08 + fp;
      D.el("rect", {x: (ix - fp).toFixed(1), y: (iy - fp).toFixed(1), width: (dw + 2 * fp).toFixed(1), height: (dh + 2 * fp).toFixed(1), rx: rr.toFixed(1), fill: "color-mix(in srgb,var(--fg) 82%,var(--bg))"}, gI);
      var cp = "callout-2-2-1-clip-" + (++CLIPS);   // 画像の角を枠に合わせて丸める切り抜き（ページの中で一意）
      var defs = D.el("defs", {}, svg), clip = D.el("clipPath", {id: cp}, defs);
      D.el("rect", {x: ix.toFixed(1), y: iy.toFixed(1), width: dw.toFixed(1), height: dh.toFixed(1), rx: Math.max(0, rr - fp).toFixed(1)}, clip);
      D.el("image", {href: src, x: ix.toFixed(1), y: iy.toFixed(1), width: dw.toFixed(1), height: dh.toFixed(1), preserveAspectRatio: "none", "clip-path": "url(#" + cp + ")"}, gI);
    } else {
      D.el("image", {href: src, x: ix.toFixed(1), y: iy.toFixed(1), width: dw.toFixed(1), height: dh.toFixed(1), preserveAspectRatio: "none"}, gI);
      D.el("rect", {x: ix.toFixed(1), y: iy.toFixed(1), width: dw.toFixed(1), height: dh.toFixed(1), fill: "none", stroke: "var(--line)", "stroke-width": 2}, gI);
    }
    var gB = D.el("g", {}, svg), gK = D.el("g", {}, svg), gN = D.el("g", {}, svg), gL = D.el("g", {}, svg);
    // 説明の位置：側ごとに丸の上下の順に並べ、丸の高さを目安に置いて、重なれば下へ、はみ出せば上へずらす
    var items = pl.map(function(p){
      var c = p.c, tx = ix + Math.max(0, Math.min(1, c.x)) * dw, ty = iy + Math.max(0, Math.min(1, c.y)) * dh;
      var lines = String(c.text).split("\n"), h = lines.length * lh + 12;
      var onLeft = both ? c.x < 0.5 : left;
      lines.forEach(function(s){ if (est(s) > lw - 16) ctx.report("size", "[callout] \"" + s + "\" is wider than the label column; break it with \\n or widen label-width"); });
      return {p: p, tx: tx, ty: ty, lines: lines, h: h, left: onLeft};
    });
    [true, false].forEach(function(sideLeft){
      var col = items.filter(function(o){ return o.left === sideLeft; }).sort(function(a, b){ return a.ty - b.ty || a.tx - b.tx; });
      var y = 0;
      col.forEach(function(o){ o.ly = Math.max(y, o.ty - o.h / 2); y = o.ly + o.h + 12; });
      var over = y - 12 - H;
      for (var i = col.length - 1; i >= 0 && over > 0; i--){
        var lim = i === 0 ? 0 : col[i - 1].ly + col[i - 1].h + 12, room = col[i].ly - lim;
        var mv = Math.min(over, room);
        for (var j = i; j < col.length; j++) col[j].ly -= mv;
        over -= mv;
      }
      if (over > 0) ctx.report("size", "[callout] the labels on the " + (sideLeft ? "left" : "right") + " need " + Math.round(y - 12) + " px of height; the element is " + H + " px");
      // 線の折れ目：画像の端の外。丸の上下の順と説明の順が同じなので、折れ目から説明までの線は交わらない
      col.forEach(function(o){ o.gx = sideLeft ? ix - 14 - fp : ix + dw + 14 + fp; o.lx = sideLeft ? lw : W - lw; });
    });
    this.items = items.map(function(o){
      var c = o.p.c, r = 20, mid = "@n" + o.p.n;
      // marks for the geometry check (spec §8.4): the numbered circle is a mark, the leader an edge from it to its text,
      // the number and the text its labels (the text outside), the highlight a box
      if (Array.isArray(c.box) && c.box.length === 4)
        o.box = D.el("rect", {"data-part": "box", "data-part-id": "box" + o.p.n, x: (ix + c.box[0] * dw).toFixed(1), y: (iy + c.box[1] * dh).toFixed(1), width: (c.box[2] * dw).toFixed(1), height: (c.box[3] * dh).toFixed(1), rx: 6, fill: "none", stroke: "var(--emph)", "stroke-width": 4}, gB);
      var gk = D.el("g", {"data-part": "edge", "data-part-id": "lead" + o.p.n, "data-part-from": mid, "data-part-to": mid}, gK);
      o.line = D.el("path", {"data-part-line": "", d: "M" + o.tx.toFixed(1) + "," + o.ty.toFixed(1) + "H" + o.gx.toFixed(1) + "L" + o.lx.toFixed(1) + "," + (o.ly + o.h / 2).toFixed(1),
        fill: "none", stroke: "var(--fg)", "stroke-width": 2.5, "stroke-linejoin": "round"}, gk);
      o.len = Math.abs(o.gx - o.tx) + Math.hypot(o.lx - o.gx, o.ly + o.h / 2 - o.ty);
      o.line.setAttribute("stroke-dasharray", o.len.toFixed(1) + " " + o.len.toFixed(1));
      o.dot = D.el("circle", {"data-part": "mark", "data-part-id": mid, cx: o.tx.toFixed(1), cy: o.ty.toFixed(1), r: r, stroke: "var(--bg)", "stroke-width": 3}, gN);
      o.num = D.el("text", {"data-part": "label", "data-part-id": mid, "data-part-of": "mark", x: o.tx.toFixed(1), y: (o.ty + 8.5).toFixed(1), "font-size": 24, "font-weight": 700, "text-anchor": "middle", fill: "var(--bg)"}, gN);
      o.num.textContent = String(o.p.n);
      // 指の操作の印（丸の下に置き、丸と番号は上に残す）
      var gs = c.gesture;
      if (gs !== undefined && !/^(tap|double-tap|long-press|swipe-(left|right|up|down))$/.test(gs)) ctx.report("data", "[callout] callout " + o.p.n + ": gesture \"" + gs + "\" is not tap, double-tap, long-press or swipe-left/right/up/down; no gesture");
      else if (gs){
        // 丸の飾り（丸のまわりに重なるのが正しい形）：幾何の確かめの印は付けない（丸と番号が mark とその label）
        var gG = D.el("g", {}, gB);
        o.g = {kind: gs, el: gG, rings: [], cx: o.tx, cy: o.ty};
        if (/tap$/.test(gs)) for (var q = 0; q < (gs === "double-tap" ? 2 : 1) * 2; q++) o.g.rings.push(D.el("circle", {cx: o.tx.toFixed(1), cy: o.ty.toFixed(1), r: r, fill: "none", stroke: "var(--emph)", "stroke-width": 3}, gG));
        else if (gs === "long-press"){
          o.g.track = D.el("circle", {cx: o.tx.toFixed(1), cy: o.ty.toFixed(1), r: r + 12, fill: "none", stroke: "var(--line)", "stroke-width": 5}, gG);
          o.g.arc = D.el("circle", {cx: o.tx.toFixed(1), cy: o.ty.toFixed(1), r: r + 12, fill: "none", stroke: "var(--emph)", "stroke-width": 5, transform: "rotate(-90 " + o.tx.toFixed(1) + " " + o.ty.toFixed(1) + ")"}, gG);
          o.g.circ = 2 * Math.PI * (r + 12);
          o.g.arc.setAttribute("stroke-dasharray", o.g.circ.toFixed(1) + " " + o.g.circ.toFixed(1));
        } else {
          // スワイプ：丸から向きへ、画像の短い辺の 30 %（画像の中に収める）
          var dir = gs.slice(6), L = Math.min(dw, dh) * 0.3, dx = dir === "left" ? -1 : dir === "right" ? 1 : 0, dy = dir === "up" ? -1 : dir === "down" ? 1 : 0;
          var ex = Math.max(ix + 8, Math.min(ix + dw - 8, o.tx + dx * L)), ey = Math.max(iy + 8, Math.min(iy + dh - 8, o.ty + dy * L));
          o.g.to = [ex, ey];
          o.g.path = D.el("path", {d: "M" + o.tx.toFixed(1) + "," + o.ty.toFixed(1) + "L" + ex.toFixed(1) + "," + ey.toFixed(1), fill: "none", stroke: "var(--emph)", "stroke-width": 6, "stroke-linecap": "round"}, gG);
          var ang = Math.atan2(ey - o.ty, ex - o.tx), hx = function(a){ return (ex + 18 * Math.cos(ang + a)).toFixed(1) + "," + (ey + 18 * Math.sin(ang + a)).toFixed(1); };
          o.g.head = D.el("path", {d: "M" + hx(Math.PI * 0.8) + "L" + ex.toFixed(1) + "," + ey.toFixed(1) + "L" + hx(-Math.PI * 0.8), fill: "none", stroke: "var(--emph)", "stroke-width": 6, "stroke-linecap": "round", "stroke-linejoin": "round"}, gG);
          o.g.len = Math.hypot(ex - o.tx, ey - o.ty) || 1;
          o.g.path.setAttribute("stroke-dasharray", o.g.len.toFixed(1) + " " + o.g.len.toFixed(1));
          o.g.dot = D.el("circle", {cx: o.tx.toFixed(1), cy: o.ty.toFixed(1), r: 12, fill: "var(--emph)", opacity: 0.55}, gG);
        }
      }
      // 説明：番号と文。左の列は右寄せ（線の側）
      var g = D.el("g", {}, gL), ax = o.left ? lw - 8 : W - lw + 8;
      o.lines.forEach(function(s, j){ D.mtext(g, ax, (o.ly + 6 + fs * 0.95 + j * lh).toFixed(1), (j === 0 ? o.p.n + ". " : "") + s, {"data-part": "label", "data-part-id": mid, "data-part-of": "mark", "data-part-at": "outside", "font-size": fs, "text-anchor": o.left ? "end" : "start"}); });
      o.label = g;
      return o;
    });
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria){
      var ja = /^ja\b/i.test(ctx.lang || "ja");
      var GW = ja ? {tap: "タップ", "double-tap": "ダブルタップ", "long-press": "長押し", "swipe-left": "左へスワイプ", "swipe-right": "右へスワイプ", "swipe-up": "上へスワイプ", "swipe-down": "下へスワイプ"}
        : {tap: "tap", "double-tap": "double-tap", "long-press": "long press", "swipe-left": "swipe left", "swipe-right": "swipe right", "swipe-up": "swipe up", "swipe-down": "swipe down"};
      this.setAttribute("aria-label", (alt || (ja ? "画面" : "Screen")) + (ja ? "：" : ": ") + pl.map(function(p){ var g = GW[p.c.gesture]; return p.n + ". " + (g ? (ja ? "（" + g + "）" : "(" + g + ") ") : "") + String(p.c.text).replace(/\s*\n\s*/g, " "); }).join(ja ? "、" : "; "));
    }
  }
  duration(k){
    var P = this.props, d = 0;
    this.plan().forEach(function(p){ if (p.step === k) d = Math.max(d, p.at + (p.c.gesture ? Math.max(P.dur, P.dur * 0.3 + 1.2) : P.dur)); });
    return d;
  }
  render(k, t, ctx){
    if (!this.items) return;
    var P = this.props, D = base, preview = !!ctx.preview, PV = preview ? base.previewOpacity(this) : 1;
    this.items.forEach(function(o){
      var p = o.p, ahead = preview && p.step > k, now = p.step === k;
      var e = ahead || p.step < k ? 1 : p.step > k ? 0 : D.prog(t, p.at, P.dur);
      // 丸（最初の 3 割）→ 線（次の 4 割）→ 説明（残り）
      var a = Math.min(1, e / 0.3), b = Math.max(0, Math.min(1, (e - 0.3) / 0.4)), c = Math.max(0, Math.min(1, (e - 0.7) / 0.3));
      var op = function(x){ return ahead ? PV : x > 0 ? x : 0; };
      o.dot.setAttribute("fill", now ? "var(--emph)" : "var(--term)");
      o.dot.setAttribute("opacity", op(a).toFixed(3)); o.num.setAttribute("opacity", op(a).toFixed(3));
      if (o.box){ o.box.setAttribute("opacity", (ahead ? PV : now ? a : 0).toFixed(3)); }
      o.line.setAttribute("stroke-dashoffset", (o.len * (1 - (ahead ? 1 : b))).toFixed(1));
      o.line.setAttribute("opacity", (ahead ? PV : b > 0 ? 1 : 0).toFixed(3));
      o.label.setAttribute("opacity", op(c).toFixed(3));
      if (o.g){
        // 指の操作：丸が出た後（a = 1）から。今のステップは動き、前のステップは止まった形（最後の姿）
        var G = o.g, show = ahead ? PV : now ? (a >= 1 ? 1 : 0) : p.step < k ? 1 : 0;
        G.el.setAttribute("opacity", show.toFixed(3));
        var u = now && !ahead ? D.clamp((t - p.at - P.dur * 0.3) / 1.2) : 1;   // 動きの進み（0〜1、1.2 秒）
        if (G.rings.length){
          // 広がる輪：輪 j は j/n だけ遅れて出て、丸から 2.2 倍まで広がりながら消える。止まった形は 1 つの輪（1.6 倍、うすく）
          var nR = G.rings.length;
          G.rings.forEach(function(ring, j){
            var s0 = u >= 1 ? (j === 0 ? 0.6 : -1) : (u - j / nR) * nR / (nR - (nR - 1) * 0.5);
            var on = s0 >= 0 && s0 <= 1;
            ring.setAttribute("r", (20 * (1 + 1.2 * Math.max(0, Math.min(1, s0)))).toFixed(1));
            ring.setAttribute("opacity", (on ? (u >= 1 ? 0.7 : 1 - s0) : 0).toFixed(3));
          });
        } else if (G.arc){
          G.arc.setAttribute("stroke-dashoffset", (G.circ * (1 - u)).toFixed(1));
        } else {
          G.path.setAttribute("stroke-dashoffset", (G.len * (1 - u)).toFixed(1));
          G.head.setAttribute("opacity", (u >= 1 ? 1 : 0).toFixed(3));
          G.dot.setAttribute("cx", D.lerp(G.cx, G.to[0], u).toFixed(1)); G.dot.setAttribute("cy", D.lerp(G.cy, G.to[1], u).toFixed(1));
          G.dot.setAttribute("opacity", (u >= 1 ? 0 : 0.55).toFixed(3));
        }
      }
    });
  }
};
});
