// 文書の形の見分け（貼り付けた AI の返事・索引の無いファイル）を、正規表現のバックトラックなしに一度の走査で行う（#189 の 6）。
// 編集アプリは貼り付けのたびに同期で呼ぶので、長い入力や細工した入力でも、かかる時間は入力の長さに比例する
const WS = /[\t\n\f\r ]/;

// <section …> の開始タグの中で class の値に slide という語（空白で区切った 1 つ）があるか
export function hasSlideSection(text) {
  const s = String(text ?? '');
  const re = /<section(?=[\s>/])/gi;
  for (let m = re.exec(s); m; m = re.exec(s)) {
    const end = s.indexOf('>', re.lastIndex);
    if (classHasSlide(s, re.lastIndex, end < 0 ? s.length : end)) return true;
    if (end < 0) return false;
    re.lastIndex = end + 1;
  }
  return false;
}
// s[from, to) の属性のうち class の値（引用符つき・なし）に slide の語があるか。属性の名前は前が空白か / のときだけ数える
function classHasSlide(s, from, to) {
  let i = from;
  while (i < to) {
    const k = s.slice(i, to).search(/class/i);
    if (k < 0) return false;
    const at = i + k;
    i = at + 5;
    if (at > from && !/[\s/]/.test(s[at - 1])) continue;
    let j = i;
    while (j < to && WS.test(s[j])) j++;
    if (s[j] !== '=') continue;
    j++;
    while (j < to && WS.test(s[j])) j++;
    let v;
    if (s[j] === '"' || s[j] === "'") { const q = s.indexOf(s[j], j + 1); const e = q < 0 || q > to ? to : q; v = s.slice(j + 1, e); i = e + 1; }
    else { let e = j; while (e < to && !WS.test(s[e])) e++; v = s.slice(j, e); i = e; }
    if (v.split(/[\t\n\f\r ]+/).includes('slide')) return true;
  }
  return false;
}
// 文書の始まりが HTML か（BOM・空白・コメントの後に <!doctype html か <html）
export function startsAsHtml(text) {
  const s = String(text ?? '');
  let i = s.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (;;) {
    while (i < s.length && /\s/.test(s[i])) i++;
    if (!s.startsWith('<!--', i)) break;
    const e = s.indexOf('-->', i + 4);
    if (e < 0) return false;
    i = e + 3;
  }
  return /^<(?:!doctype\s+html|html)\b/i.test(s.slice(i, i + 32));
}
// 台本の段階の行（[0]・[12]・[concl]）が 1 つでもあるか（行の頭の空白の後）
export function hasStepLine(text) {
  for (const line of String(text ?? '').split('\n')) if (/^\[(?:\d+|concl)\]/.test(line.trimStart())) return true;
  return false;
}
