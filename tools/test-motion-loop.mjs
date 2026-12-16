// 止まらない繰り返しの動き（R-motion の motionLoop、WCAG 2.3.3。2.2.2 は別の話）と、動きを減らす設定でのプレーヤーの止め方（kit/base.css）
//   node tools/test-motion-loop.mjs [作業用のフォルダ]
// 1. 見つけ方（kit/core/motion-loop.mjs、ブラウザなし）：<style> と style 属性の infinite の animation に警告。@media (prefers-reduced-motion: reduce) の中で
//    animation を書き直していれば出ない。有限の回数・注釈の中・reduce の塊の中だけの infinite・ほかの @media で止めるだけ（警告は出る）
// 1b. 作業フォルダのパーツ（components/<名前>/index.js。handoff #195）：組み立ての stats.motionLoopParts に 1 パーツ 1 回、パーツの名前とファイルを添える。
//     reduce の塊があれば出ない。部品庫のパーツ（vendor/ の写し）は読まない。知らせの文にパーツの名前が入る
//     JS の注釈（// の行・/* */）の中の infinite は数えない。文字列・テンプレート・正規表現の中の // は注釈でない（url(http://…) を壊さない）
// 2. 編集アプリの道筋（kit/core/check-source.mjs の sourceFindings）にも同じ警告が出る
// 3. プレーヤー（ブラウザ）：作成者の CSS の infinite の動きは、動きを減らす設定（reduce）では動かずに止まり（running の動きがなく、時間をおいても形が同じ）、
//    設定のない端末（no-preference）では今まで通り動く（running で、形が変わる）。動画の書き出しの ?mode=video も、設定がなければ動く
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { motionLoopFindings, stripJsComments } from '../kit/core/motion-loop.mjs';
import { sourceFindings } from '../kit/core/check-source.mjs';
import { buildPortable, build } from '../kit/build.mjs';
import { message } from '../kit/check-messages.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-motion-loop-')));
fs.mkdirSync(work, { recursive: true });
let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').slice(0, 6).join('\n     ')); } };
const codes = (src) => motionLoopFindings(src).map((f) => `${f.code} ${f.a.n}`);

await t('finds: an infinite animation in <style> or a style attribute (once per file, with the count)', () => {
  assert.deepEqual(codes('<style>.f{animation: float 3.2s ease-in-out infinite} .g{animation: flow 2.4s linear infinite}</style>'), ['motionLoop 2']);
  assert.deepEqual(codes('<div style="animation-iteration-count: infinite"></div>'), ['motionLoop 1']);
  assert.deepEqual(motionLoopFindings('<style>.f{animation: float 3.2s ease-in-out infinite}</style>')[0].a.decls, ['animation: float 3.2s ease-in-out infinite']);
});
await t('the word infinite only on its own: infinite-scroll and my-infinite are names, not the repeat count', () => {
  assert.deepEqual(codes('<style>.a{animation: infinite-scroll 2s linear} .b{animation: my-infinite 1s 3} .c{animation: x_infinite 1s}</style>'), []);
  assert.deepEqual(codes('<style>.a{animation: spin 2s infinite}</style>'), ['motionLoop 1']);
  assert.deepEqual(codes('<style>.a{animation: infinite-scroll 2s linear infinite}</style>'), ['motionLoop 1']);
});
await t('quiet: stopped under prefers-reduced-motion: reduce, a finite count, comments, infinite only inside the reduce block', () => {
  assert.deepEqual(codes('<style>.f{animation: float 3.2s infinite} @media (prefers-reduced-motion: reduce){.f{animation:none}}</style>'), []);
  assert.deepEqual(codes('<style>.f{animation: pop .3s 2}</style>'), []);
  assert.deepEqual(codes('<style>/* animation: x 1s infinite */</style><!-- <style>.a{animation:x 1s infinite}</style> -->'), []);
  assert.deepEqual(codes('<style>@media (prefers-reduced-motion: reduce){.f{animation: blink 1s infinite}}</style>'), []);
});
await t('still warns: an animation stopped only by another @media', () => {
  assert.deepEqual(codes('<style>.f{animation: flow 2.4s linear infinite} @media (max-width:600px){.f{animation:none}}</style>'), ['motionLoop 1']);
});
await t('editor path: sourceFindings gives the same motionLoop', () => {
  const deck = fs.readFileSync(path.join(ROOT, 'examples/minimal/deck.html'), 'utf8').replace('</style>', '.f{animation: float 3s infinite}\n</style>');
  assert.deepEqual(sourceFindings({ deck }).filter((f) => f.code === 'motionLoop').map((f) => [f.i, f.sev, f.a.n]), [[null, 'warn', 1]]);
});

// 3. プレーヤー：最小の見本の 2 枚目に、作成者の CSS で浮き続ける字を置く
const d = path.join(work, 'deck');
fs.rmSync(d, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'examples/minimal'), d, { recursive: true, filter: (s) => !/[\\/]out$/.test(s) });
const src = fs.readFileSync(path.join(d, 'deck.html'), 'utf8')
  .replace('</style>', '@keyframes float{from{transform:translateY(0)}to{transform:translateY(-8px)}}\n.float{display:inline-block;animation:float 1.2s ease-in-out infinite alternate}\n</style>')
  .replace(/(<section class="slide"[^>]*>\s*<h2>[^<]*<\/h2>\s*<div class="body">)/, '$1<span class="float" id="float">ふわふわ</span>');
fs.writeFileSync(path.join(d, 'deck.html'), src);
const html = path.join(work, 'deck.html');
fs.writeFileSync(html, (await buildPortable(path.join(d, 'deck.html'), {})).html);
const b = await launch();
const state = async (reducedMotion, q = '') => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, reducedMotion });
  const p = await ctx.newPage();
  await p.goto(fileUrl(html) + q);
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(15000) });
  await p.evaluate(() => { const s = document.getElementById('float').closest('section'); DECK.go(DECK.slides.indexOf(s), 0, false); });
  await p.waitForTimeout(300);
  const pos = () => p.evaluate(() => getComputedStyle(document.getElementById('float')).transform);
  const a = await pos(); await p.waitForTimeout(400); const b2 = await pos();
  const r = { running: await p.evaluate(() => document.getElementById('float').getAnimations().filter((x) => x.playState === 'running').length), moved: a !== b2 };
  await ctx.close();
  return r;
};
// 作業フォルダのパーツ
const partDeck = (name, files) => {
  const d = path.join(work, name);
  fs.rmSync(d, { recursive: true, force: true });
  const src = fs.readFileSync(path.join(ROOT, 'examples/minimal/deck.html'), 'utf8').replace('</h1>', '</h1><m-spin></m-spin><m-bars data=\'[{"label":"A","value":3}]\'></m-bars>');
  for (const [f, body] of Object.entries({ 'deck.html': src, 'egatari.json': JSON.stringify({ componentsCatalogue: '2' }), ...files })) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), body); }
  return build(path.join(d, 'deck.html'), { out: path.join(d, 'out.html') }).stats.motionLoopParts || [];
};
const SPIN2 = (css) => `const CSS = \`${css}\`;\negatariParts.define({ "name": "spin", "version": "1.0.0", "element": "m-spin", "requires": {} }, (ctx) => ({ mount(el) { const s = document.createElement('style'); s.textContent = CSS; el.append(s); el.className = 'sp'; } }));\n`;
await t('working-folder part: an infinite animation in its CSS gives one motionLoop with the part and the file; the library part (vendor/) is not read', () => {
  const f = partDeck('part-loop', { 'components/spin/index.js': SPIN2('.sp{animation: sp 1s linear infinite} .sp2{animation-iteration-count: infinite}') });
  assert.equal(f.length, 1, JSON.stringify(f));
  assert.deepEqual({ code: f[0].code, n: f[0].a.n, part: f[0].a.part, where: f[0].a.where }, { code: 'motionLoop', n: 2, part: 'm-spin', where: 'components/spin/index.js' });
  assert.match(message('ja', 'motionLoop', f[0].a), /^パーツ m-spin（components\/spin\/index\.js）の CSS に、止まらずに繰り返す動きが 2 か所ある.*そのパーツの CSS の @media \(prefers-reduced-motion: reduce\)/);
  assert.match(message('en', 'motionLoop', f[0].a), /^in the CSS of the part m-spin \(components\/spin\/index\.js\), 2 animations repeat forever .* in that part's CSS/);
});
await t('working-folder part: quiet when its CSS stops the animation under reduce, or has no infinite; a 1.x part is read too', () => {
  assert.deepEqual(partDeck('part-reduce', { 'components/spin/index.js': SPIN2('.sp{animation: sp 1s infinite} @media (prefers-reduced-motion: reduce){.sp{animation:none}}') }), []);
  assert.deepEqual(partDeck('part-name', { 'components/spin/index.js': SPIN2('.sp{animation: infinite-scroll 1s linear}') }), []);
  const v1 = partDeck('part-v1', { 'egatari.json': '{}', 'components/spin/index.js': "DECK.define('m-spin', class extends DECK.MotionElement { render() { this.innerHTML = '<style>.sp{animation: sp 1s infinite}</style>'; } });\n" });
  assert.deepEqual(v1.map((f) => f.a.where), ['components/spin/index.js']);
});
await t('working-folder part: an infinite inside a JS comment (// or /* */) is not counted; // inside a string, a template or a regex is not a comment', () => {
  const js = "// .sp{animation: sp 1s infinite}\nconst a = 1; // .x{animation: x 2s infinite}\n/* .y{animation: y 1s infinite} */\n";
  assert.deepEqual(partDeck('part-jscomment', { 'components/spin/index.js': js + SPIN2('.sp{animation: sp 1s linear}') }), []);
  const kept = partDeck('part-url', { 'components/spin/index.js': "const U = 'http://e.com/'; const R = /https?:\\/\\//;\n" + SPIN2('.sp{background:url(http://e.com/a.png); animation: sp 1s infinite}') });
  assert.deepEqual(kept.map((f) => f.a.n), [1], JSON.stringify(kept));
  assert.equal(stripJsComments("const u = 'http://x'; // c\nconst t = `a${f({k: 1}) /* c */}b // keep`; x = a / b; // c\nif (/[/]/.test(s)) {} // c"),
    "const u = 'http://x'; \nconst t = `a${f({k: 1})  }b // keep`; x = a / b; \nif (/[/]/.test(s)) {} ");
  // 先に読み飛ばす判定（infinite の字がないパーツ）は大文字・小文字を区別しない：INFINITE だけのパーツも 1 件
  assert.deepEqual(partDeck('part-upper', { 'components/spin/index.js': SPIN2('.sp{animation: sp 1s INFINITE}') }).map((f) => f.a.n), [1]);
  // 語の後の正規表現（return /'/ など）：引用符を文字列の始まりと読まない。割り算の後の / は今までどおり
  const ret = "function f(s) { return /'/.test(s) ? '<style>.a{background:url(http://x)} .b{animation:b 1s infinite}</style>' : ''; }\n";
  assert.deepEqual(partDeck('part-return-regex', { 'components/spin/index.js': ret + SPIN2('.sp{animation: sp 1s linear}') }).map((f) => f.a.n), [1]);
  assert.equal(stripJsComments("x = typeof /a'/; y = n / 2 / 3; // c\nz = a.returned / 2; // c"), "x = typeof /a'/; y = n / 2 / 3; \nz = a.returned / 2; ");
});
await t('player: under reduce, the author\'s infinite animation does not run or move (it jumps to its end)', async () => {
  assert.deepEqual(await state('reduce'), { running: 0, moved: false });
});
await t('player: without the setting (no-preference), it keeps running as before, in video mode too', async () => {
  assert.deepEqual(await state('no-preference'), { running: 1, moved: true });
  assert.deepEqual(await state('no-preference', '?mode=video'), { running: 1, moved: true });
});
await b.close();
console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
