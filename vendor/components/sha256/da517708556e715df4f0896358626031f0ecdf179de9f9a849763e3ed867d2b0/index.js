// m-focus：写しや大きな図の一部に寄る。ステップ 0 は全体、ステップ k で k 番目の場所へ寄り、名前を下の帯に出す
// <m-focus style="height:460px">
//   <img src="figs/screen.png" alt="申告書の確認の画面" width="2400" height="1500">
//   <script type="application/json">{"views": [
//     {"box": [0.05, 0.10, 0.40, 0.30], "label": "左上：申告する人の名前と住所"},
//     {"box": [0.55, 0.62, 0.40, 0.30], "label": "右下：還付される金額"}]}</script>
// （JSON の終わり）</m-focus>
// 画像は子の <img>（src・alt・width・height）。組み立てが作業フォルダの画像を埋め込む。box は [x, y, 幅, 高さ]：画像の幅と高さに
// 対する割合（0〜1）。寄った場所の縦横比が要素と違えば、場所を真ん中にして要素いっぱいに広げる（場所の外も少し見える）。
// 動き：前の場所から次の場所へ、dur 秒で、見ている範囲（viewBox）を補間する（(k, t) だけで決まる）。寄っている間は右下に全体の
// 小さな図（map）と、今見ている範囲の枠。mark（[x, y, 幅, 高さ]）があれば、その場所の中の大事な所を枠で示す
egatariParts.define({name: "focus", version: "2.0.1", requires: {base: "1.3.0"}, element: "m-focus"}, function(deps){
"use strict";
var base = deps.base;
var BIG = 1048576;   // 埋め込んだ画像がこれ（1 MiB）より大きければ size で知らせる（m-callout と同じ）
function imgOf(el){ return [].filter.call(el.children, function(x){ return x.localName === "img"; })[0] || null; }
function rect4(a){ return Array.isArray(a) && a.length === 4 && a.every(function(v){ return typeof v === "number" && isFinite(v); }); }
return class extends base.MotionElement {
  static partName = "focus";
  // 授業の表示で先を薄く見せる形はない：全体はステップ 0 から見えていて、先のステップは同じ絵に寄るだけ
  static preview = "none";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["views"], properties: {
      views: {type: "array", minItems: 1, items: {type: "object", required: ["box"], properties: {
        box: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4}, mark: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4},
        label: {type: "string"}, step: {type: "integer"}}}}}},
    example: {views: [{box: [0.05, 0.1, 0.4, 0.3], label: "左上：申告する人の名前と住所"}, {box: [0.55, 0.62, 0.4, 0.3], label: "右下：還付される金額"}]},
  };
  static props = {
    dur:  {type: "number", default: 1.2, doc: "次の場所へ寄る秒数"},
    map:  {type: "bool", default: true, doc: "寄っている間、右下に全体の小さな図と今の範囲を出す"},
    size: {type: "number", default: 28, doc: "下の帯の名前の字の大きさ（px、24 以上）"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var m = 0;
    this.plan().forEach(function(p){ m = Math.max(m, p.step); });
    return m;
  }
  plan(){
    if (this._plan) return this._plan;
    var d = this.data || {};
    return (this._plan = (d.views || []).map(function(v, i){ return {v: v, n: i + 1, step: v.step !== undefined ? v.step : i + 1}; }));
  }
  mount(ctx){
    var P = this.props, D = base, self = this, pl = this.plan(), ja = /^ja\b/i.test(ctx.lang || "ja");
    this.style.display = "block"; this.style.position = "relative";
    var W = this.clientWidth, H = this.clientHeight, img = imgOf(this);
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:hidden"}, this);
    if (!img){ ctx.report("data", "[focus] put the picture in as a child <img src alt width height>"); return; }
    img.style.display = "none";
    var src = img.getAttribute("src") || "", alt = (img.getAttribute("alt") || "").trim();
    if (!alt) ctx.report("data", "[focus] the <img> needs alt: say what the picture is (it is read aloud and shown when the image cannot be)");
    var m = /^data:[^,]*?(;base64)?,/i.exec(src);
    if (m){
      var bytes = m[1] ? Math.floor((src.length - m[0].length) * 3 / 4) : src.length - m[0].length;
      if (bytes > BIG) ctx.report("size", "[focus] the picture is " + (bytes / BIG).toFixed(1) + " MiB inside the lesson file; crop it to the part that matters, or save it smaller (JPEG or WebP) [image bytes=" + bytes + "]");
    }
    var iw = +img.getAttribute("width"), ih = +img.getAttribute("height");
    if (!(iw > 0 && ih > 0)){ ctx.report("data", "[focus] the <img> needs width and height (its pixel size), so the places land in the right spot"); iw = 1600; ih = 1000; }
    var fs = Math.max(24, P.size), hasLabel = pl.some(function(p){ return p.v.label; });
    var barH = hasLabel ? Math.ceil(fs * 1.3 + 20) : 0, VH = H - barH;   // 絵の場所（上）と名前の帯（下）
    // 全体の小さな図は絵に重ねない（大事な所を隠すので）：絵の右に列を取り、その下に置く
    var useMap = P.map && pl.length > 0, mw = useMap ? Math.round(Math.min(W * 0.2, 240)) : 0, mh = useMap ? Math.round(mw * ih / iw) : 0;
    if (mh > VH * 0.5){ mh = Math.round(VH * 0.5); mw = Math.round(mh * iw / ih); }
    var PW = useMap ? W - mw - 20 : W;   // 絵の幅
    this.geo = {W: PW, VH: VH, iw: iw, ih: ih};
    // 場所 → 見る範囲（画像の px）：場所を真ん中にし、要素の縦横比まで広げる。画像の外に出れば中へずらす（画像より大きければ真ん中）
    var asp = PW / VH, bad = [];
    var view = function(b, n){
      if (!rect4(b)){ ctx.report("data", "[focus] view " + n + ": box is [x, y, width, height] as fractions (0–1) of the picture"); return null; }
      var x = Math.max(0, Math.min(1, b[0])), y = Math.max(0, Math.min(1, b[1])), w = Math.max(0.01, Math.min(1 - x, b[2])), h = Math.max(0.01, Math.min(1 - y, b[3]));
      if (x !== b[0] || y !== b[1] || w !== b[2] || h !== b[3]) bad.push(n);
      var cx = (x + w / 2) * iw, cy = (y + h / 2) * ih, vw = w * iw, vh = h * ih;
      if (vw / vh < asp) vw = vh * asp; else vh = vw / asp;
      var fit = function(c, len, full){ return len >= full ? full / 2 : Math.max(len / 2, Math.min(full - len / 2, c)); };
      cx = fit(cx, vw, iw); cy = fit(cy, vh, ih);
      return {x: cx - vw / 2, y: cy - vh / 2, w: vw, h: vh, src: [x, y, w, h]};
    };
    // ステップ 0：全体（要素の縦横比まで広げた全体）
    var all = iw / ih < asp ? {x: (iw - ih * asp) / 2, y: 0, w: ih * asp, h: ih} : {x: 0, y: (ih - iw / asp) / 2, w: iw, h: iw / asp};
    this.all = all;
    this.views = pl.map(function(p){ var r = view(p.v.box, p.n); if (r) r.p = p; return r; }).filter(Boolean);
    if (bad.length) ctx.report("data", "[focus] view " + bad.join(", ") + ": a box reaches outside the picture (fractions 0–1); clamped");
    // 寄った場所の画素が足りなければ、ぼやけるので知らせる（要素の幅に対して、画像の px が 0.75 倍より少ない）
    this.views.forEach(function(r){
      var px = r.w;   // 見る範囲の幅（画像の px）
      if (px < PW * 0.75) ctx.report("size", "[focus] view " + r.p.n + " shows " + Math.round(px) + " px of the picture across " + Math.round(PW) + " px, so it will look blurred; use a larger picture (a screenshot at full size) or a wider box");
    });
    // 絵：入れ子の svg の viewBox を動かして寄る（画像は 1 回だけ置く）
    // 絵と枠は 1 つの群に入れ、小さな図が出ていない間（ステップ 0 など）は要素の真ん中へずらす（右の列を空けたままにしない。2.0.1）
    var gP = this.picG = D.el("g", {}, svg);
    this.shift = (W - PW) / 2;
    var inner = D.el("svg", {x: 0, y: 0, width: PW, height: VH, preserveAspectRatio: "xMidYMid meet", viewBox: all.x + " " + all.y + " " + all.w + " " + all.h}, gP);
    D.el("rect", {x: all.x, y: all.y, width: all.w, height: all.h, fill: "var(--bg)"}, inner);
    D.el("image", {href: src, x: 0, y: 0, width: iw, height: ih, preserveAspectRatio: "none"}, inner);
    this.inner = inner;
    // 大事な所の枠（mark）：寄った場所の中に、画像の座標で。線の太さは要素の px で 4 px になるよう、描くときに決める
    this.marks = this.views.map(function(r){
      var mk = r.p.v.mark;
      if (mk === undefined) return null;
      if (!rect4(mk)){ ctx.report("data", "[focus] view " + r.p.n + ": mark is [x, y, width, height] as fractions (0–1) of the picture"); return null; }
      return D.el("rect", {"data-part": "box", "data-part-id": "mark" + r.p.n, x: mk[0] * iw, y: mk[1] * ih, width: mk[2] * iw, height: mk[3] * ih, rx: 4, fill: "none", stroke: "var(--emph)", opacity: 0}, inner);
    });
    D.el("rect", {x: 0.5, y: 0.5, width: PW - 1, height: VH - 1, fill: "none", stroke: "var(--line)", "stroke-width": 2}, gP);
    // 全体の小さな図（右下）と今の範囲の枠
    this.mapG = null;
    if (useMap && this.views.length){
      var mx = W - mw - 4, my = VH - mh - 4, g = D.el("g", {opacity: 0}, svg);
      D.el("rect", {x: mx - 4, y: my - 4, width: mw + 8, height: mh + 8, rx: 6, fill: "var(--bg)", stroke: "var(--line)", "stroke-width": 2}, g);
      D.el("image", {href: src, x: mx, y: my, width: mw, height: mh, preserveAspectRatio: "none"}, g);
      this.mapR = D.el("rect", {x: mx, y: my, width: mw, height: mh, fill: "none", stroke: "var(--emph)", "stroke-width": 3}, g);
      this.mapG = g; this.mapK = {x: mx, y: my, s: mw / iw};
    }
    // 名前の帯
    this.labels = this.views.map(function(r){
      if (!r.p.v.label) return null;
      var t = D.mtext(svg, (W / 2).toFixed(1), (H - barH / 2 + fs * 0.35).toFixed(1), String(r.p.v.label), {"font-size": fs, "text-anchor": "middle", fill: "var(--fg)", opacity: 0, "data-part": "label", "data-part-id": "label" + r.p.n, "data-part-at": "outside"});
      if (D.textWidth(String(r.p.v.label), fs, {font: self, mark: true}) > W - 16) ctx.report("size", "[focus] the label of view " + r.p.n + " (\"" + r.p.v.label + "\") is wider than the element; shorten it");
      return t;
    });
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria){
      var labs = this.views.map(function(r){ return r.p.v.label; }).filter(Boolean);
      this.setAttribute("aria-label", (alt || (ja ? "図" : "Picture")) + (labs.length ? (ja ? "。寄って見る所：" : ". Close-ups: ") + labs.join(ja ? "、" : "; ") : ""));
    }
  }
  duration(k){ return this.views && this.views.some(function(r){ return r.p.step === k; }) ? this.props.dur : 0; }
  // ステップ k で見ている場所（なければ全体）。同じステップの場所が 2 つ以上なら最後のもの
  at(k){
    var cur = null;
    (this.views || []).forEach(function(r){ if (r.p.step <= k && (!cur || r.p.step >= cur.p.step)) cur = r; });
    return cur;
  }
  render(k, t, ctx){
    if (!this.views) return;
    var D = base, P = this.props, G = this.geo;
    var cur = this.at(k), prev = this.at(k - 1);
    var a = cur || this.all, b = cur && cur.p.step === k ? (prev || this.all) : a;
    var e = cur && cur.p.step === k ? D.prog(t, 0, P.dur) : 1;
    // 範囲の補間：大きさは比で（log で）補間すると、寄るときに速さがそろう
    var lw = Math.exp(D.lerp(Math.log(b.w), Math.log(a.w), e)), lh = lw * G.VH / G.W;
    var cx = D.lerp(b.x + b.w / 2, a.x + a.w / 2, e), cy = D.lerp(b.y + b.h / 2, a.y + a.h / 2, e);
    var v = {x: cx - lw / 2, y: cy - lh / 2, w: lw, h: lh};
    this.inner.setAttribute("viewBox", v.x.toFixed(2) + " " + v.y.toFixed(2) + " " + v.w.toFixed(2) + " " + v.h.toFixed(2));
    var s = G.W / v.w;   // 画像の 1 px が要素の何 px か
    var self = this;
    this.marks.forEach(function(mk, j){
      if (!mk) return;
      var r = self.views[j], on = cur === r ? (r.p.step === k ? Math.max(0, (e - 0.6) / 0.4) : 1) : 0;
      mk.setAttribute("stroke-width", (4 / s).toFixed(3));
      mk.setAttribute("opacity", on.toFixed(3));
    });
    this.labels.forEach(function(l, j){
      if (!l) return;
      var r = self.views[j], on = cur === r ? (r.p.step === k ? Math.min(1, e / 0.3) : 1) : 0;
      l.setAttribute("opacity", on.toFixed(3));
    });
    if (this.mapG){
      var zoomed = Math.max(0, Math.min(1, (this.all.w / v.w - 1) / 0.25));   // 全体より 1.25 倍以上寄っていれば出す
      this.mapG.setAttribute("opacity", zoomed.toFixed(3));
      this.picG.setAttribute("transform", "translate(" + (this.shift * (1 - zoomed)).toFixed(1) + ",0)");
      var K = this.mapK, cl = function(x, lo, hi){ return Math.max(lo, Math.min(hi, x)); };
      var x0 = cl(v.x, 0, G.iw), y0 = cl(v.y, 0, G.ih), x1 = cl(v.x + v.w, 0, G.iw), y1 = cl(v.y + v.h, 0, G.ih);
      this.mapR.setAttribute("x", (K.x + x0 * K.s).toFixed(1)); this.mapR.setAttribute("y", (K.y + y0 * K.s).toFixed(1));
      this.mapR.setAttribute("width", Math.max(2, (x1 - x0) * K.s).toFixed(1)); this.mapR.setAttribute("height", Math.max(2, (y1 - y0) * K.s).toFixed(1));
    }
  }
};
});
