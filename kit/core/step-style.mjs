// data-step の要素に書き手が付けた transform・opacity（handoff #128）。プレーヤーはステップの出し入れで data-step の要素の
// style.opacity と（HTML の要素の）style.transform を書くので、書き手の値は効かない。動きは変えず、品質チェックが警告にして直し方を示す：
// 外側に data-step の箱を置き、その中の要素に付ける。Node にもブラウザにも依存しない（kit/check.mjs と編集アプリの品質チェックが同じに使う）
//   stepStyles(src) → [{code: 'stepStyleLost', what: 'transform'|'opacity', how: 'style'|'rule'|'attr', sel?, n, line}]（how と what ごとに 1 つ）
//     style：data-step の要素の style 属性。transform は HTML の要素だけ（SVG の中と表の行はプレーヤーが transform に触れない）
//     attr ：SVG の中の data-step の要素の opacity 属性（style.opacity が属性に勝つ）
//     rule ：デッキの <style> の規則で、最後の複合セレクタが [data-step を含むか、そのクラス・id・要素名がある data-step の要素に合うもの（sel は最初のセレクタ）
//   static のスライド（段階がない）の中は数えない
import { parse } from 'parse5';

function walk(n, fn, up = []) {
  fn(n, up);
  const next = n.tagName ? [...up, n] : up;
  for (const c of n.childNodes || []) walk(c, fn, next);
  if (n.content) walk(n.content, fn, next);
}
const attr = (n, name) => { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; };
const props = (decls) => new Set(String(decls).split(';').map((d) => d.split(':')[0].trim().toLowerCase()).filter(Boolean));
const WHAT = ['transform', 'opacity'];

export function stepStyles(src) {
  const text = String(src);
  const doc = parse(text, { sourceCodeLocationInfo: true });
  const lineOf = (off) => text.slice(0, off).split('\n').length;
  const found = new Map();
  const add = (what, how, at, extra = {}) => {
    const k = what + ':' + how;
    if (!found.has(k)) found.set(k, { code: 'stepStyleLost', what, how, n: 0, line: lineOf(at), ...extra });
    found.get(k).n++;
  };
  const steps = [], styles = [];
  walk(doc, (n, up) => {
    if (!n.tagName || !n.sourceCodeLocation) return;
    if (n.tagName === 'style') { styles.push(n); return; }
    if (attr(n, 'data-step') === null) return;
    if (up.some((a) => a.tagName === 'section' && /(^|\s)static(\s|$)/.test(attr(a, 'class') || ''))) return;
    const inSvg = n.tagName === 'svg' || up.some((a) => a.tagName === 'svg');
    steps.push({ n, inSvg, lift: !inSvg && n.tagName !== 'tr' });
  });
  for (const s of steps) {
    const at = s.n.sourceCodeLocation.startOffset, st = attr(s.n, 'style');
    if (st !== null) {
      const p = props(st);
      if (s.lift && p.has('transform')) add('transform', 'style', at);
      if (p.has('opacity')) add('opacity', 'style', at);
    }
    if (s.inSvg && attr(s.n, 'opacity') !== null) add('opacity', 'attr', at);
  }
  // デッキの <style>：規則ごとに（@media の中も。入れ子の { } は内側の規則だけを見る）
  const matches = (compound, s) => {
    if (/\[data-step\b/.test(compound)) return true;
    if (/::?[a-z-]+/i.test(compound.replace(/\[[^\]]*\]/g, ''))) return false;   // :hover・::before などは数えない
    const tag = (compound.match(/^[a-z][a-z0-9-]*/i) || [])[0];
    const ids = [...compound.matchAll(/#([\w-]+)/g)].map((m) => m[1]);
    const cls = [...compound.matchAll(/\.([\w-]+)/g)].map((m) => m[1]);
    if (!tag && !ids.length && !cls.length) return false;
    const have = new Set((attr(s.n, 'class') || '').split(/\s+/));
    return (!tag || tag.toLowerCase() === s.n.tagName) && ids.every((x) => attr(s.n, 'id') === x) && cls.every((x) => have.has(x));
  };
  for (const el of styles) {
    const body = (el.childNodes || []).map((c) => c.value || '').join('');
    const base = el.sourceCodeLocation.startTag ? el.sourceCodeLocation.startTag.endOffset : el.sourceCodeLocation.startOffset;
    const css = body.replace(/\/\*[\s\S]*?\*\//g, (m) => ' '.repeat(m.length));
    for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const sel = m[1].trim();
      if (!sel || sel.startsWith('@')) continue;
      const p = props(m[2]);
      for (const what of WHAT) {
        if (!p.has(what)) continue;
        const hit = sel.split(',').some((one) => {
          const compound = one.trim().split(/\s*[>+~]\s*|\s+/).pop();
          return steps.some((s) => (what === 'opacity' || s.lift) && matches(compound, s));
        });
        if (hit) add(what, 'rule', base + m.index + (m[1].length - m[1].trimStart().length), { sel: sel.split(',')[0].trim() });
      }
    }
  }
  return [...found.values()];
}
