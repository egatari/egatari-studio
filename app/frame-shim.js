// デッキの iframe（sandbox、origin を持たない）の中で、実行系より前に動く小さな仲立ち。編集アプリが文書の信頼する先頭部分に入れる（app/preview-doc.js）
// cfg = {query, opener, dev, load, html, shim, prefix, theme}
//   query   location.search にする文字列（"?presenter=1" など。srcdoc の文書は URL を持たないので history で付ける）
//   opener  発表者ビュー：window.opener を親（アプリが開いた窓）にする。本体とのやり取りはアプリが中継する
//   dev     プレビュー：印刷・位置・品質チェックの頼みを受ける（書き込みの口はない。編集はアプリの画面で行い、デッキは知らせを送るだけ）
//   html    発表者ビュー：中の 2 つの画面（今・次）に同じデッキを srcdoc で入れるための元の HTML。shim はこの関数の文字列、
//           prefix は信頼する先頭部分（決まりの <meta> まで）。中の画面も「先頭部分 + 仲立ち + デッキ」で組む（デッキの中を探して入れない）
//   theme   プレビュー：組み立てが返したテーマ {name, metrics, declared}（kit/core/theme-metrics.mjs）。品質チェックの本文の場所の限りと、寸法のずれ（themeMetricsDrift）に使う。
//           なければ既定の寸法（今までと同じ限り）
// layoutScan・metricsProbe・metricsFonts・LAYOUT_CLIP・LAYOUT_ANNOT・LAYOUT_OVERLAP：体裁の検査の関数・テーマの寸法と描いた箱を比べる関数・測る前の字体の確かめと、わざと切る印・小さい注記の印・重ね字の印の名前（kit/core/layout-scan.mjs）。
// findRawMath：組まれずに残った数式（rawMath。kit/core/raw-math.mjs。コマンド版と同じ関数）。
// geometryScan・geometrySteps・geometryTate・GEO_OPTS：描いた図の形の点検（kit/core/geometry-check.mjs、R-geometry。コマンド版と同じ関数）とその値（字の範囲の表・印の名前。kit/core/layout-scan.mjs の GEO_OPTS）。
// app/main.js が withLayoutScan でこの文字列を包んで渡す
(function frameShim(cfg){
"use strict";
var parentWin = window.parent;
if (cfg.query) { try { history.replaceState(null, "", "about:srcdoc" + cfg.query); } catch (e) {} }
if (cfg.opener) { try { window.opener = parentWin; } catch (e) {} }
// p（発表者ビュー）は窓を開けないので、アプリに頼む
window.open = function(u){
  if (/[?&]presenter=1/.test(String(u || ""))) parentWin.postMessage({type: "app-open-presenter"}, "*");
  return null;
};
// 発表者ビューの中の画面：src="about:srcdoc?view=…" の代わりに、同じデッキを srcdoc で入れる
if (cfg.html && cfg.shim && cfg.prefix) {
  var d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "src");
  Object.defineProperty(HTMLIFrameElement.prototype, "src", {configurable: true, get: d.get, set: function(v){
    var s = String(v);
    if (s.indexOf("about:srcdoc") !== 0) return d.set.call(this, v);
    var q = s.slice("about:srcdoc".length);
    var tag = "<script>(" + cfg.shim + ")(" + JSON.stringify({query: q}).replace(/</g, "\\u003c") + ");<\/script>";
    this.srcdoc = cfg.prefix + tag + cfg.html;
  }});
}
// スライド一覧の縮図（app/slides-panel.js）：組み上がったら、どのスライドも最後のステップにして写し（kit/tools.js のスライド一覧 o と同じ）、
// 縦に並べて文書の上に重ねる。cfg.strip = {w（縮図の幅）, row（1 行の高さ）, bg（背景の色）}。編集の画面はこの枠を aria-hidden・inert で
// 一覧の後ろに置くだけで、ここからは何も受け取らない（知らせを 1 つ送るだけ）
if (cfg.strip) { whenReady(function(){ strip(cfg.strip); }); return; }
if (!cfg.dev) return;
window.__APP_LOAD = cfg.load;   // 何回目の読み込みか（確かめ方が使う）
// ⌘S・Ctrl+S：プレビューに focus があるときも、編集アプリの「保存」にする（ブラウザの「ページを保存」は出さない）。読み込み直したプレビューは
// focus を取るので、直した後に押すとここに来る（handoff #80：CI の Windows で保存が始まらなかった）。頼むだけで、保存するかは編集アプリが決める
(function(){
  var mac = /mac|iphone|ipad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || "");
  window.addEventListener("keydown", function(e){
    var mod = mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
    if (!mod || e.altKey || e.shiftKey || String(e.key || "").toLowerCase() !== "s") return;
    e.preventDefault();
    if (!e.repeat) parentWin.postMessage({type: "app-save-key"}, "*");
  }, true);
})();
// デッキのスクリプトのエラー（コンソールのエラーと捕まらなかった例外）を品質チェックに出す。言葉だけ（スタックは持たない。場所は app/llm.js が除く）
var jsErrors = [];
var noteError = function(t){ t = String(t || "").split("\n")[0].slice(0, 300); if (t && jsErrors.indexOf(t) < 0 && jsErrors.length < 20) jsErrors.push(t); };
window.addEventListener("error", function(e){ noteError((e.error && e.error.name ? e.error.name + ": " : "") + (e.message || "")); });
window.addEventListener("unhandledrejection", function(e){ noteError(e.reason && e.reason.message || e.reason); });
var cerr = console.error;
console.error = function(){
  noteError([].map.call(arguments, function(x){ return x && x.message !== undefined ? (x.name ? x.name + ": " : "") + x.message : String(x); }).join(" "));
  return cerr.apply(console, arguments);
};

// 親（編集アプリ）からの、書き込みのない頼みごと：印刷・その位置へ・品質チェック。編集の知らせは server/hints.js が送る
window.addEventListener("message", function(e){
  if (e.source !== parentWin) return;
  var m = e.data || {};
  // 印刷：スライド（1 枚ずつ。kit/base.css）か、本のない教材の「台本を印刷」（小さなスライドと台本を A4 縦に。printScript）
  if (m.type === "app-print") { if (m.what === "script") printScript(); else window.print(); }
  // 本文のステップへのリンクの行き先（format spec §9C.8 の 1。kit/core/article.mjs の STEP_PROBE と同じ確かめ方）。答えは書き込まない
  else if (m.type === "app-steps") whenReady(function(){ parentWin.postMessage({type: "app-steps-result", id: m.id, load: cfg.load, results: resolveSteps(m.links)}, "*"); });
  // パーツの読める中身（format spec §2.1、#216。kit/deck.js の DECK.readableParts）：前の版の再生器にはないので null（書き出しは写さずに知らせる）
  else if (m.type === "app-readable") whenReady(function(){ var D = window.DECK; parentWin.postMessage({type: "app-readable-result", id: m.id, load: cfg.load, results: D && typeof D.readableParts === "function" ? D.readableParts() : null}, "*"); });
  else if (m.type === "app-go" && window.DECK) window.DECK.go(m.i, m.k, false);
  // 並べ方（app/book.js の view。再生器の本の窓 kit/panes.js）：slides・split・book
  else if (m.type === "app-layout") whenReady(function(){ if (window.DECK && DECK.panes && /^(slides|split|book)$/.test(String(m.layout))) DECK.panes.layout(m.layout); });
  // 本からスライドへ（app/book.js：本のステップへのリンク）：リンクの行き先（"<slideKey>:<stepKey>"）へ
  else if (m.type === "app-goto" && window.DECK && window.DECK.resolveFragment) { var g = window.DECK.resolveFragment(String(m.f || "")); if (!g.error) window.DECK.go(g.i, g.k, false); }
  // 品質チェックは、テーマの寸法を測る字体を確かめてから（metricsFonts。読み込めなければ測らない）
  else if (m.type === "app-check") whenCheckable(m.wait == null ? 10000 : +m.wait, function(){
    var send = function(f){ parentWin.postMessage({type: "app-check-result", id: m.id, load: cfg.load, results: quickCheck(f)}, "*"); };
    metricsFonts(document).then(send, function(e){ send({ok: false, missing: [String(e && e.message || e)]}); });
  }, function(){
    parentWin.postMessage({type: "app-check-result", id: m.id, load: cfg.load, incomplete: true,
      results: jsErrors.map(function(t){ return {i: null, title: "", sev: "error", code: "consoleError", arg: t}; })}, "*");
  });
  else if (m.type === "app-silence-sounds") whenReady(function(){ if (window.DECK && DECK.silenceSounds) DECK.silenceSounds(m.on); });
  else if (m.type === "app-audio") whenReady(function(){ previewAudio(m.items); });
  // スライドの画像（品質チェックの「スライドの画像と確認の依頼をコピー」。app/main.js の copyShot）：PNG を親の窓に渡すだけ
  else if (m.type === "app-shot") whenReady(function(){
    var send = function(r){ parentWin.postMessage({type: "app-shot-result", id: m.id, load: cfg.load, results: r}, "*"); };
    try { slideShot(m.i).then(send, function(e){ send({error: String(e && e.message || e)}); }); } catch (e) { send({error: String(e && e.message || e)}); }
  });
});
// 品質チェックは、実行系が組み上がってから（DECK.ready）。頼みが先に届いても待つ（空の結果を「エラー 0」として返さない。handoff #211）。
// 組み上がらず、スクリプトのエラーがあれば、そのエラーだけを「途中まで」として返す（stopped）：再生器そのもの（DECK）がなければ 10 秒で、
// あれば遅いだけかもしれないので、頼んだ側の期限の少し前（wait ミリ秒。app/main.js の askFrame）まで待ってから。
// エラーがなければ待ち続ける（編集アプリは期限で「確認できませんでした」にする）
function whenCheckable(wait, fn, stopped){
  var D = window.DECK, done = false, t0 = Date.now();
  if (D && D.ready && D.slides) return fn();
  var go = function(f){ if (!done) { done = true; clearInterval(timer); document.removeEventListener("deck:ready", ready); f(); } };
  var ready = function(){ go(fn); };
  var timer = setInterval(function(){
    var w = Date.now() - t0;
    if (w > 60000) { done = true; clearInterval(timer); document.removeEventListener("deck:ready", ready); return; }   // 頼んだ側はもう待っていない
    if (jsErrors.length && (w >= wait || (w >= 10000 && !window.DECK))) go(stopped);
  }, 250);
  document.addEventListener("deck:ready", ready);
}
// ほかの頼みごと：組み上がってから。10 秒たっても組み上がらなければ、そのまま行う
function whenReady(fn){
  if (window.DECK && window.DECK.ready) return fn();
  var done = false, go = function(){ if (!done) { done = true; fn(); } };
  document.addEventListener("deck:ready", go);
  setTimeout(go, 10000);
}

function strip(o){
  var D = window.DECK;
  if (!D || !D.slides) return;
  var W = 1280, w = +o.w || 128, h = Math.round(w * 9 / 16), row = +o.row || 84, sc = w / W;
  var box = document.createElement("div");
  box.id = "egatari-strip";
  box.style.cssText = "position:fixed;left:0;top:0;right:0;bottom:0;z-index:2147483647;overflow:hidden;margin:0;background:" + (/^[#a-z0-9(),.\s%]+$/i.test(o.bg || "") ? o.bg : "#fff");
  D.slides.forEach(function(s, i){
    D.seek(i, s._max, Infinity);
    var c = s.cloneNode(true);
    c.classList.remove("active"); c.removeAttribute("id"); stripIds(c, "eg" + i + "-");
    var st = c.style;
    st.setProperty("visibility", "visible", "important"); st.setProperty("opacity", "1", "important");
    st.setProperty("position", "absolute", "important"); st.setProperty("left", "0", "important"); st.setProperty("top", "0", "important");
    st.setProperty("transform-origin", "0 0", "important"); st.setProperty("transform", "scale(" + sc + ")", "important");
    st.setProperty("pointer-events", "none", "important"); st.zIndex = "auto";
    var cell = document.createElement("div");
    cell.style.cssText = "position:absolute;left:6px;top:" + (i * row + Math.round((row - h) / 2)) + "px;width:" + w + "px;height:" + h + "px;overflow:hidden;background:var(--bg,#fff);border-radius:4px;box-shadow:0 0 0 1px rgba(0,0,0,.18)";
    cell.appendChild(c);
    box.appendChild(cell);
  });
  D.seek(0, 0, 0);
  document.body.appendChild(box);
  parentWin.postMessage({type: "app-strip-ready", n: D.slides.length}, "*");
}
// 再生器の中で並べ方が替わったら（r・並べ方の一覧・狭い窓）、編集アプリに知らせる（プレビュー ▾ の表示の選びを合わせる。app/book.js）
whenReady(function(){
  if (!window.DECK || !DECK.panes || typeof MutationObserver !== "function") return;
  // 始めの並べ方は知らせない（編集アプリが読み込んだ後に頼む）。その後の変わり目だけ
  var last = DECK.panes.layout(), tell = function(){ var l = DECK.panes.layout(); if (l !== last) { last = l; parentWin.postMessage({type: "app-layout-changed", layout: l}, "*"); } };
  new MutationObserver(tell).observe(document.documentElement, {attributes: true, attributeFilter: ["data-deck-layout"]});
});
// 本文のステップへのリンク（"<slideKey>:<stepKey>" の並び）→ {リンク → {error, max} | {legacy, id}}（kit/core/article.mjs の STEP_PROBE と同じ形）
function resolveSteps(links){
  var D = window.DECK, out = {};
  if (!D || !D.resolveFragment || !Array.isArray(links)) return out;
  links.slice(0, 2000).forEach(function(f){ f = String(f); var r = D.resolveFragment(f); out[f] = r.error ? {error: r.error, max: r.max} : {legacy: !!r.legacy, id: r.id}; });
  return out;
}
// 台本を印刷（本のない教材。v0.6.5 E5）：どのスライドも最後のステップ（すべてを出した状態）の小さな写しと、その段階の台本を A4 縦に並べ、印刷してから消す。
// 写し方はスライド一覧の縮図（strip）と同じ。印刷の間はこの並びだけを出す（kit/base.css のスライドの印刷の決まりより後に置く）
function printScript(){
  whenReady(function(){
    var D = window.DECK;
    if (!D || !D.slides) { window.print(); return; }
    var prev = document.getElementById("egatari-print-script"); if (prev) prev.remove();
    var prevCss = document.getElementById("egatari-print-script-css"); if (prevCss) prevCss.remove();
    var W = 288, H = Math.round(W * 9 / 16), sc = W / 1280, JA = D.ja !== false;
    var css = document.createElement("style");
    css.id = "egatari-print-script-css";
    css.textContent = "@media screen{#egatari-print-script{display:none}}"
      + "@media print{@page{size:A4 portrait;margin:15mm}html,body{width:auto!important;height:auto!important;overflow:visible!important;background:#fff!important}"
      + "body>*:not(#egatari-print-script){display:none!important}#egatari-print-script{display:block;color:#000;font-size:10.5pt;line-height:1.6}"
      + ".eps-item{display:flex;gap:6mm;break-inside:avoid;page-break-inside:avoid;margin:0 0 6mm}"
      + ".eps-thumb{position:relative;flex:none;width:" + W + "px;height:" + H + "px;overflow:hidden;border:1px solid #888;-webkit-print-color-adjust:exact;print-color-adjust:exact}"
      + ".eps-text{flex:1;min-width:0}.eps-text h3{font-size:11pt;margin:0 0 2mm}.eps-text p{margin:0 0 1.5mm}.eps-text .eps-novice{font-style:italic}}";
    var box = document.createElement("div");
    box.id = "egatari-print-script";
    var order = function(k){ return k === "concl" ? 1e9 : +k; };
    (D.aside || function(f){ return f(); })(function(){ D.slides.forEach(function(s, i){
      D.seek(i, s._max, Infinity);
      var c = s.cloneNode(true);
      c.classList.remove("active"); c.removeAttribute("id"); stripIds(c, "ep" + i + "-");
      var st = c.style;
      ["visibility:visible", "opacity:1", "position:absolute", "left:0", "top:0", "transform-origin:0 0", "transform:scale(" + sc + ")", "page-break-after:auto", "break-after:auto"].forEach(function(d){ var j = d.indexOf(":"); st.setProperty(d.slice(0, j), d.slice(j + 1), "important"); });
      var item = document.createElement("section"); item.className = "eps-item";
      var th = document.createElement("div"); th.className = "eps-thumb"; th.appendChild(c);
      var tx = document.createElement("div"); tx.className = "eps-text";
      var h = document.createElement("h3");
      var head = ((s.querySelector("h2, h1") || {}).textContent || "").replace(/\s+/g, " ").trim();
      h.textContent = (JA ? "スライド " : "Slide ") + (i + 1) + (head ? (JA ? "　" : ": ") + head : "");
      tx.appendChild(h);
      var steps = (D.NARRATION || {})[s._key] || {};
      Object.keys(steps).sort(function(a, b){ return order(a) - order(b); }).forEach(function(k){
        (steps[k] || []).forEach(function(t){ var p = document.createElement("p"); if (D.namesTurns && D.namesTurns(steps[k])){ var nm = document.createElement("b"); nm.textContent = D.turnName(t) + (JA ? "　" : ": "); p.appendChild(nm); } p.appendChild(document.createTextNode(t.text || "")); if (t.role === "novice") p.className = "eps-novice"; tx.appendChild(p); });
      });
      item.appendChild(th); item.appendChild(tx); box.appendChild(item);
    }); });
    if (!D.aside) D.seek(0, 0, 0);
    document.head.appendChild(css);
    document.body.appendChild(box);
    var done = function(){ box.remove(); css.remove(); window.removeEventListener("afterprint", done); };
    window.addEventListener("afterprint", done);
    window.print();
    parentWin.postMessage({type: "app-printed", what: "script"}, "*");
  });
}
// スライド i（なければ今のスライド）を最後のステップ（DECK.seek(i, max, Infinity)。スライド一覧の縮図・台本を印刷と同じ状態）にして文書を写し、
// そのスライドだけを 1280×720 の SVG（foreignObject）に入れて canvas に描き、PNG にする。ライブラリは使わない。
// 字体・画像は文書の中の data: なので、SVG の画像の中でも読める。SVG は data: で渡す（blob: だと origin のない枠では canvas が汚れて書き出せない。
// data: なら Chromium・WebKit とも書き出せる）。見ている位置は写した直後に戻す（DECK.aside。描く前なので表示は動かない）。
// → {png: Blob, i, k（最後のステップ、0 から）, key（スライドの id）, w, h} か {error}
function slideShot(want){
  var D = window.DECK, W = 1280, H = 720, MARK = "data-eg-shot";
  if (!D || !D.slides || !D.slides.length) return Promise.resolve({error: "no slides"});
  var cur = D.state().slide - 1, i = typeof want === "number" && want >= 0 && want < D.slides.length ? Math.floor(want) : cur;
  var s = D.slides[i], max = s._max, root = null, pics = [];
  var take = function(){
    D.seek(i, max, Infinity);
    // canvas は写しに中身が入らないので、画像にしておく（読めなければそのまま）
    var cvs = [].slice.call(s.querySelectorAll("canvas"));
    pics = cvs.map(function(c, n){ c.setAttribute(MARK + "-c", String(n)); try { return c.toDataURL("image/png"); } catch (e) { return null; } });
    D.slides.forEach(function(x, j){ x.setAttribute(MARK + (j === i ? "-keep" : "-drop"), ""); });
    try { root = document.documentElement.cloneNode(true); }
    finally {
      D.slides.forEach(function(x){ x.removeAttribute(MARK + "-drop"); x.removeAttribute(MARK + "-keep"); });
      cvs.forEach(function(c){ c.removeAttribute(MARK + "-c"); });
    }
  };
  if (D.aside) D.aside(take);
  else { var st = D.state(); take(); D.seek(st.slide - 1, st.step, Infinity); }
  var body = root.querySelector("body"), stage = root.querySelector("#stage");
  if (!body || !stage) return Promise.resolve({error: "no stage"});
  [].forEach.call(root.querySelectorAll("script,noscript,[" + MARK + "-drop],.deck-tools"), function(e){ if (e.parentNode) e.parentNode.removeChild(e); });
  // 舞台の外（道具の列・知らせ）は写さない
  [].slice.call(body.children).forEach(function(c){ if (!c.contains(stage)) body.removeChild(c); });
  [].forEach.call(root.querySelectorAll("canvas[" + MARK + "-c]"), function(c){
    var u = pics[+c.getAttribute(MARK + "-c")];
    if (!u) return;
    var im = document.createElement("img"); im.src = u; im.setAttribute("style", c.getAttribute("style") || ""); im.className = c.className;
    im.width = c.width; im.height = c.height; c.parentNode.replaceChild(im, c);
  });
  var fix = function(e, d){ d.split(";").forEach(function(x){ var j = x.indexOf(":"); if (j > 0) e.style.setProperty(x.slice(0, j), x.slice(j + 1), "important"); }); };
  fix(root, "margin:0;padding:0;width:" + W + "px;height:" + H + "px;overflow:hidden");
  fix(body, "margin:0;padding:0;width:" + W + "px;height:" + H + "px;overflow:hidden");
  fix(stage, "position:absolute;left:0;top:0;margin:0;width:" + W + "px;height:" + H + "px;transform:none");
  // 写すスライドは見える形で（DECK.aside の中では、今のスライドの印が替わらないことがある。台本を印刷の写しと同じ）
  var kept = root.querySelector("[" + MARK + "-keep]");
  if (kept) { kept.removeAttribute(MARK + "-keep"); fix(kept, "visibility:visible;opacity:1"); }
  var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + W + '" height="' + H + '"><foreignObject x="0" y="0" width="' + W + '" height="' + H + '">'
    + new XMLSerializer().serializeToString(root) + "</foreignObject></svg>";
  return new Promise(function(res, rej){
    var img = new Image(), fail = function(){ rej(new Error("the slide could not be drawn")); };
    var draw = function(){
      try {
        var cv = document.createElement("canvas"); cv.width = W; cv.height = H;
        cv.getContext("2d").drawImage(img, 0, 0, W, H);
        cv.toBlob(function(b){ if (b) res({png: b, i: i, k: max, key: s._key, w: W, h: H}); else rej(new Error("the image could not be made")); }, "image/png");
      } catch (e) { rej(e); }
    };
    img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
    if (img.decode) img.decode().then(draw, fail);
    else { img.onload = draw; img.onerror = fail; }
  });
}
// 写しの中の id を付け替え、url(#…) と href="#…" も合わせる（kit/tools.js の uniqIds と同じ）
function stripIds(root, pre){
  var all = root.querySelectorAll("[id]");
  if (!all.length) return;
  var map = {};
  [].forEach.call(all, function(e){ map[e.id] = pre + e.id; e.id = pre + e.id; });
  var re = /url\(\s*["']?#([^"')\s]+)["']?\s*\)/g;
  [].forEach.call(root.querySelectorAll("*"), function(e){
    [].slice.call(e.attributes).forEach(function(a){
      var v = a.value, nv = v;
      if (v.indexOf("url(") >= 0) nv = v.replace(re, function(m, id){ return map[id] ? "url(#" + map[id] + ")" : m; });
      else if ((a.name === "href" || a.name === "xlink:href") && v[0] === "#" && map[v.slice(1)]) nv = "#" + map[v.slice(1)];
      if (nv !== v) e.setAttribute(a.name, nv);
    });
  });
}

// プレビューの音声（backlog #49）：組み立ては deck-audio の src を置き場所の印（egatari-preview:…）にし、編集アプリが読み込みの後で
// その音声のバイトを送る。この文書の blob: にして DECK.AUDIO の src を替える（sandbox の枠は親の blob: も相対のパスも読めない。
// 決まりの media-src は data: blob: だけ）。この文書の blob: は読み込み直す（文書を捨てる）と消える。同じ文書で送り直されたら前のものを消す
var audioUrls = [], audioPh = Object.create(null);   // audioPh：段階の鍵 → 組み立てが置いた印
function previewAudio(items){
  var A = window.DECK && window.DECK.AUDIO;
  if (!A || !Array.isArray(items)) return;
  audioUrls.forEach(function(u){ URL.revokeObjectURL(u); }); audioUrls = [];
  var map = {};
  items.forEach(function(it){
    if (!it || typeof it.src !== "string" || !/^egatari-preview:[0-9.]+$/.test(it.src) || !(it.bytes instanceof ArrayBuffer)) return;
    var mime = /^audio\/[a-z0-9.+-]+$/.test(it.mime || "") ? it.mime : "";
    var u = URL.createObjectURL(new Blob([it.bytes], mime ? {type: mime} : {}));
    audioUrls.push(u); map[it.src] = u;
  });
  for (var k in A) {
    if (!A[k]) continue;
    if (!(k in audioPh)) audioPh[k] = typeof A[k].src === "string" && A[k].src.indexOf("egatari-preview:") === 0 ? A[k].src : null;
    if (audioPh[k] && map[audioPh[k]]) A[k].src = map[audioPh[k]];
  }
}

// ---------------------------------------------------------------- 品質チェック（kit/check.mjs のうち、プレビューの文書だけで見られるもの）
// はみ出し・切れ・文字の大きさ・字数は kit/core/layout-scan.mjs（コマンド版と同じ）。縦組みの限り・結論の行の高さ・図の中の字の大きさ・
// 箱で切れる字・スライドの外に出る図の字・図の箱からはみ出す字・本文の外の字も見る（backlog #51・#52）
// 本文の字（コマンド版の A と同じ）：残った数式（rawMath）・です・ます（desuMasu）・句読点の混在（punctMixed）。
// スライドへのリンク（J）・目印（F の markMissing）・モーフ（G）・読み上げ（H：imgAlt・svgName・compName）もコマンド版と同じ code と値。
// 原稿の文字列から見るもの（読みの指定・{note:}・式らしい台本・1.0 の語彙にない書き方・語彙の外の色・id と鍵）は app/main.js と app/llm.js。
// しないもの（コマンド版だけ。kit/core/check-parity.mjs の CLI_ONLY）：部品の再現性・本文の釣り合い（画面を撮る）・タイムラインと印の一覧（情報）など
// コマンド版の code → ブラウザ版の前からの code（app/i18n.js の checkMsg と kit/core/llm-fix.mjs の BY_CODE が知っているもの）
var LEGACY = {titleLong: "titleLong", titleLongEn: "titleLongEn", conclLong: "conclLong", conclLongEn: "conclLongEn", conclOverflow: "conclOverflow", bodyBottom: "overflowBottom", bodyRight: "overflowRight", smallText: "smallText"};
function quickCheck(fonts){
  var DECK = window.DECK;
  if (!DECK || !DECK.slides) return null;   // 調べられない：空の結果にしない（whenCheckable が先に確かめる）
  var JA = DECK.ja !== false, S = DECK.slides, out = [], punct = [];
  var TH = cfg.theme || null, METRICS = TH && TH.metrics || null;
  var st = DECK.state(), back = {i: st.slide - 1, k: st.step};
  var add = function(i, sev, code, arg, part){ var r = {i: i, title: i === null ? "" : ((S[i].querySelector("h2, h1") || {}).textContent || S[i]._key).replace(/\s+/g, " ").trim(), sev: sev, code: code, arg: arg}; if (part) r.part = part; out.push(r); };
  // 縮図のための描画はスライドに入ったことにしない（format spec §8.4 entered。DECK.aside が終わると見ている位置に戻して描く）
  (DECK.aside || function(f){ return f(); })(function(){ S.forEach(function(s, i){
    DECK.seek(i, s._max, Infinity);
    // はみ出し・切れ・字の大きさ・字数：コマンド版と同じ関数（kit/core/layout-scan.mjs。app/main.js がこの仲立ちに渡す）。
    // 前からある知らせはブラウザ版の code と短い値のまま（overflowBottom・overflowRight・smallText と字数）、ほかはコマンド版の code と値
    // 本文の場所の限りはテーマの寸法（cfg.theme.metrics）から。bodyRight の限りは既定と違うときだけ値にある（kit/core/llm-fix.mjs が「1240 > 1188」から読む）
    layoutScan(s, {JA: JA, refRe: "文献|References", clip: LAYOUT_CLIP, annot: LAYOUT_ANNOT, overlap: LAYOUT_OVERLAP, metrics: METRICS}).forEach(function(f){
      var a = f.a, code = LEGACY[f.code];
      if (!code) return add(i, f.sev, f.code, a);
      add(i, f.sev, code, f.code === "bodyBottom" ? a.px + " > " + a.lim : f.code === "bodyRight" ? (a.lim !== undefined ? a.px + " > " + a.lim : a.px) : f.code === "smallText" ? a.px + "px「" + a.t + "」" : a.n, a && a.part);   // はみ出したパーツ（#196）は修正依頼が高さの値を添えるのに使う（#224）
    });
    // 描いた図の形（パーツの印 data-part を測る。縦書きのスライドは測らない）：コマンド版と同じ関数・code・値。枠の中の印の値が名前でない geoBadMarkName もここから
    geometryScan(s, GEO_OPTS).forEach(function(f){ add(i, f.sev, f.code, f.a); });
    // 図形が枠の外に出る（geoOutsideFrame。handoff #46）・図形の線が図の端で欠ける（geoClippedStroke。handoff #52）：全部のステップで 1 回だけ歩いて測る
    // （コマンド版と同じ関数）。測るものがないスライドは歩かない（null）。歩いた後は最後のステップに戻す
    var stepped = geometrySteps(s, GEO_OPTS, function(k){ DECK.seek(i, k, Infinity); }, geometryScan);
    if (stepped) {
      stepped.forEach(function(f){ add(i, f.sev, f.code, f.a); });
      DECK.seek(i, s._max, Infinity);
    }
    // 本文の字（kit/check.mjs の A と同じ：KaTeX の読み上げ用の MathML を除いた innerText）：です・ます（日本語のデッキ）・残った数式（$…$・\( \[）・句読点を数える
    var body = s.querySelector(".body");
    if (body) {
      var bc = body.cloneNode(true);
      bc.querySelectorAll(".katex-mathml").forEach(function(x){ x.remove(); });
      document.body.appendChild(bc);
      bc.style.cssText = "position:absolute;left:-99999px;width:" + body.clientWidth + "px";
      var txt = bc.innerText, said = bc.querySelectorAll("[data-speech]");
      // 人が話した言葉（パーツの印 data-speech。会話の台詞）は、です・ます だけ見ない
      said.forEach(function(x){ x.remove(); });
      var own = said.length ? bc.innerText : txt;
      bc.remove();
      if (JA) punct.push({i: i, jp: (txt.match(/[、。]/g) || []).length, en: (txt.match(/[，．]/g) || []).length});
      var dm = JA && own.match(/[^\n。．]{0,14}(です|ます)(?=[。．、，」）\s]|$)/m);
      if (dm) add(i, "error", "desuMasu", {t: dm[0].trim()});
      var rm = findRawMath(txt);
      if (rm) add(i, "error", "rawMath", {t: rm.text.trim()});
    }
    if (s.querySelector(".body .katex-error")) add(i, "error", "katexError");
    // 口述原稿：段階ごと（static のスライドは段階 0 だけ）。スライドにない段階の口述原稿（[k] が段階を超える・結論のない [concl]）はエラー
    // 部品のデータが合わず描けないスライド：その部品の段階は 0 になるので、口述原稿の抜け・余りは出さず、データを直した後に確かめ直すと知らせる（kit/check.mjs の narrRecheck）
    var bad = (DECK.componentErrors || []).filter(function(r){ return r.slide === i; }).map(function(r){ return r.tag; });
    if (bad.length) { add(i, "info", "narrRecheck", {comps: bad.filter(function(t, n){ return bad.indexOf(t) === n; })}); return; }
    var valid = {}, isStatic = s.classList.contains("static");
    for (var kk = 0; kk <= (isStatic ? 0 : s._max); kk++) {
      var full = DECK.stepKey(i, kk), sk = full.slice(s._key.length + 1);
      valid[sk] = true;
      var turns = (DECK.NARRATION[s._key] || {})[sk] || [];
      if (!turns.length) add(i, "warn", "noNarration", sk);
    }
    // 段階は DOM からも数える（部品が描けなくても data-step と .concl は数える。kit/check.mjs と同じ）
    var dmax = 0;
    s.querySelectorAll("[data-step]:not([data-concl])").forEach(function(e){ var n = +e.getAttribute("data-step"); if (n === Math.floor(n) && n >= 0) dmax = Math.max(dmax, n); });
    var hasC = !isStatic && (s._cstep >= 0 || !!s.querySelector(".concl"));
    var num = Math.max(isFinite(s._max) ? (s._cstep >= 0 ? s._max - 1 : s._max) : 0, dmax);
    var smax = isStatic ? 0 : num + (hasC ? 1 : 0), keys = [];
    for (var q = 0; q <= num && !isStatic; q++) { keys.push(String(q)); valid[String(q)] = true; }
    if (isStatic) keys.push("0");
    if (hasC) { keys.push("concl"); valid.concl = true; }
    Object.keys(DECK.NARRATION[s._key] || {}).forEach(function(sk){ if (!valid[sk]) add(i, "error", "orphanNarration", {step: sk, max: smax, cstep: hasC ? smax : -1, static: isStatic, keys: keys, comps: bad}); });
  }); });
  // cardsHint は 1 つの教材で最大 arg.cap 個（長さのそろい方 arg.ratio の小さい順、同じなら前のスライド。kit/check.mjs と同じ）
  var hints = out.filter(function(r){ return r.code === "cardsHint"; });
  if (hints.length > 1) {
    var keep = hints.map(function(r, k){ return {r: r, k: k}; }).sort(function(x, y){ return x.r.arg.ratio - y.r.arg.ratio || x.k - y.k; }).slice(0, hints[0].arg.cap).map(function(x){ return x.r; });
    out = out.filter(function(r){ return r.code !== "cardsHint" || keep.indexOf(r) >= 0; });
  }
  // 句読点はデッキの中でそろっていればよい：少ないほうを使うスライドに警告（kit/check.mjs と同じ）
  var tot = punct.reduce(function(a, p){ return {jp: a.jp + p.jp, en: a.en + p.en}; }, {jp: 0, en: 0});
  if (tot.jp && tot.en) {
    var major = tot.jp >= tot.en ? "jp" : "en", minor = major === "jp" ? "en" : "jp", pname = {jp: "「、。」", en: "「，．」"};
    punct.forEach(function(p){ if (p[minor]) add(p.i, "warn", "punctMixed", {minor: pname[minor], major: pname[major], n: p[minor]}); });
  }
  // 縦横が混ざる教材：形の点検から外した縦書きのスライド（印のあるもの）の数（コマンド版と同じ）
  var geoTate = geometryTate(S, GEO_OPTS);
  if (geoTate) add(null, "info", "geoTateSlides", {n: geoTate});
  linkCheck(add);
  markCheck(add);
  morphCheck(add);
  a11yCheck(add);
  // テーマの寸法の宣言と描いた箱（コマンド版と同じ関数。デッキに 1 回）
  // 同梱の字体が読み込めていなければ測らない（代わりの字体では測らない）：metricsFontLoad
  // ファイルに入っていない字体（コマンド版と同じ。metricsFonts の foreign）
  if (fonts && fonts.foreign && fonts.foreign.length) add(null, "warn", "fontNotEmbedded", {fonts: fonts.foreign});
  if (fonts && !fonts.ok) add(null, "warn", "metricsFontLoad", {theme: TH && TH.name || "default", fonts: fonts.missing});
  else try {
    var pr = metricsProbe(document, METRICS);
    if (pr.items.length) add(null, "warn", "themeMetricsDrift", {theme: TH && TH.name || "default", declared: !!(TH && TH.declared), items: pr.items});
  } catch (e) {}
  // 部品のデータの形（kit/deck.js の DECK.componentErrors）と、スクリプトのエラー
  (DECK.componentErrors || []).forEach(function(r){ add(r.slide, "error", "compData", JSON.parse(JSON.stringify(r))); });
  // 部品を測り直してから届いた見た目の知らせ。コマンド版と同じく警告（データの誤りは上）。
  (DECK.componentReports || []).forEach(function(r){
    if (r.kind === "report" && ["data", "attr", "error"].indexOf(r.code) < 0) add(r.slide, "warn", r.code === "layout" ? "compLayout" : "compReport", JSON.parse(JSON.stringify(r)));
  });
  var compTags = (DECK.componentErrors || []).map(function(r){ return r.tag; });
  jsErrors.forEach(function(t){ if (!compTags.some(function(g){ return t.toLowerCase().indexOf(g + " ") === 0; })) add(null, "error", "consoleError", t); });
  // コントラスト（WCAG）：canvas に塗って実際の色を読む
  try {
    var probe = document.createElement("div"); probe.style.cssText = "position:fixed;left:-9999px;top:0;opacity:0";
    document.body.appendChild(probe);
    var cv = document.createElement("canvas"); cv.width = cv.height = 1; var ctx = cv.getContext("2d", {willReadFrequently: true});
    // rgb()・rgba() はそのまま数を読む（canvas の読み戻しが 0,0,0 を返すことがある。kit/check.mjs の C と同じ）
    var rgb = function(v){ probe.style.color = "var(" + v + ")"; var css = getComputedStyle(probe).color, m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/.exec(css); if (m) return [Math.round(+m[1]), Math.round(+m[2]), Math.round(+m[3])];
      ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); var d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2]]; };
    var lum = function(c){ var f = function(x){ x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    var ratio = function(a, b){ var x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    var bg = rgb("--bg");
    ["--fg", "--term", "--emph", "--title", "--accent2"].forEach(function(v){ var r = ratio(rgb(v), bg); if (r < 4.5) add(null, "error", "contrast", v + " " + r.toFixed(2) + ":1 < 4.5:1"); });
    var rm = ratio(rgb("--muted"), bg); if (rm < 3) add(null, "warn", "contrast", "--muted " + rm.toFixed(2) + ":1 < 3:1");
    probe.remove();
  } catch (e) {}
  if (!DECK.aside) DECK.go(back.i, back.k, false);
  return out;
}
// スライドへのリンク（kit/check.mjs の J と同じ。format spec §9.1A）：行き先がない・段階が範囲の外はエラー、番号（#N）・id のないスライドの鍵へのリンクは警告。
// ほかのファイルへのリンク（ファイルがあるか、linkFileMissing）は作業フォルダのファイルを見るのでコマンド版だけ（ここでは数えるだけ）
function linkCheck(add){
  var D = window.DECK;
  if (!D.linkFragment || !D.resolveFragment) return;
  var n = 0, good = 0, other = 0;
  D.slides.forEach(function(s, i){
    [].forEach.call(s.querySelectorAll("a[href]"), function(a){
      n++;
      var href = a.getAttribute("href"), f = D.linkFragment(a);
      var L = {text: (a.textContent || "").replace(/\s+/g, " ").trim().slice(0, 30) || href, href: href};
      var w = function(o){ for (var k in o) L[k] = o[k]; return L; };
      if (f === null) { other++; return; }
      var r = f ? D.resolveFragment(f) : {error: "empty"};
      if (r.error === "empty") add(i, "warn", "linkEmpty", L);
      else if (r.error === "unknown slide") add(i, "error", "linkUnknown", w({slide: r.slide}));
      else if (r.error === "slide number out of range") add(i, "error", "linkNumberRange", w({slide: r.slide, count: D.slides.length}));
      else if (r.error === "no concl step") add(i, "error", "linkNoConcl", w({slide: r.slide}));
      else if (r.error === "step out of range") add(i, "error", "linkStepRange", w({slide: r.slide, step: r.step, max: r.max, concl: !!(D.slides[r.i] && D.slides[r.i]._max > r.max)}));
      else if (r.error) add(i, "error", "linkBadStep", w({step: r.step}));
      else { good++; if (r.legacy) add(i, "warn", "linkNumber", L); else if (!r.id) add(i, "warn", "linkNoId", w({key: r.key})); }
    });
  });
  if (n) add(null, "info", "linkCount", {ok: good, other: other});
}
// 注目の演出の目印（kit/check.mjs の F と同じ。DECK.marks：部品が作った要素も含めて実際の画面で探す）
function markCheck(add){
  var D = window.DECK;
  if (!D.marks || !D.stepKey) return;
  D.slides.forEach(function(s, i){
    for (var k = 0; k <= s._max; k++) {
      var sk = D.stepKey(i, k).slice(s._key.length + 1);
      var ms = D.marks(i, k);
      ms.forEach(function(m){ if (!m.found) add(i, "warn", "markMissing", {id: m.id, step: sk}); });
      if (D.markLabels && ms.some(function(m){ return m.label; }))
        D.markLabels(i, k).forEach(function(l){ if (l.problem) add(i, "warn", "markLabelPlace", {id: l.id, t: l.label, why: l.problem, step: sk}); });
    }
  });
}
// モーフ（data-morph。kit/check.mjs の G と同じ）
function morphCheck(add){
  var D = window.DECK;
  if (!D.morph) return;
  D.slides.forEach(function(s, i){
    var m = D.morph(i);
    if (!m) return;
    if (!m.src) { add(i, "warn", "morphNoSrc", {want: m.want}); return; }
    if (!m.ids.length) add(i, "warn", "morphNoIds", {src: m.src});
    else add(i, "info", "morphPairs", {src: m.src, ids: m.ids.join(", ")});
    if (m.later.length) add(i, "info", "morphLater", {ids: m.later.join(", ")});
    m.dupSrc.forEach(function(id){ add(i, "warn", "morphDupSrc", {id: id}); });
    m.dupDst.forEach(function(id){ add(i, "warn", "morphDupDst", {id: id}); });
  });
}
// 読み上げ（kit/check.mjs の H と同じ）：alt の無い <img>・名前の無い SVG の図（警告）と部品（情報）
function a11yCheck(add){
  var D = window.DECK;
  var named = function(e, root){
    for (var a = e; a && a !== root; a = a.parentElement) {
      if ((a.getAttribute("aria-label") || "").trim() || a.hasAttribute("aria-labelledby")) return true;
      if (a.tagName === "FIGURE" && a.querySelector("figcaption")) return true;
    }
    var t = e.querySelector(":scope > title");
    return !!t && !!t.textContent.trim();
  };
  var hidden = function(e, root){ for (var a = e; a && a !== root; a = a.parentElement) if (a.getAttribute("aria-hidden") === "true" || /^(presentation|none)$/.test(a.getAttribute("role") || "")) return true; return false; };
  D.slides.forEach(function(s, i){
    // 部品の要素（s._comps）。ほかの版の再生器では要素でないものが入ることがあるので、要素だけ
    var comps = (s._comps || []).filter(function(c){ return c && c.nodeType === 1; });
    var imgs = [].filter.call(s.querySelectorAll("img"), function(e){ return !e.hasAttribute("alt") && !hidden(e, s); }).map(function(e){ return (e.getAttribute("src") || "").replace(/^data:([^;,]+).*/, "data:$1").slice(0, 60); });
    var cn = comps.filter(function(c){ return !hidden(c, s) && !named(c, s) && !(c.getAttribute("title") || "").trim(); }).map(function(c){ return c.tagName.toLowerCase(); });
    var svgs = [].filter.call(s.querySelectorAll("svg"), function(g){
      if (g.parentElement.closest("svg") || g.closest(".katex") || g.classList.contains("marks") || hidden(g, s)) return false;
      if (comps.some(function(c){ return c.contains(g); })) return false;
      var r = g.getBoundingClientRect();
      return r.width * r.height >= 120 * 80 && !named(g, s);
    }).length;
    if (imgs.length) add(i, "warn", "imgAlt", {n: imgs.length, list: imgs.join(", ")});
    if (svgs) add(i, "warn", "svgName", {n: svgs});
    if (cn.length) add(i, "info", "compName", {list: cn.filter(function(t, k){ return cn.indexOf(t) === k; }).join(", ")});
  });
}
})
