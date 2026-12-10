// 全画面（f・帯の「全画面」）を Chromium と WebKit で確かめる
// test-all: platform（--platform でも走らせる：WebKit でも）
//   node tools/test-fullscreen.mjs [<作業用のフォルダ>]
// npm test の段 test-fullscreen（WebKit は `npx playwright-core install webkit` で別に入れる。入っていなければ WebKit の分だけ「skip」）。
//  1. Egatari Viewer：教材の枠には全画面の許可がない（allow に fullscreen がない）。帯の「全画面」と f で、Viewer のページが枠そのものを
//     全画面にし（play/main.js）、その状態が教材に戻る（帯のボタンの aria-pressed。play/lesson-shim.js 4）。f・Esc（ブラウザが抜ける）で抜ける。
//     接頭辞のない API しか知らない古い再生器の呼び方（document.documentElement.requestFullscreen()）でも入る
//  2. 守り：見る人の操作のない教材のスクリプトの頼み・枠でない窓からの頼み・形の違う頼みでは全画面にならない。教材が自分に送った
//     状態の知らせは効かない。枠の中のふつうの全画面（許可のない枠）は断られる。ページの Permissions-Policy は fullscreen=(self)
//  3. 要素の全画面がない所（iPhone の Safari を、要素の requestFullscreen を消して真似る）：帯に「全画面」がなく、キーの一覧に f がない。
//     f を押すと「全画面にできませんでした」
//  4. 1 ファイル（.ega.html）をそのまま開く：帯の「全画面」と f で入って抜ける。接頭辞付きの API（webkitRequestFullscreen）だけでも入る。
//     ブラウザが断ったら「全画面にできませんでした」。全画面を許さない枠の中では「全画面」を出さない
//  5. 全画面の間の Esc（handoff #143）：キーボードロック（navigator.keyboard.lock）のあるブラウザ（Chromium。呼び出しを記録する偽物を入れる）では、
//     全画面に入ると lock(["Escape"]) を呼び（1 ファイルはその文書、Viewer はページ。枠の中では呼ばない）、Esc はレーザーを解くだけで全画面は残る。
//     f・外から全画面を出ると unlock。ロックのないブラウザ（WebKit）では呼ばず、Esc でレーザーが解けるのは今までどおり
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright-core';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { buildPlay } from './build-play.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-fullscreen-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch { /* retry */ } await sleep(80); } try { return !!(await f()); } catch { return false; } };

// ---------------------------------------------------------------- fixtures, the viewer's build and a server
const deckDir = path.join(work, 'deck');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), deckDir, { recursive: true });
const deck = path.join(deckDir, 'deck.html');
const FILES = path.join(work, 'files');
fs.mkdirSync(FILES);
const LESSON = path.join(FILES, 'lesson.play.ega.html');
fs.writeFileSync(LESSON, (await buildPortable(deck, { playOnly: true })).html);
// a host page that frames the single file in a sandbox without the fullscreen permission (an LMS or a chat app's preview)
fs.writeFileSync(path.join(FILES, 'host.html'), '<!doctype html><meta charset="utf-8"><title>host</title><body style="margin:0"><iframe id="f" sandbox="allow-scripts" src="lesson.play.ega.html" style="width:960px;height:600px;border:0"></iframe>');
const OUT = path.join(work, '_play');
await buildPlay({ out: OUT, endpoints: [], devLoopback: true, tag: '' });

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
const rules = [];
{ let cur = null;
  for (const line of fs.readFileSync(path.join(OUT, '_headers'), 'utf8').split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: [] }; rules.push(cur); continue; }
    const i = line.indexOf(':'); cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  } }
const permissions = (rules.find((r) => r.path === '/*') || { headers: [] }).headers.find(([k]) => k === 'Permissions-Policy');
// /files/… : the fixtures as they are (no headers); everything else: the viewer with its _headers, as Cloudflare serves it
const srv = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let p = decodeURIComponent(u.pathname);
  const isFile = p.startsWith('/files/');
  const base = isFile ? FILES : OUT;
  if (isFile) p = p.slice('/files'.length);
  if (p.endsWith('/')) p += 'index.html';
  const f = path.join(base, ...p.split('/').filter(Boolean));
  if (!f.startsWith(base) || path.basename(f) === '_headers' || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
  const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
  if (!isFile) for (const r of rules) if (r.path === '/*' || r.path === u.pathname) for (const [k, v] of r.headers) h[k] = v;
  res.writeHead(200, h); res.end(fs.readFileSync(f));
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const site = `http://127.0.0.1:${srv.address().port}/`;

ok(!!permissions && /(^|, )fullscreen=\(self\)(,|$)/.test(permissions[1]), `the viewer's Permissions-Policy keeps fullscreen to the page itself (${permissions && permissions[1]})`);

// iPhone Safari has no element fullscreen: Element.prototype has neither requestFullscreen nor webkitRequestFullscreen
const NO_API = `(() => { for (const n of ['requestFullscreen', 'webkitRequestFullscreen', 'webkitRequestFullScreen']) { try { delete Element.prototype[n]; } catch (e) {} }
  for (const n of ['fullscreenEnabled', 'webkitFullscreenEnabled', 'fullscreenElement', 'webkitFullscreenElement', 'exitFullscreen', 'webkitExitFullscreen']) { try { delete Document.prototype[n]; } catch (e) {} } })();`;
// an older iPadOS Safari: only the prefixed names (webkitRequestFullscreen returns nothing)
const PREFIXED_ONLY = `(() => { const go = Element.prototype.requestFullscreen; if (!go) return; delete Element.prototype.requestFullscreen;
  Object.defineProperty(Element.prototype, 'webkitRequestFullscreen', { configurable: true, writable: true, value: function () { go.call(this).catch(() => {}); } }); })();`;
// keyboard lock (Chromium has it; WebKit has none): record the calls, and pass them on to the browser's own lock when it has one
const FAKE_LOCK = `(() => { window.__kb = []; const real = navigator.keyboard || null;
  const kb = { lock(keys) { window.__kb.push(['lock', [...keys]]); return real && real.lock ? real.lock(keys).catch(() => {}) : Promise.resolve(); },
    unlock() { window.__kb.push(['unlock']); if (real && real.unlock) real.unlock(); }, getLayoutMap() { return real ? real.getLayoutMap() : Promise.resolve(new Map()); } };
  Object.defineProperty(Navigator.prototype, 'keyboard', { configurable: true, get() { return kb; } }); })();`;
// a browser that refuses (the request rejects)
const REFUSE = `(() => { Object.defineProperty(Element.prototype, 'requestFullscreen', { configurable: true, writable: true, value: function () { return Promise.reject(new TypeError('refused')); } }); })();`;

async function context(browser, init) {
  const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  if (init) await ctx.addInitScript(init);
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  return { ctx, p, errors };
}
const deckReady = (f) => until(() => f.evaluate(() => !!(window.DECK && DECK.ready && document.getElementById('dt-cb'))), scaled(20000));
async function viewerLesson(o) {
  await o.p.goto(site); await o.p.waitForSelector('html[data-ready]', { timeout: scaled(20000) });
  await o.p.setInputFiles('#file', LESSON);
  await o.p.waitForSelector('#lesson', { timeout: scaled(20000) });
  let f = null;
  // the checks after this read the lesson's bar: stop here when the lesson never got ready (it went on with a frame not ready before)
  if (!await until(async () => { f = await (await o.p.$('#lesson')).contentFrame(); return !!f && await f.evaluate(() => !!(window.DECK && DECK.ready && document.getElementById('dt-cb'))); }, scaled(20000))) throw new Error('the lesson in the viewer did not get ready');
  return f;
}
// the bar's 全画面 button, pressed with a real click (the bar ignores a click in its first 350 ms after the pointer revealed it)
// The bar hides when the pointer rests: on a loaded runner it could hide again before the hover, which then waited for a visible
// button until the timeout (macOS CI). Move the real pointer over the lesson to reveal the bar, wait until the button is visible, then
// hover and click; try again (up to 3 times) if the bar hid in between.
// After the click, the press is followed to where it stopped (handoff #80, the reviewer's form): (a) did the click reach the button,
// (b) did the page call requestFullscreen / exitFullscreen (in the Viewer the page puts the frame element in fullscreen; a single
// file asks for its own root), (c) did that promise reject (its name). Only when (b) happened but the browser changed nothing within
// 2 s (scaled) is the button pressed once more, with a line "note fullscreen-retry:" that CI logs can count; two of them in one run
// fail the test. When the click never arrived, or arrived but nothing was asked of the browser, there is no second press: that is a
// fault of the bar (a learner pressing as it hides would get nothing), and the check after the press fails as before.
let fsRetries = 0;
let inputWaits = 0;   // presses where the lesson's frame took more than one try to receive the pointer ("note fullscreen-input:")
const FS_REC = () => {
  if (window.__fsRec) { window.__fsRec.calls = 0; window.__fsRec.rejects = []; return; }
  const rec = window.__fsRec = { calls: 0, rejects: [] };
  const wrap = (proto, name) => { const orig = proto[name]; if (typeof orig !== 'function') return;
    proto[name] = function (...a) { rec.calls++; let r; try { r = orig.apply(this, a); } catch (e) { rec.rejects.push(e && e.name || 'throw'); throw e; }
      if (r && typeof r.catch === 'function') r.catch((e) => rec.rejects.push(e && e.name || 'reject')); return r; }; };
  for (const n of ['requestFullscreen', 'webkitRequestFullscreen']) wrap(Element.prototype, n);
  for (const n of ['exitFullscreen', 'webkitExitFullscreen']) wrap(Document.prototype, n);
};
const BTN_REC = () => { const b = document.querySelector('#dt-cb [data-b="full"]'); window.__fsClicks = 0; window.__fsLanded = [];
  if (b && !b.__fsRec) { b.__fsRec = true; b.addEventListener('click', () => { window.__fsClicks++; }, true); }
  // where clicks in this document land, and whether the bar was showing then (to tell a hidden bar from a click elsewhere)
  // whether pointer input reaches this document at all (a frame Chromium cannot hit-test yet gets none; the page then gets the click on the <iframe>)
  if (!window.__fsMoveRec) { window.__fsMoveRec = true; window.__fsMoved = 0; window.addEventListener('mousemove', () => { window.__fsMoved++; }, true); }
  if (!window.__fsLandRec) { window.__fsLandRec = true; window.addEventListener('click', (e) => { const t = e.target, cb = document.getElementById('dt-cb');
    window.__fsLanded.push((t && t.nodeType === 1 ? t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') + (t.dataset && t.dataset.b ? '[' + t.dataset.b + ']' : '') : String(t)) + (cb ? (cb.classList.contains('show') ? ' bar:shown' : ' bar:hidden') : ' bar:none')); }, true); } };
const TOP_REC = () => { window.__fsTopLanded = []; window.__fsTopMoved = 0; if (!window.__fsTopRec) { window.__fsTopRec = true;
  window.addEventListener('mousemove', () => { window.__fsTopMoved++; }, true);
  window.addEventListener('click', (e) => { const t = e.target; window.__fsTopLanded.push(t && t.nodeType === 1 ? t.tagName.toLowerCase() + (t.id ? '#' + t.id : '') : String(t)); }, true); } };
// After the third try without input: how bad it is for a learner (handoff #80; the frame's bottom strip not receiving the pointer is handoff #164). (b) is the frame drawing, (c) do keys reach it,
// (a) does pointer input come back within 20 s, (d) does putting the same srcdoc in again bring it back. Information only.
async function inputProbe(f, box) {
  const page = f.page(), out = [];
  // (f) what the frame's own hit test finds at the press point (none, or pointer-events:none everywhere, sends the input to the page's <iframe>)
  const hit = await f.evaluate(([x, y]) => { const pe = (e) => (e ? getComputedStyle(e).pointerEvents : '-'); const e = document.elementFromPoint(x, y);
    const name = (n) => (n ? n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.classList && n.classList.length ? '.' + [...n.classList].slice(0, 3).join('.') : '') : 'null');
    return `elementFromPoint(${x},${y}) ${name(e)}; pointer-events html ${pe(document.documentElement)}, body ${pe(document.body)}, there ${pe(e)}`; }, [Math.round(box.width / 2), Math.round(box.height - 30)]).catch((e) => 'err ' + e.message.slice(0, 40));
  out.push(`(f) ${hit}`);
  // (g) the page's own hit test at the same point, and whether a move there (not elsewhere) reaches the file now
  const px = Math.round(box.x + box.width / 2), py = Math.round(box.y + box.height - 30);
  out.push('(g) the page at ' + px + ',' + py + ': ' + await page.evaluate(([x, y]) => document.elementsFromPoint(x, y).slice(0, 5).map((n) => { const c = getComputedStyle(n);
    return n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (n.classList.length ? '.' + [...n.classList].slice(0, 3).join('.') : '') + ` (pe ${c.pointerEvents}, z ${c.zIndex}, pos ${c.position}, op ${c.opacity}, vis ${c.visibility})`; }).join(' > '), [px, py]));
  await f.evaluate(() => { window.__fsMoved = 0; });
  for (let k = 0; k < 5; k++) { await page.mouse.move(px + (k % 2), py); await sleep(50); }
  const atPoint = await f.evaluate(() => window.__fsMoved);
  for (let k = 0; k < 5; k++) { await page.mouse.move(px + (k % 2), Math.round(box.y + box.height / 2)); await sleep(50); }
  const atMiddle = (await f.evaluate(() => window.__fsMoved)) - atPoint;
  // (i) where pointer input stops reaching the file, going down the frame's middle (a hit-test region left from an earlier layout would end early)
  { let last = null; for (let y = Math.round(box.y + 10); y < box.y + box.height; y += 8) { await f.evaluate(() => { window.__fsMoved = 0; }); await page.mouse.move(px + 3, y); await page.mouse.move(px, y); await sleep(30);
      const r = (await f.evaluate(() => window.__fsMoved)) > 0; if (last !== null && r !== last) out.push(`(i) input ${r ? 'starts' : 'stops'} at page y ${y} (frame y ${Math.round(y - box.y)})`); last = r; }
    out.push(`(i) at the frame's bottom: ${last ? 'reaches' : 'does not reach'}`); }
  // (j) the frame's ancestors' CSS that can send Chromium to the slow hit-test path
  out.push('(j) ' + await page.evaluate(() => { const r = []; for (let n = document.getElementById('lesson'); n && n.nodeType === 1; n = n.parentElement) { const c = getComputedStyle(n);
    const v = { transform: c.transform, clip: c.clipPath, overflow: c.overflow, radius: c.borderRadius, willChange: c.willChange, filter: c.filter, contain: c.contain };
    const odd = Object.entries(v).filter(([k, x]) => !['none', 'visible', '0px', 'auto', 'normal'].includes(x)).map(([k, x]) => `${k} ${x}`);
    r.push(n.tagName.toLowerCase() + (n.id ? '#' + n.id : '') + (odd.length ? ' {' + odd.join(', ') + '}' : '')); } return r.join(' < '); }));
  out.push(`(h) moves reaching the file: at the press point ${atPoint}/5, then at the frame's middle ${atMiddle}/5`);
  const raf = await f.evaluate(() => new Promise((ok) => { let n = 0; const t0 = performance.now(); const tick = () => { n++; if (performance.now() - t0 < 500) requestAnimationFrame(tick); else ok(n); }; requestAnimationFrame(tick); })).catch((e) => 'err ' + e.message.slice(0, 40));
  out.push(`(b) animation frames in 0.5 s: ${raf}`);
  await f.evaluate(() => { window.__fsKeys = 0; addEventListener('keydown', () => { window.__fsKeys++; }, true); });
  await page.keyboard.press('Shift'); await sleep(300);
  out.push(`(c) keys reaching the file: ${await f.evaluate(() => window.__fsKeys)}`);
  let back = -1; const t0 = Date.now();
  while (Date.now() - t0 < 20000) { await page.mouse.move(box.x + 200 + (Date.now() % 97), box.y + 300); if ((await f.evaluate(() => window.__fsMoved || 0)) > 0) { back = Date.now() - t0; break; } await sleep(100); }
  out.push(`(a) pointer back after ${back < 0 ? 'no, not within 20 s' : back + ' ms'}`);
  if (back < 0) {
    await page.evaluate(() => { const l = document.getElementById('lesson'); l.srcdoc = l.srcdoc; });
    let g = null; const t1 = Date.now();
    while (Date.now() - t1 < 20000 && !g) { const c = await (await page.$('#lesson')).contentFrame(); if (c && c !== f && await c.evaluate(() => !!(window.DECK && DECK.ready)).catch(() => false)) g = c; else await sleep(100); }
    if (!g) out.push('(d) the frame did not get ready again');
    else { await g.evaluate(() => { window.__fsMoved = 0; addEventListener('mousemove', () => { window.__fsMoved++; }, true); });
      let ok = false; const t2 = Date.now(); while (Date.now() - t2 < 3000 && !ok) { await page.mouse.move(box.x + 300 + (Date.now() % 97), box.y + 300); ok = (await g.evaluate(() => window.__fsMoved)) > 0; }
      out.push(`(d) after putting the srcdoc in again: pointer ${ok ? 'reaches the file' : 'still does not reach it'}`); }
  }
  console.log(`  note fullscreen-probe (handoff #164): ${out.join('; ')}`);
}
async function clickFull(f, b) {
  const page = f.page();
  let box = null;   // the lesson's frame in the Viewer; the whole viewport when the file itself is the page
  if (f.parentFrame()) box = await (await f.frameElement()).boundingBox();
  else { const v = page.viewportSize(); if (v) box = { x: 0, y: 0, width: v.width, height: v.height }; }
  for (let i = 0; i < 3; i++) {
    if (box) { await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.move(box.x + box.width / 2, box.y + box.height - 30, { steps: 4 }); }
    // in the Viewer, press only once the lesson's document receives the pointer (not a longer wait: a move must arrive in the frame)
    if (f.parentFrame()) { await f.evaluate(() => { window.__fsMoved = 0; });
      if (!await until(async () => { await page.mouse.move(box.x + box.width / 2 + 1, box.y + box.height - 31); await page.mouse.move(box.x + box.width / 2, box.y + box.height - 30);
        return (await f.evaluate(() => window.__fsMoved || 0)) > 0; }, scaled(3000))) {
        inputWaits++;
        const st = async (fr) => fr.evaluate(() => `${innerWidth}x${innerHeight} ${document.visibilityState} focus:${document.hasFocus()} fs:${!!document.fullscreenElement}`).catch((e) => 'err ' + e.message.slice(0, 60));
        const topMoves = await page.evaluate(() => window.__fsTopMoved || 0), fb = await (await f.frameElement()).boundingBox();
        console.log(`  note fullscreen-input: the lesson's frame received no pointer move within ${scaled(3000)} ms (try ${i + 1}; page ${await st(page.mainFrame())}, page moves ${topMoves}; frame ${await st(f)} at ${JSON.stringify(fb)}); moving again`);
        if (i === 2) await inputProbe(f, box);
        continue; } }
    if (!await until(() => b.isVisible(), scaled(3000))) continue;
    try { await b.hover({ timeout: scaled(3000) }); } catch { continue; }
    await sleep(450);
    try { await b.click({ timeout: scaled(3000) }); return; } catch { /* the bar hid; reveal it again */ }
  }
  await b.hover(); await sleep(450); await b.click();   // last try: let Playwright's own error say what is wrong
}
async function pressFull(f) {
  const b = await f.$('#dt-cb [data-b="full"]');
  if (!b) return false;
  const page = f.page();
  const fsNow = () => page.evaluate(() => !!(document.fullscreenElement || document.webkitFullscreenElement));
  const before = await fsNow();
  await page.evaluate(FS_REC); await f.evaluate(BTN_REC); if (f.parentFrame()) await page.evaluate(TOP_REC);
  await clickFull(f, b);
  if (await until(async () => (await fsNow()) !== before, scaled(2000))) return true;
  const clicks = await f.evaluate(() => window.__fsClicks || 0), rec = await page.evaluate(() => ({ calls: window.__fsRec.calls, rejects: window.__fsRec.rejects }));
  const landed = await f.evaluate(() => window.__fsLanded || []), top = f.parentFrame() ? await page.evaluate(() => window.__fsTopLanded || []) : [];
  const where = `click ${clicks ? 'reached the button' : 'did not reach the button'}; landed in the file [${landed.join(', ')}]` + (f.parentFrame() ? `, in the viewer page [${top.join(', ')}]` : '') + `; requests ${rec.calls}; rejects [${rec.rejects.join(', ')}]`;
  if (!clicks || !rec.calls) { console.log(`  note fullscreen-press: ${before ? 'leaving' : 'entering'} did not change fullscreen (${where}); not pressed again`); return true; }
  fsRetries++;
  console.log(`  note fullscreen-retry: ${before ? 'leaving' : 'entering'} did not change fullscreen within 2 s (${where}); pressed again`);
  await page.evaluate(FS_REC); await clickFull(f, b);
  return true;
}
// the bar's 全画面 button is there and shown (in the viewer the page's report may hide it after the bar was built: kit/tools.js)
const fullShown = (f) => f.evaluate(() => { const b = document.querySelector('#dt-cb [data-b="full"]'); return !!b && !b.hidden && getComputedStyle(b).display !== 'none'; });
const pressed = (f) => f.evaluate(() => { const b = document.querySelector('#dt-cb [data-b="full"]'); return b ? b.getAttribute('aria-pressed') : null; });
const helpHasF = async (f) => { await f.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }))); await sleep(200);
  const has = await f.evaluate(() => [...document.querySelectorAll('kbd')].some((k) => k.textContent === 'f' && !k.closest('#dt-cb')));
  await f.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true }))); return has; };
const toastIs = (f, text) => until(() => f.evaluate((t) => { const e = document.getElementById('deck-toast'); return !!e && e.textContent === t && e.classList.contains('show'); }, text), 3000);

async function run(name, browser) {
  console.log(`${name}: Egatari Viewer`);
  { const o = await context(browser);
    const f = await viewerLesson(o);
    const attrs = await o.p.$eval('#lesson', (e) => ({ sandbox: e.getAttribute('sandbox'), allow: e.getAttribute('allow'), afs: e.hasAttribute('allowfullscreen') }));
    ok(attrs.sandbox === 'allow-scripts' && !/fullscreen/.test(attrs.allow || '') && !attrs.afs, `${name}: the frame stays sandbox="allow-scripts", with no fullscreen permission (allow="${attrs.allow}")`);
    ok(await f.$('#dt-cb [data-b="full"]') !== null && await pressed(f) === 'false' && await helpHasF(f), `${name}: the bar shows 「全画面」 (not pressed) and the key list has f`);
    const fsIsFrame = () => o.p.evaluate(() => { const e = document.fullscreenElement || document.webkitFullscreenElement; return !!e && e.id === 'lesson'; });
    const notFs = () => o.p.evaluate(() => !(document.fullscreenElement || document.webkitFullscreenElement));
    const inside = () => f.evaluate(() => document.fullscreenElement === document.documentElement);
    await pressFull(f);
    ok(await until(fsIsFrame) && await until(async () => await pressed(f) === 'true') && await inside(),
      `${name}: 「全画面」 puts the lesson's frame itself into fullscreen; the bar shows it pressed; the lesson's document.fullscreenElement is its root`);
    ok(await until(() => f.evaluate(() => document.hasFocus())), `${name}: the lesson has the focus in fullscreen`);
    await f.press('body', 'f');
    ok(await until(notFs) && await until(async () => await pressed(f) === 'false') && !(await inside()), `${name}: f leaves fullscreen; the button is no longer pressed`);
    await f.press('body', 'f');
    ok(await until(fsIsFrame) && await until(async () => await pressed(f) === 'true'), `${name}: f enters fullscreen again`);
    // Esc: the browser leaves fullscreen by itself (headless browsers may not handle the key: then leave as the browser does)
    await o.p.keyboard.press('Escape');
    let how = 'Esc';
    if (!(await until(notFs, 1500))) { how = 'the browser leaving (exitFullscreen in the page)'; await o.p.evaluate(() => (document.exitFullscreen || document.webkitExitFullscreen).call(document)); }
    ok(await until(notFs) && await until(async () => await pressed(f) === 'false'), `${name}: leaving with ${how}: the state comes back to the lesson (not pressed)`);
    await pressFull(f);
    ok(await until(fsIsFrame) && await until(async () => await pressed(f) === 'true'), `${name}: 「全画面」 again: fullscreen`);
    await pressFull(f);
    ok(await until(notFs) && await until(async () => await pressed(f) === 'false'), `${name}: 「全画面」 while in fullscreen leaves it`);
    // an older player inside the file: it knows only document.documentElement.requestFullscreen() and document.exitFullscreen()
    await f.evaluate(() => { window.__old = (e) => { if (e.target && e.target.id === 'old') { e.stopImmediatePropagation(); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen(); } };
      const b = document.createElement('button'); b.id = 'old'; b.textContent = 'old'; b.style.cssText = 'position:fixed;left:10px;top:10px;z-index:99999;width:80px;height:40px'; document.body.appendChild(b);
      document.addEventListener('click', window.__old, true); });
    await f.click('#old');
    ok(await until(fsIsFrame), `${name}: an older player's own call (document.documentElement.requestFullscreen()) enters fullscreen through the page`);
    await f.click('#old');
    ok(await until(notFs), `${name}: and its document.exitFullscreen() leaves it`);

    // ------------------------------------------------ the frame still cannot take the screen by itself
    // Lesson script on its own: Playwright's evaluate counts as a user gesture, so the requests run from a timer 6 s later
    // (after any activation has expired: Chromium keeps one 5 s), and nothing is evaluated in the page or the frame meanwhile
    await f.evaluate(() => { window.__r1 = 'pending'; setTimeout(() => {
      parent.postMessage({ egaViewer: 'fullscreen', on: true }, '*');
      document.documentElement.requestFullscreen().then(() => { window.__r1 = 'entered'; }, (e) => { window.__r1 = 'refused ' + e.message; });
    }, 6000); });
    await sleep(8500);
    const r1 = await f.evaluate(() => window.__r1);
    ok(!(await fsIsFrame()) && /^refused/.test(r1), `${name}: lesson script without the viewer's activation (a message, or the API): no fullscreen (${r1})`);
    // the frame's own fullscreen (the native API, as a lesson that got around the shim would call it) is refused: no permission
    const native = await f.evaluate(() => new Promise((res) => {
      const fr = document.createElement('iframe'); // frame-src 'none': no fresh realm with the native API either
      fr.srcdoc = '<p>x</p>'; document.body.appendChild(fr);
      setTimeout(() => { let n = 'no realm'; try { n = fr.contentWindow && fr.contentWindow.Element ? 'realm' : 'no realm'; } catch (e) { n = 'blocked'; } fr.remove(); res(n + '; policy ' + (document.featurePolicy ? String(document.featurePolicy.allowsFeature('fullscreen')) : 'n/a')); }, 300);
    }));
    ok(/policy (false|n\/a)$/.test(native), `${name}: the frame's own permissions policy refuses fullscreen (${native})`);
    // a request with the viewer's activation but from another window (this page itself): ignored (only the frame, only "null")
    await o.p.evaluate(() => { document.getElementById('lesson-title').addEventListener('click', () => window.postMessage({ egaViewer: 'fullscreen', on: true }, '*')); });
    await o.p.click('#lesson-title');
    ok(!(await until(fsIsFrame, 1200)), `${name}: a fullscreen request from a window that is not the lesson's frame is ignored`);
    // a request with the viewer's activation but in another shape: ignored
    await f.evaluate(() => { document.removeEventListener('click', window.__old, true); document.addEventListener('click', (e) => { if (e.target.id === 'old') { e.stopImmediatePropagation(); parent.postMessage({ egaViewer: 'fullscreen', on: true, element: 'x' }, '*'); } }, true); });
    await f.click('#old');
    ok(!(await until(fsIsFrame, 1200)), `${name}: a request with extra members is ignored`);
    // the lesson cannot make the shim report fullscreen by messaging itself
    await f.evaluate(() => window.postMessage({ egaViewer: 'fullscreen-state', on: true, enabled: true }, '*'));
    await sleep(300);
    ok(!(await inside()) && await pressed(f) === 'false', `${name}: a state message the lesson sends itself changes nothing`);
    ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
    await o.ctx.close(); }

  console.log(`${name}: no element fullscreen (as on iPhone Safari)`);
  { const o = await context(browser, NO_API);
    const f = await viewerLesson(o);
    // the bar follows the page's report (play/lesson-shim.js 4), which comes when the frame has loaded: wait for it with a cap
    ok(await until(async () => !(await fullShown(f)), scaled(3000)) && !(await helpHasF(f)), `${name}: viewer without element fullscreen: no 「全画面」 in the bar, no f in the key list`);
    await f.press('body', 'f');
    ok(await toastIs(f, '全画面にできませんでした'), `${name}: f there says 「全画面にできませんでした」`);
    await o.p.goto(site + 'files/lesson.play.ega.html');
    await deckReady(o.p.mainFrame());
    ok(!(await fullShown(o.p.mainFrame())) && !(await helpHasF(o.p.mainFrame())), `${name}: the single file without element fullscreen: no 「全画面」, no f in the key list`);
    // the bar was built while fullscreen was unavailable; when it becomes available later, the button appears (handoff #80: in the
    // Viewer, a report that it is unavailable came before the bar was built, and a later report that it is available found no button)
    await o.p.evaluate(() => { Object.defineProperty(Document.prototype, 'fullscreenEnabled', { configurable: true, get: () => true });
      Element.prototype.requestFullscreen = function () { return Promise.resolve(); }; document.dispatchEvent(new Event('deck-fullscreen-available')); });
    ok(await until(() => fullShown(o.p.mainFrame()), scaled(3000)), `${name}: built without fullscreen, then told it is available: the bar shows 「全画面」`);
    await o.ctx.close(); }

  // only the viewer's page lacks fullscreen (as in a frame that does not allow it); the lesson's frame still has the API, so the bar
  // is first built with 全画面 from the shim's guess, then the page's report hides it (handoff #80: the guess raced on Windows CI)
  console.log(`${name}: the viewer page cannot go fullscreen, the lesson's frame could`);
  { const o = await context(browser, 'if (window.top === window) ' + NO_API);
    const f = await viewerLesson(o);
    ok(await until(async () => !(await fullShown(f)), scaled(3000)), `${name}: the page reports fullscreen unavailable: the bar hides 「全画面」`);
    ok(!(await helpHasF(f)), `${name}: and the key list has no f`);
    await f.press('body', 'f');
    ok(await toastIs(f, '全画面にできませんでした'), `${name}: f there says 「全画面にできませんでした」`);
    // the button follows the page's report both ways (a report from the page itself, as play/main.js sends it)
    const report = (enabled) => o.p.evaluate((en) => document.getElementById('lesson').contentWindow.postMessage({ egaViewer: 'fullscreen-state', on: false, enabled: en }, '*'), enabled);
    await report(true);
    // 落ちたときに、どちらで落ちたか（帯のボタン・キーの一覧）とボタンの状態を出す（handoff #80：Linux の Node 24 で 2 回。合否の条件は変えない）
    const shownAgain = await until(() => fullShown(f), scaled(3000));
    const fInKeys = shownAgain && await helpHasF(f);
    const why = shownAgain && fInKeys ? '' : ' ' + JSON.stringify({ node: process.version, shownAgain, fInKeys, state: await f.evaluate(() => { const b = document.querySelector('#dt-cb [data-b="full"]');
      return { button: b ? { hidden: b.hidden, display: getComputedStyle(b).display } : null, canFullscreen: !!(window.DECK && DECK.canFullscreen && DECK.canFullscreen()), fullscreenEnabled: document.fullscreenEnabled }; }).catch((e) => String(e)) });
    ok(shownAgain && fInKeys, `${name}: a later report that fullscreen is available shows 「全画面」 again, and f in the key list${why}`);
    await report(false);
    ok(await until(async () => !(await fullShown(f)), scaled(3000)), `${name}: and a report that it is not hides it again`);
    ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
    await o.ctx.close(); }

  console.log(`${name}: the single file (.ega.html) opened as it is`);
  { const o = await context(browser);
    await o.p.goto(site + 'files/lesson.play.ega.html');
    const f = o.p.mainFrame();
    await deckReady(f);
    const on = () => o.p.evaluate(() => document.fullscreenElement === document.documentElement);
    await pressFull(f);
    ok(await until(on) && await until(async () => await pressed(f) === 'true'), `${name}: 「全画面」 enters fullscreen; pressed`);
    await o.p.keyboard.press('f');
    ok(await until(async () => !(await on())) && await until(async () => await pressed(f) === 'false'), `${name}: f leaves it; not pressed`);
    await o.p.keyboard.press('f');
    ok(await until(on), `${name}: f enters it`);
    await o.p.evaluate(() => document.exitFullscreen());
    ok(await until(async () => await pressed(f) === 'false'), `${name}: leaving from outside (Esc) updates the button`);
    ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
    await o.ctx.close(); }
  { const o = await context(browser, PREFIXED_ONLY);
    await o.p.goto(site + 'files/lesson.play.ega.html');
    await deckReady(o.p.mainFrame());
    const has = await o.p.evaluate(() => [typeof document.documentElement.requestFullscreen, typeof document.documentElement.webkitRequestFullscreen].join(','));
    await o.p.keyboard.press('f');
    ok(has === 'undefined,function' && await until(() => o.p.evaluate(() => !!document.fullscreenElement)), `${name}: only webkitRequestFullscreen (older iPadOS): f still enters fullscreen (${has})`);
    await o.ctx.close(); }
  { const o = await context(browser, REFUSE);
    await o.p.goto(site + 'files/lesson.play.ega.html');
    await deckReady(o.p.mainFrame());
    await o.p.keyboard.press('f');
    ok(await toastIs(o.p.mainFrame(), '全画面にできませんでした'), `${name}: the browser refuses: 「全画面にできませんでした」`);
    ok(o.errors.length === 0, `${name}: the refusal is caught (no page errors: ${o.errors.join(' | ')})`);
    await o.ctx.close(); }
  if (name === 'Chromium') {
    console.log(`${name}: Esc in fullscreen with keyboard lock (handoff #143)`);
    const kbLog = (fr) => fr.evaluate(() => JSON.stringify(window.__kb || null));
    const last = async (fr) => { const l = JSON.parse(await kbLog(fr)) || []; return l.length ? JSON.stringify(l[l.length - 1]) : ''; };
    const LOCK = JSON.stringify(['lock', ['Escape']]), UNLOCK = JSON.stringify(['unlock']);
    { const o = await context(browser, FAKE_LOCK);
      await o.p.goto(site + 'files/lesson.play.ega.html');
      const f = o.p.mainFrame();
      await deckReady(f);
      const on = () => o.p.evaluate(() => document.fullscreenElement === document.documentElement);
      await o.p.keyboard.press('f');
      ok(await until(on) && await until(async () => await last(f) === LOCK), `${name}: the single file: entering fullscreen calls navigator.keyboard.lock(["Escape"]) (${await kbLog(f)})`);
      await o.p.keyboard.press('x');
      ok(await f.evaluate(() => DECK.tools.mode()) === 'laser', `${name}: x turns the laser on in fullscreen`);
      await o.p.keyboard.press('Escape');
      await sleep(400);
      ok(await f.evaluate(() => DECK.tools.mode()) === null && await on(), `${name}: Esc leaves the laser and fullscreen stays`);
      await o.p.keyboard.press('f');
      ok(await until(async () => !(await on())) && await until(async () => await last(f) === UNLOCK), `${name}: f leaves fullscreen and calls unlock (${await kbLog(f)})`);
      await o.p.keyboard.press('f');
      ok(await until(on) && await until(async () => await last(f) === LOCK), `${name}: f enters again: lock again`);
      await o.p.evaluate(() => document.exitFullscreen());
      ok(await until(async () => !(await on())) && await until(async () => await last(f) === UNLOCK), `${name}: leaving from outside (the browser) also calls unlock (${await kbLog(f)})`);
      ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
      await o.ctx.close(); }
    { const o = await context(browser, FAKE_LOCK);
      const f = await viewerLesson(o);
      const fsIsFrame = () => o.p.evaluate(() => { const e = document.fullscreenElement || document.webkitFullscreenElement; return !!e && e.id === 'lesson'; });
      await pressFull(f);
      ok(await until(fsIsFrame) && await until(async () => await last(o.p.mainFrame()) === LOCK), `${name}: Viewer: putting the lesson's frame fullscreen makes the page call lock(["Escape"]) (${await kbLog(o.p.mainFrame())})`);
      ok(['[]', 'null'].includes(await kbLog(f)), `${name}: Viewer: the lesson's frame itself does not call lock (it is not the top window) (${await kbLog(f)})`);
      await f.press('body', 'x');
      ok(await f.evaluate(() => DECK.tools.mode()) === 'laser', `${name}: Viewer: x turns the laser on`);
      await f.press('body', 'Escape');
      await sleep(400);
      ok(await f.evaluate(() => DECK.tools.mode()) === null && await fsIsFrame(), `${name}: Viewer: Esc leaves the laser and fullscreen stays`);
      // the focus on the page, not in the frame (the page held Esc by the lock): the page hands Esc to the lesson (play/main.js forwardKey)
      await f.press('body', 'x');
      await o.p.evaluate(() => { document.getElementById('lesson').blur(); document.body.tabIndex = -1; document.body.focus(); });
      const inPage = await o.p.evaluate(() => document.activeElement === document.body);
      await o.p.keyboard.press('Escape');
      ok(inPage && await until(async () => await f.evaluate(() => DECK.tools.mode()) === null) && await fsIsFrame(), `${name}: Viewer: Esc with the focus on the page (not in the frame) also leaves the laser, and fullscreen stays (focus on the page: ${inPage})`);
      await o.p.evaluate(() => { document.body.removeAttribute('tabindex'); document.getElementById('lesson').focus(); });   // back in the frame for f below
      await f.press('body', 'f');
      ok(await until(async () => !(await fsIsFrame())) && await until(async () => await last(o.p.mainFrame()) === UNLOCK), `${name}: Viewer: f leaves fullscreen and the page calls unlock (${await kbLog(o.p.mainFrame())})`);
      ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
      await o.ctx.close(); }
  } else {
    console.log(`${name}: no keyboard lock (as before)`);
    const o = await context(browser);
    await o.p.goto(site + 'files/lesson.play.ega.html');
    const f = o.p.mainFrame();
    await deckReady(f);
    const has = await o.p.evaluate(() => !!(navigator.keyboard && navigator.keyboard.lock));
    await o.p.keyboard.press('f');
    await until(() => o.p.evaluate(() => !!document.fullscreenElement));
    await o.p.keyboard.press('x');
    const laser = await f.evaluate(() => DECK.tools.mode());
    await o.p.keyboard.press('Escape');
    // WebKit takes Esc to leave fullscreen (the page may not see the key): as before, Esc leaves fullscreen there; a headless browser that
    // does not handle the key passes it to the page, which leaves the laser
    const fsLeft = await until(() => o.p.evaluate(() => !document.fullscreenElement), 3000);
    const released = await f.evaluate(() => DECK.tools.mode() === null);
    ok(!has && laser === 'laser' && (fsLeft || released), `${name}: no navigator.keyboard.lock; Esc in fullscreen behaves as before (${JSON.stringify({ has, laser, fsLeft, released })})`);
    ok(o.errors.length === 0, `${name}: no page errors (${o.errors.join(' | ')})`);
    await o.ctx.close();
  }
  { const o = await context(browser);
    await o.p.goto(site + 'files/host.html');
    const f = await (await o.p.waitForSelector('#f')).contentFrame();
    await deckReady(f);
    ok(!(await fullShown(f)), `${name}: framed in a sandbox without the fullscreen permission: no 「全画面」`);
    await o.ctx.close(); }
}

const chromium = await launch();
await run('Chromium', chromium);
await chromium.close();
let wk = null;
try { wk = await webkit.launch(); } catch (e) { console.log(`skip WebKit: not installed (npx playwright-core install webkit): ${String(e.message || e).split('\n')[0]}`); }
if (wk) { await run('WebKit', wk); await wk.close(); }

console.log(`  info: presses that waited again for the lesson's frame to receive the pointer: ${inputWaits}`);
ok(fsRetries < 2, `the 全画面 button needed a second press at most once in this run (${fsRetries}; "note fullscreen-retry:" lines above)`);
await new Promise((r) => { srv.closeAllConnections(); srv.close(r); });
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
