// Egatari Viewer の マークアップ（段 1：本のハイライト・暗記・一覧と色で絞る。play/markup.mjs・play/markup-frame.js）の確認
//   node tools/test-viewer-markup.mjs [作業フォルダ] [--webkit] [--shots]
// 章のある本（tools/fixtures/article-book）を 1 ファイルと再生専用にし、Viewer で開いて：
//  1. 「マークアップ」は本のある教材でだけ出る。上の帯が入れ替わる（教材の枠の上には何も出ない）。もう一度押すか Esc で戻る
//  2. 字を選ぶと、選んだ所の上に小さな窓（3 色）。強調・ルビ・数式・用語のリンクをまたいでも塗れる。本文の HTML は変わらない
//  3. 端末に残る（IndexedDB）。開き直しても、字の大きさ・背景を変えても、同じ docId の再生専用のファイルでも同じハイライト
//  4. 教材を直したファイル：文が動いても付け直す。消えた文のハイライトは消さず「場所が見つからないハイライト」
//  5. 暗記：選んだ色の字を隠し、押すと 1 つずつ現れる。帯を閉じると終わる
//  6. 一覧：この色だけ表示・この色を非表示・この色を全部消す（ページの中の確かめ）
//  7. 共有の端末：保存しない
//  1b. 狭い幅（560 px 以下）ではアイコンだけ：鉛筆ではなく蛍光ペンの形（手書きと紛れない。handoff #62）。名前は「マークアップ」のまま
//  10. 表・流れ図・行内の数式（handoff #212）：となりのセル（箱）の字は、同じ行でも 1 つの箱につながない。ルビと行内の数式は 1 行 1 つのまま
//  8. 枠からの偽の頼み（長すぎる引用・余分な項目・別の docId）は受け付けない
// --shots：作業フォルダに画面の PNG を残す（目で見る用）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright-core';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { buildPlay } from './build-play.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const WEBKIT = args.includes('--webkit'), SHOTS = args.includes('--shots');
const work = path.resolve(args.find((a) => !a.startsWith('--')) || fs.mkdtempSync(path.join(os.tmpdir(), 'test-viewer-markup-')));
fs.rmSync(work, { recursive: true, force: true }); fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { ms = scaled(ms); const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch { /* retry */ } await sleep(60); } try { return !!(await f()); } catch { return false; } };

// ---------------------------------------------------------------- fixtures: the book, its play-only copy, and a revised copy
const bookDir = path.join(work, 'book');
fs.cpSync(path.join(ROOT, 'tools/fixtures/article-book'), bookDir, { recursive: true });
const deck = path.join(bookDir, 'deck.html');
await buildPortable(deck, {});   // writes the docId
const FIX = {};
const put = (n, html) => { FIX[n] = path.join(work, n); fs.writeFileSync(FIX[n], html); };
put('book.ega.html', (await buildPortable(deck, {})).html);
put('book.play.ega.html', (await buildPortable(deck, { playOnly: true })).html);
const ch1 = path.join(bookDir, 'article', '01.md');
const src = fs.readFileSync(ch1, 'utf8');
// revised: a new sentence before the first highlight (it moves), and the exercise sentence rewritten (its highlight is lost)
const revised = src.replace('平均は外れ値に', 'ここに新しい文を足した。平均は外れ値に').replace('3, 5, 10 の{term}`平均`を求めよ。', '4, 6, 11 の値をすべて足せ。');
if (revised === src || !revised.includes('新しい文')) throw new Error('fixture: the revision did not apply');
fs.writeFileSync(ch1, revised);
put('book-rev.play.ega.html', (await buildPortable(deck, { playOnly: true })).html);
fs.writeFileSync(ch1, src);
// ruby: the same book (its own docId) with mono ruby, one <ruby> per character (平方根), at the end of the first chapter
const rubyDir = path.join(work, 'ruby');
fs.cpSync(path.join(ROOT, 'tools/fixtures/article-book'), rubyDir, { recursive: true });
fs.appendFileSync(path.join(rubyDir, 'article', '01.md'), '\n\n{ruby}`平|へい`{ruby}`方|ほう`{ruby}`根|こん`を求める話もある。\n');
await buildPortable(path.join(rubyDir, 'deck.html'), {});
put('ruby.ega.html', (await buildPortable(path.join(rubyDir, 'deck.html'), {})).html);
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), path.join(work, 'minimal'), { recursive: true });
put('nobook.play.ega.html', (await buildPortable(path.join(work, 'minimal', 'deck.html'), { playOnly: true })).html);
// cells: slides with a table (a wrapped cell, a rowspan) and a flow chart, and a book with the table, ruby and inline math (handoff #212)
const cellsDir = path.join(work, 'cells');
fs.cpSync(path.join(ROOT, 'tools/fixtures/article-book'), cellsDir, { recursive: true });
{ const file = path.join(cellsDir, 'deck.html'), d = fs.readFileSync(file, 'utf8');
  const slides = `<section class="slide noconcl" id="s-tb7k2m"><h2>表</h2><div class="body"><table style="width:900px;table-layout:fixed">
<tr><th rowspan="2" id="c-span">店の名前</th><th id="c-a">四月の数</th><th id="c-b">五月の数</th></tr>
<tr><td id="c-c">百二十</td><td id="c-d">九十八と、折り返しが起きるだけの長さがある説明の文をここに入れておく</td></tr></table>
<p id="c-p">行内の<em>強調</em>と<ruby>代表値<rt>だいひょうち</rt></ruby>と \\(x_i^2 + \\frac{a}{b}\\) を含む文。</p></div></section>
<section class="slide noconcl" id="s-fw4n8q"><h2>流れ</h2><div class="body"><m-flow style="height:360px"><script type="application/json">
{"nodes": [{"id": "a", "label": "落ち着きたい", "x": 0, "y": 100, "w": 240, "h": 90, "step": 1}, {"id": "b", "label": "静かな席", "x": 420, "y": 100, "w": 240, "h": 90, "step": 1}, {"id": "c", "label": "席の数", "x": 840, "y": 100, "w": 240, "h": 90, "step": 1}],
 "edges": [{"from": "a", "to": "b", "step": 1}, {"from": "b", "to": "c", "step": 1}]}
</script></m-flow></div></section>
<section class="slide noconcl" id="s-tr6v9z"><h2>回転</h2><div class="body"><svg viewBox="0 0 1000 420" width="1000" height="420" role="img" aria-label="向きのちがう字">
<text id="t-flat" x="300" y="380" font-size="30">横に書いた長い字</text><text id="t-turn" x="80" y="380" font-size="30" transform="rotate(-90 80 380)">回した長い字</text><text id="t-tilt" x="600" y="300" font-size="30" transform="rotate(-20 600 300)">斜めの長い字</text></svg></div></section>
`;
  const at = d.lastIndexOf('</div>\n</body>'); if (at < 0) throw new Error('fixture: no place for the slides');
  fs.writeFileSync(file, d.slice(0, at) + slides + d.slice(at));
  fs.appendFileSync(path.join(cellsDir, 'narration.md'), '\n## 表 {#s-tb7k2m}\n[0] 表です。\n\n## 流れ {#s-fw4n8q}\n[0] 流れです。\n[1] 出ます。\n\n## 回転 {#s-tr6v9z}\n[0] 向きです。\n');
  await buildPortable(file, {}); }
put('cells.ega.html', (await buildPortable(path.join(cellsDir, 'deck.html'), {})).html);

// ---------------------------------------------------------------- the Viewer, served
const OUT = path.join(work, '_play');
await buildPlay({ out: OUT, endpoints: ['https://live.egatari.org'], devLoopback: false, tag: '' });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const headers = {};
for (const line of fs.readFileSync(path.join(OUT, '_headers'), 'utf8').split('\n')) { const m = /^\s+([^:]+):\s*(.*)$/.exec(line); if (m && !/^Cache/i.test(m[1])) headers[m[1]] = m[2]; }
const srv = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  const f = path.join(OUT, ...p.split('/').filter(Boolean));
  if (!f.startsWith(OUT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { ...headers, 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(fs.readFileSync(f));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const URL0 = `http://127.0.0.1:${srv.address().port}/`;

let browser;
if (WEBKIT) { try { browser = await webkit.launch(); } catch (e) { console.log('skip: WebKit is not installed: ' + String(e.message).split('\n')[0]); process.exit(0); } }
else browser = await launch();
console.log(WEBKIT ? 'WebKit' : 'Chromium');

const errors = [];
async function page(ctx, scheme = 'light') {
  const c = ctx || await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 800 }, colorScheme: scheme, serviceWorkers: 'block' });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(URL0); await p.waitForSelector('html[data-ready]');
  return { c, p };
}
const lesson = async (p) => { let f = null; await until(async () => { f = await (await p.$('#lesson')).contentFrame(); return f && await f.evaluate(() => !!(window.DECK && DECK.ready)); }, 15000); return f; };
async function openBook(p, name) {
  await p.setInputFiles('#file', FIX[name]);
  const f = await lesson(p);
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'book' }, '*'));
  await f.waitForSelector('#egatari-article');
  await until(() => p.isVisible('#b-markup'));
  return f;
}
const mstate = (p) => p.evaluate(() => window.__play.state().markup);
// select the text from the first `from` to the end of the first `to` after it, in the article's text (ruby readings and MathML left out)
// (`ctx`, if given: a longer text holding `from`, to pick that occurrence of it)
async function select(f, from, to, ctx = '') {
  return f.evaluate(async ([from, to, ctx]) => {
    const a = document.getElementById('egatari-article');
    const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('rt,rp,.katex-mathml') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
    const nodes = []; let s = '', n; const starts = [];
    while ((n = w.nextNode())) { nodes.push(n); starts.push(s.length); s += n.data; }
    const i = ctx ? (s.indexOf(ctx) < 0 ? -1 : s.indexOf(ctx) + ctx.indexOf(from)) : s.indexOf(from), j = s.indexOf(to, i) + to.length;
    if (i < 0 || j < to.length) return null;
    const at = (o, end) => { for (let k = 0; k < nodes.length; k++) { const e = starts[k] + nodes[k].data.length; if (end ? o <= e && o > starts[k] : o < e) return [nodes[k], o - starts[k]]; } return null; };
    const r = document.createRange(); const A = at(i, false), B = at(j, true); r.setStart(A[0], A[1]); r.setEnd(B[0], B[1]);
    A[0].parentElement.scrollIntoView({ block: 'center' });
    // select only once the scroll has settled (backlog #206): the markup window opens 220 ms after the selection changes and any scroll
    // closes it, so a scroll event that the browser delivers late (seen on the macOS CI) closed the window for good. Wait two frames,
    // then until no scroll event has come for 150 ms
    await new Promise((res) => { let last = performance.now(); const on = () => { last = performance.now(); }; addEventListener('scroll', on, true);
      const tick = () => { if (performance.now() - last > 150) { removeEventListener('scroll', on, true); res(); } else requestAnimationFrame(tick); };
      requestAnimationFrame(() => requestAnimationFrame(tick)); });
    const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r);
    const rs = r.getClientRects(), b = rs[0];
    return { top: b.top, bottom: rs[rs.length - 1].bottom, text: r.toString() };
  }, [from, to, ctx]);
}
const popup = (f) => f.evaluate(() => { const h = document.querySelector('[data-egatari-viewer=markup]'); const w = h && h.shadowRoot.querySelector('.w'); if (!w || w.hidden) return null; const r = w.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, label: w.getAttribute('aria-label'), buttons: [...w.querySelectorAll('button')].map((b) => b.getAttribute('data-a')).filter((a) => a !== 'close'), close: !!w.querySelector('button[data-a=close]') }; });
const press = (f, a) => f.evaluate((a) => document.querySelector('[data-egatari-viewer=markup]').shadowRoot.querySelector(`button[data-a="${a}"]`).click(), a);
// the markup layer (a shadow tree inside the book's scrolling box, play/markup-frame.js): per colour, how many highlights are painted
// (y, p, b) and how many are under a 暗記 band (y-m, p-m, b-m)
const LAYER = '[data-egatari-viewer=layer]';
const sizes = (f) => f.evaluate((L) => { const h = document.querySelector(L), r = h && h.shadowRoot; const n = (sel, c) => (r ? new Set([...r.querySelectorAll(sel + `[data-c="${c}"]`)].map((e) => e.getAttribute('data-id'))).size : 0); return Object.fromEntries(['y', 'p', 'b'].flatMap((c) => [[c, n('.h', c)], [c + '-m', n('.g', c)]])); }, LAYER);
const bands = (f) => f.evaluate((L) => { const h = document.querySelector(L); return h ? h.shadowRoot.querySelectorAll('.g').length : 0; }, LAYER);
// the boxes of one colour ('y') or its bands ('y-m'), one per highlight: the first box brought into view, its middle, and the text under it
const highlightRects = (f, key) => f.evaluate(async ([L, key]) => { const m = /-m$/.test(key), c = key[0];
  const firstsOf = () => { const r = document.querySelector(L).shadowRoot; return [...new Map([...r.querySelectorAll(m ? `.g[data-c="${c}"] .m` : `.h[data-c="${c}"]`)].map((e) => [(m ? e.parentElement : e).getAttribute('data-id'), e])).values()]; };
  let firsts = firstsOf();
  if (firsts[0]) {
    const id = (m ? firsts[0].parentElement : firsts[0]).getAttribute('data-id');
    firsts[0].scrollIntoView({ block: 'center' });
    // let the scroll settle (and the layer redraw for it) before measuring: a late scroll event would close the window a tap opens
    const frame = () => new Promise((res) => requestAnimationFrame(() => res()));
    const topOf = () => { const e = firstsOf().find((x) => (m ? x.parentElement : x).getAttribute('data-id') === id); return e ? e.getBoundingClientRect().top : null; };
    let last = NaN; for (let k = 0; k < 60; k++) { await frame(); const t = topOf(); if (t === last) break; last = t; }
    await frame();
    firsts = firstsOf();
  }
  return firsts.map((e) => { const b = e.getBoundingClientRect(), x = b.left + Math.min(6, b.width / 2), y = b.top + b.height / 2; let t = '';
    if (!m) { const cr = document.caretRangeFromPoint ? document.caretRangeFromPoint(x + 2, y) : null; t = cr && cr.startContainer.nodeType === 3 ? cr.startContainer.data.trim().slice(0, 12) : ''; }
    return { x, y, t }; }); }, [LAYER, key]);
// do something that makes the markup layer redraw, and wait for that redraw (the layer stamps data-ms on each one)
const redrawn = async (f, act) => { await f.evaluate((L) => { const h = document.querySelector(L); if (h) h.removeAttribute('data-ms'); }, LAYER); await act(); await until(() => f.evaluate((L) => { const h = document.querySelector(L); return !!h && h.hasAttribute('data-ms'); }, LAYER)); await f.evaluate(() => new Promise((res) => requestAnimationFrame(() => requestAnimationFrame(() => res())))); };
// scroll the book so that `sel` is in the middle, and wait until the scroll and the layer's redraw have settled
const lookAt = (f, sel) => f.evaluate(async (sel) => { document.querySelector(sel).scrollIntoView({ block: 'center' });
  const sc = document.getElementById('egatari-article').closest('.dx-body'), frame = () => new Promise((res) => requestAnimationFrame(() => res()));
  let last = NaN; for (let k = 0; k < 60; k++) { await frame(); const t = sc ? sc.scrollTop : scrollY; if (t === last) break; last = t; }
  await frame(); await frame(); }, sel);
const tapAt = async (p, x, y) => { const b = await (await p.$('#lesson')).boundingBox(); await p.mouse.click(b.x + x, b.y + y); };
const shot = async (p, n) => { if (SHOTS) await p.screenshot({ path: path.join(work, `${WEBKIT ? 'wk-' : ''}${n}.png`) }); };
const HL = [
  ['y', '外れ値に', '引っぱられるが', 'across <em>'],
  ['p', '代表値を', '1 つ選ぶ', 'across ruby'],
  ['b', '右辺で', 'を含む', 'across inline math'],
  ['y', '3, 5, 10 の', '求めよ', 'across a term link'],
];

// ---------------------------------------------------------------- 1. the Markup button with the slides alone, and with no book
// The button is there only for a lesson with a book (handoff #78, 11/22); with the slides alone showing, the bar says where highlights
// go (stage 1: the book only; handoff #107: the slides too)
console.log('button');
const hintOf = (p) => p.evaluate(() => { const h = document.getElementById('markup-hint'); return h.hidden ? '' : h.textContent; });
{ const { c, p } = await page();
  await p.setInputFiles('#file', FIX['nobook.play.ega.html']); await lesson(p);
  await until(() => p.isVisible('#b-markup'));
  // handoff #107: a slide's text takes highlights too, so a lesson without a book has the button, and the bar has no hint
  ok(await p.isVisible('#b-markup'), 'a lesson without a book: the Markup button (slides take highlights)');
  await p.click('#b-markup');
  await until(() => p.isVisible('#b-recall'));
  ok((await hintOf(p)) === '' && await p.isVisible('#b-recall') && await p.isVisible('#b-mlist'), 'its bar: 暗記 and the list, no hint');
  await c.close(); }
{ const { c, p } = await page();
  await p.setInputFiles('#file', FIX['book.ega.html']); const f = await lesson(p);
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'slides' }, '*'));
  await until(() => p.isVisible('#b-markup'));
  const box0 = await (await p.$('#lesson')).boundingBox();
  await p.click('#b-markup');
  await until(() => p.isVisible('#b-recall'));
  const box1 = await (await p.$('#lesson')).boundingBox();
  ok(box1.y === box0.y && box1.height === box0.height, `the bar does not move the lesson's frame (${box0.y}/${box0.height} → ${box1.y}/${box1.height})`);
  ok((await hintOf(p)) === '' && await p.isVisible('#b-recall') && await p.isVisible('#b-mlist'), 'with the slides alone: 暗記 and the list (the slides take highlights)');
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'book' }, '*'));
  await f.waitForSelector('#egatari-article');
  ok(await p.isVisible('#b-recall') && await p.isVisible('#b-mlist'), 'the book shown: 暗記 and the list stay');
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'no sideways scroll');
  await c.close(); }
{ const { c, p } = await page(await browser.newContext({ locale: 'ja-JP', viewport: { width: 375, height: 700 }, serviceWorkers: 'block' }));
  await p.setInputFiles('#file', FIX['book.ega.html']); await lesson(p);
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'slides' }, '*'));
  await until(() => p.isVisible('#b-markup'));
  const box0 = await (await p.$('#lesson')).boundingBox();
  await p.click('#b-markup');
  await until(() => p.isVisible('#b-recall'));
  const box1 = await (await p.$('#lesson')).boundingBox();
  ok(box1.y === box0.y && !(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)),
    `on a phone the bar opens, the frame stays (${box0.y} → ${box1.y}) and nothing scrolls sideways`);
  // narrower than 560 px the button shows only its icon: a highlighter, not the pencil of a drawing tool (handoff #62); its name stays
  ok(await p.evaluate(() => { const b = document.getElementById('b-markup'), d = b.querySelector('svg path').getAttribute('d');
    return !d.startsWith('M4 20h4L19 9') && d.includes('M3 21h8'); }), 'on a phone the button is a highlighter icon');
  // icon only, the name still says how to leave while pressed (#161)
  ok((await p.getByRole('button', { name: 'マークアップを終了', exact: true }).count()) === 1, 'on a phone the pressed button is named 「マークアップを終了」');
  await p.screenshot({ path: path.join(os.tmpdir(), 'viewer-markup-hint-phone.png') });
  await c.close(); }

// ---------------------------------------------------------------- 2. highlighting
console.log('highlight');
// tall, so that every highlight of the small book is within the drawn window (only highlights near the screen are drawn: see 9)
const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 1600 }, serviceWorkers: 'block' });
{ const { p } = await page(ctx);
  const f = await openBook(p, 'book.ega.html');
  const frameBox = await (await p.$('#lesson')).boundingBox();
  const label = () => p.evaluate(() => [...document.querySelectorAll('#b-markup span')].filter((e) => getComputedStyle(e).display !== 'none').map((e) => e.textContent).join('|'));
  ok((await label()) === 'マークアップ', 'not pressed, the button says 「マークアップ」');
  await p.click('#b-markup');
  ok(await p.isVisible('#markup-bar') && !(await p.isVisible('#b-close')) && (await p.getAttribute('#b-markup', 'data-on')) === 'true', 'Markup swaps the header\'s content for the markup bar (pressed)');
  // pressed, it says how to leave (#161), as 手書き says 「手書きを終了」; the name is the same
  ok((await label()) === 'マークアップを終了' && (await p.getByRole('button', { name: 'マークアップを終了', exact: true }).count()) === 1, 'pressed, the button says and is named 「マークアップを終了」');
  // a name that changes and aria-pressed together would tell a screen reader the state twice
  ok(await p.evaluate(() => ['b-markup', 'b-ink'].every((id) => !document.getElementById(id).hasAttribute('aria-pressed'))), 'Markup and Handwriting: the name says the state, no aria-pressed');
  ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'the longer label does not push the bar sideways');
  const box2 = await (await p.$('#lesson')).boundingBox();
  ok(box2.y === frameBox.y && box2.height === frameBox.height, `the lesson's frame does not move or shrink (${frameBox.y}/${frameBox.height} → ${box2.y}/${box2.height})`);
  const before = await f.evaluate(() => document.getElementById('egatari-article').innerHTML);
  for (const [col, a, b, what] of HL) {
    const s = await select(f, a, b);
    ok(!!s, `selected ${what}: ${s && s.text.replace(/\s+/g, ' ')}`);
    let w = null; await until(async () => (w = await popup(f)));
    ok(w && w.buttons.join() === 'y,p,b,note' && w.bottom <= s.top + 1, `the small window shows three colours and メモ, above the selection (${w && w.bottom} ≤ ${s && s.top})`);
    await press(f, col);
    await until(async () => (await mstate(p)).record.highlights.length >= HL.indexOf(HL.find((x) => x[1] === a)) + 1);
  }
  const st = await mstate(p);
  ok(st.record.highlights.length === 4 && st.record.highlights.every((h) => h.target.section && h.target.quote.exact && h.created), `4 highlights recorded with a section and a quote (${st.record.highlights.map((h) => h.target.section + ':' + h.target.quote.exact).join(' | ')})`);
  ok(st.record.highlights[1].target.quote.exact === '代表値を 1 つ選ぶ' && !st.record.highlights[1].target.quote.exact.includes('だいひょうち'), 'the quote leaves out ruby readings');
  ok(/右辺で\s*c\s*を含む/.test(st.record.highlights[2].target.quote.exact), `the quote across inline math is the visible text (${st.record.highlights[2].target.quote.exact})`);
  ok(await f.evaluate(() => { const h = document.querySelector('[data-egatari-viewer=layer]'), c = getComputedStyle(h); return c.zIndex === 'auto' && c.isolation === 'auto' && c.opacity === '1' && c.transform === 'none' && c.position === 'absolute'; }),
    'the layer forms no stacking context of its own (no z-index, isolation, opacity or transform), so the blended boxes mix with the text under them');
  const sz = await sizes(f);
  ok(sz.y === 2 && sz.p === 1 && sz.b === 1, `painted in the markup layer (${JSON.stringify(sz)})`);
  ok(await f.evaluate(() => document.getElementById('egatari-article').innerHTML) === before, 'the book\'s HTML is unchanged');
  await shot(p, '01-highlights-light');
  // a tap on a highlight: change its colour
  const [r0] = await highlightRects(f, 'p');
  await tapAt(p, r0.x, r0.y);
  let w = null; await until(async () => (w = await popup(f)));
  ok(w && w.buttons.join() === 'y,p,b,note,del', 'a tap on a highlight opens the window with メモ and 消す');
  await press(f, 'b'); await until(async () => (await sizes(f)).b === 2);
  ok((await sizes(f)).p === 0, 'the colour is changed');
  await press(f, 'b').catch(() => {});
  // saved on this device
  await p.evaluate(() => window.__play.markupSaved());
  const sha = (await mstate(p)).record.madeOn;
  await p.reload(); await p.waitForSelector('html[data-ready]');
  const f2 = await openBook(p, 'book.ega.html');
  await until(async () => (await sizes(f2)).b === 2);
  ok(((x) => x.y === 2 && x.p === 0 && x.b === 2 && !x['y-m'] && !x['p-m'] && !x['b-m'])(await sizes(f2)), `opened again after a reload: the same highlights (kept in this browser) ${JSON.stringify(await sizes(f2))}`);
  const rec = await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('egatari-viewer-notes'); o.onsuccess = () => { const g = o.result.transaction('lessons').objectStore('lessons').getAll(); g.onsuccess = () => res(g.result); }; }));
  ok(rec.length === 1 && rec[0].madeOn.fileSha256 === crypto.createHash('sha256').update(fs.readFileSync(FIX['book.ega.html'])).digest('hex') && /^[0-9a-f]{64}$/.test(rec[0].madeOn.sourceSha256 || ''), `the record: one per docId, madeOn has the file's own SHA-256 and (portable) sourceSha256 (${JSON.stringify(sha)})`);
  // font size, line spacing and background: the highlights stay on the same text
  await until(async () => (await highlightRects(f2, 'y')).every((x) => x.t));   // the book may be rebuilt once after it opens; the anchors follow
  const t0 = (await highlightRects(f2, 'y')).map((x) => x.t).join('|');
  await redrawn(f2, () => f2.evaluate(() => { const t = document.getElementById('deck-text'); t.setAttribute('data-dx-bg', 'black'); t.style.fontSize = '24px'; t.style.lineHeight = '2.2'; }));
  ok((await highlightRects(f2, 'y')).map((x) => x.t).join('|') === t0 && (await mstate(p)).missing.length === 0, `a new font size, line spacing and background: the same text stays highlighted (${t0} → ${(await highlightRects(f2, 'y')).map((x) => x.t).join('|')}; missing ${(await mstate(p)).missing.length})`);
  // every painted box still lies on its own highlight's text: the character under the middle of each box is in that highlight's quote
  const onText = async () => { const quotes = Object.fromEntries((await mstate(p)).record.highlights.map((h) => [h.id, h.target.quote.exact])); return f2.evaluate((quotes) => {
    const r = document.querySelector('[data-egatari-viewer=layer]').shadowRoot, bad = [];
    const boxes = [...r.querySelectorAll('.h')];
    for (const e of boxes) { const b = e.getBoundingClientRect(); if (b.bottom < 0 || b.top > innerHeight) continue; e.scrollIntoView({ block: 'nearest' }); const c = e.getBoundingClientRect(), cr = document.caretRangeFromPoint(c.left + c.width / 2, c.top + c.height / 2);
      const ch = cr && cr.startContainer.nodeType === 3 ? (cr.startContainer.data[cr.startOffset] || cr.startContainer.data[cr.startOffset - 1] || '') : '';
      const inReading = cr && cr.startContainer.parentElement && cr.startContainer.parentElement.closest('rt');   // a highlighted ruby base has its reading painted too
      if (!inReading && (!ch || !quotes[e.getAttribute('data-id')].includes(ch))) bad.push(e.getAttribute('data-id') + ':' + ch); }
    return { n: boxes.length, bad }; }, quotes); };
  await redrawn(f2, () => f2.evaluate(() => { document.getElementById('deck-text').style.fontSize = '30px'; }));
  const ot = await onText();
  ok(ot.n > 0 && ot.bad.length === 0, `after a font size change every box still lies on its highlight's text (${ot.n} boxes; off: ${ot.bad.join(' ')})`);
  await f2.evaluate(() => { document.getElementById('deck-text').style.fontSize = '24px'; });
  await shot(p, '02-highlights-black');
  await f2.evaluate(() => { const t = document.getElementById('deck-text'); t.setAttribute('data-dx-bg', 'white'); t.style.fontSize = ''; t.style.lineHeight = ''; });

  // ---------------------------------------------------------------- 暗記
  console.log('recall');
  await p.click('#b-markup');
  await p.click('#b-recall');
  let s1 = await sizes(f2);
  ok(s1['y-m'] === 2 && s1['b-m'] === 2 && s1.y === 0 && s1.b === 0, `暗記 hides the text of every colour by default (${JSON.stringify(s1)})`);
  await highlightRects(f2, 'y-m');
  ok((await bands(f2)) >= 1, `暗記 lays an opaque band over hidden highlights on screen (${await bands(f2)})`);
  ok(await p.isVisible('#recall-colours'), '「暗記する色」 shows while 暗記 is on');
  await shot(p, '03-recall');
  const [m0] = await highlightRects(f2, 'y-m');
  await tapAt(p, m0.x, m0.y);
  await until(async () => (await sizes(f2))['y-m'] === 1);
  s1 = await sizes(f2);
  ok(s1['y-m'] === 1 && s1.y === 1 && !(await popup(f2)), 'a tap reveals that one highlight (no window)');
  // keyboard: each hidden highlight has a button in reading order; Enter reveals it and the focus goes on to the next one
  const kb = () => f2.evaluate(() => { const r = document.querySelector('[data-egatari-viewer=layer]').shadowRoot; const ks = [...r.querySelectorAll('.mk .k')]; return { n: ks.length, focused: ks.indexOf(r.activeElement), label: ks[0] && ks[0].getAttribute('aria-label'), bandsHidden: [...r.querySelectorAll('.mk .g')].every((g) => g.getAttribute('aria-hidden') === 'true') }; });
  const k0 = await kb();
  await f2.evaluate(() => document.querySelector('[data-egatari-viewer=layer]').shadowRoot.querySelector('.mk .k').focus());
  await p.keyboard.press('Enter'); await until(async () => (await kb()).n === k0.n - 1);
  const k1 = await kb();
  ok(k0.n === 3 && /^隠したハイライトを表示（(黄|青)）$/.test(k0.label) && k0.bandsHidden, `暗記: one focusable button per hidden highlight, named 「隠したハイライトを表示（…）」; the bands are aria-hidden (${k0.n}, ${k0.label})`);
  ok(k1.n === 2 && k1.focused === 0, `Enter reveals it and the focus moves to the next hidden highlight (${k1.n} left, focus at ${k1.focused})`);
  await shot(p, '03b-recall-focus');
  { const n = (await kb()).n; await p.keyboard.press(' '); await until(async () => (await kb()).n === n - 1); }
  ok((await kb()).n === 1, 'Space reveals the next one');
  ok((await p.getAttribute('#recall-colours button[data-c="y"]', 'aria-label')) === '暗記する色：黄' && await p.isVisible('#recall-colours .rc-l'), 'the colour switches are named 「暗記する色：黄」…, with the visible word 「暗記する色」 on a wide screen');
  await p.click('#b-recall'); await p.click('#b-recall');   // 暗記 again: everything hidden again
  await p.click('#recall-colours button[data-c="b"]');
  s1 = await sizes(f2);
  s1 = await sizes(f2);
  ok(s1['b-m'] === 0 && s1.b === 2, '「暗記する色」: blue turned off is shown');
  await shot(p, '04-recall-colours');
  await f2.focus('body'); await f2.press('body', 'Escape');
  await until(async () => !(await p.isVisible('#markup-bar')));
  s1 = await sizes(f2);
  ok(!(await p.isVisible('#markup-bar')) && s1['y-m'] === 0 && s1.y === 2 && (await bands(f2)) === 0, 'Esc in the lesson closes the bar, and 暗記 ends with it (no bands left)');

  // ---------------------------------------------------------------- 一覧
  console.log('list');
  await p.click('#b-markup'); await p.click('#b-mlist');
  ok(await p.isVisible('#m-list'), 'the list opens');
  ok((await p.$$eval('#m-list .m-item', (e) => e.length)) === 4, 'it lists the 4 highlights');
  await p.click('#m-list .m-colour:nth-child(1) .m-crow button:nth-child(1)');   // yellow only
  s1 = await sizes(f2);
  ok(s1.y === 2 && s1.b === 0, 'この色だけ表示: only yellow is painted');
  await p.click('#m-list .m-colour:nth-child(1) .m-crow button:nth-child(1)');
  await p.click('#m-list .m-colour:nth-child(3) .m-crow button:nth-child(2)');   // hide blue
  s1 = await sizes(f2);
  ok(s1.y === 2 && s1.b === 0, 'この色を非表示: blue is not painted');
  await p.click('#m-list .m-colour:nth-child(3) .m-crow button:nth-child(2)');
  await p.click('#m-list .m-colour:nth-child(3) .m-crow button:nth-child(3)');   // delete all blue
  ok(await p.isVisible('#m-confirm') && /青のハイライトを 2 件削除します。元に戻せません。/.test(await p.textContent('#m-confirm-t')), 'この色をすべて削除 asks in the page: 「青のハイライトを 2 件削除します。元に戻せません。」');
  await shot(p, '05-confirm');
  await p.click('#b-mconfirm-yes');
  await until(async () => (await mstate(p)).record.highlights.length === 2);
  ok((await sizes(f2)).b === 0 && (await mstate(p)).record.highlights.every((h) => h.color === 'y'), 'blue is deleted, yellow kept');
  await p.click('#b-mlist-close'); await p.click('#b-markup');
  await p.evaluate(() => window.__play.markupSaved());

  // ---------------------------------------------------------------- play-only copy and revised copy
  console.log('versions');
  await p.click('#b-close');
  const f3 = await openBook(p, 'book.play.ega.html');
  await until(async () => (await sizes(f3)).y === 2);
  ok((await sizes(f3)).y === 2, 'the play-only file of the same docId shows the same highlights');
  await p.click('#b-close');
  const f4 = await openBook(p, 'book-rev.play.ega.html');
  await until(async () => (await mstate(p)).missing.length === 1 && (await sizes(f4)).y === 1);
  const st4 = await mstate(p);
  ok((await sizes(f4)).y === 1 && st4.missing.length === 1 && st4.record.highlights.length === 2, `revised lesson: the moved sentence is re-attached; the rewritten one is kept as not found (not deleted) ${JSON.stringify(await sizes(f4))} ${JSON.stringify(st4.missing)}`);
  await p.click('#b-markup'); await p.click('#b-mlist');
  ok((await p.textContent('#m-list')).includes('場所が見つからないハイライト') && (await p.textContent('#m-list')).includes('ファイルが修正されて、元の文が見つかりません。'), 'the list shows 「場所が見つからないハイライト」 with its line');
  await shot(p, '06-missing');
  await p.click('#b-mlist-close');

  // ---------------------------------------------------------------- forged requests from the lesson
  console.log('forged');
  const n0 = (await mstate(p)).record.highlights.length;
  await f4.evaluate(() => {
    const t = { section: '', quote: { exact: 'x'.repeat(1001), prefix: '', suffix: '' } };
    parent.postMessage({ egaViewer: 'markup-add', color: 'y', target: t }, '*');
    parent.postMessage({ egaViewer: 'markup-add', color: 'y', docId: 'other', target: { section: '', quote: { exact: 'a', prefix: '', suffix: '' } } }, '*');
    parent.postMessage({ egaViewer: 'markup-add', color: 'r', target: { section: '', quote: { exact: 'a', prefix: '', suffix: '' } } }, '*');
    parent.postMessage({ egaViewer: 'markup-add', color: 'y', target: { section: '', quote: { exact: 'a', prefix: 'p'.repeat(33), suffix: '' } } }, '*');
  });
  await sleep(scaled(300));
  ok((await mstate(p)).record.highlights.length === n0, 'requests with a quote over 1,000 characters, an extra member (docId), an unknown colour or a long prefix are ignored');
  // more hostile shapes (dev review): non-string ids, __proto__ / constructor keys, an oversize or broken status
  const before4 = JSON.stringify((await mstate(p)).record.highlights);
  await f4.evaluate(() => {
    const P = (m) => parent.postMessage(m, '*');
    P({ egaViewer: 'markup-set', id: 123, color: 'y' }); P({ egaViewer: 'markup-set', id: { toString: null }, color: 'p' });
    P({ egaViewer: 'markup-del', id: 42 }); P({ egaViewer: 'markup-del', id: ['h-1'] }); P({ egaViewer: 'markup-del', id: null });
    P(JSON.parse('{"egaViewer":"markup-add","color":"y","target":{"section":"","quote":{"exact":"平均","prefix":"","suffix":""},"__proto__":{"polluted":1}}}'));
    P(JSON.parse('{"egaViewer":"markup-add","color":"y","__proto__":{"polluted":1},"target":{"section":"","quote":{"exact":"平均","prefix":"","suffix":""}}}'));
    P(JSON.parse('{"egaViewer":"markup-add","color":"y","constructor":{"prototype":{"polluted":1}},"target":{"section":"","quote":{"exact":"平均","prefix":"","suffix":""}}}'));
    const big = {}; for (let i = 0; i < 600; i++) big['s-' + i] = 'x';
    P({ egaViewer: 'markup-status', missing: [], sections: big });
    P({ egaViewer: 'markup-status', sections: { a: 'b' } });
    P({ egaViewer: 'markup-status', missing: 'h-1', sections: {} });
    P(JSON.parse('{"egaViewer":"markup-status","missing":[],"sections":{"__proto__":"x","constructor":"y","toString":"z"}}'));
  });
  await sleep(scaled(400));
  ok(JSON.stringify((await mstate(p)).record.highlights) === before4 && await p.evaluate(() => ({}).polluted === undefined && Object.prototype.polluted === undefined && typeof ({}).toString === 'function'),
    'non-string ids on set and del, __proto__ / constructor members, an oversize sections map and a status without a list change nothing and pollute nothing');
  // the meanings a learner gives colours stay in the page: the frame gets the plain colour words
  await p.click('#b-mlist');   // the bar is still open from the list check above
  await f4.evaluate(() => { window.__seen = []; addEventListener('message', (e) => { if (e.data && e.data.egaViewer === 'markup-load') window.__seen.push(JSON.stringify(e.data.words)); }); });
  await p.fill('#m-list .m-colour:nth-child(1) input', '秘密の意味'); await p.press('#m-list .m-colour:nth-child(1) input', 'Enter'); await p.click('#m-list h2');
  await sleep(scaled(300));
  const seen = await f4.evaluate(() => window.__seen);
  ok(seen.length > 0 && seen.every((w) => !w.includes('秘密の意味')), `a colour's meaning is not sent into the lesson's frame (${seen.length} loads seen)`);
  await p.fill('#m-list .m-colour:nth-child(1) input', ''); await p.press('#m-list .m-colour:nth-child(1) input', 'Enter');
  await p.click('#b-mlist-close');
  await p.click('#b-markup');
  await p.evaluate(() => window.__play.markupSaved());

  // ---------------------------------------------------------------- 共有の端末 asks before it deletes saved highlights
  console.log('shared switch');
  await p.click('#b-close');
  const count = () => p.evaluate(() => new Promise((res) => { const o = indexedDB.open('egatari-viewer-notes'); o.onsuccess = () => { const g = o.result.transaction('lessons').objectStore('lessons').getAll(); g.onsuccess = () => res(g.result.reduce((n, r) => n + r.highlights.length, 0)); }; }));
  await p.click('#shared');
  await until(() => p.isVisible('#m-confirm'));
  ok((await p.textContent('#m-confirm-t')) === 'この端末に保存したハイライト（1 つのファイル、2 件）も削除します。元に戻せません。' && (await p.textContent('#b-mconfirm-yes')) === '削除して切り替える',
    `turning 共有の端末 on asks first, with the counts (${await p.textContent('#m-confirm-t')})`);
  await shot(p, '10-shared-ask');
  await p.click('#b-mconfirm-no');
  ok(!(await p.isChecked('#shared')) && (await count()) === 2, 'やめる: the switch stays off and the highlights stay');
  await p.click('#shared'); await until(() => p.isVisible('#m-confirm')); await p.click('#b-mconfirm-yes');
  await until(async () => (await count()) === 0);
  ok(await p.isChecked('#shared') && (await count()) === 0, '消して切り替える: shared device on, the saved highlights deleted');
  await ctx.close(); }

// ---------------------------------------------------------------- 5b. the 2,000 cap: a stored record over it is cut, and no add goes past it
console.log('cap');
{ const { c, p } = await page(null);
  let f = await openBook(p, 'book.ega.html');
  const docId = (await mstate(p)).docId;
  await p.evaluate((docId) => new Promise((res) => {
    const hs = Array.from({ length: 2100 }, (_, i) => ({ id: 'h-' + i.toString(16).padStart(6, '0'), color: 'ypb'[i % 3], target: { section: '', quote: { exact: '平均', prefix: '', suffix: '' } }, created: '2026-11-10T00:00:00Z', modified: '2026-11-10T00:00:00Z' }));
    const o = indexedDB.open('egatari-viewer-notes', 1); o.onupgradeneeded = () => o.result.createObjectStore('lessons', { keyPath: 'docId' });
    o.onsuccess = () => { const t = o.result.transaction('lessons', 'readwrite'); t.objectStore('lessons').put({ docId, madeOn: {}, highlights: hs }); t.oncomplete = () => res(); };
  }), docId);
  await p.click('#b-close'); f = await openBook(p, 'book.ega.html');
  await until(async () => (await mstate(p)).record.highlights.length === 2000);
  ok((await mstate(p)).record.highlights.length === 2000, 'a stored record over the cap is cut to 2,000 when the lesson opens');
  await f.evaluate(() => { for (let i = 0; i < 50; i++) parent.postMessage({ egaViewer: 'markup-add', color: 'y', target: { section: '', quote: { exact: '中央値', prefix: '', suffix: '' } } }, '*'); });
  await until(async () => /2000 件まで/.test(await p.textContent('#sr')));
  ok((await mstate(p)).record.highlights.length === 2000 && /2000 件まで/.test(await p.textContent('#sr')), 'a flood of adds past the cap adds nothing and says so (「ハイライトは 1 つのファイルに 2000 件までです。…」)');
  await c.close(); }

// ---------------------------------------------------------------- 6a. 暗記 over ruby and a display equation
console.log('ruby and math');
{ const { c, p } = await page(null);
  const f = await openBook(p, 'book.ega.html');
  await select(f, '代表値を', '代表値'); await until(async () => !!(await popup(f))); await press(f, 'y');
  await f.evaluate(async () => { const m = document.querySelector('#egatari-article .egatari-math'); m.scrollIntoView({ block: 'center' });
    // as in select(): let the scroll settle first, or a late scroll event closes the window (backlog #206)
    await new Promise((res) => { let last = performance.now(); const on = () => { last = performance.now(); }; addEventListener('scroll', on, true);
      const tick = () => { if (performance.now() - last > 150) { removeEventListener('scroll', on, true); res(); } else requestAnimationFrame(tick); };
      requestAnimationFrame(() => requestAnimationFrame(tick)); });
    const r = document.createRange(); r.selectNodeContents(m); getSelection().removeAllRanges(); getSelection().addRange(r); });
  await until(async () => !!(await popup(f))); await press(f, 'b');
  await until(async () => (await mstate(p)).record.highlights.length === 2);
  await p.click('#b-markup'); await redrawn(f, () => p.click('#b-recall'));
  const ids = (await mstate(p)).record.highlights.map((h) => h.id);
  const look = (sel) => lookAt(f, sel);
  await look('#egatari-article ruby');
  const r0 = await f.evaluate((ids) => { const L = document.querySelector('[data-egatari-viewer=layer]').shadowRoot; const rt = [...document.querySelectorAll('#egatari-article ruby rt')].find((x) => x.textContent === 'だいひょうち').getBoundingClientRect();
    return [...L.querySelectorAll(`.g[data-id="${ids[0]}"] .m`)].map((e) => e.getBoundingClientRect()).some((b) => b.left <= rt.left + 1 && b.right >= rt.right - 1 && b.top <= rt.top + 1 && b.bottom >= rt.bottom - 1); }, ids);
  await shot(p, '12a-recall-ruby');
  await look('#egatari-article .egatari-math');
  const r = await f.evaluate((ids) => {
    const L = document.querySelector('[data-egatari-viewer=layer]').shadowRoot;
    const bands = (id) => [...L.querySelectorAll(`.g[data-id="${id}"] .m`)].map((e) => e.getBoundingClientRect());
    const eq = document.querySelector('#egatari-article .egatari-math .katex-display, #egatari-article .egatari-math .katex').getBoundingClientRect();
    return { eqBands: bands(ids[1]).length, eqBox: bands(ids[1])[0] && { w: Math.round(bands(ids[1])[0].width), eqW: Math.round(eq.width) } };
  }, ids);
  ok(r0, '暗記 over a ruby base also hides its reading (furigana)');
  ok(r.eqBands === 1, `暗記 over a display equation is one band, not a band per symbol (${r.eqBands} band(s), ${JSON.stringify(r.eqBox)})`);
  await shot(p, '12b-recall-math');
  await c.close(); }

// ---------------------------------------------------------------- 6b. split view (slides and book): 暗記 leaves the slide pane alone
// ---------------------------------------------------------------- 6b. a ruby segment is one unit (annotations.md, Highlight record, "Ruby.")
console.log('ruby segments');
{ const { c, p } = await page(null);
  const f = await openBook(p, 'ruby.ega.html');
  // a reading written per character inside one <ruby> (HTML allows it; a lesson may have it): 立方 → 立<rt>りっ</rt>方<rt>ぽう</rt>
  await f.evaluate(() => { const s = [...document.querySelectorAll('#egatari-article p')].find((x) => x.textContent.includes('を求める話もある')); const q = document.createElement('p'); q.id = 'rippo'; q.innerHTML = '<ruby>立<rt>りっ</rt>方<rt>ぽう</rt></ruby>体の話。'; s.after(q); });
  const quotes = async () => (await mstate(p)).record.highlights.map((h) => h.target.quote.exact);
  const add = async (from, to, ctx) => { const col = 'y'; const n = (await quotes()).length; await select(f, from, to, ctx); await until(async () => !!(await popup(f))); await press(f, col); await until(async () => (await quotes()).length === n + 1); await f.evaluate(() => getSelection().removeAllRanges()); return (await quotes())[n]; };
  const cases = [['代表', '代表', '代表値', 'the start of a group-ruby word (代表 of 代表値)'], ['表値', '表値', '代表値', 'the end of it (表値)'], ['表', '表', '代表値', 'its middle (表)'],
    ['値を', '1 つ', '代表値を 1 つ', 'a selection running out of it (値を 1 つ)'], ['方', '方', '方', 'one character of mono ruby (one <ruby> each: 方 of 平方根)'], ['平方', '平方', '平方', 'two of them (平方)'],
    ['方体', '方体', '方体', 'mono ruby inside one <ruby> (方 of 立方体, with the text after it)']];
  for (const [a, b, want, what] of cases) { const got = await add(a, b, a.startsWith('値') || /[代表]/.test(a) ? '代表値を 1 つ' : ''); ok(got === want, `ruby: a selection at ${what} is stored as 「${want}」 (${got})`); }
  // painting: a highlighted segment takes its own reading only, as one box with its base (only highlights near the screen are drawn)
  const segAt = (sel) => lookAt(f, sel).then(() => f.evaluate(() => { const L = document.querySelector('[data-egatari-viewer=layer]').shadowRoot;
    const rts = [...document.querySelectorAll('#egatari-article ruby rt')], R = (t) => rts.find((x) => x.textContent === t).getBoundingClientRect();
    const boxes = [...L.querySelectorAll('.h')].map((e) => e.getBoundingClientRect());
    const covers = (b, r) => b.left <= r.left + 1 && b.right >= r.right - 1 && b.top <= r.top + 1 && b.bottom >= r.bottom - 1;
    const base = (() => { const rb = rts.find((x) => x.textContent === 'だいひょうち').parentElement, r = document.createRange(); r.setStart(rb.firstChild, 0); r.setEnd(rb.firstChild, 3); return r.getBoundingClientRect(); })();
    const both = boxes.filter((b) => covers(b, base) && covers(b, R('だいひょうち'))).length;
    return { both, rippo: boxes.some((b) => covers(b, R('りっ'))), poo: boxes.some((b) => covers(b, R('ぽう'))) }; }));
  const seg = { both: (await segAt('#egatari-article ruby')).both, ...(({ rippo, poo }) => ({ rippo, poo }))(await segAt('#rippo ruby')) };
  ok(seg.both >= 1, `ruby: 代表値 and its reading だいひょうち are painted as one box (${seg.both})`);
  ok(seg.poo && !seg.rippo, `ruby: 方 of 立方 takes its own reading ぽう, not りっ (${JSON.stringify(seg)})`);
  // 暗記: one band over the word and its reading; a tap reveals it whole (the other highlights over 代表値 deleted first)
  await f.evaluate(() => getSelection().removeAllRanges());
  const H = (await mstate(p)).record.highlights, first = H[0].id;
  await f.evaluate((ids) => ids.forEach((id) => parent.postMessage({ egaViewer: 'markup-del', id }, '*')), H.slice(1, 4).map((h) => h.id));
  await until(async () => (await mstate(p)).record.highlights.length === H.length - 3);
  await p.click('#b-markup'); await redrawn(f, () => p.click('#b-recall'));
  await lookAt(f, '#egatari-article ruby');
  const band = await f.evaluate((id) => { const L = document.querySelector('[data-egatari-viewer=layer]').shadowRoot, ms = [...L.querySelectorAll(`.g[data-id="${id}"] .m`)];
    const rt = [...document.querySelectorAll('#egatari-article ruby rt')].find((x) => x.textContent === 'だいひょうち'), rb = rt.parentElement, r = document.createRange(); r.setStart(rb.firstChild, 0); r.setEnd(rb.firstChild, 3);
    const b = ms[0] && ms[0].getBoundingClientRect(), t = rt.getBoundingClientRect(), w = r.getBoundingClientRect();
    return { n: ms.length, covers: !!b && b.left <= Math.min(t.left, w.left) + 1 && b.right >= Math.max(t.right, w.right) - 1 && b.top <= t.top + 1 && b.bottom >= w.bottom - 1, x: b ? b.left + 4 : 0, y: b ? (b.top + b.bottom) / 2 : 0 }; }, first);
  ok(band.n === 1 && band.covers, `暗記 over 代表値: one band over the word and its reading together (${band.n} band(s), covers ${band.covers})`);
  await tapAt(p, band.x, band.y);
  ok(await until(() => f.evaluate((id) => !document.querySelector('[data-egatari-viewer=layer]').shadowRoot.querySelector(`.g[data-id="${id}"]`), first)), 'a tap on it reveals the whole word and its reading');
  await p.click('#b-recall'); await p.click('#b-markup');
  // a record made before the rule, its quote ending inside 代表値 (「代表」): re-attached, painted as the whole word, and rewritten once
  // to 「代表値」 with the same id, colour and created
  await p.evaluate(() => window.__play.markupSaved());
  const legacy = await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('egatari-viewer-notes'); o.onsuccess = () => { const st = o.result.transaction('lessons', 'readwrite').objectStore('lessons'); const g = st.getAll(); g.onsuccess = () => {
    const rec = g.result[0]; rec.highlights = rec.highlights.slice(0, 1); const h = rec.highlights[0]; h.target.quote.exact = '代表'; h.target.quote.suffix = '値を 1 つ選ぶ話は'; h.color = 'p'; h.created = h.modified = '2026-11-01T00:00:00Z';
    st.put(rec).onsuccess = () => res(JSON.parse(JSON.stringify(h))); }; }; }));
  await p.reload(); await p.waitForSelector('html[data-ready]');
  const f2 = await openBook(p, 'ruby.ega.html');
  await until(async () => (await mstate(p)).record.highlights[0]?.target.quote.exact === '代表値');
  const h2 = (await mstate(p)).record.highlights[0];
  ok(h2.target.quote.exact === '代表値' && h2.id === legacy.id && h2.color === 'p' && h2.created === legacy.created && (await mstate(p)).missing.length === 0,
    `a record made before the rule (「代表」) re-attaches and is rewritten to 「代表値」, same id, colour and created (${h2.target.quote.exact}, ${h2.id === legacy.id}, ${h2.color}, ${h2.created})`);
  await until(async () => (await sizes(f2)).p === 1);
  ok((await sizes(f2)).p === 1, 'and it is painted');
  await p.evaluate(() => window.__play.markupSaved());
  const stored = await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('egatari-viewer-notes'); o.onsuccess = () => { const g = o.result.transaction('lessons').objectStore('lessons').getAll(); g.onsuccess = () => res(g.result[0].highlights[0].target.quote.exact); }; }));
  ok(stored === '代表値', `the rewritten quote is kept in this browser (${stored})`);
  // the rewrite is only ever wider: a widen request that does not hold the old quote is refused
  await f2.evaluate((id) => parent.postMessage({ egaViewer: 'markup-widen', list: [{ id, target: { section: '', quote: { exact: 'まったく別の文', prefix: '', suffix: '' } } }] }, '*'), legacy.id);
  await sleep(scaled(300));
  ok((await mstate(p)).record.highlights[0].target.quote.exact === '代表値', 'a widen request whose quote does not hold the old one is ignored');
  await c.close(); }

console.log('split');
{ const { c, p } = await page(null);
  const f = await openBook(p, 'book.ega.html');
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'split' }, '*'));
  await until(() => f.evaluate(() => DECK.panes.state().layout === 'split'));
  await select(f, '外れ値に', '引っぱられるが'); await until(async () => !!(await popup(f))); await press(f, 'y');
  await select(f, '代表値を', '1 つ選ぶ'); await until(async () => !!(await popup(f))); await press(f, 'b');
  await p.click('#b-markup'); await redrawn(f, () => p.click('#b-recall'));
  const r = await f.evaluate(() => {
    const st = DECK.panes.state(), text = document.getElementById('deck-text').getBoundingClientRect();
    const host = document.querySelector('[data-egatari-viewer=layer]');
    const els = host ? [...host.shadowRoot.querySelectorAll('.mk .m, .mk .k, .h')].map((e) => e.getBoundingClientRect()).filter((b) => b.width > 1) : [];
    const outside = els.filter((b) => b.left < text.left - 1 || b.right > text.right + 1).length;   // the layer scrolls with the book: only the sides matter
    const sx = text.left > innerWidth / 2 ? text.left / 2 : (text.right + innerWidth) / 2;   // the middle of the slide side
    const hit = document.elementFromPoint(sx, innerHeight / 2);
    return { layout: st.layout, n: els.length, outside, onSlide: hit === host };
  });
  ok(r.layout === 'split' && r.n > 0 && r.outside === 0 && !r.onSlide, `split view with 暗記 on: the bands stay inside the book's pane, nothing of the markup over the slides (${JSON.stringify(r)})`);
  const s0 = await f.evaluate(() => DECK.state());
  await p.keyboard.press('ArrowRight'); await until(() => f.evaluate((s0) => { const s = DECK.state(); return s.slide * 100 + s.step > s0.slide * 100 + s0.step; }, s0));
  const s1 = await f.evaluate(() => DECK.state());
  ok(s1.slide * 100 + s1.step > s0.slide * 100 + s0.step, `with the markup bar open and 暗記 on, → still moves the lesson on (${s0.slide}.${s0.step} → ${s1.slide}.${s1.step})`);
  await shot(p, '11-split-recall');
  // slides only, 暗記 still on: the book is not on screen, so no band and nothing of the markup over the slide
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'slides' }, '*'));
  await until(() => f.evaluate(() => DECK.panes.state().layout === 'slides')); await sleep(scaled(300));
  const so = await f.evaluate(() => { const host = document.querySelector('[data-egatari-viewer=layer]'); const vis = host ? [...host.shadowRoot.querySelectorAll('.mk .m, .mk .k, .h')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1; }).length : 0; return { vis, hit: document.elementFromPoint(innerWidth / 2, innerHeight / 2) === host }; });
  const t0 = await f.evaluate(() => DECK.state());
  await p.keyboard.press('ArrowRight'); await until(() => f.evaluate((t0) => { const s = DECK.state(); return s.slide * 100 + s.step > t0.slide * 100 + t0.step; }, t0));
  const t1 = await f.evaluate(() => DECK.state());
  ok(so.vis === 0 && !so.hit && t1.slide * 100 + t1.step > t0.slide * 100 + t0.step, `slides only with 暗記 on: no band shown, nothing over the slide, → moves on (${JSON.stringify(so)})`);
  await c.close(); }

// ---------------------------------------------------------------- 7. shared device
console.log('shared');
{ const { c, p } = await page();
  await p.check('#shared');
  const f = await openBook(p, 'book.ega.html');
  await p.click('#b-markup');
  ok(await p.isVisible('#markup-note') && (await p.textContent('#markup-note')) === '共有の端末なので、ハイライトは保存されません。', 'shared device: the bar says highlights are not saved');
  await select(f, '外れ値に', '引っぱられるが'); await until(async () => !!(await popup(f))); await press(f, 'p');
  await until(async () => (await mstate(p)).record.highlights.length === 1);
  await sleep(scaled(300));
  const n = await p.evaluate(() => new Promise((res) => { const o = indexedDB.open('egatari-viewer-notes'); o.onsuccess = () => { const d = o.result; if (!d.objectStoreNames.contains('lessons')) return res(0); const g = d.transaction('lessons').objectStore('lessons').count(); g.onsuccess = () => res(g.result); }; o.onerror = () => res(0); }));
  ok(n === 0, 'shared device: nothing is written to this device');
  await shot(p, '07-shared');
  await c.close(); }

// ---------------------------------------------------------------- 8. dark scheme and a phone (shots; the bar fits)
console.log('dark and phone');
for (const [scheme, vp, name] of [['dark', { width: 1280, height: 800 }, '08-bar-dark'], ['light', { width: 375, height: 667 }, '09-phone']]) {
  const c = await browser.newContext({ locale: 'ja-JP', viewport: vp, colorScheme: scheme, serviceWorkers: 'block', hasTouch: vp.width < 500 });
  const { p } = await page(c, scheme);
  const f = await openBook(p, 'book.ega.html');
  const sv = await select(f, '外れ値に', '引っぱられるが'); let pw = null; await until(async () => (pw = await popup(f)));
  if (vp.width < 500) { const pane = await f.evaluate(() => document.getElementById('egatari-article').closest('.dx-body').getBoundingClientRect().bottom);
    ok(pw && await f.evaluate(() => matchMedia('(pointer: coarse)').matches) && pw.bottom >= pane - 20 && pw.top > sv.bottom + 72, `${name}: on a touch screen the window is docked at the bottom of the book's pane, away from the selection and the system menu next to it (${pw && pw.top}–${pw && pw.bottom}, pane bottom ${pane}, selection bottom ${sv.bottom})`); }
  if (vp.width < 500) {
    ok(pw.label === '選んだ字に色を付ける' && pw.close, `${name}: the docked window is named 「選んだ字に色を付ける」 and has ×`);
    await press(f, 'close'); await until(async () => !(await popup(f)));
    ok(!(await popup(f)) && await f.evaluate(() => !getSelection().isCollapsed), `${name}: × closes it and keeps the selection`);
    // something of the lesson's own where the window would dock (the player's bar, captions): the window goes above it
    await f.evaluate(() => { const b = document.getElementById('egatari-article').closest('.dx-body').getBoundingClientRect(); const d = document.createElement('div'); d.id = 'fake-bar'; d.style.cssText = `position:fixed;left:0;right:0;top:${b.bottom - 70}px;height:70px;background:#333;z-index:30`; document.body.appendChild(d); });
    await select(f, '中央値は', '引っぱられにくい'); let pb = null; await until(async () => (pb = await popup(f)));
    const barTop = await f.evaluate(() => document.getElementById('fake-bar').getBoundingClientRect().top);
    ok(pb && pb.bottom <= barTop, `${name}: with a bar of the lesson's own at the bottom, the docked window sits above it (${pb && pb.bottom} ≤ ${barTop})`);
    await f.evaluate(() => document.getElementById('fake-bar').remove());
  }
  await press(f, 'y');
  const h0 = (await (await p.$('#lesson')).boundingBox());
  await p.click('#b-markup'); await p.click('#b-recall');
  const h1 = (await (await p.$('#lesson')).boundingBox());
  ok(h0.y === h1.y && h0.height === h1.height, `${name}: the bar stays one row; the lesson's frame does not move (${h0.y}/${h0.height} → ${h1.y}/${h1.height})`);
  const over = await p.evaluate(() => document.documentElement.scrollWidth > innerWidth || [...document.querySelectorAll('#markup-bar button, #b-markup')].some((b) => b.getBoundingClientRect().right > innerWidth));
  ok(!over, `${name}: the markup bar fits the width (${vp.width} px)`);
  await shot(p, name);
  await c.close();
}

// ---------------------------------------------------------------- 9. the window flips above near the bottom (touch); print; cost at the 2000 cap
console.log('flip, print, cost');
{ const c = await browser.newContext({ locale: 'ja-JP', viewport: { width: 375, height: 667 }, serviceWorkers: 'block', hasTouch: true });
  const { p } = await page(c);
  const f = await openBook(p, 'book.ega.html');
  // a selection near the bottom of the screen: no room below, so the window goes above it
  const near = await f.evaluate(() => {
    const a = document.getElementById('egatari-article'), body = a.closest('.dx-body');
    const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT); let n; while ((n = w.nextNode())) if (n.data.includes('中央値は')) break;
    const i = n.data.indexOf('中央値は'), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + 4);
    body.scrollTop += r.getBoundingClientRect().bottom - (innerHeight - 24);
    getSelection().removeAllRanges(); getSelection().addRange(r);
    const b = r.getBoundingClientRect(); return { top: b.top, bottom: b.bottom };
  });
  let w = null; await until(async () => (w = await popup(f)));
  const paneTop = await f.evaluate(() => document.getElementById('egatari-article').closest('.dx-body').getBoundingClientRect().top);
  ok(w && w.top <= paneTop + 20 && w.bottom < near.top - 72, `touch, a selection near the bottom: the window is docked at the top of the book's pane (${w && w.top}–${w && w.bottom}, pane top ${paneTop}, selection top ${near.top})`);
  await press(f, 'y'); await until(async () => (await sizes(f)).y === 1);
  await p.emulateMedia({ media: 'print' });
  ok(await f.evaluate(() => getComputedStyle(document.querySelector('[data-egatari-viewer=layer]')).display === 'none'), 'print: the markup layer is not printed (stage 1)');
  await p.emulateMedia({ media: 'screen' });
  ok(await f.evaluate(() => { const h = document.querySelector('[data-egatari-viewer=layer]'); const r = h.shadowRoot; const text = [...r.querySelectorAll('*:not(style)')].map((e) => [...e.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('')).join('');
    const s = getSelection(); s.selectAllChildren(h.parentElement); const copied = s.toString(); s.removeAllRanges(); s.selectAllChildren(document.getElementById('egatari-article')); const art = s.toString(); s.removeAllRanges();
    return h.textContent === '' && text === '' && copied.trim() === art.trim(); }), 'copy: the layer holds no text, so copying the book copies the book\'s text only');
  // cost: 2000 highlights (the cap) over the book, then a font change: the time of the redraw
  const N = 2000;
  const list = await f.evaluate((N) => {
    const a = document.getElementById('egatari-article'); const w = document.createTreeWalker(a, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('rt,rp,.katex-mathml') ? 2 : 1) });
    let s = '', n; while ((n = w.nextNode())) s += n.data;
    const out = []; const step = Math.max(1, Math.floor((s.length - 40) / N));
    for (let k = 0; out.length < N; k = (k + step) % (s.length - 40)) { const ex = s.slice(k + 8, k + 14); if (!ex.trim()) { k++; continue; } out.push({ id: 'h-' + String(out.length).padStart(6, '0'), color: 'ypb'[out.length % 3], target: { section: '', quote: { exact: ex, prefix: s.slice(k, k + 8), suffix: s.slice(k + 14, k + 22) } } }); }
    return out;
  }, N);
  await p.evaluate((list) => document.getElementById('lesson').contentWindow.postMessage({ egaViewer: 'markup-load', list, words: {}, view: { hidden: [], recall: false, recallColors: ['y', 'p', 'b'], bar: false } }, '*'), list);
  await until(async () => ((await sizes(f)).y + (await sizes(f)).p + (await sizes(f)).b) > 100, 15000);
  const times = [], layouts = [];
  for (const fs of ['22px', '26px', '20px']) { await f.evaluate((fs) => { document.getElementById('deck-text').style.fontSize = fs; document.querySelector('[data-egatari-viewer=layer]').removeAttribute('data-ms'); }, fs); await until(() => f.evaluate(() => document.querySelector('[data-egatari-viewer=layer]').hasAttribute('data-ms')), 5000); times.push(+(await f.evaluate(() => document.querySelector('[data-egatari-viewer=layer]').getAttribute('data-ms')))); }
  const placed = await f.evaluate(() => document.querySelector('[data-egatari-viewer=layer]').shadowRoot.querySelectorAll('.h').length);
  console.log(`  cost: ${N} highlights (${placed} boxes), redraw after a font change: ${times.join(' / ')} ms `);
  // only the highlights near the screen are drawn; scrolling far draws the ones there
  const before = await f.evaluate(() => [...document.querySelector('[data-egatari-viewer=layer]').shadowRoot.querySelectorAll('.h')].map((e) => e.getAttribute('data-id')));
  await f.evaluate(() => { const b = document.getElementById('egatari-article').closest('.dx-body'); b.scrollTop = b.scrollHeight; });
  // wait for the layer to redraw at the new place: boxes on screen, the same set two frames running
  const onScreen = () => f.evaluate(() => [...document.querySelector('[data-egatari-viewer=layer]').shadowRoot.querySelectorAll('.h')].filter((e) => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }).map((e) => e.getAttribute('data-id')).join());
  { let prev = null; await until(async () => { const now = await onScreen(); const done = now !== '' && now === prev; prev = now; return done; }, 15000); }
  const after = await f.evaluate(() => { const r = document.querySelector('[data-egatari-viewer=layer]').shadowRoot; const vis = [...r.querySelectorAll('.h')].filter((e) => { const b = e.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }); return { ids: [...r.querySelectorAll('.h')].map((e) => e.getAttribute('data-id')), visible: vis.length }; });
  ok(new Set(before).size < N && after.visible > 0 && after.ids.some((id) => !before.includes(id)), `only highlights near the screen are drawn (${new Set(before).size} of ${N}); scrolling to the end draws the ones there (${after.visible} boxes on screen)`);
  // 50 ms on a desktop; a shared CI runner is slower and uneven, so there the bound is looser (the number is printed either way)
  const LIMIT = process.env.CI ? 150 : 50;
  ok(Math.min(...times) < LIMIT, `at the ${N} cap a redraw after a font change takes under ${LIMIT} ms${process.env.CI ? ' (CI runner; 50 ms on a desktop)' : ''} (${times.join(' / ')} ms)`);
  await c.close(); }

// ---------------------------------------------------------------- 10. tables, figures and inline math: a box never spans two cells
console.log('tables, figures and inline math (handoff #212)');
{ const { c, p } = await page();
  await p.setInputFiles('#file', FIX['cells.ega.html']);
  const f = await lesson(p);
  await until(() => p.isVisible('#b-markup'));
  // select in `root` from the start of `from` to the end of `to` (ruby readings and MathML left out), and colour it from the window
  const mark = async (root, from, to, color = 'y') => {
    const had = (await mstate(p)).record.highlights.length;
    const got = await f.evaluate(([root, from, to]) => {
      const el = document.querySelector(root), w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, { acceptNode: (n) => (n.parentElement.closest('rt,rp,.katex-mathml,script,style,[aria-live]') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT) });
      const at = []; let s = '', n; while ((n = w.nextNode())) { for (let i = 0; i < n.data.length; i++) at.push([n, i]); s += n.data; }
      const i = s.indexOf(from), j = s.indexOf(to, i) + to.length; if (i < 0 || j < to.length) return null;
      at[i][0].parentElement.scrollIntoView({ block: 'center' });
      const r = document.createRange(); r.setStart(at[i][0], at[i][1]); r.setEnd(at[j - 1][0], at[j - 1][1] + 1);
      const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); return r.toString();
    }, [root, from, to]);
    if (got === null) throw new Error(`cells: “${from}” to “${to}” is not in ${root}`);
    await until(async () => (await popup(f)));
    await press(f, color);
    await until(async () => (await mstate(p)).record.highlights.length === had + 1);
    return (await mstate(p)).record.highlights.at(-1).id;
  };
  // the boxes of highlight `id` (or its 暗記 bands), and for each the cells (`cells`: a selector) whose text it touches
  const boxes = (id, cells, sel = '.h') => f.evaluate(([id, cells, sel]) => {
    const bs = [...document.querySelectorAll('[data-egatari-viewer]')].flatMap((h) => (h.shadowRoot ? [...h.shadowRoot.querySelectorAll(sel === '.m' ? `.g[data-id="${id}"] .m` : `${sel}[data-id="${id}"]`)] : [])).map((e) => e.getBoundingClientRect());
    const own = [...document.querySelectorAll(cells)].map((e) => { const r = document.createRange(); r.selectNodeContents(e); return [e.id || e.textContent.trim().slice(0, 12), e.ownerSVGElement ? [e.getBoundingClientRect()] : [...r.getClientRects()]]; }).filter((x) => x[1].length && x[1][0].width > 0);
    return bs.map((b) => ({ w: Math.round(b.width), h: Math.round(b.height), on: own.filter(([, rs]) => rs.some((q) => Math.min(b.right, q.right) - Math.max(b.left, q.left) > 2 && Math.min(b.bottom, q.bottom) - Math.max(b.top, q.top) > 2)).map((x) => x[0]) }));
  }, [id, cells, sel]);
  const perCell = (bs, want) => bs.length > 0 && bs.every((b) => b.on.length === 1) && [...new Set(bs.map((b) => b.on[0]))].sort().join() === [...want].sort().join();
  const settled = async (id, cells, want, sel) => { let bs; await until(async () => perCell(bs = await boxes(id, cells, sel), want), 3000); return bs; };
  const slide = async (key, step) => { await f.evaluate(([key, step]) => { const i = [...document.querySelectorAll('#stage > .slide')].findIndex((s) => s.id === key); DECK.go(i, step, false); }, [key, step]); await until(() => f.evaluate((key) => document.querySelector('#stage > .slide.active').id === key, key)); };
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'slides' }, '*'));
  await slide('s-tb7k2m', 0);
  const T = '#s-tb7k2m th, #s-tb7k2m td', made = [];
  for (const [from, to, want, n, what] of [['四月', '五月の数', ['c-a', 'c-b'], 2, 'two cells of one row'], ['店の名前', '四月の数', ['c-span', 'c-a'], 2, 'a cell with rowspan and the one next to it'], ['百二十', '入れておく', ['c-c', 'c-d'], 0, 'a cell next to a wrapped one'], ['四月の数', '百二十', ['c-a', 'c-b', 'c-c'], 3, 'cells of two rows']]) {
    const id = await mark('#s-tb7k2m table', from, to), bs = await settled(id, T, want);
    ok(perCell(bs, want) && (!n || bs.length === n), `slide table, ${what}: each box is on one cell (${JSON.stringify(bs)})`); made.push([id, want]);
  }
  { const id = await mark('#c-p', '行内の', 'を含む文', 'p'), bs = await boxes(id, '#c-p');
    ok(bs.length === 1, `slide: a line with emphasis, ruby and inline math with sub- and superscripts and a fraction stays one box (${JSON.stringify(bs)})`); }
  await shot(p, '12-table');
  // 暗記 over cells
  await p.click('#b-markup'); await p.click('#b-recall');
  { const [id, want] = made[0], bs = await settled(id, T, want, '.m'); ok(perCell(bs, want), `slide table: each 暗記 band is on one cell (${JSON.stringify(bs)})`); }
  await p.click('#b-recall'); await p.click('#b-markup');
  // a flow chart: the words of each box apart; and coming back to the slide, the highlight comes with the words
  await slide('s-fw4n8q', 1);
  const FT = '#s-fw4n8q m-flow svg text';
  await until(() => f.evaluate((FT) => [...document.querySelectorAll(FT)].filter((t) => t.textContent.trim()).every((t) => { for (let e = t; e && e.id !== 's-fw4n8q'; e = e.parentElement) if (+getComputedStyle(e).opacity < 0.99) return false; return true; }), FT));
  { const want = ['落ち着きたい', '静かな席', '席の数'], id = await mark('#s-fw4n8q m-flow', '落ち着きたい', '席の数'), bs = await settled(id, FT, want);
    ok(perCell(bs, want) && bs.length === 3, `flow chart: each box is on the words of one node (${JSON.stringify(bs)})`);
    await shot(p, '13-flow');
    await slide('s-tb7k2m', 0); await until(async () => (await boxes(id, FT)).length === 0);
    // play the step in (not a jump to its end): time from the words being visible to their highlight
    const late = await f.evaluate(async ([id, FT]) => {
      const i = [...document.querySelectorAll('#stage > .slide')].findIndex((s) => s.id === 's-fw4n8q');
      DECK.go(i, 0, false); DECK.next();
      const words = [...document.querySelectorAll(FT)].filter((t) => t.textContent.trim());
      const seen = () => words.every((t) => { for (let e = t; e && e.id !== 's-fw4n8q'; e = e.parentElement) if (+getComputedStyle(e).opacity < 0.5) return false; return true; });
      const painted = () => [...document.querySelectorAll('[data-egatari-viewer]')].reduce((n, h) => n + (h.shadowRoot ? h.shadowRoot.querySelectorAll(`.h[data-id="${id}"]`).length : 0), 0) === words.length;
      let a = 0; const t0 = performance.now();
      for (;;) { await new Promise((r) => requestAnimationFrame(r)); const t = performance.now(); if (!a && seen()) a = t; if (a && painted()) return Math.round(t - a); if (t - t0 > 12000) return a ? 99999 : -1; }
    }, [id, FT]);
    ok(late >= 0 && late < scaled(500), `flow chart played in: the highlight comes with the words (${late} ms after them)`); }
  // a part of a figure's words: WebKit measures it at the wrong height (seen on the owner's iPad). The ruler is the characters' own boxes
  const ruler = (from, root) => f.evaluate(([from, root]) => {
    const t = [...document.querySelectorAll(root + ' svg text')].find((x) => x.textContent.includes(from)), m = t.getScreenCTM(), i0 = t.textContent.indexOf(from); let L = 1e9, T = 1e9, R = -1e9, B = -1e9;
    for (let i = i0; i < i0 + from.length; i++) { const e = t.getExtentOfChar(i); for (const [x, y] of [[e.x, e.y], [e.x + e.width, e.y], [e.x, e.y + e.height], [e.x + e.width, e.y + e.height]]) { const q = new DOMPoint(x, y).matrixTransform(m); L = Math.min(L, q.x); R = Math.max(R, q.x); T = Math.min(T, q.y); B = Math.max(B, q.y); } }
    return [L, T, R, B]; }, [from, root]);
  const drawn = (id) => f.evaluate((id) => [...document.querySelectorAll('[data-egatari-viewer]')].flatMap((h) => (h.shadowRoot ? [...h.shadowRoot.querySelectorAll(`.h[data-id="${id}"]`)] : [])).map((e) => { const b = e.getBoundingClientRect(); return [b.left, b.top, b.right, b.bottom]; }), id);
  for (const [key, step, words] of [['s-fw4n8q', 1, ['落ち着', 'ち着き', '着きたい', 'かな席']], ['s-tr6v9z', 0, ['書いた', 'した長い', 'めの長']]]) {
    await slide(key, step); await sleep(scaled(1200));
    for (const w of words) {
      const want = await ruler(w, '#' + key), had = (await mstate(p)).record.highlights.length;
      await f.evaluate(() => getSelection().removeAllRanges()); await until(async () => !(await popup(f)));
      // the window next to the selection, before it is coloured
      await f.evaluate(([w, key]) => { const t = [...document.querySelectorAll('#' + key + ' svg text')].find((x) => x.textContent.includes(w)), n = document.createTreeWalker(t, NodeFilter.SHOW_TEXT).nextNode(), i = n.data.indexOf(w), r = document.createRange(); r.setStart(n, i); r.setEnd(n, i + w.length); getSelection().addRange(r); }, [w, key]);
      let win = null; await until(async () => (win = await popup(f)));
      const gap = win ? (win.bottom <= want[1] + 2 ? want[1] - win.bottom : win.top >= want[3] - 2 ? win.top - want[3] : -1) : null;
      ok(win && gap >= 0 && gap < 24, `figure, part “${w}”: the window opens next to the words (${gap === null ? 'no window' : Math.round(gap)} px)`);
      await press(f, 'b'); await until(async () => (await mstate(p)).record.highlights.length === had + 1);
      const id = (await mstate(p)).record.highlights.at(-1).id; await f.evaluate(() => getSelection().removeAllRanges());
      let bs = []; await until(async () => (bs = await drawn(id)).length > 0, 3000);
      const off = bs.length === 1 ? Math.max(...bs[0].map((v, i) => Math.abs(v - want[i]))) : null;
      ok(off !== null && off <= 3, `figure, part “${w}”: the colour is on the words (${off === null ? bs.length + ' boxes' : off.toFixed(1)} px off)`);
      // a tap on the words opens its window, and 消す removes it
      await until(async () => !(await popup(f)));
      await tapAt(p, (want[0] + want[2]) / 2, (want[1] + want[3]) / 2); let del = null; await until(async () => (del = await popup(f)), 2500);
      if (del) { await press(f, 'del'); await until(async () => (await mstate(p)).record.highlights.length === had, 2500); }
      ok(del && !(await mstate(p)).record.highlights.some((h) => h.id === id), `figure, part “${w}”: a tap on the words finds the highlight, and it can be deleted`);
      if (!del) await f.evaluate(() => getSelection().removeAllRanges());
    }
  }
  // the book: its table, and a line with ruby
  await p.evaluate(() => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'layout', layout: 'book' }, '*'));
  await f.waitForSelector('#egatari-article'); await until(() => f.evaluate(() => document.getElementById('egatari-article').getBoundingClientRect().height > 0));
  { const want = ['北店', '120', '98'], id = await mark('#egatari-article table', '北店', '98'), bs = await settled(id, '#egatari-article th, #egatari-article td', want);
    ok(perCell(bs, want) && bs.length === 3, `book table: each box is on one cell (${JSON.stringify(bs)})`); }
  await c.close(); }

ok(errors.length === 0, `no page errors (${errors.join(' | ')})`);
await browser.close(); srv.close();
console.log(fails ? `${fails} failed` : 'all ok'); console.log('work: ' + work);
process.exit(fails ? 1 : 0);
