// テーマの CSS（tokens.css）が本文の表示領域と字の大きさを変えているか（R-fit）。テーマは色・字の形・飾りを変えるもので、
// 本文の箱（.body）の位置・大きさと、本文の字の大きさは変えない。CSS の文字列だけを読む（Node の読み込み・fs を使わない、kit/core）
//
//   themeBodyRules(css) → [{kind, selector, prop, value}]
//     kind 'box'   本文の箱（最後の複合セレクタが .body を指すもの：.body・.slide .body・:where(.slide.x) .body など）の
//                  top・bottom・left・right・inset（inset-*）・width・height（min-・max- も）
//     kind 'font'  本文の地の字の大きさ：html・:root・.slide（.slide.x も）・.body、.body の下の p・li・ul・ol の font-size・font（大きさを含む略記）・zoom
//   見出し・結論の行・キャプション・表紙の飾りなど、上に挙げない要素は見ない。@media・@supports の中も読む（@keyframes・@font-face は読まない）

import { DEFAULT_METRICS } from './theme-metrics.mjs';

const BOX = /^(?:top|bottom|left|right|inset(?:-(?:block|inline)(?:-(?:start|end))?)?|(?:min-|max-)?(?:width|height))$/;
const TEXT = /^(?:p|li|ul|ol)$/;

// 一番外側から読んだ規則：{sel, decls}。コメントを外し、@keyframes・@font-face・@property の塊は飛ばす
function rulesOf(css) {
  const s = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const out = [];
  const walk = (t) => {
    let i = 0;
    while (i < t.length) {
      const open = t.indexOf('{', i);
      if (open < 0) break;
      const head = t.slice(i, open).replace(/^[\s;]+/, '').trim();
      let depth = 1, j = open + 1;
      for (; j < t.length && depth; j++) { if (t[j] === '{') depth++; else if (t[j] === '}') depth--; }
      const inner = t.slice(open + 1, j - 1);
      if (/^@(?:media|supports|layer|container)\b/i.test(head)) walk(inner);
      else if (!head.startsWith('@')) out.push({ sel: head, decls: inner });
      i = j;
    }
  };
  walk(s);
  return out;
}

// セレクタの最後の複合（子孫・子の結合子の後ろ）。:where()・:is() の中の結合子では切らない
function lastCompound(sel) {
  let depth = 0, cut = 0;
  for (let i = 0; i < sel.length; i++) {
    const ch = sel[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth--;
    else if (!depth && (ch === ' ' || ch === '>' || ch === '+' || ch === '~')) cut = i + 1;
  }
  return sel.slice(cut).trim();
}
// 列挙（,）を括弧の外だけで分ける
function splitList(sel) {
  const out = []; let depth = 0, from = 0;
  for (let i = 0; i < sel.length; i++) {
    if (sel[i] === '(') depth++; else if (sel[i] === ')') depth--;
    else if (sel[i] === ',' && !depth) { out.push(sel.slice(from, i).trim()); from = i + 1; }
  }
  out.push(sel.slice(from).trim());
  return out.filter(Boolean);
}
// 複合セレクタを素の形に：:where(X)・:is(X) は中身に、:not(…) とほかの疑似クラスは外す。疑似要素（::before など）は印 \0 にして対象から外す
const strip = (c) => c.replace(/:(?:where|is)\(([^()]*)\)/g, '$1').replace(/:not\([^()]*\)/g, '').replace(/::[\w-]+(?:\([^)]*\))?/g, '\0').replace(/:[\w-]+(?:\([^)]*\))?/g, '').trim();
// そのクラスを持つか（section.slide のように要素名に続いても、.slide.cover のように続けて書いても）
const hasClass = (t, name) => new RegExp(`\\.${name}(?![\\w-])`).test(t);
const isBody = (c) => { const t = strip(c); return !t.includes('\0') && hasClass(t, 'body'); };
// 本文の字の大きさの元になる要素：html・:root・.slide（要素名は section だけ許す：.slide.cover h1 のようなものは最後の複合が h1 なのでここに来ない）・.body
const isRoot = (c) => {
  if (/^:root\b/.test(c.trim())) return true;
  const t = strip(c);
  if (t.includes('\0')) return false;
  if (/^html(?![\w-])/.test(t)) return true;
  if (hasClass(t, 'slide') && /^(?:section)?(?:[.#[]|$)/.test(t)) return true;
  return hasClass(t, 'body');
};
// .body の下の p・li・ul・ol（最後の複合が要素名で、前のどこかに .body がある）
const isBodyText = (sel) => {
  const last = lastCompound(sel), tag = strip(last).replace(/[.#[].*$/, '');
  return TEXT.test(tag) && hasClass(sel.slice(0, sel.length - last.length), 'body');
};
const decls = (body) => body.split(';').map((d) => { const k = d.indexOf(':'); return k < 0 ? null : [d.slice(0, k).trim().toLowerCase(), d.slice(k + 1).trim()]; }).filter((d) => d && d[0] && d[1]);
const fontHasSize = (v) => /(^|\s)(?:[\d.]+(?:px|pt|em|rem|%|vw|vh|cqw|cqh)|xx?-small|x?-large|xx-large|smaller|larger|medium|small|large)(?:\s*\/|\s|$)/.test(v) || /\b(?:calc|clamp|min|max|var)\(/.test(v);

export function themeBodyRules(css) {
  const out = [];
  for (const { sel, decls: d } of rulesOf(css)) {
    const list = splitList(sel);
    const ds = decls(d);
    for (const one of list) {
      const last = lastCompound(one);
      const box = isBody(last), font = isRoot(last) || isBodyText(one);
      if (!box && !font) continue;
      for (const [prop, value] of ds) {
        if (prop.startsWith('--')) continue;
        if (box && BOX.test(prop)) out.push({ kind: 'box', selector: one, prop, value });
        else if (font && (prop === 'font-size' || prop === 'zoom' || (prop === 'font' && fontHasSize(value)))) out.push({ kind: 'font', selector: one, prop, value });
      }
    }
  }
  return out;
}

// 組み立ての警告（「theme-body: …」。kit/check.mjs が themeBodyStyle にまとめ、編集アプリは組み立ての警告に出す）。1 つの層（このテーマの tokens.css）だけを見る。
// 本文の箱を動かす規則は、テーマが theme.json の metrics で本文の場所（body の left・right・top・floor・line）を宣言していないときだけ知らせる
// （宣言していれば検査はその限りで測る：docs/contract.md §12）。字の大きさは metrics に項目がないので、いつも知らせる
export function themeBodyWarnings(css, name, metrics) {
  const B = (metrics && metrics.body) || DEFAULT_METRICS.body, D = DEFAULT_METRICS.body;
  const bodyDeclared = Object.keys(D).some((k) => B[k] !== D[k]);
  return themeBodyRules(css)
    .filter((r) => r.kind === 'font' || !bodyDeclared)
    .map((r) => `theme-body: theme "${name}": ${r.selector} { ${r.prop}: ${r.value} } ${r.kind === 'box' ? 'moves the body text area without declaring it in theme.json "metrics"' : 'changes the body text size'}`);
}

// 品質チェックの日本語の知らせ（kit/check-messages.mjs の themeBodyStyle）：themeBodyWarnings の警告 1 つを日本語に。形が合わなければ英語のまま
export function bodyWarningJa(w) {
  const s = String(w).replace(/^theme-body: /, '').replace(/^theme "[^"]*": /, '');
  const m = s.match(/^(.*\}) (moves the body text area without declaring it in theme\.json "metrics"|changes the body text size)$/);
  if (!m) return s;
  return m[2].startsWith('moves') ? `${m[1]} が本文の表示領域を動かしている（theme.json の metrics で宣言していない）` : `${m[1]} が本文の文字サイズを変えている`;
}
