// m-curves：同じ座標軸に線を 1 本ずつ引く。線の名前は凡例でなく線の端に直接書く
// <m-curves xr="[-3,3]" yr="[0,0.5]" xt="[-2,0,2]" yt="[0,0.2,0.4]" xl="*y*" yl="密度" style="height:380px">
//   <script type="application/json">[{"label":"予測分布","f":"N(x,0,1)"},{"label":"中央値","pts":[[0,0],[0,0.4]],"dash":true}]
//   （JSON の終わり）</m-curves>
// 1 系列 = 1 段階（書いた順。系列の step で変えられ、同じ step の系列は一緒に引く）。f は x の式（Math の関数と N(x,平均,標準偏差) が使える）、pts は点列
// 2.0（Egatari spec §6.1 の部品）：base の MotionElement・el・mtext・prog・previewOpacity、plot の Plot、expr の compile を使い、
// プレイヤーのグローバルは使わない（1.x は式の評価器 egatari-expr を写して持っていた）。破線の mask の id は
// curves-2-2-1-<n>m<系列>：このパーツの名前と版に、このパーツだけの数え（1.x は mc<n>m<系列> で、DECK.Plot の数えを進めていた）
egatariParts.define({name: "curves", version: "2.5.0", requires: {base: "1.3.1", expr: "1.0.0", plot: "1.1.4"}, element: "m-curves"}, function(deps){
"use strict";
var base = deps.base, plot = deps.plot, expr = deps.expr;
var ID = "curves-2-5-0-";   // name and version of this part, dots replaced (spec §6.1 Identifiers)
var count = 0;              // this part's own counter for its ids (deterministic: the order of mounting)
// 線の名前（26px）の下付き・上付きの分の高さ（px）。base 1.1.0 で mtext の下付き・上付きは 24px 以上になり、下付きの字の下端は基線から
// 添字の 0.75 倍まで、上付きの字の上端は 1.4 倍まで届く（Source Sans 3 で測った値。BIZ UDPGothic ではそれぞれ 0.5 倍と 1.2 倍）。
// 字の下の余白（字の 0.12 倍）・上の高さ（0.88 倍）を超える分。記法がなければ 0
function subX(s, fs){ var ss = Math.max(24, Math.round(fs * 0.75)); return /_./.test(s) ? Math.max(0, 0.75 * ss - 0.12 * fs) : 0; }
function supX(s, fs){ var ss = Math.max(24, Math.round(fs * 0.75)); return /\^./.test(s) ? Math.max(0, 1.4 * ss - 0.88 * fs) : 0; }
// equal：横と縦の 1 の長さをそろえた軸（m-contour の equal と同じ意味）。余った幅は右の余白にして図を左に寄せ、余った高さは下に空ける
// （軸を小さい箱に描く。横軸の名前が軸から離れないように）。plot が縦軸の名前のために広げた左の余白は、1 度描いて測る
function equalAxes(el, o, ctx){
  var p = plot.Plot(el, o), m = p.m, dx = Math.abs(o.xr[1] - o.xr[0]), dy = Math.abs(o.yr[1] - o.yr[0]);
  var s = Math.min((p.W - m.l - m.r) / dx, (p.H - m.t - m.b) / dy), w = s * dx, h = s * dy, box = el;
  if (!(s > 0 && isFinite(s))) return p;
  if (Math.min(w, h) < 120) ctx.report("size", "[curves] with equal, the axes are only " + Math.round(w) + " × " + Math.round(h) + " px; make the element larger, or leave equal out when xr and yr differ much");
  p.svg.remove();
  var H = Math.min(p.H, Math.ceil(m.t + h + m.b));
  if (H < p.H){ box = document.createElement("div"); box.style.height = H + "px"; el.appendChild(box); }
  o.m = {l: m.l, r: p.W - m.l - w, t: H - m.b - h, b: m.b};
  return plot.Plot(box, o);
}
return class extends base.MotionElement {
  static partName = "curves";   // the registry name (define meta name), for report prefixes
  // データの形（kit/shape.js）：線の配列。軸（xr yr xt yt xl yl）は属性に書く（JSON の中ではない）
  static shape = {
    schema: {type: "array", items: {type: "object", additionalProperties: false, anyOf: [{required: ["f"]}, {required: ["pts"]}],
      properties: {label: {type: "string"}, f: {type: "string"}, pts: {type: "array", items: {type: "array", items: {type: "number"}, minItems: 2, maxItems: 2}},
        tone: {type: "string"}, step: {type: "integer"}, labelAt: {type: "number"},
        color: {type: "string"}, dash: {type: "boolean"}, xr: {type: "array", items: {type: "number"}, minItems: 2, maxItems: 2},
        area: {type: "array"}, areaLabel: {type: ["string", "array"]},
        at: {type: "number"}, anchor: {enum: ["right", "left", "above", "below", "top", "bottom", "start", "middle", "end"]}, dx: {type: "number"}, dy: {type: "number"}, ly: {type: "number"}}}},
    example: [{label: "需要 D", f: "10 - x"}, {label: "供給 S", f: "2 + x"}, {label: "均衡", pts: [[4, 0], [4, 6]], dash: true}],
    // よくある書き違い（指示の部品の一覧に書く）
    note: {en: "the data is the array itself, not {\"series\": […]}; axes go in attributes (xr=\"[0,10]\" xl=\"…\"); the expression field is f in x (not fn, not u)",
           ja: "データは配列そのもの（{\"series\": […]} ではない）。軸は属性に書く（xr=\"[0,10]\" xl=\"…\"）。式の欄は f で、変数は x（fn・u ではない）"},
  };
  static props = {
    xr: {type: "json", default: [0, 1], doc: "横軸の範囲"}, yr: {type: "json", default: [0, 1], doc: "縦軸の範囲"},
    xt: {type: "json", default: []}, yt: {type: "json", default: []},
    xf: {type: "number", default: undefined, doc: "横軸の目盛りの小数桁"}, yf: {type: "number", default: undefined, doc: "縦軸の目盛りの小数桁"},
    xl: {type: "string", default: ""}, yl: {type: "string", default: ""},
    equal: {type: "bool", default: false, doc: "横と縦の 1 の長さをそろえる（0〜1 どうしなら正方形）"},
    n:   {type: "number", default: 300, doc: "f を描く分割数"},
    dur: {type: "number", default: 1.0, doc: "1 本を引く秒数"},
    lw:  {type: "number", default: 3.5, doc: "線の太さ"},
    size: {type: "number", default: 0, doc: "字の大きさ（24 以上。0 = 既定）"},
  };
  // 系列 i の段階：step（書いてあれば）、なければ i + 1。段階の数はその最大（step がなければ系列の数で、今までと同じ）
  stepOf(s, i){ return s && s.step !== undefined ? s.step : i + 1; }
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var self = this, m = 0;
    (this.data || []).forEach(function(s, i){ m = Math.max(m, self.stepOf(s, i)); });
    return m;
  }
  mount(ctx){
    var P = this.props, D = base, self = this, S = this.data || [];
    this.classList.add("plot"); this.style.display = "block";
    // size：字の大きさ（24 未満は 24 にして知らせる）。0 なら 2.0 と同じ大きさと余白
    var SZ = P.size > 0 ? Math.max(24, P.size) : 0, K = SZ ? SZ / 26 : 1, F = SZ || 26;
    if (P.size > 0 && P.size < 24) ctx.report("attr", "[curves] size " + P.size + " is under 24 px; 24 is used");
    // 字の目盛り（2.4.0）：xt に字（"4月"。i 番目は x = i + 1）か [x, "字"] があれば、目盛りは自分で描く（plot は数だけを書く）
    var XT = Array.isArray(P.xt) ? P.xt : [], named = XT.some(function(v){ return typeof v === "string" || Array.isArray(v); });
    var ticks = named ? XT.map(function(v, i){ return typeof v === "string" ? [i + 1, v] : Array.isArray(v) ? [+v[0], String(v[1] === undefined ? v[0] : v[1])] : [+v, null]; }) : null;
    var axes = {xr: P.xr, yr: P.yr, xt: named ? [] : P.xt, yt: P.yt, xf: P.xf, yf: P.yf, xl: P.xl, yl: P.yl, fs: SZ || undefined, m: {l: Math.round(86 * K), r: 24, t: Math.round(24 * K), b: Math.round(64 * K)}}, p = this.p = P.equal ? equalAxes(this, axes, ctx) : plot.Plot(this, axes);
    if (ticks) {
      // plot 1.1.3 と同じ線と位置（字の大きさ fs のときは 6 + fs 下、なければ 30 下）。数の目盛りは xf の桁で書く
      var ax = p.svg.querySelector(".axes") || p.svg, yb = p.H - p.m.b, dX = SZ ? 6 + SZ : 30;
      ticks.forEach(function(t){
        var x = p.x(t[0]), lab = t[1] !== null ? t[1] : (P.xf !== undefined ? t[0].toFixed(P.xf) : String(t[0])).replace("-", "−");
        D.el("line", {x1: x, y1: yb, x2: x, y2: yb + 6, stroke: "var(--fg)", "stroke-width": 1.5}, ax);
        D.mtext(ax, x, yb + dX, lab, SZ ? {"text-anchor": "middle", "font-size": SZ} : {"text-anchor": "middle"});
      });
    }
    var uid = ID + (++count), defs = D.el("defs", {}, p.svg);
    var N = function(x, m, s){ return Math.exp(-0.5 * Math.pow((x - m) / s, 2)) / (s * Math.sqrt(2 * Math.PI)); };
    var x0 = p.m.l, x1 = p.W - p.m.r, y0 = p.m.t, y1 = p.H - p.m.b;
    // 系列ごとに：点列、線、（破線なら）描く範囲の mask、端の名前
    this.items = S.map(function(s, i){
      var pts;
      var raw;
      if (s.pts){ raw = s.pts; pts = s.pts.map(function(q){ return [p.x(q[0]), p.y(q[1])]; }); }
      else {
        // 式は木にしてから計算する（コードとしては実行しない。Egatari spec §6）。書けない式は SyntaxError で、base が受け止めて札を出す（spec §6.1 Containment）
        var g = expr.compile(s.f, {name: "[" + i + "].f", vars: ["x"], funcs: {N: N}, bareMath: true}), a = s.xr ? s.xr[0] : P.xr[0], b = s.xr ? s.xr[1] : P.xr[1];
        pts = []; raw = [];
        for (var j = 0; j <= P.n; j++){ var v = a + (b - a) * j / P.n, w = g(v); raw.push([v, w]); pts.push([p.x(v), p.y(w)]); }
      }
      // 軸の範囲を書かなかったとき（既定の [0, 1]）に線が範囲の外に出るなら知らせる（切れて平らな線に見えるため。書いた範囲で切るのは意図とみなす）
      [["xr", 0], ["yr", 1]].forEach(function(ax){
        if (self.hasAttribute(ax[0])) return;
        var r = P[ax[0]], lo = Math.min(r[0], r[1]), hi = Math.max(r[0], r[1]), tol = (hi - lo) * 1e-9, vs = raw.map(function(q){ return q[ax[1]]; }).filter(function(v){ return typeof v === "number" && isFinite(v); });
        var out = vs.filter(function(v){ return v < lo - tol || v > hi + tol; });
        if (out.length) ctx.report("range", "[curves] series " + i + " (" + JSON.stringify(s.label || "") + "): " + out.length + " of " + vs.length + " points are outside " + ax[0] + " " + JSON.stringify(r) + " (the default; values from " + +Math.min.apply(null, vs).toPrecision(4) + " to " + +Math.max.apply(null, vs).toPrecision(4) + "), so the line is cut at the edge. Write " + ax[0] + " to cover them");
      });
      // 有限でない点（NaN・±Infinity）は線を切り、有限な区間ごとに M から引き直す（1 つの NaN で線全体が消えない）
      var d = "", pen = false, gap = false;
      pts.forEach(function(q){
        if (isFinite(q[0]) && isFinite(q[1])){ d += (pen ? "L" : "M") + q[0].toFixed(1) + "," + q[1].toFixed(1); pen = true; }
        else { pen = false; gap = true; }
      });
      if (gap) ctx.report("data", "[curves] series " + i + " (" + JSON.stringify(s.label || "") + ") has points that are not finite numbers (NaN or ±Infinity, e.g. log or division by zero); the line is broken there");
      pts = pts.filter(function(q){ return isFinite(q[0]) && isFinite(q[1]); });
      var col = colorOf(s.tone || s.color, i);
      var it = {step: self.stepOf(s, i)};
      if (s.dash){
        // 破線は dasharray を描画に使えないので、同じ線を mask にして引く
        var mk = D.el("mask", {id: uid + "m" + i, maskUnits: "userSpaceOnUse", x: 0, y: 0, width: p.W, height: p.H}, defs);
        it.mpath = D.el("path", {d: d, fill: "none", stroke: "#fff", "stroke-width": P.lw + 6, pathLength: 1, "stroke-dasharray": "1 2"}, mk);
        var gg = D.el("g", {mask: "url(#" + uid + "m" + i + ")", "clip-path": p.clip}, p.svg);
        it.path = D.el("path", {d: d, fill: "none", stroke: col, "stroke-width": P.lw, "stroke-dasharray": "10 8", "stroke-linecap": "butt"}, gg);
        it.draw = it.mpath;
      } else {
        it.path = D.el("path", {d: d, fill: "none", stroke: col, "stroke-width": P.lw, "clip-path": p.clip, pathLength: 1, "stroke-dasharray": "1 2", "stroke-linejoin": "round"}, p.svg);
        it.draw = it.path;
      }
      // 面積（area：[a, b] か [[a, b], …]。null は軸の端）：線と横軸（y = 0、範囲の外なら下の端）のあいだを、その区間だけ薄く塗る。
      // 棄却域・p 値・信頼区間・確率など。線が引き終わってから出る（名前と同じ時に）。areaLabel は区間ごとに中に書く（字の列なら区間の順に）
      if (s.area !== undefined){
        var A = Array.isArray(s.area) && s.area.length && Array.isArray(s.area[0]) ? s.area : [s.area];
        var yb = p.y(Math.max(Math.min(P.yr[0], P.yr[1]), Math.min(Math.max(P.yr[0], P.yr[1]), 0))), ad = "", segs = [];
        A.forEach(function(r){
          if (!Array.isArray(r) || r.length !== 2 || r.some(function(v){ return v !== null && !(typeof v === "number" && isFinite(v)); })){ ctx.report("data", "[curves] series " + i + ": area " + JSON.stringify(r) + " is not [from, to] (numbers, or null for the edge)"); return; }
          var la = p.x(r[0] === null ? P.xr[0] : r[0]), lb = p.x(r[1] === null ? P.xr[1] : r[1]);
          if (la > lb){ var tt = la; la = lb; lb = tt; }
          var seg = pts.filter(function(q){ return isFinite(q[0]) && isFinite(q[1]) && q[0] >= la - 0.01 && q[0] <= lb + 0.01; });
          if (seg.length < 2){ ctx.report("data", "[curves] series " + i + ": area " + JSON.stringify(r) + " has no part of the line in it"); return; }
          ad += "M" + seg[0][0].toFixed(1) + "," + yb.toFixed(1) + seg.map(function(q){ return "L" + q[0].toFixed(1) + "," + q[1].toFixed(1); }).join("") + "L" + seg[seg.length - 1][0].toFixed(1) + "," + yb.toFixed(1) + "Z";
          segs.push({w: seg[seg.length - 1][0] - seg[0][0], seg: seg});
        });
        if (ad){
          it.area = D.el("path", {d: ad, fill: col, "fill-opacity": 0.28, stroke: "none", "clip-path": p.clip, opacity: 0}, p.svg);
          p.svg.insertBefore(it.area, s.dash ? it.path.parentNode : it.path);   // 線の下に
          // 区間の名前：区間の真ん中の上（線より上、字の高さぶん離す）。細い区間でも読めるように線の上に置き、背景色で縁取る
          it.areaLabs = [];
          segs.forEach(function(o, j){
            var t = Array.isArray(s.areaLabel) ? s.areaLabel[j] : s.areaLabel;
            if (!t) return;
            var mid = o.seg[Math.floor(o.seg.length / 2)], top = Math.min.apply(null, o.seg.map(function(q){ return q[1]; }));
            var tx = Math.max(x0 + 4, Math.min(x1 - 4, mid[0])), ty = Math.max(y0 + F, top - 10);
            it.areaLabs.push(D.mtext(p.svg, tx, ty, t, {"text-anchor": "middle", fill: col, stroke: "var(--bg)", "stroke-width": 6, "paint-order": "stroke", "font-size": F, "font-weight": 700, opacity: 0}));
          });
        }
      }
      // 名前の位置：labelAt（横軸の値）の点、なければ描画範囲の中の最後の点。at は labelAt の古い名前（labelAt がないときだけ）
      var inside = pts.filter(function(q){ return q[0] >= x0 - .5 && q[0] <= x1 + .5 && q[1] >= y0 - .5 && q[1] <= y1 + .5; });
      var end = inside.length ? inside[inside.length - 1] : pts[pts.length - 1];
      var lat = s.labelAt !== undefined ? s.labelAt : s.at;
      if (!end){ it.lx = it.ly = it.x0 = it.x1 = 0; it.anchor = "start"; it.col = col; it.label = ""; return it; }   // 有限な点がない：名前は書かない
      if (lat !== undefined){
        var ax = p.x(lat), best = pts[0];
        pts.forEach(function(q){ if (Math.abs(q[0] - ax) < Math.abs(best[0] - ax)) best = q; });
        end = best;
      }
      // anchor：right（点の右から書く）・left（点の左で終わる）・above / below（点の上・下に中央そろえ、約 0.9 字ぶん離す）。
      // start / middle / end は古い書き方（text-anchor そのもの）で、今までどおり
      var an = {top: "above", bottom: "below"}[s.anchor] || s.anchor;   // top / bottom は above / below の別名
      // equal で右が空くときは、線の端の名前を図の右に、点の高さで書く
      var room = P.equal && !an && end[0] > x1 - 160 && end[0] + 10 + D.textWidth(s.label || "", F, {font: self, mark: true}) <= p.W;
      var side = {right: "start", left: "end", above: "middle", below: "middle"}, anchor = side[an] || an || (!room && end[0] > x1 - 160 ? "end" : "start");
      var ly0 = an === "above" ? end[1] - Math.round(14 * K) : an === "below" ? end[1] + Math.round(32 * K) : room ? end[1] + Math.round(9 * K) : end[1] - Math.round(12 * K);
      if (an === "below" && ly0 > y1 - 4) ly0 = end[1] - Math.round(14 * K);   // 下に入らなければ上へ
      it.lx = end[0] + (anchor === "end" ? -8 : anchor === "start" ? 10 : 0) + (s.dx || 0);
      it.ly = (s.ly !== undefined ? p.y(s.ly) : ly0) + (s.dy || 0);
      // 字の幅の見積もり（26px。base の textWidth：テーマの字で測った幅。記法の * _ ^ を除く）
      var w = D.textWidth(s.label || "", F, {font: self, mark: true});
      it.x0 = anchor === "end" ? it.lx - w : anchor === "middle" ? it.lx - w / 2 : it.lx; it.x1 = it.x0 + w;
      it.anchor = anchor; it.col = col; it.label = s.label || "";
      it.pts = pts; it.i = i; it.auto = P.equal && !an && lat === undefined && !room && end[0] > x1 - 160;   // equal で右に入らず、図の中に置いた名前
      return it;
    });
    // 名前どうしが重ならないように、横に重なる名前を下へずらす。先に描く高さ（上は 26、下は横軸の 6 px 上）に収めてから離し、
    // 下に収まらなければ下から上へ押し戻す（目盛りの数字にかからない）。上付きのある名前は上端を、下付きのある名前は下端を
    // その分だけ内に、上の名前の下付き・下の名前の上付きの分だけ間を広げる（記法がなければ今までと同じ）
    var min = Math.round(32 * K), lo = F, hi = y1 - 6, ov = function(u, v){ return u.x0 < v.x1 && v.x0 < u.x1; };
    var loOf = function(it){ return lo + supX(it.label, F); }, hiOf = function(it){ return hi - subX(it.label, F); };
    var gap = function(u, v){ return min + subX(u.label, F) + supX(v.label, F); };   // u が上、v が下
    var g = self.items.filter(function(it){ return it.label; });
    g.forEach(function(it){ it.ly = Math.min(hiOf(it), Math.max(loOf(it), it.ly)); });
    g.sort(function(u, v){ return u.ly - v.ly; });
    g.forEach(function(it, j){
      for (var q = 0; q < j; q++){
        var o = g[q];
        if (ov(it, o) && it.ly - o.ly < gap(o, it)) it.ly = o.ly + gap(o, it);
      }
    });
    for (var j = g.length - 1; j >= 0; j--){
      var it = g[j];
      it.ly = Math.min(hiOf(it), it.ly);
      for (var q = j + 1; q < g.length; q++) if (ov(it, g[q]) && g[q].ly - it.ly < gap(it, g[q])) it.ly = g[q].ly - gap(it, g[q]);
    }
    g.forEach(function(it){ it.ly = Math.max(loOf(it), it.ly); });
    // equal で図の中に置いた名前が線にかかるなら知らせる（字の高さは基線の上 0.8 字ぶん。線は 4 px おきに見る）
    this.items.forEach(function(it){
      if (!it.auto || !it.label) return;
      var on = self.items.some(function(o){
        return (o.pts || []).some(function(q, j){
          var u = o.pts[j - 1] || q, n = Math.max(1, Math.ceil(Math.hypot(q[0] - u[0], q[1] - u[1]) / 4));
          for (var h = 0; h <= n; h++){ var qx = u[0] + (q[0] - u[0]) * h / n, qy = u[1] + (q[1] - u[1]) * h / n; if (qx > it.x0 && qx < it.x1 && qy > it.ly - F * 0.8 && qy < it.ly) return true; }
          return false;
        });
      });
      if (on) ctx.report("layout", "[curves] the name of series " + it.i + " (" + JSON.stringify(it.label) + ") does not fit to the right of the axes and lies on a line; shorten it, make the element wider, or place it with labelAt and anchor");
    });
    this.items.forEach(function(it){
      it.lab = D.mtext(p.svg, it.lx, it.ly, it.label, {"text-anchor": it.anchor, fill: it.col, "font-size": F, "font-weight": 700, opacity: 0});
    });
    // tone：テーマの色の名前か var(--…)。知らない名前は既定の色（series-1..4 の順）にして知らせる
    function colorOf(c, i){
      var def = "var(--series-" + (i % 4 + 1) + ")";
      if (!c) return def;
      if (c.indexOf("var(") === 0) return c;
      var nm = c.replace(/^--/, "");
      if (/^(term|emph|accent2|muted|fg|line|series-[1-4])$/.test(nm)) return "var(--" + nm + ")";
      ctx.report("attr", "[curves] series " + i + ": tone " + JSON.stringify(c) + " is not term, emph, accent2, muted, fg or series-1..4 (" + def.slice(6, -1) + " is used)");
      return def;
    }
  }
  duration(k){ return k >= 1 ? this.props.dur * 0.7 + 0.6 : 0; }
  render(k, t, ctx){
    var dur = this.props.dur, preview = !!ctx.preview, PV = preview ? base.previewOpacity(this) : 0;
    // 先を薄く見せる表示：後の段階の線と名前を、引き終えた形のままテーマの --preview-opacity（なければ 0.45）で描く
    this.items.forEach(function(it){
      if (preview && it.step > k){
        it.draw.setAttribute("stroke-dashoffset", (0).toFixed(4));
        it.path.setAttribute("opacity", PV);
        it.lab.setAttribute("opacity", PV.toFixed(3));
        if (it.area) it.area.setAttribute("opacity", PV.toFixed(3));
        (it.areaLabs || []).forEach(function(e){ e.setAttribute("opacity", PV.toFixed(3)); });
        return;
      }
      var pd = it.step < k ? 1 : it.step === k ? base.prog(t, 0, dur) : 0;
      var pl = it.step < k ? 1 : it.step === k ? base.prog(t, dur * 0.7, 0.6) : 0;
      it.draw.setAttribute("stroke-dashoffset", (1 - pd).toFixed(4));
      it.path.setAttribute("opacity", pd > 0 ? 1 : 0);
      it.lab.setAttribute("opacity", pl.toFixed(3));
      if (it.area) it.area.setAttribute("opacity", pl.toFixed(3));
      (it.areaLabs || []).forEach(function(e){ e.setAttribute("opacity", pl.toFixed(3)); });
    });
  }
};
});
