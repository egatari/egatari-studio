// 画像の一部を隠す（kit/core/redact.mjs。handoff #141）の画素の検査
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
//   node tools/test-redact.mjs
// 合成の RGBA の並びで：塗りつぶしは範囲がちょうど FILL_RGBA、範囲の外は 1 画素も変わらない。
// ぼかしは、範囲の中の一意の色（縞と字の形）がどれも残らず、塊の大きさで見るとばらつきがない（横長の範囲は列ごとに 1 色＝字が高さ 1 塊につぶれる、
// 正方形の範囲は 1 色）。範囲の外は変わらない。範囲の丸め（はみ出し・空・小数）と、知らない mode を断る
import assert from 'node:assert/strict';
import { REDACT_MODES, FILL_RGBA, MIN_BLOCK, normBox, blurBlock, redactPixels } from '../kit/core/redact.mjs';

let n = 0;
const t = (name, fn) => { fn(); n++; console.log('  ok   ' + name); };

// W × H の画像：背景は位置で決まる色（どの画素も違う）
function image(W, H) {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) data.set([(x * 7) & 255, (y * 5) & 255, (x + y) & 255, 255], (y * W + x) * 4);
  return { width: W, height: H, data };
}
const px = (img, x, y) => [...img.data.subarray((y * img.width + x) * 4, (y * img.width + x) * 4 + 4)];
const inBox = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
// 範囲の中に、一意の色の高い対比の模様（白黒の縞と、目立つ色の「字」）を描く。描いた色の集合を返す
function signature(img, b) {
  const colors = new Set();
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x; x < b.x + b.w; x++) {
      const u = x - b.x, v = y - b.y;
      // 一意の色：位置から作る（R は 200 以上、G・B は位置）。2 画素ごとに暗い縞
      const c = ((u >> 1) + (v >> 1)) % 2 ? [201 + (u % 50), (v * 3) & 255, (u * 11) & 255, 255] : [3 + (u % 7), 250 - (v % 5), 13 + (u % 3), 255];
      img.data.set(c, (y * img.width + x) * 4);
      colors.add(c.join(','));
    }
  }
  return colors;
}

t('modes and constants', () => {
  assert.deepEqual([...REDACT_MODES], ['fill', 'blur']);
  assert.deepEqual([...FILL_RGBA], [0, 0, 0, 255]);
  assert.equal(MIN_BLOCK, 16);
  assert.equal(blurBlock(200, 30), 30);
  assert.equal(blurBlock(200, 8), 16);
  assert.equal(blurBlock(40, 90), 40);
});

t('normBox clamps to the image, rounds outward, drops empty boxes', () => {
  assert.deepEqual(normBox({ x: -5, y: 2.5, w: 20, h: 10.2 }, 100, 50), { x: 0, y: 2, w: 15, h: 11 });
  assert.deepEqual(normBox({ x: 90, y: 40, w: 50, h: 50 }, 100, 50), { x: 90, y: 40, w: 10, h: 10 });
  assert.equal(normBox({ x: 100, y: 0, w: 10, h: 10 }, 100, 50), null);
  assert.equal(normBox({ x: 1, y: 1, w: 0, h: 10 }, 100, 50), null);
  assert.equal(normBox({ x: 'a', y: 1, w: 3, h: 3 }, 100, 50), null);
});

t('fill: exactly the fill colour inside, nothing changed outside', () => {
  const img = image(120, 80), before = new Uint8ClampedArray(img.data), b = { x: 10, y: 20, w: 37, h: 13 };
  redactPixels(img, [{ mode: 'fill', ...b }]);
  for (let y = 0; y < 80; y++) for (let x = 0; x < 120; x++) {
    const i = (y * 120 + x) * 4;
    if (inBox(b, x, y)) assert.deepEqual(px(img, x, y), [...FILL_RGBA], `inside ${x},${y}`);
    else assert.deepEqual([...img.data.subarray(i, i + 4)], [...before.subarray(i, i + 4)], `outside ${x},${y}`);
  }
});

t('blur (wide box): no original colour survives, every column is one colour (one block high), outside unchanged', () => {
  const img = image(200, 100), b = { x: 20, y: 30, w: 150, h: 24 };
  const sig = signature(img, b), before = new Uint8ClampedArray(img.data);
  assert.ok(sig.size > 1000, 'a rich signature');
  redactPixels(img, [{ mode: 'blur', ...b }]);
  let left = 0;
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) if (sig.has(px(img, x, y).join(','))) left++;
  assert.equal(left, 0, 'no pixel keeps a signature colour');
  // 塊の大きさ（短い辺 24）で見ると、縦にはばらつきがない：どの列も 1 色
  for (let x = b.x; x < b.x + b.w; x++) {
    const top = px(img, x, b.y).join(',');
    for (let y = b.y; y < b.y + b.h; y++) assert.equal(px(img, x, y).join(','), top, `column ${x} is one colour`);
  }
  // 塊の中の平均が元の塊の平均に近い（全体の色合いは残る）が、塊の大きさで見たばらつきはほぼ 0：塊 24 × 24 の中の分散
  const B = blurBlock(b.w, b.h);
  for (let bx = b.x; bx + B <= b.x + b.w; bx += B) {
    const vals = [];
    for (let y = b.y; y < b.y + B; y++) for (let x = bx; x < bx + B; x++) vals.push(px(img, x, y)[0]);
    const m = vals.reduce((s, v) => s + v, 0) / vals.length, varc = vals.reduce((s, v) => s + (v - m) ** 2, 0) / vals.length;
    // 縞は 2 画素ごとに R が 3〜250 で入れ替わる（分散は数千）。ならした後は塊の中でゆるやかに変わるだけ
    assert.ok(varc < 400, `block at x=${bx}: variance ${varc.toFixed(1)}`);
  }
  for (let y = 0; y < 100; y++) for (let x = 0; x < 200; x++) if (!inBox(b, x, y)) {
    const i = (y * 200 + x) * 4;
    assert.deepEqual([...img.data.subarray(i, i + 4)], [...before.subarray(i, i + 4)], `outside ${x},${y}`);
  }
});

t('blur (square box): one block, one colour', () => {
  const img = image(64, 64), b = { x: 8, y: 8, w: 40, h: 40 };
  const sig = signature(img, b);
  redactPixels(img, [{ mode: 'blur', ...b }]);
  const c = new Set();
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) c.add(px(img, x, y).join(','));
  assert.equal(c.size, 1, 'one colour');
  assert.ok(!sig.has([...c][0]), 'not a signature colour');
});

t('blur (small box): the block is at least 16 px, so a 10 × 6 box is one colour', () => {
  const img = image(40, 40), b = { x: 5, y: 5, w: 10, h: 6 };
  signature(img, b);
  redactPixels(img, [{ mode: 'blur', ...b }]);
  const c = new Set();
  for (let y = b.y; y < b.y + b.h; y++) for (let x = b.x; x < b.x + b.w; x++) c.add(px(img, x, y).join(','));
  assert.equal(c.size, 1);
});

t('blur keeps transparency averaged; fully transparent block stays transparent', () => {
  const img = { width: 20, height: 20, data: new Uint8ClampedArray(20 * 20 * 4) };
  redactPixels(img, [{ mode: 'blur', x: 0, y: 0, w: 20, h: 20 }]);
  assert.ok(img.data.every((v) => v === 0));
});

t('boxes apply in order; unknown mode and bad images are refused', () => {
  const img = image(30, 30);
  redactPixels(img, [{ mode: 'blur', x: 0, y: 0, w: 30, h: 30 }, { mode: 'fill', x: 0, y: 0, w: 5, h: 5 }]);
  assert.deepEqual(px(img, 2, 2), [...FILL_RGBA]);
  assert.throws(() => redactPixels(image(4, 4), [{ mode: 'erase', x: 0, y: 0, w: 2, h: 2 }]), /unknown mode/);
  assert.throws(() => redactPixels({ width: 4, height: 4, data: new Uint8ClampedArray(3) }, []), /RGBA/);
  assert.doesNotThrow(() => redactPixels(image(4, 4), [{ mode: 'fill', x: 10, y: 10, w: 2, h: 2 }]));
});

console.log(`\nOK (${n})`);
