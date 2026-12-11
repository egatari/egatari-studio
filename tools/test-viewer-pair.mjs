// Egatari Viewer：同じ Egatari ファイルのほかの言語の版（同じ docId、別の lang）へ切り替える（handoff #134）
//   node tools/test-viewer-pair.mjs [作業フォルダ] [--webkit]
// test-all: platform（--platform でも走らせる：WebKit の分は CI の macOS で）
// 確かめること：
//  - ほかの言語の版が最近のファイルになければ、何も出ない。あれば、その言語で「〜で見る」のボタンが出る（最近のファイルから開いても）
//  - 押すと、その版の、同じ id のスライドの頭（ステップ 0）へ。なければ先頭へ。前に見ていた位置へは飛ばない。Viewer の言葉も合わせる
//  - 前に見ていた位置とメモは docId と言語ごと。言語ごとになる前の記録は、次に開いた言語のものになる
//  - 同じ言語の写しはボタンにならない。3 言語で幅が足りなければ「ほかの言語」の一覧。「最近のファイルに保存しない」ときは出ない
//  - Viewer の言葉のボタン（English／日本語）はこれまでどおり
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { webkit } from 'playwright-core';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { buildPlay } from './build-play.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const WEBKIT = args.includes('--webkit');
const work = path.resolve(args.find((a) => !a.startsWith('--')) || fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-viewer-pair-')));
fs.mkdirSync(work, { recursive: true });
console.log('work: ' + work);
let failed = 0;
const ok = (c, m) => { console.log(`  ${c ? 'ok  ' : 'FAIL'} ${m}`); if (!c) failed++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { ms = scaled(ms); const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch { /* retry */ } await sleep(60); } try { return !!(await f()); } catch { return false; } };

// ---------------------------------------------------------------- the pair: the minimal example, and its "translation"
// The Japanese one is built first (the build writes the slide ids into its working folder); the English one is a copy of that
// working folder, so the ids are the same, with lang="en", English headings, and its third slide split in two (a new id) as a
// translation may do
const jaDir = path.join(work, 'src-ja'), enDir = path.join(work, 'src-en'), sameDir = path.join(work, 'src-ja2'), zhDir = path.join(work, 'src-zh');
for (const d of [jaDir, enDir, sameDir, zhDir]) fs.rmSync(d, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), jaDir, { recursive: true, filter: (x) => !/[\\/]out([\\/]|$)/.test(path.relative(ROOT, x)) });
async function portable(dir, name) {
  const out = path.join(work, name + FORMAT.FILE_EXT);
  const b = await buildPortable(path.join(dir, 'deck.html'), { out, subset: false });
  if (!fs.existsSync(out)) fs.writeFileSync(out, b.html);
  return out;
}
const JA = await portable(jaDir, 'lesson-ja');
fs.cpSync(jaDir, enDir, { recursive: true });
fs.cpSync(jaDir, sameDir, { recursive: true });
fs.cpSync(jaDir, zhDir, { recursive: true });
{
  const f = path.join(enDir, 'deck.html');
  let h = fs.readFileSync(f, 'utf8').replace('<html lang="ja"', '<html lang="en"').replace('<h1>勾配降下法の基本</h1>', '<h1>Gradient descent</h1>').replace(/<title>[^<]*<\/title>/, '<title>Gradient descent</title>')
    .replace('<h2>何を最小化するか</h2>', '<h2>What we minimise</h2>');
  // the third slide gets a new id (as when a translator splits one slide into two)
  let n = 0;
  h = h.replace(/<section class="slide"([^>]*)>/g, (m, a) => (++n === 2 ? `<section class="slide"${a.replace(/\sid="[^"]*"/, ' id="s-en-split"')}>` : m));
  fs.writeFileSync(f, h);
  fs.rmSync(path.join(enDir, 'narration.md'), { force: true });   // the Japanese script does not fit the English slides; none is needed here
}
const EN = await portable(enDir, 'lesson-en');
{
  const f = path.join(zhDir, 'deck.html');
  fs.writeFileSync(f, fs.readFileSync(f, 'utf8').replace('<html lang="ja"', '<html lang="zh"').replace(/<title>[^<]*<\/title>/, '<title>梯度下降</title>').replace('<h1>勾配降下法の基本</h1>', '<h1>梯度下降</h1>'));
  fs.rmSync(path.join(zhDir, 'narration.md'), { force: true });
}
const JA2 = await portable(sameDir, 'lesson-ja2');
const ZH = await portable(zhDir, 'lesson-zh');

// ---------------------------------------------------------------- the Viewer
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

// WebKit: a persistent context (Playwright's ephemeral WebKit context cannot keep a Blob in IndexedDB, so recent files would be empty)
const OPTS = { locale: 'ja-JP', viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' };
let browser, ctx;
if (WEBKIT) {
  const dir = path.join(work, 'webkit-profile'); fs.rmSync(dir, { recursive: true, force: true });
  try { ctx = browser = await webkit.launchPersistentContext(dir, OPTS); } catch (e) { console.log('skip: WebKit is not installed: ' + String(e.message).split('\n')[0]); srv.close(); process.exit(0); }
} else { browser = await launch(); ctx = await browser.newContext(OPTS); }
console.log(WEBKIT ? 'WebKit' : 'Chromium');
const errors = [];
await ctx.route((u) => !u.href.startsWith(URL0), (r) => r.abort());
const p = ctx.pages()[0] || await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(URL0); await p.waitForSelector('html[data-ready]');

const st = () => p.evaluate(() => { const s = window.__play.state(); return { lang: s.playing && s.playing.lang, title: s.playing && s.playing.title, slide: s.slideKey, step: s.stepKey, pair: s.pair, timeline: s.playing && s.playing.timeline }; });
const ready = () => until(async () => { const el = await p.$('#lesson'); const f = el && await el.contentFrame(); return f && await f.evaluate(() => !!(window.DECK && DECK.ready)); }, 15000);
const button = () => p.evaluate(() => { const b = document.getElementById('b-lang'); return { text: b.textContent, lang: b.lang, label: b.getAttribute('aria-label') }; });

let b;
const seekLast = async (slide) => { const tl = (await st()).timeline; const steps = tl.filter((x) => x.s === slide); await p.evaluate(([sl, k]) => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'seek', slide: sl, step: k, t: null }, '*'), [slide, steps[steps.length - 1].k]); return steps; };
const trans = () => p.evaluate(() => { const box = document.getElementById('trans'); return { hidden: box.hidden, buttons: [...box.querySelectorAll('button')].map((b) => ({ text: b.textContent, lang: b.lang })), select: box.querySelector('select') ? [...box.querySelectorAll('option')].map((o) => o.textContent) : null, langs: window.__play.state().trans }; });
const resumeKeys = () => p.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('egatari-viewer-resume') || '{}')));
const closeIt = async () => { await p.click('#b-close'); return until(() => p.evaluate(() => !document.getElementById('start').hidden)); };

// the Japanese file alone: no other language in recent files, nothing shows
await p.setInputFiles('#file', JA);
ok(await ready(), 'the Japanese file opens');
let s = await st();
const docId = await p.evaluate(() => window.__play.state().playing.docId);
let t = await trans();
ok(t.hidden && !t.langs.length, 'no other language in recent files: nothing shows ' + JSON.stringify(t));
ok(await until(async () => (await p.evaluate(() => window.__play.state().markup.record && window.__play.state().markup.record.docId)) === docId + '~ja'), 'its notes are kept per docId and language');
const jaTimeline = s.timeline;
const slide2 = [...new Set(jaTimeline.map((x) => x.s))][1];
// a position kept before positions were kept per language (under the docId alone) becomes the Japanese one's
ok(await closeIt(), 'closed');
await p.evaluate(([d, sl, k]) => localStorage.setItem('egatari-viewer-resume', JSON.stringify({ ['doc:' + d]: { s: sl, k, at: Date.now() } })), [docId, slide2, jaTimeline.filter((x) => x.s === slide2)[0].k]);
await p.click('#recent button.open');
ok(await ready() && await until(async () => (await st()).slide === slide2), 'reopened from recent files: the position kept before (docId alone) is used ' + JSON.stringify((await st()).slide));
ok(JSON.stringify(await resumeKeys()) === JSON.stringify(['doc:' + docId + '~ja']), 'and it is now the Japanese one\'s ' + JSON.stringify(await resumeKeys()));

// the English one opened once: from now on each shows a button to the other
await p.setInputFiles('#file', EN);
ok(await until(async () => (await st()).lang === 'en') && await ready(), 'the English file opens');
ok(await until(async () => (await trans()).buttons.length === 1), 'a button shows');
t = await trans();
ok(t.buttons[0].text === '日本語で見る' && t.buttons[0].lang === 'ja', 'written in Japanese: 日本語で見る ' + JSON.stringify(t));
// an iPad mini held upright (744 px): the title keeps room, the badge goes first (then 「閉じる」); held sideways (1133 px) all stay
const fit = () => p.evaluate(() => { const bar = document.getElementById('bar'); const k = document.getElementById('lesson-kind'); return { cls: ['fit-kind', 'fit-close'].filter((c) => bar.classList.contains(c)), kind: !!k.offsetParent, info: Math.round(document.getElementById('lesson-info').getBoundingClientRect().width), over: [...document.querySelectorAll('#bar .bar-buttons > :not([hidden])')].some((b) => b.getBoundingClientRect().left < document.getElementById('lesson-info').getBoundingClientRect().right - 1) }; });
const vp0 = p.viewportSize();
await p.setViewportSize({ width: 744, height: 1133 });
let f = null;
ok(await until(async () => { f = await fit(); return f.cls.includes('fit-kind'); }), '744 px upright: the badge goes ' + JSON.stringify(f));
await p.screenshot({ path: path.join(work, 'bar-744.png'), clip: { x: 0, y: 0, width: 744, height: 72 } });   // to look at
ok(f.info >= 120 && !f.over, 'and the title has room, nothing over it ' + JSON.stringify(f));
await p.setViewportSize({ width: 1133, height: 744 });
ok(await until(async () => { f = await fit(); return !f.cls.length && f.kind; }), '1133 px sideways: the badge and 「ファイルを閉じる」 stay ' + JSON.stringify(f));
await p.screenshot({ path: path.join(work, 'bar-1133.png'), clip: { x: 0, y: 0, width: 1133, height: 72 } });
// pressed, マークアップ says how to leave (#161): at both widths the markup bar still fits with the longer name
const END = { ja: 'マークアップを終了', en: 'End markup' };
for (const w of [1133, 744]) {
  await p.setViewportSize(w === 744 ? { width: 744, height: 1133 } : { width: 1133, height: 744 });
  await until(() => p.isVisible('#b-markup'));
  await p.click('#b-markup');
  const m = await p.evaluate(() => { const bar = document.getElementById('bar'), b = document.getElementById('b-markup');
    return { lang: document.documentElement.lang, pressed: b.getAttribute('aria-pressed'), fits: bar.scrollWidth <= bar.clientWidth && document.documentElement.scrollWidth <= innerWidth,
      right: Math.round(Math.max(...[...document.querySelectorAll('#markup-bar > :not([hidden]), #b-markup')].map((e) => e.getBoundingClientRect().right))) }; });
  const name = END[m.lang.slice(0, 2)] || END.ja;
  ok(m.pressed === 'true' && (await p.getByRole('button', { name, exact: true }).count()) === 1 && m.fits && m.right <= w,
    `${w} px, markup open: the button is named 「${name}」 and the markup bar fits ` + JSON.stringify(m));
  await p.screenshot({ path: path.join(work, `markup-${w}.png`), clip: { x: 0, y: 0, width: w, height: 72 } });
  await p.click('#b-markup');
  ok((await p.getAttribute('#b-markup', 'aria-pressed')) === 'false' && (await p.getByRole('button', { name, exact: true }).count()) === 0, `${w} px: pressed again, it closes and the name goes back`);
}
await p.setViewportSize(vp0);
b = await button();
ok(b.text === 'English' || b.text === '日本語', 'the Viewer\'s language button is still there ' + JSON.stringify(b));
await seekLast(slide2);
ok(await until(async () => (await st()).slide === slide2), 'English slide 2, its last step');
await p.click('#trans button');
ok(await until(async () => { const x = await st(); return x.lang === 'ja' && x.slide === slide2; }), 'Japanese: the same slide ' + JSON.stringify(await st()));
s = await st();
const head2 = s.timeline.find((x) => x.s === slide2);
ok(await until(async () => (await st()).step === head2.k), 'at its head (step 0) ' + JSON.stringify({ step: (await st()).step, head: head2.k }));
ok(await p.evaluate(() => document.documentElement.lang === 'ja'), 'the Viewer\'s words follow: Japanese');
ok(await until(async () => { const x = await trans(); return x.buttons.length === 1 && x.buttons[0].text === 'View in English' && x.buttons[0].lang === 'en'; }), 'the button now: View in English ' + JSON.stringify(await trans()));
ok(await until(() => p.evaluate(() => document.activeElement && document.activeElement.closest && !!document.activeElement.closest('#trans'))), 'the focus is on the button back');
// to English again, then its split slide (an id the Japanese one has not) → back to Japanese goes to the first slide
await p.click('#trans button');
ok(await until(async () => { const x = await st(); return x.lang === 'en' && x.slide === slide2; }), 'English again, slide 2');
ok(await p.evaluate(() => document.documentElement.lang === 'en' && document.getElementById('b-close').textContent.includes('Close')), 'the Viewer\'s words: English');
s = await st();
const head3 = s.timeline.find((x) => x.s === 's-en-split');
ok(!!head3 && !jaTimeline.some((x) => x.s === 's-en-split'), 'the English slide 3 has an id the Japanese one has not');
await p.evaluate(([sl, k]) => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'seek', slide: sl, step: k, t: null }, '*'), [head3.s, head3.k]);
ok(await until(async () => (await st()).slide === 's-en-split'), 'English slide 3');
await until(async () => (await trans()).buttons.length === 1);
await p.click('#trans button');
ok(await until(async () => { const x = await st(); return x.lang === 'ja' && x.slide === jaTimeline[0].s; }), 'Japanese: no slide with that id, so the first slide ' + JSON.stringify(await st()));
await sleep(scaled(800));
ok((await st()).slide === jaTimeline[0].s && await p.evaluate(() => document.getElementById('resume').hidden), 'and it stays there: no jump to the kept position, no resume notice');
const keys = await resumeKeys();
ok(keys.includes('doc:' + docId + '~en') && !keys.includes('doc:' + docId), 'positions are kept per language ' + JSON.stringify(keys));
ok(await until(async () => (await p.evaluate(() => window.__play.state().markup.record && window.__play.state().markup.record.docId)) === docId + '~ja'), 'notes per language');

// a notes backup records its language; one made on the English file is not read into the Japanese one (annotations.md, handoff #134)
const backup = (extra) => ({ name: 'b.ega-notes.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ format: 'egatari-notes', version: 1, docId, ...extra, madeOn: {}, highlights: [], notes: [], ink: [] })) });
const xStatus = () => p.evaluate(() => document.getElementById('x-status').textContent);
await p.setInputFiles('#x-file', backup({ lang: 'en' }));
ok(await until(async () => /英語のファイルのもの/.test(await xStatus())), 'a backup made on the English file: told so, not read in ' + JSON.stringify(await xStatus()));
await p.setInputFiles('#x-file', backup({ lang: 'ja' }));
ok(await until(async () => !/のファイルのもの|別のファイル/.test(await xStatus()) && (await xStatus()) !== ''), 'one made on the Japanese file is read in ' + JSON.stringify(await xStatus()));
await p.evaluate(() => { document.getElementById('x-status').textContent = ''; });
await p.setInputFiles('#x-file', backup({}));
ok(await until(async () => !/のファイルのもの|別のファイル/.test(await xStatus()) && (await xStatus()) !== ''), 'one without a language (made before) is read in ' + JSON.stringify(await xStatus()));
ok(await until(async () => (await p.evaluate(() => window.__play.state().markup.record && window.__play.state().markup.record.lang)) === 'ja'), 'the record kept on this device has the file\'s language');

// closing: nothing left; the Viewer's language button switches the Viewer's words as before
ok(await closeIt(), 'closed');
t = await trans();
ok(t.hidden && !t.langs.length, 'no button after closing');
b = await button();
await p.click('#b-lang');
ok(await until(() => p.evaluate((x) => document.documentElement.lang !== x, b.lang === 'ja' ? 'en' : 'ja')), 'the Viewer\'s language button switches its words');

// a copy in the same language is not another language
await p.setInputFiles('#file', JA2);
ok(await ready(), 'a Japanese copy opens');
ok(await until(async () => JSON.stringify((await trans()).langs) === '["en"]'), 'only English is offered, not the other Japanese one ' + JSON.stringify(await trans()));

// three languages: two buttons; on a narrow screen, one list
await p.setInputFiles('#file', ZH);
ok(await until(async () => (await st()).lang === 'zh') && await ready(), 'the Chinese file opens');
ok(await until(async () => (await trans()).langs.length === 2), 'two other languages ' + JSON.stringify(await trans()));
t = await trans();
ok(t.buttons.map((x) => x.text).sort().join('|') === ['View in English', '日本語で見る'].sort().join('|'), 'a button each, in its own language ' + JSON.stringify(t));
await p.setViewportSize({ width: 700, height: 820 });
ok(await until(async () => !!(await trans()).select), 'a narrow screen: one list instead ' + JSON.stringify(await trans()));
t = await trans();
ok(t.select && /ほかの言語|Other languages/.test(t.select[0]) && t.select.length === 3, 'ほかの言語, then the two ' + JSON.stringify(t.select));
await p.selectOption('#trans select', 'en');
ok(await until(async () => (await st()).lang === 'en'), 'choosing English switches');
await p.setViewportSize({ width: 1180, height: 820 });

// files not kept: nothing shows
ok(await closeIt(), 'closed');
await p.uncheck('#keep');
await p.setInputFiles('#file', EN);
ok(await ready(), 'opened without keeping it');
await sleep(scaled(600));
ok((await trans()).hidden, 'files not kept: no button');

ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
await browser.close(); srv.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
