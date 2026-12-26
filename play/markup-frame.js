// Egatari Viewer: markup inside the lesson's frame (stage 1: highlights in the book, and 暗記). Part of the page's trusted
// prefix, after play/lesson-shim.js (tools/build-play.mjs). It runs in the sandboxed frame with no more power than the lesson,
// and the page keeps the highlights (play/markup.mjs): this script only paints what the page sends and asks the page for changes.
//   - Painting: boxes in this script's own layer inside the book's scrolling box (below, "painting"). The book's text and markup
//     are never changed; the layer is one element added after the article.
//   - Anchors (egatari-spec annotations.md, Highlight record): the data-section-id of the article section ("" outside any section)
//     and a text quote {exact, prefix, suffix} of the rendered text, so a highlight survives a new font size, line spacing,
//     background or page layout, and small edits of the lesson. Ruby readings (rt, rp) and KaTeX's hidden MathML are not text here.
//   - The small window next to a selection (or a tapped highlight): three colours, and 消す on a highlight. Above it with a mouse,
//     below a selection on a touch screen (iPad's own callout is above it).
//   - 暗記: an opaque band of the colour over the text of the chosen colours; a tap reveals one highlight.
//   - Notes (handoff #107): 「メモ」 in the small window asks the page to quote the words into the note of their section (the page
//     adds or reuses the highlight). At the end of each section of the book, a 「メモ」 button opens that section's note in the page,
//     shown while the markup bar is open or when the section has a note. The notes' words never come into this frame.
// Messages (all {egaViewer: "markup-…"}; the page checks every one):
//   to the page   hello {supported, article, shown}  add {color, target}  set {id, color}  del {id}  status {missing:[id], sections:{id: title}}  esc
//                 widen {list: [{id, target}]}  (records made before the ruby rule, widened to whole ruby segments once re-attached)
//                 quote {color, target}  note {section}
//   from the page load {list, words, view}  view {view}  jump {id}  goto {target}  notes {sections: [id]}
//     view = {hidden: ["y"…], recall: bool, recallColors: ["y"…], bar: bool}
(function markupFrame() {
  "use strict";
  var parentWin = window.parent;
  var COLORS = ["y", "p", "b"], ID_RE = /^h-[0-9a-f]{1,32}$/;
  var MAXQ = 1000, CTX = 32;
  var supported = typeof Range === "function" && typeof Range.prototype.getClientRects === "function" && typeof Element.prototype.attachShadow === "function";
  function post(m) { m.egaViewer = "markup-" + m.egaViewer; try { parentWin.postMessage(m, "*"); } catch (e) { /* gone */ } }

  var S = { last: "y", noteSections: [], quotes: [], qPlaced: [], list: [], placed: {}, view: { hidden: [], recall: false, recallColors: COLORS.slice(), bar: false }, revealed: {}, words: null, article: null };

  // ---------------------------------------------------------------- the text of a part, without ruby readings or hidden MathML
  var SKIP = "rt,rp,.katex-mathml,script,style,template,noscript,[data-egatari-viewer]";
  function textOf(root) {
    var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { var p = n.parentElement; return p && p.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } });
    var nodes = [], starts = [], s = "", n;
    while ((n = w.nextNode())) { nodes.push(n); starts.push(s.length); s += n.data; }
    return { text: s, nodes: nodes, starts: starts };
  }
  // a DOM point → an offset in T (a point in a skipped node goes to the next counted text)
  function offsetOf(T, node, off) {
    for (var i = 0; i < T.nodes.length; i++) {
      var n = T.nodes[i];
      if (n === node) return T.starts[i] + Math.min(off, n.data.length);
      var pos = node.compareDocumentPosition ? node.compareDocumentPosition(n) : 0;
      if (node.nodeType === 1 && node.childNodes[off] && (node.childNodes[off] === n || node.childNodes[off].contains(n))) return T.starts[i];
      if (pos & Node.DOCUMENT_POSITION_FOLLOWING && !(pos & Node.DOCUMENT_POSITION_CONTAINED_BY)) return T.starts[i];
    }
    return T.text.length;
  }
  function rangeAt(T, a, b) {
    var r = document.createRange(), sa = null, sb = null;
    for (var i = 0; i < T.nodes.length; i++) {
      var st = T.starts[i], en = st + T.nodes[i].data.length;
      if (!sa && a < en) sa = [T.nodes[i], a - st];
      if (b <= en && b > st) { sb = [T.nodes[i], b - st]; break; }
    }
    if (!sa || !sb) return null;
    r.setStart(sa[0], sa[1]); r.setEnd(sb[0], sb[1]);
    return r;
  }
  function sectionOf(node) { var e = node.nodeType === 1 ? node : node.parentElement, s = e && e.closest("section[data-section-id]"); return s && S.article.contains(s) ? s : null; }
  function sectionEl(id) { if (!id) return null; var all = S.article.querySelectorAll("section[data-section-id]"); for (var i = 0; i < all.length; i++) if (all[i].getAttribute("data-section-id") === id) return all[i]; return null; }

  // ---------------------------------------------------------------- ruby: a segment (a run of base text and the rt after it) is one unit
  // (annotations.md, Highlight record, "Ruby."): a quote never starts or ends inside a segment's base text. Group ruby (one reading
  // over a word) is one segment; mono ruby (a reading per character, in one <ruby> or one each) is one segment per character
  function rtAfter(rb, node) { var rts = rb.querySelectorAll("rt"); for (var i = 0; i < rts.length; i++) if (node.compareDocumentPosition(rts[i]) & Node.DOCUMENT_POSITION_FOLLOWING) return rts[i]; return null; }
  function rubyOf(node) { var p = node.parentElement, rb = p && p.closest("ruby"); return rb && !p.closest("rt,rp") ? rb : null; }
  function nodeAt(T, off) { var lo = 0, hi = T.nodes.length - 1; while (lo < hi) { var mid = (lo + hi + 1) >> 1; if (T.starts[mid] <= off) lo = mid; else hi = mid - 1; } return lo; }
  // the segment of T.nodes[i], as offsets [a, b) in T; null outside ruby
  function segAt(T, i) {
    var n = T.nodes[i], rb = n && rubyOf(n);
    if (!rb) return null;
    var key = rtAfter(rb, n), same = function (j) { var m = T.nodes[j]; return m && rb.contains(m) && rubyOf(m) === rb && rtAfter(rb, m) === key; };
    var j = i, k = i;
    while (j > 0 && same(j - 1)) j--;
    while (k < T.nodes.length - 1 && same(k + 1)) k++;
    return { a: T.starts[j], b: T.starts[k] + T.nodes[k].data.length };
  }
  function widen(T, s, e) {
    if (!T.nodes.length || e <= s) return [s, e];
    var g = segAt(T, nodeAt(T, s)); if (g && g.a < s && s < g.b) s = g.a;
    g = segAt(T, nodeAt(T, e - 1)); if (g && g.a < e && e < g.b) e = g.b;
    return [s, e];
  }
  // ---------------------------------------------------------------- a selection → a target
  function targetOf(range) {
    var a = S.article;
    if (!a || !a.contains(range.commonAncestorContainer)) return null;   // (a slide: slideTargetOf)
    var sec = sectionOf(range.startContainer), secEnd = sectionOf(range.endContainer);
    var root = sec && sec === secEnd ? sec : a, id = root === a ? "" : sec.getAttribute("data-section-id");
    var T = textOf(root), s = offsetOf(T, range.startContainer, range.startOffset), e = offsetOf(T, range.endContainer, range.endOffset);
    while (s < e && /\s/.test(T.text.charAt(s))) s++;
    while (e > s && /\s/.test(T.text.charAt(e - 1))) e--;
    var w = widen(T, s, e); s = w[0]; e = w[1];
    if (e <= s || e - s > MAXQ) return null;
    return { section: id, quote: { exact: T.text.slice(s, e), prefix: T.text.slice(Math.max(0, s - CTX), s), suffix: T.text.slice(e, e + CTX) } };
  }
  // ---------------------------------------------------------------- a target → a range (annotations.md: section, prefix/suffix, whole article)
  function common(a, b, fromEnd) { var n = 0, l = Math.min(a.length, b.length); while (n < l && (fromEnd ? a.charAt(a.length - 1 - n) === b.charAt(b.length - 1 - n) : a.charAt(n) === b.charAt(n))) n++; return n; }
  function findIn(root, q) {
    if (!root) return null;
    var T = textOf(root), best = -1, score = -1, i = T.text.indexOf(q.exact);
    while (i >= 0) {
      var sc = common(T.text.slice(Math.max(0, i - CTX), i), q.prefix || "", true) + common(T.text.slice(i + q.exact.length, i + q.exact.length + CTX), q.suffix || "", false);
      if (sc > score) { score = sc; best = i; }
      i = T.text.indexOf(q.exact, i + 1);
    }
    if (best < 0) return null;
    var w = widen(T, best, best + q.exact.length);   // a record made before the ruby rule may end inside a segment
    return rangeAt(T, w[0], w[1]);
  }
  function anchor(h) { return findIn(sectionEl(h.target.section), h.target.quote) || findIn(S.article, h.target.quote); }

  // ---------------------------------------------------------------- painting: this script's own layer inside the book's scrolling box
  // Highlights are boxes in a layer (a shadow tree, so the lesson's styles cannot reach it) placed in the book's scrolling box
  // (.dx-body, position: relative), so they scroll with the text with no delay. They are blended with the text (multiply on a light
  // page, screen on black), so the text reads as under a marker, and they let taps and selections through.
  // Not the CSS Custom Highlight API: Safari (iPad) never paints it on ruby bases, and leaves old paint on screen after a highlight is
  // deleted or recoloured until something else repaints.
  // 暗記: an opaque band of the highlight's colour over the text (also covering ruby and emphasis marks (傍点)); a tap on it reveals
  // that highlight. Each hidden highlight also has a button for the keyboard (Tab in reading order, after the book's own links;
  // Enter or Space reveals; the focus ring is on its first line), and the browser scrolls a focused one into view.
  var hidden = function (c) { return S.view.hidden.indexOf(c) >= 0; };
  var masked = function (h) { return S.view.recall && S.view.recallColors.indexOf(h.color) >= 0 && !S.revealed[h.id]; };
  var BAND = { white: { y: "#fff066", p: "#ff9eb0", b: "#79b8ff" }, sepia: { y: "#f5e04a", p: "#f797a8", b: "#70aae6" }, black: { y: "#7d6800", p: "#a5304a", b: "#1f4f94" } };
  var LAYER_CSS = "@media print{:host{display:none!important}}" +   // stage 1 prints the book as it is; export (stage 2) draws highlights on purpose
    ".u{position:absolute;pointer-events:none;height:0;border-bottom:2px dotted #6a4fd6}.u.dk{border-bottom-color:#b8a8ff}" +
    ".h{position:absolute;pointer-events:none;border-radius:2px}.h.mul{mix-blend-mode:multiply}.h.scr{mix-blend-mode:screen}" +
    ".m{position:absolute;border-radius:2px;cursor:pointer;-webkit-tap-highlight-color:transparent;pointer-events:auto}" +
    ".fl div{position:absolute;border-radius:3px;pointer-events:none;outline:3px solid #2c63d4;animation:fl 1.2s ease-out forwards}@keyframes fl{0%{opacity:1}70%{opacity:1}100%{opacity:0}}" +
    ".k{all:unset;position:absolute;z-index:1;cursor:pointer;border-radius:2px;pointer-events:auto;-webkit-tap-highlight-color:transparent}.k:focus-visible{outline:3px solid #2c63d4;outline-offset:2px;box-shadow:0 0 0 5px #fff}";
  var L = { host: null, root: null, paint: null, mk: null };
  function layer() {
    var a = S.article, sc = a && (a.closest(".dx-body") || a.parentElement);
    if (!sc) return null;
    if (!L.host) {
      L.host = document.createElement("div");
      L.host.setAttribute("data-egatari-viewer", "layer");
      L.host.setAttribute("aria-hidden", "false");
      // no z-index, opacity, transform or isolation here: any of them makes the layer its own stacking context, and then the
      // blended boxes mix with nothing instead of the text under them (Safari on an iPad then showed solid colour over the text).
      // Positioned and after the article, the layer still paints over the text
      L.host.style.cssText = "position:absolute;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;margin:0;padding:0;border:0;isolation:auto";
      L.root = L.host.attachShadow({ mode: "open" });
      var st = document.createElement("style"); st.textContent = LAYER_CSS;
      L.paint = document.createElement("div"); L.paint.setAttribute("aria-hidden", "true");
      L.mk = document.createElement("div"); L.mk.className = "mk";
      L.root.appendChild(st); L.root.appendChild(L.paint); L.root.appendChild(L.mk);
      L.root.addEventListener("click", function (e) {
        var m = e.target.closest ? e.target.closest(".k,.g") : null;
        if (!m || !e.isTrusted) return;
        e.preventDefault(); e.stopPropagation();
        reveal(m.getAttribute("data-id"));
      });
    }
    if (L.host.parentNode !== sc) sc.appendChild(L.host);
    return L;
  }
  // emphasis marks (傍点) are drawn outside the text's box: above it, or to its right in vertical writing. How far a band must reach
  function emphasisOf(r) {
    var top = r.commonAncestorContainer.nodeType === 1 ? r.commonAncestorContainer : r.commonAncestorContainer.parentElement, list = [top].concat(Array.prototype.slice.call(top.querySelectorAll("*")));
    for (var i = 0; i < list.length; i++) {
      var e = list[i];
      if (e !== top && !r.intersectsNode(e)) continue;
      var c = getComputedStyle(e), st = c.textEmphasisStyle || c.webkitTextEmphasisStyle || "none";
      if (st && st !== "none") return { size: parseFloat(c.fontSize) * 0.6, vertical: /^vertical/.test(c.writingMode) };
    }
    return null;
  }
  // The boxes of a part [a, b) of a text node in a figure. WebKit gives a wrong height for a part of an SVG text node (up to 295 px off,
  // handoff #212: the owner's iPad); its width there is right, and so is the box of the whole node. So the height is the whole node's.
  // Turned or vertical text has no such "height": its box is made of its characters' own boxes, when they can be counted
  function figureRects(n, a, b) {
    var x = document.createRange(); x.setStart(n, a); x.setEnd(n, b);
    var rs = x.getClientRects(), t = n.parentElement.closest("svg text");
    if (!t || (a === 0 && b === n.data.length)) return rs;
    x.selectNodeContents(n);
    var all = x.getClientRects(), m = null;
    try { m = t.getScreenCTM(); } catch (e) { /* not drawn */ }
    if (m && Math.abs(m.b) + Math.abs(m.c) < 0.001 && !/^(vertical|tb)/.test(getComputedStyle(t).writingMode)) {
      return rs.length === 1 && all.length === 1 ? [{ left: rs[0].left, right: rs[0].right, top: all[0].top, bottom: all[0].bottom, width: rs[0].width, height: all[0].height }] : rs;
    }
    if (!m || t.getNumberOfChars() !== t.textContent.length) return all;
    var off = 0, w = document.createTreeWalker(t, NodeFilter.SHOW_TEXT), y, B = null;
    while ((y = w.nextNode()) && y !== n) off += y.data.length;
    for (var i = off + a; i < off + b; i++) {
      var e = t.getExtentOfChar(i);
      [[e.x, e.y], [e.x + e.width, e.y], [e.x, e.y + e.height], [e.x + e.width, e.y + e.height]].forEach(function (c) {
        var X = m.a * c[0] + m.c * c[1] + m.e, Y = m.b * c[0] + m.d * c[1] + m.f;
        B = B ? [Math.min(B[0], X), Math.min(B[1], Y), Math.max(B[2], X), Math.max(B[3], Y)] : [X, Y, X, Y];
      });
    }
    return B ? [{ left: B[0], top: B[1], right: B[2], bottom: B[3], width: B[2] - B[0], height: B[3] - B[1] }] : all;
  }
  var inFigure = function (n) { var e = n && (n.nodeType === 1 ? n : n.parentElement); return e ? e.closest("svg text") : null; };
  // where a range is, for the window next to a selection: its own boxes, or the corrected ones when it starts or ends in a figure
  function rangeRects(r) {
    if (!inFigure(r.startContainer) && !inFigure(r.endContainer)) return r.getClientRects();
    var was = inSlide; inSlide = !!(SL.el && SL.el.contains(r.commonAncestorContainer));
    try { var rs = textRects(r); return rs.length ? rs : r.getClientRects(); } finally { inSlide = was; }
  }
  // The boxes of the text in a range, line by line. Not Range.getClientRects() alone: it also returns the box of every element the
  // range wholly contains (an <em>, a ruby), which would paint those parts twice. Text in the hidden MathML is left out
  function textRects(r) {
    var out = [], root = r.commonAncestorContainer, rubies = [], rubyBlocks = [], blocks = new Map();
    // the block a piece of text stands in (a paragraph, a table cell, a list item; in a figure, its <text>): only pieces of one block
    // can be one line (handoff #212: two cells of a row became one box over the gap between them). Inline math starts from its .katex:
    // KaTeX lays out sub- and superscripts in block and table boxes of its own
    var blockOf = function (p) {
      if (blocks.has(p)) return blocks.get(p);
      var b = p.closest("svg text");
      if (!b) { b = p.closest(".katex") || p; while (b.parentElement && b !== document.body && /^(inline|ruby|contents)/.test(getComputedStyle(b).display)) b = b.parentElement; }
      blocks.set(p, b);
      return b;
    };
    // each piece is tagged with its display equation (if any), so that a whole equation becomes one box below
    var push = function (n, a, b) {
      var p = n.parentElement;
      if (inSlide && !seen(p)) return;   // a step not shown yet: its text is there, but not on screen
      var rs = figureRects(n, a, b);
      var g = p && (p.closest(".egatari-math") || p.closest(".katex-display")), rb = rubyOf(n), rt = rb ? rtAfter(rb, n) : null;
      var bl = blockOf(p);
      if (rt && rubies.indexOf(rt) < 0) { rubies.push(rt); rubyBlocks.push(bl); }
      for (var i = 0; i < rs.length; i++) if (rs[i].width >= 0.5 && rs[i].height >= 0.5) out.push({ q: rs[i], g: g, rt: rt, bl: bl });
    };
    if (root.nodeType === 3) push(root, r.startOffset, r.endOffset);
    else {
      // from the range's first text node to its last only (walking the whole section for each highlight is slow at 2000)
      var w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n = r.startContainer;
      if (n.nodeType !== 3) { var c = n.childNodes[r.startOffset]; w.currentNode = c || n; n = c && c.nodeType === 3 ? c : w.nextNode(); }
      else w.currentNode = n;
      var endNode = r.endContainer.nodeType === 3 ? r.endContainer : null;
      for (; n; n = w.nextNode()) {
        if (!endNode && !r.intersectsNode(n)) break;
        var p = n.parentElement;
        if (!(p && p.closest(".katex-mathml,rp"))) {
          var a = n === r.startContainer ? r.startOffset : 0, b = n === r.endContainer ? r.endOffset : n.data.length;
          if (b > a && n.data.slice(a, b).trim()) push(n, a, b);
        }
        if (n === endNode) break;
      }
    }
    // a highlighted ruby base takes its reading with it: 暗記 must hide the furigana too, or it gives the answer away
    rubies.forEach(function (rt, j) { var rs = rt.getClientRects(); for (var i = 0; i < rs.length; i++) if (rs[i].width >= 0.5) out.push({ q: rs[i], g: null, rt: rt, bl: rubyBlocks[j] }); });
    return mergeRects(out);
  }
  // One box per display equation, and one per line of a block elsewhere (pieces of the same block whose spans across the line overlap: text, inline math with
  // its sub- and superscripts, a ruby base with its reading), so neither the colour nor a 暗記 band is jagged
  function mergeRects(list) {
    var v = vertical(), groups = [], lines = [], blockAt = [], rtsOf = [];   // blockAt[k]: the block line k is in. rtsOf[k]: the ruby readings in line k (a base and its reading are one line)
    var U = function (a, q) { return a ? { left: Math.min(a.left, q.left), top: Math.min(a.top, q.top), right: Math.max(a.right, q.right), bottom: Math.max(a.bottom, q.bottom) } : { left: q.left, top: q.top, right: q.right, bottom: q.bottom }; };
    list.forEach(function (it) {
      if (it.g) { for (var i = 0; i < groups.length; i++) if (groups[i].g === it.g) { groups[i].b = U(groups[i].b, it.q); return; } groups.push({ g: it.g, b: U(null, it.q) }); return; }
      var q = it.q, a0 = v ? q.left : q.top, a1 = v ? q.right : q.bottom;
      for (var k = 0; k < lines.length; k++) { var L0 = v ? lines[k].left : lines[k].top, L1 = v ? lines[k].right : lines[k].bottom; if ((blockAt[k] === it.bl && a0 < L1 - 1 && a1 > L0 + 1) || (it.rt && rtsOf[k].indexOf(it.rt) >= 0)) { lines[k] = U(lines[k], q); if (it.rt && rtsOf[k].indexOf(it.rt) < 0) rtsOf[k].push(it.rt); return; } }
      lines.push(U(null, q)); blockAt.push(it.bl); rtsOf.push(it.rt ? [it.rt] : []);
    });
    // a line can grow into the next one through a tall piece: merge again until nothing overlaps
    for (var again = true; again;) {
      again = false;
      for (var x = 0; x < lines.length && !again; x++) for (var y = x + 1; y < lines.length && !again; y++) {
        var A = lines[x], B = lines[y], o = blockAt[x] === blockAt[y] && (v ? (A.left < B.right - 1 && A.right > B.left + 1) : (A.top < B.bottom - 1 && A.bottom > B.top + 1));
        var joined = rtsOf[y].some(function (rt) { return rtsOf[x].indexOf(rt) >= 0; });
        if (o || joined) { lines[x] = U(A, B); lines.splice(y, 1); blockAt.splice(y, 1); rtsOf[x] = rtsOf[x].concat(rtsOf.splice(y, 1)[0]); again = true; }
      }
    }
    return lines.concat(groups.map(function (g) { return g.b; })).map(function (b) { return { left: b.left, top: b.top, right: b.right, bottom: b.bottom, width: b.right - b.left, height: b.bottom - b.top }; });
  }
  var MK = {};
  function inOrder(a, b) { try { return S.placed[a].compareBoundaryPoints(Range.START_TO_START, S.placed[b]); } catch (e) { return 0; } }
  function bgName() { var pane = document.getElementById("deck-text"), v = pane && pane.getAttribute("data-dx-bg"); return v === "sepia" || v === "black" ? v : "white"; }
  // Only the highlights near the screen are drawn: the visible part of the book and half a screen before and after it. Ranges in
  // document order are in reading order on the page, so the first one in that window is found by halving (a few rects), and
  // drawing stops at the first one past it. Scrolling past half of that margin draws again (no scroll redraw otherwise: the
  // layer scrolls with the text). At the 2000 cap a full redraw was 130–160 ms in WebKit; this keeps it to what is on screen.
  var ORDER = [], WIN = null;
  function scrollerOf() { return S.article && (S.article.closest(".dx-body") || null); }
  function vertical() { if (inSlide) return false; try { return /^vertical/.test(getComputedStyle(S.article).writingMode); } catch (e) { return false; } }
  var inSlide = false;   // while the slide's boxes are measured: its text is horizontal whatever the book does
  function nearIds(filter) {
    var sc = scrollerOf(), v = vertical(), vr = sc ? sc.getBoundingClientRect() : { top: 0, bottom: innerHeight, left: 0, right: innerWidth, width: innerWidth, height: innerHeight };
    var m = (v ? vr.width : vr.height) * 0.5;   // half a screen before and after
    // positions along the reading direction: down the page, or leftward in vertical writing
    var lo = v ? -(vr.right + m) : vr.top - m, hi = v ? -(vr.left - m) : vr.bottom + m;
    var list = ORDER.filter(function (id) { return S.placed[id] && filter(id); });
    var pos = function (id) { var R = S.placed[id], fig = inFigure(R.startContainer), b = (fig || R).getBoundingClientRect(); return { a: v ? -b.right : b.top, z: v ? -b.left : b.bottom, empty: !b.width && !b.height }; };
    var a = 0, z = list.length;
    while (a < z) { var mid = (a + z) >> 1, q = pos(list[mid]); if (q.z < lo) a = mid + 1; else z = mid; }
    var out = [];
    for (var k = a; k < list.length; k++) { var q2 = pos(list[k]); if (q2.a > hi && !q2.empty) break; out.push(list[k]); }
    WIN = sc ? { at: v ? sc.scrollLeft : sc.scrollTop, margin: m, v: v } : null;
    return out;
  }
  // One place to draw in: the book (a layer in its scrolling box, the highlights near the screen) or the slide on screen (a fixed
  // layer over the page, every highlight of that slide). ctx = {Y: layer, P: placed ranges, ids(filter), o: the layer's origin, bg, MK}
  function paint() {
    var Y = S.article ? layer() : null;
    if (Y) paintIn({ Y: Y, P: S.placed, Q: S.qPlaced, ids: nearIds, o: L.host.getBoundingClientRect(), bg: bgName(), MK: MK });
    paintSlide();
  }
  function paintIn(ctx) {
    var Y = ctx.Y, P = ctx.P;
    var t0 = performance.now();
    var o = ctx.o, bg = ctx.bg, blend = bg === "black" ? "scr" : "mul";
    var box = function (q, grow) { grow = grow || {}; return "left:" + (q.left - o.left) + "px;top:" + (q.top - o.top - (grow.up || 0)) + "px;width:" + (q.width + (grow.right || 0)) + "px;height:" + (q.height + (grow.up || 0)) + "px;"; };
    var byId = {}; S.list.forEach(function (h) { byId[h.id] = h; });
    var near = ctx.ids(function (id) { return byId[id] && !hidden(byId[id].color); });   // ORDER can be one list behind until placeAll
    // the highlights shown (not hidden by a filter, not under a 暗記 band): all reads first, then one write
    var shown = [];
    near.forEach(function (id) { var h = byId[id]; if (!masked(h)) shown.push([h, textRects(P[id])]); });
    var html = "";
    for (var k = 0; k < shown.length; k++) {
      var h = shown[k][0], rs = shown[k][1];
      for (var i = 0; i < rs.length; i++) html += '<div class="h ' + blend + '" data-id="' + h.id + '" data-c="' + h.color + '" style="' + box(rs[i]) + "background:" + BAND[bg][h.color] + '"></div>';
    }
    // quoted words (handoff #107, ア): a dotted underline, always shown (暗記 hides highlights only)
    var Q = ctx.Q || [];
    for (var qi = 0; qi < Q.length; qi++) {
      var qr = textRects(Q[qi]);
      for (var qj = 0; qj < qr.length; qj++) { var u = qr[qj]; html += '<div class="u' + (bg === "black" ? " dk" : "") + '" style="left:' + (u.left - o.left) + "px;top:" + (u.bottom - o.top - 1) + "px;width:" + u.width + 'px"></div>'; }
    }
    Y.paint.innerHTML = html;   // ids are checked on arrival (ID_RE), colours are y/p/b and the numbers are made here
    // 暗記: bands and buttons for the hidden highlights near the screen, kept between redraws so the keyboard's focus stays.
    // Tab moves through them in reading order; focusing the last one scrolls it into view, which draws the next ones
    var ids = S.view.recall ? near.filter(function (id) { return masked(byId[id]); }) : [];
    var keep = {}, focusedGone = false, act = Y.root.activeElement;
    ids.forEach(function (id) { keep[id] = true; });
    Object.keys(ctx.MK).forEach(function (id) { if (keep[id]) return; if (act === ctx.MK[id].btn) focusedGone = true; ctx.MK[id].btn.remove(); ctx.MK[id].bands.remove(); delete ctx.MK[id]; });
    ids.forEach(function (id, n) {
      var h = byId[id], r = P[id], e = ctx.MK[id];
      if (!e) {
        e = ctx.MK[id] = { btn: document.createElement("button"), bands: document.createElement("div") };
        e.btn.type = "button"; e.btn.className = "k"; e.btn.setAttribute("data-id", id);
        e.bands.className = "g"; e.bands.setAttribute("aria-hidden", "true"); e.bands.setAttribute("data-id", id);
      }
      e.btn.setAttribute("aria-label", (words().reveal || {})[h.color] || "");
      e.bands.textContent = ""; e.bands.setAttribute("data-c", h.color);
      var rs = textRects(r), em = emphasisOf(r), grow = { up: em && !em.vertical ? em.size + 2 : 2, right: em && em.vertical ? em.size : 0 }, first = null;
      for (var i = 0; i < rs.length; i++) {
        var q = rs[i];
        var d = document.createElement("div"); d.className = "m";
        d.style.cssText = box(q, grow) + "height:" + (q.height + grow.up + 2) + "px;background:" + BAND[bg][h.color];
        e.bands.appendChild(d);
        // the button (and its focus ring) covers every piece on the first line (text across inline math or an element is in pieces)
        if (!first) first = [q.left, q.top - grow.up, q.right + grow.right, q.bottom + 2];
        else if (Math.abs(q.top - grow.up - first[1]) < 6) first = [Math.min(first[0], q.left), Math.min(first[1], q.top - grow.up), Math.max(first[2], q.right + grow.right), Math.max(first[3], q.bottom + 2)];
      }
      e.btn.style.cssText = first ? "left:" + (first[0] - o.left) + "px;top:" + (first[1] - o.top) + "px;width:" + (first[2] - first[0]) + "px;height:" + (first[3] - first[1]) + "px" : "left:0;top:0;width:1px;height:1px;opacity:0";
      // reading order: move only what is out of place (moving the focused button would drop the focus)
      var at = Y.mk.children[2 * n];
      if (at !== e.btn) Y.mk.insertBefore(e.btn, at || null);
      if (e.btn.nextSibling !== e.bands) Y.mk.insertBefore(e.bands, e.btn.nextSibling);
    });
    if (focusedGone) { var next = revealNext; revealNext = null; if (next && ctx.MK[next]) ctx.MK[next].btn.focus(); else if (ids.length) ctx.MK[ids[0]].btn.focus(); }
    Y.host.setAttribute("data-ms", String(Math.round((performance.now() - t0) * 10) / 10));   // the last redraw's time (docs/viewer.md, measured)
  }
  var revealNext = null;
  function reveal(id) {
    var onSlide = !!SL.MK[id], mk = onSlide ? SL.MK : MK, root = onSlide ? SL.root : L.root, P = onSlide ? SL.placed : S.placed;
    var ids = Object.keys(mk).sort(function (a, b) { try { return P[a].compareBoundaryPoints(Range.START_TO_START, P[b]); } catch (e) { return 0; } }), i = ids.indexOf(id);
    revealNext = root && root.activeElement === (mk[id] && mk[id].btn) ? ids[i + 1] || null : null;
    S.revealed[id] = true; paint();
  }
  // Enter and Space on a band's button: taken here, before the lesson's player (this script runs first, so its listener does too),
  // which would otherwise take Space for the next step
  window.addEventListener("keydown", function (e) {
    if ((e.key !== "Enter" && e.key !== " ") || !L.root) return;
    var t = e.composedPath ? e.composedPath()[0] : null;
    if (!t || !t.classList || !t.classList.contains("k") || (t.getRootNode() !== L.root && t.getRootNode() !== SL.root)) return;
    e.preventDefault(); e.stopImmediatePropagation();
    if (!e.repeat) reveal(t.getAttribute("data-id"));
  }, true);
  // the text moves without the DOM changing (font size, line spacing, width, rotation): paint again on the next frame
  var queued = false;
  function queuePaint() { if (queued || (!S.article && !SL.el)) return; queued = true; requestAnimationFrame(function () { queued = false; paint(); }); }
  var ro = typeof ResizeObserver === "function" ? new ResizeObserver(queuePaint) : null;
  // the text can also move when fonts, images or math finish loading late, or a <details> in the book opens or closes
  if (document.fonts) { try { document.fonts.ready.then(queuePaint); document.fonts.addEventListener("loadingdone", queuePaint); } catch (e) { /* old browser */ } }
  document.addEventListener("load", function (e) { if (S.article && e.target && e.target.nodeType === 1 && S.article.contains(e.target)) queuePaint(); }, true);
  document.addEventListener("toggle", function (e) { if (S.article && e.target && S.article.contains(e.target)) queuePaint(); }, true);
  function placeAll() {
    S.placed = {};
    var missing = [];
    var widened = [];
    if (S.article) S.list.forEach(function (h) {
      if (h.target.slide != null) return;   // a slide's highlight: placed only on its slide (placeSlide)
      var r = anchor(h);
      if (!r) { missing.push(h.id); return; }
      S.placed[h.id] = r;
      // widened over a ruby segment: give the page the widened target to keep (once: the new quote no longer ends inside a segment)
      var q = h.target.quote, t = r.toString() !== q.exact ? targetOf(r) : null;
      if (t && t.quote.exact !== q.exact && t.quote.exact.indexOf(q.exact) >= 0 && widened.length < 2000) widened.push({ id: h.id, target: t });
    });
    ORDER = Object.keys(S.placed).sort(inOrder);
    S.qPlaced = [];
    if (S.article) S.quotes.forEach(function (t) { if (t.section == null) return; var r = anchor({ target: t }); if (r) S.qPlaced.push(r); });
    placeSlide();
    paint();
    var sections = {};
    if (S.article) Array.prototype.forEach.call(S.article.querySelectorAll("section[data-section-id]"), function (s) { var hd = s.querySelector("h2,h3"); sections[s.getAttribute("data-section-id")] = hd ? textOf(hd).text.trim().slice(0, 200) : ""; });
    S.bookMissing = missing; S.sections = sections;
    postStatus();
    noteButtons();
    if (widened.length) post({ egaViewer: "widen", list: widened });
  }
  // missing: in the book, and on each slide seen so far (a slide not seen yet is not reported)
  function postStatus() {
    var ids = {}, missing = (S.bookMissing || []).slice();
    S.list.forEach(function (h) { ids[h.id] = true; });
    Object.keys(SL.missing).forEach(function (k) { SL.missing[k].forEach(function (id) { if (ids[id] && missing.indexOf(id) < 0) missing.push(id); }); });
    post({ egaViewer: "status", missing: missing.slice(0, 2000), sections: S.sections || {} });
  }
  var stale = function () { for (var id in S.placed) { var r = S.placed[id]; if (!r.startContainer.isConnected || !r.endContainer.isConnected || r.collapsed) return true; } return false; };

  // ---------------------------------------------------------------- the slide on screen (handoff #107: highlights, 暗記 and quotes on a slide's text)
  // A slide's text is anchored like the book's ({slide: its key, quote}), and only the slide on screen is placed. Its highlights are
  // drawn in a layer fixed over the page (the stage is scaled to the screen, so boxes are measured where the text is now), again when
  // a step appears, the stage resizes or an animation ends. Text of a step not shown yet is not painted (seen()).
  var SL = { qPlaced: [], el: null, key: "", host: null, root: null, paint: null, mk: null, placed: {}, MK: {}, missing: {} };
  function activeSlide() { return document.querySelector("#stage > .slide.active"); }
  function keyOf(el) { var k = el && (el._key || el.getAttribute("data-key") || el.id); if (k) return String(k).slice(0, 200); var all = document.querySelectorAll("#stage > .slide"); return el ? "s" + (Array.prototype.indexOf.call(all, el) + 1) : ""; }
  function seen(e) {
    for (; e && e !== SL.el && e.nodeType === 1; e = e.parentElement) {
      var c = getComputedStyle(e);
      if (c.visibility === "hidden" || c.display === "none" || parseFloat(c.opacity) < 0.05) return false;
    }
    return true;
  }
  // Two fixed layers: a fixed element is its own stacking context, so the colour boxes mix with nothing inside it; the layer of the
  // colours is blended as a whole with the slide under it (multiply, or screen on a dark slide), and the 暗記 bands and their buttons
  // (opaque, they hide the words) are in a second layer above it
  function slideLayer() {
    if (!SL.host) {
      var mkHost = function (name, z) {
        var h = document.createElement("div"); h.setAttribute("data-egatari-viewer", name);
        h.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;margin:0;padding:0;border:0;z-index:" + z;
        var r = h.attachShadow({ mode: "open" }), st = document.createElement("style"); st.textContent = LAYER_CSS; r.appendChild(st);
        return [h, r];
      };
      var a = mkHost("slide-layer", 2147483645), b = mkHost("slide-bands", 2147483646);
      SL.host = a[0]; SL.host2 = b[0]; SL.root = b[1];
      SL.paint = document.createElement("div"); SL.paint.setAttribute("aria-hidden", "true");
      SL.mk = document.createElement("div"); SL.mk.className = "mk";
      a[1].appendChild(SL.paint); SL.root.appendChild(SL.mk);
      SL.root.addEventListener("click", function (e) {
        var m = e.target.closest ? e.target.closest(".k,.g") : null;
        if (!m || !e.isTrusted) return;
        e.preventDefault(); e.stopPropagation();
        reveal(m.getAttribute("data-id"));
      });
    }
    if (!SL.host.isConnected) document.documentElement.appendChild(SL.host);
    if (!SL.host2.isConnected) document.documentElement.appendChild(SL.host2);
    return SL;
  }
  // light or dark under the text: the slide's own background (or the page's)
  function slideBg() {
    var e = SL.el, m = null;
    for (; e && !m; e = e.parentElement) { var c = getComputedStyle(e).backgroundColor, x = /rgba?\(([^)]+)\)/.exec(c); if (x) { var v = x[1].split(",").map(Number); if (v.length < 4 || v[3] > 0.5) m = v; } }
    if (!m) return "white";
    var l = m.slice(0, 3).map(function (v) { v /= 255; return v <= 0.04045 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * l[0] + 0.7152 * l[1] + 0.0722 * l[2] < 0.25 ? "black" : "white";
  }
  function placeSlide() {
    var el = activeSlide();
    SL.el = el; SL.key = el ? keyOf(el) : ""; SL.placed = {};
    if (!el) { if (SL.host) { SL.paint.innerHTML = ""; } return; }
    var miss = [];
    S.list.forEach(function (h) {
      if (h.target.slide !== SL.key) return;
      var r = findIn(el, h.target.quote);
      if (r) SL.placed[h.id] = r; else miss.push(h.id);
    });
    SL.missing[SL.key] = miss;
    SL.qPlaced = [];
    S.quotes.forEach(function (t) { if (t.slide !== SL.key) return; var r = findIn(el, t.quote); if (r) SL.qPlaced.push(r); });
  }
  // the slide is on screen: not under the player's book view (the stage stays in the document, hidden), not of no size
  function slideShown() {
    if (!SL.el || document.documentElement.getAttribute("data-deck-layout") === "book") return false;
    var r = SL.el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false;
    return typeof SL.el.checkVisibility === "function" ? SL.el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) : true;
  }
  function paintSlide() {
    if (!SL.el || !slideShown()) { if (SL.host) { SL.paint.innerHTML = ""; Object.keys(SL.MK).forEach(function (id) { SL.MK[id].btn.remove(); SL.MK[id].bands.remove(); delete SL.MK[id]; }); } return; }
    var Y = slideLayer(), ids = Object.keys(SL.placed).sort(function (a, b) { try { return SL.placed[a].compareBoundaryPoints(Range.START_TO_START, SL.placed[b]); } catch (e) { return 0; } });
    var bg = slideBg();
    Y.host.style.mixBlendMode = bg === "black" ? "screen" : "multiply";
    inSlide = true;
    try { paintIn({ Y: Y, P: SL.placed, Q: SL.qPlaced, ids: function (f) { return ids.filter(f); }, o: { left: 0, top: 0 }, bg: bg, MK: SL.MK }); }
    finally { inSlide = false; }
  }
  // a range in the slide on screen → {slide, quote}
  function slideTargetOf(range) {
    var el = activeSlide();
    if (!el || !el.contains(range.commonAncestorContainer)) return null;
    var T = textOf(el), s = offsetOf(T, range.startContainer, range.startOffset), e = offsetOf(T, range.endContainer, range.endOffset);
    while (s < e && /\s/.test(T.text.charAt(s))) s++;
    while (e > s && /\s/.test(T.text.charAt(e - 1))) e--;
    var w = widen(T, s, e); s = w[0]; e = w[1];
    if (e <= s || e - s > MAXQ) return null;
    return { slide: keyOf(el), quote: { exact: T.text.slice(s, e), prefix: T.text.slice(Math.max(0, s - CTX), s), suffix: T.text.slice(e, e + CTX) } };
  }

  // ---------------------------------------------------------------- going to a place: scrolled to the middle, and the words flash once
  function goTo(r) {
    var el = r.startContainer.nodeType === 1 ? r.startContainer : r.startContainer.parentElement;
    try { el.scrollIntoView({ block: "center" }); } catch (x) { el.scrollIntoView(); }
    setTimeout(function () { flash(r); }, 250);
  }
  function flash(r) {
    var Y = S.article ? layer() : null;
    if (!Y) return;
    var o = L.host.getBoundingClientRect(), f = document.createElement("div"), rs = textRects(r);
    f.className = "fl"; f.setAttribute("aria-hidden", "true");
    for (var i = 0; i < rs.length; i++) { var d = document.createElement("div"); d.style.cssText = "left:" + (rs[i].left - o.left - 2) + "px;top:" + (rs[i].top - o.top - 2) + "px;width:" + (rs[i].width + 4) + "px;height:" + (rs[i].height + 4) + "px"; f.appendChild(d); }
    L.root.appendChild(f);
    setTimeout(function () { f.remove(); }, 1300);
  }

  function flashSlide(r) {
    var Y = slideLayer(), f = document.createElement("div");
    inSlide = true; var rs = textRects(r); inSlide = false;
    f.className = "fl"; f.setAttribute("aria-hidden", "true");
    for (var i = 0; i < rs.length; i++) { var d = document.createElement("div"); d.style.cssText = "left:" + (rs[i].left - 2) + "px;top:" + (rs[i].top - 2) + "px;width:" + (rs[i].width + 4) + "px;height:" + (rs[i].height + 4) + "px"; f.appendChild(d); }
    Y.root.appendChild(f);
    setTimeout(function () { f.remove(); }, 1300);
  }

  // ---------------------------------------------------------------- 「メモ」 at the end of each section of the book
  // A host element at the end of the section, with the button in its own shadow tree (the lesson's styles cannot reach it, and its
  // words are not text of the book: SKIP). Shown while the markup bar is open, or when the section has a note
  function noteButtons() {
    if (!S.article || !supported) return;
    var W = words();
    Array.prototype.forEach.call(S.article.querySelectorAll("section[data-section-id]"), function (s) {
      var id = s.getAttribute("data-section-id"), b = null;
      for (var c = s.firstElementChild; c; c = c.nextElementSibling) if (c.getAttribute("data-egatari-viewer") === "note") b = c;
      var has = S.noteSections.indexOf(id) >= 0, want = !!W.noteOpen && (S.view.bar || has);
      if (!want) { if (b) b.remove(); return; }
      if (!b) {
        b = document.createElement("div"); b.setAttribute("data-egatari-viewer", "note");
        var sh = b.attachShadow({ mode: "open" }), st = document.createElement("style"), bt = document.createElement("button");
        st.textContent = ":host{display:block;margin:.6em 0 0;text-align:end}button{font:inherit;font-size:.85em;padding:.25em .9em;border-radius:1em;border:1px solid currentColor;background:transparent;color:inherit;opacity:.8;cursor:pointer}button:hover{opacity:1}button:focus-visible{outline:3px solid #2c63d4;outline-offset:2px}";
        bt.type = "button";
        bt.addEventListener("click", function (e) { if (e.isTrusted) { e.stopPropagation(); post({ egaViewer: "note", section: id }); } });
        sh.appendChild(st); sh.appendChild(bt);
      }
      // at the end of the section's own text, before a section inside it
      var inner = null;
      for (var k = s.firstElementChild; k; k = k.nextElementSibling) if (k.matches("section[data-section-id]")) { inner = k; break; }
      if (b.parentNode !== s || b.nextElementSibling !== inner) s.insertBefore(b, inner);
      var label = has ? W.noteOpen : W.noteWrite, btn = b.shadowRoot.querySelector("button");
      if (btn.textContent !== label) btn.textContent = label;
    });
  }

  // ---------------------------------------------------------------- the small window
  var host = null, root = null, pop = null, popFor = null;   // popFor: {range} for a new one, {id} for a highlight
  function words() { return S.words || { y: "黄", p: "桃", b: "青", del: "削除", window: "ハイライト" }; }
  function makePop() {
    if (host) return;
    host = document.createElement("div");
    host.setAttribute("data-egatari-viewer", "markup");
    host.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;z-index:2147483647";
    root = host.attachShadow({ mode: "open" });   // open: the lesson could post the same requests anyway; tests reach the buttons
    var st = document.createElement("style");
    st.textContent = ".w{position:fixed;display:flex;gap:6px;align-items:center;padding:6px 8px;border-radius:22px;background:#2b2b33;color:#fff;box-shadow:0 2px 10px rgba(0,0,0,.35);font:14px/1 system-ui,-apple-system,sans-serif}" +
      ".w[hidden]{display:none}button{all:unset;box-sizing:border-box;min-width:32px;height:32px;border-radius:16px;cursor:pointer;display:flex;align-items:center;justify-content:center;-webkit-tap-highlight-color:transparent}" +
      "button:focus-visible{outline:2px solid #fff;outline-offset:2px}.c{width:32px;border:2px solid rgba(255,255,255,.85)}.c[aria-pressed=true]{box-shadow:0 0 0 3px #fff inset}" +
      ".w.dock{gap:10px;padding:8px 12px;border-radius:30px}.x{font-size:22px;line-height:1;color:#fff;margin-left:4px}" +
      ".w.dock button{min-width:44px;height:44px;border-radius:22px}.w.dock .c{width:44px}" +
      ".y{background:#fff066}.p{background:#ff9eb0}.b{background:#79b8ff}.d{padding:0 10px;border:1px solid rgba(255,255,255,.6)}";
    pop = document.createElement("div"); pop.className = "w"; pop.setAttribute("role", "toolbar"); pop.hidden = true;
    root.appendChild(st); root.appendChild(pop);
    // keep the selection: a press on the window never takes the focus or clears it
    pop.addEventListener("pointerdown", function (e) { e.preventDefault(); e.stopPropagation(); });
    pop.addEventListener("mousedown", function (e) { e.preventDefault(); e.stopPropagation(); });
    pop.addEventListener("click", function (e) { e.stopPropagation(); var b = e.target.closest ? e.target.closest("button") : null; if (b) choose(b.getAttribute("data-a")); });
    pop.addEventListener("keydown", function (e) { if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); hidePop(); } });
    document.documentElement.appendChild(host);
  }
  // Where the window goes. With a mouse, and for a tapped highlight (no selection, so no system menu): just above the text.
  // For a new selection on a touch screen: docked at the bottom edge of the book's pane, or at its top edge when the selection is
  // near the bottom. iOS puts its own menu (コピー・調べる …) right above the selection when there is room and right below it
  // otherwise (seen on an iPad, 2026-11-09), so any place next to the selection was covered in one of the two cases; the edge
  // away from the selection is free in both. Android's menu also sits next to the selection.
  var touch = function () { try { return matchMedia("(pointer: coarse)").matches; } catch (e) { return false; } };
  function showPop(rect, forWhat, dock, top) {
    makePop();
    if (!host.isConnected) document.documentElement.appendChild(host);
    popFor = forWhat;
    var W = words(), cur = forWhat.id ? (S.list.filter(function (h) { return h.id === forWhat.id; })[0] || {}).color : "";
    pop.textContent = "";
    pop.setAttribute("aria-label", W.window);
    if (dock) pop.setAttribute("aria-label", W.pick || W.window);   // docked away from the text: say what it is for
    COLORS.forEach(function (c) { var b = document.createElement("button"); b.type = "button"; b.className = "c " + c; b.setAttribute("data-a", c); b.setAttribute("aria-label", W[c]); b.title = W[c]; if (forWhat.id) b.setAttribute("aria-pressed", c === cur ? "true" : "false"); pop.appendChild(b); });
    if (W.note) { var nb = document.createElement("button"); nb.type = "button"; nb.className = "d n"; nb.setAttribute("data-a", "note"); nb.textContent = W.note; pop.appendChild(nb); }
    if (forWhat.id) { var d = document.createElement("button"); d.type = "button"; d.className = "d"; d.setAttribute("data-a", "del"); d.textContent = W.del; pop.appendChild(d); }
    if (dock) { var x0 = document.createElement("button"); x0.type = "button"; x0.className = "x"; x0.setAttribute("data-a", "close"); x0.setAttribute("aria-label", W.close || "×"); x0.textContent = "×"; pop.appendChild(x0); }
    pop.classList.toggle("dock", !!dock);   // finger-sized buttons (44 px) when docked for a touch selection
    pop.hidden = false;
    var pw = pop.offsetWidth, ph = pop.offsetHeight, vw = document.documentElement.clientWidth, vv = window.visualViewport, vh = vv ? Math.min(window.innerHeight, vv.height + vv.offsetTop) : window.innerHeight;
    var x = Math.max(8, Math.min(vw - pw - 8, rect.left + rect.width / 2 - pw / 2)), y;
    if (dock) {
      var sc = scrollerOf(), pr = sc ? sc.getBoundingClientRect() : { left: 0, right: vw, top: 0, bottom: vh };
      x = Math.max(8, Math.min(vw - pw - 8, (Math.max(pr.left, 0) + Math.min(pr.right, vw)) / 2 - pw / 2));
      var lo = Math.min(pr.bottom, vh) - safeBottom() - ph - 16, hi = Math.max(pr.top, 0) + 16;
      lo = clearOf(x, lo, pw, ph, sc);   // above the player's own bar or captions when they are shown there
      y = rect.bottom + 72 > lo ? hi : lo;   // 72: the selection handle and the system menu below the selection
      if (y === hi && (top || rect).top - 72 < hi + ph) y = lo;   // a selection filling the pane: keep the bottom
    } else { y = rect.top - ph - 12; if (y < 8) y = rect.bottom + 12; }
    y = Math.max(8, Math.min(vh - ph - 8, y));
    pop.style.left = Math.round(x) + "px"; pop.style.top = Math.round(y) + "px";
  }
  function hidePop() { if (pop) pop.hidden = true; popFor = null; }
  // the bottom safe area (the Home Screen app's home indicator), as the frame sees it
  function safeBottom() {
    var p = document.createElement("div"); p.style.cssText = "position:fixed;bottom:0;height:0;padding-bottom:env(safe-area-inset-bottom);visibility:hidden;pointer-events:none";
    root.appendChild(p); var v = p.offsetHeight || 0; p.remove(); return v;
  }
  // Something of the lesson's own at the docking place (the player's bar, captions): go above it. What is there is found by asking
  // the page what lies at the window's corners, not by the player's element names, so any player version is covered
  function clearOf(x, y, pw, ph, sc) {
    pop.style.visibility = "hidden";
    for (var tries = 0; tries < 4; tries++) {
      var over = null, pts = [[x + 4, y + 4], [x + pw - 4, y + 4], [x + 4, y + ph - 4], [x + pw - 4, y + ph - 4], [x + pw / 2, y + ph / 2]];
      for (var i = 0; i < pts.length && !over; i++) {
        var e = document.elementFromPoint(pts[i][0], pts[i][1]);
        if (e && e !== host && sc && !sc.contains(e) && !(L.host && e === L.host)) over = e;
      }
      if (!over) break;
      y = over.getBoundingClientRect().top - ph - 8;
    }
    pop.style.visibility = "";
    return y;
  }
  function choose(a) {
    var f = popFor;
    if (!f) return;
    if (a === "close") { dismissed = f.target ? JSON.stringify(f.target) : null; hidePop(); return; }   // the selection stays
    if (a === "note") {
      // the words of a new selection, or of the tapped highlight: the page quotes them into the note (no highlight is made; one already there is named in the quote)
      var h0 = f.id ? S.list.filter(function (h) { return h.id === f.id; })[0] : null, t0 = h0 ? h0.target : f.target;
      if (t0) post({ egaViewer: "quote", color: h0 ? h0.color : S.last, target: t0 });
      if (!f.id) { try { window.getSelection().removeAllRanges(); } catch (e) { /* ignore */ } }
    } else if (f.id) {
      if (a === "del") post({ egaViewer: "del", id: f.id });
      else if (COLORS.indexOf(a) >= 0) { S.last = a; post({ egaViewer: "set", id: f.id, color: a }); }
    } else if (COLORS.indexOf(a) >= 0 && f.target) {
      S.last = a;
      post({ egaViewer: "add", color: a, target: f.target });
      try { window.getSelection().removeAllRanges(); } catch (e) { /* ignore */ }
    }
    hidePop();
  }

  // ---------------------------------------------------------------- selecting text in the book
  var selTimer = 0, dismissed = null;
  document.addEventListener("selectionchange", function () {
    clearTimeout(selTimer);
    selTimer = setTimeout(function () {
      if (!supported || (!S.article && !activeSlide())) return;
      var sel = window.getSelection();
      if (!sel || sel.rangeCount === 0 || sel.isCollapsed) { if (popFor && !popFor.id) hidePop(); return; }
      var r = sel.getRangeAt(0), t = targetOf(r) || slideTargetOf(r);
      if (!t) { if (popFor && !popFor.id) hidePop(); return; }
      if (dismissed === JSON.stringify(t)) return;   // closed with × for this very selection
      dismissed = null;
      var rects = rangeRects(r), first = rects[0] || r.getBoundingClientRect(), last = rects[rects.length - 1] || first;
      if (touch()) showPop(last, { target: t }, true, first); else showPop(first, { target: t }, false);
    }, 220);
  });
  // a tap on a highlight: reveal it (暗記), or open the window to change its colour or delete it
  // What is drawn is what can be tapped: the boxes on screen, not the ranges (WebKit measures a part of a figure's text wrongly).
  // Where highlights overlap, the newest one
  function hitAt(x, y) {
    var at = {}, hit = null;
    [L, SL].forEach(function (Y) {
      if (!Y.host || !Y.host.isConnected) return;
      [Y.paint, Y.mk].forEach(function (box) {
        Array.prototype.forEach.call(box.querySelectorAll(".h,.m"), function (e) {
          var b = e.getBoundingClientRect(), id = e.getAttribute("data-id") || e.parentNode.getAttribute("data-id");
          if (!at[id] && x >= b.left && x <= b.right && y >= b.top && y <= b.bottom) at[id] = b;
        });
      });
    });
    S.list.forEach(function (h) { if (at[h.id] && !hidden(h.color)) hit = { h: h, rect: at[h.id] }; });
    return hit;
  }
  document.addEventListener("click", function (e) {
    if (!e.isTrusted || !((S.article && S.article.contains(e.target)) || (SL.el && SL.el.contains(e.target)))) return;
    var sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    var hit = hitAt(e.clientX, e.clientY);
    if (!hit) { if (popFor) hidePop(); return; }
    if (masked(hit.h)) { e.preventDefault(); e.stopPropagation(); reveal(hit.h.id); return; }
    if (e.target.closest && e.target.closest("a[href],button,input,summary")) return;   // a link under a highlight still works
    e.stopPropagation();
    showPop(hit.rect, { id: hit.h.id });
  }, true);
  window.addEventListener("scroll", function (e) {
    if (popFor) hidePop();
    var sc = scrollerOf();
    if (WIN && sc && e.target === sc && Math.abs((WIN.v ? sc.scrollLeft : sc.scrollTop) - WIN.at) > WIN.margin / 2) queuePaint();
  }, true);
  window.addEventListener("resize", queuePaint);
  ["transitionend", "animationend"].forEach(function (t) { document.addEventListener(t, function (e) { if (SL.el && e.target && e.target.nodeType === 1 && SL.el.contains(e.target)) queuePaint(); }, true); });
  document.addEventListener("keydown", function (e) {
    if (e.key !== "Escape") return;
    if (popFor) { hidePop(); e.preventDefault(); e.stopPropagation(); return; }
    if (S.view.bar) { e.preventDefault(); e.stopPropagation(); post({ egaViewer: "esc" }); }
  }, true);

  // ---------------------------------------------------------------- the book appearing, or being rebuilt
  var said = null, saidSlides = null, moTimer = 0;
  function look() {
    var a = document.getElementById("egatari-article");
    if (a !== S.article) {
      S.article = a;
      if (ro) { ro.disconnect(); if (a) { ro.observe(a); if (a.closest(".dx-body")) ro.observe(a.closest(".dx-body")); } }
      if (a) placeAll(); else if (L.host) L.host.remove();
    }
    else if (a && stale()) placeAll();
    var sl = activeSlide(), lay0 = document.documentElement.getAttribute("data-deck-layout");
    // the player's view changed (slides, book, スライドと本): the slide's highlights are drawn only while the slide is on screen
    if (lay0 !== SL.lay) { SL.lay = lay0; if (sl === SL.el) paint(); }
    if (sl !== SL.el) { placeSlide(); paint(); if (SL.missing[SL.key] && SL.missing[SL.key].length) postStatus(); }
    // article: the lesson has a book (an article with text; kit/panes.js shows 台本で読む instead when it is empty).
    // shown: the book is on screen (the player's 表示 is 本 or スライドと本); a player without layouts counts as shown
    var lay = document.documentElement.getAttribute("data-deck-layout");
    var has = !!a && !!(a.textContent || "").trim(), shown = !lay || lay === "book" || lay === "split", slides = !!document.getElementById("stage");
    var now = supported + ":" + has + ":" + shown + ":" + slides;
    // the slides (key, first heading), once and when they change: the page's list when the player gives it no timeline
    var sk = Array.prototype.map.call(document.querySelectorAll("#stage > .slide"), function (el) { var hd = el.querySelector("h1,h2,h3"); return { k: keyOf(el), t: hd ? (hd.textContent || "").replace(/\s+/g, " ").trim().slice(0, 300) : "" }; });
    var skS = JSON.stringify(sk);
    if (skS !== saidSlides && sk.length <= 5000) { saidSlides = skS; post({ egaViewer: "slides", list: sk }); }
    if (now !== said) { said = now; post({ egaViewer: "hello", supported: supported, article: has, shown: shown, slides: slides }); }
  }
  var FIGURE_ATTRS = ["opacity", "transform", "visibility"], slideQueued = false;
  function queueSlide() { if (slideQueued || queued) return; slideQueued = true; requestAnimationFrame(function () { slideQueued = false; if (SL.el) paintSlide(); }); }
  function start() {
    look();
    // a change in the book (rebuilt, or its font size, spacing or background): find the places again, and paint on the next frame
    new MutationObserver(function (recs) {
      // a part draws its figure frame by frame with SVG attributes (m-flow's boxes appear and move so; no transition event tells it):
      // the slide's highlights follow, and nothing else needs a look
      var drawn = recs.every(function (m) { return m.type === "attributes" && FIGURE_ATTRS.indexOf(m.attributeName) >= 0; });
      if (drawn) { if (SL.el && (Object.keys(SL.placed || {}).length || (SL.qPlaced || []).length) && recs.some(function (m) { return SL.el.contains(m.target); })) queueSlide(); return; }
      var mine = true;
      for (var i = 0; i < recs.length && mine; i++) if (recs[i].target !== L.host && recs[i].target !== SL.host && recs[i].target !== SL.host2 && !(recs[i].addedNodes.length === 1 && (recs[i].addedNodes[0] === L.host || recs[i].addedNodes[0] === SL.host || recs[i].addedNodes[0] === SL.host2))) mine = false;
      if (mine) return;
      clearTimeout(moTimer); moTimer = setTimeout(look, 150); queuePaint();
    }).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class", "data-dx-bg", "hidden", "data-deck-layout"].concat(FIGURE_ATTRS) });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();

  // ---------------------------------------------------------------- from the page (only the page: the parent window)
  var isList = function (v) { return Array.isArray(v) && v.length <= 5000; };
  var okColors = function (v) { return Array.isArray(v) ? v.filter(function (c) { return COLORS.indexOf(c) >= 0; }) : []; };
  function setView(v) {
    if (!v || typeof v !== "object") return;
    var was = S.view.recall;
    S.view = { hidden: okColors(v.hidden), recall: v.recall === true, recallColors: okColors(v.recallColors), bar: v.bar === true };
    if (!S.view.recall || !was) S.revealed = {};
    paint(); noteButtons();
  }
  window.addEventListener("message", function (e) {
    var m = e.data;
    if (e.source !== parentWin || !m || typeof m.egaViewer !== "string" || m.egaViewer.indexOf("markup-") !== 0) return;
    if (m.egaViewer === "markup-load" && isList(m.list)) {
      S.list = m.list.filter(function (h) { return h && typeof h.id === "string" && ID_RE.test(h.id) && COLORS.indexOf(h.color) >= 0 && h.target && h.target.quote && typeof h.target.quote.exact === "string"; });
      if (m.words && typeof m.words === "object") S.words = m.words;
      setView(m.view);
      placeAll();
      if (popFor && popFor.id && !S.placed[popFor.id]) hidePop();
    } else if (m.egaViewer === "markup-view") setView(m.view);
    else if (m.egaViewer === "markup-jump" && typeof m.id === "string") { if (S.placed[m.id]) goTo(S.placed[m.id]); else if (SL.placed[m.id]) flashSlide(SL.placed[m.id]); }
    // ↗ on a quote whose highlight is gone: find the quoted words again (the same way as a highlight)
    else if (m.egaViewer === "markup-goto" && m.target && typeof m.target === "object" && m.target.quote && typeof m.target.quote.exact === "string" && m.target.quote.exact.length <= MAXQ) {
      var q = m.target.quote, t = { quote: { exact: q.exact, prefix: typeof q.prefix === "string" ? q.prefix.slice(0, CTX) : "", suffix: typeof q.suffix === "string" ? q.suffix.slice(0, CTX) : "" } };
      if (typeof m.target.section === "string") { t.section = m.target.section; if (S.article) { var r2 = anchor({ target: t }); if (r2) goTo(r2); } }
      else if (typeof m.target.slide === "string" && SL.el && m.target.slide === SL.key) { var r3 = findIn(SL.el, t.quote); if (r3) flashSlide(r3); }
    }
    // 「メモ」 (or m) pressed while the book is on screen: the note of the section being read (the last one whose start is above the
    // upper third of the frame and that is still on screen)
    else if (m.egaViewer === "markup-note-here") {
      if (!S.article) return;
      var vh = window.innerHeight || 0, here = null, first = null;
      Array.prototype.forEach.call(S.article.querySelectorAll("section[data-section-id]"), function (sec) {
        var r = sec.getBoundingClientRect();
        if (r.bottom <= 0 || r.top >= vh || !r.height) return;
        if (!first) first = sec;
        if (r.top <= vh / 3) here = sec;
      });
      var at = here || first;
      if (at) post({ egaViewer: "note", section: at.getAttribute("data-section-id") });
    }
    else if (m.egaViewer === "markup-notes" && Array.isArray(m.sections) && m.sections.length <= 5000) {
      S.noteSections = m.sections.filter(function (x) { return typeof x === "string" && x.length <= 200; });
      S.quotes = (isList(m.quotes) ? m.quotes : []).filter(function (t) {
        return t && typeof t === "object" && (typeof t.section === "string" || typeof t.slide === "string") && t.quote && typeof t.quote.exact === "string" && t.quote.exact.length <= MAXQ;
      }).map(function (t) { var q = t.quote, c = { quote: { exact: q.exact, prefix: typeof q.prefix === "string" ? q.prefix.slice(0, CTX) : "", suffix: typeof q.suffix === "string" ? q.suffix.slice(0, CTX) : "" } }; if (typeof t.section === "string") c.section = t.section.slice(0, 200); else c.slide = t.slide.slice(0, 200); return c; });
      noteButtons();
      placeAll();
    }
  });
})();
