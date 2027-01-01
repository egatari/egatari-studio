// 発表者ビュー（presenter.js）。本体で p を押すと、同じ HTML を ?presenter=1 で開く
// 左：今の画面（先のステップを薄く見せる。発表者だけの見え方で、本体の画面は変えない）、右上：次のスライド（すべてのステップを出した最後の姿。
// 最後のスライドでは「終わり」）、右下：口述原稿（カンペ）、上：位置・経過時間・時刻
// 本体とは postMessage でやり取りする（file:// でも動く）
// ボタンは Tab で選べ（枠は :focus-visible のときだけ）、名前（aria-label）と、道具は入／切（aria-pressed）を持つ
(function(){
"use strict";
var DECK = window.DECK;
// 画面の言葉（<html lang> が ja 以外なら英語。deck.js の DECK.ja）
var L = DECK.ja === false
  ? {cur: "Current slide", nextFrame: "Next slide", end: "End", auto: "Autoplay", stop: "Stop", autoKey: "Autoplay (a)", reset: "Reset timer", next: "Next slide", notes: "Script", slide: "Slide ", step: "Step ", none: "(no script)", nextStep: "Next step",
     laser: "Laser pointer (x)", pen: "Pen (d)", color: "Pen color", vpen: "Fading pen (v)", clear: "Clear ink", over: "Slide overview (o)", lect: "Show later steps faintly (l)",
     feedback: "Send feedback", goPrev: "Previous", goNext: "Next", back: "Back", bmGroup: "Bookmarks", bm: "Bookmark: ", bmBack: "Back to where you were", close: "Close presenter view (p)", screen: "Show slides on the second screen", screenT: "Show the slides fullscreen on the other screen (projector), and this view on this screen", screenNo: "Could not show the slides on a second screen", endShow: "end the presentation", closeEnd: "Close presenter view (the slides stay fullscreen)",
     fileHint: "To show the slides fullscreen on a second screen (a projector) from a file, allow files to manage windows in Chrome: type chrome://settings/content/windowManagement in the address bar, then click Add next to the list of sites allowed to manage windows and enter file:///*. Then open the file again and press p.", fileHintEdge: "To show the slides fullscreen on a second screen (a projector) from a file, allow files to manage windows in Edge: type edge://settings/content/windowManagement in the address bar, add a site to the list of sites allowed to manage windows, and enter file:///*. Then open the file again and press p.", hintClose: "Close", tap: "Click here to control", black: "Black screen", blackT: "The audience screen is black (b, or click it, to return)",
     ovTitle: "Slide overview", ovHint: "Arrows to select · Enter / click to move the slides (this view stays) · Esc to close", ovCur: "current", ovBm: "Bookmark: ",
     legend: [["→/Space", "next"], ["←", "prev"], ["a", "autoplay"], ["b", "black screen"], ["x", "laser pointer"], ["d", "pen"], ["v", "fading pen"], ["o", "overview"], ["Shift+o", "overview on the slides"], ["12 Enter", "go to slide"], ["Esc", "exit tool / close"], ["p", "close"]]}
  : {cur: "今の画面", nextFrame: "次のスライド", end: "終わり", auto: "自動再生", stop: "停止", autoKey: "自動再生（a）", reset: "経過時間を戻す", next: "次のスライド", notes: "台本", slide: "スライド ", step: "ステップ ", none: "（台本なし）", nextStep: "次のステップ",
     laser: "レーザーポインター（x）", pen: "ペン（d）", color: "ペンの色", vpen: "消えるペン（v）", clear: "書き込みを消去", over: "スライド一覧（o）", lect: "先のステップを薄く見せる（l）",
     feedback: "フィードバックを送信", goPrev: "前へ", goNext: "次へ", back: "戻る", bmGroup: "しおり", bm: "しおり：", bmBack: "元の位置に戻る", close: "発表者ビューを閉じる（p）", screen: "スライドを 2 つ目の画面に出す", screenT: "スライドをもう 1 つの画面（プロジェクター）に全画面で出し、この表示をこの画面に置く", screenNo: "スライドを 2 つ目の画面に出せませんでした", endShow: "発表を終える", closeEnd: "発表者ビューを閉じる（スライドの全画面は残る）",
     fileHint: "ファイルのままスライドを 2 つ目の画面（プロジェクター）に全画面で出すには、Chrome の設定で、ファイルにウィンドウの管理を許可します。アドレスバーに chrome://settings/content/windowManagement と入れ、「全ディスプレイのウィンドウ管理が許可されています」の「追加」で file:///* と入れてください。設定したら、ファイルを開き直して p を押してください。", fileHintEdge: "ファイルのままスライドを 2 つ目の画面（プロジェクター）に全画面で出すには、Edge の設定で、ファイルにウィンドウの管理を許可します。アドレスバーに edge://settings/content/windowManagement と入れ、許可するサイトの一覧にサイトを追加して file:///* と入れてください。設定したら、ファイルを開き直して p を押してください。", hintClose: "閉じる", tap: "ここを押すと操作できます", black: "暗転中", blackT: "本体の画面を暗転しています（b か、本体の画面のクリックで戻る）",
     ovTitle: "スライド一覧", ovHint: "矢印で選ぶ · Enter / クリックで本体のスライドだけが移る · Esc で閉じる", ovCur: "今のスライド", ovBm: "しおり：",
     legend: [["→/Space", "次"], ["←", "前"], ["a", "自動再生"], ["b", "暗転"], ["x", "レーザーポインター"], ["d", "ペン"], ["v", "消えるペン"], ["o", "一覧"], ["Shift+o", "本体で一覧"], ["12 Enter", "そのスライドへ"], ["Esc", "解除・閉じる"], ["p", "閉じる"]]};
// 道具のボタン：[絵の名前, キー（DECK.ptools.key に渡す）, 表示するキー]
// Edge か（#145）：Edge にも getScreenDetails があり、設定の場所（edge://）と言葉が Chrome と違う。brands の無い版は UA の "Edg/" で見る
function isEdge(){
  if (typeof navigator === "undefined") return false;
  var b = navigator.userAgentData && navigator.userAgentData.brands;
  if (b && b.length) return b.some(function(x){ return /Edge/.test(x.brand); });
  return / Edg\//.test(navigator.userAgent);
}
var TOOLS = [["laser", "x", "x"], ["pen", "d", "d"], ["vpen", "v", "v"], ["clear", "clear", "⌫"], ["over", "o", "o"], ["lect", "l", "l"]];
DECK.presenterView = function(){
  var opener = window.opener;
  // body を置き換える前に archive を読む。台本の表示用の文は公開出力と共有し、指示だけここで補う。
  var script = null;
  var source = DECK.scriptSource ? DECK.scriptSource() : Promise.resolve(null);
  source.then(function(text){
    if (typeof text !== "string" || !DECK.Narration) return;
    script = Object.create(null);
    DECK.Narration.parseNarration(text).forEach(function(s){ script[s.slideKey + ":" + s.stepKey] = s.turns; });
    update();
  }).catch(function(){});
  document.documentElement.classList.add("presenter");
  // スライド一覧（handoff #200）の名前：body を置き換える前に、スライドの題としおりの名前を読んでおく（縮図は ?view= の枠で描く）
  var OVS = [].map.call(document.querySelectorAll("#stage > .slide"), function(s){
    var h = s.querySelector("h2, h1");
    return {t: h ? (h.getAttribute("data-title") || h.textContent.replace(/\s+/g, " ").trim()) : "", bm: (s.getAttribute("data-bookmark") || "").replace(/\s+/g, " ").trim()};
  });
  var base = location.href.replace(/[?#].*$/, "");
  var q = location.search.replace(/[?&]presenter=1/, "").replace(/^&/, "?");
  var sep = q ? "&" : "?";
  var PT = DECK.ptools, ic = (PT && PT.icons) || {};
  var tools = PT ? '<span class="pv-tools">' + TOOLS.map(function(t){
    var name = L[t[0]].replace(/\s*[（(][^）)]*[）)]$/, "");
    return '<button type="button" data-k="' + t[1] + '" data-b="' + t[0] + '" title="' + L[t[0]] + '" aria-label="' + name + '"' +
      (/^(laser|pen|vpen|lect)$/.test(t[0]) ? ' aria-pressed="false"' : "") + ">" + (ic[t[0]] || t[0]) + '<kbd aria-hidden="true">' + t[2] + "</kbd>" +
      (/^(pen|vpen)$/.test(t[0]) ? '<i class="pv-dot" aria-hidden="true"></i>' : "") + "</button>" +
      // 消えるペンの後ろに、ペンの間だけ出る色のボタン（本体と同じ番号を送る）
      (t[0] === "vpen" && PT.colors ? '<span class="pv-sw" role="group" aria-label="' + L.color + '" hidden>' + PT.colors.map(function(c, j){
        return '<button type="button" data-c="' + j + '" title="' + PT.label(j) + '" aria-label="' + PT.label(j) + '" aria-pressed="false"><i aria-hidden="true" style="background:' + (PT.hex ? PT.hex[c] : "var(--" + c + ")") + '"></i></button>';
      }).join("") + "</span>" : "");
  }).join("") + "</span>" : "";
  // p の行は、別の画面に出した発表の間だけ「発表を終える」にする（deck-screen-state）
  var legend = L.legend.map(function(x){ return "<span><kbd>" + x[0] + "</kbd> " + (x[0] === "p" ? '<span id="pv-key-p">' + x[1] + "</span>" : x[1]) + "</span>"; }).join("");
  // 凡例の行の右端にフィードバックのリンク（版・ブラウザ・言語・モードだけ。デッキの中身は送らない）
  var fb = DECK.feedbackUrl && DECK.feedbackUrl();
  if (fb) legend += '<a id="pv-fb" href="' + fb.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '" target="_blank" rel="noopener">' + L.feedback +
    (DECK.VERSION ? " · v" + DECK.VERSION : "") + "</a>";
  document.body.innerHTML =
    '<div id="pv">' +
    ' <header><span id="pv-pos"></span><span id="pv-step"></span><span id="pv-jump" aria-live="polite"></span><span id="pv-black" role="status" title="' + L.blackT + '" hidden>■ ' + L.black + '</span><span class="sp"></span>' +
    '  <button type="button" id="pv-back" aria-label="' + L.back + '" hidden>← ' + L.back + '</button>' +
    '  <span id="pv-bm" role="group" aria-label="' + L.bmGroup + '" hidden></span>' +
    '  <button type="button" id="pv-auto" title="' + L.autoKey + '" aria-pressed="false" aria-label="' + L.auto + '">▶ <span class="pv-lb">' + L.auto + '</span></button>' + tools +
    '<button type="button" id="pv-reset" title="' + L.reset + '" aria-label="' + L.reset + '">⟲</button>' +
    '  <span id="pv-timer" role="timer">00:00</span><span id="pv-clock"></span>' +
    '  <span id="pv-scr-msg" role="status" hidden></span><button type="button" id="pv-screen" title="' + L.screenT + '" hidden>' + L.screen + '</button>' +
    '  <button type="button" id="pv-close" title="' + L.close + '" aria-label="' + L.close + '"><span class="pv-lb">' + L.close + '</span></button></header>' +
    ' <div id="pv-hint" role="note" hidden><p>' + (isEdge() ? L.fileHintEdge : L.fileHint) + '</p><button type="button" id="pv-hint-x">' + L.hintClose + '</button></div>' +
    ' <main><div id="pv-cur"><iframe id="f-cur" title="' + L.cur + '"></iframe>' +
    // 前へ・次へ（handoff #104）：キーやリモコンのない所（Sidecar の iPad の Apple Pencil・指のタッチ）でも送れる。帯と同じ言葉と絵、添え字にキー
    '  <div id="pv-nav"><button type="button" id="pv-go-prev" aria-label="' + L.goPrev + '">' + (ic.prev || "") + L.goPrev + '<kbd aria-hidden="true">←</kbd></button>' +
    '<button type="button" id="pv-go-next" aria-label="' + L.goNext + '">' + L.goNext + (ic.next || "") + '<kbd aria-hidden="true">→</kbd></button></div></div>' +
    '  <aside><div id="pv-next"><div class="lab">' + L.next + '</div><iframe id="f-next" title="' + L.nextFrame + '" tabindex="-1"></iframe><div id="pv-end" hidden>' + L.end + '</div></div>' +
    '   <div id="pv-notes"><div class="lab">' + L.notes + '</div><div id="pv-text"></div></div></aside></main>' +
    ' <footer id="pv-keys">' + legend + '</footer>' +
    ' <div id="pv-ov" role="dialog" aria-modal="true" aria-label="' + L.ovTitle + '" hidden><div class="pv-ov-head"><b>' + L.ovTitle + '</b><span>' + L.ovHint + '</span></div><div id="pv-ov-grid"></div></div>' +
    '</div>';
  var st = document.createElement("style");
  st.textContent =
    "html.presenter,html.presenter body{background:#1b1b1b;color:#eee;overflow:hidden;height:100%;margin:0}" +
    "#pv{display:flex;flex-direction:column;height:100vh;font:16px/1.5 var(--font-sans,sans-serif)}" +
    "#pv header{display:flex;flex-wrap:wrap;gap:6px 18px;align-items:center;padding:8px 16px;background:#111;font-size:18px}#pv header>*{white-space:nowrap;flex:none}#pv header>#pv-bm,#pv header>#pv-back{flex:0 1 auto;min-width:0}#pv header>.sp{flex:1 1 0}" +
    "#pv header .sp{flex:1}#pv-timer{font-size:28px;font-variant-numeric:tabular-nums}#pv-clock{color:#aaa;font-variant-numeric:tabular-nums}" +
    "#pv button{background:#333;color:#eee;border:1px solid #555;border-radius:6px;padding:4px 12px;font-size:15px;cursor:pointer}" +
    "#pv button:focus{outline:none}#pv button:focus-visible{outline:2px solid #9cf;outline-offset:2px}" +
    "#pv main{flex:1;display:flex;gap:14px;padding:14px;min-height:0}" +
    "#pv-hint{display:flex;gap:14px;align-items:flex-start;padding:10px 16px;background:#3a300c;color:#fde68a;font-size:15px}#pv-hint[hidden]{display:none}#pv-hint p{margin:0;flex:1;overflow-wrap:anywhere}#pv #pv-hint button{flex:none}" +
    "#pv-cur{flex:0 0 62%;display:flex;flex-direction:column;justify-content:center;gap:10px;min-height:0}#pv-cur iframe{width:100%;aspect-ratio:16/9;border:0;background:#000;min-height:0}" +
    // 前へ・次へ：指・ペンで押しやすい大きさ（高さ 48 px）。次へを広く
    "#pv-nav{display:flex;gap:12px}#pv #pv-nav button{flex:1 1 0;min-height:48px;display:flex;align-items:center;justify-content:center;gap:8px;font-size:18px;user-select:none;-webkit-user-select:none;touch-action:manipulation}" +
    "#pv #pv-nav #pv-go-next{flex-grow:2}#pv #pv-nav button:hover{background:#3d3d3d}" +
    "#pv-nav svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}" +
    "#pv-nav kbd{font:600 12px/1 ui-monospace,SFMono-Regular,Menlo,monospace;opacity:.6}" +
    "#pv aside{flex:1;display:flex;flex-direction:column;gap:12px;min-width:0}" +
    // 「次」の画面は見るだけ：押しても中にフォーカスを入れない（中のデッキはキーを受けないので、キーが止まってしまう）。押すと発表者ビューに残る
    "#pv-next iframe{width:100%;aspect-ratio:16/9;border:0;background:#000;opacity:.85;pointer-events:none}" +
    "#pv-next iframe[hidden],#pv-end[hidden]{display:none}" +
    // 最後のスライドの「次のスライド」：画面と同じ大きさの、ただの「終わり」
    "#pv-end{width:100%;aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;background:#000;color:#bbb;font-size:28px;letter-spacing:.08em}" +
    "#pv .lab{font-size:13px;color:#999;margin-bottom:4px}" +
    "#pv-notes{flex:1;overflow:auto;background:#262626;border-radius:8px;padding:10px 14px}" +
    "#pv-text .ai{font-size:12px;color:#aaa;margin:0 0 6px}" +
    "#pv-text p{margin:0 0 10px;font-size:22px;line-height:1.6}#pv-text .role{color:#9cf;font-size:14px;margin-right:6px}" +
    "#pv-text .note{color:#f2cf86;font-size:.85em;font-style:italic;white-space:pre-wrap}@media print{#pv-text .note{display:none!important}}" +
    "#pv-text .next{color:#888}#pv-text .next p{font-size:18px}" +
    "#pv-bm{display:flex;gap:4px;min-width:0;flex-wrap:wrap}#pv-bm[hidden],#pv-bm button[hidden]{display:none}" +
    "#pv-bm button{max-width:14em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#pv-bm button[aria-current=true]{border-color:#ddd}" +
    "#pv header button{height:34px}#pv header.pv-c1 #pv-close .pv-lb,#pv header.pv-c2 #pv-auto .pv-lb,#pv header.pv-c3 #pv-pos .pv-lb,#pv header.pv-c3 #pv-step .pv-lb{display:none}#pv header.pv-c3 #pv-step::before{content:'\\B7';margin-right:.5em;color:#888}#pv header.pv-c1 #pv-close::before{content:'\\2715'}#pv-back{max-width:34vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#pv-back[hidden]{display:none}" +
    "#pv .pv-tools{display:flex;gap:4px}" +
    "#pv .pv-tools button{display:flex;align-items:center;gap:5px;padding:0 9px;user-select:none}" +
    "#pv .pv-tools button:hover{background:#3d3d3d}#pv .pv-tools button.on{background:#e8e8e8;color:#151515;border-color:#e8e8e8}" +
    "#pv .pv-tools svg{width:16px;height:16px;fill:none;stroke:currentColor;stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}" +
    "#pv .pv-tools button{position:relative}#pv .pv-dot{position:absolute;right:3px;top:3px;width:7px;height:7px;border-radius:50%;box-shadow:0 0 0 1.5px #fff}" +
    "#pv .pv-sw{display:flex;gap:3px}#pv .pv-sw[hidden]{display:none}#pv .pv-sw button{padding:0 7px}" +
    "#pv .pv-sw i{width:14px;height:14px;border-radius:50%;box-shadow:0 0 0 2px #fff}#pv .pv-sw button[aria-pressed=true]{background:#555;border-color:#ddd}" +
    "#pv .pv-sw button[aria-pressed=true] i{box-shadow:0 0 0 2px #fff}" +
    "#pv .pv-tools kbd{font:600 11px/1 ui-monospace,SFMono-Regular,Menlo,monospace;opacity:.6}" +
    "#pv-auto.on{background:#e8e8e8;color:#151515;border-color:#e8e8e8}" +
    // 暗転中（本体の画面が真っ黒）：見落とさないように、地を反転した札
    "#pv-black{flex:none;white-space:nowrap;padding:2px 12px;border-radius:6px;background:#fff;color:#000;font-weight:700;letter-spacing:.04em;box-shadow:0 0 0 2px #e11d48}#pv-black[hidden]{display:none}" +
    "#pv-screen[hidden],#pv-scr-msg[hidden]{display:none}#pv-screen{white-space:nowrap}#pv-scr-msg{flex:none;white-space:nowrap;color:#fca5a5;font-size:14px}" +
    "#pv.pv-black #pv-cur iframe{opacity:.35}" +
    // まだキーを受けられない（窓にフォーカスがない）ときの覆い：最初のクリックを受けてフォーカスを取り、消える
    "#pv-tap{position:fixed;inset:0;z-index:100;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.72);color:#fff;font-size:34px;font-weight:700;cursor:pointer;border:0;width:100%;border-radius:0}" +
    "#pv-tap[hidden]{display:none}" +
    "#pv-keys{display:flex;flex-wrap:wrap;gap:4px 18px;padding:5px 16px 7px;background:#111;color:#999;font-size:13px}" +
    "#pv-keys #pv-fb{margin-left:auto;color:#8ab4e8;text-decoration:none}#pv-keys #pv-fb:hover{text-decoration:underline}@media print{#pv-fb{display:none}}" +
    // スライド一覧（発表者ビューだけ）：帯の下を覆う。縮図は名前つきのボタン、中の枠は絵として扱う
    "#pv-ov{position:fixed;inset:0;z-index:90;display:flex;flex-direction:column;background:rgba(20,20,20,.97)}#pv-ov[hidden]{display:none}" +
    "#pv-ov .pv-ov-head{display:flex;gap:18px;align-items:baseline;padding:12px 20px;background:#111}#pv-ov .pv-ov-head b{font-size:18px}#pv-ov .pv-ov-head span{color:#aaa;font-size:14px}" +
    "#pv-ov-grid{position:relative;flex:1;overflow:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;padding:16px 20px;align-content:start}" +
    "#pv #pv-ov-grid button{display:flex;flex-direction:column;gap:6px;padding:6px;text-align:left;background:#262626;border:2px solid transparent;border-radius:8px}" +
    "#pv #pv-ov-grid button.cur{border-color:#777}#pv #pv-ov-grid button.sel{border-color:#9cf}#pv #pv-ov-grid button:hover{background:#333}" +
    "#pv-ov-grid .pv-ov-th{display:block;width:100%;aspect-ratio:16/9;background:#000;position:relative;overflow:hidden;border-radius:3px}" +
    "#pv-ov-grid iframe{position:absolute;border:0;border-radius:3px;pointer-events:none}" +
    "#pv-ov-grid .pv-ov-cap{display:flex;gap:8px;font-size:13px;color:#ddd;min-width:0}#pv-ov-grid .pv-ov-cap span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}" +
    "#pv-ov-grid .pv-ov-bm{color:#f2cf86}#pv-jump{color:#9cf;font-variant-numeric:tabular-nums}#pv-jump:empty{display:none}" +
    "#pv-keys kbd{display:inline-block;padding:0 5px;border:1px solid #444;border-radius:4px;background:#222;color:#ddd;font:600 11.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace}";
  document.head.appendChild(st);
  var fc = document.getElementById("f-cur"), fn = document.getElementById("f-next");
  // 「今の画面」はいつも先のステップを薄く見せる（preview=1。本体の l・プレビューと同じ描き方で、濃さはテーマの --preview-opacity）。
  // 発表者だけの見え方なので、本体の画面のモードは変えない。q に preview があれば除く
  var fq = q.replace(/([?&])preview=[^&]*&?/, "$1").replace(/[?&]$/, "");
  fc.src = base + fq + (fq ? "&" : "?") + "view=follow&preview=1"; fn.src = base + q + sep + "view=next";
  var fe = document.getElementById("pv-end");
  var pos = null, started = Date.now();
  // 暗転（本体の b）：札を出し、今の画面を薄くする（発表者には中身を見せたまま）
  function setBlack(on){
    on = !!on;
    document.getElementById("pv-black").hidden = !on;
    document.getElementById("pv").classList.toggle("pv-black", on);
    fitHeader();
  }
  // 上の帯（handoff #105）：項目は折り返さない（字を 1 字ずつ縦に並べない）。1 行に入らなければ、入りきらない分だけ字を省く
  // （「発表者ビューを閉じる（p）」は ✕ だけ → 「自動再生」は ▶ だけ → 「スライド」「ステップ」は数だけ。名前は title と aria-label に残す）。それでも入らなければ帯を 2 段にする
  function fitHeader(){
    var h = document.querySelector("#pv header"); if (!h) return;
    var wrapped = function(){
      var top = null, items = h.children;
      for (var i = 0; i < items.length; i++){
        var it = items[i]; if (it.hidden || it.offsetParent === null || it.className === "sp") continue;
        var r = it.getBoundingClientRect();
        if (top === null) top = r; else if (r.top >= top.bottom - 2 || r.bottom <= top.top + 2) return true;
      }
      return h.scrollWidth > h.clientWidth + 1;
    };
    // 入りきらない分だけ省く。省く順：閉じるの字 → 自動再生の字 → 「スライド」「ステップ」（pv-c1〜pv-c3）
    var lv = ["pv-c1", "pv-c2", "pv-c3"], n = 0;
    lv.forEach(function(c){ h.classList.remove(c); });
    while (n < lv.length && wrapped()) h.classList.add(lv[n++]);
  }
  function send(cmd, extra){ if (opener && !opener.closed) opener.postMessage(Object.assign({type: "deck-cmd", cmd: cmd}, extra || {}), "*"); }
  function notes(key){
    if (script && script[key]) return script[key];
    var p = key.lastIndexOf(":"), sk = key.slice(0, p), stp = key.slice(p + 1);
    return ((DECK.NARRATION[sk] || {})[stp]) || [];
  }
  // 話し手の名前：2 人以上が話し宣言した話者のいる段階では全員、そのほかは、説明する人でない発言と、2 人以上を宣言した教材の宣言した話者だけ
  var many = Object.keys(DECK.SPEAKERS).length > 1;
  function html(turns){
    var all = DECK.namesTurns(turns);
    return turns.map(function(t){
      var named = all || (DECK.turnDeclared(t) ? many : DECK.turnKey(t) !== "expert");
      var plain = String((t.raw !== undefined ? t.display : t.text) || ""), segs = t.raw !== undefined ? t.displaySegments : t.textSegments, at = 0;
      function runs(s){
        var r = plain.substr(at, s.length) === s ? DECK.textRuns(plain, segs, at, s.length) : [{text: s}];
        at += s.length;
        return r.map(function(x){ return x.lang ? '<span lang="' + x.lang + '">' + esc(x.text) + "</span>" : esc(x.text); }).join("");
      }
      var text = t.raw !== undefined && DECK.Narration ? DECK.Narration.presenterParts(t.raw).map(function(p){
        return p.note !== undefined ? '<span class="note">[' + esc(p.note) + "]</span>" : runs(p.text);
      }).join("") : runs(plain);
      return "<p>" + (named ? '<span class="role">' + esc(DECK.turnName(t)) + "</span>" : "") + text + "</p>";
    }).join("");
  }
  function esc(s){ return String(s).replace(/[&<>]/g, function(c){ return {"&": "&amp;", "<": "&lt;", ">": "&gt;"}[c]; }); }
  function update(){
    if (!pos) return;
    // 帯の字：「スライド」「ステップ」・ボタンの字は .pv-lb（帯が 1 行に入らないときは省く。fitHeader）。textContent は今までと同じ
    document.getElementById("pv-pos").innerHTML = '<span class="pv-lb">' + L.slide + '</span>' + (pos.i + 1) + " / " + pos.n;
    var ab = document.getElementById("pv-auto");
    ab.innerHTML = (pos.auto ? "■ " : "▶ ") + '<span class="pv-lb">' + (pos.auto ? L.stop : L.auto) + '</span>'; ab.classList.toggle("on", !!pos.auto);
    ab.setAttribute("aria-label", pos.auto ? L.stop : L.auto);
    ab.setAttribute("aria-pressed", pos.auto ? "true" : "false");
    syncTools();
    document.getElementById("pv-step").innerHTML = '<span class="pv-lb">' + L.step + '</span>' + pos.k + " / " + pos.max;
    syncBookmarks();
    // リンクで来たとき：本体と同じ「戻る」（しおりで来ているときは、しおりの「元の位置に戻る」を出す）
    var bb = document.getElementById("pv-back");
    bb.hidden = !pos.back || !!pos.bm;
    if (pos.back){ var c = DECK.ja === false ? ": " : "："; bb.textContent = "← " + L.back + c + pos.back; bb.title = L.back + c + pos.back + (DECK.ja === false ? " (Backspace / Alt+←)" : "（Backspace / Alt+←）"); bb.setAttribute("aria-label", L.back + c + pos.back); }
    fitHeader();
    fc.contentWindow && fc.contentWindow.postMessage({type: "deck-goto", i: pos.i, k: pos.k, animate: true, viewer: pos.viewer}, "*");
    // 次のスライド：段階が残っていても次のスライドを、すべてのステップを出した姿で（k は大きく送り、デッキが最後の段階に収める）。
    // 最後のスライドでは「終わり」
    var last = pos.i >= pos.n - 1;
    fn.hidden = last; fe.hidden = !last;
    if (!last && fn.contentWindow) fn.contentWindow.postMessage({type: "deck-goto", i: pos.i + 1, k: 1e9, animate: false}, "*");
    var cur = notes(pos.key), nxt = pos.nextKey ? notes(pos.nextKey) : [];
    // 合成した声・作り方の記録がない音声の段階：口述原稿の上に 1 行（format spec §7.3。キーの一覧と同じ文）
    var vn = DECK.voiceNote ? DECK.voiceNote(pos.key) : "";
    var ai = vn ? '<div class="ai">' + vn + "</div>" : "";
    document.getElementById("pv-text").innerHTML = ai + (html(cur) || '<p style="color:#777">' + L.none + '</p>') +
      (nxt.length ? '<div class="next"><div class="lab">' + L.nextStep + '</div>' + html(nxt) + "</div>" : "");
  }
  // しおり（format spec §8.0、Player P4.3）：本体の帯と同じボタン。名前のボタンは本体の位置の知らせ（bookmarks）から作り、
  // しおりで来ている間（bm）だけ「元の位置に戻る」
  var bmSig = null, bmButtons = [];
  function syncBookmarks(){
    var g = document.getElementById("pv-bm"), BL = pos.bookmarks || [], sig = JSON.stringify(BL);
    if (sig !== bmSig){
      bmSig = sig; g.textContent = ""; bmButtons = [];
      BL.forEach(function(x, n){
        var b = document.createElement("button"); b.type = "button"; b.setAttribute("data-bm", n);
        b.textContent = x.name; b.title = L.bm + x.name; b.setAttribute("aria-label", L.bm + x.name);
        b.addEventListener("mousedown", function(e){ e.preventDefault(); });
        b.onclick = function(e){ send("bookmark", {n: n}); if (e.detail !== 0) b.blur(); };
        g.appendChild(b); bmButtons.push(b);
      });
      var r = document.createElement("button"); r.type = "button"; r.id = "pv-bmback"; r.hidden = true;
      r.textContent = "↩ " + L.bmBack; r.title = L.bmBack + (DECK.ja === false ? " (Backspace)" : "（Backspace）"); r.setAttribute("aria-label", L.bmBack);
      r.addEventListener("mousedown", function(e){ e.preventDefault(); });
      r.onclick = function(e){ send("back"); if (e.detail !== 0) r.blur(); };
      g.appendChild(r);
    }
    g.hidden = !BL.length;
    var rb = document.getElementById("pv-bmback"); if (rb) rb.hidden = !pos.bm;
    bmButtons.forEach(function(b){
      var x = BL[+b.getAttribute("data-bm")];
      if (pos.bm && x && x.i === pos.i) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current");
    });
  }
  window.addEventListener("message", function(e){
    var m = e.data || {};
    if (m.type === "deck-pos" && e.source === opener){ pos = m; update(); if (typeof m.black === "boolean") setBlack(m.black); }
    if (m.type === "deck-input-state" && e.source === opener){
      if (pos) pos.viewer = m.viewer;
      if (fc.contentWindow) fc.contentWindow.postMessage(m, "*");
    }
    if (m.type === "deck-cmd" && m.cmd === "input" && e.source === fc.contentWindow) send("input", {input: m.input});
    if (m.type === "deck-black" && e.source === opener) setBlack(m.on);
    if (m.type === "deck-pos" && (e.source === fc.contentWindow || e.source === fn.contentWindow) && !pos){ /* iframe の起動 */ }
  });
  fc.addEventListener("load", function(){ setTimeout(update, 300); });
  fn.addEventListener("load", function(){ setTimeout(update, 300); });
  // 閉じる（Esc・p・閉じるのボタン）：全画面なら全画面をやめるだけ。そうでなければ窓を閉じて、本体の窓にフォーカスを返す（できるとき）。
  // 編集アプリでは、この文書は発表者の窓の中の枠（#pf）にあるので、窓を閉じるのは親（app/main.js の PRES_DOC）に頼む
  function closeView(){
    if (document.fullscreenElement){ if (document.exitFullscreen) document.exitFullscreen().catch(function(){}); return; }
    if (window.parent !== window){ try { window.parent.postMessage({type: "app-pres-close"}, "*"); } catch (e) {} return; }
    try { if (opener && !opener.closed) opener.focus(); } catch (e) {}
    window.close();
  }
  // p：別の画面に出した発表の間（本体の deck-screen-state の end）は「発表を終える」。本体に頼んで全画面を出てもらい、この窓も閉じる。
  // それ以外は今までどおり閉じる。閉じるのボタン（×）と Esc はいつも closeView（発表中に誤って閉じても、スライドの全画面は残る）
  var endMode = false;
  function pKey(){
    if (endMode && window.parent === window && opener && !opener.closed && !document.fullscreenElement){ send("end"); window.close(); return; }
    closeView();
  }
  DECK.presenterClose = function(key){ if (key === "p") pKey(); else closeView(); };
  function setEnd(on){
    endMode = !!on;
    document.getElementById("pv-key-p").textContent = endMode ? L.endShow : L.legend.filter(function(x){ return x[0] === "p"; })[0][1];
    var cb = document.getElementById("pv-close"), t = endMode ? L.closeEnd : L.close;
    cb.title = t; cb.setAttribute("aria-label", t);
  }
  var hint = document.getElementById("pv-hint");
  document.getElementById("pv-hint-x").onclick = function(){ hint.hidden = true; };
  window.addEventListener("message", function(e){
    var m = e.data || {};
    if (m.type !== "deck-screen-state" || e.source !== opener) return;
    setEnd(m.end === true);
    if (m.fileHint === true) hint.hidden = false;
  });
  // スライドを 2 つ目の画面に出す（handoff #143）：本体の p と同じ置き方を、このボタンの押下で頼む。本体は別の窓なので、押下の効き目を
  // 全画面の委任（postMessage の delegate: "fullscreen"。Chrome・Edge）で渡す。委任は送り先の origin を名指すときだけ使えるので、
  // http(s) で開いたときだけ（file:// は origin がなく、委任した知らせが届かない。そのときは本体で p）。出すのは Window Management API があり、
  // 画面が 2 つ以上つながっているとき（screen.isExtended。つないだり外したりすると出し入れ）。初めての 1 回は、ブラウザが許可を聞く
  var sb = document.getElementById("pv-screen"), sm = document.getElementById("pv-scr-msg"), smT = 0;
  function screenOk(){
    try { return typeof window.getScreenDetails === "function" && window.parent === window && !!opener && /^https?:$/.test(location.protocol) && window.screen.isExtended === true; } catch (e) { return false; }
  }
  function syncScreen(){ var h = !screenOk(); if (sb.hidden !== h){ sb.hidden = h; fitHeader(); } }
  try { if (window.screen && window.screen.addEventListener) window.screen.addEventListener("change", syncScreen); } catch (e) { /* old browser */ }
  syncScreen();
  sb.onclick = function(e){
    if (e.detail !== 0) sb.blur();
    try { if (opener && !opener.closed) opener.postMessage({type: "deck-cmd", cmd: "screen"}, {targetOrigin: location.origin, delegate: "fullscreen"}); }
    catch (err) { screenNo(); }
  };
  function screenNo(){ sm.textContent = L.screenNo; sm.hidden = false; clearTimeout(smT); smT = setTimeout(function(){ sm.hidden = true; }, 5000); }
  window.addEventListener("message", function(e){
    var m = e.data || {};
    if (m.type !== "deck-screen" || e.source !== opener) return;
    if (!m.ok){ screenNo(); return; }
    // 本体が全画面になった：この窓を、本体がいた画面いっぱいに置く（スクリプトで開いた窓だけが自分を動かせる。断られたらそのまま）
    var g = m.place;
    if (g && isFinite(g.left) && isFinite(g.top) && g.width > 0 && g.height > 0){
      try { window.moveTo(g.left, g.top); window.resizeTo(g.width, g.height); } catch (err) { /* refused */ }
    }
  });
  document.getElementById("pv-close").onclick = function(){ closeView(); };
  window.addEventListener("resize", fitHeader);
  // 開いたらフォーカスを取る。まだキーを受けられなければ、大きな覆いで最初のクリックを受ける
  var tap = document.createElement("button");
  tap.type = "button"; tap.id = "pv-tap"; tap.textContent = L.tap; tap.hidden = true;
  document.body.appendChild(tap);
  function unTap(){ if (!tap.hidden){ tap.hidden = true; } }
  tap.addEventListener("pointerdown", function(e){ e.preventDefault(); e.stopPropagation(); try { window.focus(); } catch (err) {} unTap(); });
  tap.addEventListener("click", function(e){ e.preventDefault(); e.stopPropagation(); try { window.focus(); } catch (err) {} unTap(); });
  window.addEventListener("focus", unTap);
  document.addEventListener("keydown", unTap, true);   // キーが届いているなら覆いはいらない
  // 枠の中（編集アプリの #pf）では、使う人の操作なしに focus() を呼ぶと Chrome 158 から権限の方針の違反（focus-without-user-activation）になる。
  // 枠のときは窓（app/main.js の PRES_DOC）がフォーカスを持つので、自分の窓のときだけ呼ぶ
  if (window.parent === window) { try { window.focus(); } catch (e) {} }
  // 編集アプリの窓の中の枠（#pf）では、枠の hasFocus は窓にフォーカスがあっても false のことがある。窓（app/main.js の PRES_DOC）が自分の hasFocus を見て知らせる
  if (window.parent !== window) window.addEventListener("message", function(e){ if (e.source === window.parent && e.data && e.data.type === "app-pres-tap" && !document.hasFocus()) tap.hidden = false; });
  else setTimeout(function(){ if (!document.hasFocus()) tap.hidden = false; }, 300);
  document.addEventListener("keydown", function(e){
    var k = e.key;
    if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.defaultPrevented){
      if (/^[0-9]$/.test(k)){ e.preventDefault(); setBuf((buf + k).slice(-4)); return; }
      if (k === "Enter" && buf){ e.preventDefault(); var n = parseInt(buf, 10) - 1; setBuf(""); jumpTo(n); return; }
    }
    if (buf && k !== "Shift") setBuf("");
    // フォーカスのあるボタンは Enter / Space でそれ自身を押す
    if ((k === " " || k === "Enter") && e.target && e.target.closest && e.target.closest("button, a[href]")) return;
    // Esc（道具を使っていれば tools.js が先に切る：defaultPrevented）と p：閉じる。全画面のときの Esc は止めない（ブラウザのもの）
    if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.altKey && (k === "Escape" || k === "p")){
      if (k === "p" || !document.fullscreenElement) e.preventDefault();
      if (k === "p") pKey(); else closeView();
      return;
    }
    // 戻る（リンクの前の位置へ）。ペンのときの Backspace は tools.js が書き込みを消すのに使う（defaultPrevented）
    if (!e.defaultPrevented && !e.metaKey && !e.ctrlKey && !e.shiftKey && ((k === "Backspace" && !e.altKey) || (k === "ArrowLeft" && e.altKey))){ e.preventDefault(); send("back"); return; }
    if (e.altKey) return;
    if (k === "ArrowRight" || k === "PageDown" || k === " " || k === "ArrowDown"){ e.preventDefault(); send("next"); }
    else if (k === "ArrowLeft" || k === "PageUp" || k === "ArrowUp"){ e.preventDefault(); send("prev"); }
    else if (e.metaKey || e.ctrlKey) return;
    else if (k === "a") send("auto");
    else if (k === "q"){ e.preventDefault(); send("bookmark", {next: true}); }   // 次のしおりへ（Player P4.3）
    else if (k === "b"){ e.preventDefault(); send("blackout"); }
  });
  // マウスで押したらフォーカスを残さない（キーボードで押したとき、detail = 0、は残す）
  document.getElementById("pv-auto").onclick = function(e){ send("auto"); if (e.detail !== 0) this.blur(); };
  document.getElementById("pv-back").onclick = function(e){ send("back"); if (e.detail !== 0) this.blur(); };
  // 前へ・次へ：キーの ← → と同じ（暗転の間は暗転を終えるだけ。deck.js の deck-cmd）。フォーカスのあるときの Enter・Space はボタンだけが受ける（上の keydown）
  document.getElementById("pv-go-prev").onclick = function(e){ send("prev"); if (e.detail !== 0) this.blur(); };
  document.getElementById("pv-go-next").onclick = function(e){ send("next"); if (e.detail !== 0) this.blur(); };
  // 道具のボタン：キーと同じ（tools.js の DECK.ptools.key）。フォーカスを奪わないので、押した後も矢印で送れる
  [].forEach.call(document.querySelectorAll("#pv button"), function(b){ b.addEventListener("mousedown", function(e){ e.preventDefault(); }); });
  [].forEach.call(document.querySelectorAll("#pv .pv-tools button"), function(b){
    b.onclick = function(e){ if (b.hasAttribute("data-c")) PT.color(+b.getAttribute("data-c")); else if (b.getAttribute("data-k") === "l") lectAudience(); else PT.key(b.getAttribute("data-k")); if (e.detail !== 0) b.blur(); };
  });
  // ---- スライド一覧（handoff #200）：発表者ビューの中だけに出す。本体には何も出さない。選ぶと本体だけがそのスライドの初めへ飛ぶ（deck-cmd "jump"。
  // 本体はリンクと同じく「戻る」の跡を積むので、質疑の後は 戻る で元の位置へ）。縮図は ?view= の枠で、見えてから読み込む（スライドの多いファイルでも重くしない）。
  // 縮図の 1 つ 1 つがプレーヤーなので、枠は OV_KEEP 個までにして使い回す（handoff #205）：足りなくなったら、見えていない縮図のうち前に見たものの枠を
  // 新しい縮図の上へ動かし、deck-goto で別のスライドを出す。枠は読み込み直さない（読み込み直すと、古い文書が残ってかえってメモリを使う）。DOM の中で動かすと
  // 読み込み直しになるので、枠は一覧の直下に置いたまま CSS の位置だけを変える。描き終えた知らせ（deck-shown）が来るまで枠は隠す（前のスライドの絵を見せない）。
  // 見えているもの（と前後 100 px）の枠は使わないので、大きな窓では OV_KEEP を超える。速く送って通り過ぎただけの縮図には枠を当てない（OV_WAIT ms 見えていたら当てる）
  // 開いている間のキー：矢印・Home/End で選ぶ、Enter・Space で飛ぶ、Esc・o で閉じる。ほかのキーは止める
  var ov = document.getElementById("pv-ov"), ovGrid = document.getElementById("pv-ov-grid"), ovCells = [], ovSel = 0, ovBack = null, ovIO = null;
  var OV_KEEP = 30, OV_WAIT = 120, ovPool = [];   // ovPool：縮図の枠（前に見た順）。{f: 枠, cell: 当てている縮図}
  function ovLoad(cell){
    var at = -1, j;
    for (j = 0; j < ovPool.length && at < 0; j++) if (ovPool[j].cell === cell) at = j;
    if (at >= 0){ ovPool.push(ovPool.splice(at, 1)[0]); return; }
    if (ovIO && ovPool.length >= OV_KEEP) for (j = 0; j < ovPool.length && at < 0; j++) if (!ovPool[j].cell.ovSeen) at = j;
    var t = at >= 0 ? ovPool.splice(at, 1)[0] : ovFrame();
    t.cell = cell; t.f.style.visibility = "hidden"; t.f.setAttribute("data-i", cell.getAttribute("data-i"));
    ovPool.push(t); ovPlace(t); ovGoto(t);
  }
  function ovFrame(){
    var f = document.createElement("iframe"), t = {f: f, cell: null, up: false};
    f.tabIndex = -1; f.title = ""; f.setAttribute("aria-hidden", "true");
    f.addEventListener("load", function(){ t.up = true; ovGoto(t); });
    f.src = base + q + sep + "view=next";
    ovGrid.appendChild(f);
    return t;
  }
  // 枠の中の用意ができる前の知らせは捨てられるので、答えが来るまで送り直す（15 秒まで）
  function ovGoto(t){
    var i = +t.cell.getAttribute("data-i"), n = 0;
    clearInterval(t.timer);
    if (!t.up) return;
    var go = function(){
      if (++n > 50 || !t.f.contentWindow){ clearInterval(t.timer); return; }
      t.f.contentWindow.postMessage({type: "deck-goto", i: i, k: 1e9, animate: false, ack: true}, "*");
    };
    t.timer = setInterval(go, 300); go();
  }
  function ovPlace(t){
    var g = ovGrid.getBoundingClientRect(), b = t.cell.firstChild.getBoundingClientRect(), st = t.f.style;
    if (!b.width) return;
    st.left = b.left - g.left + ovGrid.scrollLeft + "px"; st.top = b.top - g.top + ovGrid.scrollTop + "px";
    st.width = b.width + "px"; st.height = b.height + "px";
  }
  window.addEventListener("message", function(e){
    var m = e.data || {};
    if (m.type !== "deck-shown") return;
    ovPool.forEach(function(t){
      if (e.source !== t.f.contentWindow || m.i !== +t.cell.getAttribute("data-i")) return;
      clearInterval(t.timer); t.f.style.visibility = "";
    });
  });
  function ovWatch(es){
    es.forEach(function(x){
      var c = x.target;
      c.ovSeen = x.isIntersecting; clearTimeout(c.ovTimer);
      if (c.ovSeen) c.ovTimer = setTimeout(function(){ ovLoad(c); }, OV_WAIT);
    });
  }
  function ovBuild(){
    if (ovCells.length) return;
    var n = pos ? pos.n : OVS.length;
    for (var i = 0; i < n; i++){
      var o = OVS[i] || {t: "", bm: ""}, name = (i + 1) + ". " + (o.t || L.slide + (i + 1)) + (o.bm ? (DECK.ja === false ? " (" : "（") + L.ovBm + o.bm + (DECK.ja === false ? ")" : "）") : "");
      var c = document.createElement("button"); c.type = "button"; c.setAttribute("data-i", i); c.setAttribute("aria-label", name);
      c.innerHTML = '<span class="pv-ov-th" aria-hidden="true"></span><span class="pv-ov-cap" aria-hidden="true"><b></b><span></span></span>';
      c.querySelector(".pv-ov-cap b").textContent = i + 1;
      c.querySelector(".pv-ov-cap span").textContent = o.t;
      if (o.bm){ var bm = document.createElement("span"); bm.className = "pv-ov-bm"; bm.textContent = L.ovBm + o.bm; c.querySelector(".pv-ov-cap").appendChild(bm); }
      c.addEventListener("mousedown", function(e){ e.preventDefault(); });
      c.addEventListener("click", (function(i){ return function(){ ovPick(i); }; })(i));
      ovGrid.appendChild(c); ovCells.push(c);
    }
    if (typeof IntersectionObserver === "function"){
      ovIO = new IntersectionObserver(ovWatch, {root: ovGrid, rootMargin: "100px 0px"});
      ovCells.forEach(function(c){ ovIO.observe(c); });
    } else ovCells.forEach(ovLoad);
    if (typeof ResizeObserver === "function") new ResizeObserver(function(){ ovPool.forEach(ovPlace); }).observe(ovGrid);
    else window.addEventListener("resize", function(){ ovPool.forEach(ovPlace); });
  }
  function ovOpen(){
    if (!ov.hidden) return;
    ovBack = document.activeElement && document.activeElement !== document.body ? document.activeElement : null;
    ov.hidden = false; ovBuild();
    var ci = pos ? pos.i : 0;
    ovCells.forEach(function(c, j){ c.classList.toggle("cur", j === ci); if (j === ci) c.setAttribute("aria-current", "page"); else c.removeAttribute("aria-current"); });
    ovSelect(ci);
  }
  function ovClose(){
    if (ov.hidden) return;
    ov.hidden = true;
    var b = ovBack; ovBack = null;
    if (b && b.isConnected && b.matches(":focus-visible")) try { b.focus({preventScroll: true}); } catch (e) {}
    else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  }
  function ovSelect(i){
    if (!ovCells.length) return;
    ovSel = Math.max(0, Math.min(ovCells.length - 1, i));
    ovCells.forEach(function(c, j){ c.classList.toggle("sel", j === ovSel); });
    ovCells[ovSel].focus({preventScroll: true});   // フォーカスも選んだ縮図へ（読み上げソフトが名前を読む）
    ovCells[ovSel].scrollIntoView({block: "nearest"});
  }
  function ovCols(){ return getComputedStyle(ovGrid).gridTemplateColumns.split(" ").length || 1; }
  function ovPick(i){ ovClose(); jumpTo(i); }
  // 本体だけを飛ばす（一覧・番号＋Enter）。今のスライドなら何もしない
  function jumpTo(i){ if (pos && i !== pos.i && i >= 0 && i < pos.n) send("jump", {i: i}); }
  DECK.presenterOverview = function(on){ if (on === undefined) on = ov.hidden; if (on) ovOpen(); else ovClose(); };
  window.addEventListener("keydown", function(e){
    if (ov.hidden) return;
    var k = e.key;
    e.preventDefault(); e.stopImmediatePropagation(); unTap();
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === "ArrowRight") ovSelect(ovSel + 1);
    else if (k === "ArrowLeft") ovSelect(ovSel - 1);
    else if (k === "ArrowDown") ovSelect(ovSel + ovCols());
    else if (k === "ArrowUp") ovSelect(ovSel - ovCols());
    else if (k === "Home") ovSelect(0);
    else if (k === "End") ovSelect(ovCells.length - 1);
    else if (k === "Enter" || k === " ") ovPick(ovSel);
    else if (k === "Escape" || k === "o") ovClose();
  }, true);
  // 番号＋Enter（本体と同じ。handoff #200）：打った番号を帯に出し、Enter で本体だけをそのスライドへ（戻る で帰れる）
  var buf = "", jb = document.getElementById("pv-jump");
  function setBuf(v){ buf = v; jb.textContent = v; }
  // 先のステップを薄く見せる（l・そのボタン）：切り替えるのは本体の画面だけ。「今の画面」はいつも薄く見せるので、
  // tools.js が「今の画面」にも送る l の命令は送らせない（窓の捕捉の段で受けて、本体にだけ送る）。キーは増やさず、l の意味も変えない
  var audPrev = DECK.mode === "lecture";
  function lectAudience(){
    try { if (opener && !opener.closed) opener.postMessage({type: "deck-tool", cmd: "key", key: "l"}, "*"); } catch (e) {}
    audPrev = !audPrev; syncTools();
  }
  window.addEventListener("keydown", function(e){
    if (e.key !== "l" || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
    var t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    e.preventDefault(); e.stopImmediatePropagation(); unTap(); lectAudience();
  }, true);
  function syncTools(){
    var m = PT && PT.mode();
    var c = PT && PT.color ? PT.color() : 0, sw = document.querySelector("#pv .pv-sw");
    if (sw) sw.hidden = !(m === "pen" || m === "vpen");
    [].forEach.call(document.querySelectorAll("#pv .pv-sw button"), function(b){ b.setAttribute("aria-pressed", +b.getAttribute("data-c") === c ? "true" : "false"); });
    [].forEach.call(document.querySelectorAll("#pv .pv-dot"), function(d){ d.style.background = PT.hex ? PT.hex[PT.colors[c]] : "var(--" + PT.colors[c] + ")"; });
    [].forEach.call(document.querySelectorAll("#pv .pv-tools [data-b]"), function(b){
      var n = b.getAttribute("data-b"), on = n === "lect" ? audPrev : n === m;   // 先のステップを薄く見せる（本体の画面）：字幕と同じ入／切
      b.classList.toggle("on", on);
      if (b.hasAttribute("aria-pressed")) b.setAttribute("aria-pressed", on ? "true" : "false");
    });
  }
  document.addEventListener("deck:ptool", syncTools);
  syncTools();
  document.getElementById("pv-reset").onclick = function(){ started = Date.now(); };
  setInterval(function(){
    var s = Math.floor((Date.now() - started) / 1000);
    document.getElementById("pv-timer").textContent = String(Math.floor(s / 60)).padStart(2, "0") + ":" + String(s % 60).padStart(2, "0");
    var d = new Date(); document.getElementById("pv-clock").textContent = d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  }, 500);
  send("hello");
};
})();
