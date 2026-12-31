// 名前の付いた話者をファイルに書く（書き出し）・その場で直す（段 A の編集）・読み直す検査。ブラウザは使わない
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
//   node tools/test-speakers-file.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as PF from '../kit/core/portable.mjs';
import { tierA } from '../kit/core/tier-a.mjs';
import { build, buildPortable } from '../kit/build.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'test-speakers-file-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
const enc = new TextEncoder(), dec = new TextDecoder();
let n = 0;
const ok = async (name, f) => { await f(); n++; console.log(`  ok ${name}`); };
const block = (html, id) => JSON.parse(html.match(new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`))[1]);
const DECL = '@speaker okawa expert 大川\n@speaker yu novice ユウ\n@speaker min novice ミン\n\n';
const dir = path.join(work, 'deck');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), dir, { recursive: true, filter: (s) => !/[\\/](?:out|video|audio)([\\/]|$)/.test(path.relative(path.join(ROOT, 'examples'), s)) });
const plainNarr = fs.readFileSync(path.join(dir, 'narration.md'), 'utf8');
const put = (t) => fs.writeFileSync(path.join(dir, 'narration.md'), t);
const export1 = async () => (await buildPortable(path.join(dir, 'deck.html'))).html;

const before = await export1();   // 話者のないファイル（スライドの id もここで付く）
const base = fs.readFileSync(path.join(dir, 'narration.md'), 'utf8');
const first = base.match(/^\[0\][^\n]*\n/m)[0];
const TALK = '[0] 大川: 始めます。\n    大川: 二つ目です。\n    ユウ: {lang:EN|Hello} です。\n    Expert: 名前なし。\n';
const withTalk = DECL + base.replace(first, TALK);
const edit = (r, narr) => { const m = new Map(Object.entries(r.files)); m.set('narration.md', enc.encode(narr)); return m; };
const NAMES = [{ id: 'okawa', name: '大川', role: 'expert' }, { id: 'yu', name: 'ユウ', role: 'novice' }, { id: 'min', name: 'ミン', role: 'novice' }];
const checkFile = async (html) => {
  const r = await PF.readPortable(html);
  assert.equal(r.sourceMatches, true);
  assert.deepEqual(structuredClone(r.index.metadata.speakers), NAMES);
  assert.deepEqual(block(html, 'deck-meta').speakers, NAMES);
  assert.ok(r.index.requires.includes('speakers-v1'));
  assert.deepEqual(PF.layerDifferences(r.index, block(html, 'deck-meta')), []);
  const t = Object.values(block(html, 'deck-narration'))[0]['0'];
  assert.deepEqual(t.map((x) => [x.role, x.speaker ?? null]), [['expert', 'okawa'], ['expert', 'okawa'], ['novice', 'yu'], ['expert', null]]);
  assert.deepEqual(t[2].textSegments, [{ lang: 'en', text: 'Hello' }, { text: ' です。' }]);
  assert.equal(t[2].textSegments.map((x) => x.text).join(''), t[2].text);
  assert.equal('speakerName' in t[0], false);
  assert.ok(html.includes('<p data-speaker-name="okawa">大川</p><p data-role="expert" data-speaker="okawa">始めます。</p><p data-role="expert" data-speaker="okawa">二つ目です。</p>'
    + '<p data-speaker-name="yu">ユウ</p><p data-role="novice" data-speaker="yu"><span lang="en">Hello</span> です。</p><p data-role="expert">名前なし。</p>'));
  return r;
};

await ok('話者のないファイルには、印も項目も書かない', () => {
  assert.equal(/speakers-v1|data-speaker/.test(before.replace(/<script(?![^>]*json)[\s\S]*?<\/script>/g, '')), false);
  assert.equal('speakers' in block(before, 'deck-meta'), false);
});
let html;
await ok('書き出し：requires・metadata・deck-meta・台本の JSON・読める層', async () => { put(withTalk); html = await export1(); await checkFile(html); });
await ok('作業フォルダのビルドの deck-meta にも話者を写す', () => assert.deepEqual(block(build(path.join(dir, 'deck.html')).html, 'deck-meta').speakers, NAMES));
await ok('再生専用のファイルにも名前が残る', () => assert.deepEqual(block(PF.playOnly(html), 'deck-meta').speakers, NAMES));
await ok('段 A：話者を足すと、書き出したファイルと同じ項目になる', async () => {
  const r = await PF.readPortable(before);
  const a = await tierA(before, edit(r, withTalk));
  assert.equal(a.ok, true, a.reason);
  await checkFile(a.html);
});
await ok('段 A：名前だけを直すと、読める層の名前と一覧が替わり、台本の JSON は替わらない', async () => {
  const r = await PF.readPortable(html);
  const a = await tierA(html, edit(r, withTalk.replaceAll('ユウ', '優子')));
  assert.equal(a.ok, true, a.reason);
  assert.equal((await PF.readPortable(a.html)).index.metadata.speakers[1].name, '優子');
  assert.ok(a.html.includes('<p data-speaker-name="yu">優子</p>') && !a.html.includes('<p data-speaker-name="yu">ユウ</p>'));
  assert.deepEqual(block(a.html, 'deck-narration'), block(html, 'deck-narration'));
});
await ok('段 A：話者をなくすと、印と一覧も消える', async () => {
  const r = await PF.readPortable(html);
  const a = await tierA(html, edit(r, base));
  assert.equal(a.ok, true, a.reason);
  const x = await PF.readPortable(a.html);
  assert.equal(x.index.requires.includes('speakers-v1'), false);
  assert.equal('speakers' in x.index.metadata || 'speakers' in block(a.html, 'deck-meta'), false);
  assert.equal(dec.decode(x.files['narration.md']), base);
});
await ok('宣言のない Peer だけのファイル：印はあり、一覧はない', async () => {
  const r = await PF.readPortable(before);
  const a = await tierA(before, edit(r, base.replace(first, '[0] 話す。\n    Peer: はい。\n')));
  assert.equal(a.ok, true, a.reason);
  const x = (await PF.readPortable(a.html)).index;
  assert.deepEqual([x.requires.includes('speakers-v1'), 'speakers' in x.metadata], [true, false]);
});
await ok('宣言の誤り：書き出しも段 A も断る', async () => {
  const bad = withTalk.replace('yu novice', 'yu student');
  const a = await tierA(html, edit(await PF.readPortable(html), bad));
  assert.deepEqual([a.ok, a.code], [false, 'speakers']);
  put(bad);
  await assert.rejects(export1(), (e) => e.code === 'speakers');
});
await ok('仕様の見本：recipe.speakers の形、正しくない話者の一覧', () => {
  const ix = PF.validateIndex;
  const index = JSON.parse(html.match(/<script[^>]*data-sha256[^>]*>([\s\S]*?)<\/script>/)[1]);
  const errs = (f) => { const c = structuredClone(index); f(c); return ix(c).filter((x) => /speaker/i.test(x)).length; };
  const rec = (o) => (c) => { c.audio = { 'a:0': { file: 'x', dur: 1, cues: [], kind: 'tts', recipe: { engine: 'e', model: 'm', processing: 'p', voice: {}, ...o } } }; };
  assert.equal(errs(() => {}), 0);
  assert.equal(errs(rec({ speakers: { yu: 'alice', peer: 'bob' }, speakerVoices: { en: { yu: 'alice_en' } } })), 0);
  assert.equal(errs(rec({ speakers: { expert: 'bob' } })), 1);
  assert.equal(errs(rec({ speakers: { yu: '/Users/x/a.wav' } })), 1);
  assert.equal(errs((c) => { c.metadata.speakers[0].name = 'a:b'; }), 1);
  assert.equal(errs((c) => { c.metadata.speakers[1].id = 'okawa'; }), 1);
});
assert.ok(plainNarr.length);
console.log(`speakers-file: ${n} ok`);
