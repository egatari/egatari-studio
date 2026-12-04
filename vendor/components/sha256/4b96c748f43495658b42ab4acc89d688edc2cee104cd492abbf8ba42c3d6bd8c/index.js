// m-fieldmap：欄の対応。書類（源泉徴収票など）の欄と、入力の画面の欄を、番号の付いた枠と線で 1 組ずつ結ぶ
// <m-fieldmap style="height:460px">
//   <img src="figs/slip.png" alt="源泉徴収票（記入例）" width="1200" height="800">
//   <img src="figs/input.png" alt="給与所得の入力の画面" width="1074" height="620">
//   <script type="application/json">{"pairs": [
//     {"from": [0.30, 0.20, 0.22, 0.08], "to": [0.55, 0.32, 0.30, 0.07], "text": "支払金額 → 収入金額"}]}</script>
// （JSON の終わり）</m-fieldmap>
// 画像は子の <img> 2 枚（src・alt・width・height）。1 枚目が写す元（書類）、2 枚目が写す先（画面）。組み立てが作業フォルダの画像を埋め込む。
// from・to は [x, y, 幅, 高さ]：画像の幅と高さに対する割合（0〜1）。layout：row（既定。左に元、右に先）か col（上に元、下に先。縦の写し）
// ステップ k で k 番目の組が出る：元の枠と番号 → 線 → 先の枠と番号。今の組は --emph、前の組は --term（線は --muted）。text は下の帯に今の組だけ
egatariParts.define({name: "fieldmap", version: "2.0.0", requires: {base: "1.3.0"}, element: "m-fieldmap"}, function(deps){
"use strict";
var base = deps.base;
var BIG = 1048576;   // 埋め込んだ画像がこれ（1 MiB）より大きければ size で知らせる（m-callout と同じ）
function imgs(el){ return [].filter.call(el.children, function(x){ return x.localName === "img"; }); }
function rect4(a){ return Array.isArray(a) && a.length === 4 && a.every(function(v){ return typeof v === "number" && isFinite(v); }); }
return class extends base.MotionElement {
  static partName = "fieldmap";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["pairs"], properties: {
      pairs: {type: "array", minItems: 1, items: {type: "object", required: ["from", "to"], properties: {
        from: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4}, to: {type: "array", items: {type: "number"}, minItems: 4, maxItems: 4},
        text: {type: "string"}, step: {type: "integer"}, at: {type: "number"}}}},
      labels: {type: "array", items: {type: "string"}, maxItems: 2}}},
    example: {labels: ["源泉徴収票", "入力の画面"], pairs: [{from: [0.3, 0.2, 0.22, 0.08], to: [0.55, 0.32, 0.3, 0.07], text: "支払金額 → 収入金額"}]},
  };
  static props = {
    layout:     {type: "string", default: "row", doc: "row（左に書類、右に画面）か col（上に書類、下に画面。縦の写し）"},
    "per-step": {type: "number", default: 1, doc: "1 ステップに出す組の数（0 = 全部をステップ 1 で）"},
    dur:        {type: "number", default: 0.9, doc: "1 つの組が出る秒数（元の枠、線、先の枠の順）"},
    size:       {type: "number", default: 28, doc: "下の帯の説明の字の大きさ（px、24 以上）"},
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
    return (this._plan = (d.pairs || []).map(function(c, i){
      var step = c.step !== undefined ? c.step : per > 0 ? Math.floor(i / per) + 1 : 1;
      var j = seen[step] = (seen[step] || 0) + 1;
      return {c: c, n: i + 1, step: step, at: c.at !== undefined ? c.at : +((j - 1) * 0.3).toFixed(3)};
    }));
  }
  mount(ctx){
    var P = this.props, D = base, self = this, pl = this.plan(), ja = /^ja\b/i.test(ctx.lang || "ja");
    this.style.display = "block"; this.style.position = "relative";
    var W = this.clientWidth, H = this.clientHeight, im = imgs(this), d = this.data || {};
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    if (im.length !== 2){ ctx.report("data", "[fieldmap] put two child <img src alt width height>: first the document to copy from, then the screen to type into (found " + im.length + ")"); return; }
    var pics = im.map(function(img, k){
      img.style.display = "none";
      var src = img.getAttribute("src") || "", alt = (img.getAttribute("alt") || "").trim(), which = k ? "second (the screen)" : "first (the document)";
      if (!alt) ctx.report("data", "[fieldmap] the " + which + " <img> needs alt: say what it is (it is read aloud and shown when the image cannot be)");
      var m = /^data:[^,]*?(;base64)?,/i.exec(src);
      if (m){
        var bytes = m[1] ? Math.floor((src.length - m[0].length) * 3 / 4) : src.length - m[0].length;
        if (bytes > BIG) ctx.report("size", "[fieldmap] the " + which + " image is " + (bytes / BIG).toFixed(1) + " MiB inside the lesson file; crop it to the part that matters, or save it smaller (JPEG or WebP, about 1600 px wide) [image bytes=" + bytes + "]");
      }
      var iw = +img.getAttribute("width"), ih = +img.getAttribute("height");
      if (!(iw > 0 && ih > 0)){ ctx.report("data", "[fieldmap] the " + which + " <img> needs width and height (its pixel size), so the boxes land in the right place"); iw = 16; ih = 10; }
      return {src: src, alt: alt, iw: iw, ih: ih};
    });
    var col = P.layout === "col";
    if (P.layout !== "row" && !col) ctx.report("attr", "[fieldmap] layout=\"" + P.layout + "\" is not row or col; row");
    var fs = Math.max(24, P.size), labels = Array.isArray(d.labels) ? d.labels : [];
    var hasText = pl.some(function(p){ return p.c.text; });
    var capH = labels.length ? 40 : 0, barH = hasText ? Math.ceil(fs * 1.3 + 20) : 0, G = col ? 56 : 96;
    var gutL = col ? 24 + 12 * pl.length : 0;   // col：線は画像の左の外を回る（組ごとに 12 px ずつ外へ）
    // 画像の場所：row は横に 2 つ（間 G）、col は縦に 2 つ。上に名前の行（labels）、下に説明の帯
    var top = 0, bottom = H - barH - (barH ? 12 : 0);
    var cells = col ? [{x: gutL, y: top + capH, w: W - 2 * gutL, h: (bottom - top - 2 * capH - G) / 2}, null] : [{x: 0, y: top + capH, w: (W - G) / 2, h: bottom - top - capH}, {x: (W + G) / 2, y: top + capH, w: (W - G) / 2, h: bottom - top - capH}];
    if (col) cells[1] = {x: gutL, y: cells[0].y + cells[0].h + G + capH, w: W - 2 * gutL, h: cells[0].h};
    pics.forEach(function(p, k){
      var c = cells[k], sc = Math.max(0, Math.min(c.w / p.iw, c.h / p.ih));
      p.dw = p.iw * sc; p.dh = p.ih * sc;
      // row：元は右寄せ、先は左寄せ（線が短くなる）。col：上下とも中央
      p.x = col ? c.x + (c.w - p.dw) / 2 : k ? c.x : c.x + c.w - p.dw;
      p.y = col ? (k ? c.y : c.y + c.h - p.dh) : c.y + (c.h - p.dh) / 2;
    });
    if (pics.some(function(p){ return p.dw < 160 || p.dh < 100; })) ctx.report("layout", "[fieldmap] the images are drawn very small (" + pics.map(function(p){ return Math.round(p.dw) + "×" + Math.round(p.dh); }).join(", ") + " px); make the element taller or use layout=\"" + (col ? "row" : "col") + "\"");
    var gI = D.el("g", {}, svg);
    pics.forEach(function(p, k){
      D.el("image", {href: p.src, x: p.x.toFixed(1), y: p.y.toFixed(1), width: p.dw.toFixed(1), height: p.dh.toFixed(1), preserveAspectRatio: "none"}, gI);
      D.el("rect", {x: p.x.toFixed(1), y: p.y.toFixed(1), width: p.dw.toFixed(1), height: p.dh.toFixed(1), fill: "none", stroke: "var(--line)", "stroke-width": 2}, gI);
      if (labels[k]){
        var lx = col ? p.x : k ? p.x : p.x + p.dw, an = col ? "start" : k ? "start" : "end";
        D.mtext(gI, lx.toFixed(1), (p.y - 12).toFixed(1), labels[k], {"font-size": 24, "font-weight": 700, fill: "var(--fg)", "text-anchor": an, "data-part": "label", "data-part-id": "img" + (k + 1), "data-part-at": "outside"});
        if (D.textWidth(labels[k], 24, {font: self, mark: true}) > (col ? W : p.dw + (W - G) / 2 - p.dw)) ctx.report("size", "[fieldmap] the name \"" + labels[k] + "\" is wider than its image");
      }
    });
    var gK = D.el("g", {}, svg), gB = D.el("g", {}, svg), gN = D.el("g", {}, svg), gT = D.el("g", {}, svg);
    var bad = [], dots = [];
    var box = function(p, a, n){
      var x = Math.max(0, Math.min(1, a[0])), y = Math.max(0, Math.min(1, a[1]));
      var w = Math.max(0.005, Math.min(1 - x, a[2])), h = Math.max(0.005, Math.min(1 - y, a[3]));
      if (x !== a[0] || y !== a[1] || w !== a[2] || h !== a[3]) bad.push(n);
      return {x: p.x + x * p.dw, y: p.y + y * p.dh, w: w * p.dw, h: h * p.dh};
    };
    this.items = pl.map(function(q){
      var c = q.c, n = q.n;
      if (!rect4(c.from) || !rect4(c.to)){ ctx.report("data", "[fieldmap] pair " + n + ": from and to are [x, y, width, height] as fractions (0–1) of the image"); return null; }
      var A = box(pics[0], c.from, n), B = box(pics[1], c.to, n), o = {q: q, A: A, B: B};
      // 線：元の枠の、先の側の辺の中点から、先の枠の、元の側の辺の中点へ。row は横向き、col は縦向きの 3 次のベジェ
      var f = function(v){ return v[0].toFixed(1) + "," + v[1].toFixed(1); }, path, p1;
      // 線は画像の上に引かない（画面や書類の字を隠すので）。画像の外だけを通り、枠の高さ（col は枠の高さ）で画像の縁に着く
      if (col){
        // col：書類の左の縁から、画像の左の外（組ごとに外へ）を下りて、画面の左の縁へ
        var gx = Math.min(pics[0].x, pics[1].x) - 12 - 12 * (n - 1), p0 = [pics[0].x, A.y + A.h / 2]; p1 = [pics[1].x, B.y + B.h / 2];
        path = "M" + f(p0) + "H" + gx.toFixed(1) + "V" + p1[1].toFixed(1) + "H" + p1[0].toFixed(1);
      } else {
        // row：書類の右の縁から画面の左の縁へ、横向きの 3 次のベジェ
        var q0 = [pics[0].x + pics[0].dw, A.y + A.h / 2]; p1 = [pics[1].x, B.y + B.h / 2];
        var kk = Math.max(24, (p1[0] - q0[0]) / 2);
        path = "M" + f(q0) + "C" + f([q0[0] + kk, q0[1]]) + " " + f([p1[0] - kk, p1[1]]) + " " + f(p1);
      }
      var ge = D.el("g", {"data-part": "edge", "data-part-id": "link" + n, "data-part-from": "from" + n, "data-part-to": "to" + n}, gK);
      o.line = D.el("path", {"data-part-line": "", d: path, fill: "none", "stroke-width": 3, "stroke-linecap": "round", "stroke-linejoin": "round"}, ge);
      o.len = (o.line.getTotalLength && o.line.getTotalLength()) || 1000;
      o.line.setAttribute("stroke-dasharray", o.len.toFixed(1) + " " + o.len.toFixed(1));
      o.end = D.el("circle", {cx: p1[0].toFixed(1), cy: p1[1].toFixed(1), r: 5}, ge);
      // 枠と番号の丸：丸は枠の左上の角の外（画像の外に出るなら内側）
      [["from", A, pics[0]], ["to", B, pics[1]]].forEach(function(s){
        var id = s[0] + n, R = s[1], pic = s[2], r = 18;
        o[s[0] + "Box"] = D.el("rect", {"data-part": "box", "data-part-id": id, x: R.x.toFixed(1), y: R.y.toFixed(1), width: R.w.toFixed(1), height: R.h.toFixed(1), rx: 4, fill: "none", "stroke-width": 4}, gB);
        // 丸の場所：枠の角（右上・左上・右下・左下の順）に中心を置き、画像の中に収め、前に置いた丸と重ならない最初の角。
        // 欄の名前は左上、数は右下に書かれることが多いので右上から
        var cand = [[R.x + R.w, R.y], [R.x, R.y], [R.x + R.w, R.y + R.h], [R.x, R.y + R.h]].map(function(c){
          return [Math.max(pic.x + r + 2, Math.min(pic.x + pic.dw - r - 2, c[0])), Math.max(pic.y + r + 2, Math.min(pic.y + pic.dh - r - 2, c[1]))];
        });
        var free = function(c){ return dots.every(function(d){ return Math.hypot(d[0] - c[0], d[1] - c[1]) >= 2 * r + 4; }); };
        var at = cand.filter(free)[0];
        if (!at){ at = cand[0]; ctx.report("layout", "[fieldmap] pair " + n + ": no room for its number beside the " + s[0] + " box (numbers overlap)"); }
        dots.push(at);
        var cx = at[0], cy = at[1];
        var g = D.el("g", {}, gN);
        D.el("circle", {"data-part": "mark", "data-part-id": "n" + id, cx: cx.toFixed(1), cy: cy.toFixed(1), r: r, stroke: "var(--bg)", "stroke-width": 3}, g);
        var t = D.el("text", {"data-part": "label", "data-part-id": "n" + id, "data-part-of": "mark", x: cx.toFixed(1), y: (cy + 8).toFixed(1), "font-size": 24, "font-weight": 700, "text-anchor": "middle", fill: "var(--bg)"}, g);
        t.textContent = String(n);
        o[s[0] + "Num"] = g;
      });
      if (c.text){
        o.text = D.el("g", {}, gT);
        var ty = H - barH / 2 + fs * 0.35;
        D.mtext(o.text, (W / 2).toFixed(1), ty.toFixed(1), n + ". " + c.text, {"font-size": fs, "text-anchor": "middle", fill: "var(--fg)", "data-part": "label", "data-part-id": "text" + n, "data-part-at": "outside"});
        if (D.textWidth(n + ". " + c.text, fs, {font: self, mark: true}) > W - 16) ctx.report("size", "[fieldmap] the text of pair " + n + " (\"" + c.text + "\") is wider than the element; shorten it");
      }
      return o;
    }).filter(Boolean);
    if (bad.length) ctx.report("data", "[fieldmap] pair " + bad.filter(function(v, i, a){ return a.indexOf(v) === i; }).join(", ") + ": a box reaches outside its image (fractions 0–1); clamped to the image");
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria){
      var a0 = pics[0].alt || (ja ? "書類" : "Document"), a1 = pics[1].alt || (ja ? "画面" : "Screen");
      this.setAttribute("aria-label", (ja ? "欄の対応：" + a0 + "から" + a1 + "へ。" : "Fields: from " + a0 + " to " + a1 + ". ") +
        pl.map(function(p){ return p.n + (p.c.text ? (ja ? ". " : ". ") + String(p.c.text).replace(/\s*\n\s*/g, " ") : ""); }).join(ja ? "、" : "; "));
    }
  }
  duration(k){
    var P = this.props, d = 0;
    this.plan().forEach(function(p){ if (p.step === k) d = Math.max(d, p.at + P.dur); });
    return d;
  }
  render(k, t, ctx){
    if (!this.items) return;
    var P = this.props, D = base, preview = !!ctx.preview, PV = preview ? base.previewOpacity(this) : 1;
    // 説明の帯に出す組：出ている組（step ≤ k）のうち、説明のあるいちばん後の組（同じステップなら書いた順で後のもの）
    var show = null;
    this.items.forEach(function(o){ if (o.text && o.q.step <= k && (!show || o.q.step >= show.q.step)) show = o; });
    this.items.forEach(function(o){
      var q = o.q, ahead = preview && q.step > k, now = q.step === k;
      var e = ahead || q.step < k ? 1 : q.step > k ? 0 : D.prog(t, q.at, P.dur);
      // 元の枠（最初の 3 割）→ 線（次の 4 割）→ 先の枠（残り）
      var a = Math.min(1, e / 0.3), b = Math.max(0, Math.min(1, (e - 0.3) / 0.4)), c = Math.max(0, Math.min(1, (e - 0.7) / 0.3));
      var op = function(x){ return ahead ? PV : x > 0 ? x : 0; };
      var col = now ? "var(--emph)" : "var(--term)";
      ["fromBox", "toBox"].forEach(function(s){ o[s].setAttribute("stroke", col); });
      [o.fromNum, o.toNum].forEach(function(g){ g.firstChild.setAttribute("fill", col); });
      o.fromBox.setAttribute("opacity", op(a).toFixed(3)); o.fromNum.setAttribute("opacity", op(a).toFixed(3));
      o.line.setAttribute("stroke", now ? "var(--emph)" : "var(--muted)");
      o.end.setAttribute("fill", now ? "var(--emph)" : "var(--muted)");
      o.line.setAttribute("stroke-dashoffset", (o.len * (1 - (ahead ? 1 : b))).toFixed(1));
      o.line.setAttribute("opacity", (ahead ? PV : b > 0 ? 1 : 0).toFixed(3));
      o.end.setAttribute("opacity", op(c).toFixed(3));
      o.toBox.setAttribute("opacity", op(c).toFixed(3)); o.toNum.setAttribute("opacity", op(c).toFixed(3));
      if (o.text) o.text.setAttribute("opacity", (o === show ? (now ? a : 1) : 0).toFixed(3));
    });
  }
};
});
