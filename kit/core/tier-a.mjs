// 段 A の編集（format spec §7.2）：組み直さずに、持ち運べる 1 ファイル（名前と識別子は kit/core/format.mjs）の決まった場所だけを書き換える。
// Node にもブラウザにも依存しない（kit/core/portable.mjs と同じ）。何も実行しない（parse5 で文字列として読むだけ）
//
//   tierA(original, files, opts) → {ok: true, html, index, deckMeta, changes, warnings, config?} | {ok: false, code, reason, details}
//     config：設定のファイルを書き直したとき（添付の一覧を index.attachments に揃えた。§3.3）、その文字。呼び手は作業場所にも書く
//     original  開いている（または前に保存した）1 ファイルの文字列
//     files     作業場所の今のファイル：{path: Uint8Array} か Map（audio/manifest.json を含む。控え・コメントなど保存しないものは無視する）
//     opts.identity  {docId, derivedFrom}：新しい教材として保存する（docId と derivedFrom も書き換え、書き出しの印 exportedFrom を外す。§3.1・§7.3）
//     opts.fonts     {faces(key) → [{w, family, file, range}], load(file) → Promise<base64>}：字の分割ファイル（@fontsource）。key は FONTS の名前（'biz' | 'sans3' | 'mincho'）か、
//                    一覧（FONT_LIST）の family（'Zen Maru Gothic' など）。その字体を持たなければ null か空か throw（その字体には補わない）。
//                    なければ（字の元がない）、新しい字は補わずに保存し、warnings（頭 FONT_FALLBACK_WARN）と changes.uncovered に端末の字体で出る字を名指す
//     opts.fontSubset () → Promise<(bytes, cps, file) => {b64, cps} | null>：字の切り出し（kit/core/font-subset-core.mjs）。あれば補いの分割ファイルを補う字だけに切り出す
//     opts.article   {html}：本文（§9C）を直したときの、組み直した <article id="egatari-article">（呼び手が今の作業場所から組む。kit/core/article-page.mjs の
//                    renderedArticle）。本文のファイル（index.article の path・chapters・references）が変わっていて、これがなければ article-changed で断る
//                    （呼び手は本文を組んでから、もう一度呼ぶ）。本文を直すのは §9C.1 の「本文だけを組み直す」編集で、スライドは組み直さない
//
// 書き換えるのは §7.2 が挙げる場所だけ：
//   実行系の JSON（deck-narration・deck-marks・deck-timing・deck-audio）の、変わった段階の項目だけ（ほかの項目のバイトはそのまま）
//   読める層（§2.1）の、変わった段階の <div data-step-key> だけ
//   deck-meta の sourceSha256（新しい教材として保存するときは docId も）
//   編集の記録（§3.6.1・§7.3）：設定のファイルの metadata.edits が変わったときは、索引の metadata.edits と deck-meta.edits を同じ値に
//     （編集アプリが保存の前に聞いて足す。仕様の §7.2 の表にはまだない場所）
//   索引（files・blobs・audio の変わった記録・requires・sourceSha256・拡張・新しい教材の docId と derivedFrom、新しい教材で外す exportedFrom）と data-sha256
//   塊（新しい中身を足し、どこからも参照されなくなったものを除く）
//   字の補い：新しい <style id="<前置><n>">（n は今ある補いの番号の次・0 から。最後の字の <style> の後に。今の文書が埋め込む字（family・weight・style）
//     ごとに、その字が持たない字の分割ファイルだけ。既にある字のバイトは触らない。要らなければ足さない）
//   本文（§9C.1）：本文のファイルの中身が変わったときだけ、読める層の <article id="egatari-article"> を opts.article.html に置き換える
//     （本文のファイルを足す・消す・章の順を変える・本文の画像を変えるのは段 B）。新しい字があれば字の補いも（口述原稿と同じ）
//   つながりの記録（index.articleLinks。§9C.7）：設定のファイルの articleLinks を確かめた（記録し直した）ときは、索引も同じ値に
//   添付（attachments/ の下のファイルと index.attachments。§3.8・§7.2 の「archive entries」）：足す・消す・名前を替える・役割と題（設定のファイル）。
//     スライドの原稿（テキストのファイル）がその添付のパスを書いていれば（組み立てが読んだかもしれない）断る（段 B へ）
//   段階の口述原稿をまるごと消したときは、その音声の記録と塊も消して warnings に知らせる（直しただけの段階の音声は残す。古いと分かる）
//   どのスライドにも当たらない鍵の口述原稿は読める層に入れず、warnings に知らせる
// それ以外のバイト（実行系・スライド・ほかの書き手や版が書いた注釈など）は 1 バイトも変えない。
// 段 A でできない変更（スライドの原稿が変わった・組んだ教材と原稿が食い違う・場所が見つからない）は ok: false と理由を返す（呼び手は段 B へ）
import { parse as parseHtml } from 'parse5';
import { FORMAT } from './format.mjs';
import { plural } from './plural.mjs';
import {
  readPortable, sha256Hex, sourceSha256, cmpCodePoint, mimeOf, htmlSafeJson, toBase64, parseJsonStrict, manifestFromAudio, inputHash,
  readableStep, readableStepOrder, extensionsFrom, excludedReason, LIMITS, RE, KNOWN, copyUnknown, validateDeckMeta, isOffset,
} from './portable.mjs';
import { parseNarration, narrationMap, marksMap, splitKey, speakerError, needsSpeakers } from './narration-core.mjs';
import { isJapanese, LATIN_MAX, parseRange, fontFaceCss, FONTS, fontByFamily, FONT_LIST, normalizeEdits } from './build-core.mjs';
import { planAttachments, problemText, isAttachPath, inspectAttachment, blocking, nameProblem, roleProblem, attachmentMime, ATTACH_ROLES } from './attachments.mjs';
import { updateConfig } from './config-file.mjs';
import { castFaces, castLayout } from './cast.mjs';
import { stepTiming } from './cast-timing.mjs';

const IX_ID = FORMAT.INDEX_ID, BP = FORMAT.BLOB_PREFIX, SCHEME = FORMAT.URI_SCHEME, RD_ID = FORMAT.READABLE_ID, CFG = FORMAT.CONFIG_FILE;
const SUP = FORMAT.FONT_SUPPLEMENT_PREFIX;
// 字の元がなく、補えなかった字の知らせの頭（編集アプリが見分けて、画面の言葉で名指す。app/main.js）
export const FONT_FALLBACK_WARN = 'font-fallback: ';
// 補いの字体の並び（組み立ての fontCss と同じ：Source Sans 3 → BIZ UDPゴシック → 明朝 → 選べる字体の一覧の順）
const FONT_ORDER = [...new Set(['Source Sans 3', 'BIZ UDPGothic', 'BIZ UDPMincho', ...FONT_LIST.map((f) => f.family)])];
const fromBase64 = (b64) => { const t = atob(b64), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; };
const ARTICLE_ID = 'egatari-article';   // 本文の実行時の形（format spec §9C.6）
const BLOCKS = ['deck-narration', 'deck-marks', 'deck-audio', 'deck-timing', 'deck-meta'];
// 段 A で変わってよい原稿のファイル（音声 audio/ は記録として別に扱う）。FORMAT.CONFIG_FILE は docId と権利の表示が索引と同じときだけ
const TIER_A_FILES = new Set(['narration.md', 'timeline.json', CFG]);
// 索引の項目の並び（足すときの位置。書き出し（exportPortable）と同じ順）
// player と generator（§4.1）は段 A では書き換えない（ここに並べるのは、足す項目を入れる順のため）
const INDEX_ORDER = ['format', 'version', 'profile', 'requires', 'contracts', 'player', 'generator', 'docId', 'entry', 'sourceSha256', 'files', 'blobs', 'audio', 'components', 'themes', 'metadata', 'excluded', 'extensions', FORMAT.ATTACH_KEY, 'exportedFrom'];
const ATTACH_KNOWN = new Set(['path', 'role', 'title', 'description']);
const META_RIGHTS = ['title', 'license', 'copyright', 'attribution', 'creators', 'edits'];

const dict = () => Object.create(null);
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const dec = new TextDecoder();
const eqBytes = (a, b) => { if (!a || !b || a.length !== b.length) return false; for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false; return true; };
// 値が同じか（object の項目の順は問わない）
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => own(b, k) && deepEqual(a[k], b[k]));
}
class Refuse extends Error { constructor(code, reason, details) { super(reason); this.code = code; this.details = details; } }
const refuse = (code, reason, details) => { throw new Refuse(code, reason, details); };

// ---------------------------------------------------------------- 文書の場所（parse5 の位置。スクリプトは実行しない）
export function scanLayout(text) {
  const doc = parseHtml(text, { scriptingEnabled: true, sourceCodeLocationInfo: true });   // 表示するブラウザと同じ規則（<noscript> の中は文字）
  const blocks = new Map(), dupBlocks = new Set(), chunks = [], styles = [], slideKeys = new Set();
  let index = null, readable = null, headEnd = null;
  const attr = (n, k) => (n.attrs || []).find((a) => a.name === k)?.value;
  const loc = (n) => {
    const L = n.sourceCodeLocation;
    if (!L || !L.startTag) return null;
    return { start: L.startOffset, end: L.endOffset, cStart: L.startTag.endOffset, cEnd: L.endTag ? L.endTag.startOffset : L.endOffset, hasEnd: !!L.endTag };
  };
  const visit = (n, inTemplate) => {
    if (n.tagName && n.namespaceURI === 'http://www.w3.org/1999/xhtml' && !inTemplate) {
      const id = attr(n, 'id');
      if (n.tagName === 'script' && id && (BLOCKS.includes(id) || id === 'deck-extensions')) { if (blocks.has(id)) dupBlocks.add(id); else blocks.set(id, loc(n)); }
      else if (n.tagName === 'script' && id === IX_ID) index = loc(n);
      else if (n.tagName === 'script' && id && RE.chunkId.test(id)) chunks.push({ id, ...loc(n) });
      else if (n.tagName === 'style') styles.push({ id: id || null, ...loc(n) });
      else if (n.tagName === 'section' && id === RD_ID && !readable) readable = readableOf(n, loc(n));
      else if (n.tagName === 'section' && /(?:^|\s)slide(?:\s|$)/.test(attr(n, 'class') || '') && attr(n, 'data-key') != null) slideKeys.add(attr(n, 'data-key'));
      else if (n.tagName === 'head' && n.sourceCodeLocation && n.sourceCodeLocation.endTag) headEnd = n.sourceCodeLocation.endTag.startOffset;
    }
    for (const c of n.childNodes || []) visit(c, inTemplate);
    if (n.content) visit(n.content, true);
  };
  function readableOf(sec, L) {
    const articles = new Map(), dupArticles = new Set();
    let book = null, dupBook = false;   // 本文（§9C.6：#egatari-readable の最後の <article id="egatari-article">。data-slide-key はない）
    for (const a of sec.childNodes || []) {
      if (a.tagName !== 'article') continue;
      if (attr(a, 'id') === ARTICLE_ID && attr(a, 'data-slide-key') == null) { if (book) dupBook = true; else book = loc(a); continue; }
      const key = attr(a, 'data-slide-key');
      if (key == null) continue;
      if (articles.has(key)) { dupArticles.add(key); continue; }
      const al = loc(a), divs = new Map(), dupDivs = new Set();
      let after = al.cStart;   // 新しい段階を入れる位置（見出しの後）
      for (const c of a.childNodes || []) {
        if (c.tagName === 'h2' && c.sourceCodeLocation) after = c.sourceCodeLocation.endOffset;
        if (c.tagName !== 'div') continue;
        const k = attr(c, 'data-step-key');
        if (k == null) continue;
        if (divs.has(k)) dupDivs.add(k); else divs.set(k, loc(c));
      }
      articles.set(key, { ...al, after, divs, dupDivs });
    }
    return { ...L, articles, dupArticles, book, dupBook };
  }
  visit(doc, false);
  return { blocks, dupBlocks, index, chunks, styles, readable, headEnd, slideKeys };
}

// ---------------------------------------------------------------- JSON の項目の場所と書き換え（ほかの項目のバイトを変えない）
function skipWs(t, i) { while (i < t.length && (t[i] === ' ' || t[i] === '\n' || t[i] === '\r' || t[i] === '\t')) i++; return i; }
function skipString(t, i) { i++; while (i < t.length) { if (t[i] === '\\') i += 2; else if (t[i] === '"') return i + 1; else i++; } throw new Error('unterminated string'); }
function skipValue(t, i) {
  i = skipWs(t, i);
  const c = t[i];
  if (c === '"') return skipString(t, i);
  if (c === '{' || c === '[') {
    let depth = 0;
    for (; i < t.length; i++) {
      const x = t[i];
      if (x === '"') { i = skipString(t, i) - 1; continue; }
      if (x === '{' || x === '[') depth++;
      else if (x === '}' || x === ']') { depth--; if (!depth) return i + 1; }
    }
    throw new Error('unterminated value');
  }
  while (i < t.length && !',}] \n\r\t'.includes(t[i])) i++;
  return i;
}
// t[at] が { の object の項目：{open, close, members: [{key, keyStart, valStart, valEnd}]}
function objectAt(t, at) {
  if (t[at] !== '{') throw new Error('not an object at ' + at);
  const members = [];
  let i = skipWs(t, at + 1);
  if (t[i] === '}') return { open: at, close: i, members };
  for (;;) {
    i = skipWs(t, i);
    const keyStart = i, keyEnd = skipString(t, i);
    const key = JSON.parse(t.slice(keyStart, keyEnd));
    i = skipWs(t, keyEnd);
    if (t[i] !== ':') throw new Error('expected : at ' + i);
    const valStart = skipWs(t, i + 1), valEnd = skipValue(t, valStart);
    members.push({ key, keyStart, valStart, valEnd });
    i = skipWs(t, valEnd);
    if (t[i] === ',') { i++; continue; }
    if (t[i] === '}') return { open: at, close: i, members };
    throw new Error('expected , or } at ' + i);
  }
}
// path の項目を value にする（undefined なら消す）。order：その深さで、項目が並ぶべき順の鍵（足す位置を決める）。
// 途中の object がなければ作る。prune：消した後に空になった親の object も消す（deck-narration のスライド）
function jsonSet(t, path, value, order = [], prune = false) {
  const unit = /\n([ \t]+)"/.exec(t)?.[1] || null;   // 字下げ（索引は JSON.stringify(…, null, 1)。実行系の JSON は字下げなし）
  const ind = (d) => (unit ? unit.repeat(d) : '');
  const nl = (d) => (unit ? '\n' + ind(d) : '');
  const ser = (v, d) => htmlSafeJson(unit ? JSON.stringify(v, null, unit).replace(/\n/g, '\n' + ind(d)) : JSON.stringify(v));
  const member = (k, v, d) => htmlSafeJson(JSON.stringify(k)) + (unit ? ': ' : ':') + ser(v, d);
  let at = skipWs(t, 0), depth = 1;
  const parents = [];
  for (let n = 0; n < path.length; n++, depth++) {
    const o = objectAt(t, at), key = path[n], last = n === path.length - 1;
    const m = o.members.find((x) => x.key === key);
    if (!last && m && t[m.valStart] === '{') { parents.push({ o, m }); at = m.valStart; continue; }
    // 置き換え・消す・足す（足すのが途中の深さなら、残りの道筋を入れ子の object にして足す）
    let v = value;
    if (!last) { if (value === undefined) return t; for (let j = path.length - 1; j > n; j--) v = { [path[j]]: v }; }
    if (m) {
      if (v === undefined) {
        const i = o.members.indexOf(m);
        let s;
        if (o.members.length === 1) {
          if (prune && parents.length) return jsonSet(t, path.slice(0, n), undefined, [], prune);
          s = t.slice(0, o.open) + '{}' + t.slice(o.close + 1);
        } else if (i < o.members.length - 1) s = t.slice(0, m.keyStart) + t.slice(o.members[i + 1].keyStart);
        else s = t.slice(0, o.members[i - 1].valEnd) + t.slice(m.valEnd);
        return s;
      }
      return t.slice(0, m.valStart) + ser(v, depth) + t.slice(m.valEnd);
    }
    if (v === undefined) return t;
    const text = member(key, v, depth);
    if (!o.members.length) return t.slice(0, o.open) + '{' + nl(depth) + text + nl(depth - 1) + '}' + t.slice(o.close + 1);
    // 並ぶべき順で前にある鍵のうち、今ある最後のものの後に。なければ先頭に
    const pos = order.indexOf(key);
    let prev = null;
    if (pos > 0) for (let j = pos - 1; j >= 0 && !prev; j--) prev = o.members.find((x) => x.key === order[j]) || null;
    if (prev) return t.slice(0, prev.valEnd) + ',' + nl(depth) + text + t.slice(prev.valEnd);
    if (pos < 0) { const lastM = o.members[o.members.length - 1]; return t.slice(0, lastM.valEnd) + ',' + nl(depth) + text + t.slice(lastM.valEnd); }
    return t.slice(0, o.open + 1) + nl(depth) + text + ',' + t.slice(o.open + 1);
  }
  return t;
}

// 拡張 cast の faces・timing の段階の項目を書き換える（extensions/cast.md §2.3「Edits」）。at：cast の object への道筋（索引は
// ['extensions', 'cast']、deck-extensions は ['cast']）。edits：[[欄, 段階の鍵, 値 | undefined, その欄の並び]]。欄がなければ cast の並びに足し、
// 最後の項目を消したら欄ごと消す（書き出しと同じ形）
const CAST_ORDER = ['v', 'form', 'characters', 'roles', 'side', 'faces', 'timing'];
function castWrite(t, at, edits) {
  for (const [f, k, v, order] of edits) {
    let cast = parseJsonStrict(t);
    for (const x of at) cast = isObj(cast) ? cast[x] : undefined;
    if (!isObj(cast)) return t;
    const field = isObj(cast[f]) ? cast[f] : null;
    if (v === undefined) {
      if (!field || !own(field, k)) continue;
      t = Object.keys(field).length === 1 ? jsonSet(t, [...at, f], undefined) : jsonSet(t, [...at, f, k], undefined);
    } else t = field ? jsonSet(t, [...at, f, k], v, order) : jsonSet(t, [...at, f], { [k]: v }, CAST_ORDER);
  }
  return t;
}

// ---------------------------------------------------------------- 字（今の文書が持つ字の範囲）
function fontFacesOf(text, styles) {
  const faces = [];
  for (const s of styles) {
    const css = text.slice(s.cStart, s.cEnd);
    for (const m of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
      const b = m[1];
      const fam = /font-family\s*:\s*(?:"([^"]+)"|'([^']+)'|([^;]+))/.exec(b);
      if (!fam) continue;
      const w = /font-weight\s*:\s*(\d+|normal|bold)/.exec(b);
      const st = /font-style\s*:\s*([a-z]+)/i.exec(b);
      const r = /unicode-range\s*:\s*([^;]+)/.exec(b);
      faces.push({ family: (fam[1] || fam[2] || fam[3]).trim(), w: !w || w[1] === 'normal' ? 400 : w[1] === 'bold' ? 700 : +w[1], style: st ? st[1].toLowerCase() : 'normal', range: r ? parseRange(r[1].trim()) : null });
    }
  }
  return faces;
}
const inRange = (range, c) => range.some(([a, b]) => c >= a && c <= b);
// 見える字だけ（deck-narration の ttsParts は画面に出ないので、字の補いの判定に入れない）
// HTML の見える字（タグを除き、文字参照を戻す。字の補いの判定だけに使う）
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0' };
const textOfHtml = (h) => String(h).replace(/<[^>]*>/g, '').replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (m, x, d, n) => { try { return x ? String.fromCodePoint(parseInt(x, 16)) : d ? String.fromCodePoint(+d) : ENT[n.toLowerCase()] || m; } catch { return m; } });
const shown = (v, out = []) => { if (typeof v === 'string') out.push(v); else if (Array.isArray(v)) v.forEach((x) => shown(x, out)); else if (isObj(v)) for (const [k, x] of Object.entries(v)) { if (!['ttsParts', 'ttsSegments', 'textSegments', 'speaker'].includes(k)) shown(x, out); } return out; };

// ---------------------------------------------------------------- 本体
export async function tierA(original, files, opts = {}) {
  try { return await run(original, files, opts); }
  catch (e) {
    if (e instanceof Refuse) return { ok: false, code: e.code, reason: e.message, details: e.details || null };
    if (e && e.name === 'FormatError') return { ok: false, code: 'unreadable', reason: e.message, details: { code: e.code } };
    throw e;
  }
}

async function run(original, filesIn, opts) {
  const warnings = [];
  const NEW = filesIn instanceof Map ? filesIn : new Map(Object.entries(filesIn || {}));
  const r = await readPortable(original);
  if (r.extractOnly) refuse('extract-only', 'the file can only be extracted (unknown version or feature)');
  if (!r.sourceMatches) refuse('source-mismatch', 'the built slides and their source disagree (sourceSha256): tier A edits are not allowed (§3.4)');
  const ix = r.index, old = r.files;
  const identity = opts.identity || null;
  const docId = identity ? identity.docId : ix.docId;
  if (identity && !(typeof identity.docId === 'string' && RE.docId.test(identity.docId))) refuse('bad-identity', 'identity.docId is not a lowercase UUID');

  let linksNew, linksSet = false;   // 設定のファイルを変えたときの articleLinks（索引にも同じ値を書く。§9C.7）
  let editsNew = null;               // 設定のファイルの metadata.edits が索引と違うとき、その値（§3.6.1。索引と deck-meta に書く）
  // 1. どの原稿が変わったか。段 A の場所だけで済むもの（口述原稿・timeline.json・設定のファイル）のほかは断る
  const changed = [];
  for (const p of new Set([...Object.keys(old), ...NEW.keys()])) {
    if (p === 'audio/manifest.json' || p.startsWith('audio/')) continue;
    const a = own(old, p) ? old[p] : null, b = NEW.get(p) || null;
    if (!a && b && excludedReason(p)) continue;              // 保存するファイルに入らないもの（コメント・控えなど）
    if (eqBytes(a, b)) continue;
    changed.push(p);
  }
  // 本文のファイル（§9C.1：index.article の path・chapters・references）。中身を直しただけなら本文だけを組み直す（opts.article）
  const artIx = isObj(ix.article) ? ix.article : null;
  const ARTICLE_FILES = new Set(artIx ? [...(typeof artIx.path === 'string' ? [artIx.path] : Array.isArray(artIx.chapters) ? artIx.chapters : []), ...(typeof artIx.references === 'string' ? [artIx.references] : [])] : []);
  const articleChanged = changed.filter((p) => ARTICLE_FILES.has(p));
  const outside = changed.filter((p) => !TIER_A_FILES.has(p) && !isAttachPath(p) && !ARTICLE_FILES.has(p));
  if (outside.length) refuse('source-changed', `slide source changed (${outside.join(', ')}): the file must be rebuilt (tier B)`, outside);
  const artGone = articleChanged.filter((p) => !NEW.get(p));
  if (artGone.length) refuse('source-changed', `an article file was removed (${artGone.join(', ')}): the file must be rebuilt (tier B)`, artGone);
  const articleHtml = opts.article && typeof opts.article.html === 'string' ? opts.article.html.replace(/\r\n?/g, '\n') : null;
  if (articleChanged.length && articleHtml === null) refuse('article-changed', `the article changed (${articleChanged.join(', ')}): render it again and pass it (opts.article), or rebuild`, articleChanged);
  if (articleChanged.length && !new RegExp(`^<article id="${ARTICLE_ID}"[\\s>][\\s\\S]*</article>$`).test(articleHtml)) refuse('layout', `opts.article.html is not one <article id="${ARTICLE_ID}"> element`);
  // 添付の変更：スライドの原稿（添付と音声でない文字のファイル）がそのパスを書いていれば、組み立てが読んだかもしれないので組み直す
  const attachChanged = changed.filter((p) => isAttachPath(p));
  if (attachChanged.length) {
    const srcText = Object.keys(old).filter((p) => !isAttachPath(p) && !p.startsWith('audio/') && p !== CFG && /^text\/|json|xml|svg/.test(mimeOf(p))).map((p) => dec.decode(old[p])).join('\n');
    const used = attachChanged.filter((p) => srcText.includes(p));
    if (used.length) refuse('source-changed', `the slide source refers to the changed attachment (${used.join(', ')}): the file must be rebuilt (tier B)`, used);
  }
  if (changed.includes(CFG)) {
    let c;
    try { c = NEW.get(CFG) ? parseJsonStrict(dec.decode(NEW.get(CFG))) : null; } catch (e) { refuse('config-changed', `${CFG}: ${e.message}`); }
    if (!isObj(c) || c.docId !== docId) refuse('config-changed', `${CFG}: docId differs from the document`);
    const cm = isObj(c.metadata) ? c.metadata : dict(), im = isObj(ix.metadata) ? ix.metadata : dict();
    for (const k of Object.keys(cm)) {
      // 編集の記録（§3.6.1）：編集アプリが保存の前に足す（§7.3）。形が合えば、索引の metadata.edits と deck-meta.edits を同じ値に書き換える
      if (k === 'edits' && !deepEqual(cm.edits, im.edits)) {
        const ed = normalizeEdits(cm.edits);
        if (!ed.edits || ed.dropped || !deepEqual(ed.edits, cm.edits)) refuse('config-changed', `${CFG}: metadata.edits is not a list of {by?, note?} (the file must be rebuilt)`);
        editsNew = ed.edits;
        continue;
      }
      const want = k === 'derivedFrom' ? (identity ? identity.derivedFrom : im.derivedFrom) : im[k];
      if (!deepEqual(cm[k], want)) refuse('config-changed', `${CFG}: metadata.${k} differs from the document (the file must be rebuilt)`);
    }
    for (const k of META_RIGHTS) if (k !== 'title' && own(im, k) && !own(cm, k)) refuse('config-changed', `${CFG}: metadata.${k} is missing`);
    // 章の読む順（article。§9C.7）が変われば本文の組み直し（段 B）。つながりの記録（articleLinks）は段 A の場所（§7.2）：索引も同じ値に
    let oc = null;
    try { oc = own(old, CFG) ? parseJsonStrict(dec.decode(old[CFG])) : null; } catch { oc = null; }
    if (!deepEqual(isObj(oc) ? oc.article : undefined, c.article)) refuse('source-changed', `${CFG}: the order of the article's chapters changed: the file must be rebuilt (tier B)`);
    if (own(c, 'articleLinks')) {
      const AL = c.articleLinks, okRec = (r) => isObj(r) && RE.sha256.test(String(r.article)) && RE.sha256.test(String(r.slide));
      if (!isObj(AL) || !Object.values(AL).every((m) => isObj(m) && Object.values(m).every(okRec))) refuse('config-changed', `${CFG}: articleLinks is not {slideKey: {sectionId: {article, slide}}}`);
    }
    linksNew = own(c, 'articleLinks') ? c.articleLinks : undefined;
    linksSet = true;
  }
  if (identity && !changed.includes(CFG) && own(old, CFG)) refuse('config-changed', `${CFG}: the new docId is not in the configuration file`);

  // 2. 口述原稿：変わった段階（表示・注目の演出・拡張の行）
  const text = (m, p) => (m instanceof Map ? (m.get(p) ? dec.decode(m.get(p)) : '') : (own(m, p) ? dec.decode(m[p]) : ''));
  const oldSegs = parseNarration(text(old, 'narration.md')), newSegs = parseNarration(text(NEW, 'narration.md'));
  if (speakerError(newSegs)) refuse('speakers', speakerError(newSegs));
  // 話者の宣言（1.2 §7.2：metadata.speakers・deck-meta.speakers・requires の speakers-v1 は段 A の場所）
  const speakersNew = newSegs.speakers.length ? newSegs.speakers : undefined, speakersChanged = !deepEqual(oldSegs.speakers, newSegs.speakers);
  const oldMap = narrationMap(oldSegs), newMap = narrationMap(newSegs);
  const oldMarks = marksMap(oldSegs), newMarks = marksMap(newSegs);
  const stepKeys = (m) => Object.keys(m).flatMap((s) => Object.keys(m[s]).map((st) => [s, st]));
  const narrChanged = [];
  for (const [s, st] of [...stepKeys(oldMap), ...stepKeys(newMap)]) {
    const k = `${s}:${st}`;
    if (narrChanged.some((x) => x.k === k)) continue;
    if (!deepEqual(oldMap[s]?.[st], newMap[s]?.[st])) narrChanged.push({ k, s, st });
  }
  const marksChanged = [...new Set([...Object.keys(oldMarks), ...Object.keys(newMarks)])].filter((k) => !deepEqual(oldMarks[k], newMarks[k]));

  // 読める層の div を書き直す段階：表示の文が変わったものと、強調の吹き出しの字（§2.1 の data-mark-label）だけが変わったもの
  const labelsIn = (m, k) => (m[k] || []).filter((b) => b.label).map((b) => [b.id, b.label]);
  const readChanged = narrChanged.concat(marksChanged.filter((k) => !narrChanged.some((x) => x.k === k) && !deepEqual(labelsIn(oldMarks, k), labelsIn(newMarks, k)))
    .map((k) => { const at = k.lastIndexOf(':'); return { k, s: k.slice(0, at), st: k.slice(at + 1) }; }));
  // 話者の名前だけが変わった段階（読める層に名前が出る。§2.1）
  if (speakersChanged) {
    const namesIn = (sg) => sg && sg.turns.map((t) => t.speakerName ?? null);
    for (const sg of newSegs) {
      const k = `${sg.slideKey}:${sg.stepKey}`;
      if (!readChanged.some((x) => x.k === k) && !deepEqual(namesIn(oldSegs.find((x) => x.slideKey === sg.slideKey && x.stepKey === sg.stepKey)), namesIn(sg))) readChanged.push({ k, s: sg.slideKey, st: sg.stepKey });
    }
  }

  // 3. 秒数の上書き（deck-timing は timeline.json そのもの。§5.5 の長さは実行系が上書きから計算する）
  const timing = (m) => {
    const t = text(m, 'timeline.json');
    if (!t) return dict();
    let v;
    try { v = JSON.parse(t); } catch (e) { refuse('timeline', `timeline.json: ${e.message}`); }
    if (!isObj(v)) refuse('timeline', 'timeline.json is not an object');
    return v;
  };
  const oldT = timing(old), newT = timing(NEW);
  const timingChanged = [...new Set([...Object.keys(oldT), ...Object.keys(newT)])].filter((k) => !deepEqual(oldT[k], newT[k]));

  // 4. 音声の記録：作業場所の audio/manifest.json（展開したフォルダと同じ形）から、書き出しと同じ規則で
  const oldAudio = isObj(ix.audio) ? ix.audio : dict();
  let man = dict();
  if (NEW.get('audio/manifest.json')) {
    try { const j = parseJsonStrict(dec.decode(NEW.get('audio/manifest.json'))); man = isObj(j.segments) ? j.segments : j; }
    catch (e) { refuse('audio-manifest', `audio/manifest.json: ${e.message}`); }
  }
  const segByKey = new Map(newSegs.map((s) => [`${s.slideKey}:${s.stepKey}`, s]));
  const bytesOf = (p) => NEW.get(p) || (own(old, p) ? old[p] : null);
  const newAudio = dict(), audioChanged = [];
  for (const k of Object.keys(man)) {
    const v = man[k];
    if (!isObj(v) || typeof v.file !== 'string') continue;
    const apath = 'audio/' + v.file;
    if (!bytesOf(apath)) continue;                                  // 組み立てと同じく、ないファイルは使わない
    if (!segByKey.has(k)) continue;                                 // 口述原稿ごと消した段階（下で知らせる）
    if (!(typeof v.dur === 'number' && v.dur > 0)) continue;
    const o = oldAudio[k];
    if (o && o.file === apath && eqBytes(NEW.get(apath) || old[apath], old[apath]) && deepEqual(JSON.parse(manifestFromAudio({ [k]: o }, { index: ix })).segments[k], JSON.parse(JSON.stringify(v)))) {
      newAudio[k] = o;   // 変わっていない記録はそのまま（口述原稿が変わった段階は inputHash が合わなくなり、古いと分かる。§5.4）
      continue;
    }
    const rcd = { file: apath, dur: v.dur, cues: v.sync === 'none' ? [] : (v.cues || []), sync: v.sync || 'auto', kind: v.kind || 'tts' };
    if (typeof v.inputHash === 'string' && RE.sha256.test(v.inputHash)) rcd.inputHash = v.inputHash;
    else if (own(v, 'inputHash') && v.inputHash === null) rcd.inputHash = null;
    else rcd.inputHash = await inputHash(segByKey.get(k));
    if (rcd.kind === 'tts') rcd.recipe = isObj(v.recipe) ? v.recipe : { engine: String(v.engine || 'unknown'), model: 'unknown', voice: {}, seed: null, dictionary: null, processing: 'unknown' };
    if (v.digest) rcd.recipeDigest = String(v.digest);
    if (typeof v.processing === 'string') rcd.processing = v.processing;
    if (isOffset(v.startOffset) && v.startOffset > 0) rcd.startOffset = v.startOffset;
    copyUnknown(rcd, o, KNOWN.audio);
    newAudio[k] = rcd;
    audioChanged.push(k);
  }
  for (const k of Object.keys(oldAudio)) if (!own(newAudio, k)) audioChanged.push(k);
  // 拡張 cast（extensions/cast.md §2.3「Edits」）：キャラクター（設定のファイルの extensions.cast：form・roles・side・characters）が変われば
  // 配置が変わるので段 B。台本と音声の変更は段 A のまま、下（6）でその段階の faces と timing を書き直す
  {
    const cfgCast = (b) => { if (!b) return undefined; try { const c = parseJsonStrict(dec.decode(b)); return isObj(c) && isObj(c.extensions) ? c.extensions.cast : undefined; } catch { return undefined; } };
    const before = cfgCast(own(old, CFG) ? old[CFG] : null), after = cfgCast(NEW.has(CFG) ? NEW.get(CFG) : own(old, CFG) ? old[CFG] : null);
    if (!deepEqual(before, after)) refuse('cast', `the characters (extensions.cast in ${CFG}) changed, which changes the layout: the file must be rebuilt (tier B)`);
    // 話者の宣言が変わって、キャラクターのいる側が変わるとき（cast.speakers。§2.4）も
    if (speakersChanged && !deepEqual(castLayout(after, oldSegs.speakers), castLayout(after, newSegs.speakers))) refuse('cast', 'the speakers changed, which changes the sides with a character: the file must be rebuilt (tier B)');
  }
  // 段階の口述原稿をまるごと消したら、その音声の記録と塊も消す（§5.4。知らせる）。直しただけの段階の音声は残す（古いと分かる）
  const audioRemoved = Object.keys(oldAudio).filter((k) => !segByKey.has(k));
  for (const k of audioRemoved) warnings.push(`the narration of "${k}" was removed, so its audio was removed too (record and audio data)`);

  // 5. 原稿のファイル・塊・sourceSha256（変わっていない塊はそのまま。新しい中身は sha256 の先頭 32 字を id に）
  const finalFiles = dict();
  for (const p of Object.keys(old)) if (!p.startsWith('audio/') && (NEW.has(p) || (!TIER_A_FILES.has(p) && !isAttachPath(p)))) finalFiles[p] = NEW.get(p) || old[p];
  for (const p of changed) if (!own(finalFiles, p) && NEW.get(p)) finalFiles[p] = NEW.get(p);
  for (const a of Object.values(newAudio)) {
    for (const f of [a.file, ...(Array.isArray(a.alternatives) ? a.alternatives.map((x) => x.file) : [])]) {
      const b = bytesOf(f);
      if (!b) refuse('layout', `audio file ${f} is missing`);
      finalFiles[f] = b;
    }
  }
  // 添付の一覧（index.attachments）：設定のファイルの役割と題から、書き出しと同じ規則で（kit/core/attachments.mjs）。上限を超える・名前が正しくない
  // 添付は段 A でも入れない（断る。編集器は書く前に止める）
  let cfgNew = null, cfgText = null;
  try { const cb = NEW.get(CFG) || (own(old, CFG) ? old[CFG] : null); cfgText = cb ? dec.decode(cb) : null; cfgNew = cfgText !== null ? parseJsonStrict(cfgText) : null; } catch { cfgNew = null; }
  const oldAttach = Array.isArray(ix[FORMAT.ATTACH_KEY]) ? ix[FORMAT.ATTACH_KEY] : null;
  // 中身の検査（§3.8。kit/core/attach-content.mjs）：足した・中身の変わった・記録（役割・題など）の変わった添付だけを、書き出しと同じく入れない（断る）。
  // 前からあって中身も記録も変わらないもの（keep）は、口述原稿だけの保存などで落とさずにそのまま残し、条件に合わなければ知らせる
  const oldRec = new Map((oldAttach || []).filter((c) => isObj(c) && typeof c.path === 'string').map((c) => [c.path, c]));
  const cfgList = isObj(cfgNew) && Array.isArray(cfgNew[FORMAT.ATTACH_KEY]) ? cfgNew[FORMAT.ATTACH_KEY].filter((c) => isObj(c) && typeof c.path === 'string') : null;
  const recOf = (p) => (cfgList ? cfgList.find((c) => c.path === p) || null : oldRec.get(p) || null);
  const keep = new Set(), aFiles = [];
  for (const p of Object.keys(finalFiles).filter(isAttachPath)) {
    const b = finalFiles[p], f = { path: p, size: b.length, head: b.subarray(0, 64) };   // head：音声・動画を中身で見分ける
    const same = own(old, p) && eqBytes(b, old[p]) && deepEqual(recOf(p), oldRec.get(p) || null);
    const insp = await inspectAttachment(p, b);
    if (same) {
      keep.add(p);
      const role = (oldRec.get(p) || {}).role;
      for (const x of [nameProblem(p), ATTACH_ROLES.includes(role) ? roleProblem(p, role) : null, ...insp.problems].filter(Boolean)) {
        if (blocking(x)) warnings.push(`${problemText(x).replace(/; not included$/, '')}; kept unchanged from the opened file (remove it or replace it)`);
      }
    } else f.problems = insp.problems;
    aFiles.push(f);
  }
  const aPlan = planAttachments(aFiles, cfgNew, { carry: oldAttach, keep });
  const aDropped = aFiles.filter((f) => !aPlan.include.includes(f.path));
  if (aDropped.length) refuse('attachments', aPlan.problems.filter((x) => aDropped.some((f) => f.path === x.path)).map(problemText).join('; ') || 'attachments over the limits', aDropped.map((f) => f.path));
  for (const x of aPlan.problems) if (x.code !== 'attachMissing' || attachChanged.length || changed.includes(CFG)) warnings.push(problemText(x));
  const carryBy = new Map((oldAttach || []).filter((c) => isObj(c) && typeof c.path === 'string').map((c) => [c.path, c]));
  const attachList = aPlan.list.map((e) => copyUnknown(e, carryBy.get(e.path), ATTACH_KNOWN));
  const attachDiff = !deepEqual(attachList, oldAttach || []) && !(attachList.length === 0 && !own(ix, FORMAT.ATTACH_KEY));
  // §3.3：設定のファイルの attachments は index.attachments と同じに（段 A の場所：attachment records。§7.2）。一覧に出ないもの（役割・題のないもの）の
  // 項目は 1 ファイルの設定のファイルには残さない（作業場所のものは呼び手が config で書き直せる）
  let configText = null;
  if (isObj(cfgNew) && own(finalFiles, CFG) && ((own(cfgNew, FORMAT.ATTACH_KEY) && !deepEqual(cfgNew[FORMAT.ATTACH_KEY], attachList)) || (attachDiff && !own(cfgNew, FORMAT.ATTACH_KEY)))) {
    // ほかの項目（ほかの作り手の項目も）はバイトのまま（§3.3。kit/core/config-file.mjs）
    configText = updateConfig(cfgText, { [FORMAT.ATTACH_KEY]: attachList.length ? attachList : undefined });
    finalFiles[CFG] = new TextEncoder().encode(configText);
  }

  const paths = Object.keys(finalFiles).sort(cmpCodePoint);
  const oldSha = (p) => (own(ix.files, p) && eqBytes(finalFiles[p], old[p]) ? ix.blobs[ix.files[p]].sha256 : null);
  const shas = dict();
  for (const p of paths) shas[p] = oldSha(p) || await sha256Hex(finalFiles[p]);
  const srcSha = await sourceSha256(Object.fromEntries(paths.filter((p) => !p.startsWith('audio/')).map((p) => [p, shas[p]])));
  const idBySha = new Map(Object.entries(ix.blobs).map(([id, b]) => [b.sha256, id]));
  const fileMap = dict(), blobs = dict(), newChunks = [];
  for (const p of paths) {
    const keep = own(ix.files, p) && eqBytes(finalFiles[p], old[p]) ? ix.files[p] : null;
    const id = keep || idBySha.get(shas[p]) || shas[p].slice(0, 32);
    fileMap[p] = id;
    if (own(blobs, id)) continue;
    if (own(ix.blobs, id)) {
      if (ix.blobs[id].sha256 !== shas[p]) refuse('layout', `blob id collision at ${id}`);
      blobs[id] = ix.blobs[id];
      continue;
    }
    const b = finalFiles[p], ids = [], n = Math.max(1, Math.ceil(b.length / LIMITS.chunkBytes));
    for (let j = 0; j < n; j++) {
      ids.push(`${BP}${id}-${j}`);
      newChunks.push(`<script type="application/octet-stream" id="${BP}${id}-${j}">${toBase64(b.subarray(j * LIMITS.chunkBytes, (j + 1) * LIMITS.chunkBytes))}</script>`);
    }
    blobs[id] = { mime: p.startsWith('audio/') ? (mimeOf(p) === 'application/octet-stream' ? 'audio/mpeg' : mimeOf(p)) : isAttachPath(p) ? attachmentMime(p) : mimeOf(p), bytes: b.length, sha256: shas[p], chunks: ids };
    idBySha.set(shas[p], id);
  }
  // 参照されなくなった塊。実行系が別の場所から <scheme><id> で参照していれば残す（ほかの書き手の文書）
  const L = scanLayout(original);
  if (L.dupBlocks.size) refuse('layout', `duplicate runtime blocks: ${[...L.dupBlocks].join(', ')}`);
  for (const b of BLOCKS) if (!L.blocks.has(b) || !L.blocks.get(b).hasEnd) refuse('layout', `runtime block ${b} not found`);
  if (!L.index) refuse('layout', 'index element not found');
  const blockText = (id) => original.slice(L.blocks.get(id).cStart, L.blocks.get(id).cEnd);
  const dropped = Object.keys(ix.blobs).filter((id) => !own(blobs, id));
  for (const id of dropped) {
    const ref = SCHEME + id, count = (s) => s.split(ref).length - 1;
    const outsideRefs = count(original) - count(blockText('deck-audio')) - count(original.slice(L.index.start, L.index.end));
    if (outsideRefs > 0) { blobs[id] = ix.blobs[id]; warnings.push(`blob ${id} is no longer in files but the runtime refers to it; kept`); }
  }

  // 6. 索引：変わった項目だけを書き換える（ほかの項目・知らない項目はバイトのまま）
  let ixText = original.slice(L.index.cStart, L.index.cEnd);
  const ixOrig = ixText;
  const setIx = (path, v, order) => { ixText = jsonSet(ixText, path, v, order || (path.length === 1 ? INDEX_ORDER : [])); };
  if (srcSha !== ix.sourceSha256) setIx(['sourceSha256'], srcSha);
  if (!deepEqual(fileMap, ix.files)) setIx(['files'], fileMap);
  if (!deepEqual(Object.keys(blobs).sort(), Object.keys(ix.blobs).sort())) setIx(['blobs'], blobs);
  const hasAudio = Object.keys(newAudio).length > 0;
  const req = Array.isArray(ix.requires) ? ix.requires.slice() : [];
  if (hasAudio && !req.includes('audio-v1')) req.push('audio-v1');
  if (!hasAudio && req.includes('audio-v1')) req.splice(req.indexOf('audio-v1'), 1);
  if (needsSpeakers(newSegs) !== req.includes('speakers-v1')) { if (needsSpeakers(newSegs)) req.push('speakers-v1'); else req.splice(req.indexOf('speakers-v1'), 1); }
  if (!deepEqual(req, ix.requires)) setIx(['requires'], req);
  if (speakersChanged) setIx(['metadata', 'speakers'], speakersNew, [...KNOWN.metadata]);
  if (attachDiff) setIx([FORMAT.ATTACH_KEY], attachList.length ? attachList : undefined);
  if (linksSet && !deepEqual(linksNew, own(ix, 'articleLinks') ? ix.articleLinks : undefined)) setIx(['articleLinks'], linksNew, [...INDEX_ORDER, 'article', 'articleLinks']);
  if (!hasAudio) { if (own(ix, 'audio')) setIx(['audio'], undefined); }
  else if (!own(ix, 'audio')) setIx(['audio'], newAudio);
  else for (const k of audioChanged) setIx(['audio', k], own(newAudio, k) ? newAudio[k] : undefined, Object.keys(newAudio));
  if (editsNew) setIx(['metadata', 'edits'], editsNew, [...KNOWN.metadata]);
  if (identity) {
    setIx(['docId'], identity.docId);
    if (identity.derivedFrom) setIx(['metadata', 'derivedFrom'], identity.derivedFrom, [...KNOWN.metadata]);
    else if (isObj(ix.metadata) && own(ix.metadata, 'derivedFrom')) setIx(['metadata', 'derivedFrom'], undefined);
    // 新しい docId の教材は写しではない（§3.1）：書き出しの印を外す
    if (own(ix, 'exportedFrom')) setIx(['exportedFrom'], undefined);
  }
  // 拡張の行から作る拡張（§9A）：変わった行から作られる項目（段階の鍵の項目）だけを書き換える。ほかの項目（v・段階の鍵でない項目・
  // 行から作られていない段階の項目・ほかの拡張）はバイトのまま。行がすべてなくなり v のほかに何も残らない拡張は消す（書き出しと同じ）
  const exOld = extensionsFrom(oldSegs), exNew = extensionsFrom(newSegs), exCur = isObj(ix.extensions) ? ix.extensions : dict();
  const exChanged = [...new Set([...Object.keys(exOld), ...Object.keys(exNew)])].filter((n) => !deepEqual(exOld[n], exNew[n]));
  const exNow = () => parseJsonStrict(ixText).extensions;
  for (const n of exChanged) {
    const o = isObj(exOld[n]) ? exOld[n] : dict(), w = isObj(exNew[n]) ? exNew[n] : null, cur = exCur[n];
    if (!isObj(cur)) {                                   // まだない拡張：行から作ったものをそのまま足す
      if (!w) continue;
      if (!isObj(exNow())) setIx(['extensions'], { [n]: w });
      else setIx(['extensions', n], w, [...Object.keys(exCur), ...exChanged]);
      continue;
    }
    const gone = (k) => !(w && own(w, k));
    const steps = [...new Set([...Object.keys(o), ...Object.keys(w || {})])].filter((k) => RE.stepKey.test(k) && !deepEqual(o[k], w ? w[k] : undefined));
    if (!w && Object.keys(cur).filter((k) => !(steps.includes(k) && gone(k))).every((k) => k === 'v')) { setIx(['extensions', n], undefined); continue; }
    for (const k of steps) setIx(['extensions', n, k], gone(k) ? undefined : w[k], [...Object.keys(w || {}), ...Object.keys(cur)]);
  }
  if (exChanged.length && isObj(exNow()) && !Object.keys(exNow()).length) setIx(['extensions'], undefined);
  // 拡張 cast（extensions/cast.md §2.3「Edits」）：台本が変わった段階の faces と、音声が変わった段階の timing を書き直す（索引と、下で deck-extensions も）。
  // ほかの段階の項目とキャラクターはバイトのまま
  const castIx = isObj(ix.extensions) && isObj(ix.extensions.cast) ? ix.extensions.cast : null;
  const castEdits = [];   // [[欄, 段階の鍵, 値 | undefined, 並び]]
  if (castIx) {
    const oldFaces = isObj(castIx.faces) ? castIx.faces : dict(), newFaces = castFaces(newSegs);
    for (const k of [...new Set([...Object.keys(oldFaces), ...Object.keys(newFaces)])]) if (!deepEqual(oldFaces[k], newFaces[k])) castEdits.push(['faces', k, newFaces[k], Object.keys(newFaces)]);
    if (castIx.form) {
      const oldTiming = isObj(castIx.timing) ? castIx.timing : dict(), newTiming = dict();
      for (const k of Object.keys(newAudio)) {
        if (!audioChanged.includes(k)) { if (own(oldTiming, k)) newTiming[k] = oldTiming[k]; continue; }
        const b = bytesOf(newAudio[k].file), seg = segByKey.get(k);
        if (!b) continue;
        const t = stepTiming({ entry: isObj(man[k]) ? man[k] : null, bytes: b, turnCount: seg ? seg.turns.length : 0, dur: newAudio[k].dur });
        newTiming[k] = { audio: t.sha256, ...(t.turns ? { turns: t.turns } : {}), ...(t.mouth ? { mouth: t.mouth } : {}) };
      }
      for (const k of [...new Set([...audioChanged, ...Object.keys(oldTiming).filter((x) => !own(newAudio, x))])]) if (!deepEqual(oldTiming[k], newTiming[k])) castEdits.push(['timing', k, newTiming[k], Object.keys(newTiming)]);
    }
    ixText = castWrite(ixText, ['extensions', 'cast'], castEdits);
  }
  const newIndex = parseJsonStrict(ixText);

  // 7. 実行系の JSON：変わった段階の項目だけ
  const blockEdits = new Map();
  const edit = (id, fn) => { const cur = blockEdits.has(id) ? blockEdits.get(id) : blockText(id); blockEdits.set(id, fn(cur)); };
  for (const { s, st } of narrChanged) edit('deck-narration', (t) => {
    const v = newMap[s]?.[st];
    if (v !== undefined && !own(parseJsonStrict(t), s)) return jsonSet(t, [s], { [st]: v }, Object.keys(newMap));
    return jsonSet(t, [s, st], v, newMap[s] ? Object.keys(newMap[s]) : [], true);
  });
  for (const k of marksChanged) edit('deck-marks', (t) => jsonSet(t, [k], newMarks[k], Object.keys(newMarks)));
  for (const k of timingChanged) edit('deck-timing', (t) => jsonSet(t, [k], newT[k], Object.keys(newT)));
  const deckAudio = (a) => { const id = fileMap[a.file]; return { src: SCHEME + id, mime: blobs[id].mime, dur: a.dur, cues: a.sync === 'none' ? [] : a.cues, ...(a.sync && a.sync !== 'auto' ? { sync: a.sync } : {}), ...(isOffset(a.startOffset) && a.startOffset > 0 ? { startOffset: a.startOffset } : {}),
    // 記録の kind を写す（組み立てと同じ。dry-run の無音には付けない。format spec §7.3）
    ...(['tts', 'recorded', 'imported'].includes(a.kind) && !(a.recipe && a.recipe.engine === 'dry-run') ? { kind: a.kind } : {}) }; };
  // 拡張 cast：索引と同じ faces・timing の項目を deck-extensions にも
  if (castEdits.length) {
    if (!L.blocks.has('deck-extensions') || !L.blocks.get('deck-extensions').hasEnd) refuse('layout', 'runtime block deck-extensions not found (the file has characters)');
    edit('deck-extensions', (t) => castWrite(t, ['cast'], castEdits));
  }
  for (const k of audioChanged) edit('deck-audio', (t) => jsonSet(t, [k], own(newAudio, k) ? deckAudio(newAudio[k]) : undefined, Object.keys(newAudio)));
  if (srcSha !== ix.sourceSha256) edit('deck-meta', (t) => jsonSet(t, ['sourceSha256'], srcSha));
  if (identity) edit('deck-meta', (t) => jsonSet(t, ['docId'], identity.docId));
  if (speakersChanged) edit('deck-meta', (t) => jsonSet(t, ['speakers'], speakersNew, Object.keys(parseJsonStrict(t))));
  if (editsNew) edit('deck-meta', (t) => jsonSet(t, ['edits'], editsNew, ['format', 'version', 'contracts', 'player', 'generator', 'docId', 'title', 'lang', 'portable', 'sourceSha256', 'tracking', 'completion', 'license', 'copyright', 'attribution', 'creators', 'edits', 'offer']));

  // 8. 字の補い：変わった段階の表示の字のうち、今の文書の字（@font-face）が持たないもの
  let supplement = null, uncovered = '';
  const lang = (r.deckMeta && r.deckMeta.lang) || (isObj(ix.metadata) && ix.metadata.lang) || 'ja';
  const need = new Set();
  for (const { s, st } of narrChanged) for (const x of shown(newMap[s]?.[st])) for (const ch of x) if (ch.codePointAt(0) >= 0x20) need.add(ch.codePointAt(0));
  if (speakersChanged) for (const p of newSegs.speakers) for (const ch of p.name) need.add(ch.codePointAt(0));   // 字幕の頭に出す名前の字
  // 本文を組み直したとき：前の本文になかった字（前の本文の字は、組み立てが字を選んだときにあった字）
  const bookLoc = articleChanged.length ? (L.readable && L.readable.book) : null;
  const oldBookChars = new Set();
  if (articleChanged.length) {
    if (!bookLoc || L.readable.dupBook) refuse('layout', `the readable layer has no single <article id="${ARTICLE_ID}">`);
    for (const ch of textOfHtml(original.slice(bookLoc.cStart, bookLoc.cEnd))) oldBookChars.add(ch.codePointAt(0));
    for (const ch of textOfHtml(articleHtml)) { const c = ch.codePointAt(0); if (c >= 0x20 && !oldBookChars.has(c)) need.add(c); }
  }
  if (need.size) {
    const have = fontFacesOf(original, L.styles);
    // 範囲（unicode-range）のない字（字を絞り込んだもの）は、元の口述原稿の字だけを持つとみなす（足りなければ補う。多めに足すことはあっても欠けない）
    const known = new Set();
    for (const x of shown(parseJsonStrict(blockText('deck-narration')))) for (const ch of x) known.add(ch.codePointAt(0));
    for (const c of oldBookChars) known.add(c);
    const covered = (c, family, w, style) => have.some((f) => f.family === family && f.w === w && f.style === style && (f.range ? inRange(f.range, c) : known.has(c)));
    // 補う字体（§7.2「その字が要る、埋め込んだどの字体にも」）：組み立てと同じ決まりで、その字を組む字体のうち文書が埋め込んでいるもの全部。
    // 日本語の教材は和文の字体（BIZ UDPゴシック・明朝・選んだ和文の字体）のどれにも。英語などは Source Sans 3 が持つ字なら Source Sans 3 と
    // 埋め込んだ英語の字体、ラテン文字より後ろの字なら埋め込んだ和文の字体（明朝で組む字幕・本文にも補う。v0.6.6 まではゴシックと Source Sans 3 だけだった）
    const JA = isJapanese(lang);
    const embeddedFams = [...new Set(have.map((f) => f.family))];
    const groupOf = (fam) => { const x = fontByFamily(fam); return x ? x.group : null; };
    const keyOf = (fam) => Object.keys(FONTS).find((k) => FONTS[k].family === fam) || fam;
    // 補いのない字体の知らせに使う、その字の既定の字体
    const defaultFam = (c) => (JA || !inSansOf(c) ? FONTS.biz.family : FONTS.sans3.family);
    // 補うのは、文書が埋め込んでいる字（同じ family・weight・style）だけ（§7.2。400 だけを埋め込んだ文書には 400 だけ）
    const embedded = (family) => { const m = new Map(); for (const f of have) if (f.family === family) m.set(`${f.w}/${f.style}`, { w: f.w, style: f.style }); return [...m.values()]; };
    // 字の分割ファイルの一覧（key：FONTS の名前か FONT_LIST の family）。字の元がない・その字体を持たない（1 ファイル版の編集アプリは明朝を持たない）なら null
    const facesCache = new Map();
    const facesOf = (key) => {
      if (!opts.fonts) return null;
      if (!facesCache.has(key)) { let v = null; try { v = opts.fonts.faces(key) || null; } catch { v = null; } facesCache.set(key, v && v.length ? v : null); }
      return facesCache.get(key);
    };
    const sans = JA ? null : facesOf('sans3');
    const inSansOf = (c) => !!sans && sans.some((f) => inRange(f.range, c));
    const targetsOf = (c) => {
      if (JA) return embeddedFams.filter((fam) => groupOf(fam) === 'ja');
      if (inSansOf(c)) return embeddedFams.filter((fam) => groupOf(fam) === 'en');
      return c > LATIN_MAX ? embeddedFams.filter((fam) => groupOf(fam) === 'ja') : [];
    };
    // 分割ファイルのうち字 c を持つもの：同じ太さ、なければいちばん近い太さ（同じ近さなら細いほう）
    const source = (list, w, c) => {
      const hit = list.filter((x) => inRange(x.range, c));
      return hit.sort((a, b) => Math.abs(a.w - w) - Math.abs(b.w - w) || a.w - b.w)[0] || null;
    };
    const add = [], seen = new Map(), missing = [], noFace = new Set();
    for (const c of [...need].sort((a, b) => a - b)) {
      if (!JA && !inSansOf(c) && c <= LATIN_MAX) continue;
      const fams = targetsOf(c);
      if (!fams.length) { if (!have.some((f) => f.range && inRange(f.range, c))) noFace.add(defaultFam(c)); continue; }
      for (const fam of fams) for (const { w, style } of embedded(fam)) {
        if (covered(c, fam, w, style)) continue;
        const list = facesOf(keyOf(fam));
        // 字のソースがないとき：元の口述原稿にもあった字で、文書の字が持たないものは、組み立てのときの字のソースにもなかった字
        // （@fontsource の分割ファイルにない「θ」など。組み立ては口述原稿の字を持つ分割ファイルをみな埋め込む）。補えないのは前と同じなので数えない
        // （ソースがあっても見つからずに補わない。字のソースの有無で結果を変えない）
        if (!list) { if (!known.has(c) && !missing.includes(c)) missing.push(c); continue; }
        const f = source(list, w, c);
        if (!f) { if (!known.has(c) && !missing.includes(c)) missing.push(c); continue; }   // どの分割ファイルにもない字（∎ など）
        const id = `${f.file}|${w}|${style}`;
        if (!seen.has(id)) { const x = { f: { ...f, family: fam, w, style }, key: keyOf(fam), chars: [] }; seen.set(id, x); add.push(x); }
        seen.get(id).chars.push(c);
      }
    }
    for (const fam of noFace) warnings.push(`new narration characters need "${fam}", which the document does not embed: no font supplement for them (they use the fonts of the device that opens the file)`);
    // 字の元がない（字体のファイルを持たない編集アプリ）か、元のどの分割ファイルにもない字：断らずに保存し、端末の字体で出る字を名指して知らせる（handoff/font-subset-design-2026-11-05.md の決めごと 3）
    if (missing.length) {
      uncovered = String.fromCodePoint(...missing.sort((a, b) => a - b));
      warnings.push(`${FONT_FALLBACK_WARN}${missing.length} new ${plural(missing.length, 'character')} got no font supplement (no font source has them), so they use the fonts of the device that opens the file: ${uncovered}`);
    }
    if (add.length) {
      // 分割ファイルの並び（組み立てと同じ：字の種類 → 太さ → 分割の順）。同じファイルを別の太さ・style に使うときはその順
      // 字体の順は組み立てと同じ（Source Sans 3 → BIZ UDPゴシック → 明朝 → 選んだ字体：FONT_ORDER）
      const famRank = (fam) => { const i = FONT_ORDER.indexOf(fam); return i < 0 ? FONT_ORDER.length : i; };
      const order = new Map();
      for (const x of add) if (!order.has(x.f.file)) order.set(x.f.file, (facesOf(x.key) || []).findIndex((f) => f.file === x.f.file));
      add.sort((a, b) => famRank(a.f.family) - famRank(b.f.family) || order.get(a.f.file) - order.get(b.f.file) || a.f.w - b.f.w || (a.f.style < b.f.style ? -1 : a.f.style > b.f.style ? 1 : 0));
      // 字の切り出し（opts.fontSubset。あれば）：補いの分割ファイルも、補う字だけに切り出し、unicode-range をその字にする（1 字の直しで 30〜60 KB でなく約 1 KB）
      const cut = typeof opts.fontSubset === 'function' ? await opts.fontSubset() : null;
      let css = '';
      for (const x of add) {
        const b64 = await opts.fonts.load(x.f.file);
        if (cut) {
          const r = cut(fromBase64(b64), [...new Set(x.chars)].sort((a, b) => a - b), x.f.file);
          if (!r.cps.length) { x.skip = true; continue; }
          x.f = { ...x.f, range: r.cps.reduce((o, c) => { const l = o[o.length - 1]; if (l && c === l[1] + 1) l[1] = c; else o.push([c, c]); return o; }, []) };
          css += fontFaceCss(x.f, r.b64);
        } else css += fontFaceCss(x.f, b64);
      }
      // 番号：今ある補いの番号（正準の 10 進）のいちばん大きいものの次、なければ 0
      const nums = L.styles.map((s) => s.id && s.id.startsWith(SUP) ? s.id.slice(SUP.length) : null).filter((x) => x !== null && /^(0|[1-9]\d*)$/.test(x)).map(BigInt);
      const n = nums.length ? nums.reduce((a, b) => (b > a ? b : a)) + 1n : 0n;
      const used = add.filter((x) => !x.skip);
      if (used.length) supplement = { id: SUP + n, files: [...new Set(used.map((x) => x.f.file))], faces: used.map((x) => ({ family: x.f.family, weight: x.f.w, style: x.f.style })),
        chars: [...need].sort((a, b) => a - b).filter((c) => used.some((x) => inRange(x.f.range, c))).map((c) => String.fromCodePoint(c)).join(''), css };
    }
  }

  // 9. 文書に差し込む（後ろから。ほかのバイトはそのまま）
  const ops = [];   // [start, end, text]
  for (const [id, t] of blockEdits) { const b = L.blocks.get(id); if (t !== original.slice(b.cStart, b.cEnd)) ops.push([b.cStart, b.cEnd, t]); }
  if (ixText !== ixOrig) {
    const startTag = original.slice(L.index.start, L.index.cStart);
    const h = await sha256Hex(ixText), oldH = /data-sha256\s*=\s*"([0-9a-f]{64})"/.exec(startTag);
    if (!oldH) refuse('layout', 'index start tag without a quoted data-sha256');
    const at = L.index.start + oldH.index + oldH[0].indexOf(oldH[1]);
    ops.push([at, at + 64, h]);
    ops.push([L.index.cStart, L.index.cEnd, ixText]);
  }
  // 本文（§9C.1）：<article id="egatari-article"> をまるごと置き換える（ほかのバイトはそのまま）
  if (articleChanged.length && original.slice(bookLoc.start, bookLoc.end) !== articleHtml) ops.push([bookLoc.start, bookLoc.end, articleHtml]);
  // 読める層：どのスライドにも当たらない鍵の口述原稿は入れず、知らせる（§2.1。書き出しと同じ）
  const orphans = newSegs.filter((sg) => !L.slideKeys.has(sg.slideKey) && !(L.readable && L.readable.articles.has(sg.slideKey)));
  for (const sg of orphans) warnings.push(`narration for "${sg.slideKey}:${sg.stepKey}" matches no slide; omitted from the readable layer`);
  // 読める層：変わった段階の div（足す・書き直す・消す）
  if (readChanged.length) {
    const R = L.readable;
    if (!R) refuse('layout', `readable layer (#${RD_ID}) not found`);
    const inserts = new Map();
    const newBySlide = new Map();
    for (const sg of newSegs) { if (!newBySlide.has(sg.slideKey)) newBySlide.set(sg.slideKey, []); newBySlide.get(sg.slideKey).push(sg); }
    for (const { k, s, st } of readChanged) {
      const art = R.articles.get(s);
      if (!art) { if (L.slideKeys.has(s)) refuse('layout', `readable layer has no article for slide "${s}"`); continue; }
      if (R.dupArticles.has(s) || art.dupDivs.has(k)) refuse('layout', `readable layer has duplicate entries for "${k}"`);
      const seg = segByKey.get(k), div = art.divs.get(k);
      const html = seg ? readableStep(seg).replace(/\r\n?/g, '\n') : null;
      if (div && html) ops.push([div.start, div.end, html]);
      else if (div) ops.push(original[div.end] === '\n' ? [div.start, div.end + 1, ''] : [div.start - (original[div.start - 1] === '\n' ? 1 : 0), div.end, '']);
      else if (html) {
        const steps = (newBySlide.get(s) || []).slice().sort((a, b) => readableStepOrder(a.stepKey) - readableStepOrder(b.stepKey));
        let after = art.after;
        for (const x of steps) { if (x.stepKey === st) break; const d = art.divs.get(`${s}:${x.stepKey}`); if (d && !narrChanged.some((c) => c.k === `${s}:${x.stepKey}` && !segByKey.has(c.k))) after = d.end; }
        if (!inserts.has(after)) inserts.set(after, []);
        inserts.get(after).push({ o: readableStepOrder(st), html });
      }
    }
    for (const [at, list] of inserts) ops.push([at, at, list.sort((a, b) => a.o - b.o).map((x) => '\n' + x.html).join('')]);
  }
  // 塊
  const dropSet = new Set(Object.keys(ix.blobs).filter((id) => !own(blobs, id)));
  for (const c of L.chunks) {
    const id = RE.chunkId.exec(c.id)[1];
    if (!dropSet.has(id)) continue;
    ops.push(original[c.end] === '\n' ? [c.start, c.end + 1, ''] : [c.start - (original[c.start - 1] === '\n' ? 1 : 0), c.end, '']);
  }
  if (newChunks.length) {
    const kept = L.chunks.filter((c) => !dropSet.has(RE.chunkId.exec(c.id)[1]));
    const at = kept.length ? Math.max(...kept.map((c) => c.end)) : L.index.end;
    ops.push([at, at, '\n' + newChunks.join('\n')]);
  }
  // 字の補い：字の <style>（@font-face を持つもの・前の補い）のうち最後のものの後（§7.2）。なければ </head> の前
  if (supplement) {
    const fontStyles = L.styles.filter((s) => (s.id && s.id.startsWith(SUP)) || /@font-face/i.test(original.slice(s.cStart, s.cEnd)));
    const at = fontStyles.length ? Math.max(...fontStyles.map((s) => s.end)) : L.headEnd;
    if (at == null) refuse('layout', 'no place for a font supplement (no font style and no </head>)');
    ops.push([at, at, `\n<style id="${supplement.id}">\n${supplement.css}</style>`]);
  }
  ops.sort((a, b) => b[0] - a[0] || b[1] - a[1]);
  for (let i = 1; i < ops.length; i++) if (ops[i][1] > ops[i - 1][0] && ops[i][0] !== ops[i][1]) refuse('layout', 'overlapping edits');
  let html = original;
  for (const [s, e, t] of ops) html = html.slice(0, s) + t + html.slice(e);

  // 10. 確かめ：読み直して、索引・塊・sourceSha256 が合うこと
  let back;
  try { back = await readPortable(html); } catch (e) { refuse('verify', `the edited file does not read back: ${e.message}`); }
  if (!back.sourceMatches) refuse('verify', 'the edited file does not read back with a matching sourceSha256');
  const me = back.deckMeta ? validateDeckMeta(back.deckMeta, { preDraft: back.preDraft }) : ['no deck-meta'];
  if (me.length) refuse('verify', me.join('; '));
  if (back.index.docId !== docId || back.deckMeta.docId !== docId) refuse('verify', 'docId was not kept');
  return {
    ok: true, html, index: newIndex, deckMeta: back.deckMeta, warnings: [...warnings], ...(configText !== null ? { config: configText } : {}),
    changes: {
      files: changed, article: articleChanged, narration: narrChanged.map((x) => x.k), marks: marksChanged,
      labels: marksChanged.filter((k) => labelsIn(newMarks, k).some((x) => !labelsIn(oldMarks, k).some((o) => deepEqual(o, x)))),   // 吹き出しが増えたか変わった段階（消しただけは入れない）
      timing: timingChanged, audio: audioChanged,
      extensions: exChanged, attachments: attachDiff || attachChanged.length > 0, blobsAdded: newChunks.length ? Object.keys(blobs).filter((id) => !own(ix.blobs, id)) : [], blobsDropped: [...dropSet],
      supplement: supplement ? { id: supplement.id, files: supplement.files.map((f) => String(f).split(/[\\/]/).pop()), faces: supplement.faces, chars: supplement.chars } : null,
      uncovered,
      identity: !!identity, unchanged: html === original,
    },
  };
}

// 段 A の場所の一覧（試験と、ほかの道具が「どこが変わってよいか」を知るため）
export const TIER_A_REGIONS = Object.freeze({ blocks: BLOCKS, index: IX_ID, chunkPrefix: BP, readable: RD_ID, supplementPrefix: SUP, files: [...TIER_A_FILES], filePrefixes: [FORMAT.ATTACH_DIR + '/'] });
export { splitKey, objectAt as jsonObjectAt };
