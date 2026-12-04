// 発表中の道具（kit/tools.js）の確認：node tools/test-tools.mjs <built.html> [画面の保存先]
// test-all: serial（消えるペンが 2 秒で消える・レーザーが 5 秒止まっても消えないのを決まった待ちで確かめる。--jobs が 2 以上でも、最後にほかと重ねずに走らせる）
// 一覧・ペン（スライドごとに残る）・消えるペン・レーザー・動画モード・印刷・発表者ビューからの書き込み
import { launch, fileUrl } from '../kit/browser.mjs';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { scaled } from './wait-scale.mjs';
const [file, outdir = path.join(os.tmpdir(), 'test-tools')] = process.argv.slice(2);
if (!file) { console.error('usage: node tools/test-tools.mjs <built.html> [outdir]'); process.exit(2); }
fs.mkdirSync(outdir, { recursive: true });
const url = fileUrl(file);
const b = await launch();
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
const errs = [];
const watch = (p, name) => {
  p.on('console', (m) => { if (m.type() === 'error') errs.push(name + ': ' + m.text()); });
  p.on('pageerror', (e) => errs.push(name + ': pageerror: ' + e.message + ' ' + (e.stack || '').split('\n')[1]));
};
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };
const shot = (p, name) => p.screenshot({ path: path.join(outdir, name + '.png') });
const ready = (p) => p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(10000) });
// canvas の (x, y)（舞台の座標）付近に色が塗られているか
const inked = (p) => p.evaluate(() => {
  const c = document.getElementById('dt-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++;
  return n;
});
async function stroke(p, pts) {
  const r = await p.evaluate(() => { const b = document.getElementById('stage').getBoundingClientRect(); return { x: b.left, y: b.top, k: b.width / 1280 }; });
  const at = ([x, y]) => [r.x + x * r.k, r.y + y * r.k];
  await p.mouse.move(...at(pts[0])); await p.mouse.down();
  for (const q of pts.slice(1)) await p.mouse.move(...at(q), { steps: 6 });
  await p.mouse.up();
}
const wave = (x0, y0, w, h) => Array.from({ length: 13 }, (_, i) => [x0 + i * w / 12, y0 + Math.sin(i / 2) * h]);

// ---- 本体
const p = await ctx.newPage(); watch(p, '本体');
await p.goto(url + '#3'); await ready(p);
await p.evaluate(() => document.fonts.ready);
await p.keyboard.press('ArrowRight');
await p.waitForTimeout(800);
const st0 = await p.evaluate(() => DECK.state());

// 一覧
let t0 = Date.now();
await p.keyboard.press('o');
const n = await p.locator('#dt-ov .dt-cell').count();
ok(n === (await p.evaluate(() => DECK.slides.length)), `一覧のサムネイル ${n} 枚（${Date.now() - t0} ms）`);
ok(await p.locator('#dt-ov .dt-cell.cur.sel').count() === 1, '今のスライドが選ばれている');
await p.waitForTimeout(150); await shot(p, 'overview');
ok(JSON.stringify(await p.evaluate(() => DECK.state())) === JSON.stringify(st0), '一覧を開いても位置が変わらない');
await p.keyboard.press('Escape');
ok(await p.locator('#dt-ov').count() === 0 && JSON.stringify(await p.evaluate(() => DECK.state())) === JSON.stringify(st0), 'Esc で閉じ、位置はそのまま');
const visible = await p.evaluate(() => DECK.slides.filter((s) => getComputedStyle(s).visibility === 'visible').length);
ok(visible === 1, `閉じた後に見えているスライドは 1 枚（${visible}）`);
await p.keyboard.press('o'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('ArrowRight'); await p.keyboard.press('Enter');
ok((await p.evaluate(() => DECK.state().slide)) === st0.slide + 2 && await p.locator('#dt-ov').count() === 0, '矢印＋Enter で 2 枚先に移る');
await p.keyboard.press('o'); await p.locator('#dt-ov .dt-cell').nth(1).click();
ok((await p.evaluate(() => DECK.state().slide)) === 2, 'クリックで移る');

// ペン：スライドごとに残る
await p.keyboard.press('d');
ok(await p.evaluate(() => DECK.tools.mode()) === 'pen' && await p.locator('#dt-ind.on').count() === 1, 'd でペン、表示が出る');
{ const t = await p.locator('#dt-ind').textContent(); ok(/d で解除|d to exit/.test(t) && !/Esc/.test(t), `ペンの札は「d で解除」で、Esc は書かない（${t}）`); }
const slideBefore = await p.evaluate(() => DECK.state().slide);
await stroke(p, wave(200, 520, 500, 30));
await p.keyboard.press('Shift+D');
await stroke(p, [[760, 300], [900, 260], [1040, 330], [1100, 420]]);
ok(await p.evaluate(() => DECK.state().slide) === slideBefore, 'ペンで描いてもクリックで送られない');
const ink1 = await inked(p); ok(ink1 > 500, `描いた線がある（${ink1} px）`);
await shot(p, 'pen');
await p.keyboard.press('ArrowRight'); await p.keyboard.press('Shift+ArrowRight');
await p.waitForTimeout(500);
ok(await p.evaluate(() => DECK.state().slide) === slideBefore + 1, 'ペンの間も矢印で送れる');
ok(await inked(p) === 0, '次のスライドでは線が見えない');
await p.keyboard.press('Shift+ArrowLeft'); await p.waitForTimeout(300);
const ink2 = await inked(p); ok(Math.abs(ink2 - ink1) <= ink1 * .06, `戻ると線が残っている（${ink2} px）`);

// 消えるペン
await p.keyboard.press('v');
await stroke(p, wave(160, 200, 400, 40));
await p.waitForTimeout(150);
ok(await inked(p) > ink1, '消えるペンの線が出る');
await shot(p, 'vanish');
await p.waitForTimeout(2000);
const ink3 = await inked(p); ok(Math.abs(ink3 - ink1) <= ink1 * .06, `2 秒後には消えるペンの線だけが消える（${ink3} px）`);

// 印刷では隠す（描き込みとモード表示）
await p.emulateMedia({ media: 'print' });
const hidden = await p.evaluate(() => [...document.querySelectorAll('.deck-tools')].filter((e) => e.tagName !== 'STYLE').every((e) => getComputedStyle(e).display === 'none'));
ok(hidden, '印刷では道具の要素が出ない');
await p.emulateMedia({ media: 'screen' });

// 消す
await p.keyboard.press('d');
await p.keyboard.press('Backspace');
ok(await inked(p) === 0, 'Backspace で今のスライドの線を消す');

// レーザー
await p.keyboard.press('Escape');
ok(await p.evaluate(() => DECK.tools.mode()) === null && await p.locator('#dt-ind.on').count() === 0, 'Esc で道具を解除、表示も消える');
// レーザーの点（handoff #143）：x で入れたら最後の位置（初めはスライドの中央）に出す。止まっても消さず、少し小さく薄くするだけ。消すのは x で切ったとき
const dotInfo = () => p.evaluate(() => {
  const d = document.getElementById('dt-laser'), r = d.getBoundingClientRect(), s = document.getElementById('stage').getBoundingClientRect();
  return { op: +getComputedStyle(d).opacity, w: Math.round(r.width), x: Math.round((r.left + r.width / 2 - s.left) / s.width * 1280), y: Math.round((r.top + r.height / 2 - s.top) / s.height * 720) };
});
await p.keyboard.press('x');
await p.waitForTimeout(300);
const d0 = await dotInfo();
ok(d0.op > .9 && Math.abs(d0.x - 640) <= 4 && Math.abs(d0.y - 360) <= 4, `x で入れると、点がスライドの中央に出る（${JSON.stringify(d0)}）`);
{ const t = await p.locator('#dt-ind').textContent(); ok(/x で解除|x to exit/.test(t) && !/Esc/.test(t), `レーザーの札は「x で解除」で、Esc は書かない（${t}）`); }
await p.mouse.move(400, 300); await p.mouse.move(640, 380, { steps: 5 });
await p.waitForTimeout(200);
const laser = await p.evaluate(() => { const d = document.getElementById('dt-laser'); return { op: +getComputedStyle(d).opacity, cur: getComputedStyle(document.getElementById('dt-layer')).cursor }; });
ok(laser.op > .9 && laser.cur === 'none', `レーザーの点が見え、カーソルは隠れる（${JSON.stringify(laser)}）`);
const d1 = await dotInfo();
await shot(p, 'laser');
await p.waitForTimeout(5000);
const d2 = await dotInfo();
ok(d2.op > .3 && d2.op < .9 && d2.w < d1.w && Math.abs(d2.x - d1.x) <= 2 && Math.abs(d2.y - d1.y) <= 2, `止まって 5 秒たっても点は消えず、同じ所で少し小さく薄くなる（${JSON.stringify({ d1, d2 })}）`);
await p.mouse.move(700, 400, { steps: 3 }); await p.waitForTimeout(200);
const d3 = await dotInfo();
ok(d3.op > .9 && d3.w >= d1.w - 1, `動かすと元の大きさと濃さに戻る（${JSON.stringify(d3)}）`);
await p.keyboard.press('x');
await p.waitForTimeout(600);
const d4 = await dotInfo();
ok(d4.op < .05, `x で切ると点が消える（${JSON.stringify(d4)}）`);
await p.keyboard.press('x');
await p.waitForTimeout(300);
const d5 = await dotInfo();
ok(d5.op > .9 && Math.abs(d5.x - d3.x) <= 2 && Math.abs(d5.y - d3.y) <= 2, `もう一度 x で入れると、マウスを動かさなくても最後の位置に点が出る（${JSON.stringify({ d3, d5 })}）`);
await p.keyboard.press('x');

// 数字＋Enter のページ指定は今まで通り
await p.keyboard.press('5'); await p.keyboard.press('Enter');
ok(await p.evaluate(() => DECK.state().slide) === 5, '数字＋Enter のページ指定はそのまま');

// ---- 発表者ビューの「今の画面」から描く（本体に送られる）
await p.keyboard.press('2'); await p.keyboard.press('Enter');
const [pv] = await Promise.all([ctx.waitForEvent('page'), p.keyboard.press('p')]);
watch(pv, '発表者ビュー');
await pv.waitForLoadState('load');
let fr;
for (let i = 0; i < 50 && !fr; i++) { fr = pv.frames().find((f) => /view=follow/.test(f.url())); if (!fr) await pv.waitForTimeout(100); }
await fr.waitForFunction(() => window.DECK && DECK.ready && DECK.tools, null, { timeout: scaled(10000) });
await pv.waitForTimeout(800);
await pv.keyboard.press('d');
await pv.waitForTimeout(100);
const box = await pv.locator('#f-cur').boundingBox();
const k = box.width / 1280;
await pv.mouse.move(box.x + 300 * k, box.y + 400 * k); await pv.mouse.down();
for (let i = 1; i <= 10; i++) await pv.mouse.move(box.x + (300 + i * 60) * k, box.y + (400 - i * 15) * k, { steps: 3 });
await pv.mouse.up();
// 線も窓をまたいで届く：固定の 300 ms でなく、本体に描かれるのを待つ（backlog #206）
await p.waitForFunction(() => { const c = document.getElementById('dt-canvas'), d = c && c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; if (d) for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n > 300; }, null, { timeout: scaled(3000) }).catch(() => {});
ok(await inked(p) > 300, '発表者ビューで描いた線が本体に出る');
const px = await p.evaluate(() => { const c = document.getElementById('dt-canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 0; i < d.length; i += 4) if (d[i + 3] > 250) return [d[i], d[i + 1], d[i + 2]]; });
ok(px && px[0] > px[2], `本体の線は発表者ビューと同じ色（${px}）`);
ok(await fr.evaluate(() => DECK.tools.mode()) === 'pen', '「今の画面」もペンになる');
await shot(pv, 'presenter');
await shot(p, 'presenter-main');
await pv.keyboard.press('Escape');
// 発表者ビューの Esc は本体へ知らせが届いてから効く（窓をまたぐ。backlog #206：macOS の CI で固定の 100 ms では届かないことがあった）。届くのを待つ
await p.waitForFunction(() => DECK.tools.mode() === null, null, { timeout: scaled(3000) }).catch(() => {});
ok(await p.evaluate(() => DECK.tools.mode()) === null, '発表者ビューの Esc で本体も解除');
await pv.close();

// ---- 先のステップを薄く見せる（l。字幕と同じ入／切の選び）：?mode=lecture は古い名前のまま、スライドショーにこの選びを入れて開く
const lp = await ctx.newPage(); watch(lp, '先のステップ');
await lp.goto(url + '?mode=lecture#2'); await ready(lp);
const lst = () => lp.evaluate(() => { const b = document.querySelector('#dt-cb [data-b="lect"]'); return { mode: DECK.mode, data: document.documentElement.getAttribute('data-mode'), pressed: b && b.getAttribute('aria-pressed'), on: b && b.classList.contains('on'), label: b && (b.getAttribute('aria-label') || b.title) }; });
let ls = await lst();
ok(ls.mode === 'lecture' && ls.pressed === 'true' && ls.on && /先のステップを薄く見せる|Show later steps faintly/.test(ls.label || ''), '?mode=lecture opens the slide show with 「先のステップを薄く見せる」 on (the band button shows it pressed) ' + JSON.stringify(ls));
await lp.keyboard.press('l'); await lp.waitForTimeout(100);
const off = await lst();
await lp.keyboard.press('l'); await lp.waitForTimeout(100);
const on2 = await lst();
ok(off.mode === 'talk' && off.pressed === 'false' && !off.on && on2.mode === 'lecture' && on2.pressed === 'true' && on2.on, 'l toggles 「先のステップを薄く見せる」 and the band button shows its state ' + JSON.stringify({ off, on2 }));
await lp.close();

// ---- 動画モードでは何も作らない
const v = await ctx.newPage(); watch(v, '動画');
await v.goto(url + '?mode=video'); await ready(v);
await v.keyboard.press('o'); await v.keyboard.press('d');
ok(await v.evaluate(() => !window.DECK.tools && document.querySelectorAll('.deck-tools').length === 0), '動画モードでは道具がない');

// 既知：deck.js が起動前に発表者ビューの deck-goto を受けると go() が落ちる（tools.js とは無関係。報告済み）
const known = errs.filter((e) => /view=(follow|next)/.test(e) && /reading '_max'/.test(e));
if (known.length) console.log('note 既知のエラー（deck.js の起動前の deck-goto）', known.length, '件');
errs.splice(0, errs.length, ...errs.filter((e) => !known.includes(e)));
ok(errs.length === 0, 'コンソールのエラーなし' + (errs.length ? '：' + errs.join(' | ') : ''));
await b.close();
console.log(fails ? `${fails} 件の失敗` : 'すべて通過', '→', outdir);
process.exit(fails ? 1 : 0);
