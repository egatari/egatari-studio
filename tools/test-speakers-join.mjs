// 名前の付いた話者：ファイルをつなぐ（kit/core/join.mjs。format spec 1.2 §8.2 Joining documents）と、名前を変える（renameSpeaker）
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
//   node tools/test-speakers-join.mjs
import assert from 'node:assert/strict';
import { joinFolders, JoinError } from '../kit/core/join.mjs';
import { renameSpeaker, editSpeakers, parseNarration } from '../kit/core/narration-core.mjs';
import { inputHash } from '../kit/core/portable.mjs';

let n = 0;
const ok = async (name, f) => { await f(); n++; console.log(`  ok ${name}`); };
const TE = new TextEncoder(), TD = new TextDecoder();
const step = (t, key) => parseNarration(t).find((s) => `${s.slideKey}:${s.stepKey}` === key);
let k = 0;
function part(slide, narr, { audio = null, voice = null } = {}) {
  const docId = `7d1e2f30-4a5b-4c6d-8e9f-${String(++k).padStart(12, '0')}`;
  const files = { 'deck.html': `<!doctype html><html lang="ja"><head><title>T</title></head><body><div id="stage"><section class="slide static noconcl" id="${slide}"><h2>A</h2></section></div></body></html>`, 'narration.md': narr };
  if (audio) files['audio/manifest.json'] = JSON.stringify({ segments: audio });
  if (voice) files['voice.json'] = JSON.stringify(voice);
  return { name: slide + '.ega.html', files: Object.fromEntries(Object.entries(files).map(([r, t]) => [r, TE.encode(t)])), index: { docId, sourceSha256: '0'.repeat(64) } };
}
const join = async (parts, o) => { const r = await joinFolders(parts, o); const t = (f) => (r.files[f] ? TD.decode(r.files[f]) : null); return { ...r, narr: t('narration.md'), audio: JSON.parse(t('audio/manifest.json') || '{"segments":{}}').segments, voice: JSON.parse(t('voice.json') || 'null') }; };
const rec = (hash, speakers) => ({ file: 'x.mp3', dur: 1, cues: [], kind: 'tts', inputHash: hash, recipe: { engine: 'e', model: 'm', voice: {}, speakers, speakerVoices: { en: speakers }, processing: 'p' } });
const A = '@speaker okawa expert 大川\n@speaker yu novice ユウ\n\n## A {#s-aaaaaa}\n[0] 大川: 一。\n    ユウ: 二。\n';

await ok('名前と役が同じなら 1 人に（id が違っても先の id）。古くない音声は古くならず、recipe の id も替わる', async () => {
  const B = '@speaker teacher expert 大川\n\n## B {#s-bbbbbb}\n[0] 大川: 三。\n';
  const r = await join([part('s-aaaaaa', A), part('s-bbbbbb', B, { audio: { 's-bbbbbb:0': rec(await inputHash(step(B, 's-bbbbbb:0')), { teacher: 'bob' }) } })]);
  assert.equal(r.narr, A + '\n## B {#s-bbbbbb}\n[0] 大川: 三。\n');
  assert.equal(r.audio['s-bbbbbb:0'].inputHash, await inputHash(step(r.narr, 's-bbbbbb:0')));
  assert.notEqual(r.audio['s-bbbbbb:0'].inputHash, await inputHash(step(B, 's-bbbbbb:0')));
  assert.deepEqual([r.audio['s-bbbbbb:0'].recipe.speakers, r.audio['s-bbbbbb:0'].recipe.speakerVoices], [{ okawa: 'bob' }, { en: { okawa: 'bob' } }]);
  assert.deepEqual(r.notes, []);
});
await ok('id だけが重なる別の人：新しい id。声（voice.json の speakers）も持ち込む', async () => {
  const B = '@speaker yu novice ミン\n@speaker yu-2 peer リー\n\n## B {#s-bbbbbb}\n[0] ミン: 三。\n    リー: 四。\n';
  const r = await join([part('s-aaaaaa', A, { voice: { expert: 'bob', speakers: { yu: 'alice' } } }), part('s-bbbbbb', B, { voice: { speakers: { yu: 'carol', 'yu-2': 'dave' } }, audio: { 's-bbbbbb:0': rec(await inputHash(step(B, 's-bbbbbb:0')), { yu: 'carol', 'yu-2': 'dave' }) } })]);
  assert.ok(r.narr.startsWith('@speaker okawa expert 大川\n@speaker yu novice ユウ\n@speaker yu-3 novice ミン\n@speaker yu-2 peer リー\n\n## A'));
  assert.deepEqual(r.voice, { expert: 'bob', speakers: { yu: 'alice', 'yu-3': 'carol', 'yu-2': 'dave' } });
  assert.deepEqual(r.audio['s-bbbbbb:0'].recipe.speakers, { 'yu-3': 'carol', 'yu-2': 'dave' });
  assert.equal(r.audio['s-bbbbbb:0'].inputHash, await inputHash(step(r.narr, 's-bbbbbb:0')));
});
await ok('言語ごとの声（voice.json の voices.<言語>.<id>）も、替わった id で持ち込む。先頭の、全員に 1 つの声は変えない', async () => {
  const B = '@speaker yu novice ミン\n\n## B {#s-bbbbbb}\n[0] ミン: 三。\n';
  const r = await join([part('s-aaaaaa', A, { voice: { voices: { en: { okawa: 'bob_en' }, fr: 'bob' } } }), part('s-bbbbbb', B, { voice: { voices: { en: { yu: 'carol_en', expert: 'x' }, fr: { yu: 'carol' }, zh: { yu: 'dave' } } } })]);
  assert.deepEqual(r.voice, { voices: { en: { okawa: 'bob_en', 'yu-2': 'carol_en' }, fr: 'bob', zh: { 'yu-2': 'dave' } } });
});
await ok('古い音声は古いまま（付け直した id でたまたま合うものも）。記録の id も変えない', async () => {
  const B = '@speaker teacher expert 大川\n\n## B {#s-bbbbbb}\n[0] 大川: 三。\n[1] 大川: 四。\n';
  const was = B.replace('teacher', 'okawa');   // 前は id が okawa だったときの音声
  const r = await join([part('s-aaaaaa', A), part('s-bbbbbb', B, { audio: { 's-bbbbbb:0': rec('0'.repeat(64), { teacher: 'bob' }), 's-bbbbbb:1': rec(await inputHash(step(was, 's-bbbbbb:1')), { okawa: 'bob' }) } })]);
  assert.equal(r.audio['s-bbbbbb:0'].inputHash, '0'.repeat(64));
  assert.deepEqual(r.audio['s-bbbbbb:0'].recipe.speakers, { teacher: 'bob' });
  assert.notEqual(r.audio['s-bbbbbb:1'].inputHash, await inputHash(step(r.narr, 's-bbbbbb:1')));
});
await ok('名前が同じで役が違う：断る。新しい名前を渡せば、宣言と発言の両方が変わり、音声は古くならない', async () => {
  const B = '@speaker sato novice 大川\n\n## B {#s-bbbbbb}\n[0] 大川: 三。\n';
  const parts = async () => [part('s-aaaaaa', A), part('s-bbbbbb', B, { audio: { 's-bbbbbb:0': rec(await inputHash(step(B, 's-bbbbbb:0')), { sato: 'bob' }) } })];
  const code = async (o) => { try { await joinFolders(await parts(), o); return null; } catch (e) { assert.ok(e instanceof JoinError); return [e.code, e.details.index, e.details.id, e.details.why]; } };
  assert.deepEqual(await code(), ['speaker-name', 1, 'sato', null]);
  assert.deepEqual(await code({ speakerNames: { '1:sato': 'a:b' } }), ['speaker-name', 1, 'sato', 'name']);
  const r = await join(await parts(), { speakerNames: { '1:sato': '大川（学生）' } });
  assert.ok(r.narr.includes('@speaker sato novice 大川（学生）') && r.narr.includes('[0] 大川（学生）: 三。'));
  assert.equal(r.audio['s-bbbbbb:0'].inputHash, await inputHash(step(r.narr, 's-bbbbbb:0')));
});
await ok('先頭に宣言がないときは台本の初めに足す。ほかのファイルの話者の名前で始まる本文は知らせる', async () => {
  const r = await join([part('s-bbbbbb', '# 題\n\n## B {#s-bbbbbb}\n[0] 文。\nユウ: これは本文。\n'), part('s-aaaaaa', A)]);
  assert.ok(r.narr.startsWith('@speaker okawa expert 大川\n@speaker yu novice ユウ\n\n# 題\n'));
  assert.deepEqual(r.notes.map((x) => [x.code, x.file, x.n]), [['speaker-text', 's-bbbbbb.ega.html', 1]]);
});
await ok('宣言に誤りのあるファイルは断る', async () => { await assert.rejects(joinFolders([part('s-aaaaaa', A), part('s-bbbbbb', '@speaker x boss X\n\n## B {#s-bbbbbb}\n[0] a\n')]), (e) => e.code === 'speakers'); });
await ok('スライドの id も重なるとき：音声の記録が付いてくる', async () => {
  const B = '@speaker yu novice ミン\n\n## A {#s-aaaaaa}\n[0] ミン: 三。\n';
  const r = await join([part('s-aaaaaa', A), part('s-aaaaaa', B, { audio: { 's-aaaaaa:0': rec(await inputHash(step(B, 's-aaaaaa:0')), { yu: 'bob' }) } })]);
  const [key] = Object.keys(r.audio);
  assert.notEqual(key, 's-aaaaaa:0');
  assert.equal(r.audio[key].inputHash, await inputHash(step(r.narr, key)));
});
await ok('renameSpeaker：宣言とその人の発言だけを変え、ほかの字・改行・hash は変えない', async () => {
  const t = '@speaker yu novice ユウ\r\n\r\n## A {#s-aaaaaa}\r\n[0] ユウ： ユウ: です。\r\n    Expert: ユウさん。\r\n  ユウ : 二。\r\n';
  const r = renameSpeaker(t, 'yu', 'ミン');
  assert.equal(r.text, '@speaker yu novice ミン\r\n\r\n## A {#s-aaaaaa}\r\n[0] ミン： ユウ: です。\r\n    Expert: ユウさん。\r\n  ミン : 二。\r\n');
  assert.equal(await inputHash(step(t, 's-aaaaaa:0')), await inputHash(step(r.text, 's-aaaaaa:0')));
  assert.deepEqual(['zz', 'yu', 'yu'].map((id, i) => renameSpeaker(t, id, ['a', 'Peer', 'a{b'][i]).problem), ['unknown', 'name', 'name']);
  assert.equal(renameSpeaker(A, 'yu', '大川').problem, 'dupName');
  assert.equal(renameSpeaker('@speaker yu novice ユウ\n\n## A {#s-aaaaaa}\n[0] ユウ: 一。\n例: 本文。\n', 'yu', '例').problem, 'text');
});
await ok('キャラクター：話者への割り当てだけが違えば、付け直した id で合わせる（知らせない）', async () => {
  const cast = (speakers) => ({ v: 1, characters: { bob: { name: 'B', colour: 'term', look: { kind: 'face', style: 'round' } } }, speakers });
  const cfg = (p, speakers) => { p.files['egatari.json'] = TE.encode(JSON.stringify({ docId: p.index.docId, extensions: { cast: cast(speakers) } })); return p; };
  const r = await joinFolders([cfg(part('s-aaaaaa', A), { yu: 'bob' }), cfg(part('s-bbbbbb', '@speaker yu novice ミン\n\n## B {#s-bbbbbb}\n[0] ミン: 三。\n'), { yu: 'bob', peer: 'bob' })]);
  assert.deepEqual(JSON.parse(TD.decode(r.files['egatari.json'])).extensions.cast.speakers, { yu: 'bob', 'yu-2': 'bob', peer: 'bob' });
  assert.deepEqual(r.notes, []);
});
await ok('editSpeakers：足す（最後の宣言の次・なければ初め。改行は台本のもの）・消す（発言のある人は断る）', async () => {
  const r = editSpeakers('# 台本\r\n\r\n## A\r\n[0] 大川: 一。\r\n', { op: 'add', name: ' 大川 ', role: 'facilitator' });
  assert.deepEqual(r, { text: '@speaker speaker-1 facilitator 大川\r\n\r\n# 台本\r\n\r\n## A\r\n[0] 大川: 一。\r\n', id: 'speaker-1', n: 1 });
  const q = editSpeakers(A, { op: 'add', name: 'ミン', role: 'peer' });
  assert.ok(q.text.startsWith('@speaker okawa expert 大川\n@speaker yu novice ユウ\n@speaker speaker-1 peer ミン\n\n## A') && q.n === 0);
  assert.equal(editSpeakers(q.text, { op: 'remove', id: 'speaker-1' }).text, A);
  const why = (op) => editSpeakers(A, op).problem;
  assert.deepEqual([why({ op: 'add', name: 'ユウ', role: 'peer' }), why({ op: 'add', name: 'a:b', role: 'peer' }), why({ op: 'add', name: '', role: 'peer' }), why({ op: 'add', name: 'x', role: 'boss' }), why({ op: 'remove', id: 'yu' }), why({ op: 'remove', id: 'zz' }), why({})],
    ['dupName', 'name', 'name', 'role', 'used', 'unknown', 'unknown']);
});
console.log(`speakers-join: ${n} ok`);
