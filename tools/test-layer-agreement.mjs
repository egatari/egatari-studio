// test-all: unit
// 2 つの層の一致（format spec §3.4。handoff #185 の 2）の試験：索引と deck-meta の両方にある format・version・contracts・generator・docId・
// sourceSha256・player のどれかが違えば、読み手（kit/core/portable.mjs の readPortable）は sourceSha256 の食い違いと同じに扱う
// （知らせて sourceMatches: false）。段 A の編集（kit/core/tier-a.mjs の tierA）は source-mismatch で断る
//   node tools/test-layer-agreement.mjs
// 1. 組んだままのファイル：違いなし、sourceMatches は true、段 A は通る
// 2. deck-meta の 1 項目ずつを変えたファイル：その項目の名前の知らせ、sourceMatches は false、段 A は source-mismatch
// 3. 片方にだけある知らない項目（後のバージョンの足し分、§7.1）は違いにしない。前の草案（player なし）は player を比べない
// 4. metadata から deck-meta に写す項目（license・copyright・attribution・creators・primary）：値の違いも片方にだけあるのも違い
//    （primary は v0.7.0-rc.2 から写す。deck-meta に無いだけの前のファイルは違いにしない）
// 5. 索引の extensions から deck-extensions に写す拡張（§9A。embed）：違えば違い。写していない（deck-extensions が無い）のも違い
// ブラウザは使わない（組み立ては Node だけ）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeDeck } from './portable-fixtures.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { buildPortable } from '../kit/build.mjs';
import { readPortable, scanDocument, htmlSafeJson, layerDifferences, primaryNotCopiedYet, LAYER_KEYS } from '../kit/core/portable.mjs';
import { tierA } from '../kit/core/tier-a.mjs';

let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e.message).split('\n').slice(0, 6).join('\n     ')); } };

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'test-layer-agreement-'));
const base = (await buildPortable(path.join(makeDeck(path.join(work, 'base'), {}), 'deck.html'), { out: path.join(work, 'base', 'out.html') })).html;
// 権利の表示・作成者・主な見せ方と拡張 embed を設定のファイルに書いて 1 ファイルにする（tools/portable.mjs pack。Node だけ）
const EMBED = { v: 1, items: { video: { src: 'https://www.youtube-nocookie.com/embed/example', title: 'Example' } } };
const richDir = makeDeck(path.join(work, 'rich'), {});
fs.writeFileSync(path.join(richDir, 'narration.md'), fs.readFileSync(path.join(richDir, 'narration.md'), 'utf8').replace(/^@x-.*\n/gm, ''));
const cfgPath = path.join(richDir, FORMAT.CONFIG_FILE);
const cfg0 = fs.existsSync(cfgPath) ? JSON.parse(fs.readFileSync(cfgPath, 'utf8')) : {};
fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg0, metadata: { ...(cfg0.metadata || {}), license: 'CC-BY-4.0', copyright: '© 2026 Example', attribution: 'Example', creators: ['A. Author'], primary: 'talk' }, extensions: { embed: EMBED } }, null, 2) + '\n');
const packed = path.join(work, 'rich.ega.html');
const pk = spawnSync(process.execPath, ['tools/portable.mjs', 'pack', richDir, '-o', packed], { cwd: ROOT, encoding: 'utf8' });
if (pk.status !== 0) throw new Error(pk.stderr || pk.stdout);
const rich = fs.readFileSync(packed, 'utf8');
const withExt = (html, fn) => html.replace(/(<script type="application\/json" id="deck-extensions">)([^<]*)(<\/script>)/, (m, a, body, c) => {
  const v = fn(JSON.parse(body));
  return v === null ? '' : a + htmlSafeJson(JSON.stringify(v)) + c;
});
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

await t('写す項目と拡張を持つファイル：組んだままなら違いなし（deck-meta に license・copyright・attribution・creators・primary、deck-extensions に embed）', async () => {
  const r = await readPortable(rich);
  assert.equal(r.deckMeta.license, 'CC-BY-4.0');
  assert.deepEqual(r.deckMeta.creators, ['A. Author']);
  assert.equal(r.deckMeta.primary, 'talk');
  assert.match(rich, /id="deck-extensions"/);
  assert.equal(r.sourceMatches, true, r.warnings.join('\n'));
  assert.ok(!r.warnings.some((w) => /two layers disagree/.test(w)), r.warnings.join('\n'));
});

const CASES = [
  ['deck-meta.license だけが違う', (h) => withMeta(h, (m) => ({ ...m, license: 'CC0-1.0' })), 'metadata.license'],
  ['deck-meta.creators だけが違う', (h) => withMeta(h, (m) => ({ ...m, creators: ['B. Other'] })), 'metadata.creators'],
  ['deck-meta に copyright が無い（写していない）', (h) => withMeta(h, ({ copyright, ...m }) => m), 'metadata.copyright'],
  ['deck-meta.primary だけが違う', (h) => withMeta(h, (m) => ({ ...m, primary: 'read' })), 'metadata.primary'],
  ['deck-extensions.embed だけが違う', (h) => withExt(h, (x) => ({ ...x, embed: { ...x.embed, items: { video: { ...x.embed.items.video, src: 'https://www.youtube-nocookie.com/embed/other' } } } })), 'extensions.embed'],
  ['deck-extensions が無い（embed を写していない）', (h) => withExt(h, () => null), 'extensions.embed'],
];
for (const [name, edit, key] of CASES) {
  await t(`${name}：${key} の違い、sourceMatches は false、段 A は source-mismatch`, async () => {
    const html = edit(rich);
    assert.notEqual(html, rich);
    const r = await readPortable(html);
    assert.equal(r.sourceMatches, false);
    const want = key.startsWith('extensions.') ? `deck-extensions.${key.slice(11)} differs from the index ${key}` : `deck-meta.${key.slice(9)} differs from the index ${key}`;
    assert.ok(r.warnings.some((w) => w.includes(`two layers disagree (${want}, §3.4)`)), r.warnings.join('\n'));
    const a = await tierA(html, r.files);
    assert.equal(a.code, 'source-mismatch');
  });
}

await t('primary：Studio の v0.7.0-rc.1 までのファイルは deck-meta に無いだけなら違いにしない。rc.2 から後とほかの作り手は違い', async () => {
  const S = 'egatari-studio';
  for (const v of ['0.6.26', '0.7.0-rc.1', '0.7.0-rc.1+dev.abc1234', '0.6.0']) assert.equal(primaryNotCopiedYet({ name: S, version: v }), true, v);
  for (const v of ['0.7.0-rc.2', '0.7.0', '0.7.1', '1.0.0', '0.7.0-rc.10', 'x']) assert.equal(primaryNotCopiedYet({ name: S, version: v }), false, v);
  assert.equal(primaryNotCopiedYet({ name: 'other-tool', version: '0.1.0' }), false);
  // 組んだファイル（今の Studio）で deck-meta から primary を抜く：違い
  const r = await readPortable(withMeta(rich, ({ primary, ...m }) => m));
  const cur = r.index.generator.version;
  if (primaryNotCopiedYet(r.index.generator)) {
    // 枝の版がまだ 0.7.0-rc.1 のとき：今の Studio も「前」に当たる。書き出しは写しているので、版の行を rc.2 にしたものでも確かめる
    const g = { ...r.index.generator, version: '0.7.0-rc.2' };
    assert.deepEqual(layerDifferences({ ...r.index, generator: g }, { ...r.deckMeta, generator: g }), ['metadata.primary'], cur);
    assert.deepEqual(layerDifferences(r.index, r.deckMeta), [], cur);
  } else {
    assert.equal(r.sourceMatches, false, cur);
    assert.ok(r.warnings.some((w) => w.includes('deck-meta.primary differs from the index metadata.primary')), r.warnings.join('\n'));
  }
});

fs.rmSync(work, { recursive: true, force: true });
console.log(fail ? `${fail} of ${n} failed` : `${n} passed`);
process.exit(fail ? 1 : 0);
