// 名前の付いた話者の声：端末の読み上げ（kit/core/read-aloud.mjs）、voice.json のパスを伏せる・参照音声を見つける、TTS のコマンド（--dry-run）
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
//   node tools/test-speakers-voice.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { speakerVoices, createReader } from '../kit/core/read-aloud.mjs';
import { redactVoiceJson } from '../kit/core/portable.mjs';
import { referenceVoices } from '../kit/core/ref-voice.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'test-speakers-voice-')));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
let n = 0;
const ok = (name, f) => { f(); n++; console.log(`  ok ${name}`); };

const V = (name) => ({ name, lang: 'ja-JP', localService: true });
const PEOPLE = [{ id: 'okawa', role: 'expert' }, { id: 'yu', role: 'novice' }, { id: 'min', role: 'novice' }, { id: 'lee', role: 'facilitator' }];
ok('端末の声：話者ごとに別の声。足りなければ役の側の声', () => {
  const names = (vs) => [...speakerVoices(vs, 'ja', PEOPLE)].map(([k, v]) => [k, v.name]);
  assert.deepEqual(names([V('A'), V('B'), V('C'), V('D')]), [['okawa', 'A'], ['yu', 'B'], ['min', 'C'], ['lee', 'D']]);
  assert.deepEqual(names([V('A'), V('B')]), [['okawa', 'A'], ['yu', 'B'], ['min', 'B'], ['lee', 'A']]);
  assert.deepEqual(names([V('A')]).map((x) => x[1]), ['A', 'A', 'A', 'A']);
  assert.equal(speakerVoices([], 'ja', PEOPLE).size, 0);
});
ok('端末の声：読むときに話者の声を使い、宣言のない peer は novice の声', () => {
  const said = [];
  const r = createReader({ synth: { getVoices: () => [V('A'), V('B'), V('C')], speak: (u) => said.push([u.voice.name, u.text]), cancel() {} }, Utterance: function (t) { this.text = t; } });
  r.speak([{ role: 'expert', speaker: 'okawa', text: '一' }, { role: 'novice', speaker: 'min', text: '二' }, { role: 'peer', text: '三' }, { role: 'novice', speaker: 'zz', text: '四' }], 'ja', { speakers: PEOPLE });
  assert.deepEqual(said, [['A', '一'], ['C', '二'], ['B', '三'], ['B', '四']]);
});
ok('voice.json の speakers・voices の中のパスを伏せる', () => {
  const r = redactVoiceJson(JSON.stringify({ expert: 'bob', speakers: { okawa: '/srv/x/okawa.wav', yu: 'alice', min: '~/声.wav' }, voices: { en: { okawa: 'C:\\v\\o_en.wav' } } }));
  assert.deepEqual(JSON.parse(r.text), { expert: 'bob', speakers: { okawa: 'okawa', yu: 'alice' }, voices: { en: { okawa: 'o_en' } } });
  assert.deepEqual(r.redacted, ['speakers.okawa', 'speakers.min', 'voices.en.okawa']);
  const same = '{"speakers":{"yu":"alice"}}';
  assert.equal(redactVoiceJson(same).text, same);
});
ok('作業フォルダの中にある話者の参照音声を見つける（教材に入れない）', () => {
  const d = path.join(work, 'ref'); fs.mkdirSync(d);
  fs.writeFileSync(path.join(d, 'me.wav'), 'x'); fs.writeFileSync(path.join(d, 'voice.json'), '{"speakers":{"okawa":"./me.wav"}}');
  const env = { path, exists: fs.existsSync, within: (p, r) => p === r || p.startsWith(r + path.sep), readText: (p) => fs.readFileSync(p, 'utf8') };
  assert.deepEqual(referenceVoices(env, d).map((x) => x.rel), ['me.wav']);
});

// ---- TTS のコマンド
const deck = path.join(work, 'deck'); fs.mkdirSync(deck);
const write = (f, t) => fs.writeFileSync(path.join(deck, f), t);
write('deck.html', '<!doctype html><html lang="ja"><head><meta charset="utf-8"><title>T</title></head><body><div id="stage"><section class="slide static noconcl" id="s-aaaaaa"><h2>A</h2></section></div></body></html>');
write('narration.md', '@speaker okawa expert 大川\n@speaker yu novice ユウ\n@speaker min novice ミン\n\n## A {#s-aaaaaa}\n[0] 大川: 一。\n    ユウ: {lang:en|Hello.}\n    Peer: 三。\n[1] ミン: 四。\n    Expert: 五。\n[2] Expert: 六。\n');
const venv = process.env.UV_PROJECT_ENVIRONMENT || path.join(work, 'venv');
const uv = spawnSync('uv', ['run', '--quiet', '--frozen', '--project', path.join(ROOT, 'tts'), 'python', '-c', 'import requests, yaml'], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, UV_PROJECT_ENVIRONMENT: venv } });
if (uv.error || uv.status !== 0) console.log('     (skipped the TTS command: uv or its Python packages are not available)');
else {
  fs.writeFileSync(path.join(work, 'tts.json'), '{"engines":{}}');
  const tts = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'bin/egatari.mjs'), 'tts', deck, '--dry-run', ...a], { cwd: ROOT, encoding: 'utf8', env: { ...process.env, IRODORI_REF_DIR: '', EGATARI_TTS_CONFIG: path.join(work, 'tts.json'), UV_PROJECT_ENVIRONMENT: venv } });
  const run = (...a) => { const r = tts(...a); assert.equal(r.status, 0, r.stdout + r.stderr); return [r.stdout, JSON.parse(fs.readFileSync(path.join(deck, 'audio/manifest.json'), 'utf8')).segments]; };
  ok('TTS：声の指定がなければ役の声で読み、同じ声になる話者を知らせる', () => {
    const [out, m] = run();
    assert.deepEqual(m['s-aaaaaa:0'].recipe.speakers, { okawa: 'bob', peer: 'alice', yu: 'alice' });
    assert.deepEqual(m['s-aaaaaa:0'].recipe.voice, {});
    assert.deepEqual(m['s-aaaaaa:0'].recipe.speakerVoices, { en: { okawa: 'bob_en', yu: 'alice_en', peer: 'alice_en' } });
    assert.deepEqual([m['s-aaaaaa:1'].recipe.voice, m['s-aaaaaa:1'].recipe.speakers], [{ expert: 'bob' }, { min: 'alice' }]);
    assert.deepEqual([m['s-aaaaaa:2'].recipe.voice, 'speakers' in m['s-aaaaaa:2'].recipe], [{ expert: 'bob', novice: 'alice' }, false]);
    assert.match(out, /⚠ .*ミン.*同じ声/);
  });
  ok('TTS：voice.json の speakers と --voices。声を変えた人のいる段階だけが作り直しになる', () => {
    const [, a] = run();
    write('voice.json', '{"speakers":{"min":"bob"}}');
    const [, b] = run();
    assert.deepEqual(['0', '1', '2'].map((k) => a['s-aaaaaa:' + k].digest === b['s-aaaaaa:' + k].digest), [true, false, true]);
    assert.deepEqual(b['s-aaaaaa:1'].recipe.speakers, { min: 'bob' });
    const [, c] = run('--voices', 'min=alice');
    assert.equal(c['s-aaaaaa:1'].digest, a['s-aaaaaa:1'].digest);
  });
  ok('TTS：いない話者・正しくない指定は止める', () => {
    assert.match(tts('--voices', 'zz=bob').stderr, /zz/);
    write('voice.json', '{"speakers":{"expert":"bob"}}');
    assert.match(tts().stderr, /speakers\.expert/);
  });
}
console.log(`speakers-voice: ${n} ok`);
