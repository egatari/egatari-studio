// 同じ状態を 2 回描いた画面の比べ方（kit/render-compare.mjs）の試験
//   node tools/test-render-compare.mjs [作業フォルダ]
// 決定性（tools/test-components.mjs）・入り直したときの戻り（tools/test-step-reset.mjs）・品質チェックの「呼び出し順に依存」（kit/check.mjs の D）が共通で使う：
//   部品の DOM がバイトまで同じで、違いが NOISE_BOUNDS の内側（はっきり違う画素がどれも図形の縁の 1 px 以内・部品の箱の中、数が部品の面積の 0.1 % 以下かつ 200 以下）
//   なら描き方の揺れとして成功（知らせ）。DOM が同じでも外側なら失敗。DOM が違う・比べる DOM がない（canvas など）ときは今までの基準（はっきり違う画素が 40 以下）だけ
// 1. diffStats・judgeRenders（作った RGBA の画面で）
// 2. ブラウザ：domSnapshot（shadow DOM を含む・何もそろえない・canvas は null・部品の箱と面積）と、本物の画面に縁のアンチエイリアスの揺れ・大きな違いを足した compareRenders
// 3. 品質チェックの D：DOM に出ない形で画素だけを変える試験用の部品（tools/fixtures/render-noise の m-noise）。縁の揺れだけのスライドは compOrder を出さず
//    （--json の renderNoise に記録する。指摘ではない）、円が 40 px 動くスライドは出す。縮めて描いた字の多い画像の縮め方だけが変わるスライドは
//    上限を超えても出さず（image: true。handoff #144）、その画像が 3 px 動くスライドは出す
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl } from '../kit/browser.mjs';
import { diffStats, faintOff, canonAttrs, judgeRenders, describeRender, noiseCap, compareRenders, domSnapshot, noiseLog, NOISE_BOUNDS, LEGACY_TOL } from '../kit/render-compare.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'test-render-compare-'));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let n = 0, fail = 0;
const t = async (name, fn) => {
  n++;
  try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); }
};

// ---- 1. 作った RGBA の画面
// 白地に黒い四角（20〜39）。縁の外側の列（x = 19）の画素を灰色にすると、縁のアンチエイリアスの揺れと同じ形の違いになる
const W = 60, H = 60;
const img = (paint) => {
  const d = new Uint8ClampedArray(W * H * 4).fill(255);
  const set = (x, y, v) => { const j = (y * W + x) * 4; d[j] = d[j + 1] = d[j + 2] = v; };
  for (let y = 20; y < 40; y++) for (let x = 20; x < 40; x++) set(x, y, 0);
  if (paint) paint(set);
  return d;
};
const A = img();
const DOM = '<m-x a="1"><svg></svg></m-x>';
// 部品の写し（domSnapshot の形）：部品の箱は四角の 2 px 外まで（[18, 18, 41, 41]）、面積は 1280×720 の画面の大きな部品のつもりで 400 000 px（上限 200）
const snap = (dom = DOM, area = 400000, rects = [[18, 18, 41, 41]]) => ({ dom, area, rects });
const OPT = { strong: NOISE_BOUNDS.strong, edgePx: NOISE_BOUNDS.edgePx, pad: NOISE_BOUNDS.boxPad, rects: snap().rects };
const judged = (s, sa = snap(), sb = snap()) => ({ ...s, ...judgeRenders(s, sa, sb), compArea: sa ? sa.area : 0 });
await t('diffStats: a few anti-aliasing pixels on the edge are counted, none of them away from an edge or outside the part', () => {
  const s = diffStats(A, img((set) => { for (let y = 22; y < 30; y++) set(19, y, 128); }), W, H, OPT);
  assert.deepEqual([s.exact, s.n, s.off, s.out, s.area], [false, 8, 0, 0, W * H]);
  assert.deepEqual(s.box, [19, 22, 19, 29]);
});
await t('diffStats: identical images are exact; faint differences (≤ 48) are not counted', () => {
  assert.equal(diffStats(A, img(), W, H, OPT).exact, true);
  const s = diffStats(A, img((set) => set(5, 5, 240)), W, H, OPT);
  assert.deepEqual([s.exact, s.n, s.off], [false, 0, 0]);
});
await t('diffStats: a dot or a block in a flat area is away from any edge; outside the part box it is counted as outside', () => {
  const dot = diffStats(A, img((set) => set(5, 5, 0)), W, H, OPT);
  assert.deepEqual([dot.n, dot.off, dot.out], [1, 1, 1]);
  const blk = diffStats(A, img((set) => { for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) set(x, y, 0); }), W, H, OPT);
  assert.equal(blk.n, 100);
  assert.ok(blk.off > 0, `off ${blk.off}`);
  // 縁にあっても部品の箱の外（別の四角の縁）
  const other = diffStats(A, img((set) => { for (let y = 2; y < 8; y++) { set(50, y, 0); set(51, y, 128); } }), W, H, OPT);
  assert.equal(other.out, other.n);
});
await t('NOISE_BOUNDS / noiseCap: a fraction of the component area, at most an absolute cap', () => {
  assert.deepEqual({ ...NOISE_BOUNDS }, { strong: 48, edgePx: 1, boxPad: 2, capFrac: 0.001, capPx: 200, offMax: 4, offMaxCh: 24, edgeFrac: 0.02, interpFrac: 0.1, interpTol: 8 });
  assert.equal(noiseCap(1280 * 720), 200);
  assert.equal(noiseCap(400 * 300), 120);
  assert.equal(noiseCap(100 * 100), 10);
});
await t('judgeRenders: byte-identical DOM + a few edge pixels inside the part → accepted, with a note', () => {
  const s = diffStats(A, img((set) => { for (let y = 20; y < 40; y++) set(19, y, 128); }), W, H, OPT);
  const r = judged(s);
  assert.deepEqual([r.same, r.kind, r.cap], [true, 'noise', 200]);
  assert.match(describeRender(r), /20 pixels clearly differ .*all within 1 px of an edge, inside the component; component DOM byte-identical; cap 200 .*accepted as renderer anti-aliasing noise/);
});
await t('judgeRenders: byte-identical DOM, differences near an edge but too many → fail', () => {
  // 四角の縁の 4 辺を 1 周ずつ灰色にする（どれも縁にあるが 80 + 76 px）。小さな部品（面積 50 000 px → 上限 50）では多すぎる
  const many = diffStats(A, img((set) => { for (let k = 19; k <= 40; k++) { set(k, 19, 128); set(k, 40, 128); set(19, k, 128); set(40, k, 128); } }), W, H, OPT);
  assert.equal(many.off, 0); assert.equal(many.out, 0);
  assert.ok(many.n > 50, `n ${many.n}`);
  const r = judged(many, snap(DOM, 50000), snap(DOM, 50000));
  assert.deepEqual([r.same, r.kind, r.cap], [false, 'pixels', 50]);
  assert.equal(judged(many).same, true, 'the same differences are within the cap of a big part');
  // 上限の 200 を超える数（大きな部品でも）
  assert.equal(judged({ exact: false, n: 201, off: 0, out: 0 }, snap(DOM, 1e7), snap(DOM, 1e7)).same, false);
});
await t('diffStats (countEdges): edge pixels of the part are counted; a shifted edge is explained by the other render, a new thin line is not (handoff #178)', () => {
  const o = { ...OPT, countEdges: true, interpTol: NOISE_BOUNDS.interpTol };
  // 四角の縁：段差のすぐ外の列（19・40）とすぐ内の列（20・39）。4 辺 × 2 列 × 20 px（その画素自身は見ないので、1 列離れた画素は数えない）
  const shift = diffStats(A, img((set) => { for (let y = 20; y < 40; y++) set(19, y, 128); }), W, H, o);
  assert.equal(shift.edges, 160);
  assert.deepEqual([shift.n, shift.interpMiss], [20, 0], 'a grey column beside the edge is a shifted edge');
  // 部品の箱の中の白地に、1 px の黒い線が出る（縁の近くだが、白地の近所の色では説明できない）
  const line = diffStats(A, img((set) => { for (let x = 22; x < 38; x++) set(x, 41, 0); }), W, H, o);
  assert.equal(line.off, 0, 'the line pixels are next to the edge of the square');
  assert.equal(line.interpMiss, line.n, 'every pixel of the new line is unexplained');
  assert.equal(diffStats(A, img(), W, H, OPT).edges, 0, 'edges are counted only with countEdges');
});
await t('judgeRenders: over the area cap, but few against the edge length and explained by shifted edges → accepted (edge: true, handoff #178)', () => {
  // vectors の CI（macOS）：244 px、部品の面積 497 280 px（上限 200）、縁の画素 34 866（2 % で 697）
  const s = { exact: false, n: 244, off: 0, out: 0, edges: 34866, interpMiss: 3 };
  const r = judged(s, snap(DOM, 497280), snap(DOM, 497280));
  assert.deepEqual([r.same, r.kind, r.cap, r.areaCap, r.edge], [true, 'noise', 697, 200, true]);
  assert.match(describeRender(r), /244 pixels clearly differ.*more than the cap 200 .*but within 697 \(2 % of the 34866 edge pixels of the component\) and 3 of them \(at most 10 %\) not explained by a slightly shifted edge -> accepted/);
  // 説明できない画素が 1 割を超える（線や字が出た・消えた）→ 通さない
  const lost = judged({ ...s, interpMiss: 25 }, snap(DOM, 497280), snap(DOM, 497280));
  assert.deepEqual([lost.same, lost.kind, lost.cap], [false, 'pixels', 200]);
  assert.match(describeRender(lost), /edge allowance 697 \(2 % of 34866 edge pixels\), 25 not explained by a shifted edge \(at most 10 %\)/);
  // 縁の画素の 2 % を超える → 通さない。縁から遠い画素・部品の外の画素があれば、2c でも通さない
  assert.equal(judged({ ...s, n: 698, interpMiss: 0 }, snap(DOM, 497280), snap(DOM, 497280)).same, false);
  assert.equal(judged({ ...s, off: 5 }, snap(DOM, 497280), snap(DOM, 497280)).same, false);
  assert.equal(judged({ ...s, out: 1, far: 1 }, snap(DOM, 497280), snap(DOM, 497280)).same, false);
  // 部品の DOM が違えば、今までどおり（≤ 40）
  assert.equal(judged(s, snap(DOM, 497280), snap(DOM + 'x', 497280)).kind, 'dom');
});
await t('judgeRenders: byte-identical DOM + a block away from edges, or a difference outside the part → fail', () => {
  const block = diffStats(A, img((set) => { for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) set(x, y, 0); }), W, H, OPT);
  assert.equal(judged(block).same, false, 'a 10×10 block (100 px, under the cap) is not on an edge');
  assert.equal(judged({ exact: false, n: 3, off: 0, out: 1 }).same, false);
});
await t('judgeRenders: a DOM that is not byte-identical (even whitespace) → no noise allowance, only the old rule (≤ 40)', () => {
  const s = { exact: false, n: 60, off: 0, out: 0 };
  assert.equal(judged(s).same, true);
  const r = judged(s, snap(), snap(DOM.replace('a="1"', 'a="2"')));
  assert.deepEqual([r.same, r.kind], [false, 'dom']);
  assert.equal(judged(s, snap('<m-x style="fill:x;">'), snap('<m-x style="fill: x;">')).same, false);
  assert.equal(judged({ exact: false, n: 3, off: 3, out: 0 }, snap(), snap(DOM + ' ')).same, true, 'the old tolerance of 40 still applies');
  assert.equal(judged(diffStats(A, img(), W, H, OPT), snap(), snap(DOM + 'x')).same, true, 'pixel-identical renders pass');
});
await t('judgeRenders: no DOM to compare (canvas) → the old pixel-count rule (≤ 40)', () => {
  assert.deepEqual(judgeRenders({ exact: false, n: LEGACY_TOL, off: LEGACY_TOL, area: 1 }, snap(null), snap(null)), { same: true, kind: 'legacy', cap: LEGACY_TOL });
  assert.equal(judgeRenders({ exact: false, n: LEGACY_TOL + 1, off: 0, out: 0 }, snap(null), snap()).same, false);
});
await t('noiseLog: logs only the accepted noise, with where it happened, and counts them', () => {
  const L = noiseLog();
  L.add('tree slide 1 step 4', { kind: 'noise', n: 45, cap: 200 });
  L.add('tree slide 1 step 5', { kind: 'exact', n: 0 });
  L.add('venn slide 2 step 4', { kind: 'legacy', n: 3 });
  L.add('cycle slide 1 step 5', { kind: 'noise', n: 2, cap: 200, faint: 2 });
  assert.equal(L.count, 2); assert.equal(L.faintCount, 1);
  const P = process.platform;
  assert.equal(L.summary('x'), `x [${P}]: 2 (of which 1 with isolated faint off-edge pixels)\n  [${P}] tree slide 1 step 4: 45 px (cap 200)\n  [${P}] cycle slide 1 step 5: 2 px (cap 200), 2 isolated faint off-edge px`);
});
// 縁から遠い、ばらばらでわずかな違い（macOS の CI の m-cycle）：白地の平らなところ（部品の箱の中）の画素を、各チャンネル d だけ変える
const OPT2 = { ...OPT, rects: [[0, 0, 59, 59]] };
const faintAt = (pts, d) => diffStats(A, img((set) => { for (const [x, y] of pts) set(x, y, 255 - d); }), W, H, OPT2);
const sq = snap(DOM, 400000, [[0, 0, 59, 59]]);
await t('faint off-edge: 2 isolated non-edge pixels with a small difference (20/255 per channel) → accepted, with a note', () => {
  const s = faintAt([[5, 5], [10, 50]], 20);
  assert.deepEqual([s.n, s.off, s.out], [2, 2, 0]);
  const r = judged(s, sq, sq);
  assert.deepEqual([r.same, r.kind, r.faint], [true, 'noise', 2]);
  assert.match(describeRender(r), /2 isolated faint pixels away from edges \(each channel <= 24\/255, at most 4\).*accepted/);
});
await t('outside the component box: accepted only on an edge, inside the slide, when the whole slide DOM is identical too (only attribute order, empty class and style spacing or order are normalised: canonAttrs)', () => {
  // 部品の箱は四角の中だけ（[25, 25, 34, 34]）、スライドは画面全体。四角の縁（x = 19）の画素は部品の箱の外
  const o = { ...OPT, rects: [[25, 25, 34, 34]], outer: [0, 0, 59, 59] };
  const s = diffStats(A, img((set) => set(19, 22, 128)), W, H, o);
  assert.deepEqual([s.n, s.off, s.out, s.far], [1, 0, 1, 0]);
  const sl = (slideDom) => ({ ...snap(DOM, 400000, o.rects), slideDom });
  const r = judged(s, sl('<section>a</section>'), sl('<section>a</section>'));
  assert.deepEqual([r.same, r.kind, r.outside], [true, 'noise', 1]);
  assert.match(describeRender(r), /1 outside the component box but inside the slide, whose DOM is identical too/);
  assert.equal(judged(s, sl('<section>a</section>'), sl('<section>b</section>')).same, false, 'the slide DOM differs');
  assert.equal(judged(s, snap(DOM, 400000, o.rects), snap(DOM, 400000, o.rects)).same, false, 'no slide DOM to compare');
  const far = diffStats(A, img((set) => set(19, 22, 128)), W, H, { ...o, outer: [30, 30, 59, 59] });
  assert.equal(far.far, 1);
  assert.equal(judged(far, sl('<section>a</section>'), sl('<section>a</section>')).same, false, 'outside the slide');
  const flat = diffStats(A, img((set) => set(5, 5, 0)), W, H, o);
  assert.equal(judged(flat, sl('<section>a</section>'), sl('<section>a</section>')).same, false, 'outside the component and away from edges');
});
await t('canonAttrs (slide DOM only): ignores attribute order, an empty class, and style spacing or declaration order', () => {
  const c = (a) => JSON.stringify(canonAttrs(a));
  const base = [['data-step', '2'], ['aria-hidden', 'true'], ['style', 'opacity: 0; transform: translateY(14px);']];
  assert.equal(c([['aria-hidden', 'true'], ['style', 'transform:translateY( 14px );opacity:0'], ['class', ''], ['data-step', '2']]), c(base));
  assert.equal(c([...base, ['class', '  ']]), c(base));
  assert.equal(c([['style', 'fill:rgb(1,2,3)']]), c([['style', 'fill: rgb(1, 2, 3);']]));
});
await t('canonAttrs: does NOT ignore any other difference (a changed value, an added attribute, a changed class, a changed style value)', () => {
  const c = (a) => JSON.stringify(canonAttrs(a));
  const base = [['data-step', '2'], ['class', 'a b'], ['style', 'opacity: 0']];
  assert.notEqual(c([['data-step', '3'], ['class', 'a b'], ['style', 'opacity: 0']]), c(base), 'changed value');
  assert.notEqual(c([...base, ['aria-hidden', 'true']]), c(base), 'added attribute');
  assert.notEqual(c([['data-step', '2'], ['style', 'opacity: 0']]), c(base), 'removed attribute');
  assert.notEqual(c([['data-step', '2'], ['class', 'a c'], ['style', 'opacity: 0']]), c(base), 'changed class');
  assert.notEqual(c([['data-step', '2'], ['class', 'b a'], ['style', 'opacity: 0']]), c(base), 'class token order is not normalised');
  assert.notEqual(c([['data-step', '2'], ['class', 'a b'], ['style', 'opacity: 0.5']]), c(base), 'changed style value');
  assert.notEqual(c([['data-step', '2'], ['class', 'a b'], ['style', 'opacity: 0; color: red']]), c(base), 'added style declaration');
  assert.notEqual(c([['data-step', '2'], ['class', 'a b'], ['style', '']]), c([['data-step', '2'], ['class', 'a b']]), 'an empty style is not dropped');
  assert.notEqual(c([['title', 'a  b']]), c([['title', 'a b']]), 'spacing in other attributes is kept');
});
await t('faintOff: off-edge pixels that touch each other are not isolated', () => {
  // （平らなところで隣り合う 2 つの違いは、互いを縁とみなして diffStats では縁の画素になるので、ここでは faintOff だけを直に確かめる）
  assert.equal(faintOff({ off: 2, offPts: [[5, 5, 20], [6, 6, 20]] }), false);
  assert.equal(faintOff({ off: 2, offPts: [[5, 5, 20], [7, 5, 20]] }), true);
});
await t('faint off-edge: 4 pass; 5 such pixels fail', () => {
  const four = [[5, 5], [10, 50], [50, 5], [50, 50]];
  assert.equal(judged(faintAt(four, 20), sq, sq).same, true);
  const r = judged(faintAt([...four, [5, 50]], 20), sq, sq);
  assert.deepEqual([r.same, r.kind], [false, 'pixels']);
});
await t('faint off-edge: 1 non-edge pixel with a large difference (200 per channel) fails; so does 25/255, and outside the component box', () => {
  assert.equal(judged(faintAt([[5, 5]], 200), sq, sq).same, false);
  assert.equal(judged(faintAt([[5, 5]], 25), sq, sq).same, false, '25/255 is over the limit');
  assert.equal(judged(faintAt([[5, 5]], 24), sq, sq).same, true, '24/255 is at the limit');
  const outside = diffStats(A, img((set) => set(5, 5, 235)), W, H, { ...OPT, rects: [[20, 20, 39, 39]] });
  assert.equal(outside.out, 1);
  assert.equal(judged(outside, sq, sq).same, false, 'outside the component box');
  assert.equal(judged(faintAt([[5, 5]], 20), sq, snap(DOM + ' ', 400000, [[0, 0, 59, 59]])).same, true, 'a different DOM: the old rule (≤ 40) as before');
  assert.equal(judged(faintAt([[5, 5]], 20), sq, snap(DOM + ' ', 400000, [[0, 0, 59, 59]])).kind, 'dom');
});

// 画像の上の揺れ（handoff #144）：四角の縁を 1 周灰色にした違い（どれも縁・部品の箱の中、80 px 足らず）を、上限 50 の小さな部品で比べる
const ring = diffStats(A, img((set) => { for (let k = 19; k <= 40; k++) { set(k, 19, 128); set(k, 40, 128); set(19, k, 128); set(40, k, 128); } }), W, H, { ...OPT, imgs: [[19, 19, 40, 40]] });
const withImg = (imgRects = [[19, 19, 40, 40]], imgKey = '19,19,22,22', dom = DOM) => ({ ...snap(dom, 50000), imgRects, imgKey });
await t('diffStats: counts the clearly differing pixels inside the raster-image boxes (inImg, with the same pad as the part boxes)', () => {
  assert.deepEqual([ring.n, ring.off, ring.out, ring.inImg], [ring.n, 0, 0, ring.n]);
  assert.ok(ring.n > 50, `n ${ring.n}`);
  const part = diffStats(A, img((set) => { for (let k = 19; k <= 40; k++) { set(k, 19, 128); set(k, 40, 128); set(19, k, 128); set(40, k, 128); } }), W, H, { ...OPT, imgs: [[19, 19, 40, 28]] });
  assert.ok(part.inImg > 0 && part.inImg < part.n, `inImg ${part.inImg} of ${part.n}`);
  assert.equal(diffStats(A, img((set) => set(19, 22, 128)), W, H, { ...OPT, imgs: [[21, 24, 30, 30]] }).inImg, 1, 'pad 2: (19, 22) is within 2 px of [21, 24, …]');
  assert.equal(diffStats(A, img((set) => set(19, 22, 128)), W, H, OPT).inImg, 0, 'no image boxes: 0');
});
await t('judgeRenders (image): over the cap, but every differing pixel on a raster image whose box is the same in both renders → accepted as noise, with a note', () => {
  const r = judged(ring, withImg(), withImg());
  assert.deepEqual([r.same, r.kind, r.cap, r.image], [true, 'noise', 50, true]);
  assert.match(describeRender(r), new RegExp(`${ring.n} pixels clearly differ .*all within 1 px of an edge, inside the component; component DOM byte-identical; more than the cap 50 .*every differing pixel is on a raster image of the component \\(<img> or SVG <image>\\) whose box is the same in both renders -> accepted as scaled-image sampling noise`));
  assert.equal(judged(ring, snap(DOM, 50000), snap(DOM, 50000)).same, false, 'without image boxes the cap holds');
  assert.equal(judged({ ...ring, n: 1e6, inImg: 1e6 }, withImg(), withImg()).same, true, 'no cap on the count');
});
await t('judgeRenders (image): the same count with some pixels off the image → fail (pixels)', () => {
  const part = diffStats(A, img((set) => { for (let k = 19; k <= 40; k++) { set(k, 19, 128); set(k, 40, 128); set(19, k, 128); set(40, k, 128); } }), W, H, { ...OPT, imgs: [[19, 19, 40, 28]] });
  const r = judged(part, withImg([[19, 19, 40, 28]]), withImg([[19, 19, 40, 28]]));
  assert.deepEqual([r.same, r.kind, r.image], [false, 'pixels', undefined]);
  assert.match(describeRender(r), new RegExp(`\(${part.inImg} of them on raster images of the component\)`));
  assert.equal(judged({ ...ring, inImg: ring.n - 1 }, withImg(), withImg()).same, false, 'one pixel off the image');
});
await t('judgeRenders (image): a DOM that differs, an image box that moved, a pixel away from edges or outside the part → still fail', () => {
  const r = judged(ring, withImg(), withImg(undefined, undefined, DOM.replace('a="1"', 'a="2"')));
  assert.deepEqual([r.same, r.kind], [false, 'dom']);
  assert.deepEqual([judged(ring, withImg(), withImg(undefined, '19,19.5,22,22')).same, judged(ring, withImg(), withImg(undefined, '19,19.5,22,22')).kind], [false, 'pixels'], 'the image box moved (not in the DOM: CSS)');
  assert.equal(judged(ring, withImg([]), withImg([])).same, false, 'no visible image');
  // 画像の箱の中の、縁から遠い塊（平らなところ）
  const blk = diffStats(A, img((set) => { for (let k = 19; k <= 40; k++) { set(k, 19, 128); set(k, 40, 128); set(19, k, 128); set(40, k, 128); } for (let y = 2; y < 12; y++) for (let x = 2; x < 12; x++) set(x, y, 0); }), W, H, { ...OPT, rects: [[0, 0, 59, 59]], imgs: [[0, 0, 59, 59]] });
  assert.ok(blk.off > NOISE_BOUNDS.offMax && blk.inImg === blk.n, `off ${blk.off}, inImg ${blk.inImg} of ${blk.n}`);
  assert.equal(judged(blk, { ...withImg([[0, 0, 59, 59]]), rects: [[0, 0, 59, 59]] }, { ...withImg([[0, 0, 59, 59]]), rects: [[0, 0, 59, 59]] }).same, false, 'pixels away from edges');
  assert.equal(judged({ ...ring, out: 3, far: 3 }, withImg(), withImg()).same, false, 'pixels outside the component box');
});
await t('noiseLog: an image acceptance is logged with its own note and counted in the summary', () => {
  const L = noiseLog();
  L.add('focus slide 1 step 2', { kind: 'noise', n: 3000, cap: 200, image: true });
  L.add('tree slide 1 step 4', { kind: 'noise', n: 45, cap: 200 });
  assert.equal(L.imageCount, 1);
  const P = process.platform;
  assert.equal(L.summary('x'), `x [${P}]: 2 (of which 0 with isolated faint off-edge pixels, 1 over the cap on raster images)\n  [${P}] focus slide 1 step 2: 3000 px (cap 200), over the cap but all on raster images of the component (scaled-image noise)\n  [${P}] tree slide 1 step 4: 45 px (cap 200)`);
});

// ---- 2. ブラウザ
const b = await launch();
const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
await p.setContent(`<!DOCTYPE html><html><head><style>m-a,m-b,m-c{display:block}p{margin:0}</style></head><body style="margin:0;background:#fff">
<m-a id="a"><svg width="400" height="300"><circle cx="200" cy="150" r="80" fill="#222"/></svg>
  <p>  some
   text </p></m-a>
<m-b id="b"></m-b>
<m-c id="c"><canvas width="10" height="10"></canvas></m-c>
<script>customElements.define('m-b', class extends HTMLElement { connectedCallback(){ this.attachShadow({ mode: 'open' }).innerHTML = '<svg width="100" height="100"><rect width="50" height="50"/></svg>'; } });</script>
</body></html>`);
await t('domSnapshot: byte-exact (no normalisation, not even whitespace); the part box and its area', async () => {
  const a1 = await domSnapshot(p, { sel: '#a' });
  assert.equal((await domSnapshot(p, { sel: '#a' })).dom, a1.dom);
  await p.evaluate(() => { document.querySelector('#a p').firstChild.data = ' some text '; });
  assert.notEqual((await domSnapshot(p, { sel: '#a' })).dom, a1.dom);
  await p.evaluate(() => document.querySelector('#a circle').setAttribute('style', 'fill:red;'));
  const s1 = await domSnapshot(p, { sel: '#a' });
  await p.evaluate(() => { const c = document.querySelector('#a circle'); c.style.fill = 'blue'; c.style.fill = 'red'; });
  assert.notEqual((await domSnapshot(p, { sel: '#a' })).dom, s1.dom, '"fill:red;" and "fill: red;" differ');
  await p.evaluate(() => { const c = document.querySelector('#a circle'); c.removeAttribute('style'); c.setAttribute('r', '80.5'); });
  assert.notEqual((await domSnapshot(p, { sel: '#a' })).dom, a1.dom);
  await p.evaluate(() => document.querySelector('#a circle').setAttribute('r', '80'));
  const box = await p.evaluate(() => { const r = document.querySelector('#a').getBoundingClientRect(); return [r.width, r.height]; });
  const a2 = await domSnapshot(p, { sel: '#a' });
  assert.equal(a2.area, Math.ceil(box[0]) * Math.ceil(box[1]));
  assert.equal(a2.rects.length, 1);
  const both = await domSnapshot(p, { sel: '#a, #a svg' });
  assert.equal(both.area, a2.area, 'the area is the union of the boxes');
});
await t('domSnapshot: raster images of the part (<img>, SVG <image>, also in the shadow DOM), cut to the part box and the svg box; hidden ones left out; imgKey', async () => {
  await p.evaluate(() => {
    const d = document.createElement('m-i'); d.id = 'i'; d.style.cssText = 'display:block;position:absolute;left:600px;top:10px;width:300px;height:200px;overflow:hidden';
    const px = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    d.innerHTML = `<img src="${px}" style="position:absolute;left:10px;top:10px;width:50px;height:40px"><img src="${px}" style="position:absolute;left:100px;top:10px;width:50px;height:40px;opacity:0">`
      + `<svg width="200" height="100" style="position:absolute;left:0;top:100px" viewBox="0 0 200 100"><image href="${px}" x="150" y="50" width="200" height="200"/></svg>`;
    document.body.appendChild(d);
    const e = document.createElement('m-j'); e.id = 'j'; e.style.cssText = 'display:block;position:absolute;left:950px;top:10px;width:100px;height:100px';
    e.attachShadow({ mode: 'open' }).innerHTML = `<img src="${px}" style="width:30px;height:20px;display:block">`;
    document.body.appendChild(e);
  });
  const s = await domSnapshot(p, { sel: '#i' });
  assert.deepEqual(s.imgRects, [[610, 20, 659, 59], [750, 160, 799, 209]], JSON.stringify(s.imgRects));
  assert.equal(s.imgKey, '610,20,50,40;750,160,200,200');
  assert.deepEqual((await domSnapshot(p, { sel: '#j' })).imgRects, [[950, 10, 979, 29]], 'in the shadow DOM');
  await p.evaluate(() => { document.querySelector('#i img').style.left = '11px'; });
  const s2 = await domSnapshot(p, { sel: '#i' });
  assert.notEqual(s2.imgKey, s.imgKey, 'a moved image changes imgKey');
  assert.deepEqual((await domSnapshot(p, { sel: '#a' })).imgRects, [], 'no images');
  await p.evaluate(() => { document.querySelector('#i').remove(); document.querySelector('#j').remove(); });
});
await t('domSnapshot: includes the shadow DOM; a part with a canvas has no DOM to compare (null)', async () => {
  const s1 = (await domSnapshot(p, { sel: '#b' })).dom;
  assert.match(s1, /#shadow-root\(<svg .*<rect width="50" height="50"><\/rect>/);
  await p.evaluate(() => document.querySelector('#b').shadowRoot.querySelector('rect').setAttribute('width', '51'));
  assert.notEqual((await domSnapshot(p, { sel: '#b' })).dom, s1);
  assert.equal((await domSnapshot(p, { sel: '#c' })).dom, null);
});
await t('domSnapshot of a slide: the component part stays byte-exact; the slide part ignores only attribute order, empty class and style spacing', async () => {
  // スライド（section）に #a を入れる（#c の canvas はスライドの外）
  await p.evaluate(() => { const sl = document.createElement('section'); document.body.prepend(sl); sl.appendChild(document.querySelector('#a')); sl._comps = [document.querySelector('#a')]; window.DECK = { slides: [sl] }; const d = document.createElement('div'); d.id = 'x'; d.setAttribute('data-step', '2'); d.setAttribute('style', 'opacity:0;transform:none'); sl.appendChild(d); });
  const s1 = await domSnapshot(p, 0);
  assert.ok(s1.slideDom && s1.slideRect, 'a slide snapshot has slideDom and slideRect');
  await p.evaluate(() => { const d = document.querySelector('#x'); d.removeAttribute('data-step'); d.setAttribute('class', ''); d.setAttribute('data-step', '2'); d.setAttribute('style', 'transform: none; opacity: 0;'); });
  const s2 = await domSnapshot(p, 0);
  assert.equal(s2.slideDom, s1.slideDom);
  assert.equal(s2.dom, s1.dom);
  await p.evaluate(() => document.querySelector('#x').setAttribute('data-step', '3'));
  assert.notEqual((await domSnapshot(p, 0)).slideDom, s1.slideDom, 'a real change of the slide counts');
  await p.evaluate(() => { const c = document.querySelector('#a circle'); const f = c.getAttribute('cx'); c.removeAttribute('cx'); c.setAttribute('cx', f); });
  assert.notEqual((await domSnapshot(p, 0)).dom, s1.dom, 'attribute order inside the component is not normalised');
  await p.evaluate(() => { document.querySelector('#x').remove(); delete window.DECK; });
});
// 本物の画面（円の縁のアンチエイリアス）を撮り、B を作る：縁の画素（まわりに段差のある画素）の一部を隣の画素の色にする／縁でないところに塊を描く
const perturb = (shot, how) => p.evaluate(async ([s, how]) => {
  const im = await new Promise((r) => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + s; });
  const c = document.createElement('canvas'); c.width = im.width; c.height = im.height;
  const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(im, 0, 0);
  const id = g.getImageData(0, 0, c.width, c.height), d = id.data, w = c.width;
  if (how.edge) {
    // 円の縁を上から順に見て、灰色（アンチエイリアス）の画素を how.edge 個だけ白か黒に寄せる
    let k = 0;
    for (let j = 0; j < d.length && k < how.edge; j += 4) {
      const v = d[j];
      if (v > 40 && v < 215 && d[j] === d[j + 1]) { const nv = v < 128 ? 255 : 0; d[j] = d[j + 1] = d[j + 2] = nv; k++; j += 4 * 7; }
    }
  }
  if (how.block) for (let y = 600; y < 600 + how.block; y++) for (let x = 900; x < 900 + how.block; x++) { const j = (y * w + x) * 4; d[j] = d[j + 1] = d[j + 2] = 0; }
  g.putImageData(id, 0, 0);
  return c.toDataURL('image/png').split(',')[1];
}, [shot.toString('base64'), how]).then((s) => Buffer.from(s, 'base64'));
const shotA = await p.screenshot();
const domA = await domSnapshot(p, { sel: '#a' });
await t('compareRenders: identical DOM + a few anti-aliasing pixels on a curved edge → pass, with a note', async () => {
  const B = await perturb(shotA, { edge: 60 });
  const r = await compareRenders(p, shotA, B, domA, await domSnapshot(p, { sel: '#a' }));
  assert.ok(r.n >= 40 && r.n <= 200, `n ${r.n}`);
  assert.deepEqual([r.same, r.kind, r.off], [true, 'noise', 0], r.note);
  console.log('     note: ' + r.note);
});
await t('compareRenders: identical DOM + a big difference, or edge noise that is too many → fail', async () => {
  const r = await compareRenders(p, shotA, await perturb(shotA, { block: 30 }), domA, domA);
  assert.deepEqual([r.same, r.kind], [false, 'pixels'], r.note);
  const r2 = await compareRenders(p, shotA, await perturb(shotA, { edge: 400 }), domA, domA);
  assert.ok(r2.n > 200, `n ${r2.n}`);
  assert.deepEqual([r2.same, r2.kind], [false, 'pixels'], r2.note);
});
await t('compareRenders: a different DOM → fail (the same pixels with an identical DOM pass as noise)', async () => {
  const B = await perturb(shotA, { edge: 60 });
  await p.evaluate(() => document.querySelector('#a circle').setAttribute('cx', '201'));
  const r = await compareRenders(p, shotA, B, domA, await domSnapshot(p, { sel: '#a' }));
  assert.deepEqual([r.same, r.kind], [false, 'dom'], r.note);
});
await b.close();

// ---- 3. 品質チェックの D（呼び出し順への依存）
const fx = path.join(ROOT, 'tools/fixtures/render-noise/deck.html');
await t('check D: renderer-like noise with an identical DOM is not flagged but logged (renderNoise); a real move is flagged (compOrder)', async () => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/check.mjs'), fx, '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const j = JSON.parse(r.stdout);
  const co = j.results.filter((x) => x.code === 'compOrder').map((x) => `${x.id}:${x.data.k}`);
  assert.deepEqual(co, ['s-big:1', 's-big:2', 's-image-move:1', 's-image-move:2'], r.stdout.slice(0, 2000));
  const nz = (j.renderNoise || []).map((x) => `${x.id}:${x.data.k}${x.data.image ? ':image' : ''}`);
  assert.equal(j.results.filter((x) => x.code === 'compOrderNoise').length, 0, 'accepted noise is not a finding (backlog #210)');
  // 受け入れて記録するノイズ：ステップ 1・2 は必ず（m-noise は最後のステップを描いた後に動くので、呼び出し順で絵が変わる）。
  // ステップ 3 は A も B も動いた後の同じ絵なので、ノイズは出ても出なくてもよい（macOS は、ずらした画像の縁に数十 px の揺れを出すことがある。#190）。
  // 動いたもの（compOrder のスライド）のステップ 1・2 が受け入れに紛れないことは、上の co と下の compOrderDetail で確かめる
  const MUST = ['s-small:1', 's-small:2', 's-image:1:image', 's-image:2:image'];
  const LAST_STEP = new Set(['s-small:3', 's-big:3', 's-image:3:image', 's-image-move:3:image']);
  assert.deepEqual(nz.filter((x) => !LAST_STEP.has(x)), MUST, `every acceptance is logged in renderNoise, not in results (${JSON.stringify(nz)})`);
  assert.ok(!nz.some((x) => co.includes(x.replace(/:image$/, ''))), `a step flagged as compOrder is not also accepted as noise (${JSON.stringify(nz)})`);
  const im = j.renderNoise.find((x) => x.id === 's-image');
  assert.ok(im.data.n > im.data.cap, `the scaled image differs in more pixels than the cap: ${im.data.n}`);
  assert.match(im.msg, /all on raster images of the part/);
  const mv = j.results.find((x) => x.code === 'compOrderDetail' && x.id === 's-image-move');
  assert.match(mv.msg, /on raster images of the component, image boxes differ/, 'a moved image is not accepted');
});
await t('check D fixture: the small slide and the image slide really differ in pixels (else the case above proves nothing)', async () => {
  const out = path.join(work, 'render-noise.html');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), fx, '-o', out], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const b2 = await launch();
  const q = await b2.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await q.goto(fileUrl(out));
    await q.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(15000) });
    await q.addStyleTag({ content: '#dt-cb,#deck-toast{display:none!important}' });
    const settle = () => q.evaluate(() => document.fonts.ready.then(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))));
    await q.evaluate(() => DECK.seek(1, 1, 0.4)); await settle();
    const SA = await q.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } }), DA = await domSnapshot(q, 1);
    await q.evaluate(() => { DECK.seek(1, 3, Infinity); DECK.seek(1, 0, Infinity); DECK.seek(1, 1, 0.4); }); await settle();
    const SB = await q.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } });
    const c = await compareRenders(q, SA, SB, DA, await domSnapshot(q, 1));
    assert.deepEqual([c.exact, c.same, c.kind], [false, true, 'noise'], c.note);
    console.log('     note: ' + c.note);
    // 画像のスライド（4 枚目）：縮め方が変わるだけ。上限を超えるが、どれも画像の上
    await q.evaluate(() => DECK.seek(3, 1, 0.4)); await settle();
    const IA = await q.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } }), DIA = await domSnapshot(q, 3);
    await q.evaluate(() => { DECK.seek(3, 3, Infinity); DECK.seek(3, 0, Infinity); DECK.seek(3, 1, 0.4); }); await settle();
    const IB = await q.screenshot({ clip: { x: 0, y: 0, width: 1280, height: 720 } });
    const ci = await compareRenders(q, IA, IB, DIA, await domSnapshot(q, 3));
    assert.ok(ci.n > ci.cap && ci.inImg === ci.n, `n ${ci.n}, inImg ${ci.inImg}, cap ${ci.cap}`);
    assert.deepEqual([ci.same, ci.kind, ci.image], [true, 'noise', true], ci.note);
  } finally { await b2.close(); }
});

// m-focus（部品庫 2）が字の多い画面の写し（1027 × 862）を縮めて寄る途中（t = 0.4）。開き直してすぐの絵は画像のデコードが済んでおらず、
// 飛び回った後の絵と画像の上で 2 万画素あまり違っていた（handoff #144。DOM はバイトまで同じ）。品質チェックは画像のデコードを待ち、
// それでも残る違いがどれも画像の上なら揺れとして通すので、compOrder を出さない
await t('check D: m-focus zooming into a scaled-down screenshot of small text is not flagged (compOrder) (handoff #144)', async () => {
  const dir = path.join(work, 'focus');
  fs.mkdirSync(path.join(dir, 'figs'), { recursive: true });
  const b3 = await launch();
  try {
    const q = await b3.newPage();
    // 字のような小さな印の多い画面の写し（乱数はシードつき。字の形はその機械の字体による）
    const png = await q.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 1027; c.height = 862; const g = c.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, 1027, 862); g.fillStyle = '#eef3fa'; g.fillRect(0, 0, 1027, 40);
      let s = 7; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
      g.strokeStyle = '#99a'; for (let y = 60; y < 862; y += 28) g.strokeRect(20.5, y + 0.5, 987, 24);
      g.fillStyle = '#111'; g.font = '11px sans-serif';
      for (let y = 75; y < 862; y += 28) for (let x = 26; x < 990;) { let w = ''; for (let i = 3 + Math.floor(rnd() * 9); i > 0; i--) w += String.fromCharCode(0x3042 + Math.floor(rnd() * 80)); g.fillText(w, x, y); x += g.measureText(w).width + 8; }
      return c.toDataURL('image/png').split(',')[1];
    });
    fs.writeFileSync(path.join(dir, 'figs/shot.png'), Buffer.from(png, 'base64'));
  } finally { await b3.close(); }
  fs.writeFileSync(path.join(dir, 'egatari.json'), '{"componentsCatalogue":"2"}\n');
  fs.writeFileSync(path.join(dir, 'deck.html'), `<!DOCTYPE html>
<html lang="ja" data-theme="default">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Focus</title></head>
<body><div id="stage">
<section class="slide cover noconcl static" id="s-cover"><h1>Focus</h1></section>
<section class="slide noconcl" id="s-focus"><h2>画面の写しに寄る</h2><div class="body">
<m-focus id="f1" style="height:420px"><img src="figs/shot.png" alt="申告書の画面" width="1027" height="862">
<script type="application/json">{"views":[{"box":[0.02,0.2,0.9,0.52],"mark":[0.1,0.3,0.3,0.1],"label":"所得"},{"box":[0.5,0.6,0.4,0.3],"label":"控除"}]}</script></m-focus>
</div></section>
</div></body></html>
`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/check.mjs'), path.join(dir, 'deck.html'), '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const j = JSON.parse(r.stdout);
  assert.equal(j.status, 'ok', r.stderr.slice(0, 2000));
  const errs = j.results.filter((x) => x.sev === 'error').map((x) => `${x.code}: ${x.msg}`);
  assert.deepEqual(errs, [], errs.join('\n'));
  assert.ok(!j.results.some((x) => x.code === 'compOrderDetail'));
  for (const x of j.renderNoise || []) console.log('     note: ' + x.msg);
});

console.log(fail ? `${fail} of ${n} failed` : `all ${n} ok`);
process.exit(fail ? 1 : 0);
