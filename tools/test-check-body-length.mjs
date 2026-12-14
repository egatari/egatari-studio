// 本文の字数（bodyLong）と本文の箱の広さ（bodyAreaMoved）の境目（kit/core/layout-scan.mjs、R-fit）
//   node tools/test-check-body-length.mjs
// 見本（tools/fixtures/check-body-length）：ja（日本語の規則）と en（lang="en"、語数）。kit/check.mjs --json で検査する
// 1. 式は 1 つを 2 字と数え、コードの塊（.code）は数えない：本文 190 字＋読点 2＋式 3 つ（198）は出ず、190 字＋読点 5＋式 6 つ（207）は出る
// 2. 縦組み（layout-tate）も数える。英語は語数で、115 語は出ず 125 語は出る
// 3. ファイルの CSS が本文の箱を上へ広げた枚（.slide.wide .body{top:72px}）は bodyAreaMoved。ふつうの枚はどちらも出ない
// 4. 知らせは行き先（台本・付録の章か本）を言い、字を縮めることを勧めない
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const FIX = path.join(ROOT, 'tools', 'fixtures', 'check-body-length');
const check = (lang, ...a) => {
  const r = spawnSync(process.execPath, ['kit/check.mjs', path.join(FIX, lang, 'deck.html'), '--json', ...a], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  return JSON.parse(r.stdout);
};
let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').slice(0, 8).join('\n     ')); } };
const JA = check('ja'), EN = check('en');
const find = (J, id, code) => J.results.filter((x) => x.id === id && x.code === code);

await t('bodyLong: equations count 2 each and code blocks are not counted (198 under, 207 over the 200 limit)', () => {
  assert.deepEqual(find(JA, 's-under', 'bodyLong'), []);
  const r = find(JA, 's-over', 'bodyLong');
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].sev, r[0].data.n, r[0].data.lim], ['warn', 207, 100]);
});
await t('bodyLong: a vertical (layout-tate) slide is counted too', () => {
  assert.equal(find(JA, 's-tate', 'bodyLong')[0]?.data.n, 210);
});
await t('bodyLong: an English file counts words (115 under, 125 over the 120 limit)', () => {
  assert.deepEqual(find(EN, 's-en-under', 'bodyLong'), []);
  assert.deepEqual(find(EN, 's-en-over', 'bodyLong').map((x) => [x.data.n, x.data.lim, x.data.en]), [[125, 60, true]]);
});
await t('bodyAreaMoved: a class in the file that raises the body box is reported; a plain slide is not', () => {
  assert.deepEqual(find(JA, 's-wide', 'bodyAreaMoved').map((x) => [x.sev, x.data.top, x.data.dTop]), [['warn', 72, 122]]);
  assert.deepEqual(JA.results.filter((x) => x.id === 's-plain' && /^(bodyLong|bodyAreaMoved)$/.test(x.code)), []);
  assert.deepEqual(JA.results.filter((x) => x.id !== 's-wide' && x.code === 'bodyAreaMoved'), []);
});
await t('messages: say where the text goes (script, appendix chapter or book), never to shrink the text', () => {
  for (const r of [find(JA, 's-over', 'bodyLong')[0], find(JA, 's-wide', 'bodyAreaMoved')[0]]) {
    assert.match(r.msg, /台本に、証明や細かい表は付録の章か本に移す/);
    assert.doesNotMatch(r.msg, /縮め|小さく/);
  }
  const en = check('ja', '--lang', 'en');
  assert.match(en.results.find((x) => x.id === 's-over' && x.code === 'bodyLong').msg, /into the script, and proofs or detailed tables into an appendix chapter or the book/);
});
console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
