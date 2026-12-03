#!/usr/bin/env node
// test-all: unit
// 1.x の形のパーツの知らせ（handoff #121 の 2。kit/core/legacy-parts.mjs、kit/core/build-core.mjs の stats.legacyParts）
//   (a) componentsCatalogue のないフォルダのパーツライブラリ 1.x のパーツ → partsLibrary1（情報）
//   (b) 作業フォルダの DECK.define のパーツ → legacyLocalPart（警告）
//   (c) ファイル自身の <script> の DECK.define など → legacyPartApi（警告）
//   2.x だけのフォルダ（パーツライブラリ 2.x・egatariParts.define の手元のパーツ）は何も出さない。どの言葉も「このままで再生できる」で終える
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { build } from '../kit/build.mjs';
import { legacyPartsFindings, LEGACY_PARTS_MESSAGES } from '../kit/core/legacy-parts.mjs';
import { MESSAGES } from '../kit/check-messages.mjs';
import { IN_EDITOR } from '../kit/core/check-parity.mjs';

let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'legacy-parts-'));
const deck = (body, head = '') => `<!DOCTYPE html>\n<html lang="ja" data-theme="default">\n<head>\n<meta charset="utf-8">\n<title>確かめ</title>\n${head}</head>\n<body>\n<section id="s-aaaaaa"><h2>見出し</h2>\n${body}\n</section>\n</body>\n</html>\n`;
const folder = (name, files) => {
  const d = path.join(tmp, name);
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), t); }
  return path.join(d, 'deck.html');
};
const BARS = '<m-bars data=\'[{"label":"A","value":3},{"label":"B","value":5}]\'></m-bars>';
const CAT2 = JSON.stringify({ componentsCatalogue: '2' });
const LOCAL1 = "DECK.define('m-hello', class extends DECK.MotionElement { render() { this.textContent = 'hi'; } });\n";
const LOCAL2 = "egatariParts.define({ name: 'hello', version: '1.0.0', element: 'm-hello', requires: [] }, (ctx) => ({ mount(el) { el.textContent = 'hi'; } }));\n";
const codes = (s) => legacyPartsFindings(s.legacyParts).map((f) => `${f.sev}:${f.code}`).sort();

try {
  // (a)
  const a = build(folder('a', { 'deck.html': deck(BARS) }), { out: path.join(tmp, 'a.html') }).stats;
  ok(JSON.stringify(a.legacyParts?.library) === '["m-bars"]', `(a) 1.x folder: stats.legacyParts.library is [m-bars] (${JSON.stringify(a.legacyParts)})`);
  ok(JSON.stringify(codes(a)) === '["info:partsLibrary1"]', `(a) one info partsLibrary1 (${codes(a)})`);
  // (a) を 2 にした
  const a2 = build(folder('a2', { 'deck.html': deck(BARS), 'egatari.json': CAT2 }), { out: path.join(tmp, 'a2.html') }).stats;
  ok(a2.legacyParts === undefined && codes(a2).length === 0, `"componentsCatalogue": "2": no notice (${JSON.stringify(a2.legacyParts)})`);
  // (b)
  const b = build(folder('b', { 'deck.html': deck('<m-hello></m-hello>'), 'egatari.json': CAT2, 'components/hello/index.js': LOCAL1 }), { out: path.join(tmp, 'b.html') }).stats;
  ok(JSON.stringify(codes(b)) === '["warn:legacyLocalPart"]', `(b) DECK.define part in the working folder: one warning legacyLocalPart (${codes(b)})`);
  ok(b.legacyParts?.local?.[0]?.where === 'components/hello/index.js' && b.legacyParts.local[0].tag === 'm-hello', `(b) names the file and the element (${JSON.stringify(b.legacyParts?.local)})`);
  // 1.x のフォルダの手元の 1.x のパーツも (b)
  const b1 = build(folder('b1', { 'deck.html': deck('<m-hello></m-hello>'), 'components/hello/index.js': LOCAL1 }), { out: path.join(tmp, 'b1.html') }).stats;
  ok(JSON.stringify(codes(b1)) === '["warn:legacyLocalPart"]', `(b) also in a 1.x folder, and the local part is not counted as parts library 1.x (${codes(b1)})`);
  // 2.x の書き方の手元のパーツ：なし
  const b2 = build(folder('b2', { 'deck.html': deck('<m-hello></m-hello>'), 'egatari.json': CAT2, 'components/hello/index.js': LOCAL2 }), { out: path.join(tmp, 'b2.html') }).stats;
  ok(codes(b2).length === 0, `egatariParts.define part in the working folder: no notice (${codes(b2)})`);
  // (c)
  const c = build(folder('c', { 'deck.html': deck('<m-hi></m-hi>\n<script>' + LOCAL1.replace(/m-hello/g, 'm-hi') + '</script>'), 'egatari.json': CAT2 }), { out: path.join(tmp, 'c.html') }).stats;
  ok(codes(c).includes('warn:legacyPartApi'), `(c) the file's own <script> uses DECK.define: warning legacyPartApi (${codes(c)})`);
  // 部品のないフォルダ：なし
  const n = build(folder('n', { 'deck.html': deck('<p>本文</p>') }), { out: path.join(tmp, 'n.html') }).stats;
  ok(n.legacyParts === undefined, 'a file with no parts: no notice');
  // 言葉：ja・en があり、品質チェックの言葉（MESSAGES）と同じもの、編集アプリも出す（IN_EDITOR）。どれも前のファイルは再生できると言う
  for (const code of ['partsLibrary1', 'legacyLocalPart', 'legacyPartApi']) {
    const arg = { tags: ['m-bars', 'm-flow'], tag: 'm-hello', where: 'components/hello/index.js' };
    const ja = LEGACY_PARTS_MESSAGES[code].ja(arg), en = LEGACY_PARTS_MESSAGES[code].en(arg);
    ok(MESSAGES[code] === LEGACY_PARTS_MESSAGES[code] && IN_EDITOR.includes(code), `${code}: the quality check and the editor use the same message`);
    ok(/このままで再生できます$/.test(ja) && /still play as they are\.$/.test(en), `${code}: ends by saying files made before still play`);
    ok(!/教材|原稿|デッキ|段階|lesson/i.test(ja + en), `${code}: no words outside the glossary`);
  }
  ok(/<m-bars>・<m-flow>/.test(LEGACY_PARTS_MESSAGES.partsLibrary1.ja({ tags: ['m-bars', 'm-flow'] })) && /"componentsCatalogue": "2"/.test(LEGACY_PARTS_MESSAGES.partsLibrary1.en({ tags: ['m-bars'] })), 'partsLibrary1 names the parts and says what to write in egatari.json');
  ok(!/DECK/.test(LEGACY_PARTS_MESSAGES.partsLibrary1.ja({ tags: ['m-bars'] }) + LEGACY_PARTS_MESSAGES.partsLibrary1.en({ tags: ['m-bars'] })), 'partsLibrary1 does not name the player\'s inner DECK (it is for people who do not write parts)');
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
