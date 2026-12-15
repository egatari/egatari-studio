// 止まらない繰り返しの動き（WCAG 2.3.3。5 秒を超える動きを止める手段（2.2.2）は別の話で、この警告は扱わない）：ファイルの CSS（deck.html の <style> と style 属性）が animation を infinite で繰り返すのに、
// 視差効果を減らす設定（@media (prefers-reduced-motion: reduce)）でそれを止める書き方がないとき、ファイルに 1 回の警告（motionLoop）。
// パーツの動きはプレーヤーが止める（kit/deck.js の REDUCE、Player P3）。作成者の CSS の animation も、このプレーヤーは kit/base.css で
// 終わりの形へ飛ばすが、ほかのプレーヤー（前のバージョンを含む）でも止まるよう、ファイルにも止める書き方を添えてもらう。
// Node にもブラウザにも依存しない（純粋な ESM）。品質チェックのコマンド版（kit/check.mjs）と編集アプリ（kit/core/check-source.mjs）が同じものを出す
//   motionLoopFindings(src) → [{i: null, sev: 'warn', code: 'motionLoop', a: {n, decls}}]
//     n：infinite の宣言の数、decls：その宣言（3 つまで、短くしたもの）
//     止める書き方：@media の条件に prefers-reduced-motion: reduce を含む塊の中に animation の宣言がある（animation: none・
//     animation-iteration-count: 1 など。値は問わない：その塊で動きを書き直していれば、作成者が扱ったとみる）

const STYLE = /<style\b[^>]*>([\s\S]*?)<\/style>/gi;
const STYLE_ATTR = /\sstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
const INFINITE = /\banimation(?:-iteration-count)?\s*:\s*([^;}]*(?<![\w-])infinite(?![\w-])[^;}]*)/gi;

// @media (… prefers-reduced-motion: reduce …) { … } の中身（入れ子の括弧を数える）
function reduceBlocks(css) {
  const out = [];
  const re = /@media\b([^{]*)\{/gi;
  let m;
  while ((m = re.exec(css))) {
    if (!/prefers-reduced-motion\s*:\s*reduce/i.test(m[1])) continue;
    let depth = 1, j = re.lastIndex;
    for (; j < css.length && depth; j++) { if (css[j] === '{') depth++; else if (css[j] === '}') depth--; }
    out.push(css.slice(re.lastIndex, j - 1));
  }
  return out;
}

// 繰り返しの宣言を数え、reduce の塊で扱っていなければ {n, decls}、なければ null。sheets：CSS の文字列（注釈を除いたもの）、inline：style 属性の中身
function loopOf(sheets, inline = []) {
  const reduce = sheets.flatMap(reduceBlocks);
  // 繰り返しの宣言（@media reduce の塊の中のものは数えない：そこで繰り返しを残すのも作成者の判断）
  const outside = sheets.map((css) => { let s = css; for (const b of reduceBlocks(css)) s = s.replace(b, ''); return s; });
  const decls = [...outside, ...inline].flatMap((css) => [...css.matchAll(INFINITE)].map((m) => m[0].replace(/\s+/g, ' ').trim()));
  if (!decls.length) return null;
  if (reduce.some((b) => /\banimation(?:-[a-z-]+)?\s*:/i.test(b))) return null;
  return { n: decls.length, decls: decls.slice(0, 3).map((d) => (d.length > 60 ? d.slice(0, 59) + '…' : d)) };
}

export function motionLoopFindings(src) {
  if (typeof src !== 'string' || !src) return [];
  const html = src.replace(/<!--[\s\S]*?-->/g, '');
  const sheets = [...html.matchAll(STYLE)].map((m) => m[1].replace(/\/\*[\s\S]*?\*\//g, ''));
  const inline = [...html.matchAll(STYLE_ATTR)].map((m) => m[1] ?? m[2] ?? '');
  const a = loopOf(sheets, inline);
  return a ? [{ i: null, sev: 'warn', code: 'motionLoop', a }] : [];
}

// 作業フォルダのパーツ（components/<名前>/index.js。handoff #195）：パーツの原稿（JS の中の CSS も）を字のまま読み、同じ見つけ方で 1 パーツに 1 回。
// 部品庫の写し（vendor/）は読まない（作成者が直せない）。組み立て（kit/core/build-core.mjs）が stats.motionLoopParts に入れ、
// 品質チェックのコマンド版（kit/check.mjs）と編集アプリ（app/main.js）が同じものを出す
//   motionLoopPartFindings(code, part, where) → [{i: null, sev: 'warn', code: 'motionLoop', a: {n, decls, part, where}}]
export function motionLoopPartFindings(code, part, where) {
  if (typeof code !== 'string' || !code) return [];
  const a = loopOf([code.replace(/\/\*[\s\S]*?\*\//g, '')]);
  return a ? [{ i: null, sev: 'warn', code: 'motionLoop', a: { ...a, part, where } }] : [];
}
