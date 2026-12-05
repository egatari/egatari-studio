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
//   sha256Sync(bytes)         → 16 進（組み立ては同期なので。音声の塊の sha256 と同じ値）。本体は kit/core/cast-play.mjs（プレーヤーも使う）
//   stepTiming({entry, bytes, turnCount, dur}) → {sha256, turns?, mouth?}
//       entry：audio/manifest.json の段階の記録。entry.timing（音声を作った所が書いた {sha256, turns?, mouth?}）は、sha256 がこのファイルと同じときだけ使う
//       （差し替えた音声に前の時刻を使わない）。mouth は、ないときに WAV なら測る（MP3・AAC は読めないので、作った所が書いたものだけ）。
//       turns：記録のもの（ターンの数が合うとき）。1 ターンの段階は全体が 1 つの区間。いくつものターンで分からなければ書かない（§2.3）
//   timingRecord({sha256, turns, mouth}) → manifest の段階の記録に入れる timing（作った所が呼ぶ）
import { toMono, decodeWav } from './wav-core.mjs';
import { sha256Sync } from './cast-play.mjs';
export { sha256Sync };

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
