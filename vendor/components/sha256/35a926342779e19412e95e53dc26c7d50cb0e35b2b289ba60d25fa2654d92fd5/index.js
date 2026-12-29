// m-bars：棒を段階ごとに 0 から伸ばす（縦棒・横棒。系列が 2 つ以上なら組の棒）。値の数字は棒の端に直接書く
// <m-bars unit="億円" style="height:400px"><script type="application/json">
//   {"series": [{"label": "売上"}],
//    "groups": [{"label": "1 年目", "value": 1.2}, {"label": "3 年目", "values": [9.8], "tone": "emph"}]}
// （JSON の終わり）</m-bars>
// 段階：既定は組 1 つ = 1 段階（per-step で n 組ずつ、組の step で直接）。軸・目盛り・組の名前は段階 0 から見える
// scale：[{"step": 3, "max": 200}] で、その段階の始めに値の軸の上限を動かす（対数で補間。前の上限までの範囲は薄い帯で残す）。
//        上限を超える棒は軸の上端で止まり、上限が広がるにつれて伸びる（「軸を突き抜ける」見せ方）
// 値の数字は伸びきってから出す（途中の値を読ませない）。count="true" なら伸びに合わせて数え上げる
// stack="true"：組の値を横に並べず 1 本に積み上げる（積み上げ棒）。下の系列から順に色が満ちていき、合計を棒の端に、
//              それぞれの値を単位なしで区切りの中に（入るときだけ）書く。系列の名前は最後の組の棒の右（横棒なら最初の組の棒の上）に書く
// stack="percent"：積み上げ棒の各組を 100 % にそろえ、区切りの中に % を書く（軸は 0〜100 %、端の合計は書かない）
// 負の値（積み上げでない棒）：値の軸に 0 を含め、0 の基線から下（横棒は左）へ伸ばす。値の数字は棒の端の外側（下・左）に書く
// line：単位の違う量の折れ線（雨温図）。左が線の軸、右が棒の軸。左右の目盛りの本数をそろえ、格子は 1 組
// mirror="true"：系列 2 つを真ん中の列から左右へ背中合わせに（人口ピラミッド）。配列の最初の組がいちばん下
// 2.0（Egatari spec §6.1 の部品）：base の MotionElement・el・mtext・prog・lerp・previewOpacity を使い、プレイヤーのグローバルは使わない。
// 要素が小さすぎるときは ctx.report で知らせる（1.x の console.warn("m-bars: …") の代わり）
egatariParts.define({name: "bars", version: "2.2.0", requires: {base: "1.3.1"}, element: "m-bars"}, function(deps){
"use strict";
var base = deps.base, LINE = 1.6;   // 折れ線を左から右へ引く秒数
function nice(v){ var e = Math.pow(10, Math.floor(Math.log10(v))), x = v / e;
  return [1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].filter(function(s){ return s >= x - 1e-9; })[0] * e; }
function tickStep(M){ var r = M / 4.5, e = Math.pow(10, Math.floor(Math.log10(r))), x = r / e;
  return (x <= 1 ? 1 : x <= 2 ? 2 : x <= 2.5 ? 2.5 : x <= 5 ? 5 : 10) * e; }
function decs(s){ var k = 0; while (Math.abs(s * Math.pow(10, k) - Math.round(s * Math.pow(10, k))) > 1e-6 && k < 6) k++; return k; }
function maxDecs(vs){ return Math.max.apply(null, vs.map(decs).concat([0])); }
function toneOf(t){ return /^(term|emph|muted|accent2|fg|series-[1-4])$/.test(t) ? "var(--" + t + ")" : "var(--term)"; }
// 目盛りの間隔として切りがよいか（1・2・2.5・5 × 10 の何乗か）
function round1(s){ var x = s / Math.pow(10, Math.floor(Math.log10(s) + 1e-9)); return [1, 2, 2.5, 5, 10].some(function(q){ return Math.abs(x - q) < 1e-6; }); }
function whole(x){ return Math.abs(x - Math.round(x)) < 1e-6; }
function seq(lo, step, n){ var a = []; for (var i = 0; i <= n; i++) a.push(+(lo + i * step).toFixed(8)); return a; }
// n 等分で lo〜hi を含む、いちばん狭い切りのよい範囲
function fitRange(lo, hi, n, zero){
  var span = Math.max(hi - lo, Math.abs(hi) * 1e-3, 1e-9), e = Math.pow(10, Math.floor(Math.log10(span / n)) - 1);
  for (;; e *= 10) for (var q = 0; q < 4; q++){
    var st = [1, 2, 2.5, 5][q] * e, a = zero ? 0 : Math.floor(lo / st + 1e-9) * st;
    if (a + n * st >= hi - 1e-9 * span) return {lo: +a.toFixed(8), hi: +(a + n * st).toFixed(8), step: st, fill: span / (n * st)};
  }
}
// 左右の軸：目盛りの本数 n を両側でそろえる。書いた max と range は動かさない。書いていない側だけを決める。
// 両方書いてあって、どの n でも両側が切りのよい目盛りにならなければ、棒の軸の目盛りだけに格子を引き、合う範囲を知らせる
function dualAxes(max, top, range, vals, room){
  var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals), best = null, cap = Math.max(2, Math.min(10, room));
  for (var n = 2; n <= cap; n++){
    var b = max ? (round1(max / n) ? {lo: 0, hi: max, step: max / n, fill: 1} : null) : fitRange(0, top, n, true);
    var l = range ? (round1((range[1] - range[0]) / n) && whole(range[0] / ((range[1] - range[0]) / n)) ? {lo: range[0], hi: range[1], step: (range[1] - range[0]) / n, fill: 1} : null) : fitRange(Math.min(0, lo), hi, n);
    if (!b || !l) continue;
    var score = b.fill * l.fill - 0.12 * Math.abs(n - 4.5);
    if (!best || score > best.score + 1e-9) best = {n: n, b: b, l: l, score: score};
  }
  var out;
  if (best) out = {M: best.b.hi, lo: best.l.lo, hi: best.l.hi, bt: seq(0, best.b.step, best.n), lt: seq(best.l.lo, best.l.step, best.n), same: true};
  else {
    var M = max || nice(top * 1.12), R = range || [Math.min(0, lo), hi], bs = tickStep(M), ls = tickStep(R[1] - R[0]), i0 = Math.ceil(R[0] / ls - 1e-9);
    out = {M: M, lo: R[0], hi: R[1], bt: seq(0, bs, Math.floor(M / bs + 1e-9)), lt: seq(i0 * ls, ls, Math.floor(R[1] / ls + 1e-9) - i0), same: false};
    // 直し方：書いた max のままで合う範囲があればそれ（いちばん狭いもの）、なければ max も切りのよい数に
    var f = null;
    for (var k = 2; k <= cap; k++) if (round1(M / k)){ var q = fitRange(R[0], R[1], k); if (!f || q.fill > f.r.fill) f = {M: M, r: q}; }
    if (!f){ var c = Math.min(4, cap); f = {M: fitRange(0, M, c, true).hi, r: fitRange(R[0], R[1], c)}; }
    out.report = "max " + M + " and line range [" + R + "] cannot share round ticks, so the grid follows the bars only; for example use max " + f.M + " with range [" + f.r.lo + ", " + f.r.hi + "]";
  }
  if (top > out.M * 1.0001) out.report = (out.report ? out.report + ". " : "") + "a bar (" + top + ") is over max " + out.M + "; raise max";
  if (lo < out.lo - 1e-9 || hi > out.hi + 1e-9) out.report = (out.report ? out.report + ". " : "") + "the line (" + lo + " to " + hi + ") leaves its range [" + out.lo + ", " + out.hi + "]; widen range";
  return out;
}
// 0 からの軸 1 本：上限と目盛りの間隔（上限がちょうど目盛りになる数を先に選ぶ）
function zeroAxis(max, top){
  var best = null;
  [4, 5, 3, 6, 2].forEach(function(n){
    var f = max ? (round1(max / n) ? {hi: max, step: max / n, fill: 1} : null) : fitRange(0, top, n, true);
    if (f && (!best || f.fill > best.fill + 1e-9)) best = f;
  });
  return best || {hi: max, step: tickStep(max)};
}
return class extends base.MotionElement {
  static partName = "bars";   // the registry name (define meta name), for report prefixes
  // データの形（kit/shape.js）
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["groups"], properties: {
      groups: {type: "array", minItems: 1, items: {type: "object", anyOf: [{required: ["value"]}, {required: ["values"]}], properties: {
        label: {type: "string"}, value: {type: "number"}, values: {type: "array", items: {type: "number"}}, err: {type: ["number", "array"]}, step: {type: "integer"}, at: {type: "number"}, tone: {type: "string"}, show: {type: "string", enum: ["value"]}}}},
      line: {type: "object", required: ["label", "unit", "values"], properties: {label: {type: "string"}, unit: {type: "string"}, values: {type: "array", minItems: 1, items: {type: ["number", "null"]}},
        range: {type: "array", minItems: 2, maxItems: 2, items: {type: "number"}}, digits: {type: "integer"}, tone: {type: "string"}, step: {type: "integer"}}},
      sig: {type: "array", items: {type: "object", required: ["from", "to"], properties: {from: {type: "integer"}, to: {type: "integer"}, group: {type: "integer"}, label: {type: "string"}, step: {type: "integer"}}}},
      series: {type: "array", items: {type: "object", properties: {label: {type: "string"}, tone: {type: "string"}}}},
      scale: {type: "array", items: {type: "object", required: ["step"], properties: {step: {type: "integer"}, max: {type: "number"}, at: {type: "number"}}}},
      max: {type: "number"}}},
    example: {series: [{label: "売上"}], groups: [{label: "1 年目", value: 1.2}, {label: "2 年目", value: 3.4}]},
  };
  static props = {
    orient:     {type: "string", default: "v", doc: "v（縦棒）か h（横棒。順位や比較に）"},
    max:        {type: "number", default: 0, doc: "値の軸の上限（0 = 自動。scale があれば最初の上限）"},
    unit:       {type: "string", default: "", doc: "値の単位（数字の後ろに付ける。億円、%、社 など）"},
    digits:     {type: "number", default: 0, doc: "値の小数桁"},
    "per-step": {type: "number", default: 1, doc: "1 ステップに出す組の数（0 = 全部をステップ 1 で）"},
    dur:        {type: "number", default: 0.8, doc: "1 本が伸びる秒数"},
    stagger:    {type: "number", default: 0.15, doc: "同じステップの組の出だしのずれ（秒）"},
    count:      {type: "bool", default: false, doc: "値の数字を伸びに合わせて数え上げる"},
    ticks:      {type: "bool", default: true, doc: "値の軸の目盛りと格子"},
    zoom:       {type: "number", default: 1.6, doc: "scale で上限を動かす秒数"},
    al:         {type: "string", default: "", doc: "値の軸の名前"},
    stack:      {type: "bool", default: false, doc: "組の値を 1 本に積み上げる（積み上げ棒）。\"percent\" なら各組を 100 % にそろえる"},
    mark:       {type: "string", default: "bar", doc: "bar（棒）か dot（点。平均と誤差棒を、0 からの棒にせずに見せる）"},
    mirror:     {type: "bool", default: false, doc: "系列 2 つを真ん中の列から左右へ背中合わせに（人口ピラミッド）。最初の組がいちばん下"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var m = 0;
    this.plan().groups.forEach(function(g){ m = Math.max(m, g.step); });
    (this.plan().scale).forEach(function(s){ m = Math.max(m, s.step); });
    (this.plan().sig).forEach(function(s){ m = Math.max(m, s.step); });
    if (this.plan().line) m = Math.max(m, this.plan().line.step);
    return m;
  }
  // 組の段階と開始時刻、上限の動き（mount の前にも steps が要るので、データだけから決める）
  plan(){
    if (this._plan) return this._plan;
    var d = this.data || {}, P = this.props, per = P["per-step"], seen = {}, mir = P.mirror, stag = P.stagger;
    // 背中合わせは組が多い（5 歳ごとで 21 組）ので、書かなければ全部をステップ 1 で、ずれも小さく
    if (mir){ if (this.getAttribute("per-step") === null) per = 0; if (this.getAttribute("stagger") === null) stag = 0.03; }
    var groups = (d.groups || []).map(function(g, i){
      var vals = Array.isArray(g.values) ? g.values : [g.value];
      var step = g.step !== undefined ? g.step : per > 0 ? Math.floor(i / per) + 1 : 1;
      var j = seen[step] = (seen[step] || 0) + 1;
      var o = {g: g, vals: vals.map(Number), step: step, at: g.at !== undefined ? g.at : +((j - 1) * stag).toFixed(3)};
      // 誤差棒：err は数（± その値）か [下, 上]（区間の端そのもの）。values の組では系列ごとの並び（数 1 つなら全部の系列に）
      if (g.err !== undefined && g.err !== null){
        var ePer = Array.isArray(g.values) ? (Array.isArray(g.err) ? g.err : o.vals.map(function(){ return g.err; })) : [g.err];
        o.errs = o.vals.map(function(v, k){
          var x = ePer[k];
          if (x === undefined || x === null) return null;
          if (Array.isArray(x)) return x.length === 2 && isFinite(+x[0]) && isFinite(+x[1]) ? [Math.min(+x[0], +x[1]), Math.max(+x[0], +x[1])] : null;
          return isFinite(+x) ? [v - Math.abs(+x), v + Math.abs(+x)] : null;
        });
      }
      return o;
    });
    var scale = (d.scale || []).map(function(s){ return {step: s.step, max: +s.max, at: s.at || 0}; })
      .sort(function(a, b){ return a.step - b.step; });
    // 有意差の括弧の段階と出る時刻：既定は、つなぐ組のうち後に出る組の段階で、その棒の値が出てから
    var sig = (Array.isArray(d.sig) && !P.stack ? d.sig : []).map(function(sg){
      var gi = sg.group !== undefined ? [sg.group] : [sg.from, sg.to], gs = gi.map(function(i){ return groups[i]; }).filter(Boolean);
      var step = sg.step !== undefined ? sg.step : Math.max.apply(null, gs.map(function(g){ return g.step; }).concat([1]));
      var at = Math.max.apply(null, gs.filter(function(g){ return g.step === step; }).map(function(g){ return g.at + 0.1 * (g.vals.length - 1); }).concat([0])) + P.dur + 0.35;
      return {sg: sg, step: step, at: +at.toFixed(3)};
    });
    // 折れ線：使えない組み合わせと数の合わない値は描かずに知らせる（mount）。既定は棒の最後のステップの次
    var line = null, why = this.lineProblem(d, groups);
    if (d.line && !why) line = {step: d.line.step !== undefined ? d.line.step : Math.max.apply(null, groups.map(function(g){ return g.step; })) + 1};
    return (this._plan = {groups: groups, scale: mir || line ? [] : scale, sig: mir || line ? [] : sig, line: line, why: why});
  }
  lineProblem(d, groups){
    var P = this.props, L = d.line;
    if (!L) return "";
    if (P.mirror || P.orient === "h" || P.stack || P.mark === "dot") return "line is for vertical, unstacked bars (no orient=\"h\", stack, mark=\"dot\" or mirror); the line is not drawn";
    if (d.scale && d.scale.length || d.sig && d.sig.length || groups.some(function(g){ return g.errs; })) return "line cannot be combined with scale, sig or err; the line is not drawn";
    if (groups.some(function(g){ return g.vals.length !== 1; }) || d.series && d.series.length > 1) return "line needs bars of one series; the line is not drawn";
    if (groups.some(function(g){ return g.vals[0] < 0; })) return "line needs bars of 0 or more; the line is not drawn";
    if (L.values.length !== groups.length) return "line has " + L.values.length + " values for " + groups.length + " groups; write one per group (null = a gap). The line is not drawn";
    if (!L.values.some(function(v){ return v !== null; })) return "line has no values; it is not drawn";
    if (L.range && !(L.range[0] < L.range[1])) return "line range must be [low, high]; the line is not drawn";
    return "";
  }
  mount(ctx){
    var P = this.props, D = base, self = this, d = this.data || {}, pl = this.plan();
    this.style.display = "block"; this.style.position = "relative";
    this._ctx = ctx; this._lang = ctx.lang;
    if (pl.why) ctx.report("data", "[bars] " + pl.why);
    if (P.mirror) return this.mountMirror(ctx);
    var W = this.clientWidth, H = this.clientHeight, hor = P.orient === "h";
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    var series = d.series && d.series.length ? d.series : [{}];
    var ns = Math.max(series.length, Math.max.apply(null, pl.groups.map(function(g){ return g.vals.length; }).concat([1])));
    // 積み上げ棒では、軸と端の数字は組の合計で決める
    var st = P.stack, sum = function(g){ return g.vals.reduce(function(a, v){ return a + Math.max(0, v); }, 0); };
    // stack="percent"：各組を 100 % にそろえる
    var pct = this.pct = st && this.getAttribute("stack") === "percent";
    var tops = function(g){ return pct ? [100] : st ? [sum(g)] : g.errs ? g.vals.concat([].concat.apply([], g.errs.filter(Boolean))) : g.vals; };
    var dot = P.mark === "dot" && !st, sigs = !st && !hor && Array.isArray(d.sig) ? d.sig : [];
    if (st && (P.mark === "dot" || pl.groups.some(function(g){ return g.errs; }))) ctx.report("data", "[bars] err and mark=\"dot\" are for unstacked bars; they are not drawn on stacked bars");
    if ((st || hor) && Array.isArray(d.sig) && d.sig.length) ctx.report("data", "[bars] sig brackets are drawn on vertical, unstacked bars only");
    var all = [].concat.apply([], pl.groups.map(tops));
    // 軸の上限：scale の最初の段階より前に出る棒が収まるように
    var first = pl.scale.length ? pl.scale[0].step : Infinity;
    var early = [].concat.apply([], pl.groups.filter(function(g){ return g.step < first; }).map(tops));
    // 負の値があれば（積み上げでない棒）、軸は 0 を含み、0 より下の範囲 N をとる（N は下で枠の大きさから決める）
    var mn = st ? 0 : Math.min.apply(null, all.concat([0]));
    this.neg = mn < 0; this.N = 0;
    if (this.neg){
      var pmax = Math.max.apply(null, (early.length ? early : all).concat([0]));
      this.M0 = P.max || d.max || (pmax > 0 ? nice(pmax * 1.12) : 0);
      this.levels = [this.M0].concat(pl.scale.map(function(s){ return s.max || nice(Math.max(Math.max.apply(null, all), 1e-9) * 1.12); }));
    } else {
    this.M0 = pct ? 100 : P.max || d.max || nice(Math.max.apply(null, (early.length ? early : all).concat([1e-9])) * 1.12);
    this.levels = [this.M0].concat(pl.scale.map(function(s){ return s.max || nice(Math.max.apply(null, all) * 1.12); }));
    }
    pl.scale.forEach(function(s, i){ s.max = self.levels[i + 1]; });
    var ln = this.line = pl.line ? d.line : null;
    // 余白：横棒は組の名前の幅、縦棒は値の軸の目盛り（字の幅は base の textWidth：テーマの字で測った幅。mk は mtext で書く字）
    var est = function(s, size, mk){ return D.textWidth(s, size, {font: self, mark: !!mk}); };
    var longest = Math.max.apply(null, pl.groups.map(function(g){ return Math.max.apply(null, String(g.g.label || "").split("\n").map(function(s){ return est(s, 26, true); })); }).concat([0]));
    var valW = Math.max.apply(null, all.map(function(v){ return est(self.fmt(v), 26); }).concat([0]));
    var lines = Math.max.apply(null, pl.groups.map(function(g){ return String(g.g.label || "").split("\n").length; }).concat([1]));
    var m = this.m = hor ? {l: Math.min(W * 0.42, longest + 24), r: valW + 24, t: P.al ? 40 : 8, b: P.ticks ? 44 : 8}
                         : {l: P.ticks ? 24 + est(this.fmtTick(this.levels[this.levels.length - 1], 1), 24) + (P.al ? 36 : 0) : 16, r: 16, t: ns > 1 ? 80 : 44, b: 18 + 30 * lines};
    // 積み上げ棒：系列の名前を縦棒は右に、横棒は最初の棒の上に書くので、その分をあける
    var serW = Math.max.apply(null, series.map(function(sr){ return est(sr.label || "", 24, true); }).concat([0]));
    if (st && hor && ns > 1) m.t = Math.max(m.t, P.al ? 40 : 36);
    if (st && !hor){ m.t = 44; if (ns > 1 && serW) m.r = serW + 30; }
    // 折れ線：左が線の軸、右が棒の軸。軸の名前（と単位）は軸の上に横書き
    if (ln){
      m.t = 76; this.y0 = m.t; this.y1 = H - m.b;
      this.dual = dualAxes(P.max || d.max || 0, Math.max.apply(null, all), ln.range, ln.values.filter(function(v){ return v !== null; }), Math.floor((this.y1 - this.y0) / 30));
      this.M0 = this.dual.M; this.levels = [this.M0];
      var tw = function(vs){ return Math.max.apply(null, vs.map(function(v){ return est(self.fmt(v, maxDecs(vs), ""), 24); }).concat([0])); };
      m.l = P.ticks ? 14 + tw(this.dual.lt) : 16; m.r = P.ticks ? 14 + tw(this.dual.bt) : 16;
      if (this.dual.report) ctx.report("data", "[bars] " + this.dual.report);
      if (!P.unit || !(P.al || series[0].label)) ctx.report("data", "[bars] with line, name the bars' axis too: al (or the series label) and unit");
    }
    if (sigs.length){ m.t += 44 * sigs.length; this.y0 = m.t; }
    this.x0 = m.l; this.x1 = W - m.r; this.y0 = m.t; this.y1 = H - m.b;
    // 要素が小さすぎる（高さを書き忘れて 0 px など）：大きさが負にならないように、枠を 0 にして知らせる
    if (this.x1 < this.x0 || this.y1 < this.y0){
      ctx.report("size", "[bars] the element (" + W + "×" + H + " px) is too small for the bars; give it a size, e.g. style=\"height:380px\"");
      this.x1 = Math.max(this.x0, this.x1); this.y1 = Math.max(this.y0, this.y1);
    }
    this.len = hor ? this.x1 - this.x0 : this.y1 - this.y0;
    if (this.neg){
      // 0 より下の範囲：いちばん下の棒の端の外に値の数字が入るだけあける（縦棒 40 px、横棒は数字の幅 + 24 px）
      var room = hor ? valW + 24 : 40, fr = Math.min(0.6, room / Math.max(1, this.len));
      this.N = nice((-mn + fr * this.M0) / (1 - fr));
      // 縦棒：負の目盛りの字の幅だけ左をあける
      if (!hor && P.ticks){
        var nl = 24 + est(this.fmtTick(-this.N, decs(tickStep(this.M0 + this.N))), 24) + (P.al ? 36 : 0);
        if (nl > m.l){ m.l = nl; this.x0 = m.l; if (this.x1 < this.x0) this.x1 = this.x0; }
      }
    }
    // 前の上限までの範囲（上限を動かす間だけ）
    this.band = D.el("rect", {fill: "var(--term-tint)", opacity: 0}, svg);
    // 目盛り：上限ごとに 1 組。上限が動く間は前の組を薄くし、次の組を濃くする
    var gT = D.el("g", {}, svg);
    this.tickSets = !P.ticks ? [] : ln ? [this.mountAxes(gT, gridOf())] : this.levels.map(function(M){
      var st = tickStep(self.neg ? M + self.N : M), dec = decs(st);
      var out = [];
      for (var i = 1; i * st <= M * 1.0001; i++){
        var v = +(i * st).toFixed(8);
        out.push({v: v, grid: D.el("line", {stroke: "var(--line)", "stroke-width": 1.2}, gT),
          text: D.el("text", {"font-size": 24, "text-anchor": hor ? "middle" : "end", style: "font-variant-numeric:tabular-nums"}, gT), label: self.fmtTick(v, dec)});
      }
      // 負の側の目盛り（負の値があるときだけ）
      if (self.neg) for (var i2 = 1; i2 * st <= self.N * 1.0001; i2++){
        var v2 = -(+(i2 * st).toFixed(8));
        out.push({v: v2, grid: D.el("line", {stroke: "var(--line)", "stroke-width": 1.2}, gT),
          text: D.el("text", {"font-size": 24, "text-anchor": hor ? "middle" : "end", style: "font-variant-numeric:tabular-nums"}, gT), label: self.fmtTick(v2, dec)});
      }
      out.forEach(function(o){ o.text.textContent = o.label; });
      return out;
    });
    // 0 の目盛りと基線（いつも出す）
    if (P.ticks && !ln){
      var z = D.el("text", {"font-size": 24, "text-anchor": hor ? "middle" : "end"}, gT);
      z.textContent = pct ? "0%" : "0";
      this.zeroT = z;
      if (hor){ z.setAttribute("x", this.x0); z.setAttribute("y", this.y1 + 32); } else { z.setAttribute("x", this.x0 - 10); z.setAttribute("y", this.y1 + 8); }
    }
    if (P.al && !ln){
      if (hor) D.mtext(svg, this.x1, this.y0 - 14, P.al, {"text-anchor": "end", fill: "var(--muted)"});
      else D.mtext(svg, 20, (this.y0 + this.y1) / 2, P.al, {"text-anchor": "middle", fill: "var(--muted)", transform: "rotate(-90 20 " + (this.y0 + this.y1) / 2 + ")"});
    }
    var gB = D.el("g", {}, svg), gE = pl.groups.some(function(g){ return g.errs; }) || dot ? D.el("g", {}, svg) : null, gL = D.el("g", {}, svg);
    if (hor) this.baseL = D.el("line", {x1: this.x0, y1: this.y0, x2: this.x0, y2: this.y1, stroke: "var(--fg)", "stroke-width": 1.5}, svg);
    else this.baseL = D.el("line", {x1: this.x0, y1: this.y1, x2: this.x1, y2: this.y1, stroke: "var(--fg)", "stroke-width": 1.5}, svg);
    // 組と棒の位置（組の幅は枠の 64%、棒は組の幅を系列で分ける）
    var n = pl.groups.length || 1, cross = hor ? this.y1 - this.y0 : this.x1 - this.x0, slot = cross / n;
    var bw = Math.min(hor ? 56 : 96, slot * 0.64 / (st ? 1 : ns));
    this.bars = [];
    this.stacks = null;
    if (st) this.stacks = pl.groups.map(function(o, i){
      var c = (hor ? self.y0 : self.x0) + slot * (i + 0.5), cum = 0, raw = sum(o);
      String(o.g.label || "").split("\n").forEach(function(s, j, a){
        if (hor) D.mtext(gL, self.x0 - 12, c + 8 + (j - (a.length - 1) / 2) * 30, s, {"text-anchor": "end", "font-size": 26});
        else D.mtext(gL, c, self.y1 + 34 + j * 30, s, {"text-anchor": "middle", "font-size": 26});
      });
      var segs = o.vals.map(function(v, j){
        v = Math.max(0, v);
        if (pct) v = raw > 0 ? v / raw * 100 : 0;
        var col = tone(series[j] && series[j].tone || (ns > 1 ? "series-" + (j % 4 + 1) : "term"));
        var sg = {v: v, j: j, from: cum, col: col, rect: D.el("rect", {rx: 3, fill: col, opacity: 0}, gB),
          val: D.el("text", {"font-size": 24, "font-weight": 700, "text-anchor": "middle", fill: "var(--bg)", opacity: 0, style: "font-variant-numeric:tabular-nums"}, gL)};
        // 区切りの中の値は単位を付けない（単位は端の合計に付く）
        sg.val.textContent = self.fmt(v, undefined, pct ? "%" : "");
        // 太字 24 px の数字の幅（base の textWidth。字の読み込みを待たない）
        sg.vw = est(sg.val.textContent, 24);
        cum += v;
        return sg;
      });
      var tot = D.el("text", {"font-size": 26, "font-weight": 700, "text-anchor": hor ? "start" : "middle", fill: o.g.tone ? tone(o.g.tone) : "var(--fg)", opacity: 0, style: "font-variant-numeric:tabular-nums"}, gL);
      return {o: o, c: c, segs: segs, total: cum, tot: tot};
    });
    // 系列の名前：縦棒は最後の組の棒の右、横棒は最初の組の棒の上に、区切りの真ん中にそろえて書く（重なれば離す）
    this.serLabs = [];
    if (st && ns > 1){
      var ref = hor ? this.stacks[0] : this.stacks[this.stacks.length - 1];
      ref.segs.forEach(function(sg){
        if (!series[sg.j] || !series[sg.j].label) return;
        self.serLabs.push({sg: sg, ref: ref, el: D.mtext(gL, 0, 0, series[sg.j].label, {"text-anchor": hor ? "middle" : "start", "font-size": 24, "font-weight": 700, fill: sg.col, opacity: 0}), w: est(series[sg.j].label, 24, true)});
      });
    }
    if (!st) this.groups = pl.groups.map(function(o, i){
      var c = (hor ? self.y0 : self.x0) + slot * (i + 0.5);
      var lab = String(o.g.label || "").split("\n").map(function(s, j, a){
        return hor ? D.mtext(gL, self.x0 - 12, c + 8 + (j - (a.length - 1) / 2) * 30, s, {"text-anchor": "end", "font-size": 26})
                   : D.mtext(gL, c, self.y1 + 34 + j * 30, s, {"text-anchor": "middle", "font-size": 26});
      });
      o.vals.forEach(function(v, j){
        var col = tone(o.g.tone || series[j] && series[j].tone || (ns > 1 || ln ? "series-" + (j % 4 + 1) : "term"));
        var off = (j - (ns - 1) / 2) * (bw + 4);
        var b = {o: o, v: v, j: j, c: c + off, col: col,
          rect: D.el("rect", {rx: 3, fill: col}, gB),
          val: D.el("text", {"font-size": 26, "font-weight": 700, "text-anchor": hor ? (v < 0 ? "end" : "start") : "middle", fill: o.g.tone ? col : "var(--fg)", style: "font-variant-numeric:tabular-nums"}, gL)};
        // 誤差棒（--fg の線と両端の短い横線）と点（mark="dot"：棒の代わりに値の位置の円）
        var er = o.errs && o.errs[j];
        if (er) b.err = {lo: er[0], hi: er[1], path: D.el("path", {d: "", fill: "none", stroke: "var(--fg)", "stroke-width": 2.5, "stroke-linecap": "round"}, gE)};
        if (dot){ b.dot = D.el("circle", {r: 11, fill: col, stroke: "var(--bg)", "stroke-width": 2}, gE); b.rect.setAttribute("display", "none"); }
        // 系列の名前は最初の組の棒の上（横棒なら右）に直接書く（凡例は作らない）
        if (i === 0 && ns > 1 && series[j] && series[j].label) b.ser = D.mtext(gL, 0, 0, series[j].label, {"text-anchor": hor ? (v < 0 ? "end" : "start") : "middle", "font-size": 24, "font-weight": 700, fill: col});
        self.bars.push(b);
      });
      return {o: o, lab: lab};
    });
    this.bw = bw;
    this.hor = hor;
    if (ln) this.mountLine(svg, gL, series[0], tone, est);
    // 有意差の括弧：組 from と to（group を書けば、その組の中の系列 from と to）の棒の上に、括弧と印（既定は *）
    var G = pl.groups;
    this.sigs = sigs.map(function(sg, si){
      var pick = function(gi, j){ return self.bars.filter(function(b){ return b.o === G[gi] && (j === undefined || b.j === j); }); };
      var A = sg.group !== undefined ? pick(sg.group, sg.from) : pick(sg.from), B = sg.group !== undefined ? pick(sg.group, sg.to) : pick(sg.to);
      if (!A.length || !B.length){ ctx.report("data", "[bars] sig " + JSON.stringify(sg) + " names a group or series that is not there"); return null; }
      var lo = sg.group !== undefined ? G[sg.group] : G[Math.min(sg.from, sg.to)], hi2 = sg.group !== undefined ? G[sg.group] : G[Math.max(sg.from, sg.to)];
      var inBetween = self.bars.filter(function(b){ var i = G.indexOf(b.o); return i >= G.indexOf(lo) && i <= G.indexOf(hi2); });
      return {a: A, b: B, span: inBetween, step: pl.sig[si].step, at: pl.sig[si].at,
        path: D.el("path", {d: "", fill: "none", stroke: "var(--fg)", "stroke-width": 2.5}, gL),
        text: (function(){ var t = D.el("text", {"font-size": 28, "font-weight": 700, "text-anchor": "middle"}, gL); t.textContent = sg.label !== undefined ? sg.label : "*"; return t; })()};
    }).filter(Boolean);
    // 読み上げ：最後の形（すべての組の値）を 1 文で。作者の aria-label があればそれを使う（上書きしない）
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria) this.setAttribute("aria-label", this.summary(/^ja\b/i.test(ctx.lang || "ja"), series));
    function gridOf(){ return {bar: tone(series[0].tone || "series-1"), line: tone(ln.tone || "series-2")}; }
    function tone(t){ return toneOf(t); }
  }
  // 最後の形を 1 文で（読み上げの名前）：「売上（億円）：1 年目 1.2億円、3 年目 9.8億円」。系列が 2 つ以上なら組ごとに「系列 値」を並べ、
  // 積み上げ棒は合計も、100 % の積み上げ棒は % を書く。組が 12 より多ければ初めの 12 組と組の数
  summary(ja, series){
    var self = this, P = this.props, pl = this.plan(), pct = this.pct, st = P.stack;
    var names = series.map(function(sr){ return sr.label || ""; }).filter(Boolean);
    var head = P.al || names.join(ja ? "・" : ", ") || (ja ? "棒グラフ" : "Bar chart");
    if (P.unit && !pct) head += ja ? "（" + P.unit + "）" : " (" + P.unit + ")";
    var one = function(o){
      var raw = o.vals.reduce(function(a, v){ return a + Math.max(0, v); }, 0);
      var vs = o.vals.map(function(v, j){
        var x = pct ? self.fmt(raw > 0 ? Math.max(0, v) / raw * 100 : 0, undefined, "%") : self.fmt(st ? Math.max(0, v) : v);
        var er = !st && o.errs && o.errs[j];
        if (er) x += ja ? "（" + self.fmt(er[0]) + "〜" + self.fmt(er[1]) + "）" : " (" + self.fmt(er[0]) + " to " + self.fmt(er[1]) + ")";
        return (o.vals.length > 1 && series[j] && series[j].label ? series[j].label + " " : "") + x;
      });
      var lab = String(o.g.label || "").replace(/\s*\n\s*/g, " ");
      return (lab ? lab + " " : "") + vs.join(ja ? "・" : ", ") + (st && !pct && o.vals.length > 1 ? (ja ? "（計 " : " (total ") + self.fmt(raw) + (ja ? "）" : ")") : "");
    };
    var all = P.mirror || pl.line, gs = (all ? pl.groups : pl.groups.slice(0, 12)).map(one);
    if (pl.groups.length > 12 && !all) gs.push(ja ? "…（全 " + pl.groups.length + " 組）" : "… (" + pl.groups.length + " groups)");
    // 有意差の括弧：「1 組と 2 組の差 *」
    var name = function(gi, j){ var g = pl.groups[gi]; if (!g) return "?"; var l = String(g.g.label || "").replace(/\s*\n\s*/g, " "); return j !== undefined && series[j] && series[j].label ? (l ? l + " " : "") + series[j].label : l; };
    var sg = st || P.orient === "h" ? [] : pl.sig.map(function(x){
      var a = x.sg.group !== undefined ? name(x.sg.group, x.sg.from) : name(x.sg.from), b = x.sg.group !== undefined ? name(x.sg.group, x.sg.to) : name(x.sg.to);
      return ja ? a + "と" + b + "の差 " + (x.sg.label !== undefined ? x.sg.label : "*") : "difference between " + a + " and " + b + " " + (x.sg.label !== undefined ? x.sg.label : "*");
    });
    var ls = "";
    if (pl.line){
      var L = this.data.line;
      ls = (ja ? "。" : ". ") + L.label + (ja ? "（" + L.unit + "）：" : " (" + L.unit + "): ") + pl.groups.map(function(o, i){
        var v = L.values[i]; return String(o.g.label || i + 1).replace(/\s*\n\s*/g, " ") + " " + (v === null ? (ja ? "なし" : "none") : self.fmt(v, L.digits !== undefined ? L.digits : decs(v), L.unit)); }).join(ja ? "、" : "; ");
    }
    return head + (ja ? "：" : ": ") + gs.join(ja ? "、" : "; ") + (sg.length ? (ja ? "。" : ". ") + sg.join(ja ? "、" : "; ") : "") + ls;
  }
  // 数の書き方：3 桁ごとのカンマ、小数桁、単位
  fmt(v, digits, unit){
    var dg = digits !== undefined ? digits : this.props.digits;
    var s = Math.abs(v).toFixed(dg).split("."), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (v < 0 ? "−" : "") + i + (s[1] ? "." + s[1] : "") + (unit !== undefined ? unit : this.props.unit);
  }
  fmtTick(v, dec){ return this.fmt(v, dec, this.pct ? "%" : ""); }
  // ---- 折れ線（line）：軸。目盛りの並びを返す（棒の側。線の側は gT にそのまま描く）
  mountAxes(gT, col){
    var D = base, self = this, U = this.dual, L = this.line, bd = maxDecs(U.bt), ld = maxDecs(U.lt), y = this.liney = function(v){ return self.y1 - (v - U.lo) / (U.hi - U.lo) * self.len; };
    U.lt.forEach(function(v){
      var a = {x: self.x0 - 10, y: (y(v) + 8).toFixed(1), "font-size": 24, "text-anchor": "end", fill: col.line, style: "font-variant-numeric:tabular-nums"};
      if (v === 0 && U.lo < 0) a.style += ";font-weight:700";
      D.el("text", a, gT).textContent = self.fmt(v, ld, "");
      if (!U.same) D.el("line", {x1: self.x0 - 7, x2: self.x0, y1: y(v).toFixed(1), y2: y(v).toFixed(1), stroke: col.line, "stroke-width": 2}, gT);
    });
    return U.bt.map(function(v){
      var o = {v: v, grid: D.el("line", {stroke: "var(--line)", "stroke-width": 1.2}, gT),
        text: D.el("text", {"font-size": 24, "text-anchor": "start", fill: col.bar, style: "font-variant-numeric:tabular-nums"}, gT)};
      o.text.textContent = self.fmt(v, bd, "");
      return o;
    });
  }
  mountLine(svg, gL, sr, tone, est){
    var D = base, self = this, L = this.line, P = this.props, ja = /^ja\b/i.test(this._lang || "ja"), U = this.dual;
    this.liney = function(v){ return self.y1 - (v - U.lo) / (U.hi - U.lo) * self.len; };
    var nm = function(l, u){ return l + (u ? (ja ? "（" + u + "）" : " (" + u + ")") : ""); };
    var ln = nm(L.label, L.unit), bn = nm(P.al || sr.label || "", P.unit), W = this.clientWidth, lc = tone(L.tone || "series-2"), bc = tone(sr.tone || "series-1");
    D.mtext(svg, 0, 26, ln, {"font-size": 24, style: "font-weight:700", fill: lc});
    D.mtext(svg, W, 26, bn, {"font-size": 24, style: "font-weight:700", "text-anchor": "end", fill: bc});
    if (est(ln, 24, true) + est(bn, 24, true) + 16 > W) this._ctx.report("size", "[bars] the two axis names do not fit side by side; shorten them or widen the element");
    this.leads = D.el("g", {}, svg);
    var g = D.el("g", {}, svg);
    // 値の並び（null で切れる）。線は地の色で縁取り、棒の上でも見分けられるように
    this.pts = L.values.map(function(v, i){ return v === null ? null : {x: self.bars[i].c, y: self.liney(v)}; });
    this.halo = D.el("path", {d: "", fill: "none", stroke: "var(--bg)", "stroke-width": 9, "stroke-linejoin": "round", "stroke-linecap": "round"}, g);
    this.path = D.el("path", {d: "", fill: "none", stroke: lc, "stroke-width": 4, "stroke-linejoin": "round", "stroke-linecap": "round"}, g);
    this.dots = this.pts.map(function(p){ return p && D.el("circle", {cx: p.x.toFixed(1), cy: p.y.toFixed(1), r: 7, fill: lc, stroke: "var(--bg)", "stroke-width": 2}, g); });
    // 値の数字は線より上の層に
    var gV = D.el("g", {}, svg);
    this.bars.forEach(function(b){ gV.appendChild(b.val); b.val.setAttribute("font-size", 24); });
    this.placeValues();
    // 組の名前：隣と近ければ 24 px に
    var sl = (this.x1 - this.x0) / this.bars.length;
    this.groups.forEach(function(q){ q.lab.forEach(function(e){ if (est(e.textContent, 26) > sl - 8) e.setAttribute("font-size", 24); }); });
  }
  renderLine(k, t, PV, preview){
    var s = this.plan().line.step, ahead = preview && s > k, f = s < k || ahead ? 1 : s > k ? 0 : base.prog(t, 0, LINE), P = this.pts, d = "", x0 = this.bars[0].c, X = x0 + f * (this.bars[this.bars.length - 1].c - x0);
    for (var i = 0; f > 0 && i < P.length; i++){
      var p = P[i], q = P[i + 1];
      if (!p || p.x > X + 1e-6) continue;
      if (!P[i - 1]) d += "M" + p.x.toFixed(1) + "," + p.y.toFixed(1);
      if (q){ var e = Math.min(1, (X - p.x) / (q.x - p.x)); if (e > 0) d += "L" + (p.x + e * (q.x - p.x)).toFixed(1) + "," + (p.y + e * (q.y - p.y)).toFixed(1); }
    }
    var op = ahead ? PV : f > 0 ? 1 : 0;
    this.halo.setAttribute("d", d); this.path.setAttribute("d", d);
    this.halo.setAttribute("opacity", ahead ? 0 : op); this.path.setAttribute("opacity", op);
    this.dots.forEach(function(c, i){ if (c) c.setAttribute("opacity", f > 0 && P[i].x <= X + 1e-6 ? op : 0); });
  }
  // 棒の値（"show": "value" の組）：棒のすぐ上。線・点・隣の棒・ほかの値にかかるなら棒の中の上の端、それも無理なら上へずらす。
  // 線の値と取り違えないように、単位を付けて棒の色で書く。置き場所は最後の形で 1 度だけ決める（どのステップでも同じ所）
  placeValues(){
    var self = this, taken = [];
    this.bars.forEach(function(b){
      b.val.setAttribute("opacity", 0);
      if (b.o.g.show !== "value") return;
      var s = self.fmt(b.v), w = base.textWidth(s, 24, {font: self}) + 8, x = Math.max(self.x0 + w / 2, Math.min(self.x1 - w / 2, b.c));
      var topOf = function(q){ return self.y1 - Math.min(1.04, q.v / self.M0) * self.len; }, top = topOf(b);
      var hit = function(y0, y1){   // 字の箱（上端 y0、下端 y1）に何かがかかるか
        return taken.some(function(q){ return Math.abs(q.x - x) < (q.w + w) / 2 && q.y0 < y1 + 4 && q.y1 > y0 - 4; })
          || self.bars.some(function(q){ return q !== b && Math.abs(q.c - x) < (self.bw + w) / 2 && topOf(q) < y1 + 2; })
          || self.pts.some(function(p, i){
            if (p && Math.abs(p.x - x) < w / 2 + 8 && p.y > y0 - 8 && p.y < y1 + 8) return true;
            var q = self.pts[i + 1]; if (!p || !q) return false;
            var a = Math.max(p.x, x - w / 2), c = Math.min(q.x, x + w / 2); if (a > c) return false;
            var ya = p.y + (a - p.x) / (q.x - p.x) * (q.y - p.y), yc = p.y + (c - p.x) / (q.x - p.x) * (q.y - p.y);
            return Math.max(ya, yc) > y0 - 4 && Math.min(ya, yc) < y1 + 4;
          });
      };
      var y = top - 8, inside = false;
      if (hit(y - 20, y + 2)){
        if (w <= self.bw && self.y1 - top > 34 && !hit(top + 6, top + 30)){ y = top + 27; inside = true; }
        else while (y > self.y0 - 20 && hit(y - 20, y + 2)) y -= 2;
        if (!inside && hit(y - 20, y + 2)) self._ctx.report("size", "[bars] no free place for the value of " + String(b.o.g.label || "").replace(/\s*\n\s*/g, " ") + "; show fewer values or raise max");
      }
      taken.push({x: x, w: w, y0: y - 20, y1: y + 2});
      b.val.setAttribute("x", x.toFixed(1)); b.val.setAttribute("y", y.toFixed(1));
      b.val.style.fill = inside ? "var(--bg)" : b.col;
      // 棒から離して置いた値は、細い線で棒の上の端とつなぐ
      if (!inside && top - y > 30) b.lead = base.el("line", {x1: x.toFixed(1), x2: b.c.toFixed(1), y1: (y + 5).toFixed(1), y2: top.toFixed(1), stroke: b.col, "stroke-width": 2, opacity: 0}, self.leads);
      if (!inside){ b.val.setAttribute("stroke", "var(--bg)"); b.val.setAttribute("stroke-width", 6); b.val.setAttribute("stroke-linejoin", "round"); b.val.setAttribute("paint-order", "stroke"); }
    });
  }
  // ---- 背中合わせ（mirror）：真ん中の列に組の名前、1 つ目の系列が左へ、2 つ目が右へ。上限は左右で同じ
  mountMirror(ctx){
    var P = this.props, D = base, self = this, d = this.data || {}, pl = this.plan(), W = this.clientWidth, H = this.clientHeight, ja = /^ja\b/i.test(ctx.lang || "ja");
    var series = d.series || [], G = pl.groups, bad = function(m){ ctx.report("data", "[bars] " + m); };
    if (series.length !== 2 || G.some(function(o){ return o.vals.length !== 2; })) bad("mirror needs exactly 2 series and 2 values per group");
    if (this.getAttribute("orient") === "v") bad("mirror draws horizontal bars; remove orient=\"v\"");
    if (P.stack || P.mark === "dot" || d.scale && d.scale.length || d.sig && d.sig.length || G.some(function(o){ return o.errs; })) bad("mirror cannot be combined with stack, mark=\"dot\", scale, sig or err; they are ignored");
    if (G.some(function(o){ return o.vals.some(function(v){ return v < 0; }); })) bad("mirror takes values of 0 or more on both sides (do not write the left side as negative); negative values are drawn as 0");
    var est = function(s, size, mk){ return D.textWidth(s, size, {font: self, mark: !!mk}); };
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    var val = function(o, j){ return Math.max(0, +o.vals[j] || 0); }, name = function(o){ return String(o.g.label || "").replace(/\s*\n\s*/g, " "); };
    var top = Math.max.apply(null, G.map(function(o){ return Math.max(val(o, 0), val(o, 1)); }).concat([1e-9]));
    var ax = zeroAxis(P.max || d.max || 0, top), M = this.M0 = ax.hi, st = ax.step, dec = decs(st);
    if (top > M * 1.0001) bad("a value (" + top + ") is over max " + M + "; raise max");
    var shown = G.filter(function(o){ return o.g.show === "value"; });
    var vw = Math.max.apply(null, [].concat.apply([], shown.map(function(o){ return [est(self.fmt(val(o, 0)), 24), est(self.fmt(val(o, 1)), 24)]; })).concat([0]));
    var cw = Math.max.apply(null, G.map(function(o){ return est(name(o), 24, true); }).concat([0])) + 28, side = Math.max(P.ticks ? est(this.fmt(M, dec, ""), 24) / 2 : 0, vw ? vw + 12 : 0, 4);
    var y0 = 40, y1 = H - (P.ticks ? 40 : 8) - (P.al ? 32 : 0), len = (W - cw) / 2 - side;
    if (len < 60 || y1 - y0 < 60){
      ctx.report("size", "[bars] the element (" + W + "×" + H + " px) is too small for the bars; give it a size, e.g. style=\"height:460px\"");
      len = Math.max(0, len); y1 = Math.max(y0, y1);
    }
    var cL = (W - cw) / 2, cR = (W + cw) / 2, col = [0, 1].map(function(j){ return toneOf(series[j] && series[j].tone || (j ? "series-3" : "series-1")); });
    this.mir = {len: len, M: M, cL: cL, cR: cR};
    // 格子と目盛り：左右とも正の数。狭ければ間引く
    if (P.ticks){
      var tick = seq(0, st, Math.floor(M / st + 1e-9)), tw = Math.max.apply(null, tick.map(function(v){ return est(self.fmt(v, dec, ""), 24); })), ev = 1;
      while (ev < tick.length && st * ev / M * len < tw + 14) ev++;
      tick.forEach(function(v, i){
        [cL - v / M * len, cR + v / M * len].forEach(function(x){
          D.el("line", {x1: x.toFixed(1), x2: x.toFixed(1), y1: y0, y2: y1, stroke: "var(--line)", "stroke-width": 1.2}, svg);
          if (i % ev === 0) D.el("text", {x: x.toFixed(1), y: y1 + 30, "font-size": 24, "text-anchor": "middle", style: "font-variant-numeric:tabular-nums"}, svg).textContent = self.fmt(v, dec, "");
        });
      });
    }
    // 2 つ目の既定は series-3（series-2 は --emph と同じ色のテーマがあり、組の tone: emph と見分けられない）
    // 系列の名前（と単位）は、それぞれの側の真ん中の上に。凡例は作らない
    var unit = P.unit ? (ja ? "（" + P.unit + "）" : " (" + P.unit + ")") : "";
    [0, 1].forEach(function(j){ if (series[j] && series[j].label) D.mtext(svg, j ? cR + len / 2 : cL - len / 2, 26, series[j].label + (P.al ? "" : unit), {"font-size": 26, style: "font-weight:700", "text-anchor": "middle", fill: col[j]}); });
    if (P.al) D.mtext(svg, W / 2, y1 + (P.ticks ? 62 : 32), P.al + unit, {"font-size": 24, "text-anchor": "middle", fill: "var(--muted)"});
    // 組：配列の最初がいちばん下
    var n = G.length || 1, slot = (y1 - y0) / n, bh = Math.min(56, slot > 8 ? slot - Math.max(2, slot * 0.14) : slot * 0.8);
    var gB = D.el("g", {}, svg), gL = D.el("g", {}, svg);
    [cL, cR].forEach(function(x){ D.el("line", {x1: x, x2: x, y1: y0, y2: y1, stroke: "var(--fg)", "stroke-width": 1.5}, svg); });
    this.rows = G.map(function(o, i){
      var c = y1 - slot * (i + 0.5);
      return {o: o, c: c, bars: [0, 1].map(function(j){
        var f = o.g.tone ? toneOf(o.g.tone) : col[j];
        return {v: val(o, j), rect: D.el("rect", {y: (c - bh / 2).toFixed(1), height: bh.toFixed(1), fill: f}, gB), f: f};
      })};
    });
    // 名前：入る間隔で間引く。残す順は、いちばん下、値を書く組、色を付けた組、決まった間隔の組
    var step = Math.max(1, Math.ceil(28 / slot)), kept = [];
    var take = function(i){ if (kept.some(function(q){ return q !== i && Math.abs(q - i) * slot < 27; })) return false; if (kept.indexOf(i) < 0) kept.push(i); return true; };
    take(0);
    var lost = [];
    G.forEach(function(o, i){ if (o.g.show === "value" && !take(i)) lost.push(name(o)); });
    G.forEach(function(o, i){ if (o.g.tone) take(i); });
    G.forEach(function(o, i){ if (i % step === 0) take(i); });
    kept.forEach(function(i){ D.mtext(gL, W / 2, self.rows[i].c + 8.5, name(G[i]), {"font-size": 24, "text-anchor": "middle"}); });
    if (lost.length) ctx.report("size", "[bars] groups with show too close to each other for their names and values: " + lost.join(", ") + "; show fewer or make the element taller");
    this.rows.forEach(function(r, i){
      if (r.o.g.show !== "value" || kept.indexOf(i) < 0) return;
      r.bars.forEach(function(b, j){
        // 字は棒より背が高いので、上下の隣の棒より外に置く
        b.out = Math.max.apply(null, self.rows.filter(function(q){ return Math.abs(q.c - r.c) < bh / 2 + 13; }).map(function(q){ return Math.min(q.bars[j].v, M); })) / M * len;
        b.val = D.el("text", {"font-size": 24, "font-weight": 700, "text-anchor": j ? "start" : "end", y: (r.c + 8.5).toFixed(1), fill: r.o.g.tone ? b.f : "var(--fg)", stroke: "var(--bg)", "stroke-width": 6, "stroke-linejoin": "round", "paint-order": "stroke", style: "font-variant-numeric:tabular-nums"}, gL);
      });
    });
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria) this.setAttribute("aria-label", this.summary(ja, series));
  }
  renderMirror(k, t, ctx){
    var P = this.props, D = base, self = this, m = this.mir, pv = !!ctx.preview, PV = pv ? D.previewOpacity(this) : 1;
    this.rows.forEach(function(r){
      var o = r.o, ahead = pv && o.step > k, e = o.step < k || ahead ? 1 : o.step > k ? 0 : D.prog(t, o.at, P.dur);
      var vo = ahead ? PV : o.step < k ? 1 : o.step > k ? 0 : P.count ? (e > 0 ? 1 : 0) : D.prog(t, o.at + P.dur, 0.35);
      r.bars.forEach(function(b, j){
        var w = Math.min(b.v, m.M) / m.M * m.len * e;
        b.rect.setAttribute("x", (j ? m.cR : m.cL - w).toFixed(2)); b.rect.setAttribute("width", w.toFixed(2)); b.rect.setAttribute("opacity", ahead ? PV : e > 0 ? 1 : 0);
        if (!b.val) return;
        b.val.textContent = self.fmt(P.count ? b.v * e : b.v);
        b.val.setAttribute("x", (j ? m.cR + b.out + 8 : m.cL - b.out - 8).toFixed(1)); b.val.setAttribute("opacity", vo.toFixed(3));
      });
    });
  }
  // 段階 k、時刻 t の上限
  maxAt(k, t){
    var P = this.props, m = this.M0, from = 0, e = 1, lv = 0;
    for (var i = 0; i < this.plan().scale.length; i++){
      var s = this.plan().scale[i];
      if (s.step < k){ m = s.max; lv = i + 1; continue; }
      if (s.step === k){ e = base.prog(t, s.at, P.zoom); from = m; m = Math.exp(base.lerp(Math.log(m), Math.log(s.max), e)); return {m: m, lv: i + 1, e: e, from: from}; }
      break;
    }
    return {m: m, lv: lv, e: 1, from: null};
  }
  duration(k){
    var P = this.props, d = 0;
    if (P.mirror){ this.plan().groups.forEach(function(o){ if (o.step === k) d = Math.max(d, o.at + P.dur + 0.35); }); return d; }
    if (this.plan().line && this.plan().line.step === k) d = LINE;
    // 積み上げ棒の区切りの値と系列の名前は count でも伸びきってから 0.35 秒で出るので、その分も段階に含める
    this.plan().groups.forEach(function(o){ if (o.step === k) d = Math.max(d, o.at + (P.stack ? 0 : 0.1 * (o.vals.length - 1)) + P.dur + (P.count && !P.stack ? 0 : 0.35)); });
    this.plan().scale.forEach(function(s){ if (s.step === k) d = Math.max(d, s.at + P.zoom + 0.3); });
    if (!this.props.stack && this.props.orient !== "h") this.plan().sig.forEach(function(s){ if (s.step === k) d = Math.max(d, s.at + 0.35); });
    return d;
  }
  render(k, t, ctx){
    if (this.props.mirror) return this.renderMirror(k, t, ctx);
    var P = this.props, D = base, self = this, hor = this.hor;
    // 先の段階を薄く見せる表示（授業の表示）：後の段階の棒と数字を、伸びきった形でテーマの --preview-opacity の濃さに。
    // 軸の上限は今の段階のまま。今の上限に収まらない棒（後で上限が動いてから入る棒）は先に見せない（上限で切ると値を読み違える）
    var preview = !!ctx.preview, PV = preview ? base.previewOpacity(this) : 1;
    var sc = this.maxAt(k, t), M = sc.m;
    var ahead = function(o, v){ return preview && o.step > k && !(v > M * 1.04); };
    var pos = function(v){ var r = Math.min(v, M * 1.04) / M * self.len; return hor ? self.x0 + r : self.y1 - r; };
    // 負の値があるとき：値の軸は -N から M。棒は 0 の基線から伸びる
    var N = this.N;
    if (this.neg){
      pos = function(v){ var r = (Math.max(-N * 1.04, Math.min(v, M * 1.04)) + N) / (M + N) * self.len; return hor ? self.x0 + r : self.y1 - r; };
      var z0 = pos(0);
      if (hor){ this.baseL.setAttribute("x1", z0.toFixed(1)); this.baseL.setAttribute("x2", z0.toFixed(1)); if (this.zeroT) this.zeroT.setAttribute("x", z0.toFixed(1)); }
      else { this.baseL.setAttribute("y1", z0.toFixed(1)); this.baseL.setAttribute("y2", z0.toFixed(1)); if (this.zeroT) this.zeroT.setAttribute("y", (z0 + 8).toFixed(1)); }
    }
    // 目盛り：今の上限の組を濃く、動いている間は前の組を薄く
    // 前の組と次の組に同じ値の目盛りがあれば、重ねずに次の組のものだけを濃く出す
    var moving = sc.from !== null, has = function(li, v){ return (self.tickSets[li] || []).some(function(o){ return Math.abs(o.v - v) < 1e-9; }); };
    this.tickSets.forEach(function(set, li){
      var op = li === sc.lv ? sc.e : li === sc.lv - 1 && moving ? 1 - sc.e : 0;
      set.forEach(function(o){
        var b = op;
        if (moving && li === sc.lv - 1 && has(sc.lv, o.v)) b = 0;
        if (moving && li === sc.lv && has(sc.lv - 1, o.v)) b = 1;
        var p = pos(o.v), a = o.v > M * 1.001 || (self.neg && o.v < -N * 1.001) ? 0 : b;
        if (hor){ o.grid.setAttribute("x1", p.toFixed(1)); o.grid.setAttribute("x2", p.toFixed(1)); o.grid.setAttribute("y1", self.y0); o.grid.setAttribute("y2", self.y1);
                  o.text.setAttribute("x", p.toFixed(1)); o.text.setAttribute("y", self.y1 + 32); }
        else { o.grid.setAttribute("y1", p.toFixed(1)); o.grid.setAttribute("y2", p.toFixed(1)); o.grid.setAttribute("x1", self.x0); o.grid.setAttribute("x2", self.x1);
               o.text.setAttribute("x", self.line ? self.x1 + 10 : self.x0 - 10); o.text.setAttribute("y", (p + 8).toFixed(1)); }
        o.grid.setAttribute("opacity", (0.8 * a).toFixed(3)); o.text.setAttribute("opacity", a.toFixed(3));
      });
    });
    // 前の上限までの帯（上限が動く間だけ）
    var bo = sc.from === null ? 0 : 0.6 * Math.min(1, sc.e * 4) * (1 - D.prog(t, P.zoom * 0.8, P.zoom * 0.4));
    var pb = pos(Math.min(sc.from || 0, M));
    if (hor){ this.band.setAttribute("x", this.x0); this.band.setAttribute("width", Math.max(0, pb - this.x0).toFixed(1)); this.band.setAttribute("y", this.y0); this.band.setAttribute("height", this.y1 - this.y0); }
    else { this.band.setAttribute("x", this.x0); this.band.setAttribute("width", this.x1 - this.x0); this.band.setAttribute("y", pb.toFixed(1)); this.band.setAttribute("height", Math.max(0, this.y1 - pb).toFixed(1)); }
    this.band.setAttribute("opacity", bo.toFixed(3));
    if (this.stacks) return this.renderStack(k, t, pos, ahead, PV);
    this.bars.forEach(function(b){
      var o = b.o, at = o.at + 0.1 * b.j;
      var e = o.step < k || ahead(o, b.v) ? 1 : o.step > k ? 0 : D.prog(t, at, P.dur);
      var v = b.v * e, p = pos(v), w = self.bw;
      if (self.neg){
        // 0 の基線から値まで（負なら下・左へ）
        var zb = pos(0);
        if (hor){ b.rect.setAttribute("x", Math.min(p, zb).toFixed(1)); b.rect.setAttribute("width", Math.abs(p - zb).toFixed(1)); b.rect.setAttribute("y", (b.c - w / 2).toFixed(1)); b.rect.setAttribute("height", w.toFixed(1)); }
        else { b.rect.setAttribute("x", (b.c - w / 2).toFixed(1)); b.rect.setAttribute("width", w.toFixed(1)); b.rect.setAttribute("y", Math.min(p, zb).toFixed(1)); b.rect.setAttribute("height", Math.abs(zb - p).toFixed(1)); }
      } else if (hor){ b.rect.setAttribute("x", self.x0); b.rect.setAttribute("width", Math.max(0, p - self.x0).toFixed(1)); b.rect.setAttribute("y", (b.c - w / 2).toFixed(1)); b.rect.setAttribute("height", w.toFixed(1)); }
      else { b.rect.setAttribute("x", (b.c - w / 2).toFixed(1)); b.rect.setAttribute("width", w.toFixed(1)); b.rect.setAttribute("y", p.toFixed(1)); b.rect.setAttribute("height", Math.max(0, self.y1 - p).toFixed(1)); }
      b.rect.setAttribute("opacity", ahead(o, b.v) ? PV : e > 0 ? 1 : 0);
      if (b.dot){
        var dp = pos(b.v);
        b.dot.setAttribute("cx", (hor ? dp : b.c).toFixed(1)); b.dot.setAttribute("cy", (hor ? b.c : dp).toFixed(1));
        b.dot.setAttribute("opacity", (ahead(o, b.v) ? PV : o.step < k ? 1 : o.step > k ? 0 : D.prog(t, at, P.dur)).toFixed(3));
      }
      // 値の数字：既定は伸びきってから。count なら伸びに合わせて
      var vo = ahead(o, b.v) ? PV : P.count ? (e > 0 ? 1 : 0) : o.step < k ? 1 : o.step > k ? 0 : D.prog(t, at + P.dur, 0.35);
      b.val.textContent = self.fmt(P.count ? v : b.v);
      var pe = P.count ? p : pos(b.v), dn = b.v < 0;
      // 誤差棒があれば値の数字はその端の外、点なら点の外
      if (b.err) pe = pos(dn ? b.err.lo : b.err.hi);
      else if (b.dot) pe = pos(b.v) + (hor ? (dn ? -10 : 10) : (dn ? 10 : -10));
      if (b.err){
        var yl = pos(b.err.lo), yh = pos(b.err.hi), cw = Math.min(14, w * 0.3), c = b.c;
        b.err.path.setAttribute("d", hor ? "M" + yl.toFixed(1) + "," + (c - cw).toFixed(1) + "V" + (c + cw).toFixed(1) + "M" + yl.toFixed(1) + "," + c.toFixed(1) + "H" + yh.toFixed(1) + "M" + yh.toFixed(1) + "," + (c - cw).toFixed(1) + "V" + (c + cw).toFixed(1)
          : "M" + (c - cw).toFixed(1) + "," + yl.toFixed(1) + "H" + (c + cw).toFixed(1) + "M" + c.toFixed(1) + "," + yl.toFixed(1) + "V" + yh.toFixed(1) + "M" + (c - cw).toFixed(1) + "," + yh.toFixed(1) + "H" + (c + cw).toFixed(1));
        b.err.path.setAttribute("opacity", (ahead(o, b.v) ? PV : o.step < k ? 1 : o.step > k ? 0 : D.prog(t, at + P.dur, 0.35)).toFixed(3));
      }
      // 値の数字は棒の端の外側：正なら上（右）、負なら下（左）
      if (self.line){ /* 置き場所は mount で決めてある */ }
      else if (hor){ b.val.setAttribute("x", (dn ? pe - 10 : pe + 10).toFixed(1)); b.val.setAttribute("y", (b.c + 9).toFixed(1)); }
      else { b.val.setAttribute("x", b.c.toFixed(1)); b.val.setAttribute("y", (dn ? pe + 32 : pe - 12).toFixed(1)); }
      // 折れ線のある図では、棒の値は軸で読む。"show": "value" の組だけに書く
      if (self.line && o.g.show !== "value") vo = 0;
      b.val.setAttribute("opacity", vo.toFixed(3));
      if (b.lead) b.lead.setAttribute("opacity", vo.toFixed(3));
      if (b.ser){
        var sv = b.err ? (dn ? b.err.lo : b.err.hi) : b.v;
        if (hor){ b.ser.setAttribute("x", (dn ? pos(sv) - 24 - self.fmt(b.v).length * 15 : pos(sv) + 24 + self.fmt(b.v).length * 15).toFixed(1)); b.ser.setAttribute("y", (b.c + 8).toFixed(1)); }
        else { b.ser.setAttribute("x", b.c.toFixed(1)); b.ser.setAttribute("y", (dn ? pos(sv) + 62 : pos(sv) - 44).toFixed(1)); }
        b.ser.setAttribute("opacity", vo.toFixed(3));
      }
    });
    if (this.line) this.renderLine(k, t, PV, preview);
    this.renderSig(k, t, pos, PV, preview);
  }
  // 有意差の括弧：つなぐ棒の間の、いちばん高い値の数字（と系列の名前）より上に。横に重なる括弧は 44 px ずつ上へ（内側の短い括弧から）
  renderSig(k, t, pos, PV, preview){
    if (!this.sigs || !this.sigs.length) return;
    var D = base, self = this, placed = [];
    var top = function(b){ var v = b.err ? b.err.hi : b.v; return pos(Math.max(0, v)) - (b.dot && !b.err ? 22 : 12) - 26 - (b.ser ? 34 : 0); };
    var mid = function(bs){ return bs.reduce(function(a, b){ return a + b.c; }, 0) / bs.length; };
    this.sigs.slice().sort(function(a, b){ return Math.abs(mid(a.b) - mid(a.a)) - Math.abs(mid(b.b) - mid(b.a)); }).forEach(function(sg){
      var x1 = mid(sg.a), x2 = mid(sg.b), l = Math.min(x1, x2), r = Math.max(x1, x2);
      var y = Math.min.apply(null, sg.span.map(top)) - 10;
      for (var moved = true; moved;){
        moved = false;
        placed.forEach(function(q){ if (q.l < r + 20 && l < q.r + 20 && y > q.y - 44){ y = q.y - 44; moved = true; } });
      }
      placed.push({l: l, r: r, y: y});
      sg.path.setAttribute("d", "M" + x1.toFixed(1) + "," + (y + 14).toFixed(1) + "V" + y.toFixed(1) + "H" + x2.toFixed(1) + "V" + (y + 14).toFixed(1));
      sg.text.setAttribute("x", ((x1 + x2) / 2).toFixed(1)); sg.text.setAttribute("y", (y - 8).toFixed(1));
      var op = preview && sg.step > k ? PV : sg.step < k ? 1 : sg.step > k ? 0 : D.prog(t, sg.at, 0.35);
      sg.path.setAttribute("opacity", op.toFixed(3)); sg.text.setAttribute("opacity", op.toFixed(3));
    });
  }
  // 積み上げ棒：棒の先が 0 から合計まで伸び、下の系列から順に色が満ちる。値の数字は伸びきってから
  renderStack(k, t, pos, ahead, PV){
    var P = this.props, D = base, self = this, hor = this.hor, w = this.bw;
    var len = function(a, b){ return Math.abs(pos(b) - pos(a)); };
    this.stacks.forEach(function(sk){
      var o = sk.o, f = ahead(o, sk.total), e = o.step < k || f ? 1 : o.step > k ? 0 : D.prog(t, o.at, P.dur), top = sk.total * e;
      var vo = f ? PV : o.step < k ? 1 : o.step > k ? 0 : D.prog(t, o.at + P.dur, 0.35);
      sk.segs.forEach(function(sg, j){
        var a = Math.min(sg.from, top), b = Math.min(sg.from + sg.v, top), pa = pos(a), pb = pos(b), gap = j > 0 && b > a ? 2 : 0;
        var px = Math.max(0, Math.abs(pb - pa) - gap);
        if (hor){ sg.rect.setAttribute("x", (pa + gap).toFixed(1)); sg.rect.setAttribute("width", px.toFixed(1)); sg.rect.setAttribute("y", (sk.c - w / 2).toFixed(1)); sg.rect.setAttribute("height", w.toFixed(1)); }
        else { sg.rect.setAttribute("x", (sk.c - w / 2).toFixed(1)); sg.rect.setAttribute("width", w.toFixed(1)); sg.rect.setAttribute("y", pb.toFixed(1)); sg.rect.setAttribute("height", px.toFixed(1)); }
        sg.rect.setAttribute("opacity", px > 0 ? (f ? PV : 1) : 0);
        // 区切りの中の値：伸びきった区切りに字が収まるときだけ。100 % の積み上げ棒では、字の箱（幅の見積もり × 24 px）が
        // 四方に 6 px 以上の余白をもって入るときだけ
        var full = len(sg.from, sg.from + sg.v) - gap, mid = (pos(sg.from) + pos(sg.from + sg.v)) / 2;
        var room = self.pct ? (hor ? full >= sg.vw + 12 && w >= 36 : full >= 36 && w >= sg.vw + 12)
          : hor ? full >= sg.vw + 12 && w >= 30 : full >= 30 && w >= sg.vw + 8;
        if (hor){ sg.val.setAttribute("x", mid.toFixed(1)); sg.val.setAttribute("y", (sk.c + 8).toFixed(1)); }
        else { sg.val.setAttribute("x", sk.c.toFixed(1)); sg.val.setAttribute("y", (mid + 8).toFixed(1)); }
        sg.val.setAttribute("opacity", (room ? vo : 0).toFixed(3));
      });
      // 合計：棒の端（count なら伸びに合わせて数え上げる）
      sk.tot.textContent = self.fmt(P.count ? top : sk.total);
      var pe = P.count ? pos(top) : pos(sk.total);
      if (hor){ sk.tot.setAttribute("x", (pe + 10).toFixed(1)); sk.tot.setAttribute("y", (sk.c + 9).toFixed(1)); }
      else { sk.tot.setAttribute("x", sk.c.toFixed(1)); sk.tot.setAttribute("y", (pe - 12).toFixed(1)); }
      // 100 % の積み上げ棒は端がどれも 100 % なので、合計は書かない
      sk.tot.setAttribute("opacity", (self.pct ? 0 : f ? PV : P.count ? (e > 0 ? 1 : 0) : vo).toFixed(3));
    });
    // 系列の名前：区切りの真ん中。縦に並ぶ名前（縦棒）は 28 px、横に並ぶ名前（横棒）は字の幅より近づけない
    var prev = null;
    this.serLabs.forEach(function(sl){
      var sk = sl.ref, o = sk.o, sg = sl.sg, mid = (pos(sg.from) + pos(sg.from + sg.v)) / 2;
      var vo = ahead(o, sk.total) ? PV : o.step < k ? 1 : o.step > k ? 0 : D.prog(t, o.at + P.dur, 0.35);
      if (hor){
        var x = prev ? Math.max(mid, prev.x + (prev.w + sl.w) / 2 + 12) : mid;
        sl.el.setAttribute("x", x.toFixed(1)); sl.el.setAttribute("y", (sk.c - w / 2 - 10).toFixed(1));
        prev = {x: x, w: sl.w};
      } else {
        var y = prev ? Math.min(mid + 8, prev.y - 28) : mid + 8;
        sl.el.setAttribute("x", (sk.c + w / 2 + 12).toFixed(1)); sl.el.setAttribute("y", y.toFixed(1));
        prev = {y: y};
      }
      sl.el.setAttribute("opacity", vo.toFixed(3));
    });
  }
};
});
