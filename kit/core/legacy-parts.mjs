// 1.x の形のパーツの知らせ（handoff #121 の 2、format spec §6.1・§8.4）。組み立て（kit/core/build-core.mjs）の stats.legacyParts から作る。
// 品質チェックのコマンド版（kit/check.mjs）と編集アプリ（app/main.js の checkResults）が同じ code・重さ・値で出す。Node にもブラウザにも依存しない
//   stats.legacyParts = {library: [要素], local: [{tag, where}], scriptApi: bool}
//   legacyPartsFindings(lp) → [{sev, code, a}]
//     partsLibrary1（情報）：パーツライブラリ 1.x のパーツ。egatari.json に componentsCatalogue がない前からのフォルダ（新しいフォルダは 2）
//     legacyLocalPart（警告）：作業フォルダの DECK.define で書いたパーツ
//     legacyPartApi（警告）：ファイル自身の <script> がプレーヤーの 1.x 用の補助（DECK.define など）を使う
//   前に作ったファイルは、同梱のプレーヤーが 1.x の土台を持つので今のまま再生できる（知らせだけ。組み立ては変えない）
export function legacyPartsFindings(lp) {
  const out = [];
  if (!lp || typeof lp !== 'object') return out;
  const lib = Array.isArray(lp.library) ? [...new Set(lp.library)] : [];
  if (lib.length) out.push({ sev: 'info', code: 'partsLibrary1', a: { tags: lib } });
  for (const p of Array.isArray(lp.local) ? lp.local : []) out.push({ sev: 'warn', code: 'legacyLocalPart', a: { tag: p.tag, where: p.where } });
  if (lp.scriptApi) out.push({ sev: 'warn', code: 'legacyPartApi', a: {} });
  return out;
}
const tagsJa = (t) => t.map((x) => `<${x}>`).join('・');
const tagsEn = (t) => t.map((x) => `<${x}>`).join(', ');
export const LEGACY_PARTS_MESSAGES = {
  partsLibrary1: {
    ja: (a) => `このファイルはパーツライブラリ 1.x のパーツ（${tagsJa(a.tags)}）を使っています。1.x のパーツは同梱のプレーヤーに頼るので、ほかのプレーヤーでは表示されないことがあります。egatari.json に "componentsCatalogue": "2" と書くと、同じ名前のパーツライブラリ 2.x のパーツでビルドします。書いたら品質チェックで配置を確かめてください。前に作ったファイルは、このままで再生できます`,
    en: (a) => `This file uses parts library 1.x parts (${tagsEn(a.tags)}). Parts library 1.x parts depend on the bundled player, so other players may not show them. Set "componentsCatalogue": "2" in egatari.json to build with the parts library 2.x parts of the same names, then check the layout with the quality check. Files you made before still play as they are.`,
  },
  legacyLocalPart: {
    ja: (a) => `${a.where}（<${a.tag}>）は 1.x の書き方（DECK.define）のパーツです。ほかのプレーヤーでは表示されないことがあります。egatariParts.define で書き直してください（docs/contract.ja.md の「3. パーツ」）。前に作ったファイルは、このままで再生できます`,
    en: (a) => `${a.where} (<${a.tag}>) is a part written the 1.x way (DECK.define). Other players may not show it. Rewrite it with egatariParts.define (docs/contract.md, “3. Parts”). Files you made before still play as they are.`,
  },
  legacyPartApi: {
    ja: () => `ファイルの <script> が、プレーヤーの 1.x 用の補助（DECK.define・DECK.el など）を使っています。ほかのプレーヤーでは動かないことがあります。作業フォルダのパーツ（components/<名前>/index.js、egatariParts.define）に移してください（docs/contract.ja.md の「3. パーツ」）。前に作ったファイルは、このままで再生できます`,
    en: () => `A <script> in the file uses the player's 1.x helpers (DECK.define, DECK.el, …). Other players may not run it. Move it into a part in the working folder (components/<name>/index.js, egatariParts.define; docs/contract.md, “3. Parts”). Files you made before still play as they are.`,
  },
};
