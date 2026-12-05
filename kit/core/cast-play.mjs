// 拡張 cast の再生の計算（format spec の extensions/cast.md §2.1・§2.2・§2.3・§2.5、handoff #142 の 4）。
// 瞬き・揺れ・話している役・口・表情を、時刻から決める純粋な計算（DOM・時計・乱数の種なしの Math.random を使わない）。
// 実行系（kit/deck.js。組み立てが classicNamespace で DECK.CastPlay に入れる）・試験（tools/test-cast-player.mjs）が使う。import はしない
//
//   CAST_PLAY                  既定の値：瞬き every 4 秒・spread 0.5・for 0.15 秒（§2.1）。half：閉じる前と開いた後の半目の秒。
//                              swayFace：描いた顔（look.kind "face"）の小さな揺れ（layers は既定で揺れない）。mouthRate：口の決まった速さ（1 秒に 8 回変わる。§2.2）
//   fnv1a32(text)              → FNV-1a 32 ビット（UTF-8 のバイト）
//   mulberry32(seed)           → () → [0, 1) の擬似乱数
//   blinkSeed(id, slideKey)    → fnv1a32(id + "\n" + slideKey)（§2.1：キャラクターとスライドで種を変え、そろって瞬かない）
//   eyesAt(blink, id, slideKey, time, hasHalf) → "open" | "half" | "closed"
//       time：スライドの時刻（そのスライドの前のステップの長さ＋t）。瞬きの開始は、0 から間隔 every × (1 + spread × (2u − 1)) ずつ。
//       開始から half 秒は半目、続く for 秒は閉じ、また half 秒は半目（半目の絵がなければ、半目の所は開いたまま）。Infinity・負は開いたまま
//   swayAt(sway, time)         → {x, y}（px。x は sin(2πτ/period)、y は sin(4πτ/period)。τ はスライドの時刻なので、ステップの境で跳ばない）
//   speakingTurn(turns, n, audioT) → 強く描くターンの番号（turns：§2.3 の区間。audioT：段階の音声の秒、鳴っていなければ null）
//       区間の中ならそのターン、区間の間は直前のターン、最初の区間より前・音声のないときは最初のターン。turns がなければ最初のターン
//   mouthOpen({mouth, turns, n, audioT, speaking}) → 口が開いているか（§2.2）
//       speaking：音声が鳴っている。mouth があれば、その区間の中で、かつ話しているターンの区間の中だけ開く。
//       mouth がなく turns があれば、話しているターンの区間の中で、そのターンの初めから 1 秒に 8 回開閉（開から）。
//       どちらもないとき、1 ターンの段階は段階の全体が 1 つの区間（§2.3）なので同じく 8 回。いくつものターンでどちらもなければ動かない
//   faceAt(faces, turns, cues, audioT, j) → 表情（§2.5）：ターン j の {face} のうち、その時刻までに始まった最後のもの。
//       ターンの初め（bound が null）か、その前の区切りの時刻（cues[bound]）に変わり、次の {face} かターンの終わりまで。なければ "neutral"
//   sha256Sync(bytes)          → 16 進（SHA-256。§2.3：timing の audio と今の音声を比べる。組み立ての kit/core/cast-timing.mjs も使う）
export const CAST_PLAY = Object.freeze({ blink: Object.freeze({ every: 4, spread: 0.5, for: 0.15 }), half: 0.05, swayFace: Object.freeze({ x: 0, y: 2, period: 3.5 }), mouthRate: 8 });

export function fnv1a32(text) {
  const s = String(text);
  let h = 0x811c9dc5;
  const add = (b) => { h ^= b; h = Math.imul(h, 0x01000193) >>> 0; };
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i);
    // サロゲートの組は 1 つの符号位置に（組になっていないものは U+FFFD）
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length && s.charCodeAt(i + 1) >= 0xdc00 && s.charCodeAt(i + 1) <= 0xdfff) { c = 0x10000 + ((c - 0xd800) << 10) + (s.charCodeAt(i + 1) - 0xdc00); i++; }
    else if (c >= 0xd800 && c <= 0xdfff) c = 0xfffd;
    if (c < 0x80) add(c);
    else if (c < 0x800) { add(0xc0 | (c >> 6)); add(0x80 | (c & 63)); }
    else if (c < 0x10000) { add(0xe0 | (c >> 12)); add(0x80 | ((c >> 6) & 63)); add(0x80 | (c & 63)); }
    else { add(0xf0 | (c >> 18)); add(0x80 | ((c >> 12) & 63)); add(0x80 | ((c >> 6) & 63)); add(0x80 | (c & 63)); }
  }
  return h >>> 0;
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function blinkSeed(id, slideKey) { return fnv1a32(String(id) + '\n' + String(slideKey)); }

const pos = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : d);
const unit = (v, d) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1 ? v : d);

export function eyesAt(blink, id, slideKey, time, hasHalf) {
  if (!(typeof time === 'number' && Number.isFinite(time)) || time < 0) return 'open';
  const b = blink && typeof blink === 'object' ? blink : {};
  const every = pos(b.every, CAST_PLAY.blink.every), spread = unit(b.spread, CAST_PLAY.blink.spread), dur = pos(b.for, CAST_PLAY.blink.for);
  const h = CAST_PLAY.half, win = h + dur + h;
  const next = mulberry32(blinkSeed(id, slideKey));
  let at = 0, state = 'open';
  // 間隔が短い（spread が 1 に近い）と瞬きが重なる：重なった所は閉じているほうを取る
  for (let n = 0; n < 1e6; n++) {
    at += every * (1 + spread * (2 * next() - 1));
    if (at > time) break;
    const d = time - at;
    if (d >= win) continue;
    const s = d >= h && d < h + dur ? 'closed' : hasHalf ? 'half' : 'open';
    if (s === 'closed') state = s;
    else if (s === 'half' && state === 'open') state = s;
  }
  return state;
}

export function swayAt(sway, time) {
  if (!sway || typeof sway !== 'object' || !(typeof time === 'number' && Number.isFinite(time))) return { x: 0, y: 0 };
  const P = pos(sway.period, 3.5), x = typeof sway.x === 'number' && Number.isFinite(sway.x) ? sway.x : 0, y = typeof sway.y === 'number' && Number.isFinite(sway.y) ? sway.y : 0;
  const w = (2 * Math.PI * time) / P;
  return { x: x * Math.sin(w), y: y * Math.sin(2 * w) };
}

const isIv = (x) => Array.isArray(x) && x.length >= 2 && typeof x[0] === 'number' && typeof x[1] === 'number' && Number.isFinite(x[0]) && Number.isFinite(x[1]) && x[1] >= x[0];
const ivList = (v) => (Array.isArray(v) && v.every(isIv) ? v : null);

export function speakingTurn(turns, n, audioT) {
  const T = ivList(turns);
  if (!T || !T.length || T.length !== n || audioT === null || audioT === undefined || !Number.isFinite(audioT)) return 0;
  let j = 0;
  for (let x = 0; x < T.length; x++) if (audioT >= T[x][0]) j = x;
  return j;
}

export function mouthOpen({ mouth = null, turns = null, n = 0, audioT = null, speaking = false } = {}) {
  if (!speaking || audioT === null || audioT === undefined || !Number.isFinite(audioT)) return false;
  let T = ivList(turns);
  if (T && T.length !== n) T = null;
  if (!T && n === 1) T = [[0, Infinity]];
  const j = speakingTurn(T, T ? T.length : 0, audioT), iv = T ? T[j] : null;
  const inTurn = !!iv && audioT >= iv[0] && audioT < iv[1];
  const M = ivList(mouth);
  if (M) return (!T || inTurn) && M.some((x) => audioT >= x[0] && audioT < x[1]);
  if (!inTurn) return false;
  return Math.floor((audioT - iv[0]) * CAST_PLAY.mouthRate + 1e-9) % 2 === 0;
}

export function faceAt(faces, turns, cues, audioT, j) {
  if (!Array.isArray(faces)) return 'neutral';
  const T = ivList(turns), at = typeof audioT === 'number' && Number.isFinite(audioT) ? audioT : null;
  const start = T && T[j] ? T[j][0] : j === 0 ? 0 : null;
  const end = T && T[j] ? T[j][1] : Infinity;
  if (at !== null && at >= end) return 'neutral';
  let out = 'neutral';
  for (const f of faces) {
    if (!Array.isArray(f) || f[0] !== j || typeof f[2] !== 'string') continue;
    const when = f[1] === null ? start : Array.isArray(cues) && typeof cues[f[1]] === 'number' ? cues[f[1]] : null;
    if (when === null) continue;
    if ((at === null ? start ?? 0 : at) >= when) out = f[2];
  }
  return out;
}

// ---------------------------------------------------------------- SHA-256（FIPS 180-4）。同期で、Web Crypto と同じ値
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
  0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
  0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
  0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2]);
export function sha256Sync(input) {
  const msg = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  const len = msg.length, nBlocks = ((len + 8) >> 6) + 1;
  const h = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const w = new Uint32Array(64);
  const byteAt = (i) => (i < len ? msg[i] : i === len ? 0x80 : 0);
  const total = nBlocks * 64, bits = len * 8;
  for (let b = 0; b < nBlocks; b++) {
    for (let t = 0; t < 16; t++) {
      const o = b * 64 + t * 4;
      if (o >= total - 8) {
        // 長さ（ビット）を末尾の 8 バイトに
        w[t] = o === total - 8 ? Math.floor(bits / 0x100000000) >>> 0 : bits >>> 0;
      } else w[t] = ((byteAt(o) << 24) | (byteAt(o + 1) << 16) | (byteAt(o + 2) << 8) | byteAt(o + 3)) >>> 0;
    }
    for (let t = 16; t < 64; t++) {
      const a = w[t - 15], c = w[t - 2];
      const s0 = ((a >>> 7) | (a << 25)) ^ ((a >>> 18) | (a << 14)) ^ (a >>> 3);
      const s1 = ((c >>> 17) | (c << 15)) ^ ((c >>> 19) | (c << 13)) ^ (c >>> 10);
      w[t] = (w[t - 16] + s0 + w[t - 7] + s1) >>> 0;
    }
    let [a, bb, c, d, e, f, g, hh] = h;
    for (let t = 0; t < 64; t++) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[t] + w[t]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const mj = (a & bb) ^ (a & c) ^ (bb & c);
      const t2 = (S0 + mj) >>> 0;
      hh = g; g = f; f = e; e = (d + t1) >>> 0; d = c; c = bb; bb = a; a = (t1 + t2) >>> 0;
    }
    h[0] = (h[0] + a) >>> 0; h[1] = (h[1] + bb) >>> 0; h[2] = (h[2] + c) >>> 0; h[3] = (h[3] + d) >>> 0;
    h[4] = (h[4] + e) >>> 0; h[5] = (h[5] + f) >>> 0; h[6] = (h[6] + g) >>> 0; h[7] = (h[7] + hh) >>> 0;
  }
  return [...h].map((v) => v.toString(16).padStart(8, '0')).join('');
}
