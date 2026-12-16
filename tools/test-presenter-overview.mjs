// 発表者ビューだけのスライド一覧と番号＋Enter（handoff #200）
//   node tools/test-presenter-overview.mjs [作業用のフォルダ] [--shots 画像のフォルダ]
// 試験用の作業フォルダ（5 枚。3 枚目に、受け取った ctx.entered を覚える部品 m-po-log）を日本語と英語で組み、127.0.0.1 で配って、本体の p で発表者ビューを開く：
//   #1  発表者ビューの o（と一覧のボタン）で、一覧は発表者ビューの中だけに開く。本体には一覧が出ない
//   #2  縮図は名前つきのボタン（「3. 題」）、今のスライドに aria-current。縮図の枠は見えたものから読み込み、そのスライドの最後の姿を描く
//   #3  矢印で選んで Enter：本体だけがそのスライドの初めへ移り、発表者ビューは一覧を閉じてそのまま。移った後の最初の描画で ctx.entered が true（format spec §8.4）
//   #4  戻る（発表者ビューのボタン・Backspace）で元の位置に帰る
//   #5  番号＋Enter（発表者ビュー）：本体だけが飛び、帯に打った番号が出る。ctx.entered が true、戻るで帰れる。範囲の外・今のスライドは動かない
//   #6  Shift+o は本体に一覧を開く（本体の o と同じ）。Esc で一覧を閉じても発表者ビューは閉じない
//   #7  クリックで選ぶ
// --shots があれば、一覧を開いた発表者ビューを撮る（presenter-overview-ja.png・presenter-overview-en.png）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
const si = args.indexOf('--shots');
const SHOTS = si >= 0 ? path.resolve(args.splice(si, 2)[1]) : null;
const work = path.resolve(args[0] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-presenter-overview-')));
fs.mkdirSync(work, { recursive: true });
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

// ---------------------------------------------------------------- 試験用の作業フォルダ（日本語と英語）と配る口
const LOG = `DECK.define("m-po-log", class extends DECK.MotionElement {
  static steps = 1;
  render(k, t, ctx){ (window.__entered = window.__entered || []).push(ctx.entered); this.textContent = "log " + k; }
});
`;
const slide = (n, extra = '') => `<section class="slide noconcl" id="s${n}"${n === 4 ? ' data-bookmark="Q&amp;A"' : ''}>
  <h2>Slide ${n}</h2>
  <div class="body"><p data-step="1">one ${n}</p><p data-step="2">two ${n}</p>${extra}</div>
</section>`;
const deck = (lang) => `<!DOCTYPE html>
<html lang="${lang}" data-theme="default">
<head><meta charset="utf-8"><title>overview</title></head>
<body>
<div id="stage">
${[1, 2, 3, 4, 5].map((n) => slide(n, n === 3 ? '<m-po-log id="lg" style="display:block;height:40px"></m-po-log>' : '')).join('\n')}
</div>
</body>
</html>
`;
for (const lang of ['ja', 'en']) {
  const dir = path.join(work, lang);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'components', 'po-log'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'components', 'po-log', 'index.js'), LOG);
  fs.writeFileSync(path.join(dir, 'deck.html'), deck(lang));
  execFileSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(dir, 'deck.html')], { stdio: 'pipe' });
}
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.mp3': 'audio/mpeg' };
const srv = http.createServer((q, r) => {
  const p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  const f = path.join(work, p);
  if (!f.startsWith(work) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
  r.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(r);
});
await new Promise((res) => srv.listen(0, '127.0.0.1', res));
const BASE = `http://127.0.0.1:${srv.address().port}/`;

const browser = await launch();
const errs = [];
const T = scaled(5000);
try {
  for (const lang of ['ja', 'en']) {
    const ja = lang === 'ja';
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const p = await ctx.newPage();
    p.on('pageerror', (e) => errs.push(lang + ': ' + e.message));
    await p.goto(BASE + lang + '/out/deck.html');
    await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(15000) });
    await p.evaluate(() => { DECK.muteSounds && DECK.muteSounds(true); DECK.go(0, 1, false); });
    const [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
    pv.on('pageerror', (e) => errs.push(lang + ' presenter: ' + e.message));
    await pv.waitForLoadState(); await pv.setViewportSize({ width: 1400, height: 820 });
    await pv.waitForFunction(() => /1 \/ 5/.test(document.getElementById('pv-pos').textContent), null, { timeout: T });
    await pv.evaluate(() => window.focus());
    const st = () => p.evaluate(() => DECK.state());
    const entered = () => p.evaluate(() => { const e = window.__entered || []; window.__entered = []; return e; });
    const mainOv = () => p.locator('#dt-ov').count();

    // #1 o：発表者ビューの中だけ
    await pv.keyboard.press('o');
    await pv.waitForFunction(() => !document.getElementById('pv-ov').hidden, null, { timeout: T });
    ok(await mainOv() === 0, `#1 ${lang}: o opens the overview in the presenter window only; nothing opens on the slides`);

    // #2 名前・今のスライド・縮図
    const cells = await pv.evaluate(() => [...document.querySelectorAll('#pv-ov-grid button')].map((c) => ({ label: c.getAttribute('aria-label'), cur: c.getAttribute('aria-current'), focus: c === document.activeElement })));
    ok(cells.length === 5 && cells[2].label === '3. Slide 3' && cells[0].cur === 'page' && cells[0].focus, `#2 ${lang}: five named buttons, the current slide marked and focused ${JSON.stringify(cells.slice(0, 3))}`);
    ok(cells[3].label === (ja ? '4. Slide 4（しおり：Q&A）' : '4. Slide 4 (Bookmark: Q&A)'), `#2 ${lang}: the bookmark name is in the label ${JSON.stringify(cells[3].label)}`);
    const dlg = await pv.evaluate(() => { const o = document.getElementById('pv-ov'); return { role: o.getAttribute('role'), modal: o.getAttribute('aria-modal'), name: o.getAttribute('aria-label') }; });
    ok(dlg.role === 'dialog' && dlg.modal === 'true' && dlg.name === (ja ? 'スライド一覧' : 'Slide overview'), `#2 ${lang}: the overview is a named modal dialog ${JSON.stringify(dlg)}`);
    const th = await pv.$('#pv-ov-grid button[data-i="2"] iframe');
    await pv.waitForFunction(() => !!document.querySelector('#pv-ov-grid button[data-i="2"] iframe').src, null, { timeout: T });
    const tf = await th.contentFrame();
    await tf.waitForFunction(() => window.DECK && DECK.ready && DECK.state().slide === 3, null, { timeout: scaled(10000) }).catch(() => {});
    const ts = await tf.evaluate(() => DECK.state());
    ok(ts.slide === 3 && ts.step === ts.max, `#2 ${lang}: the thumbnail of slide 3 shows its last step ${JSON.stringify(ts)}`);
    if (SHOTS) await pv.screenshot({ path: path.join(SHOTS, `presenter-overview-${lang}.png`) });

    // #3 矢印で選んで Enter
    await entered();
    await pv.keyboard.press('ArrowRight'); await pv.keyboard.press('ArrowRight');
    ok(await mainOv() === 0 && (await st()).slide === 1, `#3 ${lang}: arrows in the overview do not move the slides`);
    await pv.keyboard.press('Enter');
    await p.waitForFunction(() => DECK.state().slide === 3, null, { timeout: T });
    const s3 = await st();
    ok(s3.slide === 3 && s3.step === 0, `#3 ${lang}: Enter moves the slides to the start of slide 3 ${JSON.stringify(s3)}`);
    ok(await pv.evaluate(() => document.getElementById('pv-ov').hidden) && !pv.isClosed(), `#3 ${lang}: the overview closes; the presenter window stays`);
    await p.waitForTimeout(300);
    let e = await entered();
    ok(e.length > 0 && e[0] === true, `#3 ${lang}: ctx.entered is true on the first render after the jump ${JSON.stringify(e)}`);
    await pv.waitForFunction(() => /3 \/ 5/.test(document.getElementById('pv-pos').textContent), null, { timeout: T });
    const bk = await pv.evaluate(() => { const b = document.getElementById('pv-back'); return { hidden: b.hidden, text: b.textContent }; });
    ok(!bk.hidden && /Slide 1/.test(bk.text), `#3 ${lang}: the presenter view offers Back to slide 1 ${JSON.stringify(bk)}`);

    // #4 戻る（ボタン）
    await pv.click('#pv-back');
    await p.waitForFunction(() => DECK.state().slide === 1, null, { timeout: T });
    const s1 = await st();
    ok(s1.slide === 1 && s1.step === 1, `#4 ${lang}: Back returns to slide 1, step 1 ${JSON.stringify(s1)}`);

    // #5 番号＋Enter
    await entered();
    await pv.keyboard.press('3');
    ok(await pv.evaluate(() => document.getElementById('pv-jump').textContent) === '3', `#5 ${lang}: the typed number shows in the bar`);
    await pv.keyboard.press('Enter');
    await p.waitForFunction(() => DECK.state().slide === 3, null, { timeout: T });
    await p.waitForTimeout(300);
    e = await entered();
    ok((await st()).step === 0 && e.length > 0 && e[0] === true, `#5 ${lang}: 3 Enter moves the slides to slide 3; ctx.entered is true ${JSON.stringify(e)}`);
    ok(await pv.evaluate(() => document.getElementById('pv-jump').textContent) === '', `#5 ${lang}: the number clears after Enter`);
    await pv.keyboard.press('Backspace');
    await p.waitForFunction(() => DECK.state().slide === 1, null, { timeout: T });
    ok((await st()).step === 1, `#5 ${lang}: Backspace returns to slide 1, step 1`);
    await pv.keyboard.press('9'); await pv.keyboard.press('Enter'); await p.waitForTimeout(300);
    await pv.keyboard.press('1'); await pv.keyboard.press('Enter'); await p.waitForTimeout(300);
    const s5 = await st();
    ok(s5.slide === 1 && s5.step === 1, `#5 ${lang}: an out-of-range number and the current slide do not move the slides ${JSON.stringify(s5)}`);

    // #6 Shift+o・Esc
    await pv.keyboard.press('Shift+O');
    await p.waitForFunction(() => !!document.getElementById('dt-ov'), null, { timeout: T }).catch(() => {});
    ok(await mainOv() === 1 && await pv.evaluate(() => document.getElementById('pv-ov').hidden), `#6 ${lang}: Shift+o opens the overview on the slides, not in the presenter window`);
    await p.keyboard.press('Escape'); await p.waitForTimeout(150);
    await pv.click('#pv .pv-tools [data-b="over"]');
    await pv.waitForFunction(() => !document.getElementById('pv-ov').hidden, null, { timeout: T });
    ok(await mainOv() === 0, `#6 ${lang}: the overview button opens it in the presenter window`);
    await pv.keyboard.press('Escape'); await pv.waitForTimeout(200);
    ok(await pv.evaluate(() => document.getElementById('pv-ov').hidden) && !pv.isClosed(), `#6 ${lang}: Esc closes the overview, not the presenter window`);

    // #7 クリック
    await pv.keyboard.press('o');
    await pv.waitForFunction(() => !document.getElementById('pv-ov').hidden, null, { timeout: T });
    await pv.click('#pv-ov-grid button[data-i="4"]');
    await p.waitForFunction(() => DECK.state().slide === 5, null, { timeout: T });
    ok((await st()).step === 0 && await pv.evaluate(() => document.getElementById('pv-ov').hidden), `#7 ${lang}: a click moves the slides to slide 5 and closes the overview`);
    await ctx.close();
  }
} finally {
  await browser.close();
  srv.close();
}
ok(errs.length === 0, 'no page errors ' + JSON.stringify(errs));
if (fails) { console.log(`test-presenter-overview: ${fails} failed`); process.exit(1); }
console.log('test-presenter-overview: all ok');
