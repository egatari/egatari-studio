// テーマの CSS が本文の表示領域と字の大きさを変えるか（kit/core/theme-body-style.mjs、R-fit の themeBodyStyle）。ブラウザを使わない
//   node tools/test-theme-body-style.mjs [作業用のフォルダ]
// test-all: unit
// 1. 読み方：.body の位置・大きさ（box）と、本文の字の大きさ（font：html・:root・.slide・.body と .body の下の p・li・ul・ol）。
//    @media の中も読み、@keyframes は読まない。見出し・結論の行・表紙・疑似要素・CSS 変数・大きさのない font の略記は当たらない
// 2. 宣言：theme.json の metrics で本文の場所を宣言したテーマは box を知らせない（docs/contract.md §12）。font はいつも知らせる
// 3. 同梱のテーマ（themes/）はどれも当たらない
// 4. 組み立て：原稿のフォルダのテーマが .body を動かすと、組み立ての警告に「theme-body: …」が 1 つ。宣言のある theme-metrics-wide は出ない
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { themeBodyRules, themeBodyWarnings } from '../kit/core/theme-body-style.mjs';
import { buildPortable } from '../kit/build.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-theme-body-style-')));
fs.mkdirSync(work, { recursive: true });
let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').slice(0, 6).join('\n     ')); } };
const got = (css) => themeBodyRules(css).map((r) => `${r.kind} ${r.selector} ${r.prop}`);

await t('reads: the body box (.body, a class on the slide, :where(), @media) and nothing in @keyframes', () => {
  assert.deepEqual(got('.slide.wide .body{top:80px;bottom:120px;color:red}'), ['box .slide.wide .body top', 'box .slide.wide .body bottom']);
  assert.deepEqual(got(':where(.slide.x) .body{inset:100px 48px 160px}'), ['box :where(.slide.x) .body inset']);
  assert.deepEqual(got('@media (min-width:1px){.body{width:1000px}}'), ['box .body width']);
  assert.deepEqual(got('@keyframes k{from{top:0}to{top:10px}}'), []);
});
await t('reads: the body text size (html, :root, .slide, .body and its p, li, ul, ol; font with a size; zoom)', () => {
  assert.deepEqual(got('.slide .body > ul li{font-size:28px}'), ['font .slide .body > ul li font-size']);
  assert.deepEqual(got(':root{--x:1;font-size:18px} html{font:16px/1.4 sans-serif}'), ['font :root font-size', 'font html font']);
  assert.deepEqual(got('.slide{font-size:30px} section.slide.cover{zoom:1.2}'), ['font .slide font-size', 'font section.slide.cover zoom']);
  assert.deepEqual(got('.body p{font:italic bold}'), []);
});
await t('reads: not headings, conclusions, covers, pseudo-elements or CSS variables', () => {
  assert.deepEqual(got('.slide.cover h1{font-size:60px;top:300px} .concl{left:30px} .body::before{top:0} .slide.cover::before{top:0;width:100px}'), []);
  assert.deepEqual(got('.slide:not(.cover):not(.sec) > h2{left:0;right:0;top:0;padding:26px 48px 18px}'), []);
  assert.deepEqual(got(':root{--kicker-size:24px;--cap-size:27px} .slide .body > ul{list-style:square}'), []);
});
await t('declared: a theme that declares the body place in metrics is not told about the box; the text size is always told', () => {
  const css = '.body{top:80px} .body p{font-size:28px}';
  assert.equal(themeBodyWarnings(css, 't').length, 2);
  const w = themeBodyWarnings(css, 't', { body: { left: 48, right: 48, top: 80, floor: 680, line: 46 } });
  assert.equal(w.length, 1);
  assert.match(w[0], /^theme-body: theme "t": \.body p \{ font-size: 28px \} changes the body text size$/);
});
await t('bundled themes: none moves the body box or changes the body text size', () => {
  const dir = path.join(ROOT, 'themes');
  const hits = fs.readdirSync(dir).filter((d) => fs.existsSync(path.join(dir, d, 'tokens.css')))
    .flatMap((d) => themeBodyRules(fs.readFileSync(path.join(dir, d, 'tokens.css'), 'utf8')).map((r) => `${d}: ${r.selector} ${r.prop}`));
  assert.deepEqual(hits, []);
});
// 組み立て：原稿のフォルダの themes/<名前>/
const SRC = fs.readFileSync(path.join(ROOT, 'examples/minimal/deck.html'), 'utf8');
const deckWith = (name, theme, files) => {
  const d = path.join(work, name);
  fs.rmSync(d, { recursive: true, force: true });
  fs.mkdirSync(path.join(d, 'themes', theme), { recursive: true });
  for (const [f, body] of Object.entries(files)) fs.writeFileSync(path.join(d, 'themes', theme, f), body);
  fs.writeFileSync(path.join(d, 'deck.html'), SRC.replace('<html lang="ja" data-theme="default">', `<html lang="ja" data-theme="${theme}">`));
  fs.copyFileSync(path.join(ROOT, 'examples/minimal/narration.md'), path.join(d, 'narration.md'));
  return path.join(d, 'deck.html');
};
await t('build: a folder theme that moves .body without metrics gives one theme-body warning; the declared wide theme gives none', async () => {
  const r = await buildPortable(deckWith('moved', 'tall', { 'theme.json': JSON.stringify({ name: 'tall', extends: 'default' }), 'tokens.css': '.slide .body{top:72px}' }), { subset: false, fromFolder: false });
  const ws = r.stats.warn.filter((w) => /^theme-body: /.test(w));
  assert.deepEqual(ws, ['theme-body: theme "tall": .slide .body { top: 72px } moves the body text area without declaring it in theme.json "metrics"']);
  const WIDE = path.join(ROOT, 'tools', 'fixtures', 'theme-metrics-wide');
  const files = Object.fromEntries(['theme.json', 'tokens.css'].map((f) => [f, fs.readFileSync(path.join(WIDE, f), 'utf8')]));
  const w = await buildPortable(deckWith('wide', 'theme-metrics-wide', files), { subset: false, fromFolder: false });
  assert.deepEqual(w.stats.warn.filter((x) => /^theme-body: /.test(x)), []);
});
console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
