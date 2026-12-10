// m-timeline：年表。出来事を時間の軸の上に 1 つずつ出す。期間（end のある node）は帯にして、重なる期間は段を分ける
// <m-timeline style="height:420px"><script type="application/json">
//   {"nodes": [{"label": "明治維新", "when": "1868"}, {"label": "憲法の発布", "when": "1889-02-11", "note": "2 月 11 日"},
//              {"label": "夏目漱石", "when": "1867", "end": "1916", "lane": "作家"}]}
// （JSON の終わり）</m-timeline>
// 座標はデータに書かない（docs/conventions.md §2）。時刻 when は数か "YYYY" "YYYY-MM" "YYYY-MM-DD"、または 1 日の中の時刻 "HH:MM"（2.2.0。
// 1 日の流れ・時間割。日付や数と混ぜない）。end があれば期間（帯）
// 出来事（end も lane もない node）：軸の上の点と、日付と名前の箱。箱は軸の上と下に交互に（v なら左と右に）。混んでいれば 2 段にする
// 期間（end のある node）：軸の下（v なら右）の段（lane）に帯で描く。重なる期間は自動で別の段に積む。lane（文字列）で名前の付いた
// 段のまとまりに分け、まとまりの名前を左（v なら上）に書く。lane のある出来事（end なし）は、その段の中の ◆（節目）になる
// 期間があるときは軸に目盛りを付け、出来事の箱はすべて軸の上（v なら左）に置く
// 段階：既定は時刻の順に 1 つずつ（per-step で n 個ずつ、node の step で直接、at で段階の中の開始秒）。軸は最初の出来事と一緒に出る
// 見せ方（docs/conventions.md §2.5）：fade（既定。箱が軸の側から 12 px 寄りながら現れてから軸からの線を引く）・draw（軸からの線を先に引き、
// その先に箱が軸の側から 12 px 寄りながら出る。帯は始まりから終わりへ引く）・grow（箱が軸の側から 12 px 寄りながら 0.92 → 1 に大きくなる。
// 帯は両端が 12 px ずつ伸びる）。箱の動きはどれも 12 px まで。段階の数・長さ・合図・最後の中身はどれも同じ
// 字の幅は字数から見積もる（字の読み込みを待たない）。入らなければ字を 24px まで縮め、それでも入らなければ ctx.report("size", …)
// 工程表：node の after（前の作業の id。終わり → 始まりの直角の矢印。あれば作業ごとに 1 段）・progress（0–100 % を濃く塗る）、
// 属性 today（今日の縦の線）・unit（day・week・month の目盛り。書かなければ今まで通り）。どれも書かなければ描き方は今までと同じ
// 2.0（Egatari spec §6.1 の部品）：base の MotionElement・el・mtext・prog・lerp・variant・previewOpacity を使い、プレイヤーのグローバルは使わない。
// 式（tex）は組み立てのときに KaTeX で描く（spec §6.2）：build.fields の nodes[].tex を作り手が描いて texHtml を足し、
// この部品は markup-reader で決まった要素と属性だけを読んで置く（再生のときに KaTeX は動かない）。描いた結果がなければ tex を字のまま出して知らせる。
// データと属性の問題、入らないときは ctx.report で知らせる（1.x の console.warn の代わり）。言語は ctx.lang（mount で this.ja）。
// 配置を決める内部の関数は arrange(size)（1.x の layout(size)。2.0 の layout(ctx) は再生器が呼ぶので名前を分けた）
egatariParts.define({name: "timeline", version: "2.2.1", requires: {base: "1.3.1", "markup-reader": "1.0.4"}, element: "m-timeline"}, function(deps){
"use strict";
var base = deps.base, MR = deps["markup-reader"];
var Part = class extends base.MotionElement {
  static partName = "timeline";   // the registry name (define meta name), for report prefixes
  // 組み立てのときに描く欄（spec §6.2）。式の意味は字（tex）でも持つので、KaTeX の出力は HTML だけ
  static build = {fields: {"nodes[].tex": "katex"}, options: {katex: {output: "html"}}};
  static variants = ["fade", "draw", "grow"];
  // データの形（kit/shape.js）
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["nodes"], properties: {
      nodes: {type: "array", minItems: 1, items: {type: "object", required: ["when"], properties: {
        id: {type: ["string", "integer"]}, label: {type: "string"}, tex: {type: "string"}, texHtml: {type: "string"}, note: {type: "string"}, tone: {type: "string"},
        when: {type: ["number", "string"]}, whenLabel: {type: "string"}, end: {type: ["number", "string"]}, lane: {type: "string"}, step: {type: "integer"}, at: {type: "number"},
        after: {type: "array", items: {type: ["string", "integer"]}}, progress: {type: "number"}}}},
      edges: {type: "array", items: {type: "object", required: ["from", "to"], properties: {
        from: {type: ["string", "integer"]}, to: {type: ["string", "integer"]}, label: {type: "string"}, tone: {type: "string"}, dash: {type: "boolean"},
        step: {type: "integer"}, at: {type: "number"}}}},
      renderers: {type: "object"}}},
    example: {nodes: [{id: "a", label: "明治維新", when: "1868", whenLabel: "明治元年"}, {id: "b", label: "憲法の発布", when: "1889", note: "2 月 11 日"},
      {id: "c", label: "日清戦争", when: "1894", end: "1895", tone: "emph"}]},
    note: "when / end: a number or \"YYYY\", \"YYYY-MM\", \"YYYY-MM-DD\", or a time of day \"HH:MM\" (a day's schedule; do not mix with dates); end is exclusive (\"1912\" is the start of 1912). whenLabel: the date text shown instead of the computed one (when still sets the position). A node with end is a period (a band); lane groups bands into named lanes",
  };
  static props = {
    orient:     {type: "string", default: "h", doc: "h（左から右へ）か v（上から下へ）"},
    scale:      {type: "string", default: "time", doc: "time（時間に比例した間隔）か even（等間隔。間がとても不ぞろいなとき）"},
    "per-step": {type: "number", default: 1, doc: "1 ステップに出す出来事の数（0 = 全部をステップ 1 で）"},
    size:       {type: "number", default: 26, doc: "名前の字の大きさ（px。入らなければ 24 まで縮める）"},
    dur:        {type: "number", default: 0.6, doc: "1 つの出来事が現れる秒数"},
    stagger:    {type: "number", default: 0.3, doc: "同じステップの出来事の出だしのずれ（秒）"},
    unit:       {type: "string", default: "", doc: "目盛り：day・week・month"},
    today:      {type: "string", default: "", doc: "今日の線（YYYY-MM-DD。時刻 HH:MM の年表では今の時刻の線）"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var m = 0;
    this.plan().items.forEach(function(o){ m = Math.max(m, o.step); });
    this.plan().edges.forEach(function(o){ m = Math.max(m, o.step); });
    return m;
  }
  plan(){
    if (this._plan) return this._plan;
    var notes = this._notes = [];   // データの問題：mount が ctx.report("data", …) で知らせる（段階の数を数えるときには ctx がない）
    var P = this.props, per = P["per-step"], data = this.data || {}, items = [], T = parseTime;
    (data.nodes || []).forEach(function(n, idx){
      var a = T(n.when);
      if (!a){ notes.push("[timeline] when=" + JSON.stringify(n.when) + " is not a time (number, \"YYYY\", \"YYYY-MM\" or \"YYYY-MM-DD\"); skipped"); return; }
      var b = null;
      if (n.end !== undefined){
        b = T(n.end);
        if (!b) notes.push("[timeline] end=" + JSON.stringify(n.end) + " is not a time; drawn as an event");
        else if (b.v < a.v){ notes.push("[timeline] end " + JSON.stringify(n.end) + " is before when " + JSON.stringify(n.when) + "; swapped"); var x = a; a = b; b = x; }
      }
      items.push({n: n, idx: idx, a: a, b: b, kind: b ? "band" : n.lane !== undefined ? "ms" : "point"});
    });
    // 1 日の中の時刻（"HH:MM"）と日付・数は同じ軸に置けない：最初の node と違う種類の node を外して知らせる
    if (items.length){
      var isT = function(o){ return o.a.p === "t"; }, tod = isT(items[0]);
      items = items.filter(function(o){
        var ok = isT(o) === tod && (!o.b || (o.b.p === "t") === tod);
        if (!ok) notes.push("[timeline] when=" + JSON.stringify(o.n.when) + (o.b ? " end=" + JSON.stringify(o.n.end) : "") + (tod ? " is not a time of day (\"HH:MM\") like the first node; skipped" : " mixes a time of day (\"HH:MM\") with dates or numbers; skipped"));
        return ok;
      });
    }
    // 時刻の順（同じ時刻は書いた順）
    items.sort(function(p, q){ return p.a.v - q.a.v || p.idx - q.idx; });
    var seen = {}, axisStep = Infinity;
    items.forEach(function(o, j){
      o.step = o.n.step !== undefined ? o.n.step : per > 0 ? Math.floor(j / per) + 1 : 1;
      axisStep = Math.min(axisStep, o.step);
    });
    items.forEach(function(o){
      var i = seen[o.step] = (seen[o.step] || 0) + 1;
      o.at0 = o.n.at !== undefined ? o.n.at : +((i - 1) * P.stagger).toFixed(3);
      // 軸と同じ段階なら、軸が引かれ始めてから
      o.at = +(o.at0 + (o.step === axisStep ? 0.35 : 0)).toFixed(3);
    });
    var byId = {};
    items.forEach(function(o){ if (o.n.id !== undefined) byId[o.n.id] = o; });
    var edges = (data.edges || []).map(function(e){
      var a = byId[e.from], b = byId[e.to];
      if (!a || !b){ notes.push("[timeline] an edge refers to an unknown node: " + JSON.stringify(e.from) + " → " + JSON.stringify(e.to) + " (not drawn)"); return null; }
      var step = e.step !== undefined ? e.step : Math.max(a.step, b.step), at = 0;
      [a, b].forEach(function(o){ if (o.step === step) at = Math.max(at, o.at + P.dur); });
      return {e: e, a: a, b: b, step: step, at: e.at !== undefined ? e.at : at};
    }).filter(Boolean);
    // after（終わり → 始まりの矢印）：期間か節目どうし。矢印は後に出るほう（ふつうは後の作業）の段階で、その作業と一緒に引く
    var deps = [];
    items.forEach(function(b){
      if (b.n.after === undefined) return;
      (Array.isArray(b.n.after) ? b.n.after : [b.n.after]).forEach(function(id){
        var a = byId[id];
        if (!a){ notes.push("[timeline] after " + JSON.stringify(id) + " is not the id of a node; no arrow"); return; }
        if (a === b || a.kind === "point" || b.kind === "point"){ notes.push("[timeline] after " + JSON.stringify(id) + " needs two periods or lane milestones (lane); no arrow"); return; }
        var w = a.step > b.step ? a : b;
        deps.push({a: a, b: b, step: w.step, at: w.at});
      });
    });
    return (this._plan = {items: items, edges: edges, deps: deps, axisStep: axisStep === Infinity ? 1 : axisStep});
  }
  mount(ctx){
    var P = this.props, D = base, self = this, seen = {};
    this.variant = base.variant(this);
    this.plan();
    this._notes.forEach(function(m){ ctx.report("data", m); });
    // arrange は字の大きさごとに何度も呼ばれるので、同じ知らせは 1 回だけ
    this.rep = function(code, msg){ if (seen[code + msg]) return; seen[code + msg] = true; if (code === "attr") ctx.report("attr", msg); else if (code === "range") ctx.report("range", msg); else if (code === "layout") ctx.report("layout", msg); else ctx.report("data", msg); };
    this.texSink = MR.sink(this, ctx);
    this.style.display = "block"; this.style.position = "relative";
    var W = this.W = this.clientWidth, H = this.H = this.clientHeight;
    this.hz = P.orient !== "v";
    this.ja = /^ja\b/i.test(ctx.lang);
    var svg = this.svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    // 字の大きさ：size から 24 まで、入るまで 2px ずつ縮める。24 より小さい size は 24 に、数でなければ既定の 26
    var s0 = P.size;
    if (!(typeof s0 === "number" && isFinite(s0))){ ctx.report("attr", "[timeline] size=\"" + this.getAttribute("size") + "\" is not a number (26 is used)"); s0 = 26; }
    else if (s0 < 24){ ctx.report("attr", "[timeline] size=\"" + this.getAttribute("size") + "\" is below 24 (text is at least 24px; 24 is used)"); s0 = 24; }
    var L = null;
    for (var s = s0; ; s = Math.max(24, s - 2)){
      L = this.arrange(s);
      if (L.fits || s <= 24) break;
    }
    if (!L.fits) ctx.report("size", "[timeline] the timeline does not fit its box even at 24px (" + L.why + "); make the element larger, shorten the labels or use per-step / scale=\"even\"");
    this.draw(L);
    // 読み上げ：最後の形（時刻の順のすべての出来事と期間）を 1 文で。作者の aria-label があればそれを使う（上書きしない）
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria) this.setAttribute("aria-label", this.summary(this.ja));
    this.texSink.flush();   // what the formulas have to report, once per kind (spec §6.2)
  }
  // 最後の形を 1 文で（読み上げの名前）：「年表：1867年〜1916年 夏目漱石（作家）、1868年 明治維新、1889年2月11日 憲法の発布（2 月 11 日）。
  // つながり：…。作業の順：…。今日：…」。end は含まない終わりなので、期間は「〜」で書く
  summary(ja){
    var pl = this.plan(), P = this.props, one = function(n){ return String(n.label || n.tex || "").replace(/\s*\n\s*/g, " ").replace(/\*/g, ""); };
    var it = pl.items.map(function(o){
      var w = o.n.whenLabel !== undefined ? String(o.n.whenLabel) : fmtTime(o.a, ja) + (o.b ? (ja ? "〜" : " to ") + fmtTime(o.b, ja) : "");
      var ex = [o.n.lane ? String(o.n.lane) : "", o.n.note || "", o.kind === "band" && typeof o.n.progress === "number" && isFinite(o.n.progress) ? (ja ? "進み " : "progress ") + Math.max(0, Math.min(100, o.n.progress)) + "%" : ""].filter(Boolean);
      return w + " " + one(o.n) + (ex.length ? (ja ? "（" + ex.join("、") + "）" : " (" + ex.join(", ") + ")") : "");
    });
    var tod = pl.items.length && pl.items[0].a.p === "t";
    var s = (ja ? (tod ? "1 日の流れ：" : "年表：") : (tod ? "Schedule: " : "Timeline: ")) + it.join(ja ? "、" : "; ");
    var ed = pl.edges.map(function(x){ return one(x.a.n) + " → " + one(x.b.n) + (x.e.label ? (ja ? "（" + x.e.label + "）" : " (" + x.e.label + ")") : ""); });
    if (ed.length) s += (ja ? "。つながり：" : ". Links: ") + ed.join(ja ? "、" : ", ");
    var dp = pl.deps.map(function(x){ return one(x.a.n) + " → " + one(x.b.n); });
    if (dp.length) s += (ja ? "。作業の順：" : ". Order of work: ") + dp.join(ja ? "、" : ", ");
    if (this.L && this.L.today){ var td = parseTime(P.today); s += (td.p === "t" ? (ja ? "。今：" : ". Now: ") : (ja ? "。今日：" : ". Today: ")) + fmtTime(td, ja); }
    return s;
  }
  // ---- 配置（u：軸に沿った位置、c：軸に直交する位置。h なら u = x、v なら u = y）
  arrange(size){
    var self = this, P = this.props, hz = this.hz, W = this.W, H = this.H, Lu = hz ? W : H, Lc = hz ? H : W;
    var pl = this.plan(), its = pl.items, ja = this.ja;
    var STEM = 30, ROWG = 10, GAP = 14, LANEG = 6, GROUPG = 16, why = [];
    // 工程表（after があるとき）：作業ごとに 1 段（書いた順）、段の間を矢印が通れるだけ空ける
    var gantt = pl.deps.length > 0;
    if (gantt){ LANEG = 12; GROUPG = 24; }
    var points = its.filter(function(o){ return o.kind === "point"; }), lanesIt = its.filter(function(o){ return o.kind !== "point"; }), hasL = lanesIt.length > 0;
    points.forEach(function(o){
      var lines = [{text: o.n.whenLabel !== undefined ? String(o.n.whenLabel) : fmtTime(o.a, ja), size: 24, fill: tone(o.n.tone), weight: 700}].concat(labelLines(o.n, size, textFill(o.n.tone)));
      // 強調の箱（--emph-tint の地）の中の補足は --fg（--muted では 4.5:1 に届かない。共通の決まり §2.3）
      if (o.n.note) lines.push({text: o.n.note, size: 24, fill: o.n.tone === "emph" ? "var(--fg)" : "var(--muted)"});
      o.bs = boxSize(self, lines);
      o.eu = hz ? o.bs.w : o.bs.h; o.ec = hz ? o.bs.h : o.bs.w;
    });
    // 段のまとまり（lane）：出てくる順
    var groups = [], gi = {};
    lanesIt.forEach(function(o){
      var key = o.n.lane === undefined ? "" : String(o.n.lane);
      if (!(key in gi)){ gi[key] = groups.length; groups.push({name: key, items: []}); }
      groups[gi[key]].items.push(o);
    });
    var named = groups.some(function(g){ return g.name; });
    var M = !named ? 0 : hz ? Math.max.apply(null, groups.map(function(g){ return g.name ? est(g.name, 24, self, true) * 1.05 : 0; })) + 22 : 44;
    // 時刻 → u
    var ts = [];
    its.forEach(function(o){ ts.push(o.a.v); if (o.b) ts.push(o.b.v); });
    var uniq = ts.slice().sort(function(a, b){ return a - b; }).filter(function(v, i, a){ return !i || v !== a[i - 1]; });
    // 今日（期間の段があるときだけ）：時間の範囲に入れる（目盛りの元の時刻には入れない）
    var today = null;
    if (P.today){
      today = parseTime(P.today);
      if (!today) self.rep("attr", "[timeline] today=" + JSON.stringify(P.today) + " is not a time; no today line");
      else if ((today.p === "t") !== its.some(function(o){ return o.a.p === "t"; })){ self.rep("attr", "[timeline] today=" + JSON.stringify(P.today) + (today.p === "t" ? " is a time of day, but the nodes are dates or numbers" : " is a date, but the nodes are times of day (\"HH:MM\")") + "; no today line"); today = null; }
      else if (!hasL){ self.rep("attr", "[timeline] today needs a period (a node with end); no today line"); today = null; }
      else ts.push(today.v);
    }
    var tmin = Math.min.apply(null, ts), tmax = Math.max.apply(null, ts);
    var pad0 = gantt ? 30 : 16, pad1 = 36;
    // 工程表：いちばん後の節目（◆）の名前が右に書けるだけ空ける（矢印が前から入るので）
    if (gantt && hz) lanesIt.forEach(function(o){
      if (o.kind !== "ms" || o.a.v < tmax) return;
      var w = Math.max.apply(null, labelLines(o.n, size).map(function(l){ return l.tex ? texWidth(self, l) : est(l.text, size, self); }));
      pad1 = Math.min(Lu * 0.3, Math.max(pad1, 21 + w + (o.n.note ? est("  " + o.n.note, 24, self) : 0) + 4));
    });
    if (!hasL && points.length){
      pad0 = Math.min(points[0].eu / 2, Lu * 0.15);
      pad1 = Math.min(points[points.length - 1].eu / 2, Lu * 0.15) + 24;
    }
    var uA = M + pad0, uB = Lu - pad1, even = P.scale === "even";
    var U = function(v){
      if (tmax === tmin) return (uA + uB) / 2;
      if (even){
        var i = uniq.indexOf(v);
        if (i < 0){
          // 使った時刻のあいだ（今日）は前後の時刻のあいだに比例して置く
          if (v <= uniq[0]) return uA;
          if (v >= uniq[uniq.length - 1]) return uB;
          for (i = 1; uniq[i] < v; i++);
          return uA + (uB - uA) * (i - 1 + (v - uniq[i - 1]) / (uniq[i] - uniq[i - 1])) / (uniq.length - 1);
        }
        return uA + (uB - uA) * i / (uniq.length - 1);
      }
      return uA + (uB - uA) * (v - tmin) / (tmax - tmin);
    };
    points.forEach(function(o){ o.u = U(o.a.v); });
    // 出来事の箱：側（-1 = 上・左、1 = 下・右）と段（0 = 軸の近く）。期間があれば全部 -1 の側
    var tryRows = function(rows){
      var bins = {}, disp = 0, over = false;
      points.forEach(function(o, j){
        o.side = hasL ? -1 : j % 2 ? 1 : -1;
        o.row = rows === 1 ? 0 : hasL ? j % 2 : Math.floor(j / 2) % 2;
        var key = o.side + ":" + o.row;
        (bins[key] = bins[key] || []).push(o);
      });
      Object.keys(bins).forEach(function(key){
        var r = pack(bins[key], 0, Lu, GAP);
        disp = Math.max(disp, r.disp); over = over || r.over;
      });
      var ext = {"-1": [0, 0], "1": [0, 0]};
      points.forEach(function(o){ ext[o.side][o.row] = Math.max(ext[o.side][o.row], o.ec); });
      var se = function(s){ var e = ext[s]; return e[0] ? STEM + e[0] + (e[1] ? ROWG + e[1] : 0) : 0; };
      return {rows: rows, disp: disp, over: over, ext: ext, above: se(-1), below: se(1)};
    };
    // 混んでいて箱が点から離れすぎる（か入らない）なら 2 段
    var R = tryRows(1);
    if (points.length > 2 && (R.over || R.disp > 70)){
      var R2 = tryRows(2), crossOK = function(r){ return r.above + r.below + 16 <= Lc; };
      if ((R2.disp < R.disp || R.over) && (crossOK(R2) || !crossOK(R))) R = R2;
      else R = tryRows(1);
    }
    if (R.over) why.push("the event boxes are wider than the timeline");
    // 期間の段：帯の名前を中・右・左（v なら中・下・上）に置き、u の区間が重ならない段に積む
    var tickExt = 0, ticks = [];
    lanesIt.forEach(function(o){
      // 名前は \n で何行でも（帯を太くするか、帯の横に行を重ねる）。note は最後の行に続けて小さく
      var labs = labelLines(o.n, size), nl = labs.length, lab = labs[0], ws = labs.map(function(l){ return l.tex ? texWidth(self, l) : est(l.text, size, self); });
      ws[nl - 1] += o.n.note ? est("  " + o.n.note, 24, self) : 0;
      var tw = Math.max.apply(null, ws), lb = nl * size * 1.25;
      o.tw = tw; o.lab = lab; o.labs = labs;
      // 進み（%）：帯の名前の後ろに書けるときだけ書く（24px）
      o.pct = null; o.showPct = false;
      if (o.kind === "band" && typeof o.n.progress === "number" && isFinite(o.n.progress)){
        if (o.n.progress < 0 || o.n.progress > 100) self.rep("range", "[timeline] progress " + o.n.progress + " is outside 0–100; clamped");
        o.pct = Math.max(0, Math.min(100, o.n.progress));
        o.pctText = "  " + (Math.round(o.pct * 10) / 10) + "%";
      }
      var twP = o.pct === null ? tw : Math.max(tw, ws[nl - 1] + est(o.pctText, 24, self));
      // 帯（h）と節目の段の太さ：1 行なら今まで通り 1.7 字
      o.need = Math.max(Math.round(size * 1.7), Math.ceil(lb + (o.kind === "band" ? size * 0.45 : 4)));
      if (o.kind === "band"){
        var u0 = U(o.a.v), u1 = U(o.b.v), len = u1 - u0, th = size * 1.3 * nl;
        o.u0 = u0; o.u1 = u1;
        if (hz){
          o.where = tw + 20 <= len ? "in" : u1 + 10 + tw <= Lu ? "after" : u0 - 10 - tw >= M ? "before" : "in";
          if (o.pct !== null) o.showPct = o.where === "in" ? twP + 20 <= len : o.where === "after" && u1 + 10 + twP <= Lu;
          if (o.showPct && o.where === "after") o.tw = tw = twP;
          o.lo = o.where === "before" ? u0 - 10 - tw : u0; o.hi = o.where === "after" ? u1 + 10 + tw : u1;
          if (o.where === "in" && tw + 8 > len) why.push("the band \"" + lab.text + "\" is too short for its name");
        } else {
          o.where = th + 8 <= len ? "in" : u1 + 6 + th <= Lu ? "after" : u0 - 6 - th >= M ? "before" : "in";
          if (o.pct !== null){ o.showPct = true; o.tw = tw = twP; }
          o.lo = o.where === "before" ? u0 - 6 - th : u0; o.hi = o.where === "after" ? u1 + 6 + th : u1;
        }
      } else {
        var u = U(o.a.v);
        o.u0 = o.u1 = u;
        if (hz){
          o.where = u + 21 + tw <= Lu ? "after" : "before";
          o.lo = o.where === "before" ? u - 21 - tw : u - 11; o.hi = o.where === "after" ? u + 21 + tw : u + 11;
        } else { o.where = "after"; o.lo = u - Math.max(11, lb / 2 + 2); o.hi = u + Math.max(11, lb / 2 + 2); }
      }
    });
    var lanesExt = 0;
    groups.forEach(function(g, gk){
      g.subs = [];
      if (gantt) g.items.slice().sort(function(p, q){ return p.idx - q.idx; }).forEach(function(o){ o.group = gk; o.sub = g.subs.length; g.subs.push([o]); });
      else g.items.slice().sort(function(p, q){ return p.lo - q.lo || p.idx - q.idx; }).forEach(function(o){
        // 前の帯の終わりと次の帯の始まりが同じ時刻で、名前が外に出ていなければ、同じ段に続けて置ける
        var ok = function(sub){
          var last = sub[sub.length - 1];
          var touch = last.kind === "band" && o.kind === "band" && last.where !== "after" && o.where !== "before" && last.b.v <= o.a.v;
          return touch ? o.lo >= last.hi - 0.5 : o.lo >= last.hi + 10;
        };
        var sub = g.subs.filter(ok)[0];
        if (!sub) g.subs.push(sub = []);
        sub.push(o);
        o.group = gk; o.sub = g.subs.indexOf(sub);
      });
      g.thick = g.subs.map(function(sub){
        var m = 0;
        if (hz){ sub.forEach(function(o){ m = Math.max(m, o.need); }); return m; }
        sub.forEach(function(o){ m = Math.max(m, o.kind === "band" ? o.tw + 24 : 30 + o.tw + 10); });
        return Math.ceil(m);
      });
      g.ext = g.thick.reduce(function(a, b){ return a + b; }, 0) + LANEG * (g.thick.length - 1);
      lanesExt += g.ext + (gk ? GROUPG : 0);
    });
    var weekends = [], unit = P.unit;
    if (unit && !/^(day|week|month)$/.test(unit)){ self.rep("attr", "[timeline] unit=\"" + unit + "\" is not day, week or month; automatic ticks"); unit = ""; }
    // 時刻が数だけ（日付でない）なら、日・週・月の目盛りに意味がない
    if (unit && its.every(function(o){ return o.a.p === "n" && (!o.b || o.b.p === "n"); })){ self.rep("attr", "[timeline] unit=\"" + unit + "\" needs dates (\"YYYY-MM-DD\"), but every when / end is a plain number; automatic ticks"); unit = ""; }
    if (unit && its.some(function(o){ return o.a.p === "t"; })){ self.rep("attr", "[timeline] unit=\"" + unit + "\" needs dates (\"YYYY-MM-DD\"), but the times are times of day (\"HH:MM\"); ticks by the hour and minute"); unit = ""; }
    if (hasL){
      if (unit){ var ut = unitTicks(unit, tmin, tmax, U, ja, hz, M, Lu, uA, uB, self); ticks = ut.ticks; weekends = ut.weekends; }
      else ticks = makeTicks(its, tmin, tmax, uniq, U, uA, uB, even, ja, hz, M, Lu, self);
      tickExt = hz ? 50 : 18 + Math.max(0, Math.max.apply(null, ticks.map(function(x){ return est(x.text, 24, self) * 1.1; }))) + 22;
    }
    // c の配置：全体を中央に
    var todayText = today && today.p === "t" ? (ja ? "今" : "Now") : ja ? "今日" : "Today", todayExt = !today ? 0 : hz ? 40 : Math.ceil(est(todayText, 24, self) * 1.05) + 16;
    // 今日の三角（軸の上）の場所：上に出来事がなければ 14px 空ける
    var triExt = today && R.above < 14 ? 14 - R.above : 0;
    var total = hasL ? R.above + triExt + tickExt + lanesExt + todayExt : R.above + R.below + 16;
    var off = Math.max(0, (Lc - total) / 2), axisC = hasL ? off + R.above + triExt : off + R.above + 8;
    if (!hasL && !R.above) axisC = off + 8;
    if (total > Lc + 0.5) why.push("needs " + Math.ceil(total) + "px across the axis, has " + Lc);
    // 出来事の箱の位置
    points.forEach(function(o){
      var ext = R.ext[o.side], near = STEM + (o.row ? ext[0] + ROWG : 0);
      o.c0 = o.side < 0 ? axisC - near - o.ec : axisC + near;
      // 側の段の中で、軸に近い辺をそろえる
      o.cn = o.side < 0 ? o.c0 + o.ec : o.c0;
    });
    // 段の位置
    var c = axisC + tickExt;
    groups.forEach(function(g, gk){
      if (gk) c += GROUPG;
      g.c0 = c; g.subC = [];
      g.thick.forEach(function(t, j){ g.subC.push(c); c += t + (j < g.thick.length - 1 ? LANEG : 0); });
      g.c1 = c;
    });
    return {fits: !why.length, why: why.join("; "), size: size, points: points, lanesIt: lanesIt, groups: groups, ticks: ticks, M: M, axisC: axisC,
      axisU0: hasL ? M : 0, axisU1: Lu - 4, hasL: hasL, gantt: gantt, LANEG: LANEG, tickExt: tickExt, lanesEnd: c, weekends: weekends,
      today: today ? {u: U(today.v), text: todayText} : null};
  }
  // (u, c) → [x, y]
  xy(u, c){ return this.hz ? [u, c] : [c, u]; }
  draw(L){
    var D = base, self = this, P = this.props, hz = this.hz, svg = this.svg, size = L.size, ja = this.ja;
    var gLane = D.el("g", {}, svg), gStem = D.el("g", {}, svg), gAxis = D.el("g", {opacity: 0}, svg), gBand = D.el("g", {}, svg),
        gDot = D.el("g", {}, svg), gBox = D.el("g", {}, svg), gEdge = D.el("g", {}, svg);
    this.L = L;
    // 軸（印 class="axis"：試験が軸を横切る字を探す）と矢じり、目盛り
    var a0 = this.xy(L.axisU0, L.axisC), a1 = this.xy(L.axisU1, L.axisC);
    this.axis = {g: gAxis, line: D.el("line", {class: "axis", x1: a0[0], y1: a0[1], x2: a0[0], y2: a0[1], stroke: "var(--muted)", "stroke-width": 5}, gAxis),
      head: D.el("path", {d: "M0,0L-16,-7L-16,7Z", fill: "var(--muted)"}, gAxis), p0: a0, p1: a1, ang: hz ? 0 : 90,
      ticks: D.el("g", {opacity: 0}, gAxis)};
    L.ticks.forEach(function(k){
      var p = self.xy(k.u, L.axisC), q = self.xy(k.u, L.axisC + (k.minor ? 7 : 11));
      D.el("line", {x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: "var(--muted)", "stroke-width": k.minor ? 1.5 : 2}, self.axis.ticks);
      if (k.minor) return;
      if (hz) D.el("text", {x: k.x.toFixed(1), y: (L.axisC + 40).toFixed(1), "text-anchor": k.anchor, "font-size": size, fill: "var(--muted)"}, self.axis.ticks).textContent = k.text;
      else D.el("text", {x: (L.axisC + 18).toFixed(1), y: (k.u + 9).toFixed(1), "font-size": size, fill: "var(--muted)"}, self.axis.ticks).textContent = k.text;
    });
    // 土日（unit="day"）：段の後ろに薄く
    if (L.weekends.length){
      this.weekG = D.el("g", {opacity: 0}, gLane);
      var w0 = L.axisC + L.tickExt - 2;
      L.weekends.forEach(function(w){
        var p = self.xy(w[0], w0), q = self.xy(w[1], L.lanesEnd + 2);
        D.el("rect", {x: Math.min(p[0], q[0]).toFixed(1), y: Math.min(p[1], q[1]).toFixed(1), width: Math.abs(q[0] - p[0]).toFixed(1), height: Math.abs(q[1] - p[1]).toFixed(1), fill: "var(--line)", opacity: 0.3}, self.weekG);
      });
    }
    // 段のまとまりの名前と、まとまりの間の線
    this.laneLabels = L.groups.map(function(g, gk){
      var e = D.el("g", {opacity: 0}, gLane);
      if (g.name){
        if (hz) D.el("text", {x: 0, y: ((g.c0 + g.c1) / 2 + 8).toFixed(1), "font-size": 24, "font-weight": 700, fill: "var(--fg)"}, e).textContent = g.name;
        else D.el("text", {x: g.c0.toFixed(1), y: (L.M - 14).toFixed(1), "font-size": 24, "font-weight": 700, fill: "var(--fg)"}, e).textContent = g.name;
      }
      if (gk){
        var cs = g.c0 - 8, p = self.xy(L.axisU0, cs), q = self.xy(L.axisU1, cs);
        D.el("line", {x1: p[0], y1: p[1], x2: q[0], y2: q[1], stroke: "var(--line)", "stroke-width": 1.5, "stroke-dasharray": "4 6"}, e);
      }
      var first = Infinity;
      g.items.forEach(function(o){ first = Math.min(first, o.step); });
      return {g: e, step: first};
    });
    var rects = {};
    // data-part：Studio の形の検査（R-geometry）が測る印。出来事の箱（id は出来事の id、なければ event と番号）とその中の字、軸の点（mark）、
    // 軸から箱への線（@axis からの辺）、つながり（edges）と後の作業への矢印（after）とその名前。期間の帯・節目・今日の線は測らない
    var pidOf = {};
    L.points.forEach(function(o, i){ pidOf[i] = o.n.id !== undefined ? String(o.n.id) : "event" + (i + 1); });
    this.points = L.points.map(function(o, i){
      var pid = pidOf[i];
      var col = tone(o.n.tone), bs = o.bs, r = hz ? {x: o.u0b, y: o.c0, w: bs.w, h: bs.h} : {x: o.c0, y: o.u0b, w: bs.w, h: bs.h};
      var dot = D.el("circle", {cx: self.xy(o.u, L.axisC)[0], cy: self.xy(o.u, L.axisC)[1], r: 8, fill: col, stroke: "var(--bg)", "stroke-width": 2.5, opacity: 0, "data-part": "mark", "data-part-id": "@" + pid}, gDot);
      // 箱の軸に近い辺の、点にいちばん近いところへ線を引く
      var ua = Math.max(o.u0b + 14, Math.min(o.u0b + o.eu - 14, o.u));
      var p0 = self.xy(o.u, L.axisC), p1 = self.xy(ua, o.cn);
      var stem = D.el("line", {x1: p0[0], y1: p0[1], x2: p0[0], y2: p0[1], stroke: "var(--muted)", "stroke-width": 3, opacity: 0, "data-part-line": ""},
        D.el("g", {"data-part": "edge", "data-part-id": "stem-" + pid, "data-part-from": "@axis", "data-part-to": pid}, gStem));
      var g = D.el("g", {opacity: 0}, gBox);
      D.el("rect", {class: "box", x: r.x.toFixed(1), y: r.y.toFixed(1), width: bs.w, height: bs.h, rx: 10, fill: boxFill(o.n.tone), stroke: col, "stroke-width": o.n.tone === "emph" ? 3 : 2.2, "data-part": "box", "data-part-id": pid}, g);
      boxDraw(self, g, r.x, r.y, bs, {"data-part": "label", "data-part-id": pid, "data-part-of": "box"});
      rects[o.n.id] = r;
      // 軸から箱へ向かう向き（箱は軸の側から寄ってくる）
      return {o: o, g: g, dot: dot, stem: stem, p0: p0, p1: p1, cx: r.x + bs.w / 2, cy: r.y + bs.h / 2, dir: hz ? [0, o.side] : [o.side, 0]};
    });
    // 期間（帯）と節目（◆）
    this.lanes = L.lanesIt.map(function(o){
      var g0 = L.groups[o.group], c0 = g0.subC[o.sub], th = g0.thick[o.sub], col = tone(o.n.tone);
      var g = D.el("g", {opacity: 0}, gBand), lg = D.el("g", {}), rect = null, dia = null, r;
      var noteSpan = function(t){ if (o.n.note){ var s = D.el("tspan", {"font-size": 24, fill: "var(--muted)"}, t); s.textContent = "  " + o.n.note; } return t; };
      // 名前の行を、行の塊の中心 yc に合わせて書く
      var text = function(x, yc, anchor, lh){
        var nl = o.labs.length, y0 = yc - (nl - 1) * lh / 2 + size * 0.36;
        o.labs.forEach(function(l, j){
          if (l.tex){
            // 式の枠は見積もった幅にし、anchor の側に寄せる（読み込む前の幅で位置を決めない）
            var fo = MR.texFrame(lg, x, y0 + j * lh, l.src, "tex", {size: size, anchor: anchor, color: "var(--fg)", w: o.tw + 8, h: size * 1.6}, self.texSink), fw = o.tw + 8;
            fo.firstChild.style.verticalAlign = "top"; fo.setAttribute("width", fw.toFixed(1));
            fo.setAttribute("x", (anchor === "middle" ? x - fw / 2 : anchor === "end" ? x - fw : x).toFixed(1));
            fo.style.textAlign = anchor === "middle" ? "center" : anchor === "end" ? "right" : "left";
            return;
          }
          var t = D.mtext(lg, x, y0 + j * lh, l.text, {"text-anchor": anchor, "font-size": size, fill: "var(--fg)"});
          if (j === nl - 1){
            noteSpan(t);
            if (o.showPct){ var ps = D.el("tspan", {"font-size": 24, "font-weight": 700, fill: "var(--fg)"}, t); ps.textContent = o.pctText; }
          }
        });
      };
      if (o.kind === "band"){
        // 隣の帯と線が重ならないように両端を 1.5px 内へ
        var u0 = o.u0 + 1.5, u1 = Math.max(o.u0 + 3, o.u1 - 1.5);
        r = hz ? {x: u0, y: c0, w: u1 - u0, h: th} : {x: c0, y: u0, w: th, h: u1 - u0};
        rect = D.el("rect", {class: "box", x: r.x.toFixed(1), y: r.y.toFixed(1), width: r.w.toFixed(1), height: r.h.toFixed(1), rx: 8, fill: tint(col, 26), stroke: col, "stroke-width": 2}, g);
        // 進み（progress）：始まりの側から濃い色で塗る（枠の内側。終わりの側の角は 100% のときだけ丸い）
        if (o.pct !== null){
          var pl0 = (u1 - u0) * o.pct / 100;
          o.progU = [u0, u0 + pl0];
          if (pl0 > 0) o.progEl = D.el("path", {class: "progress", d: progPath(hz, u0 + 1, c0 + 1, pl0 - 2, th - 2, o.pct >= 100), fill: tint(col, 50)}, g);
        }
        if (hz){
          var by = c0 + th / 2, lhh = size * 1.25;
          if (o.where === "in") text((u0 + u1) / 2, by, "middle", lhh);
          else if (o.where === "after") text(o.u1 + 10, by, "start", lhh);
          else text(o.u0 - 10, by, "end", lhh);
        } else {
          var bx = c0 + th / 2, th2 = size * 1.3, blk = th2 * o.labs.length;
          if (o.where === "in") text(bx, (u0 + u1) / 2, "middle", th2);
          else if (o.where === "after") text(bx, o.u1 + 6 + blk / 2, "middle", th2);
          else text(bx, o.u0 - 6 - blk / 2, "middle", th2);
        }
      } else {
        var mc = hz ? [o.u0, c0 + th / 2] : [c0 + 15, o.u0];
        dia = D.el("path", {d: "M0,-12L12,0L0,12L-12,0Z", fill: col, stroke: "var(--bg)", "stroke-width": 2, transform: "translate(" + mc[0].toFixed(1) + " " + mc[1].toFixed(1) + ")"}, g);
        r = {x: mc[0] - 12, y: mc[1] - 12, w: 24, h: 24};
        if (hz) text(o.where === "after" ? o.u0 + 21 : o.u0 - 21, mc[1], o.where === "after" ? "start" : "end", size * 1.25);
        else text(c0 + 33, o.u0, "start", size * 1.25);
      }
      g.appendChild(lg);   // 名前は帯の上に（帯と同じ g の中：試験は帯の中の字を除く）
      rects[o.n.id] = r;
      return {o: o, g: g, lg: lg, rect: rect, dia: dia, r: r, mc: dia ? (hz ? [o.u0, c0 + th / 2] : [c0 + 15, o.u0]) : null,
        cx: r.x + r.w / 2, cy: r.y + r.h / 2};
    });
    // ほかのつながり（edges）：破線、箱の縁から縁へ。名前が避けるもの：箱・帯・節目と、軸（期間があれば目盛りの字まで）
    var box2 = function(u0, c0, u1, c1){ var p = self.xy(u0, c0), q = self.xy(u1, c1); return {x: Math.min(p[0], q[0]), y: Math.min(p[1], q[1]), w: Math.abs(q[0] - p[0]), h: Math.abs(q[1] - p[1])}; };
    var obst = this.points.map(function(o){ return box2(o.o.u0b, o.o.c0, o.o.u0b + o.o.eu, o.o.c0 + o.o.ec); })
      .concat(this.lanes.map(function(o){ var g0 = L.groups[o.o.group], c0 = g0.subC[o.o.sub]; return box2(o.o.lo, c0, o.o.hi, c0 + g0.thick[o.o.sub]); }));
    obst.push(box2(L.axisU0, L.axisC - 10, L.axisU1, L.axisC + 10 + (L.hasL ? L.tickExt : 0)));
    this.edges = this.plan().edges.map(function(x, k){
      var e = x.e, A = rects[e.from], B = rects[e.to], eid = "edge" + (k + 1);
      if (!A || !B) return null;
      var ac = [A.x + A.w / 2, A.y + A.h / 2], bc = [B.x + B.w / 2, B.y + B.h / 2], dx = bc[0] - ac[0], dy = bc[1] - ac[1], Lh = Math.hypot(dx, dy) || 1;
      var cut = function(R, c, sx, sy){ var s = Math.min(sx ? (R.w / 2 + 6) / Math.abs(sx) : Infinity, sy ? (R.h / 2 + 6) / Math.abs(sy) : Infinity); return [c[0] + sx * s, c[1] + sy * s]; };
      var p0 = cut(A, ac, dx / Lh, dy / Lh), p1 = cut(B, bc, -dx / Lh, -dy / Lh), col = e.tone ? tone(e.tone) : "var(--muted)";
      var g = D.el("g", {opacity: 0, "data-part": "edge", "data-part-id": eid, "data-part-from": String(e.from), "data-part-to": String(e.to)}, gEdge), ux = (p1[0] - p0[0]), uy = (p1[1] - p0[1]), l2 = Math.hypot(ux, uy) || 1;
      D.el("line", {x1: p0[0].toFixed(1), y1: p0[1].toFixed(1), x2: (p1[0] - ux / l2 * 14).toFixed(1), y2: (p1[1] - uy / l2 * 14).toFixed(1), "data-part-line": "", stroke: col, "stroke-width": 3, "stroke-dasharray": e.dash === false ? "none" : "8 6"}, g);
      D.el("path", {d: "M0,0L-16,-7L-16,7Z", fill: col, transform: "translate(" + p1[0].toFixed(1) + " " + p1[1].toFixed(1) + ") rotate(" + (Math.atan2(uy, ux) * 180 / Math.PI).toFixed(1) + ")"}, g);
      if (e.label){
        // 名前は線の横に（線・軸と目盛り・箱・帯と重ならない所。なければ知らせる）
        var at = sideLabel(p0, p1, est(e.label, 24, self), 30, obst, self.W, self.H);
        if (!at.ok) self.rep("layout", "[timeline] the label \"" + e.label + "\" of the edge " + JSON.stringify(e.from) + " → " + JSON.stringify(e.to) + " has no free place beside its line (it may overlap; make the element larger or the label shorter)");
        D.mtext(g, at.x, at.y, e.label, {"text-anchor": "middle", "font-size": 24, fill: e.tone ? col : "var(--muted)", "data-part": "label", "data-part-id": eid, "data-part-of": "edge"});
      }
      return {g: g, step: x.step, at: x.at};
    }).filter(Boolean);
    // after：前の作業の終わりから後の作業の始まりへ、直角に折れる矢印（--muted、3px）。帯を横切らない縦の位置を選ぶ
    this.deps = [];
    if (this.plan().deps.length){
      var gDep = D.el("g", {}, svg);
      this.deps = this.plan().deps.map(function(x, k){
        var pts = routeDep(L, x.a, x.b, size), path = "", len = 0;
        // 最後の区間は矢じりの分だけ短く（矢じりは最後の区間の向き）
        var q = pts.map(function(p){ return p.slice(); }), n = q.length, du = Math.sign(pts[n - 1][0] - pts[n - 2][0]), dc = Math.sign(pts[n - 1][1] - pts[n - 2][1]);
        q[n - 1][0] -= 14 * du; q[n - 1][1] -= 14 * dc;
        var dxy = self.xy(du, dc), ang = Math.atan2(dxy[1], dxy[0]) * 180 / Math.PI;
        q.forEach(function(p, j){ var xy = self.xy(p[0], p[1]); path += (j ? "L" : "M") + xy[0].toFixed(1) + "," + xy[1].toFixed(1); if (j) len += Math.abs(p[0] - q[j - 1][0]) + Math.abs(p[1] - q[j - 1][1]); });
        var g = D.el("g", {class: "dep", opacity: 0, "data-part": "edge", "data-part-id": "after" + (k + 1), "data-part-from": String(x.a.n.id), "data-part-to": String(x.b.n.id)}, gDep), end = self.xy(pts[n - 1][0], pts[n - 1][1]);
        var line = D.el("path", {d: path, fill: "none", stroke: "var(--muted)", "stroke-width": 3, "stroke-linejoin": "round", "stroke-dasharray": len.toFixed(1) + " " + (len + 2).toFixed(1), "data-part-line": ""}, g);
        var head = D.el("path", {d: "M0,0L-16,-7L-16,7Z", fill: "var(--muted)", transform: "translate(" + end[0].toFixed(1) + " " + end[1].toFixed(1) + ") rotate(" + ang + ")"}, g);
        return {g: g, line: line, head: head, len: len, step: x.step, at: x.at, pts: pts.map(function(p){ return self.xy(p[0], p[1]); }), from: x.a.n.id, to: x.b.n.id};
      });
    }
    // 今日：期間の段を縦に通る線と「今日」（--accent2）。軸の上には小さな三角。帯と名前の下に描く（帯の字を線が消さない）
    this.today = null;
    if (L.today){
      var gT = D.el("g", {class: "today", opacity: 0}, svg);
      svg.insertBefore(gT, gBand);
      var tu = L.today.u, c0 = L.axisC + L.tickExt - 6, c1 = L.lanesEnd + 6;
      var p0 = this.xy(tu, c0), p1 = this.xy(tu, c1), tri = this.xy(tu, L.axisC - 2);
      D.el("path", {d: "M0,0L-9,-12L9,-12Z", fill: "var(--accent2)", transform: "translate(" + tri[0].toFixed(1) + " " + tri[1].toFixed(1) + ") rotate(" + (hz ? 0 : -90) + ")"}, gT);
      var tl = D.el("line", {x1: p0[0].toFixed(1), y1: p0[1].toFixed(1), x2: p1[0].toFixed(1), y2: p1[1].toFixed(1), stroke: "var(--accent2)", "stroke-width": 3}, gT);
      var tw = est(L.today.text, 24, self) * 1.05, tt;
      if (hz){
        var tx = Math.max(L.M + tw / 2, Math.min(this.W - tw / 2, tu));
        tt = D.el("text", {x: tx.toFixed(1), y: (c1 + 26).toFixed(1), "text-anchor": "middle", "font-size": 24, "font-weight": 700, fill: "var(--accent2)"}, gT);
      } else tt = D.el("text", {x: (c1 + 8).toFixed(1), y: (tu + 8).toFixed(1), "font-size": 24, "font-weight": 700, fill: "var(--accent2)"}, gT);
      tt.textContent = L.today.text;
      this.today = {g: gT, line: tl, u: tu};
    }
  }
  duration(k){
    var P = this.props, pl = this.plan(), d = k === pl.axisStep ? 0.5 : 0;
    pl.items.forEach(function(o){ if (o.step === k) d = Math.max(d, o.at + P.dur); });
    pl.edges.forEach(function(o){ if (o.step === k) d = Math.max(d, o.at + 0.4); });
    return d;
  }
  // 同じ段階の 2 つ目からの出来事の開始時刻（口述原稿の {cue} に合わせられる）
  cues(k){
    var c = [];
    this.plan().items.forEach(function(o){ if (o.step === k && o.at0 > 0 && c.indexOf(o.at) < 0) c.push(o.at); });
    return c.length ? c.sort(function(a, b){ return a - b; }) : null;
  }
  render(k, t, ctx){
    var D = base, P = this.props, self = this, vr = this.variant, T = P.dur, hz = this.hz;
    var lecture = !!ctx.preview, pl = this.plan(), FAINT = 0.45;
    if (lecture) FAINT = base.previewOpacity(this);
    // 段階 s の、start から len 秒の進み（前の段階なら 1、後の段階なら 0）
    var pr = function(s, start, len){ return s < k ? 1 : s > k ? 0 : D.prog(t, start, len); };
    // 授業の表示：後の段階は最後の形を薄く（テーマの --preview-opacity、ないときは 0.45）、今の段階はその薄さから濃くなる。形は動かさない（どの見せ方でも同じ）
    var faint = function(s, start){ return s < k ? 1 : s > k ? FAINT : FAINT + (1 - FAINT) * D.prog(t, start, T); };
    // 軸
    var A = this.axis, ea = lecture ? 1 : pr(pl.axisStep, 0, 0.5);
    var ax = D.lerp(A.p0[0], A.p1[0], ea), ay = D.lerp(A.p0[1], A.p1[1], ea);
    A.line.setAttribute("x2", (hz ? ax - 12 * Math.min(1, ea * 8) : ax).toFixed(2)); A.line.setAttribute("y2", (hz ? ay : ay - 12 * Math.min(1, ea * 8)).toFixed(2));
    A.head.setAttribute("transform", "translate(" + ax.toFixed(2) + " " + ay.toFixed(2) + ") rotate(" + A.ang + ") scale(" + Math.min(1, ea * 8).toFixed(3) + ")");
    A.g.setAttribute("opacity", lecture ? faint(pl.axisStep, 0).toFixed(3) : ea > 0 ? 1 : 0);
    A.ticks.setAttribute("opacity", (lecture ? 1 : pr(pl.axisStep, 0.2, 0.4)).toFixed(3));
    this.laneLabels.forEach(function(o){ o.g.setAttribute("opacity", (lecture ? faint(o.step, 0) : pr(o.step, 0, 0.45)).toFixed(3)); });
    var setLine = function(ln, p0, p1, e){
      ln.setAttribute("x1", p0[0].toFixed(2)); ln.setAttribute("y1", p0[1].toFixed(2));
      ln.setAttribute("x2", D.lerp(p0[0], p1[0], e).toFixed(2)); ln.setAttribute("y2", D.lerp(p0[1], p1[1], e).toFixed(2));
      ln.setAttribute("opacity", e > 0 ? 1 : 0);
    };
    // 箱の動きは 12 px まで（docs/conventions.md §1.2：どの見せ方も fade より遠くへ動かさない）。箱は軸の側から寄ってくる
    var OFF = 12;
    var place = function(g, cx, cy, s, d, e){
      var dx = -d[0] * OFF * (1 - e), dy = -d[1] * OFF * (1 - e);
      g.setAttribute("transform", s >= 1 && Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01 ? "" :
        "translate(" + (cx + dx).toFixed(2) + " " + (cy + dy).toFixed(2) + ") scale(" + s.toFixed(4) + ") translate(" + (-cx).toFixed(2) + " " + (-cy).toFixed(2) + ")");
    };
    this.points.forEach(function(o){
      var s = o.o.step, st = o.o.at, boxO, boxS = 1, e = 1, dotO, stemE;
      if (lecture){ boxO = dotO = faint(s, st); stemE = 1; o.stem.setAttribute("opacity", 1); }
      else if (vr === "draw"){
        // 軸からの線を先に引き、その先に箱が軸の側から 12 px 寄りながら出る
        dotO = pr(s, st, 0.2 * T); stemE = pr(s, st, 0.5 * T); e = boxO = pr(s, st + 0.45 * T, 0.55 * T); boxS = 0.92 + 0.08 * e;
      } else if (vr === "grow"){
        // 線を引きながら、箱が軸の側から 12 px 寄り、0.92 → 1 に大きくなる
        dotO = pr(s, st, 0.2 * T); stemE = pr(s, st, 0.4 * T);
        e = pr(s, st + 0.25 * T, 0.75 * T); boxO = Math.min(1, e * 1.6); boxS = 0.92 + 0.08 * e;
      } else {
        // fade：箱が軸の側から 12 px 寄りながら現れてから、線を引く
        e = pr(s, st, 0.75 * T); boxO = dotO = e; boxS = 0.92 + 0.08 * e; stemE = pr(s, st + 0.5 * T, 0.5 * T);
      }
      o.g.setAttribute("opacity", boxO.toFixed(3));
      place(o.g, o.cx, o.cy, boxS, o.dir, lecture ? 1 : e);
      o.dot.setAttribute("opacity", dotO.toFixed(3));
      setLine(o.stem, o.p0, o.p1, stemE);
      if (lecture) o.stem.setAttribute("opacity", dotO.toFixed(3));
    });
    // 期間と節目：段は軸の下（v なら右）。fade と grow は軸の側から 12 px 寄りながら現れる（grow は帯が両端 12 px ずつ伸びる）。
    // draw は帯を始まりから終わりへ引き（線を引くのと同じ）、名前は後から
    var ld = hz ? [0, 1] : [1, 0];
    this.lanes.forEach(function(o){
      var s = o.o.step, st = o.o.at, gO = 1, labO = 1, e = 1, w = 1, grow = 0, diaS = 1;
      if (lecture) gO = faint(s, st);
      else if (vr === "fade"){ e = gO = pr(s, st, 0.75 * T); }
      else if (vr === "grow"){ e = pr(s, st, 0.75 * T); gO = Math.min(1, e * 1.6); grow = 1 - e; if (o.dia) diaS = 0.92 + 0.08 * e; }
      else {
        w = pr(s, st, 0.7 * T); labO = pr(s, st + 0.6 * T, 0.4 * T); gO = w > 0 ? 1 : 0;
        if (o.dia){ diaS = pr(s, st, 0.4 * T); labO = pr(s, st + 0.4 * T, 0.6 * T); gO = diaS > 0 ? 1 : 0; }
      }
      o.g.setAttribute("opacity", gO.toFixed(3));
      o.lg.setAttribute("opacity", labO.toFixed(3));
      place(o.g, o.cx, o.cy, 1, ld, e);
      if (o.rect){
        var r = o.r, len = hz ? r.w : r.h, l = len * w, p = hz ? r.x : r.y;
        if (grow > 0){ var cut = Math.min(len * 0.15, 2 * OFF) * grow; l = len - cut; p += cut / 2; }
        o.rect.setAttribute(hz ? "x" : "y", p.toFixed(2)); o.rect.setAttribute(hz ? "width" : "height", Math.max(0, l).toFixed(2));
        // 進みの塗りは見えている帯の中だけ（draw・grow の途中でも帯からはみ出さない）
        var it = o.o, L = self.L;
        if (it.progEl){
          var pe = Math.min(p + l, it.progU[1]), c0p = L.groups[it.group].subC[it.sub], thp = L.groups[it.group].thick[it.sub];
          it.progEl.setAttribute("d", progPath(hz, p + 1, c0p + 1, pe - p - 2, thp - 2, it.pct >= 100 && pe >= it.progU[1] - 0.01));
        }
      }
      if (o.dia) o.dia.setAttribute("transform", "translate(" + o.mc[0].toFixed(1) + " " + o.mc[1].toFixed(1) + ")" + (diaS < 1 ? " scale(" + diaS.toFixed(4) + ")" : ""));
    });
    this.edges.forEach(function(o){ o.g.setAttribute("opacity", (lecture ? faint(o.step, o.at) : pr(o.step, o.at, 0.4)).toFixed(3)); });
    // after の矢印：作業が出る間に、始まりから矢じりへ引く（どの見せ方でも同じ）
    this.deps.forEach(function(o){
      var e = lecture ? 1 : pr(o.step, o.at + 0.3 * T, 0.7 * T);
      o.g.setAttribute("opacity", (lecture ? faint(o.step, o.at) : e > 0 ? 1 : 0).toFixed(3));
      o.line.setAttribute("stroke-dashoffset", (o.len * (1 - e)).toFixed(2));
      o.head.setAttribute("opacity", Math.max(0, Math.min(1, (e - 0.85) / 0.15)).toFixed(3));
    });
    // 今日の線と土日：軸の目盛りと一緒に
    var tickO = lecture ? faint(pl.axisStep, 0) : pr(pl.axisStep, 0.2, 0.4);
    if (this.today) this.today.g.setAttribute("opacity", tickO.toFixed(3));
    if (this.weekG) this.weekG.setAttribute("opacity", tickO.toFixed(3));
  }
};

// ---- 下の関数は m-timeline の中だけで使う（字の幅の見積もり・箱の中の行・詰め方・目盛り）
// 時刻：{v: 年を単位にした数, p: "n" | "y" | "m" | "d", y, m, d}。読めなければ null（日付の計算は Date を使わない）
// 線 p0 → p1 の名前（幅 w、高さ h）の置き場：線の真ん中（次に 1/3・2/3・1/4・3/4・端の近く）の横に、線から離して（近くになければ 24・48 px 遠くへ）。
// 上（か左）の側を先に試す。箱 obst と枠の外を避ける。返すのは字の基線の中心 {x, y, ok}（m-cycle と同じ）
function sideLabel(p0, p1, w, h, obst, W, H){
  var ux = p1[0] - p0[0], uy = p1[1] - p0[1], l = Math.hypot(ux, uy) || 1, nx = -uy / l, ny = ux / l, first = null;
  if (ny > 0 || (ny === 0 && nx > 0)){ nx = -nx; ny = -ny; }
  var ts = [0.5, 0.35, 0.65, 0.25, 0.75, 0.1, 0.9];
  for (var ex = 0; ex <= 48; ex += 24) for (var i = 0; i < ts.length; i++) for (var sd = 1; sd >= -1; sd -= 2){
    var d = Math.abs(nx) * w / 2 + Math.abs(ny) * h / 2 + 8 + ex;
    var cx = p0[0] + ux * ts[i] + sd * nx * d, cy = p0[1] + uy * ts[i] + sd * ny * d;
    var b = {l: cx - w / 2, r: cx + w / 2, t: cy - h / 2, b: cy + h / 2};
    var at = {x: cx, y: cy + 8, ok: true};
    if (!first) first = at;
    if (b.l < 0 || b.r > W || b.t < 0 || b.b > H) continue;
    if (obst.some(function(o){ return b.l < o.x + o.w + 4 && o.x - 4 < b.r && b.t < o.y + o.h + 4 && o.y - 4 < b.b; })) continue;
    return at;
  }
  return {x: first.x, y: first.y, ok: false};
}
function parseTime(v){
  if (typeof v === "number") return isFinite(v) ? {v: v, p: "n", y: v} : null;
  // 1 日の中の時刻 "H:MM" "HH:MM"（0:00〜24:00。24:00 は終わりにだけ意味がある）。v は時間（9:30 → 9.5）
  var tm = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(String(v));
  if (tm){ var hh = +tm[1], mm = +tm[2]; return hh > 24 || mm > 59 || (hh === 24 && mm) ? null : {v: hh + mm / 60, p: "t", h: hh, mi: mm}; }
  var m = /^\s*(-?\d{1,4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?\s*$/.exec(String(v));
  if (!m) return null;
  var y = +m[1], mo = m[2] ? +m[2] : 1, d = m[3] ? +m[3] : 1;
  var leap = (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
  var ml = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  if (mo < 1 || mo > 12 || d < 1 || d > ml[mo - 1]) return null;
  var doy = d - 1;
  for (var i = 0; i < mo - 1; i++) doy += ml[i];
  return {v: y + doy / (leap ? 366 : 365), p: m[3] ? "d" : m[2] ? "m" : "y", y: y, m: mo, d: d};
}
function tone(t){ return "var(--" + (/^(term|emph|muted|accent2|series-[1-4])$/.test(t || "") ? t : "term") + ")"; }
// 箱の地と字の色（m-tree・m-fishbone と同じ決まり）：term と emph はテーマの薄い色の地、emph は字も emph
function boxFill(t){ return t === "emph" ? "var(--emph-tint)" : /^(muted|accent2|series-[1-4])$/.test(t || "") ? tint(tone(t), 12) : "var(--term-tint)"; }
function textFill(t){ return t === "emph" ? "var(--emph)" : "var(--fg)"; }
function tint(c, p){ return "color-mix(in srgb," + c + " " + p + "%,var(--bg))"; }
// 字の幅（px）：base の textWidth（font の要素の字で測った幅）。mtext の *_^ は数えない（plain：mtext を通らない字）
function est(s, fs, font, plain){ return base.textWidth(s, fs, {font: font, mark: !plain}); }
// KaTeX の式の幅：一度置いて測る
// KaTeX の式のおよその幅（em）。\text{…} などの中は字ごとに、命令は表から（ない命令は 1 em）、^ と _ の中は 0.7 倍
var TEX_WIDE = {Longleftrightarrow: 1.86, longleftrightarrow: 1.86, Longrightarrow: 1.64, longrightarrow: 1.64, Longleftarrow: 1.64, longleftarrow: 1.64,
  longmapsto: 1.64, leftrightarrow: 1.0, Leftrightarrow: 1.0, rightarrow: 1.0, leftarrow: 1.0, Rightarrow: 1.0, Leftarrow: 1.0, to: 1.0, mapsto: 1.0,
  iff: 2.42, implies: 2.2, impliedby: 2.2, sum: 1.06, prod: 0.95, int: 0.56, quad: 1.0, qquad: 2.0, cdots: 1.17, ldots: 1.17, dots: 1.17, infty: 1.0,
  le: 1.06, ge: 1.06, leq: 1.06, geq: 1.06, ne: 1.06, neq: 1.06, approx: 1.06, equiv: 1.06, times: 1.0, div: 1.0, pm: 1.0, cdot: 0.5,
  alpha: 0.64, beta: 0.57, gamma: 0.52, delta: 0.45, theta: 0.47, lambda: 0.58, mu: 0.6, pi: 0.57, sigma: 0.57, omega: 0.62, Sigma: 0.72, Delta: 0.83, Omega: 0.72,
  ",": 0.17, ":": 0.22, ";": 0.28, "!": 0, " ": 0.33};
var TEX_SKIP = /^(left|right|big|Big|bigg|Bigg|displaystyle|textstyle|mathit|mathcal|mathbb|boldsymbol|hat|bar|vec|tilde|dot|overline|underline)$/;
function texCharEm(c){
  if (/[WM]/.test(c)) return 1.03;
  if (/[A-Z]/.test(c)) return 0.76;
  if (/[mw]/.test(c)) return 0.84;
  if (/[a-z]/.test(c)) return 0.53;
  if (/[0-9]/.test(c)) return 0.5;
  if (/[+=<>\-]/.test(c)) return 1.0;
  if (/[()\[\]|\/]/.test(c)) return 0.42;
  if (/[.,;:!' ]/.test(c)) return 0.3;
  return /[　-鿿＀-￯]/.test(c) ? 1.0 : 0.6;
}
// s の i 番目の { から対応する } の後ろまで
function texGroup(s, i){ var d = 0, j = i; do { var c = s.charAt(j); if (c === "{") d++; else if (c === "}") d--; j++; } while (d > 0 && j < s.length); return {inner: s.slice(i + 1, j - 1), end: j}; }
function texEm(src){
  var s = String(src || ""), i = 0, w = 0;
  while (i < s.length){
    var c = s.charAt(i);
    if (c === "\\"){
      var m = /^\\([a-zA-Z]+|.)/.exec(s.slice(i)), cmd = m ? m[1] : "";
      i += m ? m[0].length : 1;
      if (/^(text|textrm|textbf|mathrm|mathbf|operatorname|mbox)$/.test(cmd) && s.charAt(i) === "{"){
        var g = texGroup(s, i);
        for (var k = 0; k < g.inner.length; k++) w += texCharEm(g.inner.charAt(k));
        i = g.end; continue;
      }
      if (/^(frac|dfrac|tfrac)$/.test(cmd) && s.charAt(i) === "{"){
        var a = texGroup(s, i), b = s.charAt(a.end) === "{" ? texGroup(s, a.end) : {inner: "", end: a.end};
        w += Math.max(texEm(a.inner), texEm(b.inner)) * (cmd === "dfrac" ? 1 : 0.8) + 0.24;
        i = b.end; continue;
      }
      if (cmd === "sqrt"){ w += 0.85; continue; }
      if (TEX_SKIP.test(cmd)) continue;
      w += TEX_WIDE[cmd] !== undefined ? TEX_WIDE[cmd] : 1.0;
      continue;
    }
    if (c === "^" || c === "_"){
      i++;
      if (s.charAt(i) === "{"){ var sg = texGroup(s, i); w += texEm(sg.inner) * 0.7; i = sg.end; }
      else if (s.charAt(i) === "\\"){ var m2 = /^\\([a-zA-Z]+|.)/.exec(s.slice(i)); w += texEm(m2 ? m2[0] : "") * 0.7; i += m2 ? m2[0].length : 1; }
      else { w += texCharEm(s.charAt(i)) * 0.7; i++; }
      continue;
    }
    if (c === "{" || c === "}"){ i++; continue; }
    w += texCharEm(c); i++;
  }
  return w;
}
// TeX の式の幅（px）：KaTeX の字の幅（em）から見積もる（components 2.9.0）。前は式を一度置いて測っていたが、mount のときは KaTeX の字が
// まだ読み込まれていないことがあり、狭く出て（178 px のはずが 201 px）測る時刻で箱が変わった。字数 × 0.62 字の見積もりより狭くはしない
function texWidth(el, l){
  var est62 = Math.max(1, String(l.tex).replace(/\\[a-zA-Z]+/g, "x").replace(/[{}^_\\ ]/g, "").length) * 0.62;
  return Math.max(texEm(l.tex), est62) * l.size;
}
function labelLines(n, size, fill){
  fill = fill || "var(--fg)";
  if (n.tex) return [{tex: n.tex, src: n, size: size, fill: fill}];
  return String(n.label || "").split("\n").map(function(s){ return {text: s, size: size, fill: fill}; });
}
// 箱の大きさと行の位置（基線は前の行の下 0.3 字 ＋ 今の行の 1.12 字：字の箱どうしが重ならない）
function boxSize(el, lines){
  var w = 0, y = 10, prev = null;
  lines.forEach(function(l){
    l.w = l.tex ? texWidth(el, l) : est(l.text, l.size, el) * (l.weight ? 1.05 : 1);
    w = Math.max(w, l.w);
    y += prev ? 0.3 * prev.size + 1.12 * l.size : 0.9 * l.size;
    l.y = y; prev = l;
  });
  return {w: Math.ceil(w + 32), h: Math.ceil(y + 0.28 * prev.size + 10), lines: lines};
}
function boxDraw(el, g, x, y, bs, mark){
  bs.lines.forEach(function(l){
    // 式の枠は見積もった幅にし、中で中央に寄せる（KaTeX の字が読み込まれた後の幅で中央になる）
    if (l.tex){ var fo = MR.texFrame(g, x + bs.w / 2, y + l.y, l.src, "tex", {size: l.size, anchor: "middle", color: l.fill, w: l.w + 8, h: l.size * 1.6}, el.texSink);
      if (mark) for (var a in mark) fo.setAttribute(a, mark[a]);
      fo.firstChild.style.verticalAlign = "top"; fo.setAttribute("x", (x + bs.w / 2 - (l.w + 8) / 2).toFixed(1)); fo.setAttribute("width", (l.w + 8).toFixed(1)); fo.style.textAlign = "center"; }
    else base.mtext(g, x + bs.w / 2, y + l.y, l.text, Object.assign({"text-anchor": "middle", "font-size": l.size, fill: l.fill, "font-weight": l.weight || 400}, mark || {}));
  });
}
// 箱を軸に沿って並べる：望む位置（o.u）を中心に、重ならないように塊にまとめてずらす（順は変えない）。o.u0b に左（上）端
function pack(list, A, B, gap){
  var cl = [];
  list.slice().sort(function(p, q){ return p.u - q.u; }).forEach(function(o){
    var c = {items: [o], ext: o.eu, want: o.u - o.eu / 2};
    c.start = Math.max(A, Math.min(B - c.ext, c.want));
    cl.push(c);
    while (cl.length > 1){
      var p = cl[cl.length - 2], q = cl[cl.length - 1];
      if (p.start + p.ext + gap <= q.start + 0.01) break;
      // 塊をまとめ、望む位置の平均に置く
      var items = p.items.concat(q.items), ext = 0, sum = 0;
      items.forEach(function(x, j){ sum += x.u - x.eu / 2 - ext; ext += x.eu + (j < items.length - 1 ? gap : 0); });
      cl.splice(cl.length - 2, 2, {items: items, ext: ext, want: sum / items.length, start: Math.max(A, Math.min(B - ext, sum / items.length))});
    }
  });
  var disp = 0, over = false;
  cl.forEach(function(c){
    if (c.ext > B - A + 0.5) over = true;
    var s = c.start;
    c.items.forEach(function(x){ x.u0b = s; disp = Math.max(disp, Math.abs(s + x.eu / 2 - x.u)); s += x.eu + gap; });
  });
  return {disp: disp, over: over};
}
function fmtTime(a, ja){
  if (a.p === "t") return a.h + ":" + (a.mi < 10 ? "0" : "") + a.mi;
  var neg = a.y < 0, y = Math.abs(a.y);
  if (a.p === "n") return (a.v < 0 ? "−" : "") + String(Math.abs(a.v));
  if (ja){
    var s = (neg ? "前" : "") + y + "年";
    return a.p === "y" ? s : a.p === "m" ? s + a.m + "月" : s + a.m + "月" + a.d + "日";
  }
  var p2 = function(n){ return (n < 10 ? "0" : "") + n; };
  return (neg ? "−" : "") + y + (a.p === "y" ? "" : "-" + p2(a.m) + (a.p === "d" ? "-" + p2(a.d) : ""));
}
// 目盛り（期間があるときだけ）：time は切りのよい間隔（年・月・数）、even は使った時刻ごと。字が重なるものは間引く
function makeTicks(its, tmin, tmax, uniq, U, uA, uB, even, ja, hz, M, Lu, font){
  var out = [], T = parseTime;
  var minGap = function(w){ return hz ? w + 24 : 24 * 1.3 + 10; };
  if (even){
    var txt = {};
    its.forEach(function(o){ [o.a, o.b].forEach(function(a){ if (a && !(a.v in txt)) txt[a.v] = fmtTime(a, ja).replace(/年$/, ""); }); });
    uniq.forEach(function(v){ out.push({u: U(v), text: txt[v]}); });
  } else if (tmax > tmin){
    var fine = its.some(function(o){ return o.a.p === "m" || o.a.p === "d" || (o.b && (o.b.p === "m" || o.b.p === "d")); });
    var span = tmax - tmin, px = (uB - uA) / span;
    if (its[0] && its[0].a.p === "t"){
      // 1 日の中の時刻：切りのよい分の刻み（5 分〜6 時間）で、字が重ならないいちばん細かいもの。字は "9:00"
      [5, 10, 15, 20, 30, 60, 120, 180, 240, 360].some(function(st){
        out = [];
        for (var mn = Math.ceil(tmin * 60 / st - 1e-9) * st; mn <= tmax * 60 + 1e-9; mn += st)
          out.push({u: U(mn / 60), text: Math.floor(mn / 60) + ":" + (mn % 60 < 10 ? "0" : "") + (mn % 60)});
        var wmax = Math.max.apply(null, out.map(function(k){ return est(k.text, 24, font); }).concat([0]));
        return out.length <= 12 && px * st / 60 >= minGap(wmax);
      });
    } else if (fine && span <= 4){
      var y0 = Math.floor(tmin), m0 = 0;
      [1, 2, 3, 6, 12].some(function(stp){
        out = [];
        for (var mi = y0 * 12; mi <= Math.ceil(tmax) * 12; mi += stp){
          var y = Math.floor(mi / 12), m = mi - y * 12 + 1, v = T(y + "-" + m).v;
          if (v < tmin - 1e-9 || v > tmax + 1e-9) continue;
          out.push({u: U(v), y: y, m: m});
        }
        out.forEach(function(k, j){ k.text = ja ? (j === 0 || k.m === 1 ? k.y + "年" : "") + k.m + "月" : k.y + "-" + (k.m < 10 ? "0" : "") + k.m; });
        var wmax = Math.max.apply(null, out.map(function(k){ return est(k.text, 24, font); }).concat([0]));
        return out.length < 2 || px * stp / 12 >= minGap(wmax);
      });
    } else {
      var ints = its.every(function(o){ return o.a.p !== "n" || Math.round(o.a.v) === o.a.v; });
      var cands = [];
      for (var e = -3; e <= 6; e++) [1, 2, 5].forEach(function(m){ cands.push(m * Math.pow(10, e)); });
      cands.some(function(stp){
        if (ints && stp < 1) return false;
        var dg = Math.max(0, -Math.floor(Math.log10(stp) + 1e-9));
        out = [];
        for (var v = Math.ceil(tmin / stp - 1e-9) * stp; v <= tmax + 1e-9; v += stp) out.push({u: U(v), text: (v < 0 ? "−" : "") + Math.abs(v).toFixed(dg)});
        var wmax = Math.max.apply(null, out.map(function(k){ return est(k.text, 24, font); }).concat([0]));
        return out.length <= 12 && px * stp >= minGap(wmax);
      });
    }
  }
  return placeTicks(out, hz, M, Lu, font);
}
// 目盛りの字の位置と寄せ：両端で外に出ないように。重なるものは間引く（字のない細かい目盛り minor はそのまま）
function placeTicks(out, hz, M, Lu, font){
  var kept = [], last = -Infinity;
  out.forEach(function(k){
    if (k.minor){ kept.push(k); return; }
    var w = est(k.text, 24, font);
    if (hz){
      k.x = k.u; k.anchor = "middle";
      if (k.u - w / 2 < M){ k.x = Math.max(M, k.u - 6); k.anchor = "start"; }
      if (k.u + w / 2 > Lu){ k.x = Lu; k.anchor = "end"; }
      var lo = k.anchor === "start" ? k.x : k.anchor === "end" ? k.x - w : k.x - w / 2;
      if (lo < last + 16) return;
      last = lo + w;
    } else {
      if (k.u - 24 < last + 6) return;
      last = k.u + 8;
    }
    kept.push(k);
  });
  return kept;
}
// ---- 工程表（after・progress・today・unit）
// 進みの塗り：(u, c) から長さ len・太さ th。始まりの側の角は丸く、終わりの側は round のときだけ丸い（2 次ベジェの角で、h と v のどちらでも同じ式）
function progPath(hz, u, c, len, th, round){
  if (len <= 0) return "";
  var r0 = Math.min(7, len / 2, th / 2), r1 = round ? r0 : 0, P = function(a, b){ return (hz ? [a, b] : [b, a]).map(function(x){ return x.toFixed(2); }).join(","); };
  var e = u + len, d = c + th;
  return "M" + P(u + r0, c) + "L" + P(e - r1, c) + "Q" + P(e, c) + " " + P(e, c + r1) + "L" + P(e, d - r1) + "Q" + P(e, d) + " " + P(e - r1, d) +
    "L" + P(u + r0, d) + "Q" + P(u, d) + " " + P(u, d - r0) + "L" + P(u, c + r0) + "Q" + P(u, c) + " " + P(u + r0, c) + "Z";
}
// 終わり → 始まりの矢印の折れ線（u, c の点の列）。前の作業の終わり（帯の右端の中ほど、または終わり近くの帯の縁から縦に）から、
// 後の作業の始まり（帯の左端の中ほど）へ、横から入る。候補を順に試し、ほかの作業の帯と名前を横切らない最初のものを選ぶ（なければ
// 横切る数のいちばん少ないもの）：右端から出て縦に下りる → 縁から縦に出る → 後の作業の段の手前の隙間を通って回り込む（始まりが前の
// 作業の終わりに近すぎるとき）。名前が帯の右に書いてある前の作業は、縁からだけ出る
function routeDep(L, a, b, size){
  var row = function(o){ var g = L.groups[o.group]; return {c0: g.subC[o.sub], c1: g.subC[o.sub] + g.thick[o.sub], first: o.sub === 0, last: o.sub === g.subs.length - 1}; };
  var A = row(a), B = row(b), ca = (A.c0 + A.c1) / 2, cb = (B.c0 + B.c1) / 2, down = cb >= ca ? 1 : -1;
  var eu = b.kind === "band" ? b.u0 + 1.5 : b.u0 - 12, uMin = L.M + 4;
  // b の段の手前（a の側）の隙間の中ほど
  var cg = down > 0 ? B.c0 - (B.first ? 16 : L.LANEG / 2) : B.c1 + (B.last ? 8 : L.LANEG / 2);
  var xl = Math.max(uMin, eu - 22);
  // 縦の区間（u, c の範囲 p〜q）が横切る、ほかの作業の帯と名前（lo〜hi）の数
  var hits = function(pts){
    var n = 0;
    for (var j = 1; j < pts.length; j++){
      if (Math.abs(pts[j][0] - pts[j - 1][0]) > 0.01) continue;
      var u = pts[j][0], lo = Math.min(pts[j][1], pts[j - 1][1]), hi = Math.max(pts[j][1], pts[j - 1][1]);
      L.lanesIt.forEach(function(o){
        if (o === a || o === b) return;
        var r = row(o);
        if (r.c1 > lo + 1 && r.c0 < hi - 1 && u > o.lo - 8 && u < o.hi + 8) n++;
      });
    }
    return n;
  };
  var cands = [], side = [], su = a.kind === "band" ? a.u1 - 1.5 : a.u0 + 12, x0 = su + 10;
  // 縁から：帯の終わりから 20px 手前（同じ日に始まる後の作業にも横から入れる。同じ前の作業からの矢印は縦の線を共にする）、
  // ふさがっていれば 24・28・12・8px 手前（節目は ◆ の下か上の角）
  var sc = a.kind === "band" ? (down > 0 ? A.c1 : A.c0) : ca + down * 12, svs = [];
  if (a.kind === "band") [20, 24, 28, 12, 8].forEach(function(d){ if (a.u1 - 1.5 - d >= a.u0 + 5.5) svs.push(a.u1 - 1.5 - d); });
  else svs.push(a.u0);
  if (!svs.length) svs.push((a.u0 + a.u1) / 2);
  // 後の作業の a の側の縁に、始まりの近くで縦に入る（始まりが前の作業の終わりと同じ日のとき。節目は ◆ の角へ）
  var eb = b.kind === "band" ? (down > 0 ? B.c0 : B.c1) : cb - down * 12;
  var topOK = function(x, c){ return Math.abs(eb - c) >= 22 && (b.kind === "band" ? x >= b.u0 + 5.5 && x <= Math.min(b.u1 - 7.5, b.u0 + 25.5) : Math.abs(x - b.u0) < 0.01); };
  if (a.where !== "after"){
    if (topOK(x0, ca)) side.push([[su, ca], [x0, ca], [x0, eb]]);
    if (b.kind === "ms" && b.u0 >= x0) side.push([[su, ca], [b.u0, ca], [b.u0, eb]]);
  }
  svs.forEach(function(v){ if (topOK(v, sc)) side.push([[v, sc], [v, eb]]); });
  // 後の作業の名前が始まりの手前に書いてあれば、横からは入らない
  if (b.where === "before") cands = cands.concat(side);
  if (a.where !== "after") for (var u = x0; u <= eu - 22; u += 4) cands.push([[su, ca], [u, ca], [u, cb], [eu, cb]]);
  svs.forEach(function(v){ if (eu - 22 >= v) cands.push([[v, sc], [v, cb], [eu, cb]]); });
  if (b.where !== "before") cands = cands.concat(side);
  if (a.where !== "after") cands.push([[su, ca], [x0, ca], [x0, cg], [xl, cg], [xl, cb], [eu, cb]]);
  svs.forEach(function(v){ cands.push([[v, sc], [v, cg], [xl, cg], [xl, cb], [eu, cb]]); });
  var best = null, bh = Infinity;
  for (var k = 0; k < cands.length; k++){ var h = hits(cands[k]); if (h < bh){ bh = h; best = cands[k]; if (!h) break; } }
  return best;
}
// 日付 ↔ 通しの日（1970-01-01 = 0。グレゴリオ暦。Date は使わない）
function dnum(y, m, d){
  y -= m <= 2 ? 1 : 0;
  var era = Math.floor(y / 400), yoe = y - era * 400, doy = Math.floor((153 * (m + (m > 2 ? -3 : 9)) + 2) / 5) + d - 1;
  return era * 146097 + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - 719468;
}
function civil(z){
  z += 719468;
  var era = Math.floor(z / 146097), doe = z - era * 146097, yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  var doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100)), mp = Math.floor((5 * doy + 2) / 153), d = doy - Math.floor((153 * mp + 2) / 5) + 1, m = mp + (mp < 10 ? 3 : -9);
  return {y: yoe + era * 400 + (m <= 2 ? 1 : 0), m: m, d: d};
}
function yearLen(y){ return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365; }
// 年を単位にした時刻（parseTime の v）↔ 通しの日
function dayOf(v){ var y = Math.floor(v); return dnum(y, 1, 1) + (v - y) * yearLen(y); }
function vOfDay(z){ var c = civil(z); return c.y + (z - dnum(c.y, 1, 1)) / yearLen(c.y); }
function weekday(z){ return ((z % 7) + 7 + 4) % 7; }   // 0 = 日曜 … 6 = 土曜
// unit = day | week | month の目盛り。字の間隔が足りるいちばん細かい刻みを選び（字は 24px のまま）、刻みの間の目盛りは字なしの短い線にする
function unitTicks(unit, tmin, tmax, U, ja, hz, M, Lu, uA, uB, font){
  var z0 = Math.ceil(dayOf(tmin) - 1e-6), z1 = Math.floor(dayOf(tmax) + 1e-6), weekends = [];
  var gapOK = function(list){
    for (var j = 1; j < list.length; j++){
      var need = hz ? (est(list[j - 1].text, 24, font) + est(list[j].text, 24, font)) / 2 + 24 : 24 * 1.3 + 10;
      if (list[j].u - list[j - 1].u < need) return false;
    }
    return true;
  };
  var md = function(c){ return c.m + "/" + c.d; };
  var cands = [], best = null;
  if (unit === "month"){
    var c0 = civil(z0), c1 = civil(z1), mi0 = c0.y * 12 + c0.m - 1 + (c0.d > 1 ? 1 : 0), mi1 = c1.y * 12 + c1.m - 1;
    [1, 2, 3, 6, 12, 24, 60, 120].forEach(function(stp){
      var all = [], lab = [];
      for (var mi = mi0; mi <= mi1; mi++){
        var y = Math.floor(mi / 12), m = mi - y * 12 + 1, k = {u: U(vOfDay(dnum(y, m, 1))), y: y, m: m};
        if ((mi - mi0) % stp === 0) lab.push(k); else all.push({u: k.u, text: "", minor: true});
      }
      lab.forEach(function(k, j){ k.text = ja ? (j === 0 || k.m === 1 || stp >= 12 ? k.y + "年" : "") + (stp >= 12 && k.m === 1 ? "" : k.m + "月") : k.y + "-" + (k.m < 10 ? "0" : "") + k.m; });
      cands.push({lab: lab, minor: all});
    });
  } else {
    var steps = unit === "week" ? [7, 14, 28, 56, 91, 182] : [1, 2, 7, 14, 28, 56];
    steps.forEach(function(stp){
      var all = [], lab = [], wk = 0, prev = null;
      for (var z = z0; z <= z1; z++){
        var isMon = weekday(z) === 1, u = U(vOfDay(z));
        if (unit === "week" && !isMon) continue;
        var on = stp < 7 ? (z - z0) % stp === 0 : isMon && (wk++ % (stp / 7)) === 0;
        if (on){
          var c = civil(z);
          lab.push({u: u, text: unit === "day" && stp < 7 && prev && prev.m === c.m ? String(c.d) : md(c)});
          prev = c;
        } else all.push({u: u, text: "", minor: true});
      }
      cands.push({lab: lab, minor: all});
    });
  }
  for (var i = 0; i < cands.length && !best; i++) if (gapOK(cands[i].lab)) best = cands[i];
  best = best || cands[cands.length - 1];
  // 刻みの間の目盛りは、間隔が 8px 以上あるときだけ
  var pxMinor = best.minor.length > 1 ? Math.abs(best.minor[1].u - best.minor[0].u) : Infinity;
  var out = best.lab.concat(pxMinor >= 8 ? best.minor : []).sort(function(p, q){ return p.u - q.u; });
  if (unit === "day"){
    // 土日：土曜の始まりから月曜の始まりまで（時間の範囲の中だけ）
    for (var z = z0 - 1; z <= z1; z++) if (weekday(z) === 6){
      var p = Math.max(uA, U(vOfDay(z))), q = Math.min(uB, U(vOfDay(z + 2)));
      if (q > p + 1) weekends.push([p, q]);
    }
  }
  return {ticks: placeTicks(out, hz, M, Lu, font), weekends: weekends};
}
return Part;
});
