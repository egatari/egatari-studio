// m-menu：スライドへのリンクの札を格子に並べる（目次・単元の選び方・「どこから見るか」）
// <m-menu cols="3">
//   <a href="#s-njd4kp" data-icon="一" data-sub="孟浩然">春暁</a>      ← スライドへ（その段階 0）
//   <a href="#s-uhqygr:2" data-sub="杜甫（読む順から）">春望</a>       ← スライドの段階へ（#<id>:<段階の鍵>）
//   <a href="lesson2.ega.html" data-sub="次の課">返り点の練習</a>       ← ほかのファイル：ふつうのリンク
// </m-menu>
// 札はふつうの <a href>（format spec §9.1A：スクリプトのないリンクで、Core の文書に入れてよい）。部品は見た目を整えるだけで、
// 押したときの動き（発表では最終状態へ、自動再生中はそこから続ける、「戻る」）は実行系（kit/deck.js）が受け持つ。
// 段階：per-step="n" なら札が n 枚ずつ段階ごとに出る（data-from から）。0（既定）なら初めから全部（段階を使わない）。
// 「見た」の印：このセッションで札の行き先のスライドを開いたら、札の右上に印（保存しない。動画では付けない、印刷に出ない）。
// 印は見ている人の側の状態で、(i, k, t) の外（m-kobun の札と同じ扱い）。visited="false" で付けない
// 困ったとき（2.1.0）：layout="list" で 1 列の横に長い札、data-msg で画面に出る文（エラーの文など）を札の中に枠で引く。
// 読み上げの名前は「「…」と出たとき：題」。症状の札から対処のスライドへ（行った先の「戻る」で一覧へ）
// 大きさ：札の高さの下限は --mm-h（既定 104px）、間は --mm-gap。CSS の transition は使わない（実時間で動くので、画面が (k, t) で決まらなくなる）
// 2.0（Egatari spec §6.1 の部品）：base を使い、プレイヤーのグローバルは使わない。札の行き先（# の後ろ、spec §9.1A）はこのパーツが
// ctx.slides で読み（slideOf）、「見た」は ctx.visited(スライドの鍵)。印はスライドに入ったときの描画（ctx.entered）で付け直す
// （1.x は DECK の deck:pos を聞いていた。ほかのスライドを見られるのは、このスライドを離れている間だけ）
egatariParts.define({name: "menu", version: "2.1.0", requires: {base: "1.3.0"}, element: "m-menu"}, function(deps){
"use strict";
var base = deps.base;
var CSS_ID = "menu-2-1-0-css";   // the style element this part writes, named with its name and version (spec §6.1 Identifiers)
var CSS =
  "m-menu{display:grid;gap:var(--mm-gap,18px);grid-template-columns:repeat(var(--mm-cols,3),minmax(0,1fr));grid-auto-rows:minmax(var(--mm-h,104px),auto);align-content:start}" +
  "m-menu>a{position:relative;display:flex;align-items:center;gap:18px;padding:14px 22px;box-sizing:border-box;" +
  "border:2px solid var(--line);border-radius:14px;background:var(--bg);color:var(--fg);text-decoration:none;cursor:pointer}" +
  "m-menu>a:hover{border-color:var(--term);box-shadow:0 3px 14px color-mix(in srgb,var(--term) 18%,transparent)}" +
  "m-menu>a:focus{outline:none}m-menu>a:focus-visible{outline:3px solid var(--term);outline-offset:3px}" +
  "m-menu .mm-icon{flex:none;display:grid;place-items:center;width:1.9em;height:1.9em;border-radius:50%;background:var(--term);color:var(--bg);font-weight:700;line-height:1}" +
  "m-menu .mm-text{display:flex;flex-direction:column;gap:4px;min-width:0;overflow-wrap:anywhere}" +
  "m-menu>a.mm-r{padding-right:46px}" +
  "m-menu .mm-title{font-weight:700;line-height:1.25}" +
  "m-menu .mm-sub{font-size:max(27px,.8em);line-height:1.3;color:var(--muted)}" +
  // 画面に出る文（data-msg）：引用なので等幅にしない。地を少し付けた枠
  "m-menu .mm-msg{align-self:flex-start;font-size:max(27px,.8em);line-height:1.35;padding:4px 14px;border:2px solid var(--line);border-radius:8px;background:color-mix(in srgb,var(--line) 22%,var(--bg))}" +
  // 1 列の横に長い札（layout="list"）：札の高さの下限を低く、中身の行を詰める
  "m-menu.mm-list{grid-auto-rows:minmax(var(--mm-h,76px),auto)}m-menu.mm-list>a{padding:12px 22px}" +
  "m-menu .mm-to{display:none;position:absolute;right:12px;top:10px;font-size:27px;line-height:1.2;font-weight:700;white-space:nowrap;color:var(--muted);font-variant-numeric:tabular-nums}" +
  "m-menu .mm-ext{position:absolute;right:12px;bottom:10px;width:20px;height:20px;color:var(--muted)}" +
  "m-menu .mm-seen{position:absolute;right:10px;top:10px;display:none;width:26px;height:26px;border-radius:50%;background:var(--muted);color:var(--bg)}" +
  "m-menu>a.mm-visited{border-color:color-mix(in srgb,var(--muted) 55%,var(--line))}" +
  "m-menu>a.mm-visited .mm-seen{display:block}" +
  "m-menu svg{fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}" +
  ".printing m-menu .mm-seen{display:none!important}@media print{m-menu .mm-seen{display:none!important}}" +
  ".printing m-menu .mm-to{display:block}.printing m-menu>a.mm-d{padding-right:78px}" +
  "@media print{m-menu .mm-to{display:block}m-menu>a.mm-d{padding-right:78px}}m-menu .mm-to:empty{display:none!important}" +
  ".mm-sr{position:absolute!important;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%);white-space:nowrap}";
var CHECK = '<svg class="mm-seen" viewBox="0 0 26 26" aria-hidden="true"><path d="M7.5 13.5l3.6 3.6 7.4-8"/></svg>';
var EXT = '<svg class="mm-ext" viewBox="0 0 20 20" aria-hidden="true"><path d="M8 4H4v12h12v-4M11 3h6v6M17 3l-8 8"/></svg>';
function cards(el){ return [].filter.call(el.children, function(x){ return x.localName === "a" && x.hasAttribute("href"); }); }
// 札の行き先のスライドの鍵（spec §9.1A：#<スライドの id>、#<id>:<段階の鍵>。段階の鍵は最後の : で切り、0・1・…（3 桁まで）か concl。
// 数字だけの #N は 1 から数えたスライドの番号）。読めなければ null。数字の段階の鍵は、そのスライドの数字の段階の最後
// （ctx.slides の steps。spec §8.4）を超えれば読めない。concl は結論の段階があるスライド（ctx.slides の concl）でだけ読める
// （どちらも 1.x の DECK.resolveFragment と同じ）
function slideOf(frag, slides){
  var f = String(frag == null ? "" : frag);
  try { f = decodeURIComponent(f); } catch (e) { /* the fragment as written */ }
  if (!f) return null;
  if (/^[0-9]+$/.test(f)){ var n = +f; return n >= 1 && n <= slides.length ? slides[n - 1].key : null; }
  var find = function(key){ for (var j = 0; j < slides.length; j++) if (slides[j].key === key) return slides[j]; return null; };
  if (find(f)) return f;
  var p = f.lastIndexOf(":"), s = p > 0 ? find(f.slice(0, p)) : null;
  if (!s) return null;
  var sk = f.slice(p + 1);
  if (sk === "concl") return s.concl === true ? s.key : null;
  return /^(0|[1-9][0-9]{0,2})$/.test(sk) && +sk <= (s.steps || 0) ? s.key : null;
}

return class extends base.MotionElement {
  static partName = "menu";   // the registry name (define meta name), for report prefixes
  static interactive = true;   // 操作できるパーツ（札はリンク。docs/conventions.md §6）
  // データの形（kit/shape.js）：JSON ではなく、子のリンク <a href="#<スライドの id>">題</a>
  static shape = {links: true, example: '<a href="#s-abc123" data-sub="副題">題</a>'};
  static props = {
    cols:       {type: "number", default: 0, doc: "列の数（0 ならカードの数から：3 枚までは 1 行、4 枚は 2 列、それより多ければ 3 列）"},
    layout:     {type: "string", default: "grid", doc: "grid（格子）か list（1 列の横に長い札。困ったときの症状の一覧に）"},
    "per-step": {type: "number", default: 0, doc: "1 ステップに出すカードの数（0 なら初めから全部出し、ステップを使わない）"},
    size:       {type: "number", default: 34, doc: "カードの題の字の大きさ（px）。副題はその 0.8 倍（本文の下限の 27px より小さくしない）"},
    fade:       {type: "number", default: 0.4, doc: "カードが出る秒数"},
    stagger:    {type: "number", default: 0.12, doc: "同じステップのカードどうしの出るずれ（秒）"},
    visited:    {type: "bool", default: true, doc: "このセッションで行き先のスライドを開いたカードに「見た」の印を付ける"},
  };
  get steps(){
    var a = this.getAttribute("steps");
    if (a !== null && /^\d+$/.test(a.trim())) return +a;
    var per = +this.getAttribute("per-step") || 0;
    return per > 0 ? Math.ceil(cards(this).length / per) : 0;
  }
  mount(ctx){
    var P = this.props, list = cards(this), n = list.length;
    if (!document.getElementById(CSS_ID)){ var st = document.createElement("style"); st.id = CSS_ID; st.textContent = CSS; document.head.appendChild(st); }
    var list1 = P.layout === "list";
    if (P.layout !== "grid" && !list1) ctx.report("attr", "[menu] layout=\"" + P.layout + "\" is not grid or list; grid");
    this.classList.toggle("mm-list", list1);
    var cols = list1 ? 1 : P.cols > 0 ? P.cols : n <= 3 ? Math.max(1, n) : n === 4 ? 2 : 3;
    this.style.setProperty("--mm-cols", cols);
    this.style.fontSize = P.size + "px";
    var per = P["per-step"] > 0 ? P["per-step"] : 0;
    var ja = /^ja\b/i.test(ctx.lang), visitedOn = P.visited && ctx.mode !== "video";
    this.cards = list.map(function(a, j){
      // 書いた中身（文字・<b> など）を題にし、data-icon と data-sub から丸の字と副題を足す（リンクはそのまま）
      var title = document.createElement("span"); title.className = "mm-title";
      while (a.firstChild) title.appendChild(a.firstChild);
      var text = document.createElement("span"); text.className = "mm-text"; text.appendChild(title);
      // 画面に出る文（data-msg）：題の下に枠で
      var msg = (a.getAttribute("data-msg") || "").trim();
      if (msg){ var mg = document.createElement("span"); mg.className = "mm-msg"; mg.textContent = msg; text.appendChild(mg); }
      var sub = a.getAttribute("data-sub");
      if (sub){ var sp = document.createElement("span"); sp.className = "mm-sub"; sp.textContent = sub; text.appendChild(sp); }
      var icon = a.getAttribute("data-icon");
      if (icon){ var ic = document.createElement("span"); ic.className = "mm-icon"; ic.setAttribute("aria-hidden", "true"); ic.textContent = icon; a.appendChild(ic); }
      a.appendChild(text);
      var href = a.getAttribute("href"), inDoc = href.charAt(0) === "#";
      // 印刷にだけ出す行き先（印刷では押せないので）：右上（画面の「見た」の印の場所）に行き先のスライドの番号「→12」（dests が ctx.slides から書く）。
      // 札の高さを変えない（札の多い目次がスライドからはみ出さない）。ほかのファイルへの札は右下の印のまま。読み上げはしない（リンクの題がある）
      var to = document.createElement("span"); to.className = "mm-to"; to.setAttribute("aria-hidden", "true"); a.appendChild(to);
      // 右上の「見た」の印・右下の「別のファイル」の印の場所を空けておく（長い題が印の下に入らない）
      if ((visitedOn && inDoc) || !inDoc) a.classList.add("mm-r");
      a.insertAdjacentHTML("beforeend", CHECK + (inDoc ? "" : EXT));
      var sr = document.createElement("span"); sr.className = "mm-sr"; a.appendChild(sr);
      // 作り手が書いた style（render はこの後ろに自分の値を足して書く）
      var css = (a.getAttribute("style") || "").trim().replace(/\s*;$/, ""); if (css) css += ";";
      return {a: a, sr: sr, to: to, css: css, msg: msg, frag: inDoc ? href.slice(1) : null, ext: !inDoc, step: per ? Math.floor(j / per) + 1 : 0, at: per ? (j % per) * P.stagger : 0};
    });
    this.ja = ja;
    this.visitedOn = visitedOn;
    // 読み上げ：札の並びはリンクの集まり（navigation）。名前は札の題を並べた 1 文。作者の aria-label があればそれを使う（上書きしない）
    if (this._aria === undefined) this._aria = this.getAttribute("aria-label");
    this.setAttribute("role", "navigation");
    if (!this._aria) this.setAttribute("aria-label", (ja ? "スライドへのリンク " + n + " 件：" : n + " links: ") +
      this.cards.map(function(c){
        var t = c.a.querySelector(".mm-title").textContent.trim();
        return !c.msg ? t : ja ? "「" + c.msg + "」と出たとき：" + t : "When \"" + c.msg + "\" appears: " + t;
      }).join(ja ? "、" : ", "));
    if (this.visitedOn) this.markVisited(ctx);
    this.dests(ctx);
  }
  // 印刷の行き先の字（スライドの番号）。ctx.slides は部品を組むときにはまだ空のことがあるので、読めた最初の描画で 1 回だけ書く
  dests(ctx){
    var slides = ctx.slides || [];
    if (this._dests || !slides.length) return;
    this._dests = true;
    this.cards.forEach(function(c){
      if (c.frag === null) return;
      var key = slideOf(c.frag, slides), s = "";
      for (var q = 0; q < slides.length; q++) if (key !== null && slides[q].key === key) s = "→" + (q + 1);
      c.to.textContent = s;
      if (s) c.a.classList.add("mm-d");
    });
  }
  // 「見た」の印（見ている人の側の状態。(i, k, t) の外）
  markVisited(ctx){
    var ja = this.ja, slides = ctx.slides || [];
    this.cards.forEach(function(c){
      var v = false;
      if (c.frag !== null){ var key = slideOf(c.frag, slides); v = key !== null && ctx.visited(key) === true; }
      c.a.classList.toggle("mm-visited", v);
      c.sr.textContent = (v ? (ja ? "（見た）" : " (visited)") : "") + (c.ext ? (ja ? "（別のファイル）" : " (another file)") : "");
    });
  }
  duration(k){
    var d = 0, F = this.props.fade;
    this.cards.forEach(function(c){ if (c.step === k) d = Math.max(d, c.at + F); });
    return d;
  }
  render(k, t, ctx){
    var F = this.props.fade, lecture = !!ctx.preview, FAINT = 0.45;
    // 先の段階の薄さ：テーマの --preview-opacity（ないときは 0.45）
    if (lecture) FAINT = base.previewOpacity(this);
    // 「見た」の印は、ほかのスライドから入ったときに付け直す
    if (this.visitedOn && ctx.entered) this.markVisited(ctx);
    this.dests(ctx);
    this.cards.forEach(function(c){
      var p = c.step < k ? 1 : c.step > k ? 0 : base.prog(t, c.at, F);
      if (lecture && p < 1) p = Math.max(p, c.step > k ? FAINT : p);
      // 見えていない札は押せない・選べない・読み上げない
      // 授業の表示で薄く見せている先の札も押せない・選べない（読み上げはする）
      var off = p <= 0, inert = off || (lecture && c.step > k);
      // 書く属性は毎回、同じ順・同じ書き方で書き直す（style は作り手の style の後ろに 1 つの文字列で。
      // tabindex・aria-hidden は消してから付け直す）。呼ぶ順で属性の字や並びが変わらない（docs/contract.md §3）
      c.a.removeAttribute("tabindex"); c.a.removeAttribute("aria-hidden");
      c.a.setAttribute("style", c.css + "opacity:" + p.toFixed(3) + ";" + (p < 1 && !lecture ? "transform:translateY(" + ((1 - p) * 14).toFixed(2) + "px);" : "") + (inert ? "pointer-events:none;" : ""));
      if (inert) c.a.setAttribute("tabindex", "-1");
      if (off) c.a.setAttribute("aria-hidden", "true");
    });
  }
};
});
