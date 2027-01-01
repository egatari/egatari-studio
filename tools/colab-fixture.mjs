// test-all: part of test-colab
// ノートブック（colab/egatari_tts.py）の dry-run と同じ形の zip を JS で作る（試験用の fixture。Colab もモデルも使わない）。
// 文の長さに比例した長さの偽の音を、1 区切りずつ processTake で整え、joinParts で結んで cue を測る（本物の合成エンジンの代わり）
//   const job = await buildJob({...});  const zip = await colabZip(job, { docId, mutate? })
import { processTake, joinParts, encodeWav, PROCESSING } from '../kit/core/audio-core.mjs';
import { sha256Hex } from '../kit/core/portable.mjs';
import { writeZip } from '../kit/core/zip-read.mjs';

const SR_IN = 24000;
export function fakeSpeech(text, role) {
  const n = Math.round((0.3 + 0.05 * text.length) * SR_IN), lead = Math.round(0.2 * SR_IN), out = new Float32Array(n + 2 * lead);
  const f = role === 'novice' ? 260 : 170;
  for (let i = 0; i < n; i++) out[lead + i] = 0.2 * Math.sin((2 * Math.PI * f * i) / SR_IN) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * i) / SR_IN) ** 2);
  return out;
}
const concat = (a) => { const out = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let o = 0; for (const x of a) { out.set(x, o); o += x.length; } return out; };
// mutate(records, files)：記録や音声を細工する（敵対 zip の試験）。戻り値：zip のバイト列
export async function colabZip(job, { docId = job.docId, title = job.title ?? null, mutate = null, generator = { name: 'irodori-tts-colab', version: '1' } } = {}) {
  const steps = {}, files = [];
  for (const st of job.steps) {
    // 言語の区切りのある発言（spans）は片ごとに作って間を空けずにつなぐ（colab/egatari_tts.py の synthesize_step と同じ）
    const line = (s, role) => (s.trim() ? processTake([fakeSpeech(s, role)], SR_IN).pcm : new Float32Array(0));
    const turns = st.turns.map((t) => t.segments.map((s, pi) => (t.spans ? concat(t.spans[pi].map(([, x]) => line(x, t.role))) : line(s, t.role))));
    const j = joinParts(turns);
    const wav = encodeWav(j.pcm, 44100), name = `audio/tts_${(await sha256Hex(wav)).slice(0, 16)}.wav`;
    if (!files.some(([n]) => n === name)) files.push([name, wav]);
    const voice = {}, speakers = {};
    for (const t of st.turns) { const o = t.speaker ? speakers : voice, k = t.speaker || t.role; if (!(k in o)) o[k] = t.voice; }
    steps[st.key] = { file: name, dur: j.dur, cues: j.cues, kind: 'tts', sync: 'auto', inputHash: st.inputHash,
      recipe: { engine: 'dry-run', model: 'dry-run', voice, seed: null, dictionary: job.recipe.dictionary, processing: PROCESSING + '+colab1', ...(st.voices ? { voices: st.voices } : {}), ...(Object.keys(speakers).length ? { speakers } : {}), ...(st.speakerVoices ? { speakerVoices: st.speakerVoices } : {}) } };
  }
  const records = { egatari: 'tts-records', v: 1, docId, ...(title ? { title } : {}), generator, steps };
  const entries = [['records.json', new TextEncoder().encode(JSON.stringify(records, null, 1) + '\n')], ...files];
  if (mutate) mutate(records, entries);
  entries[0][1] = new TextEncoder().encode(JSON.stringify(records, null, 1) + '\n');
  return writeZip(entries);
}
