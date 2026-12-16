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
  if (typeof code !== 'string' || !/infinite/i.test(code)) return [];   // infinite のないパーツは読み進めない（大きなパーツで速く）
  const a = loopOf([stripJsComments(code).replace(/\/\*[\s\S]*?\*\//g, '')]);
  return a ? [{ i: null, sev: 'warn', code: 'motionLoop', a: { ...a, part, where } }] : [];
}

// JS の注釈（// の行と /* */）を外す。文字列（' " `）と正規表現の中の // は残す（url(http://…) などを壊さない）。
// テンプレートの ${…} の中は JS として読む。文字列の中の /* */ は CSS の注釈なので、呼ぶ側で別に外す。
// 正規表現の見分け：直前の意味のある字が式の始まりにしか来ないもの（( , = : [ ! & | ? { } ; + - * % < > ~ ^ とファイルの始め）か、
// 直前の語が式の前に来るキーワード（return・typeof・case など。REGEX_AFTER）のとき。そのほかの語や ) ] の後の / は割り算と読む
// 割り切り：割り算と読んだ / の後に引用符があると、行の残りを文字列と読み違え、注釈を外し損ねる（数える）か、文字列の中の // から先を外す（見落とす）
export function stripJsComments(code) {
  // 大きなパーツでもメモリを確保しすぎないよう、字ごとにつながず、残す区間（from から）を切り出してつなぐ
  const parts = [], n = code.length, stack = [];   // stack：テンプレートの ${ の入れ子（その中の { の深さ）
  let i = 0, from = 0, prev = '', word = '', wordEnd = -1;   // word：直前の語、wordEnd：その語の次の位置（語が続くかを見る）
  const REGEX_BEFORE = /[(,=:[!&|?{};+\-*%<>~^]/;
  const REGEX_AFTER = new Set(['return', 'typeof', 'case', 'throw', 'yield', 'await', 'void', 'delete', 'new', 'in', 'of', 'instanceof', 'else', 'do']);
  const drop = (to, keep) => { parts.push(code.slice(from, i), keep); i = to; from = to; };   // i から to の手前までを keep に置き換える
  const quoted = (q) => {   // i は開きの引用符の次。閉じの次まで進む。テンプレートの ${ で止まる
    while (i < n) {
      const c = code[i];
      if (c === '\\') { i += 2; continue; }
      if (q === '`' && c === '$' && code[i + 1] === '{') { i += 2; stack.push(0); return; }
      i++;
      if (c === q || (q !== '`' && c === '\n')) return;
    }
  };
  while (i < n) {
    const c = code[i], d = code[i + 1];
    if (c === '/' && d === '/') { const e = code.indexOf('\n', i); drop(e < 0 ? n : e, ''); continue; }
    if (c === '/' && d === '*') { const e = code.indexOf('*/', i + 2); drop(e < 0 ? n : e + 2, ' '); continue; }
    if (c === '"' || c === "'" || c === '`') { i++; quoted(c); prev = c; continue; }
    if (stack.length && c === '{') stack[stack.length - 1]++;
    if (stack.length && c === '}') {
      if (stack[stack.length - 1] === 0) { stack.pop(); i++; quoted('`'); prev = '`'; continue; }
      stack[stack.length - 1]--;
    }
    if (c === '/' && (prev === '' || REGEX_BEFORE.test(prev) || (/[\w$]/.test(prev) && REGEX_AFTER.has(word)))) {   // 正規表現：閉じの / まで進む（[…] の中の / は閉じでない）
      let cls = false; i++;
      while (i < n && code[i] !== '\n') {
        const x = code[i++];
        if (x === '\\') { i++; continue; }
        if (x === '[') cls = true; else if (x === ']') cls = false; else if (x === '/' && !cls) break;
      }
      prev = '/'; continue;
    }
    if (/[\w$]/.test(c)) { word = wordEnd === i ? word + c : c; wordEnd = i + 1; if (word.length > 12) word = word.slice(-12); }
    i++;
    if (!/\s/.test(c)) prev = c;
  }
  parts.push(code.slice(from));
  return parts.join('');
}
