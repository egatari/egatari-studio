// m-kpi：大きな数字の札（KPI）を段階ごとに出す。数字は 0（か from）から数え上げ、下に増減の矢印と一言
// <m-kpi style="height:300px"><script type="application/json">
//   {"cards": [{"label": "作成時間", "value": 62, "unit": "%", "prefix": "−", "delta": {"dir": "down", "text": "前の版から 8 pt", "good": true}, "note": "1 本あたり"}]}
// （JSON の終わり）</m-kpi>
// 段階：既定は札 1 枚 = 1 段階（per-step で n 枚ずつ、札の step で直接、at で段階の中の開始秒）
// 数え上げは (k, t) だけで決まる（初めに速く、終わりにゆっくり。t = Infinity なら最後の値）。count="false" で数えずに出す
// 札の幅は cols（既定は札の数、4 まで）で決める。数字と単位の幅はテーマの字の幅の表で測って中央にそろえ（字の読み込みを待たない）、
// 札の幅に入らなければ全部の札の数字を同じ比で縮める（40 px まで。それでも入らない札は単位を下の行に。2.0.7、handoff #137）
// 見せ方（docs/conventions.md §1）：count（数え上げ、既定）・rise（最後の値のまま少し小さい大きさから戻る）・flip（右の桁から 1 桁ずつ
// めくれて止まる）・underline（出たあと数字の下に線を引く）。段階の数・長さ・合図・最後の中身はどれも同じ
// 2.0（Egatari spec §6.1 の部品）：base の MotionElement・el・mtext・prog・lerp・clamp・variant・previewOpacity を使い、プレイヤーのグローバルは使わない
egatariParts.define({name: "kpi", version: "2.0.8", requires: {base: "1.3.1"}, element: "m-kpi"}, function(deps){
"use strict";
var base = deps.base;
return class extends base.MotionElement {
  static partName = "kpi";   // the registry name (define meta name), for report prefixes
  static variants = ["count", "rise", "flip", "underline"];
  // データの形（kit/shape.js）
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["cards"], properties: {
      cards: {type: "array", minItems: 1, items: {type: "object", required: ["value"], properties: {
        label: {type: "string"}, value: {type: "number"}, digits: {type: "integer"}, unit: {type: "string"}, prefix: {type: "string"}, from: {type: "number"}, tone: {type: "string"},
        delta: {type: "object", properties: {dir: {enum: ["up", "down"]}, text: {type: "string"}, good: {type: "boolean"}}}, note: {type: "string"}, step: {type: "integer"}, at: {type: "number"}}}}}},
    example: {cards: [{label: "作成時間", value: 62, unit: "%", prefix: "−", delta: {dir: "down", text: "前の版から 8 pt", good: true}}]},
  };
  static props = {
    cols:       {type: "number", default: 0, doc: "1 行のカードの数（0 = カードの数、4 まで）"},
    digits:     {type: "number", default: 0, doc: "数字の小数桁（カードの digits が優先）"},
    "per-step": {type: "number", default: 1, doc: "1 ステップに出すカードの数（0 = 全部をステップ 1 で）"},
    dur:        {type: "number", default: 1.2, doc: "数え上げの秒数"},
    stagger:    {type: "number", default: 0.3, doc: "同じステップのカードの出だしのずれ（秒）"},
    count:      {type: "bool", default: true, doc: "数字を数え上げる"},
    size:       {type: "number", default: 0, doc: "数字の字の大きさ（px。0 = カードの高さから）"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    var m = 0;
    this.plan().forEach(function(o){ m = Math.max(m, o.step); });
    return m;
  }
  plan(){
    if (this._plan) return this._plan;
    var P = this.props, per = P["per-step"], seen = {};
    return (this._plan = ((this.data || {}).cards || []).map(function(c, i){
      var step = c.step !== undefined ? c.step : per > 0 ? Math.floor(i / per) + 1 : 1;
      var j = seen[step] = (seen[step] || 0) + 1;
      return {c: c, step: step, at: c.at !== undefined ? c.at : +((j - 1) * P.stagger).toFixed(3)};
    }));
  }
  mount(ctx){
    var P = this.props, D = base, self = this, pl = this.plan();
    var vr = this.variant = base.variant(this);
    // count="false"（数えない）が見せ方より強い：数える見せ方なら rise にする
    if (!P.count && (vr === "count" || vr === "flip")){
      console.info('[kpi] count="false", so the variant "' + vr + '" is shown as "rise"');
      vr = this.variant = "rise";
    }
    this.style.display = "block"; this.style.position = "relative";
    var W = this.clientWidth, H = this.clientHeight;
    var svg = D.el("svg", {viewBox: "0 0 " + W + " " + H, width: W, height: H, "aria-hidden": "true", style: "display:block;overflow:visible"}, this);
    // 読み上げ：最後の形（札ごとの名前・最後の値・増減・一言）を 1 文で。作者の aria-label があればそれを使う（上書きしない）
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "img");
    if (!this._aria){
      var ja = /^ja\b/i.test(ctx.lang || "ja");
      this.setAttribute("aria-label", pl.map(function(o){
        var c = o.c, dg = c.digits !== undefined ? c.digits : P.digits;
        var more = [c.delta ? (c.delta.dir === "down" ? "↓ " : "↑ ") + (c.delta.text || "") : "", c.note || ""].filter(function(x){ return x.trim(); });
        return (c.label ? c.label + " " : "") + (c.prefix || "") + self.fmt(c.value, dg) + (c.unit || "") + (more.length ? (ja ? "（" + more.join("、") + "）" : " (" + more.join(", ") + ")") : "");
      }).join(ja ? "、" : "; "));
    }
    var n = pl.length || 1, cols = P.cols || Math.min(4, n), rows = Math.ceil(n / cols), gap = 28;
    var cw = Math.max(0, (W - gap * (cols - 1)) / cols), ch = Math.max(0, (H - gap * (rows - 1)) / rows);
    var size = P.size || Math.max(48, Math.min(84, ch * 0.3, cw * 0.24));
    // 字の幅（base の textWidth：テーマの字で測った幅。mk：mtext で書く字で、*_^ は数えない）
    var est = function(s, sz, mk){ return D.textWidth(s, sz, {font: self, mark: !!mk}); };
    // 数字と単位をカードの幅に収める（handoff #137：「852.1 M トークン」がカードの外に出た）。幅は大きさに比例するので 1 px あたりで測り、
    // 一番長いカードに合わせて全部のカードを同じ大きさで縮める（並んだ数字の大きさをそろえる）。MIN より小さくしないと収まらないカードだけ、
    // 単位を数字の下の行に回し、それでも数字が入らなければそのカードの数字だけを縮める。数え上げの途中の値（from）の幅も見る
    var PAD = 20, MIN = 40, UR = 0.46, avail = Math.max(1, cw - 2 * PAD);
    var dgOf = function(c){ return c.digits !== undefined ? c.digits : P.digits; };
    var numW1 = function(c){ var dg = dgOf(c); return Math.max(est((c.prefix || "") + self.fmt(c.value, dg), 1), est((c.prefix || "") + self.fmt(c.from || 0, dg), 1)); };
    var fitOf = function(c){ return (avail - (c.unit ? 6 : 0)) / (numW1(c) + (c.unit ? UR * est(c.unit, 1) : 0)); };
    // 共通の大きさは、MIN 以上で 1 行に収まるカードだけで決める（1 枚だけ長いカードが全部を小さくしない。そのカードは単位を下の行に）
    var fit = size, lo = Math.min(MIN, size);
    pl.forEach(function(o){ var f = fitOf(o.c); if (f >= lo) fit = Math.min(fit, f); });
    if (fit < size) size = Math.max(lo, Math.floor(fit));   // 収まるなら今までどおりの大きさ
    // 行ごとに、1 枚でも増減か一言があれば、その行の数字は全部同じ高さ（handoff #137 の 3）
    var rowLow = {};
    pl.forEach(function(o, i){ var r = Math.floor(i / cols); if (o.c.delta || o.c.note) rowLow[r] = true; });
    this.cards = pl.map(function(o, i){
      var c = o.c, x = (i % cols) * (cw + gap), y = Math.floor(i / cols) * (ch + gap), cx = x + cw / 2;
      var col = "var(--" + (/^(term|emph|accent2|series-[1-4])$/.test(c.tone || "") ? c.tone : "term") + ")";
      var g = D.el("g", {opacity: 0}, svg);
      D.el("rect", {x: x, y: y, width: cw, height: ch, rx: 12, fill: "var(--term-tint)"}, g);
      D.el("rect", {x: x, y: y, width: cw, height: 7, rx: 3, fill: col}, g);
      // 行の位置：名前・数字・増減・一言を札の高さに配る
      var hasD = !!c.delta, hasN = !!c.note;
      // このカードの数字の大きさ：収まらなければ単位を下の行に（stack）、それでも数字が入らなければ数字だけを縮める
      var nW1 = numW1(c), stack = !!c.unit && size * (nW1 + UR * est(c.unit, 1)) + 6 > avail + 0.5;
      var sz = stack ? Math.min(size, Math.floor(avail / nW1)) : size;
      var yl = y + 26 + 26, yn = y + ch * (rowLow[Math.floor(i / cols)] ? 0.5 : 0.6) + sz * 0.36;
      D.mtext(g, cx, yl, c.label || "", {"text-anchor": "middle", "font-size": 26, "font-weight": 700});
      var dg = dgOf(c), usz = Math.round(sz * UR);
      var finalS = (c.prefix || "") + self.fmt(c.value, dg);
      var nw = est(finalS, sz), uw = c.unit && !stack ? est(c.unit, usz) + 6 : 0, xr = stack ? cx + nw / 2 : cx - (nw + uw) / 2 + nw;
      var ys = 0;   // 単位を下の行に回したときの、その下の行の高さ（増減を下げる）
      var gn = D.el("g", {}, g);   // 数字と単位（rise はこれを拡大する）
      var num = D.el("text", {x: xr.toFixed(1), y: yn.toFixed(1), "text-anchor": "end", "font-size": sz, "font-weight": 700, fill: col, style: "font-variant-numeric:tabular-nums"}, gn);
      if (c.unit && !stack){ var u = D.el("text", {x: (xr + 6).toFixed(1), y: yn.toFixed(1), "font-size": usz, "font-weight": 700, fill: col}, gn); u.textContent = c.unit; }
      else if (c.unit){
        // 下の行の単位：長すぎればそれも幅に収める
        usz = Math.min(Math.max(24, usz), Math.floor(avail / Math.max(0.01, est(c.unit, 1))));
        ys = Math.round(usz * 1.2 + sz * 0.12);
        var u2 = D.el("text", {x: cx.toFixed(1), y: (yn + ys).toFixed(1), "text-anchor": "middle", "font-size": usz, "font-weight": 700, fill: col}, gn); u2.textContent = c.unit;
      }
      // flip：字ごとの tspan（桁だけがめくれる。y でなく dy で前の字との差を書く：y を書くと字の塊が分かれて右寄せが崩れる）
      var digits = null;
      if (vr === "flip"){
        digits = [...finalS].map(function(ch){
          var ts = D.el("tspan", {}, num); ts.textContent = ch;
          return {ts: ts, d: /[0-9]/.test(ch) ? +ch : null};
        });
        var nd = digits.filter(function(o){ return o.d !== null; }).length, j = 0;
        for (var q = digits.length - 1; q >= 0; q--) if (digits[q].d !== null) digits[q].j = j++, digits[q].n = nd;
      }
      var line = vr === "underline" ? D.el("line", {x1: (xr - nw).toFixed(1), x2: (xr - nw).toFixed(1), y1: (yn + ys + sz * 0.14).toFixed(1), y2: (yn + ys + sz * 0.14).toFixed(1), stroke: "var(--term)", "stroke-width": 5, "stroke-linecap": "round"}, g) : null;
      var gd = null;
      if (hasD){
        // 増減：▲ / ▼ と一言。良い向き（good、既定は up）なら --term、悪い向きなら --emph
        var up = c.delta.dir !== "down", good = c.delta.good !== undefined ? !!c.delta.good : up;
        var dc = good ? "var(--term)" : "var(--emph)", yd = yn + ys + Math.max(44, sz * 0.62), tw = est(c.delta.text || "", 24, true) + 30;
        gd = D.el("g", {opacity: 0}, g);
        var tx = cx - tw / 2;
        D.el("path", {d: up ? "M0,-9L9,7L-9,7Z" : "M0,9L9,-7L-9,-7Z", fill: dc, transform: "translate(" + (tx + 9).toFixed(1) + " " + (yd - 8).toFixed(1) + ")"}, gd);
        D.mtext(gd, tx + 30, yd, c.delta.text || "", {"font-size": 24, fill: dc, "font-weight": 700});
      }
      var note = hasN ? D.mtext(g, cx, y + ch - 22, c.note, {"text-anchor": "middle", "font-size": 24, fill: "var(--muted)"}) : null;
      return {o: o, g: g, gn: gn, num: num, gd: gd, dg: dg, from: c.from || 0, cx: cx, cy: y + ch / 2, xn: xr - nw / 2 + uw / 2, yn: yn + ys / 2, size: sz, digits: digits, line: line, lx: xr - nw, lw: nw + uw};
    });
  }
  fmt(v, dg){
    var s = Math.abs(v).toFixed(dg).split("."), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return (v < 0 ? "−" : "") + i + (s[1] ? "." + s[1] : "");
  }
  duration(k){
    var P = this.props, d = 0;
    this.plan().forEach(function(o){ if (o.step === k) d = Math.max(d, o.at + (P.count ? P.dur : 0.45) + (o.c.delta ? 0.4 : 0)); });
    return d;
  }
  cues(k){
    var c = [];
    this.plan().forEach(function(o){ if (o.step === k && o.at > 0) c.push(o.at); });
    return c.length ? c.sort(function(a, b){ return a - b; }) : null;
  }
  render(k, t, ctx){
    var P = this.props, D = base, self = this;
    // 先の段階を薄く見せる表示（授業の表示）：後の段階の札を最後の値で、テーマの --preview-opacity の濃さに（動かさない）
    var preview = !!ctx.preview, PV = preview ? base.previewOpacity(this) : 1;
    this.cards.forEach(function(o){
      var s = o.o.step, at = o.o.at, ahead = preview && s > k;
      var tt = s < k || ahead ? Infinity : s > k ? -1 : t;   // この札の段階の中の時刻（-1 = まだ）
      var e = tt < 0 ? 0 : D.prog(tt, at, 0.45);
      o.g.setAttribute("opacity", ahead ? PV.toFixed(3) : e.toFixed(3));
      o.g.setAttribute("transform", "translate(0 " + ((1 - e) * 14).toFixed(2) + ")");
      var vr = self.variant, span = P.count ? P.dur : 0.45;
      if (vr === "count"){
        // 数え上げ：ease-out（初めに速く）。t = Infinity なら最後の値
        var c = tt < 0 ? 0 : tt === Infinity || !P.count ? 1 : D.clamp((tt - at) / P.dur);
        var q = 1 - Math.pow(1 - c, 3), v = D.lerp(o.from, o.o.c.value, q);
        o.num.textContent = (o.o.c.prefix || "") + self.fmt(c >= 1 ? o.o.c.value : v, o.dg);
      } else if (vr === "rise"){
        // 最後の値のまま、0.85 倍から元の大きさへ（札が現れるのと同じ 0.45 秒）
        var s = 0.85 + 0.15 * (tt < 0 ? 0 : D.prog(tt, at, 0.45)), cx = o.xn, cy = o.yn - o.size * 0.35;
        o.num.textContent = (o.o.c.prefix || "") + self.fmt(o.o.c.value, o.dg);
        o.gn.setAttribute("transform", s >= 1 ? "" : "translate(" + cx.toFixed(1) + " " + cy.toFixed(1) + ") scale(" + s.toFixed(4) + ") translate(" + (-cx).toFixed(1) + " " + (-cy).toFixed(1) + ")");
      } else if (vr === "flip"){
        // 札が出たあと（0.45 秒）、右の桁から 1 桁ずつ 0 → 最後の数字へめくれて、上から定位置に止まる（段階の長さの中で終わる）
        var t0 = at + 0.45, len = Math.max(0.1, span - 0.45), prev = 0;
        o.digits.forEach(function(d){
          var off = 0;
          if (d.d !== null){
            var w = len / (d.n + 1), st = t0 + d.j * w, e = tt < 0 ? 0 : tt === Infinity ? 1 : D.clamp((tt - st) / (2 * w));
            var shown = e >= 1 ? d.d : Math.min(d.d, Math.floor(e * (d.d + 1))), frac = (e * (d.d + 1)) % 1;
            d.ts.textContent = String(shown);
            // めくれる桁は上から少し（字の 0.12）下りて止まる
            off = e > 0 && e < 1 ? -(1 - D.prog(frac, 0, 1)) * o.size * 0.12 : 0;
          }
          d.ts.setAttribute("dy", (off - prev).toFixed(1));
          prev = off;
        });
      } else {
        // underline：最後の値で出て、数字の下に左から右へ線を引く
        o.num.textContent = (o.o.c.prefix || "") + self.fmt(o.o.c.value, o.dg);
        // 線は段階の長さの中で引き終える（count="false" なら段階は 0.45 秒なので、後半の半分で引く）
        var u0 = Math.min(0.45, span * 0.5), u = tt < 0 ? 0 : D.prog(tt, at + u0, span - u0);
        o.line.setAttribute("x2", (o.lx + o.lw * u).toFixed(1));
        o.line.setAttribute("opacity", u > 0 ? 1 : 0);
      }
      if (o.gd) o.gd.setAttribute("opacity", (tt < 0 ? 0 : D.prog(tt, at + (P.count ? P.dur : 0.45) * 0.85, 0.4)).toFixed(3));
    });
  }
};
});
