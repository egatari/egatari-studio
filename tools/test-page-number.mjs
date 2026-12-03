// 帯のスライドの番号（kit/tools.js、handoff #135）
// test-all: serial（帯が約 5 秒で隠れるのと、帯を起こすタップの 350 ms を決まった待ちで確かめる。--jobs が 2 以上でも、最後にほかと重ねずに走らせる）
//   node tools/test-page-number.mjs <built.html> [画面の保存先]
// - 帯の並びは 前へ・スライドの番号（「1 / N」）・次へ・再生・再生速度…。動くたびに番号が変わり、aria-label も合う（日本語と英語）
// - 番号をマウスでクリックするとスライド一覧（#dt-ov）が開き、一覧で選ぶとそこへ動いて番号も付いてくる
// - 指でも同じ。ただし、隠れた帯を起こすタップは番号を押したことにしない（REVEAL_GUARD）。もう一度タップすると開く
// - 一覧のボタンと o は今までどおり開く。数字＋Enter も今までどおり跳ぶ
// - 番号の数字は等幅（tabular-nums）
// - 動画・発表者ビューの中の画面・埋め込みの controls=0：一覧のボタンがないところには番号もない
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch, fileUrl } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const [file, outdir = fs.mkdtempSync(path.join(os.tmpdir(), 'test-page-number-'))] = process.argv.slice(2);
if (!file) { console.error('usage: node tools/test-page-number.mjs <built.html> [outdir]'); process.exit(2); }
fs.mkdirSync(outdir, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const url = fileUrl(file);
// 英語の画面：<html lang> だけを替えた写し
const enFile = path.join(outdir, 'deck-en.html');
fs.writeFileSync(enFile, fs.readFileSync(file, 'utf8').replace('<html lang="ja"', '<html lang="en"'));
const b = await launch();
const errs = [];
const PG = '#dt-cb button[data-b="page"]';
const st = (p) => p.evaluate(() => {
  const g = document.querySelector('#dt-cb button[data-b="page"]');
  return { slide: DECK.state().slide, n: DECK.slides.length, text: g ? g.textContent : null, label: g ? g.getAttribute('aria-label') : null,
    ov: !!document.getElementById('dt-ov'), bar: !!document.getElementById('dt-cb') && document.getElementById('dt-cb').classList.contains('show') };
});
async function open(ctx, u = url, q = '') {
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(u + q);
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(20000) });
  return p;
}
const jaLabel = (i, n) => `スライド ${i} / ${n}。押すとスライド一覧`;

// ---- マウス・キーボード（日本語）
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await open(ctx);
  const order = await p.evaluate(() => [...document.querySelectorAll('#dt-cb [data-b]')].map((e) => e.getAttribute('data-b')));
  ok(order.slice(0, 5).join() === 'prev,page,next,auto,rate', `the bar starts with previous, slide number, next, play, playback speed (${order.join(',')})`);
  let s = await st(p);
  const N = s.n;
  ok(s.text === `1 / ${N}` && s.label === jaLabel(1, N), `at the start the bar shows "1 / ${N}" (${s.text} | ${s.label})`);
  const tip = await p.evaluate((sel) => { const g = document.querySelector(sel); return { title: g.title, keys: g.getAttribute('aria-keyshortcuts'), num: getComputedStyle(g).fontVariantNumeric, kbd: !!g.querySelector('kbd') }; }, PG);
  ok(tip.title === 'スライド一覧（o）' && tip.keys === 'o' && !tip.kbd, `the tooltip names the overview and its key, like the overview button (${JSON.stringify(tip)})`);
  ok(/tabular-nums/.test(tip.num), `the numbers are tabular (${tip.num})`);
  await p.evaluate(() => DECK.go(2, 0, false)); await p.waitForTimeout(200);
  s = await st(p);
  ok(s.slide === 3 && s.text === `3 / ${N}` && s.label === jaLabel(3, N), `after moving to slide 3 it shows "3 / ${N}" (${s.text} | ${s.label})`);
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(400);
  s = await st(p);
  ok(s.text === `${s.slide} / ${N}`, `it follows the arrow keys too (${s.slide}: ${s.text})`);
  // マウスでクリック → 一覧 → 5 枚目を選ぶ
  await p.mouse.move(640, 790, { steps: 3 }); await p.waitForTimeout(450);   // 帯を出してから（出した動きの続きのクリックは捨てられる）
  await p.click(PG); await p.waitForTimeout(400);
  s = await st(p);
  ok(s.ov, 'a mouse click on the slide number opens the slide overview (#dt-ov)');
  await p.screenshot({ path: path.join(outdir, 'overview-from-page.png') });
  await p.click('#dt-ov .dt-cell:nth-child(5)'); await p.waitForTimeout(500);
  s = await st(p);
  ok(!s.ov && s.slide === 5 && s.text === `5 / ${N}` && s.label === jaLabel(5, N), `choosing slide 5 in the overview moves there and the number follows (${s.slide}: ${s.text})`);
  // 一覧のボタンと o
  await p.mouse.move(600, 790, { steps: 3 }); await p.waitForTimeout(450);
  await p.click('#dt-cb button[data-b="over"]'); await p.waitForTimeout(400);
  ok((await st(p)).ov, 'the overview button still opens the overview');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  ok(!(await st(p)).ov, 'Esc closes it');
  await p.keyboard.press('o'); await p.waitForTimeout(400);
  ok((await st(p)).ov, 'o still opens the overview');
  await p.keyboard.press('o'); await p.waitForTimeout(300);
  ok(!(await st(p)).ov, 'o closes it again');
  // 数字＋Enter
  await p.keyboard.press('2'); await p.keyboard.press('Enter'); await p.waitForTimeout(500);
  s = await st(p);
  ok(s.slide === 2 && s.text === `2 / ${N}`, `number + Enter still jumps, and the number follows (${s.slide}: ${s.text})`);
  // キーボード：番号のボタンにフォーカスして Enter で一覧が開く
  await p.evaluate((sel) => document.querySelector(sel).focus(), PG);
  await p.keyboard.press('Enter'); await p.waitForTimeout(400);
  ok((await st(p)).ov, 'Enter on the focused slide number opens the overview');
  await p.keyboard.press('Escape'); await p.waitForTimeout(300);
  await p.screenshot({ path: path.join(outdir, 'bar-ja.png') });
  await ctx.close();
}

// ---- 英語の名前
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await open(ctx, fileUrl(enFile), '#3');
  const s = await st(p);
  const title = await p.evaluate((sel) => document.querySelector(sel).title, PG);
  ok(s.text === `3 / ${s.n}` && s.label === `Slide 3 of ${s.n}. Opens the slide overview` && title === 'Slide overview (o)', `English: "${s.text}", "${s.label}", "${title}"`);
  await ctx.close();
}

// ---- 指（タッチ画面）
{
  const ctx = await b.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true });
  const p = await open(ctx);
  const N = (await st(p)).n;
  await p.waitForTimeout(5600);
  let s = await st(p);
  ok(!s.bar, 'touch: the bar hides after its first seconds');
  // 隠れた帯の番号の場所をタップ：帯が出るだけで、一覧は開かない
  const r = await p.evaluate((sel) => { const x = document.querySelector(sel).getBoundingClientRect(); return { x: x.x + x.width / 2, y: x.y + x.height / 2 }; }, PG);
  await p.touchscreen.tap(r.x, r.y); await p.waitForTimeout(150);
  s = await st(p);
  ok(s.bar && !s.ov, `touch: a tap on the hidden bar where the number is only wakes the bar (bar ${s.bar}, overview ${s.ov})`);
  await p.waitForTimeout(400);   // REVEAL_GUARD（350 ms）の後
  await p.tap(PG); await p.waitForTimeout(500);
  s = await st(p);
  ok(s.ov, 'touch: the next tap on the number opens the overview');
  await p.tap('#dt-ov .dt-cell:nth-child(4)'); await p.waitForTimeout(500);
  s = await st(p);
  ok(!s.ov && s.slide === 4 && s.text === `4 / ${N}` && s.label === jaLabel(4, N), `touch: choosing slide 4 moves there and the number follows (${s.slide}: ${s.text})`);
  await ctx.close();
}

// ---- 動画・発表者ビューの中の画面・埋め込みの controls=0：一覧のボタンがないところには番号もない
{
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  for (const q of ['?mode=video', '?view=follow', '?embed=1&controls=0', '?embed=1']) {
    const p = await open(ctx, url, q);
    await p.waitForTimeout(300);
    const n = await p.evaluate(() => ({ over: !!document.querySelector('#dt-cb [data-b="over"]'), page: !!document.querySelector('#dt-cb [data-b="page"]') }));
    ok(n.over === n.page, `${q}: the slide number is in the bar exactly when the overview button is ${JSON.stringify(n)}`);
    await p.close();
  }
  await ctx.close();
}

ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
// ---- 付録のあるファイル：番号はスライドの隅と同じ決まり（本編の枚数まで数え、付録の章の扉から後は「付録」。deck.js の setupSlide・DECK.mainEnd）
{
  let k = 0;
  const apx = fs.readFileSync(file, 'utf8').replace(/<section\b[^>]*>/g, (tag) => {
    if (!/\bclass="[^"]*\bslide\b/.test(tag)) return tag;
    k++;
    return k === 5 ? tag.replace(/\bclass="([^"]*)"/, 'class="$1 sec appendix"') : tag;
  });
  const apxFile = path.join(outdir, 'deck-appendix.html');
  fs.writeFileSync(apxFile, apx);
  const ctx = await b.newContext({ viewport: { width: 1280, height: 800 } });
  const p = await open(ctx, fileUrl(apxFile));
  const at = async (i) => { await p.evaluate((i) => DECK.go(i, 0, false), i); await p.waitForTimeout(200); const s = await st(p); s.corner = await p.evaluate((i) => (DECK.slides[i].querySelector(':scope > .pn') || {}).textContent || null, i); return s; };
  const m = await p.evaluate(() => DECK.mainEnd);
  ok(k >= 6 && m === 4, `the copy has an appendix from slide 5 (mainEnd ${m}, ${k} slides)`);
  let s = await at(3);
  ok(s.text === '4 / 4' && s.label === jaLabel(4, 4) && s.corner === '4/4', `the last main slide: the bar "4 / 4" like the corner "4/4" (${s.text} | ${s.corner})`);
  s = await at(4);
  ok(s.text === '付録' && s.label === '付録のスライド。押すとスライド一覧' && s.corner === '付録', `an appendix slide: the bar says 付録 like the corner (${s.text} | ${s.label} | ${s.corner})`);
  s = await at(5);
  ok(s.text === '付録' && s.corner === '付録', `the next appendix slide too (${s.text} | ${s.corner})`);
  await p.click(PG); await p.waitForTimeout(400);
  ok((await st(p)).ov, 'on an appendix slide the button still opens the overview');
  await ctx.close();
}
await b.close();
console.log(fails ? `${fails} failed` : 'all passed', '→', outdir);
process.exit(fails ? 1 : 0);
