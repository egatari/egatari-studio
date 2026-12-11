// test-all: unit
// 2 つの層の一致（format spec §3.4。handoff #185 の 2）の試験：索引と deck-meta の両方にある format・version・contracts・generator・docId・
// sourceSha256・player のどれかが違えば、読み手（kit/core/portable.mjs の readPortable）は sourceSha256 の食い違いと同じに扱う
// （知らせて sourceMatches: false）。段 A の編集（kit/core/tier-a.mjs の tierA）は source-mismatch で断る
//   node tools/test-layer-agreement.mjs
// 1. 組んだままのファイル：違いなし、sourceMatches は true、段 A は通る
// 2. deck-meta の 1 項目ずつを変えたファイル：その項目の名前の知らせ、sourceMatches は false、段 A は source-mismatch
// 3. 片方にだけある知らない項目（後のバージョンの足し分、§7.1）は違いにしない。前の草案（player なし）は player を比べない
// ブラウザは使わない（組み立ては Node だけ）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { makeDeck } from './portable-fixtures.mjs';
import { buildPortable } from '../kit/build.mjs';
import { readPortable, scanDocument, htmlSafeJson, layerDifferences, LAYER_KEYS } from '../kit/core/portable.mjs';
import { tierA } from '../kit/core/tier-a.mjs';

let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e.message).split('\n').slice(0, 6).join('\n     ')); } };

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'test-layer-agreement-'));
const base = (await buildPortable(path.join(makeDeck(path.join(work, 'base'), {}), 'deck.html'), { out: path.join(work, 'base', 'out.html') })).html;
const withMeta = (html, fn) => {
  const meta = scanDocument(html).byId.get('deck-meta');
  const m = fn(JSON.parse(meta.text));
  return html.slice(0, meta.start) + `<script type="application/json" id="deck-meta">${htmlSafeJson(JSON.stringify(m))}</script>` + html.slice(meta.end);
};
// 項目ごとに、形は正しいまま値だけ違うもの
const CHANGE = {
  format: () => 'org.example.other',
  version: (v) => ({ ...v, minor: v.minor + 1 }),
  contracts: (v) => Object.fromEntries(Object.entries(v).map(([c, x]) => [c, x + 1])),   // 既にある約束の値を変える（足した約束は §7.1 の足し分）
  generator: (v) => ({ ...v, version: v.version + '.9' }),
  docId: () => '00000000-0000-4000-8000-000000000000',
  sourceSha256: () => '0'.repeat(64),
  player: (v) => ({ ...v, version: v.version + '.9' }),
};

await t('§3.4 の項目は 7 つ（format・version・contracts・generator・docId・sourceSha256・player）', () => {
  assert.deepEqual(LAYER_KEYS, ['format', 'version', 'contracts', 'generator', 'docId', 'sourceSha256', 'player']);
  assert.deepEqual(Object.keys(CHANGE), LAYER_KEYS);
});

await t('組んだままのファイル：違いなし、sourceMatches は true、段 A は通る', async () => {
  const r = await readPortable(base);
  assert.deepEqual(layerDifferences(r.index, r.deckMeta), []);
  assert.equal(r.sourceMatches, true);
  assert.ok(!r.warnings.some((w) => /two layers disagree/.test(w)), r.warnings.join('\n'));
  const a = await tierA(base, r.files);
  assert.equal(a.ok, true, JSON.stringify(a).slice(0, 300));
});

for (const k of LAYER_KEYS) {
  await t(`deck-meta.${k} だけが違う：知らせ、sourceMatches は false、段 A は source-mismatch`, async () => {
    const html = withMeta(base, (m) => ({ ...m, [k]: CHANGE[k](m[k]) }));
    const r = await readPortable(html);
    assert.deepEqual(layerDifferences(r.index, r.deckMeta), [k]);
    assert.equal(r.sourceMatches, false);
    const want = k === 'sourceSha256' ? /deck-meta\.sourceSha256 differs from the index/ : new RegExp(`two layers disagree \\(deck-meta\\.${k} differs from the index, §3\\.4\\)`);
    assert.ok(r.warnings.some((w) => want.test(w)), r.warnings.join('\n'));
    const a = await tierA(html, r.files);
    assert.equal(a.ok, false);
    assert.equal(a.code, 'source-mismatch');
  });
}

await t('片方にだけある知らない項目（§7.1）は違いにしない。値の違いは入れ子でも見つける。前の草案は player を比べない', () => {
  const ix = { format: 'f', version: { major: 1, minor: 0, xFuture: 7 }, contracts: ['a@1'], generator: { name: 'g', version: '1' }, docId: 'd', sourceSha256: 's', player: { name: 'p', version: '1' } };
  assert.deepEqual(layerDifferences(ix, { ...ix, version: { major: 1, minor: 0 } }), []);
  assert.deepEqual(layerDifferences(ix, { ...ix, generator: { name: 'g', version: '1', xNote: 'n' } }), []);
  assert.deepEqual(layerDifferences(ix, { ...ix, version: { major: 1, minor: 1 } }), ['version']);
  assert.deepEqual(layerDifferences(ix, { ...ix, contracts: ['a@1', 'b@1'] }), ['contracts']);
  const { player, ...noPlayer } = ix;
  assert.deepEqual(layerDifferences(ix, noPlayer), ['player']);
  assert.deepEqual(layerDifferences(ix, noPlayer, { preDraft: true }), []);
});

fs.rmSync(work, { recursive: true, force: true });
console.log(fail ? `${fail} of ${n} failed` : `${n} passed`);
process.exit(fail ? 1 : 0);
