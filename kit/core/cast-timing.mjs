// 拡張 cast の時刻（format spec の extensions/cast.md §2.3、handoff #142 の 2）：段階の音声から、発言の区間（turns）と口の開いている区間（mouth）を作る。
// 純粋な計算（node: も fs も使わない）。組み立て（kit/core/build-core.mjs）・音声を作る所（編集アプリ app/audio-panel.js）・試験が使う
//
//   MOUTH                     口の決まり：20 ms の窓の RMS がしきい値を超えたら開く。開いた区間は 0.06 秒以上（短いものは捨てる）、
//                             閉じた間は 0.04 秒以上（短い間はつなぐ）。時刻は 0.01 秒に丸める。
//                             しきい値（spec e7d9275、1 つの決まり）：声のある窓（-60 dBFS を超える窓）の RMS の 95 パーセンタイル（その段階の声の大きさ）から
//                             18 dB 下。ただし -35 dBFS（-20 LUFS の目標から 15 dB 下）より上にはせず、-50 dBFS より下にもしない。
//                             -20 LUFS にそろえた声は 95 パーセンタイルが -17 dBFS より上なので -35 dBFS（前と同じ）。そろえていない小さな録音・取り込みは
//                             声の大きさに合わせて下がる（-30 LUFS の録音でも開く）。無音は声のある窓がないので閉じたまま
//   mouthThreshold(pcm, sr)   → しきい値（dBFS）
//   mouthIntervals(pcm, sr)   → [[start, end], …]（秒。段階の音声の時刻。モノラルの Float32Array）
//   mouthFromWav(bytes)       → [[start, end], …] | null（WAV でなければ null。チャンネルは平均する）
//   sha256Sync(bytes)         → 16 進（組み立ては同期なので。音声の塊の sha256 と同じ値）
//   stepTiming({entry, bytes, turnCount, dur}) → {sha256, turns?, mouth?}
//       entry：audio/manifest.json の段階の記録。entry.timing（音声を作った所が書いた {sha256, turns?, mouth?}）は、sha256 がこのファイルと同じときだけ使う
//       （差し替えた音声に前の時刻を使わない）。mouth は、ないときに WAV なら測る（MP3・AAC は読めないので、作った所が書いたものだけ）。
//       turns：記録のもの（ターンの数が合うとき）。1 ターンの段階は全体が 1 つの区間。いくつものターンで分からなければ書かない（§2.3）
//   timingRecord({sha256, turns, mouth}) → manifest の段階の記録に入れる timing（作った所が呼ぶ）
import { toMono, decodeWav } from './wav-core.mjs';

export const MOUTH = Object.freeze({ windowS: 0.02, thresholdDb: -20 - 15, floorDb: -50, voicedDb: -60, percentile: 0.95, belowDb: 18, minOpenS: 0.06, minGapS: 0.04 });
const r2 = (v) => Math.round(v * 100) / 100;
const r3 = (v) => Math.round(v * 1000) / 1000;

// 窓ごとの平均の 2 乗（末尾の短い窓も窓の長さで割る。足りない分は無音とみなす）
function windowPower(pcm, win) {
  const n = Math.floor(pcm.length / win) + (pcm.length % win ? 1 : 0), out = new Float64Array(n);
  for (let w = 0; w < n; w++) {
    const a = w * win, b = Math.min(pcm.length, a + win);
    let s = 0;
    for (let i = a; i < b; i++) s += pcm[i] * pcm[i];
    out[w] = s / win;
  }
  return out;
}
const dbOf = (p) => (p > 0 ? 10 * Math.log10(p) : -Infinity);
function thresholdOf(power) {
  const voiced = [...power].filter((p) => dbOf(p) > MOUTH.voicedDb).sort((x, y) => x - y);
  if (!voiced.length) return MOUTH.thresholdDb;
  const level = dbOf(voiced[Math.floor(MOUTH.percentile * (voiced.length - 1))]);
  return Math.min(MOUTH.thresholdDb, Math.max(MOUTH.floorDb, level - MOUTH.belowDb));
}
export function mouthThreshold(pcm, sr) {
  return thresholdOf(windowPower(pcm, Math.max(1, Math.round(MOUTH.windowS * sr))));
}
export function mouthIntervals(pcm, sr) {
  const win = Math.max(1, Math.round(MOUTH.windowS * sr));
  const power = windowPower(pcm, win);
  const thr = Math.pow(10, thresholdOf(power) / 10);   // 平均の 2 乗と比べる
  const raw = [];
  let open = null;
  const n = power.length;
  for (let w = 0; w < n; w++) {
    const a = w * win;
    const loud = power[w] > thr;
    if (loud && open === null) open = a;
    if (!loud && open !== null) { raw.push([open / sr, a / sr]); open = null; }
  }
  if (open !== null) raw.push([open / sr, pcm.length / sr]);
  // 短い間をつなぎ、短い開きを捨てる（この順で）
  const merged = [];
  for (const x of raw) {
    const last = merged[merged.length - 1];
    if (last && x[0] - last[1] < MOUTH.minGapS - 1e-9) last[1] = x[1];
    else merged.push([x[0], x[1]]);
  }
  const out = [];
  for (const [a, b] of merged) {
    if (b - a < MOUTH.minOpenS - 1e-9) continue;
    const s = r2(a), e = r2(b);
    if (e > s) out.push([s, e]);
  }
  return out;
}

export function mouthFromWav(bytes) {
  const w = decodeWav(bytes);
  if (!w || !w.channels || !w.channels.length || !(w.sr > 0)) return null;
  return mouthIntervals(toMono(w.channels), w.sr);
}

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIv = (x) => Array.isArray(x) && x.length === 2 && x.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0) && x[1] >= x[0];
const ivs = (v) => (Array.isArray(v) && v.every(isIv) ? v.map((x) => [x[0], x[1]]) : null);

export function timingRecord({ sha256, turns = null, mouth = null }) {
  const t = { sha256 };
  if (ivs(turns)) t.turns = turns.map(([a, b]) => [r3(a), r3(b)]);
  if (ivs(mouth)) t.mouth = mouth.map(([a, b]) => [r2(a), r2(b)]);
  return t;
}

export function stepTiming({ entry, bytes, turnCount, dur }) {
  const sha256 = sha256Sync(bytes);
  const own = isObj(entry) && isObj(entry.timing) && entry.timing.sha256 === sha256 ? entry.timing : null;
  const out = { sha256 };
  const turns = own ? ivs(own.turns) : null;
  if (turns && turns.length === turnCount) out.turns = turns;
  else if (turnCount === 1 && typeof dur === 'number' && dur > 0) out.turns = [[0, r3(dur)]];
  const mouth = own && ivs(own.mouth) ? ivs(own.mouth) : mouthFromWav(bytes);
  if (mouth) out.mouth = mouth;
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
