// m-chat：会話を 1 行ずつ、吹き出しで見せる（操作なし）
// <m-chat style="height:440px"><script type="application/json">
//   {"people": {"staff": {"name": "店員", "side": "right"}, "guest": {"name": "お客さま", "side": "left"}},
//    "lines": [{"who": "guest", "text": "もう鳴りません。"}, {"who": "staff", "text": "失礼しました。", "face": "sad"}, {"note": "レシートを受け取る"}]}
// （JSON の終わり）</m-chat>
// 場所は初めから決まっていて、後の行が出ても前の行は動かない。古い行を流して消すこともしない（最後のステップと印刷で全部が読める）
// 名前・色・顔は people → 拡張 cast のキャラクター（ctx.cast）→ id の順に探す（chat-core）
egatariParts.define({name: "chat", version: "2.0.0", requires: {base: "1.3.1", "chat-core": "1.0.0"}, element: "m-chat"}, function(deps){
"use strict";
var base = deps.base, C = deps["chat-core"];
return class extends base.MotionElement {
  static partName = "chat";
  static shape = {
    schema: {type: "object", additionalProperties: false, required: ["lines"], properties: {people: {type: "object"}, lines: {type: "array", minItems: 1, items: C.LINE}}},
    example: {people: {a: {name: "A さん"}, b: {name: "B さん"}}, lines: [{who: "a", text: "おはよう。"}, {who: "b", text: "おはよう。"}]},
  };
  static props = {
    "per-step": {type: "number", default: 1, doc: "1 ステップに出す行の数（0 = 全部をステップ 1 で）"},
    fade:       {type: "number", default: 0.45, doc: "1 行が現れる秒数"},
    stagger:    {type: "number", default: 0.6, doc: "同じステップの行の出だしのずれ（秒）"},
  };
  get steps(){
    if (this.getAttribute("steps") !== null) return +this.getAttribute("steps");
    return Math.max.apply(null, this.plan().map(function(p){ return p.step; }));
  }
  plan(){
    if (this._plan) return this._plan;
    var P = this.props, per = P["per-step"], seen = {};
    return (this._plan = this.data.lines.map(function(l, i){
      var s = l.step !== undefined ? l.step : per > 0 ? Math.floor(i / per) + 1 : 1, j = seen[s] = (seen[s] || 0) + 1;
      return {l: l, step: s, at: l.at !== undefined ? l.at : +((j - 1) * P.stagger).toFixed(3)};
    }));
  }
  mount(ctx){
    var self = this, who = C.people(this.data.people, ctx, "chat");
    C.style(); this.style.display = "block"; this._ctx = ctx;
    this.box = C.make("div", "ch-box"); this.appendChild(this.box);
    this.rows = this.plan().map(function(p){ var r = C.row(p.l, who); self.box.appendChild(r.el); return {p: p, r: r}; });
    this.layout(ctx);
  }
  layout(ctx){
    C.fit(this, this.box, function(px){ ctx.report("size", "[chat] the conversation is " + px + " px too tall at 27 px; make the element taller, shorten the lines or split the slide"); });
  }
  duration(k){
    var P = this.props, d = 0;
    this.plan().forEach(function(p){ if (p.step === k) d = Math.max(d, p.at + P.fade); });
    return d;
  }
  render(k, t, ctx){
    var P = this.props, pv = ctx.preview ? base.previewOpacity(this) : 0;
    this.rows.forEach(function(q){
      var e = q.p.step < k ? 1 : q.p.step > k ? 0 : base.prog(t, q.p.at, P.fade);
      if (q.p.step > k && pv) q.r.set(pv, 0); else q.r.set(e, 12 * (1 - e));
    });
  }
};
});
