// 画像の一部を隠す（塗りつぶす・ぼかす）を画素に焼き込む（handoff #141）。編集アプリの「画像を挿入…」（app/image-insert.js）と
// egatari redact（tools/redact.mjs。ブラウザのページの中で動かす）が同じものを使う。Node にもブラウザにも依存しない（純粋な ESM。読み込みなし）。
// パーツや CSS で上から重ねると、元の画素がファイルに残って取り出せる。ここでは画素そのものを書き換え、書き換えた画像だけをファイルに入れる。
// tools/redact.mjs はこのファイルの字をそのままページに入れる（export を外して）。ほかのファイルを読み込まないこと。
//
//   REDACT_MODES                       'fill'（塗りつぶす）| 'blur'（ぼかす）
//   FILL_RGBA                          塗りつぶしの色（不透明の黒）
//   MIN_BLOCK                          ぼかしの塊の最小の辺（16 px）
//   normBox(box, W, H)                 {x, y, w, h} を画像の内の整数の範囲に丸める → {x, y, w, h} | null（空）
//   blurBlock(w, h)                    ぼかしの塊の辺：範囲の短い辺（MIN_BLOCK 以上）
//   redactPixels(img, boxes)           img = {width, height, data}（ImageData の形。data は RGBA の 8 bit の並び）を書き換えて返す。
//                                      boxes = [{mode, x, y, w, h}]（画像の画素。順に当てる）。範囲の外の画素は変えない
//                                      fill：範囲を FILL_RGBA で埋める。
//                                      blur：元の画素は残らないぼかし（ただし字が少ないと、塊の明るさから元の字を推し量れることがある。名前や番号は fill で）。範囲を辺 blurBlock 以上の塊に分けて塊ごとに平均し（字は高さ 1 塊ほどにつぶれる）、
//                                            見た目のために塊の辺の半分の幅でならす（ならすのは平均した後の値だけ。元の画素に軽いぼかしをかけない）
//   bakeImage(bytes, mime, boxes, {fractions})   ブラウザだけ：画像を元の大きさで canvas に描き、redactPixels を当てて同じ種類で書き出す
//                                      （PNG → PNG、JPEG → JPEG 0.92、WebP → WebP 0.92。WebP を書き出せないブラウザでは PNG）→ {bytes, mime, width, height}
//                                      書き出し直すので埋め込み情報（EXIF など）も落ちる（format §3.3）。fractions：boxes が画像の幅・高さに対する割合（0〜1）
//                                      SVG は画素でないので断る（code 'not-raster'）

export const REDACT_MODES = Object.freeze(['fill', 'blur']);
export const FILL_RGBA = Object.freeze([0, 0, 0, 255]);
export const MIN_BLOCK = 16;
const QUALITY = 0.92;
const RASTER = ['image/png', 'image/jpeg', 'image/webp'];

export function normBox(box, W, H) {
  if (!box) return null;
  const n = (v) => (Number.isFinite(Number(v)) ? Number(v) : NaN);
  const x0 = Math.max(0, Math.floor(n(box.x))), y0 = Math.max(0, Math.floor(n(box.y)));
  const x1 = Math.min(W, Math.ceil(n(box.x) + n(box.w))), y1 = Math.min(H, Math.ceil(n(box.y) + n(box.h)));
  if (![x0, y0, x1, y1].every(Number.isFinite) || x1 <= x0 || y1 <= y0) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

export const blurBlock = (w, h) => Math.max(MIN_BLOCK, Math.min(w, h));

// 0..len を n 個の区間に分ける境（どの区間も len / n 以上の長さ。端の短い塊を作らない）
const edges = (len, n) => Array.from({ length: n + 1 }, (_, k) => Math.round((k * len) / n));

function fill(d, W, b) {
  const [r, g, bl, a] = FILL_RGBA;
  for (let y = b.y; y < b.y + b.h; y++) {
    for (let x = b.x, i = (y * W + x) * 4; x < b.x + b.w; x++, i += 4) { d[i] = r; d[i + 1] = g; d[i + 2] = bl; d[i + 3] = a; }
  }
}

// 1 列（長さ n、間隔 stride）を半径 r の箱でならす（端は端の値を伸ばす）。src・dst は Float64Array
function smoothLine(src, dst, off, stride, n, r) {
  if (r <= 0 || n <= 1) { for (let k = 0; k < n; k++) dst[off + k * stride] = src[off + k * stride]; return; }
  const at = (k) => src[off + Math.min(n - 1, Math.max(0, k)) * stride];
  let sum = 0;
  for (let k = -r; k <= r; k++) sum += at(k);
  const len = 2 * r + 1;
  for (let k = 0; k < n; k++) {
    dst[off + k * stride] = sum / len;
    sum += at(k + r + 1) - at(k - r);
  }
}

function blur(d, W, b) {
  const B = blurBlock(b.w, b.h);
  const ex = edges(b.w, Math.max(1, Math.floor(b.w / B))), ey = edges(b.h, Math.max(1, Math.floor(b.h / B)));
  // 塊ごとの平均（色は不透明度で重みを付ける：premultiplied の値で持つ）
  const P = new Float64Array(b.w * b.h * 4);
  for (let by = 0; by < ey.length - 1; by++) {
    for (let bx = 0; bx < ex.length - 1; bx++) {
      let r = 0, g = 0, bl = 0, a = 0, n = 0;
      for (let y = ey[by]; y < ey[by + 1]; y++) {
        for (let x = ex[bx]; x < ex[bx + 1]; x++) {
          const i = ((b.y + y) * W + b.x + x) * 4, al = d[i + 3];
          r += d[i] * al; g += d[i + 1] * al; bl += d[i + 2] * al; a += al; n++;
        }
      }
      const v = [r / n / 255, g / n / 255, bl / n / 255, a / n];
      for (let y = ey[by]; y < ey[by + 1]; y++) for (let x = ex[bx]; x < ex[bx + 1]; x++) P.set(v, (y * b.w + x) * 4);
    }
  }
  // 見た目のためにならす（横・縦。平均した塊の値だけを混ぜるので、元の画素は戻らない）
  const r = Math.floor(B / 2), Q = new Float64Array(P.length);
  for (let c = 0; c < 4; c++) {
    for (let y = 0; y < b.h; y++) smoothLine(P, Q, y * b.w * 4 + c, 4, b.w, r);
    for (let x = 0; x < b.w; x++) smoothLine(Q, P, x * 4 + c, b.w * 4, b.h, r);
  }
  for (let y = 0; y < b.h; y++) {
    for (let x = 0; x < b.w; x++) {
      const j = (y * b.w + x) * 4, i = ((b.y + y) * W + b.x + x) * 4, a = P[j + 3];
      const un = (v) => (a > 0 ? Math.min(255, Math.max(0, Math.round((v * 255) / a))) : 0);
      d[i] = un(P[j]); d[i + 1] = un(P[j + 1]); d[i + 2] = un(P[j + 2]); d[i + 3] = Math.round(a);
    }
  }
}

export function redactPixels(img, boxes) {
  const W = img.width, H = img.height, d = img.data;
  if (!(W > 0 && H > 0) || !d || d.length < W * H * 4) throw new Error('redactPixels: the image must be {width, height, data} with RGBA data');
  for (const box of boxes || []) {
    if (!REDACT_MODES.includes(box && box.mode)) throw new Error('redactPixels: unknown mode: ' + (box && box.mode));
    const b = normBox(box, W, H);
    if (!b) continue;
    if (box.mode === 'fill') fill(d, W, b); else blur(d, W, b);
  }
  return img;
}

export async function bakeImage(bytes, mime, boxes, opts = {}) {
  if (!RASTER.includes(mime)) throw Object.assign(new Error('only PNG, JPEG and WebP images can be redacted (not ' + mime + ')'), { code: 'not-raster' });
  const bmp = await createImageBitmap(new Blob([bytes], { type: mime }), { premultiplyAlpha: 'none' });
  const W = bmp.width, H = bmp.height;
  const canvas = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(W, H) : Object.assign(document.createElement('canvas'), { width: W, height: H });
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(bmp, 0, 0);
  if (bmp.close) bmp.close();
  const img = ctx.getImageData(0, 0, W, H);
  const px = (boxes || []).map((b) => (opts.fractions ? { mode: b.mode, x: b.x * W, y: b.y * H, w: b.w * W, h: b.h * H } : b));
  redactPixels(img, px);
  ctx.putImageData(img, 0, 0);
  const encode = (type) => (canvas.convertToBlob ? canvas.convertToBlob(type === 'image/png' ? { type } : { type, quality: QUALITY })
    : new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('the image could not be encoded'))), type, QUALITY)));
  let blob = await encode(mime);
  // WebP を書き出せないブラウザは PNG を返す（種類は blob.type で見る）
  if (blob.type !== mime) blob = await encode('image/png');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type || 'image/png', width: W, height: H };
}
