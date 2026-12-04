#!/usr/bin/env node
// test-all: unit
// 拡張 cast の時刻（handoff #142 の 2。format spec の extensions/cast.md §2.3、kit/core/cast-timing.mjs）
//   (a) 口の区間：20 ms の窓の RMS がしきい値（-20 LUFS の目標から 15 dB 下）を超えた所。0.04 秒より短い間はつなぎ、0.06 秒より短い開きは捨てる。0.01 秒に丸める
//   (b) 発言の区間：ターンをつなぐ所（joinParts）が記録する。1 ターンの段階は全体、いくつものターンで分からなければ書かない
//   (c) 音声の sha256 に結ぶ：記録の timing は、ファイルの sha256 が同じときだけ使う（差し替えたら測り直す）
//   (d) 組み立て：form のあるキャラクターのときだけ timing。audio は再生器が読む塊の sha256（そのままのファイル・埋め込んだ data URI・1 ファイルの塊）。
//       展開して組み直しても同じ（MP3・AAC でも、索引の時刻を記録に戻す）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { build, buildPortable } from '../kit/build.mjs';
import { unpack } from './portable.mjs';
import { MOUTH, mouthIntervals, mouthThreshold, mouthFromWav, stepTiming, sha256Sync, timingRecord } from '../kit/core/cast-timing.mjs';
import { joinParts, encodeWav, takeEntry, TARGET, PAUSE_MS, integratedLoudness } from '../kit/core/audio-core.mjs';
import { tierA } from '../kit/core/tier-a.mjs';
import { FORMAT } from '../kit/core/format.mjs';

let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const J = (x) => JSON.stringify(x);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-timing-'));
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// 区間の列 [[秒, 振幅], …] → 正弦波（440 Hz。振幅 a の RMS は a/√2）
function tones(list, sr = 44100) {
  const n = list.reduce((s, [d]) => s + Math.round(d * sr), 0), out = new Float32Array(n);
  let o = 0;
  for (const [d, a] of list) { const m = Math.round(d * sr); for (let i = 0; i < m; i++) out[o + i] = a * Math.sin((2 * Math.PI * 440 * i) / sr); o += m; }
  return out;
}
const LOUD = 0.3, QUIET = 0.005;   // -13.5 dBFS と -49 dBFS（しきい値 -35 dBFS の上と下）

try {
  // ---------------------------------------------------------------- (a)
  ok(MOUTH.thresholdDb === TARGET.lufs - 15 && MOUTH.floorDb === -50 && MOUTH.windowS === 0.02 && MOUTH.minOpenS === 0.06 && MOUTH.minGapS === 0.04, '(a) the rule: 20 ms windows, threshold at most 15 dB under the -20 LUFS target and at least -50 dBFS, open ≥ 0.06 s, gap ≥ 0.04 s');
  const pcm = tones([[0.5, 0], [0.3, LOUD], [0.02, 0], [0.2, LOUD], [0.1, 0], [0.04, LOUD], [0.2, 0], [0.2, QUIET], [0.1, 0], [0.06, LOUD], [0.04, 0], [0.1, LOUD], [0.1, 0]]);
  const m = mouthIntervals(pcm, 44100);
  ok(J(m) === J([[0.5, 1.02], [1.66, 1.72], [1.76, 1.86]]), `(a) a 0.02 s gap is joined, a 0.04 s opening is dropped, a quiet tone stays closed, 0.06 s open and a 0.04 s gap are kept (${J(m)})`);
  ok(J(mouthIntervals(pcm, 44100)) === J(m), '(a) deterministic');
  const odd = mouthIntervals(tones([[0.1234, 0], [0.4321, LOUD]], 48000), 48000);
  ok(odd.length === 1 && odd.flat().every((x) => Math.round(x * 100) / 100 === x) && odd[0][0] === 0.12 && odd[0][1] === 0.56, `(a) times rounded to 0.01 s (${J(odd)})`);
  ok(J(mouthIntervals(tones([[0.2, LOUD]]), 44100)) === J([[0, 0.2]]) && J(mouthIntervals(new Float32Array(44100), 44100)) === '[]', '(a) sound to the end closes at the end; silence gives no interval');
  const amp = (db) => Math.SQRT2 * Math.pow(10, db / 20);
  // しきい値：声の大きさの 95 パーセンタイルから 18 dB 下、-35 dBFS から -50 dBFS の間（spec e7d9275）
  const norm = [[0.4, LOUD], [0.2, 0], [0.2, amp(-34)], [0.2, 0], [0.2, amp(-36)], [0.2, 0]];
  ok(mouthThreshold(tones(norm), 44100) === -35 && J(mouthIntervals(tones(norm), 44100)) === J([[0, 0.4], [0.6, 0.8]]), '(a) normalized speech: threshold -35 dBFS, so -34 dBFS opens and -36 dBFS does not');
  for (const lufs of [-30, -40]) {
    // 積分ラウドネスがちょうど lufs になるように全体の大きさを合わせる（雑音は -55 dBFS のまま）
    const sp = tones([[0.1, 0], [0.4, amp(lufs)], [0.2, 0], [0.4, amp(lufs)], [0.1, 0]]);
    const g = Math.pow(10, (lufs - integratedLoudness(sp, 44100)) / 20);
    const q = tones([[0.1, 0], [0.4, amp(lufs) * g], [0.2, amp(-55)], [0.4, amp(lufs) * g], [0.1, 0]]);
    const L = integratedLoudness(q, 44100), th = mouthThreshold(q, 44100), mi = mouthIntervals(q, 44100);
    ok(Math.abs(L - lufs) < 0.2 && J(mi) === J([[0.1, 0.5], [0.7, 1.1]]) && th < -35 && th >= -50, `(a) a quiet recording at ${L.toFixed(1)} LUFS: threshold ${th.toFixed(1)} dBFS (under -35), the mouth opens on the speech and stays closed on -55 dBFS noise (${J(mi)})`);
  }
  const fl = tones([[0.4, amp(-45)], [0.2, amp(-52)], [0.4, amp(-45)]]);
  ok(mouthThreshold(fl, 44100) === MOUTH.floorDb && J(mouthIntervals(fl, 44100)) === J([[0, 0.4], [0.6, 1]]), '(a) very quiet speech: the threshold stops at the floor -50 dBFS (-52 dBFS noise stays closed)');
  ok(mouthThreshold(new Float32Array(44100), 44100) === -35 && mouthThreshold(tones([[1, amp(-70)]]), 44100) === -35, '(a) silence or only sound under -60 dBFS: no voiced window, threshold -35 dBFS, closed');
  const wav = encodeWav(pcm, 44100);
  ok(J(mouthFromWav(wav)) === J(m) && mouthFromWav(new Uint8Array([1, 2, 3])) === null, '(a) measured from a WAV file the same way; not a WAV: null');

  // ---------------------------------------------------------------- (b)
  const sr = 44100, a = new Float32Array(sr * 1), b = new Float32Array(sr / 2), c = new Float32Array(sr / 4);
  const jp = joinParts([[a, b], [c]], sr);
  ok(J(jp.turns) === J([[0, 1.5], [1.5 + PAUSE_MS / 1000, 1.5 + PAUSE_MS / 1000 + 0.25]]) && J(jp.cues) === J([1]), `(b) joinParts records each turn's interval, without the pause between turns (${J(jp.turns)})`);

  // ---------------------------------------------------------------- (c)
  const w2 = encodeWav(tones([[0.3, 0], [0.5, LOUD]]), 44100);
  const rec = timingRecord({ sha256: sha(w2), turns: [[0, 0.4], [0.75, 0.8]], mouth: [[0.3, 0.8]] });
  ok(J(stepTiming({ entry: { timing: rec }, bytes: w2, turnCount: 2, dur: 0.8 })) === J({ sha256: sha(w2), turns: [[0, 0.4], [0.75, 0.8]], mouth: [[0.3, 0.8]] }), '(c) the recorded timing is used when its sha256 is the file\'s');
  const w3 = encodeWav(tones([[0.1, 0], [0.2, LOUD]]), 44100);
  const re = stepTiming({ entry: { timing: rec }, bytes: w3, turnCount: 2, dur: 0.3 });
  ok(re.sha256 === sha(w3) && !re.turns && J(re.mouth) === J([[0.1, 0.3]]), `(c) replaced audio (another sha256): the old turns are not used, the mouth is measured again (${J(re)})`);
  ok(J(stepTiming({ entry: {}, bytes: w3, turnCount: 1, dur: 0.3 }).turns) === J([[0, 0.3]]), '(c) one turn: the whole step is one interval');
  const mp3ish = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 1, 2, 3]);
  const nm = stepTiming({ entry: {}, bytes: mp3ish, turnCount: 2, dur: 1 });
  ok(!nm.turns && !nm.mouth && nm.sha256 === sha(mp3ish), '(c) audio the build cannot read and no record: no turns, no mouth (players use the fixed rhythm)');
  ok(J(stepTiming({ entry: { timing: timingRecord({ sha256: sha(mp3ish), mouth: [[0.1, 0.5]] }) }, bytes: mp3ish, turnCount: 1, dur: 1 })) === J({ sha256: sha(mp3ish), turns: [[0, 1]], mouth: [[0.1, 0.5]] }), '(c) MP3 with the timing recorded where it was made: used');
  ok(sha256Sync(w2) === sha(w2) && sha256Sync(new Uint8Array(0)) === sha(Buffer.alloc(0)), '(c) the synchronous SHA-256 equals Node\'s');
  const te = takeEntry({ file: 'tts_x.mp3', dur: 1, cues: [], kind: 'recorded', inputHash: null, timing: rec });
  ok(J(te.timing) === J(rec), '(c) takeEntry keeps the timing in the manifest record');

  // ---------------------------------------------------------------- (d)
  const D = path.join(tmp, 'deck');
  const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(D, rel)), { recursive: true }); fs.writeFileSync(path.join(D, rel), bytes); };
  put('deck.html', '<!DOCTYPE html>\n<html lang="ja" data-theme="default">\n<head>\n<meta charset="utf-8">\n<title>確かめ</title>\n</head>\n<body>\n<section class="slide" id="s-aaaaaa"><h2>見出し</h2>\n<p>本文</p>\n</section>\n</body>\n</html>\n');
  put('narration.md', '## 見出し {#s-aaaaaa}\n[0] Expert: {face:happy}こんにちは\nNovice: はい\n');
  const two = joinParts([[tones([[0.2, LOUD], [0.1, 0], [0.3, LOUD]])], [tones([[0.4, LOUD]])]], 44100);
  const wTwo = encodeWav(two.pcm, 44100);
  put('audio/seg_two.wav', wTwo);
  const man = { segments: { 's-aaaaaa:0': { file: 'seg_two.wav', dur: two.dur, cues: [], kind: 'recorded', inputHash: null, timing: timingRecord({ sha256: sha(wTwo), turns: two.turns }) } } };
  put('audio/manifest.json', JSON.stringify(man));
  const CAST = { v: 1, form: 'face', characters: { bob: { name: 'Bob', colour: 'term', look: { kind: 'face', style: 'round' } }, alice: { name: 'Alice', colour: 'emph', look: { kind: 'face', style: 'drop' } } }, roles: { expert: 'bob', novice: 'alice' } };
  const cfg = (cast) => JSON.stringify({ docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e5f', ...(cast ? { extensions: { cast } } : {}) });
  put(FORMAT.CONFIG_FILE, cfg(CAST));
  const ext = (html) => JSON.parse(html.match(/<script type="application\/json" id="deck-extensions">([\s\S]*?)<\/script>/)?.[1] || 'null');
  const wantMouth = mouthIntervals(two.pcm, 44100);
  const b1 = build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') });
  const t1 = ext(b1.html)?.cast?.timing?.['s-aaaaaa:0'];
  ok(t1 && t1.audio === sha(wTwo) && J(t1.turns) === J(two.turns) && J(t1.mouth) === J(wantMouth), `(d) build (audio by path): timing with the file's sha256, the recorded turns and the mouth measured from the WAV (${J(t1)})`);
  ok(wantMouth.length === 3 && wantMouth[0][0] === 0 && wantMouth[2][0] > two.turns[1][0] - 0.02, `(d) the mouth closes in the pause and between the turns (${J(wantMouth)})`);
  const b2 = build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'e.html'), embedAudio: true });
  const src = JSON.parse(b2.html.match(/id="deck-audio">([\s\S]*?)<\/script>/)[1])['s-aaaaaa:0'].src;
  ok(ext(b2.html).cast.timing['s-aaaaaa:0'].audio === sha(Buffer.from(src.slice(src.indexOf(',') + 1), 'base64')), '(d) build with embedded audio: audio is the sha256 of the embedded bytes (AAC when ffmpeg is there)');
  const p = await buildPortable(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'p' + FORMAT.FILE_EXT) });
  const it = p.index.extensions.cast.timing['s-aaaaaa:0'], blobSha = p.index.blobs[p.index.files[p.index.audio['s-aaaaaa:0'].file]].sha256;
  ok(it && it.audio === blobSha && J(it.turns) === J(two.turns) && J(it.mouth) === J(wantMouth), `(d) Egatari file: index.extensions.cast.timing bound to the audio blob's sha256 (${J(it)})`);
  ok(J(ext(p.html).cast.timing) === J(p.index.extensions.cast.timing), '(d) Egatari file: the same timing in deck-extensions');
  fs.mkdirSync(path.join(D, 'out'), { recursive: true });
  fs.writeFileSync(path.join(D, 'out', 'p' + FORMAT.FILE_EXT), p.html);
  const U = path.join(tmp, 'unpacked');
  await unpack(path.join(D, 'out', 'p' + FORMAT.FILE_EXT), U);
  const um = JSON.parse(fs.readFileSync(path.join(U, 'audio', 'manifest.json'), 'utf8')).segments['s-aaaaaa:0'];
  ok(um.timing && um.timing.sha256 === blobSha && J(um.timing.mouth) === J(wantMouth), '(d) unpacked: the manifest record gets the timing back, bound to the audio file');
  const again = await buildPortable(path.join(U, 'deck.html'), { out: path.join(U, 'out', 'p' + FORMAT.FILE_EXT) });
  ok(again.html === p.html, '(d) pack(unpack(x)) === x with timing');
  // 段 A の編集（extensions/cast.md §2.3「Edits」）：台本と音声の変更は段 A のまま、その段階の faces と timing を書き直す
  const files0 = {}; const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const f = path.join(d, e.name); if (e.isDirectory()) { if (e.name !== 'out') walk(f); } else files0[path.relative(U, f).split(path.sep).join('/')] = new Uint8Array(fs.readFileSync(f)); } }; walk(U);
  const enc = (x) => new TextEncoder().encode(typeof x === 'string' ? x : JSON.stringify(x));
  const ixOf = (html) => JSON.parse(html.match(new RegExp(`id="${FORMAT.INDEX_ID}"[^>]*>([\\s\\S]*?)</script>`))[1]);
  const fa = { ...files0, 'narration.md': enc('## 見出し {#s-aaaaaa}\n[0] Expert: {face:sad}こんにちは\nNovice: {face:surprised}はい\n') };
  const ta = await tierA(p.html, fa);
  const taIx = ta.ok ? ixOf(ta.html) : null;
  const wantFaces = { 's-aaaaaa:0': [[0, null, 'sad'], [1, null, 'surprised']] };
  ok(ta.ok && J(taIx.extensions.cast.faces) === J(wantFaces) && J(ext(ta.html).cast.faces) === J(wantFaces), `(d) tier A: a narration edit with {face} stays tier A and rewrites faces in the index and deck-extensions (${ta.ok ? J(taIx.extensions.cast.faces) : ta.code + ' ' + ta.reason})`);
  ok(ta.ok && J(taIx.extensions.cast.timing) === J(p.index.extensions.cast.timing) && J(taIx.extensions.cast.characters) === J(p.index.extensions.cast.characters), '(d) tier A: the timing of unchanged audio and the characters stay as they were');
  // 取り直し：新しいファイルと記録（作った所が書く timing つき）
  const retake = joinParts([[tones([[0.3, LOUD]])], [tones([[0.1, 0], [0.5, LOUD]])]], 44100), wRe = encodeWav(retake.pcm, 44100);
  const manRe = JSON.parse(new TextDecoder().decode(files0['audio/manifest.json']));
  manRe.segments['s-aaaaaa:0'] = { ...manRe.segments['s-aaaaaa:0'], file: 'rec_retake.wav', dur: retake.dur, timing: timingRecord({ sha256: sha(wRe), turns: retake.turns, mouth: mouthIntervals(retake.pcm, 44100) }) };
  delete manRe.segments['s-aaaaaa:0'].startOffset;
  const tb = await tierA(p.html, { ...files0, 'audio/rec_retake.wav': new Uint8Array(wRe), 'audio/manifest.json': enc(manRe) });
  const tbT = tb.ok ? ixOf(tb.html).extensions.cast.timing['s-aaaaaa:0'] : null;
  ok(tb.ok && tbT.audio === sha(wRe) && J(tbT.turns) === J(retake.turns) && J(tbT.mouth) === J(mouthIntervals(retake.pcm, 44100)) && J(ext(tb.html).cast.timing) === J(ixOf(tb.html).extensions.cast.timing), `(d) tier A: an audio retake rewrites that step's timing, bound to the new audio's sha256, in the index and deck-extensions (${tb.ok ? J(tbT) : tb.code + ' ' + tb.reason})`);
  ok(tb.ok && tbT.audio === ixOf(tb.html).blobs[ixOf(tb.html).files['audio/rec_retake.wav']].sha256, '(d) tier A: the timing\'s audio is the new blob\'s sha256');
  // キャラクターを変える（form）：配置が変わるので段 B。metadata だけなら段 A のまま
  const cfg0 = JSON.parse(new TextDecoder().decode(files0[FORMAT.CONFIG_FILE]));
  const tc = await tierA(p.html, { ...files0, [FORMAT.CONFIG_FILE]: enc({ ...cfg0, extensions: { ...cfg0.extensions, cast: { ...cfg0.extensions.cast, form: 'band' } } }) });
  ok(!tc.ok && tc.code === 'cast', `(d) tier A: changing form in egatari.json goes to tier B (${tc.code})`);
  const td = await tierA(p.html, { ...files0, [FORMAT.CONFIG_FILE]: enc({ ...cfg0, metadata: { ...(cfg0.metadata || {}), edits: [{ by: 'moiku', note: '直した' }] } }) });
  ok(td.ok && J(ixOf(td.html).extensions.cast) === J(p.index.extensions.cast), `(d) tier A: editing metadata only (metadata.edits) stays tier A, characters unchanged (${td.ok ? 'tier A' : td.code + ' ' + td.reason})`);
  // 差し替えた音声：同じ名前で中身が違う（記録の timing は前のもの）
  const wNew = encodeWav(tones([[0.4, 0], [0.3, LOUD]]), 44100);
  put('audio/seg_two.wav', wNew);
  const t3 = ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') }).html).cast.timing['s-aaaaaa:0'];
  ok(t3.audio === sha(wNew) && !t3.turns && J(t3.mouth) === J([[0.4, 0.7]]), `(d) replaced audio: bound to the new sha256, the old turns dropped, the mouth measured again (${J(t3)})`);
  put('audio/seg_two.wav', wTwo);
  // form がない・cast がない：timing を書かない
  put(FORMAT.CONFIG_FILE, cfg({ ...CAST, form: undefined, roles: undefined }));
  const nf = ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') }).html);
  ok(nf && nf.cast && !nf.cast.timing, '(d) characters without form (for parts only): no timing');
  put(FORMAT.CONFIG_FILE, cfg(null));
  ok(ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') }).html) === null, '(d) no cast: no timing');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
