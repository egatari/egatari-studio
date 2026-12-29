// m-chat-choice：会話の続きを学習者が選ぶ。選ぶとその場で続きが出て、ほかの選択肢とも見比べられる
// <m-chat-choice style="height:460px"><script type="application/json">
//   {"people": {…m-chat と同じ…}, "lines": [{"who": "guest", "text": "もう鳴りません。"}],
//    "ask": "あなたが店員なら、最初に何と言う？", "who": "staff",
//    "choices": [{"text": "保証書はお持ちですか。", "then": [{"who": "guest", "text": "…"}], "note": "…"}, …], "example": 1, "answer": 1}
// （JSON の終わり）</m-chat-choice>
// ステップ：lines の 1 行ずつ → 問いと選択肢（操作できる）→ まとめ（example の枝）。だれが何を選んでもステップの数と長さは変わらない
// 見る人の入力（仕様 §8.4 Viewer input）：_first（最初に選んだもの＝答え。「あなた」の印）と _view（今見ている枝）。
//   同じスライドにいる間は残り、ctx.entered（ほかのスライドから入る・飛ぶ）で消える。ctx.reset はフォーカスだけを外す
// 答え（ctx.answer）：まとめに着いたとき、最初に選んだもので 1 回。後で押すのは見比べで、答えではない。選ばずに着いたら呼ばない
// 動画・印刷：選択肢は押せない字で、作者の example の枝を出す。先のステップを薄く見せる表示では先を見せない（続きが答え）
egatariParts.define({name: "chat-choice", version: "2.0.0", requires: {base: "1.3.1", "chat-core": "1.0.0"}, element: "m-chat-choice"}, function(deps){
"use strict";
var base = deps.base, C = deps["chat-core"], CSS_ID = "chat-choice-2-0-0-css";
var TEXT = {ja: {you: "あなた", mine: "あなたの選択", right: "正解", then: "その後："}, en: {you: "You", mine: "Your choice", right: "Correct", then: "What follows: "}};
// 間は m-chat（.34em）より少し詰める：行 1 つ・選択肢 3〜4 つ・その後 1 行・note で 380 px に入る（結論の行のあるスライドのパーツの高さ）
var CSS = [
  "m-chat-choice .ch-box{gap:.3em}",
  "m-chat-choice .cc-ask{font-weight:700;color:var(--term)}",
  "m-chat-choice .cc-list{display:grid;grid-template-columns:1fr 1fr;gap:.3em .5em}",
  "m-chat-choice .cc-btn{font:inherit;color:var(--fg);background:var(--bg);border:3px solid var(--muted);border-radius:.4em;min-height:52px;padding:.12em .5em;display:flex;align-items:center;gap:.5em;text-align:start;margin:0}",
  "m-chat-choice button.cc-btn{cursor:pointer}",
  "m-chat-choice button.cc-btn:focus-visible{outline:4px solid var(--term);outline-offset:2px}",
  "m-chat-choice .cc-btn.cc-on{border-color:var(--term);background:var(--term-tint)}",
  "m-chat-choice .cc-key{flex:none;font-weight:700;color:var(--term);width:1.1em;text-align:center}",
  "m-chat-choice .cc-key[role]{font-size:1.4em;line-height:1;width:.8em}",
  "m-chat-choice .cc-text{flex:1;min-width:0;overflow-wrap:anywhere;white-space:pre-line}",
  "m-chat-choice .cc-mine{flex:none;font-size:27px;font-weight:700;color:var(--term);line-height:1.1;white-space:nowrap}",
  "m-chat-choice .cc-stack{display:grid}",
  "m-chat-choice .cc-branch{grid-area:1/1;align-self:start;display:flex;flex-direction:column;gap:.3em}",
  "m-chat-choice .cc-note{border-inline-start:6px solid var(--term);padding-inline-start:.5em}",
  "m-chat-choice .cc-live{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}",
  "@media print{m-chat-choice .cc-mine{visibility:hidden!important}}",
].join("\n");
return class extends base.MotionElement {
  static partName = "chat-choice";
  static interactive = true;
  static viewerInput = true;
  static preview = "none";
  static questions = ["q"];
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["ask", "who", "choices", "example"], properties: {
      people: {type: "object"}, lines: {type: "array", items: C.LINE}, ask: {type: "string"}, who: {type: "string"},
      choices: {type: "array", minItems: 2, maxItems: 4, items: {type: "object", additionalProperties: false, required: ["text", "then"], properties: {
        text: {type: "string"}, face: C.LINE.properties.face, then: {type: "array", minItems: 1, maxItems: 3, items: C.LINE}, note: {type: "string"}}}},
      example: {type: "integer"}, answer: {type: "integer"}}},
    example: {people: {a: {name: "店員"}, b: {name: "お客さま"}}, lines: [{who: "b", text: "動きません。"}], ask: "何と言う？", who: "a",
      choices: [{text: "保証書は？", then: [{who: "b", text: "先に謝って。"}]}, {text: "すみません。", then: [{who: "b", text: "直りますか。"}]}], example: 1},
  };
  static props = {
    fade: {type: "number", default: 0.45, doc: "1 行が現れる秒数"},
  };
  plan(){
    if (this._plan) return this._plan;
    var ls = (this.data.lines || []).map(function(l, i){ return {l: l, step: l.step !== undefined ? l.step : i + 1, at: l.at || 0}; });
    return (this._plan = {lines: ls, ask: Math.max.apply(null, ls.map(function(p){ return p.step; }).concat([0])) + 1});
  }
  get steps(){ return this.plan().ask + 1; }
  duration(k){
    var P = this.props, d = 0, n = this.data.choices[this.example()].then.length;
    this.plan().lines.forEach(function(p){ if (p.step === k) d = Math.max(d, p.at + P.fade); });
    return k === this.plan().ask ? P.fade : k === this.plan().ask + 1 ? 0.5 * (n + 1) + P.fade : d;
  }
  example(){ var e = this.data.example; return e >= 0 && e < this.data.choices.length ? e : 0; }
  mount(ctx){
    var self = this, d = this.data, n = d.choices.length, T = this.T = /^ja\b/i.test(ctx.lang || "ja") ? TEXT.ja : TEXT.en, who = C.people(d.people, ctx, "chat-choice");
    ["example", "answer"].forEach(function(f){ if (d[f] !== undefined && !(d[f] >= 0 && d[f] < n)) ctx.report("data", "[chat-choice] " + f + " " + d[f] + " is not a choice (0–" + (n - 1) + ")"); });
    this.video = ctx.mode === "video"; this._answer = typeof ctx.answer === "function" ? ctx.answer : null; this._first = this._view = null;
    C.style();
    if (!document.getElementById(CSS_ID)){ var s = C.make("style", ""); s.id = CSS_ID; s.textContent = CSS; document.head.appendChild(s); }
    this.style.display = "block"; this.style.position = "relative";
    var box = this.box = C.make("div", "ch-box"); this.appendChild(box);
    this.rows = this.plan().lines.map(function(p){ var r = C.row(p.l, who); box.appendChild(r.el); return {p: p, r: r}; });
    this.askEl = C.make("div", "cc-ask", d.ask); box.appendChild(this.askEl);
    this.list = C.make("div", "cc-list"); this.list.setAttribute("role", "group"); this.list.setAttribute("aria-label", d.ask); box.appendChild(this.list);
    this.btns = d.choices.map(function(c, i){
      var b = C.make(self.video ? "div" : "button", "cc-btn"), key = C.make("span", "cc-key", "ABCD"[i]), mine = C.make("span", "cc-mine", T.you);
      mine.setAttribute("role", "img"); mine.setAttribute("aria-label", T.mine);
      b.appendChild(key); b.appendChild(C.said("span", "cc-text", c.text));
      if (!self.video){ b.type = "button"; b.appendChild(mine); b.addEventListener("click", function(){ self.pick(i); }); }
      self.list.appendChild(b);
      return {el: b, key: key, mine: mine, i: i};
    });
    var stack = C.make("div", "cc-stack"); box.appendChild(stack);
    this.branches = d.choices.map(function(c){
      var el = C.make("div", "cc-branch"); stack.appendChild(el);
      var rows = [{who: d.who, text: c.text, face: c.face}].concat(c.then).map(function(l){ var r = C.row(l, who); el.appendChild(r.el); return r; }), note = null;
      if (c.note){ note = C.make("div", "cc-note", c.note); el.appendChild(note); }
      return {el: el, rows: rows, note: note, say: c.then.map(function(l){ return l.note !== undefined && l.who === undefined ? l.note : who(l.who).name + "「" + l.text + "」"; }).concat(c.note ? [c.note] : []).join(" ")};
    });
    this.live = C.said("div", "cc-live"); this.live.setAttribute("role", "status"); this.live.setAttribute("aria-live", "polite"); this.appendChild(this.live);
    var view = this.ownerDocument.defaultView;
    if (!this.video && view){
      view.addEventListener("beforeprint", function(){ self._printing = true; self.paint(); });
      view.addEventListener("afterprint", function(){ self._printing = false; self.paint(); });
    }
    this.layout(ctx);
  }
  // 枝は同じ場所に重ねてあるので、箱の高さはいちばん長い枝で決まる
  layout(ctx){
    var self = this;
    C.fit(this, this.box, function(px){
      var h = self.branches.map(function(b){ return b.el.offsetHeight; }), i = h.indexOf(Math.max.apply(null, h));
      ctx.report("size", "[chat-choice] the longest branch (choice " + i + ") is " + px + " px too tall at 27 px; make the element taller, or shorten the lines, its then or its note");
    });
  }
  pick(i){
    if (this.video || this._k !== this.plan().ask) return;
    if (this._first === null) this._first = i;
    this._view = i; this.paint();
    this.live.textContent = this.T.then + this.branches[i].say;
  }
  render(k, t, ctx){
    var last = this.plan().ask + 1, before = this._k !== undefined && this._k < last;
    if (ctx.entered === true){ this._first = this._view = null; this.live.textContent = ""; }
    if (ctx.reset && this.contains(document.activeElement)) document.activeElement.blur();
    this._k = k; this._t = t;
    if (k >= last && before && this._first !== null && this._answer && !this.video && !this._printing)
      this._answer("q", this.data.answer === undefined ? null : this._first === this.data.answer, this.data.choices[this._first].text);
    this.paint();
  }
  paint(){
    var P = this.props, k = this._k, t = this._t, ask = this.plan().ask, d = this.data, self = this, own = this.video || this._printing, end = k > ask;
    if (k === undefined) return;
    this.rows.forEach(function(q){ var e = q.p.step < k ? 1 : q.p.step > k ? 0 : base.prog(t, q.p.at, P.fade); q.r.set(e, 12 * (1 - e)); });
    var a = k < ask ? 0 : end ? 1 : base.prog(t, 0, P.fade), first = own ? null : this._first, on = end ? this.example() : own ? null : this._view;
    C.show(this.askEl, a); C.show(this.list, a);
    this.btns.forEach(function(b){
      var right = end && b.i === d.answer;
      b.el.classList.toggle("cc-on", b.i === on);
      b.key.textContent = right ? "✓" : "ABCD"[b.i];
      if (right){ b.key.setAttribute("role", "img"); b.key.setAttribute("aria-label", self.T.right); } else { b.key.removeAttribute("role"); b.key.removeAttribute("aria-label"); }
      if (self.video) return;
      // visibility は親（一覧）から受け継ぐので、見せるときは inherit
      b.mine.style.visibility = b.i === first ? "inherit" : "hidden";
      b.el.setAttribute("aria-pressed", String(b.i === on)); b.el.disabled = k !== ask;
    });
    this.branches.forEach(function(b, i){
      var vis = i === on && a > 0;
      b.el.style.visibility = vis ? "inherit" : "hidden";
      // 自分で選んだ枝はすぐ最後の形で。まとめでは 1 行ずつ
      b.rows.forEach(function(r, j){ var e = !vis ? 0 : end && k === ask + 1 ? base.prog(t, 0.5 * j, P.fade) : 1; r.set(e, 12 * (1 - e)); });
      if (b.note) C.show(b.note, !vis ? 0 : end && k === ask + 1 ? base.prog(t, 0.5 * b.rows.length, P.fade) : 1);
    });
  }
};
});
