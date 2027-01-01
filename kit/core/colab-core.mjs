// Colab 往復 TTS（WebGPU の無い PC のため。docs/editor.md「Make the audio in Colab」）：エディタが書き出す tts-job.json と、
// 公式ノートブック（colab/egatari-tts.ipynb）が返す zip（audio/*.wav と records.json）の定義・検証・突き合わせ。node: も fs も使わない
//
// tts-job.json と records.json はこの製品の中の取り決め（仕様物ではない）。records.json の各段階の記録の形は format spec §5.2 の音声の記録
// （kind・cues・inputHash・recipe）と同じ。取り込みは、今の口述原稿から inputHash を計算し直して照合する（ノートブックには検証を任せない。§5.3）
//
//   buildJob({segs, docId, lang, voices, yomi, version, keys?, spanVoices?}) → tts-job.json の中身（keys：書き出す段階の key。なければ全部）
//     spanVoices：言語の区切りの声 {言語: {role: 声}}（lab/tts-voices.mjs の spanVoices）。区切りのない段階の job は今までと同じ
//   parseRecords(text)                                           → {records: Map<key, 記録>, docId, generator, problems: [{key?, why}]}
//   planImport({zip: {files}, segs, docId, yomi})                → {reject?, applied: [], marked: [], skipped: [], warnings: []}（読むだけ。書かない）
//   decodeStepAudio(bytes, rec)                                  → {pcm（44.1 kHz・モノラル）, sr, dur, cues}（WAV を検証して復号）
//   readColabZip(bytes)                                          → readZip を、この取り込みの上限で
import { inputHash } from './portable.mjs';
import { spanLangs, isLangTag, speakerKey, speakerKeys, SPEAKER_ID } from './narration-core.mjs';
import { applyYomi } from './yomi.mjs';
import { TEXT_NORMALIZE, normalizeTtsText } from './tts-normalize.mjs';
import { PROCESSING, AUDIO_LIMITS, SR, decodeWav, toMono, resample } from './audio-core.mjs';
import { readZip, ZipError } from './zip-read.mjs';

// 確かめた範囲の記し（ノートブックの最初のセル・それを案内する docs・エディタの「Colab で音声を作る」の説明に出す）。1 か所だけに書く。
// 確かめる範囲が変わったら（Kokoro・CPU を通したなど）ここの文を直し、`npm run gen` と docs の <!-- colab-verified --> の行を揃える
// （tools/test-colab.mjs が、記しのある所が揃っているかを確かめる）。固定した版（tools/make-colab-notebook.mjs の COLAB_PINS）での GPU は 2026-10-24 に確認した。
export const COLAB_VERIFIED = Object.freeze({
  ja: '確認済み：2026-10-23、CPU（講習で、Irodori）。2026-10-24、T4 で固定したバージョン（cuda13 の組）：Irodori 23 ステップを 42 秒、Kokoro 59 ステップを 30 秒。2026-10-25、持ち主の手での計測（10 ステップ・話者 1 人。日本語 209 字・英語 518 字）：T4 の日本語（Irodori）は読み込み 34 秒・合成 19 秒、T4 の英語（Kokoro）は読み込み 4 秒・合成 4 秒、CPU の英語は読み込み 7 秒・合成 33 秒（1 ステップ約 3 秒で十分使える）、CPU の日本語は読み込み 1 分・1 ステップ約 60 秒（steps=40）。1 ステップだけの手での計測は steps=40 で 90 秒、steps=16 で 52.5 秒（このバージョンより前の、fp16 の重みで参照音声を毎回符号化していたとき）',
  en: "Verified: 2026-10-23, CPU (at a workshop, Irodori). 2026-10-24, T4 with the cuda13 pin set: Irodori 23 steps in 42 s, Kokoro 59 steps in 30 s. 2026-10-25, the owner's hand check (10 steps, one speaker; 209 Japanese / 518 English characters): T4 Japanese (Irodori) load 34 s, synthesis 19 s; T4 English (Kokoro) load 4 s, synthesis 4 s; CPU English load 7 s, synthesis 33 s (about 3 s per step, fine); CPU Japanese load 1 min, about 60 s per step at steps=40; a single step timed by hand took 90 s at steps=40 and 52.5 s at steps=16 (before this version, with fp16 weights and the reference voice encoded on every call).",
});
// Colab での手順（音声の板の「クラウドで作る」の C2 と、ノートブックの最初のセルに同じ文を出す。1 か所だけに書く）。
// handoff/audio-flow-2026-10-25.md §4 の cloud.c2Steps・§7。時間の目安は T4 のものだけ（CPU の数は実測してから足す）
export const COLAB_STEPS = Object.freeze({
  ja: Object.freeze([
    '右上の「接続」を押す（T4 GPU に接続します）。接続できないと知らせが出たら、メニューの「ランタイム」→「ランタイムのタイプを変更」で「CPU」を選んでから、もう一度「接続」（CPU でも作れますが、時間がかかります）',
    '「ランタイム」→「すべてのセルを実行」',
    'ファイルを選ぶ画面が出たら、エクスポートしたファイルを選ぶ',
    '終わると音声の ZIP ファイルがダウンロードされます',
  ]),
  en: Object.freeze([
    'Press “Connect” at the top right (it connects to a T4 GPU). If it says it cannot connect, choose Runtime → Change runtime type → “CPU” and press “Connect” again (CPU works too, only slower)',
    'Runtime → Run all',
    'When asked to choose a file, choose the file you exported',
    'When it finishes, a ZIP file of the audio is downloaded',
  ]),
});
export const COLAB_TIME = Object.freeze({ ja: 'T4 で 10 ステップ 20 秒ほど。Google のアカウントが要ります', en: 'About 20 s for 10 steps on a T4. You need a Google account' });
export const COLAB_NOTE_MARK = 'colab-verified';   // docs では <!-- colab-verified --> を付けた行にする

export const JOB = Object.freeze({ tag: 'tts-job', recordsTag: 'tts-records', v: 1 });
export const COLAB = Object.freeze({
  repo: 'egatari/egatari-studio', notebook: 'colab/egatari-tts.ipynb',
  videoNotebook: 'colab/egatari-video.ipynb',   // 動画（MP4）を作るノート（CPU のランタイム。#131）
  ref: 'v0.8.2',   // バッジの URL は版のタグに固定する（リリースの手順で替える。RELEASING.md）
  pause: 0.35,
  models: Object.freeze({ irodori: 'irodori-tts-500m-v3', kokoro: 'kokoro-82m-v1.0' }),
  // 後処理の版（records の recipe.processing は PROCESSING に '+colab<ノートブックの版>' を付けたもの）：ノートブック（colab/egatari_tts.py）の後処理は audio-core.mjs と同じ数。数を変えたら名前も変える
  notebookVersion: 1,
});
export const colabUrl = (ref = COLAB.ref) => `https://colab.research.google.com/github/${COLAB.repo}/blob/${ref}/${COLAB.notebook}`;
export const colabVideoUrl = (ref = COLAB.ref) => `https://colab.research.google.com/github/${COLAB.repo}/blob/${ref}/${COLAB.videoNotebook}`;

// 取り込みの上限（割り当てる前に課す。zip はダウンロード物）
export const COLAB_LIMITS = Object.freeze({ zipBytes: 512 * 1048576, memberBytes: AUDIO_LIMITS.fileBytes, recordsBytes: 4 * 1048576, steps: 400, totalBytes: 512 * 1048576 });

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const round3 = (v) => Math.round(v * 1000) / 1000;
const HEX64 = /^[0-9a-f]{64}$/;
const KEY = /^[^\s:]{1,120}:[^\s:]{1,120}$/;
const VOICE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const FILE = /^audio\/[A-Za-z0-9][A-Za-z0-9._-]{0,120}\.wav$/;
// recipe.runtime：ノートブックが書く「<版の組>/<実際の実行プロバイダ>」（cuda12/cuda・cuda13/cpu など。colab/egatari_tts.py の runtime_label）。
// どの環境で作った音かの記録で、inputHash には入らない（版の組や GPU/CPU で音は少し違う）。形の合わないものは落とす（取り込みは止めない）
const RUNTIME = /^[A-Za-z0-9._-]{1,32}\/[A-Za-z0-9._?-]{1,32}$/;
// recipe.diffusionSteps（Irodori の diffusion の steps。GPU は 40、CPU は少ない。colab/egatari_tts.py の IRODORI_STEPS・IRODORI_CPU_STEPS）と
// recipe.precision（重みの精度。GPU は fp16、CPU は fp32）：runtime と同じく、どう作ったかの記録だけで inputHash には入らない（音は少し違うが、
// 台本は同じなので段階は古くならない）。形の合わないものは落とす
const STEPS_MAX = 200;
const PRECISIONS = Object.freeze(['fp16', 'fp32']);

// {cue}/{mark} で区切った部分の数から、cue の数（ターンの中の区切りだけ。ターンの間には cue を置かない。joinParts と同じ）
export const expectedCues = (seg) => seg.turns.reduce((n, t) => n + Math.max(0, t.ttsParts.length - 1), 0);
export const engineOfLang = (lang) => (/^ja\b/i.test(lang || '') ? 'irodori' : 'kokoro');

// ---------------------------------------------------------------- tts-job.json
const cleanTitle = (t) => (typeof t === 'string' ? t.replace(/\s+/g, ' ').trim().slice(0, 120) : '');
// 段階の recipe.voices（format spec §5.2。tts/synth.py と同じ書き方）：この段階の区切りの言語のうち声のあるものの、この段階で話す役の分だけ。なければ null
export function stepSpanVoices(seg, spanVoices) {
  return pickSpans(seg, spanVoices, ['expert', 'novice'].filter((r) => seg.turns.some((t) => voiceKey(t) === r)));
}
// 名前の付いた話者と facilitator・peer の分（recipe.speakerVoices。format spec 1.2 §5.2）。なければ null
export const stepSpeakerVoices = (seg, spanVoices) => pickSpans(seg, spanVoices, speakerKeys(seg));
// 発言の声の鍵：宣言した話者は id、facilitator・peer は役の名前、そのほかは expert・novice（tts/synth.py の who と同じ）
export const voiceKey = (t) => speakerKey(t) || (t.role === 'novice' ? 'novice' : 'expert');
// 声の表 {expert, novice, …} から鍵の声。話者の声がなければ役の側の声（facilitator は expert、peer は novice）
export const voiceFor = (voices, t) => (own(voices, voiceKey(t)) && voices[voiceKey(t)]) || (voices && voices[t.role === 'novice' || t.role === 'peer' ? 'novice' : 'expert']) || null;
function pickSpans(seg, spanVoices, keys) {
  if (!isObj(spanVoices)) return null;
  const out = {};
  for (const l of spanLangs(seg)) {
    if (!own(spanVoices, l) || !isObj(spanVoices[l])) continue;
    const by = {};
    for (const r of keys) if (own(spanVoices[l], r) && typeof spanVoices[l][r] === 'string' && VOICE.test(spanVoices[l][r])) by[r] = spanVoices[l][r];
    if (Object.keys(by).length) out[l] = by;
  }
  return Object.keys(out).length ? out : null;
}
// この PC の AI 音声（app/audio-panel.js の regenerate）が 1 つずつ合成する文：[{ti, pi, si?, role, who?, span, text}]（who：名前の付いた話者の id か facilitator・peer）。
// 区切りのない片は今までと同じ 1 つ（si なし）。区切りのある片は [{lang, text}] の 1 つずつ（si。読みは台本の言語の文にだけ）で、
// span は区切りの文を読む声（spanVoices の {言語: {role: 声}} から。なければ null で台本の声）。文は合成の直前の前処理（normalizeTtsText）まで済ませる
export function localTtsJobs(seg, { ja = false, terms = [], spanVoices = null } = {}) {
  const sv = isObj(spanVoices) ? spanVoices : {};
  const jobs = [];
  seg.turns.forEach((t, ti) => t.ttsParts.forEach((p, pi) => {
    const sp = Array.isArray(t.ttsSegments) && t.ttsSegments.length === t.ttsParts.length ? t.ttsSegments[pi] : null;
    if (!sp) { jobs.push({ ti, pi, role: t.role, ...(speakerKey(t) ? { who: speakerKey(t) } : {}), text: normalizeTtsText(ja ? applyYomi(p, terms).text : p) }); return; }
    sp.forEach((x, si) => jobs.push({ ti, pi, si, role: t.role, ...(speakerKey(t) ? { who: speakerKey(t) } : {}), span: (x.lang && own(sv, x.lang) && isObj(sv[x.lang]) && own(sv[x.lang], voiceKey(t)) && sv[x.lang][voiceKey(t)]) || null,
      text: normalizeTtsText(!x.lang && ja ? applyYomi(x.text, terms).text : x.text) }));
  }));
  return jobs;
}
// localTtsJobs の音（行ごとの後処理の後）を joinParts に渡す形に：ターン → 片 → 音。区切りのある片は 1 つずつの音を間を空けずにつなぐ
export function piecesToParts(seg, jobs, pcms) {
  const out = seg.turns.map((t) => t.ttsParts.map(() => []));
  jobs.forEach((j, i) => { out[j.ti][j.pi][j.si ?? 0] = pcms[i]; });
  return out.map((parts) => parts.map((a) => {
    if (a.length === 1) return a[0];
    const pcm = new Float32Array(a.reduce((n, x) => n + x.length, 0));
    let o = 0;
    for (const x of a) { pcm.set(x, o); o += x.length; }
    return pcm;
  }));
}

export async function buildJob({ segs, docId = null, title = null, lang, voices, yomi = null, version = '0', keys = null, spanVoices = null }) {
  const engine = engineOfLang(lang), ja = engine === 'irodori';
  const terms = (yomi && yomi.terms) || [];
  const want = keys ? new Set(keys) : null;
  const steps = [];
  for (const seg of segs) {
    const key = `${seg.slideKey}:${seg.stepKey}`;
    if (want && !want.has(key)) continue;
    const sv = stepSpanVoices(seg, spanVoices), pv = stepSpeakerVoices(seg, spanVoices);
    steps.push({
      key, lang, inputHash: await inputHash(seg),
      turns: seg.turns.map((t) => ({
        role: t.role === 'novice' || t.role === 'peer' ? 'novice' : 'expert',
        ...(speakerKey(t) ? { speaker: speakerKey(t) } : {}),   // 名前の付いた話者と facilitator・peer だけ：声を recipe.speakers に書く鍵。前のノートブックは知らずに役の声として書く
        voice: voiceFor(voices, t) || (t.role === 'novice' || t.role === 'peer' ? 'alice' : 'bob'),
        segments: t.ttsParts.map((p) => (ja ? applyYomi(p, terms).text : p)),   // 読みを適用した文（辞書の版の食い違いを避ける）
        // 言語の区切りのある発言だけ（format spec §8.2）：segments と同じ並びの片ごとの [[言語, 文], …]（言語は台本の言語なら ''。読みは台本の言語の文にだけ当てる。
        // tts/synth.py の plan と同じ）。前のノートブックはこれを知らずに segments を台本の声で読む
        ...(Array.isArray(t.ttsSegments) && t.ttsSegments.length === t.ttsParts.length
          ? { spans: t.ttsSegments.map((p) => p.map((x) => [x.lang, !x.lang && ja ? applyYomi(x.text, terms).text : x.text])) } : {}),
      })),
      ...(pv ? { speakerVoices: pv } : {}),   // 同じものを、名前の付いた話者と facilitator・peer の分（recipe.speakerVoices）
      ...(sv ? { voices: sv } : {}),   // 区切りの文を読む声 {言語: {role: 声}}（recipe.voices にそのまま書く）
    });
  }
  return {
    egatari: JOB.tag, v: JOB.v, docId,
    ...(cleanTitle(title) ? { title: cleanTitle(title) } : {}),   // 取り込みの断り書きに教材の題を出すためだけ（inputHash や検証には使わない）
    generator: { name: 'egatari-studio', version: String(version) },
    recipe: { engine, model: COLAB.models[engine], seed: 0, dictionary: ja && yomi ? yomi.sha256 : null, processing: PROCESSING, textNormalize: TEXT_NORMALIZE },   // 文は前処理しない（ノートブックが合成の直前に textNormalize の規則をかける）
    steps,
  };
}

// ---------------------------------------------------------------- records.json
export function parseRecords(text) {
  const problems = [], records = new Map();
  let j;
  try { j = JSON.parse(text); } catch { return { records, docId: null, generator: null, problems: [{ why: 'records.json is not JSON' }], fatal: true }; }
  if (!isObj(j) || j.egatari !== JOB.recordsTag || j.v !== JOB.v || !isObj(j.steps)) return { records, docId: null, generator: null, problems: [{ why: 'records.json is not a tts-records v1 file' }], fatal: true };
  const docId = typeof j.docId === 'string' ? j.docId : null;
  const title = cleanTitle(j.title) || null;
  const generator = isObj(j.generator) && typeof j.generator.name === 'string' ? { name: j.generator.name.slice(0, 80), version: String(j.generator.version ?? '').slice(0, 40) } : null;
  const keys = Object.keys(j.steps);
  if (keys.length > COLAB_LIMITS.steps) return { records, docId, title, generator, problems: [{ why: `too many steps (${keys.length}; at most ${COLAB_LIMITS.steps})` }], fatal: true };
  for (const key of keys) {
    const r = j.steps[key];
    const no = (why) => problems.push({ key, why });
    if (!KEY.test(key)) { no('bad step key'); continue; }
    if (!isObj(r)) { no('not an object'); continue; }
    if (r.kind !== 'tts') { no('kind is not tts'); continue; }
    if (typeof r.file !== 'string' || !FILE.test(r.file)) { no('bad audio path (audio/<name>.wav only)'); continue; }
    if (!HEX64.test(String(r.inputHash))) { no('bad inputHash'); continue; }
    if (!(typeof r.dur === 'number' && r.dur > 0 && r.dur <= AUDIO_LIMITS.maxSeconds)) { no('bad dur'); continue; }
    if (!Array.isArray(r.cues) || r.cues.length > 10000 || !r.cues.every((c, i) => typeof c === 'number' && Number.isFinite(c) && c >= 0 && c <= r.dur + 0.05 && (i === 0 || c >= r.cues[i - 1]))) { no('bad cues'); continue; }
    const rc = r.recipe;
    if (!isObj(rc) || typeof rc.engine !== 'string' || typeof rc.model !== 'string' || !isObj(rc.voice) || typeof rc.processing !== 'string') { no('bad recipe'); continue; }
    if (!(rc.seed === null || Number.isInteger(rc.seed)) || !(rc.dictionary === null || typeof rc.dictionary === 'string' || rc.dictionary === undefined)) { no('bad recipe'); continue; }
    const voice = {};
    for (const role of ['expert', 'novice']) if (own(rc.voice, role)) { if (!VOICE.test(String(rc.voice[role]))) { no('bad voice name'); voice.bad = true; break; } voice[role] = String(rc.voice[role]); }
    if (voice.bad) continue;
    // voices（言語の区切りの声 {言語タグ: {role: 声}}、§5.2）：形の合わないものは、voice と同じく記録ごと使わない
    let voices = null;
    if (own(rc, 'voices')) {
      const okV = isObj(rc.voices) && Object.keys(rc.voices).length <= 32 && Object.entries(rc.voices).every(([l, by]) => isLangTag(l) && isObj(by) && Object.keys(by).length &&
        Object.entries(by).every(([r, n]) => (r === 'expert' || r === 'novice') && typeof n === 'string' && VOICE.test(n)));
      if (!okV) { no('bad voice name'); continue; }
      voices = Object.fromEntries(Object.entries(rc.voices).map(([l, by]) => [l, Object.fromEntries(['expert', 'novice'].filter((r) => own(by, r)).map((r) => [r, by[r]]))]));
    }
    // speakers・speakerVoices（名前の付いた話者と facilitator・peer の声。1.2 §5.2）：同じく、形の合わないものは記録ごと使わない
    const people = (o) => isObj(o) && Object.keys(o).length > 0 && Object.entries(o).every(([k, n]) => SPEAKER_ID.test(k) && k !== 'expert' && k !== 'novice' && typeof n === 'string' && VOICE.test(n));
    if ((own(rc, 'speakers') && !people(rc.speakers)) || (own(rc, 'speakerVoices') && !(isObj(rc.speakerVoices) && Object.keys(rc.speakerVoices).length <= 32 && Object.entries(rc.speakerVoices).every(([l, by]) => isLangTag(l) && people(by))))) { no('bad voice name'); continue; }
    records.set(key, {
      file: r.file, dur: r.dur, cues: r.cues.map(round3), inputHash: r.inputHash,
      recipe: { engine: rc.engine.slice(0, 80), model: rc.model.slice(0, 200), voice, seed: rc.seed ?? null, dictionary: rc.dictionary ?? null, processing: rc.processing.slice(0, 80), ...(typeof rc.textNormalize === 'string' && rc.textNormalize ? { textNormalize: rc.textNormalize.slice(0, 80) } : {}), ...(typeof rc.runtime === 'string' && RUNTIME.test(rc.runtime) ? { runtime: rc.runtime } : {}), ...(Number.isInteger(rc.diffusionSteps) && rc.diffusionSteps >= 1 && rc.diffusionSteps <= STEPS_MAX ? { diffusionSteps: rc.diffusionSteps } : {}), ...(PRECISIONS.includes(rc.precision) ? { precision: rc.precision } : {}), ...(voices ? { voices } : {}),
        ...(own(rc, 'speakers') ? { speakers: { ...rc.speakers } } : {}), ...(own(rc, 'speakerVoices') ? { speakerVoices: Object.fromEntries(Object.entries(rc.speakerVoices).map(([l, by]) => [l, { ...by }])) } : {}) },
    });
  }
  return { records, docId, title, generator, problems };
}

// ---------------------------------------------------------------- zip
export async function readColabZip(bytes) {
  if (bytes.length > COLAB_LIMITS.zipBytes) throw new ZipError('zip-over', `the zip is over ${COLAB_LIMITS.zipBytes} bytes`);
  return readZip(bytes, {
    maxMembers: COLAB_LIMITS.steps + 8, maxTotalBytes: COLAB_LIMITS.totalBytes,
    accept: (n) => n === 'records.json' || /^audio\/[^/]+$/.test(n),
    maxMemberBytes: (n) => (n === 'records.json' ? COLAB_LIMITS.recordsBytes : COLAB_LIMITS.memberBytes),
  });
}

// ---------------------------------------------------------------- 取り込みの計画（読むだけ）
// applied：inputHash が今の口述原稿と合う（そのまま使う）／marked：書き出した後に原稿が変わった（印付き。自動では使わない）／
// skipped：今の原稿にない段階・記録の不備・cue の数が合わない・音声がない／reject：別の教材（docId 不一致）・records.json がない・読めない
export async function planImport({ zip, segs, docId = null, yomi = null }) {
  const out = { reject: null, applied: [], marked: [], skipped: [], warnings: [], generator: null };
  const rj = zip.files.get('records.json');
  if (!rj) { out.reject = { code: 'no-records', why: 'records.json is missing' }; return out; }
  const pr = parseRecords(new TextDecoder().decode(rj));
  if (pr.fatal) { out.reject = { code: 'bad-records', why: pr.problems[0].why }; return out; }
  out.generator = pr.generator;
  if (docId !== null && pr.docId !== null && docId !== pr.docId) { out.reject = { code: 'doc-id', why: 'the job was made for another file (docId differs)', title: pr.title }; return out; }
  for (const p of pr.problems) out.skipped.push({ key: p.key || null, why: p.why });
  const byKey = new Map(segs.map((s) => [`${s.slideKey}:${s.stepKey}`, s]));
  for (const [key, rec] of pr.records) {
    const seg = byKey.get(key);
    if (!seg) { out.skipped.push({ key, why: 'no-step' }); continue; }
    if (!zip.files.has(rec.file)) { out.skipped.push({ key, why: 'no-audio' }); continue; }
    const fresh = rec.inputHash === await inputHash(seg);
    const cuesOk = rec.cues.length === expectedCues(seg);
    const item = { key, rec, file: rec.file, cuesOk };
    if (fresh) {
      if (!cuesOk) { out.skipped.push({ key, why: 'cues' }); continue; }
      out.applied.push(item);
    } else out.marked.push(item);
    const rc = rec.recipe;
    if (yomi && rc.dictionary !== null && rc.dictionary !== yomi.sha256 && !out.warnings.includes('dictionary')) out.warnings.push('dictionary');
    if (!rc.processing.startsWith(PROCESSING) && !out.warnings.includes('processing')) out.warnings.push('processing');
  }
  return out;
}

// 音声の WAV（ノートブックが後処理まで済ませたもの）を検証して復号する。ここでは後処理を重ねない（cue の時刻がずれるため）。
// 44.1 kHz のモノラルにして返す（標本化周波数が違えば再標本化。cue は時間なので変わらない）。長さは復号した実際の音から
export function decodeStepAudio(bytes, rec) {
  const w = decodeWav(bytes);
  if (!w) throw Object.assign(new Error(`${rec.file}: not a WAV file`), { code: 'audio-not-wav' });
  if (!(w.sr >= 8000 && w.sr <= 96000)) throw Object.assign(new Error(`${rec.file}: unsupported sample rate ${w.sr}`), { code: 'audio-bad' });
  let x = toMono(w.channels);
  if (x.length > AUDIO_LIMITS.maxSeconds * w.sr) throw Object.assign(new Error(`${rec.file}: longer than ${AUDIO_LIMITS.maxSeconds} s`), { code: 'audio-too-long' });
  let peak = 0;
  for (let i = 0; i < x.length; i++) { if (!Number.isFinite(x[i])) throw Object.assign(new Error(`${rec.file}: not a number in the samples`), { code: 'audio-bad' }); peak = Math.max(peak, Math.abs(x[i])); }
  if (!(peak > 0)) throw Object.assign(new Error(`${rec.file}: silent`), { code: 'audio-empty' });
  x = resample(x, w.sr, SR);
  const dur = round3(x.length / SR);
  if (Math.abs(dur - rec.dur) > 0.25) throw Object.assign(new Error(`${rec.file}: length ${dur} s differs from the record (${rec.dur} s)`), { code: 'audio-bad' });
  return { pcm: x, sr: SR, dur, cues: rec.cues.map((c) => Math.min(c, dur)) };
}
