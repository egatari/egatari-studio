// 発表者ビューと 2 つ目の画面（handoff #143 の B）
//   node tools/test-presenter-screen.mjs [作業用のフォルダ]
// Chromium で Window Management API を偽物にする（window.getScreenDetails・screen.isExtended・permissions の "window-management"）。
// Element.prototype.requestFullscreen は渡された screen を記録してから本物を（screen なしで）呼び、window.open は features を記録する。
// 見本：examples/minimal を組んだデッキ。127.0.0.1 で配るもの（http）と file:// のもの
//   #1  画面 2 つ・許可済み：p で、本体を今の画面でない画面（主でない画面）で全画面にし、発表者ビューを今の画面の位置と大きさで開く。
//       別の画面に出した発表の間の本体の p は「発表を終える」：発表者ビューを閉じて全画面も出る。
//       全画面の後で窓を開けなかったら知らせ、もう一度の p で窓だけを今の画面に開く
//   #2  今までどおり（features は width=1400,height=820、screen を渡す全画面なし）：画面 1 つ（isExtended が false：一覧も取らない）・
//       一覧が画面 1 つ・許可を断られている・一覧を断られた・API がない
//   #3  発表者ビューの「スライドを 2 つ目の画面に出す」：http で API があり画面が 2 つのときだけ出る（つないだら出る）。押すと本体が
//       p と同じ画面で全画面になり、発表者ビューが今の画面へ動く。断られたら知らせ。file:// と API のないときは出ない
//   #4  file:// でも #1 と #2 の API がないとき
//   #6  file:// で許可が granted でない（prompt・denied）：画面の一覧を取らず今までどおりの窓。発表者ビューに設定の案内を 1 度だけ
//       （閉じて開き直しても 2 度目は出ない）。http の prompt では案内を出さず、一覧を取る。file:// で granted なら #1 のとおり
//   #7  発表を終える（本物の発表者ビュー）：別の画面に出した発表の間、発表者ビューの p の行は「発表を終える」で、p で発表者ビューが閉じ
//       本体の全画面も出る（exitFullscreen）。閉じるのボタン（×）では全画面が残る。画面 1 つの発表者ビューは今までどおり「閉じる」
//   #5  Egatari Viewer：枠の中の p では画面の一覧を取らない（Viewer には発表者ビューがない：枠は窓を開けない）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { buildPlay } from './build-play.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-presenter-screen-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch { /* retry */ } await sleep(80); } try { return !!(await f()); } catch { return false; } };

// ---------------------------------------------------------------- 見本と配る口
const FX = path.join(work, 'fx');
fs.mkdirSync(FX, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'examples/minimal/deck.html'), path.join(FX, 'deck.html'));
fs.copyFileSync(path.join(ROOT, 'examples/minimal/narration.md'), path.join(FX, 'narration.md'));
execFileSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(FX, 'deck.html')], { stdio: 'pipe' });
const OUT = path.join(FX, 'out');
const PLAY = path.join(work, '_play');
await buildPlay({ out: PLAY, endpoints: [], devLoopback: true, tag: '' });
const LESSON = path.join(work, 'lesson.play.ega.html');
fs.writeFileSync(LESSON, (await buildPortable(path.join(FX, 'deck.html'), { playOnly: true })).html);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.mp3': 'audio/mpeg' };
const serve = async (dir) => {
  const srv = http.createServer((q, r) => {
    let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
    if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dir, p);
    if (!f.startsWith(dir) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
    r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
    fs.createReadStream(f).pipe(r);
  });
  await new Promise((res) => srv.listen(0, '127.0.0.1', res));
  return { srv, base: `http://127.0.0.1:${srv.address().port}/` };
};
const S_DECK = await serve(OUT), S_PLAY = await serve(PLAY);

// ---------------------------------------------------------------- 偽の Window Management API（窓ごとに window.__scr で切り替える）
// __scr：{api, ext, screens (1|2), perm ('granted'|'prompt'|'denied'), reject, realOpen}
const STUB = () => {
  const log = window.__log = { gsd: 0, rf: [], open: [], move: [] };
  const cfg = () => Object.assign({ api: true, ext: true, screens: 2, perm: 'granted', reject: false, realOpen: false }, window.__scr || {});
  const mk = (label, isPrimary, l, t, w, h) => ({ label, isPrimary, availLeft: l, availTop: t, availWidth: w, availHeight: h, left: l, top: t, width: w, height: h });
  // 今の画面（ノート PC：主）と、プロジェクター。今の窓はノート PC の画面
  const A = mk('laptop', true, 0, 25, 1512, 957), B = mk('projector', false, 1512, 0, 1920, 1080);
  const gsd = function () {
    log.gsd++;
    const c = cfg();
    if (c.reject) return Promise.reject(new DOMException('denied', 'NotAllowedError'));
    return Promise.resolve({ screens: c.screens >= 2 ? [A, B] : [A], currentScreen: A });
  };
  Object.defineProperty(window, 'getScreenDetails', { configurable: true, get() { return cfg().api ? gsd : undefined; } });
  Object.defineProperty(Screen.prototype, 'isExtended', { configurable: true, get() { return cfg().ext; } });
  const q = navigator.permissions.query.bind(navigator.permissions);
  navigator.permissions.query = (d) => d && d.name === 'window-management' ? Promise.resolve({ state: cfg().perm }) : q(d);
  const rf = Element.prototype.requestFullscreen;
  Element.prototype.requestFullscreen = function (o) {
    log.rf.push(o && o.screen ? o.screen.label : null);
    return rf.call(this);   // 本物（偽の screen は渡せない）。使う人の操作がなければ断られる
  };
  const ex = Document.prototype.exitFullscreen;
  Document.prototype.exitFullscreen = function () { log.exit = (log.exit || 0) + 1; return ex.call(this); };
  const open = window.open;
  window.open = function (u, n, f) {
    log.open.push(f || '');
    if (cfg().blockOpen && log.open.length === 1) return null;   // 窓を開けなかった（ポップアップを止められた）
    if (cfg().realOpen) return open.call(window, u, n, f);
    return { closed: false, postMessage() {}, close() { this.closed = true; log.closed = true; }, focus() {} };
  };
  window.moveTo = (x, y) => log.move.push(['move', x, y]);
  window.resizeTo = (w, h) => log.move.push(['resize', w, h]);
};

const OLD = 'width=1400,height=820', HOME = 'left=0,top=25,width=1512,height=957';
const browser = await launch();
const errs = [];
async function openDeck(url, scr) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' });
  await ctx.addInitScript(STUB);
  if (scr) await ctx.addInitScript((s) => { window.__scr = s; }, scr);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(20000) });
  await p.mouse.click(1000, 120);
  return { ctx, p };
}
const log = (p) => p.evaluate(() => JSON.parse(JSON.stringify(window.__log)));
const fsOn = (p) => p.evaluate(() => !!document.fullscreenElement);

async function deckCases(name, url, { button }) {
  console.log(`${name}: the file itself`);
  // #1 画面 2 つ・許可済み
  { const { ctx, p } = await openDeck(url);
    await p.keyboard.press('p');
    await until(async () => (await log(p)).open.length > 0);
    const l = await log(p);
    ok(l.gsd === 1 && JSON.stringify(l.rf) === '["projector"]', `#1 ${name}: p with two screens asks for fullscreen on the other screen (not the current, not the primary) ${JSON.stringify(l)}`);
    ok(JSON.stringify(l.open) === JSON.stringify([HOME]), `#1 ${name}: and opens the presenter view on the current screen, at its size (${l.open})`);
    ok(await until(() => fsOn(p)), `#1 ${name}: the main window is fullscreen`);
    await p.keyboard.press('p');
    ok(await until(async () => (await log(p)).closed === true) && await until(async () => !(await fsOn(p))) && (await log(p)).exit >= 1,
      `#1 ${name}: p again ends the presentation: the presenter view closes and the slides leave fullscreen`);
    await ctx.close(); }
  { const { ctx, p } = await openDeck(url);
    await p.keyboard.press('p');
    ok(await until(() => fsOn(p)), `#1 ${name}: two screens again: fullscreen`);
    await p.keyboard.press('f');
    ok(await until(async () => !(await fsOn(p))), `#1 ${name}: f leaves fullscreen`);
    await ctx.close(); }
  // #1 全画面の後で窓を開けなかった
  { const { ctx, p } = await openDeck(url, { blockOpen: true });
    await p.keyboard.press('p');
    ok(await until(() => p.evaluate(() => { const t = document.getElementById('deck-toast'); return !!t && t.classList.contains('show') && /発表者ビューを開けませんでした。もう一度 p を押してください/.test(t.textContent); })) && await fsOn(p),
      `#1 ${name}: when the window could not open after fullscreen: a notice; the slides stay fullscreen`);
    await p.keyboard.press('p');
    await until(async () => (await log(p)).open.length > 1);
    const l = await log(p);
    ok(JSON.stringify(l.open) === JSON.stringify([HOME, HOME]) && l.rf.length === 1 && l.gsd === 1, `#1 ${name}: p again opens only the window, on the remembered screen ${JSON.stringify(l)}`);
    await ctx.close(); }
  // #2 今までどおり
  const file = url.startsWith('file:');
  for (const [what, scr, gsd] of [['one screen (isExtended false)', { ext: false }, 0], ['a list with one screen', { screens: 1 }, 1],
    ['permission denied', { perm: 'denied' }, 0], ['the list refused', { perm: 'prompt', reject: true }, file ? 0 : 1], ['no API', { api: false }, 0]]) {
    const { ctx, p } = await openDeck(url, scr);
    await p.keyboard.press('p');
    await until(async () => (await log(p)).open.length > 0);
    await sleep(200);
    const l = await log(p);
    ok(l.gsd === gsd && l.rf.length === 0 && JSON.stringify(l.open) === JSON.stringify([OLD]) && !(await fsOn(p)),
      `#2 ${name}: ${what}: the presenter view opens as before (${l.open}), no fullscreen ${JSON.stringify(l)}`);
    await ctx.close();
  }
  // #6 file:// で許可がないときの案内
  const hintShown = (pv) => pv.evaluate(() => { const h = document.getElementById('pv-hint'); return !!h && !h.hidden && h.offsetParent !== null; });
  for (const perm of ['prompt', 'denied']) {
    const { ctx, p } = await openDeck(url, { perm, realOpen: true });
    let [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close');
    const l = await log(p);
    if (file) {
      ok(l.gsd === 0 && l.rf.length === 0 && JSON.stringify(l.open) === JSON.stringify([OLD]), `#6 ${name}: permission ${perm}: no screen list, the window as before ${JSON.stringify(l)}`);
      ok(await until(() => hintShown(pv)), `#6 ${name}: permission ${perm}: the presenter view shows how to allow it in Chrome's settings`);
      const text = await pv.textContent('#pv-hint p');
      ok(/chrome:\/\/settings\/content\/windowManagement/.test(text) && /file:\/\/\/\*/.test(text) && /「全ディスプレイのウィンドウ管理が許可されています」/.test(text), `#6 ${name}: the notice names the setting (${text})`);
      await pv.click('#pv-hint-x');
      ok(!(await hintShown(pv)), `#6 ${name}: its 閉じる hides it`);
    } else {
      ok(perm === 'denied' ? l.gsd === 0 : l.gsd === 1, `#6 ${name}: permission ${perm}: as before over http (${l.gsd} screen lists)`);
      await sleep(1200);
      ok(!(await hintShown(pv)), `#6 ${name}: permission ${perm}: no notice over http`);
    }
    await p.bringToFront();
    await p.keyboard.press('p');
    await until(() => pv.isClosed());
    [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close'); await sleep(1200);
    ok(!(await hintShown(pv)), `#6 ${name}: permission ${perm}: the second presenter view has no notice (once per page)`);
    await ctx.close();
  }
  // #6b Edge（#145）：Edge にも getScreenDetails がある。案内は Edge の設定（edge://）で、Chrome の設定の見出しは引かない
  if (file) for (const [what, init] of [['brands', () => { Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => ({ brands: [{ brand: 'Chromium', version: '156' }, { brand: 'Microsoft Edge', version: '156' }] }) }); }],
    ['no brands, UA Edg/', () => { Object.defineProperty(navigator, 'userAgentData', { configurable: true, get: () => undefined }); Object.defineProperty(navigator, 'userAgent', { configurable: true, get: () => 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/156.0.0.0 Safari/537.36 Edg/156.0.0.0' }); }]]) {
    const { ctx, p } = await openDeck(url, { perm: 'prompt', realOpen: true });
    await ctx.addInitScript(init);
    const [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close');
    ok(await until(() => hintShown(pv)), `#6b ${name}: Edge (${what}): the notice shows`);
    const text = await pv.textContent('#pv-hint p');
    ok(/Edge の設定/.test(text) && /edge:\/\/settings\/content\/windowManagement/.test(text) && /file:\/\/\/\*/.test(text) && !/chrome:|Chrome|「全ディスプレイ/.test(text),
      `#6b ${name}: Edge (${what}): the notice names Edge's setting, not Chrome's (${text})`);
    await ctx.close();
  }
  // #7 発表を終える（本物の発表者ビュー）
  { const { ctx, p } = await openDeck(url, { realOpen: true });
    let [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close');
    ok(await until(() => fsOn(p)), `#7 ${name}: two screens: the slides are fullscreen and the presenter view is open`);
    ok(await until(async () => await pv.textContent('#pv-key-p') === '発表を終える') && /全画面は残る/.test(await pv.getAttribute('#pv-close', 'title')),
      `#7 ${name}: the presenter view's p reads 「発表を終える」; its close button says the slides stay (${await pv.getAttribute('#pv-close', 'title')})`);
    const e0 = (await log(p)).exit || 0;
    await pv.bringToFront();
    await pv.keyboard.press('p').catch(() => {});
    ok(await until(() => pv.isClosed()) && await until(async () => !(await fsOn(p))) && ((await log(p)).exit || 0) > e0,
      `#7 ${name}: p in the presenter view ends the presentation: the view closes and the slides leave fullscreen`);
    await p.bringToFront();
    [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close');
    ok(await until(() => fsOn(p)), `#7 ${name}: p again starts it again`);
    // 発表者ビューを前に出し、全画面の切り替えが落ち着いてから押す（Linux の CI で、後ろの窓のまま押して click が時間切れになった。#80）
    await pv.bringToFront();
    await pv.waitForFunction(() => document.visibilityState === 'visible', null, { timeout: scaled(5000) }).catch(() => {});
    await sleep(300);
    // 押すと窓そのものが閉じるので、click が終わる前に閉じれば「閉じた」と投げる（Linux の CI で 1 回。#80）：閉じていれば押しは届いている
    await pv.click('#pv-close', { noWaitAfter: true }).catch((e) => { if (!pv.isClosed()) throw e; });
    ok(await until(() => pv.isClosed()) && await fsOn(p), `#7 ${name}: the close button (×) closes the view; the slides stay fullscreen`);
    await ctx.close(); }
  { const { ctx, p } = await openDeck(url, { ext: false, realOpen: true });
    const [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    await pv.waitForSelector('#pv-close'); await sleep(800);
    ok(await pv.textContent('#pv-key-p') === '閉じる' && await pv.getAttribute('#pv-close', 'title') === '発表者ビューを閉じる（p）', `#7 ${name}: with one screen the presenter view's p still reads 「閉じる」`);
    await ctx.close(); }
  // #3 発表者ビューのボタン
  { const { ctx, p } = await openDeck(url, { ext: false, realOpen: true });
    const [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    pv.on('pageerror', (e) => errs.push('presenter: ' + e.message));
    await pv.waitForSelector('#pv-close');
    const shown = () => pv.evaluate(() => { const b = document.getElementById('pv-screen'); return !!b && !b.hidden && b.offsetParent !== null; });
    ok(!(await shown()), `#3 ${name}: with one screen the presenter view has no 「スライドを 2 つ目の画面に出す」`);
    // 画面をつなぐ
    await pv.evaluate(() => { window.__scr = { ext: true }; screen.dispatchEvent(new Event('change')); });
    await p.evaluate(() => { window.__scr = { ext: true }; });
    if (!button) {
      ok(!(await shown()), `#3 ${name}: not shown on file:// (a delegated message cannot reach the main window)`);
    } else {
      ok(await until(shown), `#3 ${name}: when a second screen is connected, the button appears`);
      const label = await pv.textContent('#pv-screen');
      ok(label === 'スライドを 2 つ目の画面に出す', `#3 ${name}: its label (${label})`);
      await pv.click('#pv-screen');
      ok(await until(async () => JSON.stringify((await log(p)).rf) === '["projector"]') && await until(() => fsOn(p)),
        `#3 ${name}: pressing it puts the slides fullscreen on the other screen, as p does ${JSON.stringify(await log(p))}`);
      ok(await until(async () => JSON.stringify((await log(pv)).move) === '[["move",0,25],["resize",1512,957]]'),
        `#3 ${name}: and the presenter view moves to the current screen ${JSON.stringify((await log(pv)).move)}`);
      ok((await log(p)).open.length === 1, `#3 ${name}: no second presenter window`);
      await p.keyboard.press('f');
      ok(await until(async () => !(await fsOn(p))), `#3 ${name}: f leaves fullscreen`);
      // 断られた
      await p.evaluate(() => { window.__scr = { ext: true, perm: 'denied' }; });
      await pv.click('#pv-screen');
      ok(await until(() => pv.evaluate(() => { const m = document.getElementById('pv-scr-msg'); return !m.hidden && m.textContent === 'スライドを 2 つ目の画面に出せませんでした'; })) && !(await fsOn(p)),
        `#3 ${name}: refused: the presenter view says so; no fullscreen`);
      // API がない
      await pv.evaluate(() => { window.__scr = { ext: true, api: false }; screen.dispatchEvent(new Event('change')); });
      ok(!(await shown()), `#3 ${name}: not shown without the API`);
    }
    await ctx.close(); }
}

try {
  await deckCases('http', S_DECK.base + 'deck.html', { button: true });
  await deckCases('file://', pathToFileURL(path.join(OUT, 'deck.html')).href, { button: false });

  // #5 Egatari Viewer
  console.log('Egatari Viewer');
  { const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP', serviceWorkers: 'block' });
    await ctx.addInitScript(STUB);
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push('viewer: ' + e.message));
    await p.goto(S_PLAY.base); await p.waitForSelector('html[data-ready]', { timeout: scaled(20000) });
    await p.setInputFiles('#file', LESSON);
    await p.waitForSelector('#lesson', { timeout: scaled(20000) });
    let f = null;
    const ready = await until(async () => { f = await (await p.$('#lesson')).contentFrame(); return !!f && await f.evaluate(() => !!(window.DECK && DECK.ready)); }, scaled(20000));
    ok(ready, '#5 viewer: the lesson is ready');
    if (ready) {
      await f.click('body', { position: { x: 600, y: 300 } }).catch(() => {});
      await f.press('body', 'p');
      await sleep(800);
      const inFrame = await f.evaluate(() => window.__log ? { gsd: window.__log.gsd, rf: window.__log.rf } : null);
      const page = await log(p);
      ok((!inFrame || (inFrame.gsd === 0 && inFrame.rf.length === 0)) && page.gsd === 0 && page.rf.length === 0 && !(await fsOn(p)),
        `#5 viewer: p in the lesson's frame asks for no screens and no fullscreen ${JSON.stringify({ inFrame, page })}`);
    }
    await ctx.close(); }
} finally {
  await browser.close();
  S_DECK.srv.close(); S_PLAY.srv.close();
}
ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
if (fails) { console.log(`test-presenter-screen: ${fails} failed`); process.exit(1); }
console.log('test-presenter-screen: all ok');
