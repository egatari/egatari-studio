// ブラウザの TTS に入っている声の名前（lab/tts-engine.mjs と編集アプリの音声の板 app/audio-panel.js が読む。ほかを読み込まない）
//   日本語（Irodori-TTS）：参照音声 voices/<名前>.wav の bob・alice
//   英語（Kokoro-82M v1.0）：Kokoro の声の名前。bob・alice は近い声（am_michael・af_heart）に読み替える
// 見本（voices/samples/<名前>.mp3）は事前に作った短い音声（声を選ぶ欄の「▶」。鳴らしてもモデルは読み込まない）
export const IRODORI_VOICES = Object.freeze(['bob', 'alice']);
export const KOKORO_VOICES = Object.freeze([
  'af_heart', 'af_alloy', 'af_aoede', 'af_bella', 'af_jessica', 'af_kore', 'af_nicole', 'af_nova', 'af_river', 'af_sarah', 'af_sky',
  'am_adam', 'am_echo', 'am_eric', 'am_fenrir', 'am_liam', 'am_michael', 'am_onyx', 'am_puck', 'am_santa',
  'bf_alice', 'bf_emma', 'bf_isabella', 'bf_lily', 'bm_daniel', 'bm_fable', 'bm_george', 'bm_lewis',
]);
// 欄にすぐ出す声（米・英の男女）。ほかは「ほかの声」に畳む
export const KOKORO_MAIN = Object.freeze(['am_michael', 'af_heart', 'am_fenrir', 'af_bella', 'am_puck', 'af_nicole', 'bm_george', 'bf_emma']);
export const KOKORO_ALIAS = Object.freeze({ bob: 'am_michael', alice: 'af_heart' });
export const DEFAULT_VOICES = Object.freeze({ irodori: Object.freeze({ expert: 'bob', novice: 'alice' }), kokoro: Object.freeze({ expert: 'am_michael', novice: 'af_heart' }) });
export const VOICE_SAMPLES = Object.freeze([...IRODORI_VOICES, ...KOKORO_MAIN]);

// 声の名前を、そのエンジンで使う名前にする。入っていない名前は null（黙って別の声にしない）
export function bundledVoice(engine, name) {
  const n = String(name || '');
  if (engine === 'kokoro') return KOKORO_VOICES.includes(n) ? n : Object.prototype.hasOwnProperty.call(KOKORO_ALIAS, n) ? KOKORO_ALIAS[n] : null;
  return IRODORI_VOICES.includes(n) ? n : null;
}

// ---------------------------------------------------------------- 言語の区切り {lang:<タグ>|<文>}（format spec §8.2）の声
// Irodori の参照音声 <名前>_<言語>（tts/voices/ の bob_en・alice_en）。区切りの文を読むためだけの声で、声を選ぶ欄には出さない
export const IRODORI_LANG_VOICES = Object.freeze(['bob_en', 'alice_en']);
// Irodori で合成に使える参照音声の名前（選べる声と区切りの声）
export const irodoriVoiceOk = (n) => IRODORI_VOICES.includes(n) || IRODORI_LANG_VOICES.includes(n);
const usableVoice = (engine, n) => (engine === 'kokoro' ? bundledVoice('kokoro', n) : irodoriVoiceOk(n) ? n : null);
// 区切りの言語の声 {言語: {role: 声の名前}}（tts/synth.py の resolve_span_voices と同じ順）：
//   voice.json の voices（{"en": 名前} か {"en": {"expert": …, "novice": …}}。言語タグか主の部分で引く）> 参照音声 <名前>_<主の言語>（bob_en など）> なし（台本の声で読む）。
//   台本と同じ言語（主の部分が同じ）の区切りは台本の声で読むので入れない。
//   コマンド版と違い、このエンジンにない名前は使わずに次の候補へ進む（ブラウザと Colab の TTS は入っている声しか使えない。止めはしない）
//   engine：'irodori' | 'kokoro'、langs：区切りの言語（小文字。spanLangs）、voices：台本の声 {expert, novice, <話者の id か facilitator・peer>…}、conf：voice.json の voices
export function spanVoices(engine, langs, docLang, voices, conf = null) {
  const main = (l) => String(l || '').toLowerCase().split('-')[0];
  const confL = {};
  if (conf && typeof conf === 'object' && !Array.isArray(conf)) for (const [k, v] of Object.entries(conf)) confL[String(k).toLowerCase()] = v;
  const out = {};
  for (const lang of langs || []) {
    if (main(lang) === main(docLang)) continue;
    const c = Object.prototype.hasOwnProperty.call(confL, lang) ? confL[lang] : confL[main(lang)];
    const byRole = {};
    for (const r of new Set(['expert', 'novice', ...Object.keys(voices || {})])) {
      const named = typeof c === 'string' ? c : c && typeof c === 'object' && typeof c[r] === 'string' ? c[r] : null;
      const n = (named && usableVoice(engine, named.trim())) || (voices && voices[r] ? usableVoice(engine, voices[r] + '_' + main(lang)) : null);
      if (n) byRole[r] = n;
    }
    if (Object.keys(byRole).length) out[lang] = byRole;
  }
  return out;
}
