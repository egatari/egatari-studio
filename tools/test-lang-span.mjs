// 台本の言語の区切り {lang:<タグ>|<文>}（format spec §8.2・§5.4・§4 deck-narration・§5.6・recipe の voices）の単体の検査。ブラウザは使わない
// test-all: unit（引数なし）
//   node tools/test-lang-span.mjs
// 1. 解析：読みにならない・表示と字幕は中の文のまま（lang: が出ない）・区切りではない・ttsSegments（片ごと、前後の空白・空の文）・発表者の表示
// 2. 区切りのない台本は今までと同じ値（今までの式と見本の台本で突き合わせる）。inputHash の例（仕様の写しの fixtures/input-hash）
// 3. deck-narration の ttsSegments（台本の言語の文は lang を書かない）・読める層の <span lang>
// 4. 品質チェック：言語タグ・空・{ } はエラー（narrLangSpan）、台本と同じ言語は情報（narrLangSpanSame）。コマンド版と編集アプリの同じ code・言葉
// 5. 読み上げで聞く（端末の声）：区切りはその言語の端末の中の声で、なければ台本の声で。読み辞書は区切りに当てない
// 6. 音声の digest（区切りのない段階は voice.voices があっても変わらない）・recipe.voices の検査・読みの検査が区切りを読みとみなさない
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { parseNarration, renderText, narrationMap, presenterParts, langSpanProblems, isLangTag, inputCanonical, segDigest, segDigestInput, spanLangs } from '../kit/narration.mjs';
import { sourceFindings } from '../kit/core/check-source.mjs';
import { message, MESSAGES } from '../kit/check-messages.mjs';
import { IN_EDITOR } from '../kit/core/check-parity.mjs';
import { RULES } from '../kit/core/check-rules.mjs';
import { spokenTurns, createReader } from '../kit/core/read-aloud.mjs';
import { readingProblems, readingGaps, formulaText } from '../kit/core/narration-lint.mjs';
import * as PF from '../kit/core/portable.mjs';
import { segDigest as segDigestWeb } from '../kit/core/audio-core.mjs';
import { FORMAT } from '../kit/core/format.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let n = 0;
const ok = async (name, f) => { await f(); n++; console.log(`  ok ${name}`); };
const one = (src) => parseNarration(`## A {#s-aaaaaa}\n[0] ${src}\n`)[0];

// ---------------------------------------------------------------- 1. 解析
await ok('{lang:en|…} は読みではない：表示・字幕は中の文、TTS も中の文', () => {
  const t = one('この文を区切ります。{lang:en|My brother plays tennis every Sunday.}').turns[0];
  assert.equal(t.display, 'この文を区切ります。My brother plays tennis every Sunday.');
  assert.ok(!t.display.includes('lang:'));
  assert.deepEqual(t.ttsParts, ['この文を区切ります。My brother plays tennis every Sunday.']);
  assert.deepEqual(t.bounds, []);
  assert.deepEqual(t.ttsSegments, [[{ lang: '', text: 'この文を区切ります。' }, { lang: 'en', text: 'My brother plays tennis every Sunday.' }]]);
});
await ok('区切りの外の読みは当たり、タグは小文字、{cue} で片が分かれる', () => {
  const t = one('{φ|ファイ}は{lang:EN-us|phi}{cue}です。').turns[0];
  assert.equal(t.display, 'φはphiです。');
  assert.deepEqual(t.ttsParts, ['ファイはphi', 'です。']);
  assert.deepEqual(t.ttsSegments, [[{ lang: '', text: 'ファイは' }, { lang: 'en-us', text: 'phi' }], [{ lang: '', text: 'です。' }]]);
  assert.deepEqual(t.bounds, [{ type: 'cue' }]);
});
await ok('片の前後の空白は除き、空の文は落とす（つなぐと ttsParts の片）。空の片は []', () => {
  const t = one('{cue}  {lang:fr| Bonjour }  ').turns[0];
  assert.deepEqual(t.ttsParts, ['', 'Bonjour']);
  assert.deepEqual(t.ttsSegments, [[], [{ lang: 'fr', text: 'Bonjour' }]]);
  for (const [j, p] of t.ttsSegments.entries()) assert.equal(p.map((x) => x.text).join(''), t.ttsParts[j]);
});
await ok('中に { } のある区切り・閉じていない区切りは区切りにならず、読みにもならない', () => {
  const t = one('a {lang:en|x {y} z} b').turns[0];
  assert.equal(t.ttsSegments, undefined);
  assert.equal(t.display, 'a {lang:en|x {y} z} b');   // 元の字のまま（品質チェックが narrLangSpan で知らせる）
});
await ok('発表者の表示（presenterParts）にも lang: が出ない', () => {
  const parts = presenterParts('前{note:間をとる}{lang:en|Hello}{cue}後');
  assert.deepEqual(parts.filter((p) => p.text !== undefined).map((p) => p.text).join('|'), '前|Hello後');
});

// ---------------------------------------------------------------- 2. 今までと同じ値・inputHash の例
// 区切りを入れる前の renderText（そのまま写したもの）
const OLD_READING = /\{([^{}|]+)\|([^{}]+)\}/g;
const OLD_BOUND = /\{(cue|mark:[^{}]*)\}/g;
function oldRender(raw) {
  raw = String(raw).replace(/\{note:([^{}]*)\}/g, '').replace(/\{face:([^{}]*)\}/g, '');
  const display = raw.replace(OLD_BOUND, '').replace(OLD_READING, '$1').replace(/\s{2,}/g, ' ').trim();
  const pieces = raw.split(/\{(cue|mark:[^{}]*)\}/);
  const parts = [];
  pieces.forEach((p, j) => { if (!(j % 2)) parts.push(p.replace(OLD_READING, '$2').trim()); });
  return { display, ttsParts: parts };
}
await ok('区切りのない台本は今までと同じ表示・ttsParts・canonical（examples の台本のすべての発言）', () => {
  let turns = 0;
  const files = fs.readdirSync(path.join(ROOT, 'examples'), { recursive: true }).filter((f) => String(f).endsWith('narration.md'));
  assert.ok(files.length > 0);
  for (const f of files) {
    for (const s of parseNarration(fs.readFileSync(path.join(ROOT, 'examples', f), 'utf8'))) {
      for (const t of s.turns) {
        if (/\{lang:/.test(t.raw)) continue;
        const o = oldRender(t.raw);
        assert.equal(t.display, o.display, `${f} ${s.slideKey}:${s.stepKey}`);
        assert.deepEqual(t.ttsParts, o.ttsParts);
        assert.equal(t.ttsSegments, undefined);
        assert.equal(t.displaySegments, undefined);
        turns++;
      }
      assert.equal(JSON.parse(inputCanonical(s)).every((c) => c.length === 3), true);
    }
  }
  assert.ok(turns > 50, `turns: ${turns}`);
});
await ok('仕様の写しの fixtures/input-hash：区切りのある例も canonical と inputHash が一致する', () => {
  const dir = path.join(ROOT, ...FORMAT.VENDOR_DIR.split('/'), 'fixtures', 'input-hash');
  const expected = JSON.parse(fs.readFileSync(path.join(dir, 'expected.json'), 'utf8'));
  const segs = parseNarration(fs.readFileSync(path.join(dir, 'narration.md'), 'utf8'));
  let spans = 0;
  for (const s of segs) {
    const e = expected[`${s.slideKey}:${s.stepKey}`];
    assert.equal(inputCanonical(s), e.canonical);
    assert.equal(crypto.createHash('sha256').update(inputCanonical(s), 'utf8').digest('hex'), e.inputHash);
    if (s.turns.some((t) => t.ttsSegments)) spans++;
  }
  assert.equal(spans, 3);
});

// ---------------------------------------------------------------- 3. deck-narration と読める層
await ok('deck-narration：区切りのある発言だけ ttsSegments（台本の言語の文は lang なし）', () => {
  const segs = parseNarration('## A {#s-aaaaaa}\n[0] Expert: 例文です。{lang:en|She is happy.}\nNovice: 次へ。\n');
  const m = narrationMap(segs);
  const [a, b] = m['s-aaaaaa']['0'];
  assert.deepEqual(a, { role: 'expert', text: '例文です。She is happy.', textSegments: [{ text: '例文です。' }, { lang: 'en', text: 'She is happy.' }], ttsParts: ['例文です。She is happy.'], ttsSegments: [[{ text: '例文です。' }, { lang: 'en', text: 'She is happy.' }]] });
  assert.deepEqual(b, { role: 'novice', text: '次へ。', ttsParts: ['次へ。'] });
  // 字の絞り込み（withTts=false）には入らない
  assert.deepEqual(narrationMap(segs, false, false)['s-aaaaaa']['0'][0], { role: 'expert', text: '例文です。She is happy.' });
});
await ok('読める層：区切りは <span lang>、区切りのない発言は今までと同じ', () => {
  const [s] = parseNarration('## A {#s-aaaaaa}\n[0] 例文 {lang:en|a < b}  です。\n[1] ふつうの文 & 記号。\n');
  assert.equal(PF.readableStep(s), '<div data-step-key="s-aaaaaa:0"><p data-role="expert">例文 <span lang="en">a &lt; b</span> です。</p></div>');
  const s1 = parseNarration('## A {#s-aaaaaa}\n[1] ふつうの文 & 記号。\n')[0];
  assert.equal(PF.readableStep(s1), '<div data-step-key="s-aaaaaa:1"><p data-role="expert">ふつうの文 &amp; 記号。</p></div>');
});

// ---------------------------------------------------------------- 4. 品質チェック
await ok('isLangTag：BCP 47 の形（大文字・小文字は問わない）', () => {
  for (const t of ['en', 'EN', 'en-US', 'zh-Hant-TW', 'sr-Latn', 'es-419', 'de-CH-1996', 'x-private', 'i-klingon', 'en-a-bbb-x-a-ccc']) assert.ok(isLangTag(t), t);
  for (const t of ['', 'e', 'english!', 'en_US', 'en-', '-en', 'toolongtag', 'en-US-', '日本語']) assert.ok(!isLangTag(t), t);
  // 同じ variant・同じ singleton が 2 度（RFC 5646 §2.2.5・§2.2.6。大文字・小文字は同じ）。私用（x-）の中は問わない
  for (const t of ['de-CH-1901-1901', 'sl-rozaj-ROZAJ', 'en-a-bbb-a-ccc', 'en-A-bbb-a-ccc']) assert.ok(!isLangTag(t), t);
  for (const t of ['de-CH-1901-1996', 'sl-rozaj-biske-1994', 'en-a-bbb-b-ccc', 'en-x-a-a', 'en-a-12345-x-12345-12345', 'sgn-be-fr']) assert.ok(isLangTag(t), t);
});
await ok('langSpanProblems：tag・empty・brace と、台本と同じ言語（same）', () => {
  const kinds = (raw, lang = null) => langSpanProblems(raw, lang).map((p) => p.kind);
  assert.deepEqual(kinds('{lang:en_US|Hi}'), ['tag']);
  assert.deepEqual(kinds('{lang:|Hi}'), ['tag']);
  assert.deepEqual(kinds('{lang:en|}'), ['empty']);
  assert.deepEqual(kinds('{lang:en|a {b} c}'), ['brace']);
  assert.deepEqual(kinds('{lang:en|abc'), ['brace']);
  assert.deepEqual(kinds('{lang:en}'), ['brace']);
  assert.deepEqual(kinds('{lang:en|Hi}}'), ['brace']);
  assert.deepEqual(kinds('{lang:en|Hi} {lang:fr|Salut}'), []);
  assert.deepEqual(kinds('{lang:ja-JP|こんにちは} {lang:en|Hi}', 'ja'), ['same']);
  assert.deepEqual(kinds('{note:見る}{lang:en|x}{face:happy}'), []);
});
const DECK = `<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>t</title></head><body><div id="stage">
<section class="slide" id="s-aaaaaa"><h2>A</h2><div class="body"><p>本文</p></div></section></div></body></html>`;
await ok('編集アプリの経路（sourceFindings）：narrLangSpan はエラー、narrLangSpanSame は情報', () => {
  const narr = '## A {#s-aaaaaa}\n[0] これは文です。{lang:en|}{lang:english!|x}{lang:ja|日本語}\n';
  const f = sourceFindings({ deck: DECK, narration: narr }).filter((x) => x.code.startsWith('narrLangSpan'));
  assert.deepEqual(f.map((x) => [x.sev, x.code, x.a.why || null, x.step]), [
    ['error', 'narrLangSpan', 'empty', '0'], ['error', 'narrLangSpan', 'tag', '0'], ['info', 'narrLangSpanSame', null, '0']]);
  assert.equal(f[2].a.lang, 'ja');
  assert.deepEqual(sourceFindings({ deck: DECK, narration: '## A {#s-aaaaaa}\n[0] 例文：{lang:en|She is happy.}\n' }).filter((x) => x.code.startsWith('narrLangSpan')), []);
});
await ok('指摘の言葉（日本語・英語）と、編集アプリにも出る code・規格の族', () => {
  for (const code of ['narrLangSpan', 'narrLangSpanSame']) {
    assert.ok(MESSAGES[code] && IN_EDITOR.includes(code), code);
    assert.ok(RULES.some((r) => r.codes.includes(code)), code);
  }
  const a = { t: '{lang:en_US|Hi}', line: 3, tag: 'en_US' };
  for (const why of ['tag', 'empty', 'brace']) for (const lang of ['ja', 'en']) {
    const m = message(lang, 'narrLangSpan', { ...a, why });
    assert.ok(m.includes('{lang:en_US|Hi}') && m.includes('3'), m);
  }
  assert.match(message('ja', 'narrLangSpan', { ...a, why: 'tag' }), /BCP 47/);
  assert.match(message('en', 'narrLangSpan', { ...a, why: 'brace' }), /\{ or \}/);
  assert.match(message('en', 'narrLangSpanSame', { t: '{lang:ja|x}', line: 1, tag: 'ja', lang: 'ja' }), /own language/);
  // コマンド版（kit/check.mjs）も同じ関数・code・値の形で出す
  const cli = fs.readFileSync(path.join(ROOT, 'kit/check.mjs'), 'utf8');
  assert.ok(cli.includes("langSpanProblems(t.raw, NL.lang)") && cli.includes("'narrLangSpanSame' : 'narrLangSpan'"));
});
await ok('読みの検査は区切りを読みとみなさない（R-reading・readingGap）。式の検査は中の文で見る', () => {
  assert.deepEqual(readingProblems('{lang:en|My brother plays tennis.}'), []);
  const segs = parseNarration('## A {#s-aaaaaa}\n[0] {lang:en|Sunday}\n[1] Sunday\n');
  assert.deepEqual(readingGaps(segs), []);
  assert.equal(formulaText('前{lang:en|a b}後'), '前a b後');
});

// ---------------------------------------------------------------- 5. 読み上げで聞く（端末の声）
const fakeVoices = (list) => list.map(([name, lang]) => ({ name, lang, localService: true }));
function fakeSynth(voices) {
  const spoken = [];
  return { spoken, synth: { getVoices: () => voices, speak: (u) => spoken.push(u), cancel: () => {} }, Utterance: function (t) { this.text = t; } };
}
await ok('spokenTurns：区切りのある発言は segs。読み辞書と前処理は台本の言語の文だけ', () => {
  const yomi = (t) => ({ text: t.replace(/Sunday/g, 'サンデー').replace(/閾値/g, 'しきいち') });
  const parsed = one('閾値は{lang:en|Sunday}です。').turns;
  const a = spokenTurns(parsed, { lang: 'ja', applyYomi: yomi });
  assert.deepEqual(a, [{ role: 'expert', text: 'しきいちはSundayです。', segs: [{ lang: '', text: 'しきいちは' }, { lang: 'en', text: 'Sunday' }, { lang: '', text: 'です。' }] }]);
  // deck-narration の形（lang のない文）と、書いたままの発言も同じ
  const dn = narrationMap(parseNarration('## A {#s-aaaaaa}\n[0] 閾値は{lang:en|Sunday}です。\n'))['s-aaaaaa']['0'];
  assert.deepEqual(spokenTurns(dn, { lang: 'ja', applyYomi: yomi }), a);
  assert.deepEqual(spokenTurns([{ role: 'expert', raw: '閾値は{lang:en|Sunday}です。' }], { lang: 'ja', applyYomi: yomi }), a);
  assert.deepEqual(spokenTurns('閾値は{lang:en|Sunday}です。', { lang: 'ja', applyYomi: yomi }), a);
  // 区切りのない発言は今までと同じ（segs なし）
  assert.deepEqual(spokenTurns(one('閾値です。').turns, { lang: 'ja', applyYomi: yomi }), [{ role: 'expert', text: 'しきいちです。' }]);
});
await ok('createReader：区切りはその言語の端末の中の声で、なければ台本の声で。同じ声の続きは 1 つの発話', () => {
  const turns = spokenTurns(one('例文です。{lang:en|She is happy.}{lang:fr|Elle est heureuse.}次です。').turns, { lang: 'ja' });
  const f = fakeSynth(fakeVoices([['Kyoko', 'ja-JP'], ['Samantha', 'en-US']]));
  const r = createReader({ synth: f.synth, Utterance: f.Utterance }).speak(turns, 'ja');
  assert.ok(r.ok);
  // fr の声はない → 台本の声（Kyoko）で、続く日本語の文とつなぐ
  assert.deepEqual(f.spoken.map((u) => [u.voice.name, u.text, u.lang]), [
    ['Kyoko', '例文です。', 'ja-JP'], ['Samantha', 'She is happy.', 'en-US'], ['Kyoko', 'Elle est heureuse.次です。', 'ja-JP']]);
  assert.equal(typeof f.spoken[2].onend, 'function');
  // ネットワークの声（localService が true でない）は区切りにも使わない
  const g = fakeSynth([...fakeVoices([['Kyoko', 'ja-JP']]), { name: 'Google US English', lang: 'en-US', localService: false }]);
  createReader({ synth: g.synth, Utterance: g.Utterance }).speak(turns, 'ja');
  assert.deepEqual(g.spoken.map((u) => u.voice.name), ['Kyoko']);
  // 区切りのない発言は今までどおり発言ごとに 1 つ
  const h = fakeSynth(fakeVoices([['Kyoko', 'ja-JP'], ['Samantha', 'en-US']]));
  createReader({ synth: h.synth, Utterance: h.Utterance }).speak(spokenTurns(parseNarration('## A\n[0] Expert: 一つ目。\nNovice: 二つ目。\n')[0].turns, { lang: 'ja' }), 'ja');
  assert.deepEqual(h.spoken.map((u) => u.text), ['一つ目。', '二つ目。']);
});

// ---------------------------------------------------------------- 6. 音声の digest と recipe.voices
await ok('segDigest：区切りのない段階は voice.voices があっても同じ。区切りのある段階はその言語の声だけで変わる', async () => {
  const voice = { engine: 'irodori', expert: 'bob.wav', novice: 'alice.wav' };
  const withVoices = { ...voice, voices: { en: { expert: 'bob_en.wav' }, fr: { expert: 'bob_fr.wav' } } };
  const plain = one('ふつうの文です。');
  const oldDigest = crypto.createHash('sha256').update(JSON.stringify({ turns: plain.turns.map((t) => [t.role, t.ttsParts]), voice })).digest('hex').slice(0, 12);
  assert.equal(segDigest(plain, voice), oldDigest);
  assert.equal(segDigest(plain, withVoices), oldDigest);
  assert.equal(await segDigestWeb(plain, withVoices), oldDigest);
  const span = one('例文です。{lang:en|She is happy.}');
  assert.deepEqual(spanLangs(span), ['en']);
  assert.deepEqual(JSON.parse(segDigestInput(span, withVoices)).voice.voices, { en: { expert: 'bob_en.wav' } });
  assert.notEqual(segDigest(span, withVoices), segDigest(span, voice));
  assert.equal(segDigest(span, withVoices), segDigest(span, { ...voice, voices: { en: { expert: 'bob_en.wav' } } }), 'voices of other languages do not count');
  assert.equal(await segDigestWeb(span, withVoices), segDigest(span, withVoices));
});
await ok('index.audio の recipe.voices：言語タグ → voice と同じ形', () => {
  const rec = (voices) => ({ file: 'audio/a.mp3', dur: 1, cues: [], kind: 'tts', inputHash: null, recipe: { engine: 'e', model: 'm', voice: { expert: 'bob' }, processing: 'p', ...(voices ? { voices } : {}) } });
  const errs = (r) => PF.validateIndex({ audio: { 's-aaaaaa:0': r } }).filter((e) => e.startsWith('audio['));
  assert.deepEqual(errs(rec({ en: { expert: 'bob_en', novice: 'alice_en' } })), []);
  assert.deepEqual(errs(rec(null)), []);
  assert.equal(errs(rec({ 'en us': { expert: 'bob_en' } })).length, 1);
  assert.equal(errs(rec({ en: { teacher: 'bob_en' } })).length, 1);
  assert.equal(errs(rec({ en: { expert: 'voices/bob_en.wav' } })).length, 1);
  assert.equal(errs(rec({ en: 'bob_en' })).length, 1);
});

console.log(`lang-span: ${n} ok`);
