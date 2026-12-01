// Egatari Viewer：日英のファイルを組にして、言語のボタンで切り替える（handoff #134）
//   node tools/test-viewer-pair.mjs [作業フォルダ] [--webkit]
// test-all: platform（--platform でも走らせる：WebKit の分は CI の macOS で）
// 確かめること：
//  - 2 つのファイルをまとめて選ぶと組で開き、Viewer の言語のファイルから始まる。言語のボタンはもう 1 つの言語の名前
//  - 押すと、もう 1 つのファイルの、同じ id のスライドの頭（ステップ 0）へ。Viewer の言葉もその言語に
//  - 同じ id のスライドがなければ先頭へ。切り替えでは前に見ていた位置（resume）へ飛ばない
//  - 同じ言語の 2 つ・ライブのある教材は組にしない（知らせる）。閉じると、言語のボタンは Viewer の言葉に戻る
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
const jaDir = path.join(work, 'src-ja'), enDir = path.join(work, 'src-en'), sameDir = path.join(work, 'src-ja2');
for (const d of [jaDir, enDir, sameDir]) fs.rmSync(d, { recursive: true, force: true });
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
const JA2 = await portable(sameDir, 'lesson-ja2');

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

let browser;
if (WEBKIT) { try { browser = await webkit.launch(); } catch (e) { console.log('skip: WebKit is not installed: ' + String(e.message).split('\n')[0]); srv.close(); process.exit(0); } }
else browser = await launch();
console.log(WEBKIT ? 'WebKit' : 'Chromium');
const errors = [];
const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 1180, height: 820 }, serviceWorkers: 'block' });
await ctx.route((u) => !u.href.startsWith(URL0), (r) => r.abort());
const p = await ctx.newPage();
p.on('pageerror', (e) => errors.push(e.message));
await p.goto(URL0); await p.waitForSelector('html[data-ready]');

const st = () => p.evaluate(() => { const s = window.__play.state(); return { lang: s.playing && s.playing.lang, title: s.playing && s.playing.title, slide: s.slideKey, step: s.stepKey, pair: s.pair, timeline: s.playing && s.playing.timeline }; });
const ready = () => until(async () => { const el = await p.$('#lesson'); const f = el && await el.contentFrame(); return f && await f.evaluate(() => !!(window.DECK && DECK.ready)); }, 15000);
const button = () => p.evaluate(() => { const b = document.getElementById('b-lang'); return { text: b.textContent, lang: b.lang, label: b.getAttribute('aria-label') }; });

// two files chosen together
await p.setInputFiles('#file', [EN, JA]);
ok(await ready(), 'the pair opens');
let s = await st();
ok(s.pair && s.pair.n === 2 && s.lang === 'ja', 'the one in the Viewer\'s language (Japanese) plays first ' + JSON.stringify({ pair: s.pair, lang: s.lang }));
let b = await button();
ok(b.text === 'English' && b.lang === 'en' && /English/.test(b.label || ''), 'the language button names the other one, in its own language ' + JSON.stringify(b));
const jaTimeline = s.timeline;
// slide 2 (the same id in both), a later step
const slide2 = [...new Set(jaTimeline.map((x) => x.s))][1];
const steps2 = jaTimeline.filter((x) => x.s === slide2);
await p.evaluate(([sl, k]) => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'seek', slide: sl, step: k, t: null }, '*'), [slide2, steps2[steps2.length - 1].k]);
ok(await until(async () => (await st()).slide === slide2), 'on slide 2, its last step ' + JSON.stringify({ slide2, steps: steps2.length }));
await p.click('#b-lang');
ok(await until(async () => { const x = await st(); return x.lang === 'en' && x.slide === slide2; }), 'English: the same slide ' + JSON.stringify(await st()));
s = await st();
const head2 = s.timeline.find((x) => x.s === slide2);
ok(await until(async () => (await st()).step === head2.k) && steps2.length > 1, 'at its head (step 0), not at the step the Japanese one was on ' + JSON.stringify({ step: (await st()).step, head: head2.k }));
ok(await p.evaluate(() => document.documentElement.lang === 'en' && document.getElementById('b-close').textContent.includes('Close')), 'the Viewer\'s words follow: English');
b = await button();
ok(b.text === '日本語' && b.lang === 'ja', 'the button now says 日本語 ' + JSON.stringify(b));
ok(await p.evaluate(() => document.activeElement && document.activeElement.id === 'b-lang'), 'the focus stays on the button');
// slide 3: in English it has a new id → back to Japanese goes to the first slide
const enSlides = [...new Set(s.timeline.map((x) => x.s))];
ok(enSlides[2] === 's-en-split' && !jaTimeline.some((x) => x.s === 's-en-split'), 'the English slide 3 has an id the Japanese one has not ' + JSON.stringify(enSlides));
const head3 = s.timeline.find((x) => x.s === 's-en-split');
await p.evaluate(([sl, k]) => document.getElementById('lesson').contentWindow.postMessage({ egatari: 'seek', slide: sl, step: k, t: null }, '*'), [head3.s, head3.k]);
ok(await until(async () => (await st()).slide === 's-en-split'), 'English slide 3');
await p.click('#b-lang');
ok(await until(async () => { const x = await st(); return x.lang === 'ja' && x.slide === jaTimeline[0].s; }), 'Japanese: no slide with that id, so the first slide ' + JSON.stringify(await st()));
await sleep(scaled(800));
ok((await st()).slide === jaTimeline[0].s && await p.evaluate(() => document.getElementById('resume').hidden), 'and it stays there: no jump to a kept position, no resume notice');
ok(await p.evaluate(() => document.documentElement.lang === 'ja'), 'the Viewer\'s words: Japanese again');

// closing ends the pair: the button is the Viewer's language button again
await p.click('#b-close');
ok(await until(() => p.evaluate(() => !document.getElementById('start').hidden)), 'closed');
b = await button();
ok(b.text === 'English' && !b.label, 'the language button switches the Viewer\'s words again ' + JSON.stringify(b));
await p.click('#b-lang');
ok(await until(() => p.evaluate(() => document.documentElement.lang === 'en')), 'and it does');
await p.click('#b-lang');
ok(await until(() => p.evaluate(() => document.documentElement.lang === 'ja')), 'back to Japanese');

// two in the same language: not a pair, said so; nothing opens
await p.setInputFiles('#file', [JA, JA2]);
ok(await until(() => p.evaluate(() => /別の言語/.test(document.getElementById('msg').textContent))), 'two Japanese files: told to choose files in different languages');
ok(await p.evaluate(() => !document.getElementById('start').hidden && !window.__play.state().playing), 'and nothing opens');
// one file: as before, no pair
await p.setInputFiles('#file', [EN]);
ok(await ready(), 'one file opens as before');
s = await st();
ok(!s.pair && s.lang === 'en', 'no pair ' + JSON.stringify({ pair: s.pair, lang: s.lang }));
b = await button();
ok(b.text === 'English' && !b.label, 'the button switches the Viewer\'s words, not the lesson ' + JSON.stringify(b));
await p.click('#b-lang');
ok(await until(() => p.evaluate(() => document.documentElement.lang === 'en')) && (await st()).lang === 'en' && (await st()).title, 'pressed: the Viewer in English, the same lesson playing');
await p.click('#b-lang');

ok(errors.length === 0, 'no page errors ' + JSON.stringify(errors));
await browser.close(); srv.close();
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
