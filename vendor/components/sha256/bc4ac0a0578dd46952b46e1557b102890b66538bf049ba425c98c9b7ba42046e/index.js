// chat-core: the speech balloons of m-chat and m-chat-choice (a library part; it defines no element).
//   C.style()                      writes the shared CSS once
//   C.people(people, ctx, name)    → who(id) → {name, side, colour, face(expr)}: the author's `people` first, then ctx.cast
//                                    (Egatari extension cast §2.8), else the id as the name (reported once)
//   C.row(line, who)               → {el, set(opacity, shift)}: one balloon, or a remark in the middle ({note})
//   C.fit(host, box, report)       largest text size (30 → 27 px) with which box fits host; report(px) when it does not
//   C.show(el, opacity)            opacity, hidden from everyone (and from screen readers) at 0
// Balloons are HTML text: 27 px or more. Eyes open, mouth closed; blinking and speaking belong to the player's cast.
egatariParts.define({name: "chat-core", version: "1.0.0", requires: {"cast-face": "1.0.1"}}, function(deps){
"use strict";
var F = deps["cast-face"], CSS_ID = "chat-core-1-0-0-css";
var TONES = ["term", "accent2", "muted", "fg"];
var CSS = [
  ".ch-box{display:flex;flex-direction:column;gap:.34em;font-size:30px;line-height:1.35;color:var(--fg);writing-mode:horizontal-tb;text-align:start}",
  ".ch-row{display:flex;align-items:center;gap:.4em;padding-inline-end:2.4em}",
  ".ch-row.ch-r{flex-direction:row-reverse;padding-inline:2.4em 0}",
  ".ch-face{flex:none;width:1.9em;height:1.9em;position:relative}",
  ".ch-face>svg,.ch-face>img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;margin:0}",
  ".ch-name{flex:none;font-size:27px;color:var(--ch-colour);font-weight:700;max-width:7em;overflow-wrap:anywhere}",
  ".ch-say{border:3px solid var(--ch-colour);background:color-mix(in srgb,var(--ch-colour) 7%,var(--bg));border-radius:.6em .6em .6em 0;padding:.16em .6em;white-space:pre-line;overflow-wrap:anywhere;min-width:0}",
  ".ch-r>.ch-say{border-radius:.6em .6em 0 .6em}",
  ".ch-note{align-self:center;color:var(--muted);font-size:27px;text-align:center;white-space:pre-line}",
].join("\n");
function make(tag, cls, text){ var e = document.createElement(tag); e.className = cls; if (text !== undefined) e.textContent = text; return e; }
// 人が話した言葉：です・ます のままでよいことを、Studio の品質チェックに data-speech で伝える（docs/conventions）
function said(tag, cls, text){ var e = make(tag, cls, text); e.setAttribute("data-speech", ""); return e; }
function style(){
  if (document.getElementById(CSS_ID)) return;
  var s = document.createElement("style"); s.id = CSS_ID; s.textContent = CSS; document.head.appendChild(s);
}
function colour(t){ return /^(term|emph|muted|accent2|fg|series-[1-4])$/.test(t) ? "var(--" + t + ")" : null; }
// 画像のキャラクター（cast §2.1 layers）：目は開き、口は閉じた絵。表情の絵（open@happy など）があればそれ、なければふつうの絵
function layers(box, look, expr){
  (look.layers || []).forEach(function(l){
    var want = l.part === "eyes" ? "open" : l.part === "mouth" ? "closed" : "default", im = l.images || {};
    var src = im[want + "@" + expr] || im[want] || im[Object.keys(im)[0]];
    if (!src) return;
    var i = make("img", ""); i.alt = ""; i.decoding = "sync"; i.src = src; box.appendChild(i);
  });
}
// people の 1 人に書ける欄と値。people はキーが自由な並びなので、データの形の検査（shape）でなくここで見る
var PERSON = {name: null, side: ["left", "right"], tone: ["term", "emph", "muted", "accent2", "fg", "series-1", "series-2", "series-3", "series-4"], look: ["round", "square", "drop"]};
var MEANT = {colour: "tone", color: "tone", face: "look", style: "look", label: "name", position: "side"};
// 書き間違いを知らせて、使える欄だけを返す（使えない値は書かなかったものとして扱う）
function person(id, p, bad){
  if (p === null || typeof p !== "object" || Array.isArray(p)){ bad(id + ": write an object such as {\"name\": \"…\"}, not " + JSON.stringify(p)); return {}; }
  var out = {};
  Object.keys(p).forEach(function(k){
    if (!Object.prototype.hasOwnProperty.call(PERSON, k)) return bad(id + "." + k + " is not a field" + (MEANT[k] ? "; did you mean " + MEANT[k] + "?" : "; use name, side, tone, look"));
    if (PERSON[k] ? PERSON[k].indexOf(p[k]) < 0 : typeof p[k] !== "string") return bad(id + "." + k + " " + JSON.stringify(p[k]) + (PERSON[k] ? " is not one of " + PERSON[k].join(", ") : " is not text"));
    out[k] = p[k];
  });
  return out;
}
function people(given, ctx, name){
  var seen = {}, order = [], cast = ctx.cast || {}, all = {};
  Object.keys(given || {}).forEach(function(id){ order.push(id); all[id] = person(id, given[id], function(m){ ctx.report("data", "[" + name + "] people." + m); }); });
  return function(id){
    if (seen[id]) return seen[id];
    var own = all[id], c = Object.prototype.hasOwnProperty.call(cast, id) ? cast[id] : null, p = own || {};
    if (order.indexOf(id) < 0) order.push(id);
    if (!own && !c) ctx.report("data", "[" + name + "] nobody is called " + JSON.stringify(id) + " in people or in the document's characters; the id is shown as the name");
    var n = order.indexOf(id), look = p.look ? {kind: "face", style: p.look} : c && c.look;
    return (seen[id] = {
      name: p.name || c && c.name || id, side: p.side || (n % 2 ? "right" : "left"),
      colour: colour(p.tone) || colour(c && c.colour) || "var(--" + TONES[n % TONES.length] + ")",
      face: !look ? null : function(expr){
        var box = make("span", "ch-face"); box.setAttribute("aria-hidden", "true");
        if (look.kind === "layers") layers(box, look, expr || "neutral");
        else { var f = F.make(look.style, {colour: "var(--ch-colour)"}); f.set("open", false, expr || "neutral"); box.appendChild(f.el); }
        return box;
      }});
  };
}
// いつも値を書く（空にすると、前に描いた跡の style="" が残って DOM が呼ぶ順で変わる）。inherit：隠れた枝の中では隠れたまま
function show(el, o){ el.style.opacity = String(+Math.min(1, o).toFixed(3)); el.style.visibility = o > 0 ? "inherit" : "hidden"; }
function row(line, who){
  var el;
  if (line.note !== undefined && line.who === undefined) el = make("div", "ch-note", line.note);
  else {
    var p = who(line.who);
    el = make("div", "ch-row" + (p.side === "right" ? " ch-r" : "")); el.style.setProperty("--ch-colour", p.colour);
    if (p.face) el.appendChild(p.face(line.face));
    el.appendChild(make("span", "ch-name", p.name)); el.appendChild(said("span", "ch-say", line.text));
  }
  return {el: el, set: function(o, dy){ show(el, o); el.style.transform = dy ? "translateY(" + dy.toFixed(1) + "px)" : "none"; }};
}
function fit(host, box, report){
  for (var s = 30; s >= 27; s--){ box.style.fontSize = s + "px"; if (box.offsetHeight <= host.clientHeight + 1) return true; }
  report(box.offsetHeight - host.clientHeight);
  return false;
}
// 話す人と台詞の形（2 つのパーツの static shape が使う）
var LINE = {type: "object", additionalProperties: false, anyOf: [{required: ["who", "text"]}, {required: ["note"]}], properties: {
  who: {type: "string"}, text: {type: "string"}, face: {type: "string", enum: ["neutral", "happy", "sad", "angry", "surprised", "fear", "relaxed"]}, note: {type: "string"}, step: {type: "integer"}, at: {type: "number"}}};
return Object.freeze({style: style, make: make, said: said, people: people, row: row, show: show, fit: fit, LINE: LINE});
});
