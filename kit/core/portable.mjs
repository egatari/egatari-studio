// 持ち運べるデッキの形式（format spec 1.0。名前と場所は kit/core/format.mjs）の入れ物：書き出し・読み取り・検査・再生専用の派生。
// Node にもブラウザにも依存しない（node: の読み込みなし。SHA-256 は Web Crypto の crypto.subtle、Node 22 以上とブラウザで動く）
//
//   exportPortable(env, deck.html, opts)  組み立て（build-core）の読み込みを記録して依存の閉包を取り、持ち運べる 1 ファイルの文字列を作る
//   readPortable(text | bytes, opts)    文字列として読む（何も実行しない）。索引・ハッシュ・塊・上限・パスを検査し、メモリ上のフォルダを返す
//   playOnly(text)                     再生専用の派生（§3.7）：索引と、実行系が参照しない塊を除く
//   exportedState(index, folderSha, {sourceMatches})  書き出しの印（exportedFrom、§3.1）から、書き出しの後に写し・フォルダのどちらを直したか
//   validateIndex(index)               索引の形（仕様の写し（FORMAT.VENDOR_DIR）の schema と同じ規則。依存なし）→ エラーの配列
//   checkArchivePaths(paths)           パスの規則（§3.3）→ エラーの配列
//   parseJsonStrict(text, opts)        同じ名前の重複を断る JSON の解析（原型のない object を作る）
//
// 鍵で引く表はすべて原型のない object か Map（__proto__ などの鍵で取り違えない）
import { hasSlideSection, startsAsHtml } from './slide-sniff.mjs';
import { boundedParse, PARSE_LIMITS } from './bounded-html.mjs';
import { plural } from './plural.mjs';
import { codeReasons } from './code-scan.mjs';
import { build as coreBuild, jsonScript, MIME, buildBudget, chargedEnv, BuildLimitError, DECK_META_RIGHTS, normalizeOffer, OFFER_MODES, OFFER_FACES, normalizeEdits, editsDroppedWarning } from './build-core.mjs';
import { parseNarration, inputCanonical, segDigestInput, spanLangs, speakerError, needsSpeakers, speakerKeys, parseSpeakerLine, SPEAKER_ID } from './narration-core.mjs';
import { castImagePaths, castImages } from './cast.mjs';
import { FORMAT } from './format.mjs';
import { readLock, vendorDir, resolveComponent, pinsForIndex, versionForSha, VERSION_RE } from './components-lock.mjs';
import { SUBSET_NAME_RE } from './parts2.mjs';
import { readThemesLock, themesVendorDir, themePinsForIndex, excludedFromThemeHash, excludedFromThemeCopy, isThemeLicense } from './themes-lock.mjs';
import { identityBytes, normalizeEol } from './identity-hash.mjs';
import { utf8Length } from './bounded-read-core.mjs';
import { referenceVoices, matchReference, REFERENCE_VOICE_RULE } from './ref-voice.mjs';
import { planAttachments, problemText, attachmentIndexWarnings, isAttachPath, attachMediaProblem, inspectAttachment, blocking, attachmentMime } from './attachments.mjs';
import { isLiveResults } from './live-results.mjs';
import { updateConfig, merge as configMerge } from './config-file.mjs';
import { resolvePlayer, PLAYER } from './player.mjs';
import { policyMeta, policyText, checkFilePolicy, extensionSources } from './file-policy.mjs';
import { exportIds } from './slide-ids.mjs';
import { analyzeSlideIds } from './build-core.mjs';
import { READ_LIMITS } from './bounded-read-core.mjs';
import { READABLE_MARK, readablePartsOf } from './readable-parts.mjs';

// 形式の名前から作る識別子（kit/core/format.mjs だけに名前を書く）
const FID = FORMAT.FORMAT_ID, IX_ID = FORMAT.INDEX_ID, BP = FORMAT.BLOB_PREFIX, SCHEME = FORMAT.URI_SCHEME, CFG = FORMAT.CONFIG_FILE, RD_ID = FORMAT.READABLE_ID;
const reEsc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SRC_RE = new RegExp(`^${reEsc(SCHEME)}([A-Za-z0-9_]{1,32})$`);
const LOG = 'portable';   // 知らせの前置
const RUNTIME_EXT_ID = 'deck-extensions';   // 実行系の拡張のブロック（spec §4。kit/core/live.mjs の LIVE_BLOCK_ID と同じ）

export const FORMAT_VERSION = Object.freeze({ major: 1, minor: 1 });
// contracts は {source} だけ（format spec §7.1。実行系の約束の版 runtime は 1.0 の形で外した：再生器は player が名指す）
export const CONTRACTS = Object.freeze({ source: 1 });
export const FEATURES = Object.freeze(['sources-v1', 'audio-v1', 'speakers-v1']);
// 同梱の再生器が持つ記録の口（Player P6。kit/track.js）：deck-meta.tracking に書く（SCORM 1.2 の包み手はここに scorm12 があるかを見る）
export const TRACKING = Object.freeze(['scorm12', 'postmessage', 'local']);
// generator：ファイルを書いたソフト（Egatari Studio と、その版 = package.json の version）。同梱の再生器は player（kit/core/player.mjs）
export const GENERATOR = 'egatari-studio';
export const GENERATOR_TITLE = 'Egatari Studio';   // 人に見せる名前（generator.title。spec §3.1）
export { PLAYER };
const MiB = 1024 * 1024;
// §11 の推奨の上限（読み手が断ってよい値）と §3.2 の塊の大きさ
export const LIMITS = Object.freeze({
  fileBytes: 100 * MiB, archiveBytes: 128 * MiB, files: 3000, depth: 10, indexBytes: 4 * MiB, fileMax: 32 * MiB,
  chunkChars: 262144, chunkBytes: 196608, chunkMax: 9999, members: 200000, jsonDepth: 64, pathBytes: 1024,
  // 解析の上限（このエディタの決め。§11 の「上限を超えれば断ってよい」）：外側の文書の要素・属性・入れ子（kit/core/bounded-html.mjs）と、
  // 取り出した原稿のファイルに書かれたタグの数（拡張子によらず「<」と英字の並びを数える。編集器が後で組み・調べる原稿の大きさの上限）
  elements: PARSE_LIMITS.elements, attributes: PARSE_LIMITS.attributes, nesting: PARSE_LIMITS.nesting, sourceTags: 500000,
});
// 書き出しで「大きい」と知らせる大きさ（章ごとに分けることを勧める）
export const WARN_BYTES = 30 * MiB;

// 展開したフォルダに unpack が控える、ファイルが記録した部品庫のパーツ（{docId, components: [{name, version, sha256}]}。.cache/ は書き出しに入らない）
export const UNPACKED_RECORD = '.cache/unpacked/components.json';
// その中身（JSON の文字列）。ファイルが部品庫のパーツを記録していなければ null。CLI の unpack と編集アプリの「フォルダに書き出す」が同じものを書く
export function unpackedRecordText(index) {
  const list = index && Array.isArray(index.components) ? index.components : [];
  const recorded = list.filter((c) => c && c.source === 'registry' && typeof c.name === 'string' && typeof c.version === 'string' && typeof c.sha256 === 'string')
    .map((c) => ({ name: c.name, version: c.version, sha256: c.sha256 }));
  return recorded.length ? JSON.stringify({ docId: index.docId, components: recorded }, null, 1) + '\n' : null;
}

export class FormatError extends Error {
  constructor(code, message, details) { super(message); this.name = 'FormatError'; this.code = code; if (details) this.details = details; }
}
const fail = (code, msg, details) => { throw new FormatError(code, msg, details); };
const dict = () => Object.create(null);
const own = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
// バージョンの順（SemVer 2.0.0 §11。VERSION_RE の形：x.y.z と、あれば -pre）。pre のあるものはないものより前
export function cmpSemver(a, b) {
  const [ca, pa] = splitPre(a), [cb, pb] = splitPre(b);
  for (let i = 0; i < 3; i++) if (ca[i] !== cb[i]) return ca[i] < cb[i] ? -1 : 1;
  if (pa === pb) return 0;
  if (pa === null) return 1;
  if (pb === null) return -1;
  const xa = pa.split('.'), xb = pb.split('.');
  for (let i = 0; i < Math.min(xa.length, xb.length); i++) {
    const na = /^\d+$/.test(xa[i]), nb = /^\d+$/.test(xb[i]);
    if (na && nb) { const d = Number(xa[i]) - Number(xb[i]); if (d) return d < 0 ? -1 : 1; continue; }
    if (na !== nb) return na ? -1 : 1;
    if (xa[i] !== xb[i]) return xa[i] < xb[i] ? -1 : 1;
  }
  return xa.length === xb.length ? 0 : (xa.length < xb.length ? -1 : 1);
}
function splitPre(v) {
  const s = String(v), k = s.indexOf('-');
  const core = (k < 0 ? s : s.slice(0, k)).split('.').map(Number);
  return [core, k < 0 ? null : s.slice(k + 1)];
}

// ---------------------------------------------------------------- 文字・バイト・ハッシュ
const enc = new TextEncoder();
export const utf8 = (s) => enc.encode(s);
export { utf8Length };   // UTF-8 のバイト数（kit/core/bounded-read-core.mjs）
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).padStart(2, '0'));
export async function sha256Hex(data) {
  const bytes = typeof data === 'string' ? utf8(data) : data;
  const d = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', bytes));
  let s = ''; for (const b of d) s += HEX[b]; return s;
}
export function toBase64(bytes) {
  if (typeof bytes.toBase64 === 'function') return bytes.toBase64();
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const B64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
// RFC 4648 §4、改行なし。正しくなければ null
export function fromBase64(s) {
  if (!B64.test(s)) return null;
  if (typeof Uint8Array.fromBase64 === 'function') return Uint8Array.fromBase64(s);
  const bin = atob(s), u = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}
// JSON を HTML に入れる形（§2）：< をすべて < に、改行は LF だけ（JSON.stringify は生の改行を出さない）
export const htmlSafeJson = (text) => text.replace(/</g, '\\u003c');
// 文字の位置（code point）の順で比べる（§3.4。JS の既定の並びは UTF-16 の単位なので、サロゲートの位置で順が変わる）
export function cmpCodePoint(a, b) {
  const x = [...a], y = [...b];
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0) - y[i].codePointAt(0);
    if (d) return d;
  }
  return x.length - y.length;
}
// UUID（版 4）。crypto.randomUUID は安全な文脈でしか使えないので、乱数から作る
export function newDocId(rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  const b = rand(16);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => HEX[x]).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
const nonce = () => [...globalThis.crypto.getRandomValues(new Uint8Array(9))].map((x) => HEX[x]).join('');

// ---------------------------------------------------------------- 規則
export const RE = Object.freeze({
  sha256: /^[0-9a-f]{64}$/,
  blobId: /^[A-Za-z0-9_]{1,32}$/,
  chunkId: new RegExp(`^${reEsc(BP)}([A-Za-z0-9_]{1,32})-(0|[1-9][0-9]{0,3})$`),
  stepKey: /^.+:(0|[1-9][0-9]{0,2}|concl)$/s,
  docId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
  feature: /^[a-z0-9-]+$/,
  mime: /^[a-z0-9.+-]+\/[a-z0-9.+-]+$/,
  voice: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/,
  tag: /^[a-z][a-z0-9]*-[a-z0-9-]+$/,
  extName: /^[a-z][a-z0-9]{0,31}$/,
  // 部品庫・テーマ庫の名前（source: registry）：1 つの識別子。読み手が vendor/components/<名前>/<版>/・themes/<名前>/ に結ぶので、パスを書かせない
  registryName: /^[a-z][a-z0-9-]{0,63}$/,
  // 仕様の写しの schema の metadata の lang と同じ（BCP 47 の近似）
  lang: /^(?:(?:[A-Za-z]{2,3}(?:-[A-Za-z]{3}){0,3}|[A-Za-z]{4,8})(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?(?:-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*(?:-[0-9A-WY-Za-wy-z](?:-[A-Za-z0-9]{2,8})+)*(?:-[Xx](?:-[A-Za-z0-9]{1,8})+)?|[Xx](?:-[A-Za-z0-9]{1,8})+|[Ii]-[A-Za-z]+)$/,
});
// 音声の塊に許す MIME（§5.1 と、残すだけのもの）
// 書き手が音声の塊に書く型（§5.1 の 3 つ。拡張子から）。ほかの形式は入れずに知らせる（§3.3 の MUST。読み手の AUDIO_MIME は前のファイルのために広いまま）
export const AUDIO_WRITE_MIME = { '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
export const AUDIO_MIME = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/wave', 'audio/ogg', 'audio/webm', 'audio/aac', 'audio/flac']);
// 原稿のファイルの MIME（build-core の MIME に、文字のファイルを足したもの）
const TEXT_MIME = { html: 'text/html', htm: 'text/html', md: 'text/markdown', tex: 'text/x-tex', txt: 'text/plain', csv: 'text/csv', tsv: 'text/tab-separated-values', yaml: 'text/yaml', yml: 'text/yaml', mjs: 'text/javascript', xml: 'application/xml' };
export function mimeOf(path) {
  const ext = (path.match(/\.([^./]+)$/)?.[1] || '').toLowerCase();
  return TEXT_MIME[ext] || MIME[ext] || 'application/octet-stream';
}

// ---------------------------------------------------------------- パス（§3.3）
const RESERVED = /^(?:CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$/i;
const PROTO = new Set(['__proto__', 'constructor', 'prototype']);
// 既定の大文字小文字の畳み込みの近似：NFC → 大文字 → 小文字 → NFC（ß→ss、ﬁ→fi などの完全な畳み込みを含む）
export const foldPath = (p) => p.normalize('NFC').toUpperCase().toLowerCase().normalize('NFC');
// 1 つのパスの問題（なければ null）
export function pathProblem(p, limits = LIMITS) {
  if (typeof p !== 'string' || !p) return 'empty path';
  if (/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(p)) return 'not valid UTF-8 (lone surrogate)';
  if (p.normalize('NFC') !== p) return 'not NFC';
  if (utf8Length(p) > limits.pathBytes) return `longer than ${limits.pathBytes} bytes`;
  if (p.startsWith('/')) return 'absolute path';
  if (p.includes('\\')) return 'backslash';
  if (/^[A-Za-z]:/.test(p)) return 'drive letter';
  if (/[\u0000-\u001f\u007f-\u009f]/.test(p)) return 'control character';
  if (/[<>:"|?*]/.test(p)) return 'forbidden character (< > : " | ? *)';
  if (p.endsWith('/')) return 'ends with /';
  const segs = p.split('/');
  if (segs.length > limits.depth) return `more than ${limits.depth} segments`;
  for (const s of segs) {
    if (s === '') return 'empty segment';
    if (s === '.' || s === '..') return `segment "${s}"`;
    if (/[. ]$/.test(s)) return 'segment ends in a dot or space';
    if (RESERVED.test(s.split('.')[0].trimEnd())) return `Windows reserved name "${s}"`;
    if (PROTO.has(s)) return `reserved segment "${s}"`;
  }
  return null;
}
// 版管理の制御のフォルダ（.git・.hg・.svn など）。ディスクに書く口（CLI の unpack・編集アプリの「フォルダに書き出す」）は、これを含むパスを書かない：
// 既にある checkout に展開すると、Git の設定やフックが書き換わり、後の git の操作でコードが走る（handoff #189 の 1）。読むこと（ファイルを開く）は断らない
const VCS_DIRS = new Set(['.git', '.hg', '.svn', '.bzr', '_darcs', 'cvs', '.jj', '.pijul']);
export function vcsPathProblem(p) {
  if (typeof p !== 'string') return null;
  // Windows の 8.3 の短い名前 GIT~1 も既存の .git を指す（Git も core.protectNTFS で断る）
  for (const s of p.split('/')) if (VCS_DIRS.has(foldPath(s)) || /^git~\d+$/i.test(s)) return `version control folder "${s}"`;
  return null;
}
// パスの集合の問題：1 つずつの規則、大文字小文字を畳んだ重なり、ファイルとフォルダの重なり
export function checkArchivePaths(paths, limits = LIMITS) {
  const errors = [];
  const folded = new Map();
  for (const p of paths) {
    const why = pathProblem(p, limits);
    if (why) { errors.push(`path "${p}": ${why}`); continue; }
    const f = foldPath(p);
    if (folded.has(f)) errors.push(`path "${p}" collides with "${folded.get(f)}" (case-insensitive)`);
    else folded.set(f, p);
  }
  for (const [f, p] of folded) {
    const segs = f.split('/');
    for (let i = 1; i < segs.length; i++) {
      const dir = segs.slice(0, i).join('/');
      if (folded.has(dir)) errors.push(`path "${folded.get(dir)}" is a file and also a directory of "${p}"`);
    }
  }
  return errors;
}

// ---------------------------------------------------------------- JSON（同じ名前の重複を断る・上限つき）
// 原型のない object を作る。maxMembers は object の名前と配列の要素の合計、maxDepth は入れ子の深さ
export function parseJsonStrict(text, { maxMembers = LIMITS.members, maxDepth = LIMITS.jsonDepth } = {}) {
  let i = 0, members = 0;
  const err = (msg) => fail('bad-json', `JSON: ${msg} at ${i}`);
  const ws = () => { while (i < text.length) { const c = text.charCodeAt(i); if (c === 32 || c === 10 || c === 13 || c === 9) i++; else break; } };
  const count = () => { if (++members > maxMembers) fail('too-many-members', `JSON: more than ${maxMembers} members`); };
  function str() {
    i++; let out = '', start = i;
    for (;;) {
      if (i >= text.length) err('unterminated string');
      const c = text.charCodeAt(i);
      if (c === 34) { out += text.slice(start, i); i++; return out; }
      if (c < 0x20) err('control character in string');
      if (c === 92) {
        out += text.slice(start, i);
        const e = text[i + 1];
        const m = { '"': '"', '\\': '\\', '/': '/', b: '\b', f: '\f', n: '\n', r: '\r', t: '\t' }[e];
        if (m !== undefined) { out += m; i += 2; } else if (e === 'u') {
          const h = text.slice(i + 2, i + 6);
          if (!/^[0-9a-fA-F]{4}$/.test(h)) err('bad \\u escape');
          out += String.fromCharCode(parseInt(h, 16)); i += 6;
        } else err('bad escape');
        start = i;
      } else i++;
    }
  }
  const NUM = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;
  function value(depth) {
    if (depth > maxDepth) fail('too-deep', `JSON: deeper than ${maxDepth}`);
    ws();
    const c = text[i];
    if (c === '{') {
      i++; const o = dict(); ws();
      if (text[i] === '}') { i++; return o; }
      for (;;) {
        ws(); if (text[i] !== '"') err('expected member name');
        const k = str(); count();
        if (own(o, k)) fail('duplicate-member', `JSON: duplicate member name "${k}"`);
        ws(); if (text[i] !== ':') err('expected :'); i++;
        Object.defineProperty(o, k, { value: value(depth + 1), enumerable: true, writable: true, configurable: true });
        ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === '}') { i++; return o; }
        err('expected , or }');
      }
    }
    if (c === '[') {
      i++; const a = []; ws();
      if (text[i] === ']') { i++; return a; }
      for (;;) {
        count(); a.push(value(depth + 1)); ws();
        if (text[i] === ',') { i++; continue; }
        if (text[i] === ']') { i++; return a; }
        err('expected , or ]');
      }
    }
    if (c === '"') return str();
    if (text.startsWith('true', i)) { i += 4; return true; }
    if (text.startsWith('false', i)) { i += 5; return false; }
    if (text.startsWith('null', i)) { i += 4; return null; }
    NUM.lastIndex = i;
    const m = NUM.exec(text);
    if (m) { i += m[0].length; return Number(m[0]); }
    err('unexpected character');
  }
  const v = value(0); ws();
  if (i !== text.length) err('trailing characters');
  return v;
}

// ---------------------------------------------------------------- 索引の検査（仕様の写し（FORMAT.VENDOR_DIR）の schema と同じ規則、依存なし）
export function validateIndex(ix) {
  const e = [];
  const need = (o, keys, where) => { for (const k of keys) if (!own(o, k)) e.push(`${where}: missing "${k}"`); };
  const str = (v, where, re, min = 0) => { if (typeof v !== 'string') { e.push(`${where}: not a string`); return false; } if (v.length < min) e.push(`${where}: empty`); if (re && !re.test(v)) e.push(`${where}: "${v.slice(0, 80)}" does not match ${re}`); return true; };
  const int = (v, where, min) => { if (!Number.isInteger(v) || v < min) e.push(`${where}: not an integer >= ${min}`); };
  const path = (v, where) => { if (str(v, where)) { const p = pathProblem(v); if (p) e.push(`${where}: ${p}`); } };
  if (!isObj(ix)) return ['index: not an object'];
  // entry と article（§9C.1）：少なくともどちらか（記事だけの教材は entry なし。§4「Lessons without slides」）
  need(ix, ['format', 'version', 'profile', 'requires', 'contracts', 'player', 'generator', 'docId', 'sourceSha256', 'files', 'blobs', 'metadata'], 'index');
  if (!own(ix, 'entry') && !own(ix, 'article')) e.push('index: missing "entry" (or "article": a file has slides, an article, or both)');
  if (own(ix, 'format') && ix.format !== FID) e.push(`format: not "${FID}"`);
  if (own(ix, 'version')) versionCheck(ix.version, 'version', e);
  if (own(ix, 'profile') && !['core', 'extended'].includes(ix.profile)) e.push('profile: not core or extended');
  if (own(ix, 'requires')) {
    if (!Array.isArray(ix.requires)) e.push('requires: not an array');
    else { ix.requires.forEach((f, j) => str(f, `requires[${j}]`, RE.feature)); if (new Set(ix.requires).size !== ix.requires.length) e.push('requires: duplicate items'); }
  }
  if (own(ix, 'contracts')) contractsCheck(ix.contracts, 'contracts', e);
  if (own(ix, 'player')) generatorCheck(ix.player, 'player', e);
  if (own(ix, 'generator')) generatorCheck(ix.generator, 'generator', e);
  if (own(ix, 'docId')) str(ix.docId, 'docId', RE.docId);
  if (own(ix, 'entry')) path(ix.entry, 'entry');
  // 本文（§9C.1）：path か chapters のちょうど 1 つ。chapters は article/<名前>.md の重ならない並び。どのファイルも files にある
  if (own(ix, 'article')) {
    const a = ix.article;
    if (!isObj(a)) e.push('article: not an object');
    else {
      if (own(a, 'path') === own(a, 'chapters')) e.push(own(a, 'path') ? 'article: both "path" and "chapters"' : 'article: missing "path" (or "chapters")');
      for (const k of ['path', 'references']) if (own(a, k)) path(a[k], `article.${k}`);
      if (own(a, 'chapters')) {
        if (!Array.isArray(a.chapters) || !a.chapters.length) e.push('article.chapters: not a non-empty array');
        else {
          a.chapters.forEach((c, j) => str(c, `article.chapters[${j}]`, /^article\/[^/]+\.md$/));
          if (new Set(a.chapters).size !== a.chapters.length) e.push('article.chapters: duplicate items');
        }
      }
      if (isObj(ix.files)) for (const p of [...articleFilesOf(a), ...(typeof a.references === 'string' ? [a.references] : [])]) if (typeof p === 'string' && !own(ix.files, p)) e.push(`article: "${p}" is not in files`);
    }
  }
  // スライドと節のつながりの記録（§9C.7）：{スライドの鍵: {節の id: {article, slide}}}（SHA-256 の 16 進の小文字）
  if (own(ix, 'articleLinks')) {
    const L = ix.articleLinks;
    if (!isObj(L)) e.push('articleLinks: not an object');
    else for (const [sk, m] of Object.entries(L)) {
      if (!isObj(m)) { e.push(`articleLinks["${sk}"]: not an object`); continue; }
      for (const [sec, r] of Object.entries(m)) if (!isObj(r) || !RE.sha256.test(String(r.article)) || !RE.sha256.test(String(r.slide))) e.push(`articleLinks["${sk}"]["${sec}"]: not {article, slide}`);
    }
  }
  if (own(ix, 'sourceSha256')) str(ix.sourceSha256, 'sourceSha256', RE.sha256);
  if (own(ix, 'files')) {
    if (!isObj(ix.files)) e.push('files: not an object');
    else {
      const keys = Object.keys(ix.files);
      if (!keys.length) e.push('files: empty');
      for (const k of keys) { path(k, `files["${k}"] (path)`); str(ix.files[k], `files["${k}"]`, RE.blobId); }
    }
  }
  if (own(ix, 'blobs')) {
    if (!isObj(ix.blobs)) e.push('blobs: not an object');
    else {
      const keys = Object.keys(ix.blobs);
      if (!keys.length) e.push('blobs: empty');
      for (const k of keys) {
        const w = `blobs["${k}"]`, b = ix.blobs[k];
        if (!RE.blobId.test(k)) e.push(`${w}: bad blob id`);
        if (!isObj(b)) { e.push(`${w}: not an object`); continue; }
        need(b, ['mime', 'bytes', 'sha256', 'chunks'], w);
        if (own(b, 'mime')) str(b.mime, `${w}.mime`, RE.mime);
        if (own(b, 'bytes')) int(b.bytes, `${w}.bytes`, 0);
        if (own(b, 'sha256')) str(b.sha256, `${w}.sha256`, RE.sha256);
        if (own(b, 'chunks')) {
          if (!Array.isArray(b.chunks) || !b.chunks.length) e.push(`${w}.chunks: not a non-empty array`);
          else b.chunks.forEach((c, j) => str(c, `${w}.chunks[${j}]`, RE.chunkId));
        }
      }
    }
  }
  if (own(ix, 'audio')) {
    if (!isObj(ix.audio)) e.push('audio: not an object');
    else for (const k of Object.keys(ix.audio)) {
      if (!RE.stepKey.test(k) || k.length > 200) e.push(`audio["${k}"]: bad step key`);
      audioRecordCheck(ix.audio[k], `audio["${k}"]`, e);
    }
  }
  if (own(ix, 'components')) {
    if (!Array.isArray(ix.components)) e.push('components: not an array');
    else ix.components.forEach((c, j) => {
      const w = `components[${j}]`;
      if (!isObj(c)) { e.push(`${w}: not an object`); return; }
      need(c, ['name', 'version', 'sha256', 'source'], w);
      if (own(c, 'tag')) str(c.tag, `${w}.tag`, RE.tag);
      if (own(c, 'name')) str(c.name, `${w}.name`, c.source === 'registry' ? RE.registryName : null, 1);
      if (own(c, 'version')) str(c.version, `${w}.version`, null, 1);
      if (own(c, 'sha256')) str(c.sha256, `${w}.sha256`, RE.sha256);
      if (own(c, 'source') && !['registry', 'embedded'].includes(c.source)) e.push(`${w}.source: not registry or embedded`);
      if (c.source === 'embedded' && !own(c, 'path')) e.push(`${w}: embedded without path`);
      if (own(c, 'path')) path(c.path, `${w}.path`);
      if (own(c, 'requires')) {
        if (!isObj(c.requires)) e.push(`${w}.requires: not an object`);
        else for (const [n, v] of Object.entries(c.requires)) { str(n, `${w}.requires name`, RE.registryName); str(v, `${w}.requires.${n}`, null, 1); }
      }
      if (own(c, 'license')) str(c.license, `${w}.license`, null, 1);
      if (own(c, 'subset')) {
        if (!isObj(c.subset)) e.push(`${w}.subset: not an object`);
        else {
          need(c.subset, ['keys', 'sha256'], `${w}.subset`); str(c.subset.keys, `${w}.subset.keys`); str(c.subset.sha256, `${w}.subset.sha256`, RE.sha256);
          // names（§6.2 Subset by name）：match: "name" の宣言で残した名前。1 回ずつ（index schema の uniqueItems）
          if (own(c.subset, 'names')) {
            if (!Array.isArray(c.subset.names)) e.push(`${w}.subset.names: not an array`);
            else {
              c.subset.names.forEach((n, k) => str(n, `${w}.subset.names[${k}]`, SUBSET_NAME_RE));
              if (new Set(c.subset.names).size !== c.subset.names.length) e.push(`${w}.subset.names: duplicates`);
            }
          }
        }
      }
      // renderers（format spec §6.2 Render・index schema）：組み立てのときに描いた描き手 {名前: {version, options?}}。パーツのデータの renderers と同じ
      if (own(c, 'renderers')) {
        if (!isObj(c.renderers)) e.push(`${w}.renderers: not an object`);
        else for (const [n, rr] of Object.entries(c.renderers)) {
          if (!isObj(rr)) { e.push(`${w}.renderers.${n.slice(0, 40)}: not an object`); continue; }
          str(rr.version, `${w}.renderers.${n.slice(0, 40)}.version`, null, 1);
          if (own(rr, 'options') && !isObj(rr.options)) e.push(`${w}.renderers.${n.slice(0, 40)}.options: not an object`);
        }
      }
    });
  }
  if (own(ix, 'themes')) {
    if (!Array.isArray(ix.themes)) e.push('themes: not an array');
    else ix.themes.forEach((c, j) => {
      const w = `themes[${j}]`;
      if (!isObj(c)) { e.push(`${w}: not an object`); return; }
      need(c, ['name', 'version', 'sha256', 'source'], w);
      if (own(c, 'name')) str(c.name, `${w}.name`, c.source === 'registry' ? RE.registryName : null, 1);
      if (own(c, 'version')) str(c.version, `${w}.version`, null, 1);
      if (own(c, 'sha256')) str(c.sha256, `${w}.sha256`, RE.sha256);
      if (own(c, 'source') && !['registry', 'embedded'].includes(c.source)) e.push(`${w}.source: not registry or embedded`);
      if (own(c, 'path')) path(c.path, `${w}.path`);
      if (own(c, 'extends')) str(c.extends, `${w}.extends`, null, 1);
    });
  }
  if (own(ix, 'metadata')) metadataCheck(ix.metadata, 'metadata', e);
  if (own(ix, 'exportedFrom')) {
    const x = ix.exportedFrom;
    if (!isObj(x)) e.push('exportedFrom: not an object');
    else {
      need(x, ['kind', 'sourceSha256'], 'exportedFrom');
      for (const k of Object.keys(x)) if (k !== 'kind' && k !== 'sourceSha256') e.push(`exportedFrom: unknown member "${k}"`);
      if (own(x, 'kind') && x.kind !== 'folder') e.push('exportedFrom.kind: not "folder"');
      if (own(x, 'sourceSha256')) str(x.sourceSha256, 'exportedFrom.sourceSha256', RE.sha256);
    }
  }
  if (own(ix, 'excluded') && !(Array.isArray(ix.excluded) && ix.excluded.every((x) => typeof x === 'string'))) e.push('excluded: not an array of strings');
  if (own(ix, 'extensions')) {
    if (!isObj(ix.extensions)) e.push('extensions: not an object');
    else for (const k of Object.keys(ix.extensions)) {
      if (!RE.extName.test(k)) e.push(`extensions["${k}"]: bad extension name`);
      const x = ix.extensions[k];
      if (!isObj(x)) e.push(`extensions["${k}"]: not an object`);
      else if (!own(x, 'v')) e.push(`extensions["${k}"]: missing "v"`);
      else int(x.v, `extensions["${k}"].v`, 1);
    }
  }
  return e;
}
function versionCheck(v, w, e) {
  if (!isObj(v)) { e.push(`${w}: not an object`); return; }
  if (!own(v, 'major') || !own(v, 'minor')) e.push(`${w}: needs major and minor`);
  if (own(v, 'major') && v.major !== 1) e.push(`${w}.major: not 1`);
  if (own(v, 'minor') && !(Number.isInteger(v.minor) && v.minor >= 0)) e.push(`${w}.minor: not an integer >= 0`);
}
function contractsCheck(c, w, e) {
  if (!isObj(c)) { e.push(`${w}: not an object`); return; }
  if (!(Number.isInteger(c.source) && c.source >= 1)) e.push(`${w}.source: not an integer >= 1`);
}
function generatorCheck(g, w, e) {
  if (!isObj(g)) { e.push(`${w}: not an object`); return; }
  for (const k of ['name', 'version']) if (!(typeof g[k] === 'string' && g[k].length)) e.push(`${w}.${k}: not a non-empty string`);
  if (own(g, 'title') && !(typeof g.title === 'string' && g.title.length)) e.push(`${w}.title: not a non-empty string`);
}
const numArr = (a) => Array.isArray(a) && a.every((x) => typeof x === 'number' && Number.isFinite(x) && x >= 0);
// 符号化の遅れ（§5.2 startOffset：秒、0〜1）
export const isOffset = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
function audioRecordCheck(r, w, e) {
  if (!isObj(r)) { e.push(`${w}: not an object`); return; }
  for (const k of ['file', 'dur', 'cues', 'kind', 'inputHash']) if (!own(r, k)) e.push(`${w}: missing "${k}"`);
  if (own(r, 'file')) { const p = typeof r.file === 'string' ? pathProblem(r.file) : 'not a string'; if (p) e.push(`${w}.file: ${p}`); else if (!r.file.startsWith('audio/')) e.push(`${w}.file: not under audio/`); }
  if (own(r, 'dur') && !(typeof r.dur === 'number' && r.dur > 0)) e.push(`${w}.dur: not a number > 0`);
  if (own(r, 'cues')) {
    if (!numArr(r.cues)) e.push(`${w}.cues: not an array of numbers >= 0`);
    else if (r.cues.some((x, j) => j && x < r.cues[j - 1])) e.push(`${w}.cues: not in order`);
  }
  if (own(r, 'sync') && !['auto', 'manual', 'none'].includes(r.sync)) e.push(`${w}.sync: not auto, manual or none`);
  if (r.sync === 'none' && Array.isArray(r.cues) && r.cues.length) e.push(`${w}: sync "none" with cues`);
  if (own(r, 'kind') && !['tts', 'recorded', 'imported'].includes(r.kind)) e.push(`${w}.kind: not tts, recorded or imported`);
  // null は「分からない」（古い組み立てから持ち込んだ音声など）。読み手は古い（作り直しが要る）とみなす（§5.2）
  if (own(r, 'inputHash') && !(r.inputHash === null || (typeof r.inputHash === 'string' && RE.sha256.test(r.inputHash)))) e.push(`${w}.inputHash: not a sha256 or null`);
  if (r.kind === 'tts' && !own(r, 'recipe')) e.push(`${w}: tts without recipe`);
  if (own(r, 'recipe')) {
    const c = r.recipe, x = `${w}.recipe`;
    if (!isObj(c)) e.push(`${x}: not an object`);
    else {
      for (const k of ['engine', 'model', 'voice', 'processing']) if (!own(c, k)) e.push(`${x}: missing "${k}"`);
      for (const k of ['engine', 'model', 'processing']) if (own(c, k) && typeof c[k] !== 'string') e.push(`${x}.${k}: not a string`);
      if (own(c, 'voice')) {
        if (!isObj(c.voice)) e.push(`${x}.voice: not an object`);
        else for (const k of Object.keys(c.voice)) {
          if (k !== 'expert' && k !== 'novice') e.push(`${x}.voice: unknown role "${k}"`);
          if (!(typeof c.voice[k] === 'string' && RE.voice.test(c.voice[k]))) e.push(`${x}.voice.${k}: not a public voice identifier`);
        }
      }
      // voices（言語の区切りの声、§5.2・§8.2）：言語タグ → voice と同じ形
      if (own(c, 'voices')) {
        if (!isObj(c.voices)) e.push(`${x}.voices: not an object`);
        else for (const [l, vv] of Object.entries(c.voices)) {
          // ゆるい形（isLangTag より広い）。Studio が書く鍵は isLangTag を通る。今あるファイルを断らないよう、読むときは広いまま
          if (!/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(l)) e.push(`${x}.voices: "${l}" is not a language tag`);
          if (!isObj(vv)) { e.push(`${x}.voices.${l}: not an object`); continue; }
          for (const k of Object.keys(vv)) {
            if (k !== 'expert' && k !== 'novice') e.push(`${x}.voices.${l}: unknown role "${k}"`);
            if (!(typeof vv[k] === 'string' && RE.voice.test(vv[k]))) e.push(`${x}.voices.${l}.${k}: not a public voice identifier`);
          }
        }
      }
      // speakers・speakerVoices（1.2。宣言した話者と、宣言のない facilitator・peer の声）：鍵は話者の id か facilitator・peer
      const byWho = (o, w2) => {
        if (!isObj(o)) { e.push(`${w2}: not an object`); return; }
        for (const k of Object.keys(o)) {
          if (!SPEAKER_ID.test(k) || k === 'expert' || k === 'novice') e.push(`${w2}: "${k}" is not a speaker id, facilitator or peer`);
          if (!(typeof o[k] === 'string' && RE.voice.test(o[k]))) e.push(`${w2}.${k}: not a public voice identifier`);
        }
      };
      if (own(c, 'speakers')) byWho(c.speakers, `${x}.speakers`);
      if (own(c, 'speakerVoices')) {
        if (!isObj(c.speakerVoices)) e.push(`${x}.speakerVoices: not an object`);
        else for (const [l, o] of Object.entries(c.speakerVoices)) {
          if (!/^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/.test(l)) e.push(`${x}.speakerVoices: "${l}" is not a language tag`);
          byWho(o, `${x}.speakerVoices.${l}`);
        }
      }
      if (own(c, 'seed') && !(c.seed === null || Number.isInteger(c.seed))) e.push(`${x}.seed: not an integer or null`);
      if (own(c, 'dictionary') && !(c.dictionary === null || typeof c.dictionary === 'string')) e.push(`${x}.dictionary: not a string or null`);
    }
  }
  if (own(r, 'recipeDigest') && typeof r.recipeDigest !== 'string') e.push(`${w}.recipeDigest: not a string`);
  if (own(r, 'processing') && typeof r.processing !== 'string') e.push(`${w}.processing: not a string`);
  if (own(r, 'startOffset') && !isOffset(r.startOffset)) e.push(`${w}.startOffset: not a number from 0 to 1`);
  if (own(r, 'alternatives')) {
    if (!Array.isArray(r.alternatives)) e.push(`${w}.alternatives: not an array`);
    else r.alternatives.forEach((a, j) => {
      const x = `${w}.alternatives[${j}]`;
      if (!isObj(a)) { e.push(`${x}: not an object`); return; }
      const p = typeof a.file === 'string' ? pathProblem(a.file) : 'not a string';
      if (p) e.push(`${x}.file: ${p}`); else if (!a.file.startsWith('audio/')) e.push(`${x}.file: not under audio/`);
      if (typeof a.mime !== 'string') e.push(`${x}.mime: not a string`);
      if (!(typeof a.startOffset === 'number' && a.startOffset >= 0)) e.push(`${x}.startOffset: not a number >= 0`);
    });
  }
}
const strArr = (a) => Array.isArray(a) && a.every((x) => typeof x === 'string');
// metadata.edits・deck-meta.edits（§3.6.1）：[{by?, note?}]（文字の値だけ。ほかの項目は持たない）
function editsCheck(v, w, e) {
  if (!Array.isArray(v)) { e.push(`${w}: not an array`); return; }
  v.forEach((x, i) => {
    if (!isObj(x)) { e.push(`${w}[${i}]: not an object`); return; }
    for (const k of Object.keys(x)) if (k !== 'by' && k !== 'note') e.push(`${w}[${i}]: unknown member "${k}"`); else if (typeof x[k] !== 'string') e.push(`${w}[${i}].${k}: not a string`);
  });
}
function metadataCheck(m, w, e) {
  if (!isObj(m)) { e.push(`${w}: not an object`); return; }
  if (!(typeof m.title === 'string' && m.title.length)) e.push(`${w}.title: not a non-empty string`);
  if (!(typeof m.lang === 'string' && m.lang.length <= 64 && RE.lang.test(m.lang))) e.push(`${w}.lang: not a BCP 47 tag`);
  for (const k of ['description', 'license', 'copyright', 'attribution']) if (own(m, k) && typeof m[k] !== 'string') e.push(`${w}.${k}: not a string`);
  for (const k of ['creators', 'curriculum']) if (own(m, k) && !strArr(m[k])) e.push(`${w}.${k}: not an array of strings`);
  if (own(m, 'edits')) editsCheck(m.edits, `${w}.edits`, e);
  for (const k of ['created', 'modified', 'email']) if (own(m, k)) e.push(`${w}: must not contain "${k}"`);
  if (own(m, 'accessibility')) {
    const a = m.accessibility;
    if (!isObj(a)) e.push(`${w}.accessibility: not an object`);
    else {
      for (const k of ['accessMode', 'accessModeSufficient', 'accessibilityFeature', 'accessibilityHazard']) if (own(a, k) && !strArr(a[k])) e.push(`${w}.accessibility.${k}: not an array of strings`);
      if (own(a, 'accessibilitySummary') && typeof a.accessibilitySummary !== 'string') e.push(`${w}.accessibility.accessibilitySummary: not a string`);
    }
  }
  if (own(m, 'completion')) completionCheck(m.completion, `${w}.completion`, e);
  // 派生元（§3.6.1）：1 つならオブジェクト、複数なら 2 つ以上の配列（読み手は両方を受ける。handoff #122、egatari-spec 188464c）
  if (own(m, 'derivedFrom')) {
    const one = (d, dw) => {
      if (!isObj(d)) { e.push(`${dw}: not an object`); return; }
      if (!(typeof d.docId === 'string' && RE.docId.test(d.docId))) e.push(`${dw}.docId: not a UUID`);
      if (!(typeof d.sourceSha256 === 'string' && RE.sha256.test(d.sourceSha256))) e.push(`${dw}.sourceSha256: not a sha256`);
      if (own(d, 'anchor') && !(typeof d.anchor === 'string' && RE.stepKey.test(d.anchor))) e.push(`${dw}.anchor: not a step key`);
    };
    const d = m.derivedFrom;
    if (Array.isArray(d)) {
      if (d.length < 2) e.push(`${w}.derivedFrom: an array needs 2 or more sources (one source is an object)`);
      else {
        d.forEach((x, i) => one(x, `${w}.derivedFrom[${i}]`));
        const ids = d.map((x) => (isObj(x) ? x.docId : undefined)).filter((x) => typeof x === 'string');
        if (new Set(ids).size !== ids.length) e.push(`${w}.derivedFrom: a docId appears more than once`);
      }
    } else one(d, `${w}.derivedFrom`);
  }
  if (own(m, 'authorship')) {
    if (!isObj(m.authorship)) e.push(`${w}.authorship: not an object`);
    else for (const k of Object.keys(m.authorship)) {
      const a = m.authorship[k];
      if (!isObj(a) || !['human', 'ai', 'mixed'].includes(a.by)) e.push(`${w}.authorship["${k}"].by: not human, ai or mixed`);
      else if (own(a, 'reviewed') && typeof a.reviewed !== 'boolean') e.push(`${w}.authorship["${k}"].reviewed: not a boolean`);
    }
  }
  if (own(m, 'audience') && !['public', 'individual'].includes(m.audience)) e.push(`${w}.audience: not public or individual`);
  if (own(m, 'primary') && !OFFER_FACES.includes(m.primary)) e.push(`${w}.primary: not talk or read`);
  if (own(m, 'offer')) offerCheck(m.offer, `${w}.offer`, e);
  if (own(m, 'speakers')) speakersCheck(m.speakers, `${w}.speakers`, e);
  // 本文の引用の書式と一覧・シリーズ（§9C.4・§9C.1A）
  if (own(m, 'citations')) {
    const c = m.citations;
    if (!isObj(c)) e.push(`${w}.citations: not an object`);
    else {
      if (own(c, 'style') && !(typeof c.style === 'string' && c.style.length)) e.push(`${w}.citations.style: not a non-empty string`);
      if (own(c, 'list') && !['end', 'chapter', 'none'].includes(c.list)) e.push(`${w}.citations.list: not end, chapter or none`);
      if (own(c, 'placement') && !['inline', 'footer', 'both'].includes(c.placement)) e.push(`${w}.citations.placement: not inline, footer or both`);
    }
  }
  if (own(m, 'series')) {
    const x = m.series;
    if (!isObj(x) || !(typeof x.id === 'string' && x.id.length) || !(typeof x.title === 'string' && x.title.length) || (own(x, 'part') && !(Number.isInteger(x.part) && x.part >= 1))) e.push(`${w}.series: not {id, title, part?}`);
  }
}
// 見せるモードと見え方（§1.2）：{modes?, faces?, open?: {mode?, face?}}。読むときは前の版の learn も通す（再生器は talk と読む。Player P1）。書くものは normalizeOffer で直してある
function offerCheck(o, w, e) {
  if (!isObj(o)) { e.push(`${w}: not an object`); return; }
  const modes = [...OFFER_MODES, 'learn'];
  for (const [k, ok] of [['modes', modes], ['faces', OFFER_FACES]]) {
    if (!own(o, k)) continue;
    const a = o[k];
    if (!Array.isArray(a) || !a.length || new Set(a).size !== a.length || !a.every((x) => ok.includes(x))) e.push(`${w}.${k}: not a non-empty list of unique ${ok.filter((x) => x !== 'learn').join(', ')}`);
  }
  if (own(o, 'open')) {
    const op = o.open;
    if (!isObj(op)) e.push(`${w}.open: not an object`);
    else {
      if (own(op, 'mode') && !modes.includes(op.mode)) e.push(`${w}.open.mode: not ${OFFER_MODES.join(' or ')}`);
      if (own(op, 'face') && !OFFER_FACES.includes(op.face)) e.push(`${w}.open.face: not ${OFFER_FACES.join(' or ')}`);
    }
  }
}
// 終えた判定（§9.2）：visitedFraction か reachedEnd のどちらか 1 つまでと、played: true（舞台で再生したものだけを数える）。知らない決まりは残す
function completionCheck(c, w, e) {
  if (!isObj(c)) { e.push(`${w}: not an object`); return; }
  if (!Object.keys(c).length) e.push(`${w}: needs a rule`);
  if (own(c, 'visitedFraction') && own(c, 'reachedEnd')) e.push(`${w}: visitedFraction and reachedEnd together`);
  if (own(c, 'played') && c.played !== true) e.push(`${w}.played: not true`);
  if (own(c, 'visitedFraction') && !(typeof c.visitedFraction === 'number' && c.visitedFraction > 0 && c.visitedFraction <= 1)) e.push(`${w}.visitedFraction: not in (0, 1]`);
  if (own(c, 'reachedEnd') && c.reachedEnd !== true) e.push(`${w}.reachedEnd: not true`);
  if (own(c, 'checks') && c.checks !== 'answered' && c.checks !== 'correct') e.push(`${w}.checks: not "answered" or "correct"`);
}
// 話者の一覧（1.2 §3.6・§8.2）：台本の宣言と同じ決まり
function speakersCheck(list, w, e) {
  if (!Array.isArray(list) || !list.length) { e.push(`${w}: not a non-empty array`); return; }
  const seen = [];
  list.forEach((p, j) => {
    const r = isObj(p) && [p.id, p.role, p.name].every((v) => typeof v === 'string' && !/[\r\n]/.test(v)) ? parseSpeakerLine(`@speaker ${p.id} ${p.role} ${p.name}`, seen) : { problem: 'form' };
    if (r.speaker) seen.push(r.speaker); else e.push(`${w}[${j}]: not a valid speaker (${r.problem})`);
  });
}
// 実行系の deck-meta（仕様の写し（FORMAT.VENDOR_DIR）の schema/deck-meta.schema.json）
// opts.preDraft：1.0 の形より前の草案の文書（player がない。§7.1）を読むとき、player がないことは問わない（読むのは今までどおり。書くものは必ず持つ）
export function validateDeckMeta(m, opts = {}) {
  const e = [];
  if (!isObj(m)) return ['deck-meta: not an object'];
  for (const k of ['format', 'version', 'contracts', 'player', 'generator', 'docId', 'title', 'lang', 'portable', 'tracking']) if (!own(m, k) && !(k === 'player' && opts.preDraft)) e.push(`deck-meta: missing "${k}"`);
  if (own(m, 'format') && m.format !== FID) e.push(`deck-meta.format: not "${FID}"`);
  if (own(m, 'version')) versionCheck(m.version, 'deck-meta.version', e);
  if (own(m, 'contracts')) contractsCheck(m.contracts, 'deck-meta.contracts', e);
  if (own(m, 'player')) generatorCheck(m.player, 'deck-meta.player', e);
  if (own(m, 'generator')) generatorCheck(m.generator, 'deck-meta.generator', e);
  if (own(m, 'docId') && !(typeof m.docId === 'string' && RE.docId.test(m.docId))) e.push('deck-meta.docId: not a UUID');
  if (own(m, 'title') && !(typeof m.title === 'string' && m.title.length)) e.push('deck-meta.title: not a non-empty string');
  if (own(m, 'lang') && !(typeof m.lang === 'string' && m.lang.length <= 64 && RE.lang.test(m.lang))) e.push('deck-meta.lang: not a BCP 47 tag');
  if (own(m, 'portable') && typeof m.portable !== 'boolean') e.push('deck-meta.portable: not a boolean');
  if (m.portable === true && !own(m, 'sourceSha256')) e.push('deck-meta: portable without sourceSha256');
  if (own(m, 'sourceSha256') && !(typeof m.sourceSha256 === 'string' && RE.sha256.test(m.sourceSha256))) e.push('deck-meta.sourceSha256: not a sha256');
  if (own(m, 'tracking') && !(Array.isArray(m.tracking) && m.tracking.every((x) => typeof x === 'string' && RE.feature.test(x)) && new Set(m.tracking).size === m.tracking.length)) e.push('deck-meta.tracking: not a list of unique adapter names');
  if (own(m, 'completion')) completionCheck(m.completion, 'deck-meta.completion', e);
  for (const k of ['license', 'copyright', 'attribution']) if (own(m, k) && typeof m[k] !== 'string') e.push(`deck-meta.${k}: not a string`);
  if (own(m, 'creators') && !strArr(m.creators)) e.push('deck-meta.creators: not an array of strings');
  if (own(m, 'edits')) editsCheck(m.edits, 'deck-meta.edits', e);
  if (own(m, 'offer')) offerCheck(m.offer, 'deck-meta.offer', e);
  if (own(m, 'speakers')) speakersCheck(m.speakers, 'deck-meta.speakers', e);
  return e;
}
// 実行系の deck-audio（仕様の写し（FORMAT.VENDOR_DIR）の schema/deck-audio.schema.json）
export function validateDeckAudio(a) {
  const e = [];
  if (!isObj(a)) return ['deck-audio: not an object'];
  for (const k of Object.keys(a)) {
    const w = `deck-audio["${k}"]`, r = a[k];
    if (!RE.stepKey.test(k) || k.length > 200) e.push(`${w}: bad step key`);
    if (!isObj(r)) { e.push(`${w}: not an object`); continue; }
    if (!(typeof r.src === 'string' && (/^data:audio\/[a-z0-9.+-]+;base64,/.test(r.src) || SRC_RE.test(r.src)))) e.push(`${w}.src: not a data:audio URI or ${SCHEME}<blobId>`);
    if (!(typeof r.dur === 'number' && r.dur > 0)) e.push(`${w}.dur: not a number > 0`);
    if (!numArr(r.cues)) e.push(`${w}.cues: not an array of numbers >= 0`);
    if (own(r, 'sync') && !['auto', 'manual', 'none'].includes(r.sync)) e.push(`${w}.sync: not auto, manual or none`);
    if (r.sync === 'none' && Array.isArray(r.cues) && r.cues.length) e.push(`${w}: sync "none" with cues`);
    if (own(r, 'mime') && !(typeof r.mime === 'string' && /^audio\/[a-z0-9.+-]+$/.test(r.mime))) e.push(`${w}.mime: not an audio media type`);
    if (own(r, 'startOffset') && !isOffset(r.startOffset)) e.push(`${w}.startOffset: not a number from 0 to 1`);
    if (own(r, 'kind') && !['tts', 'recorded', 'imported'].includes(r.kind)) e.push(`${w}.kind: not tts, recorded or imported`);
  }
  return e;
}

// ---------------------------------------------------------------- §5.4 inputHash と §3.4 sourceSha256
// seg：parseNarration の段階（turns に role・ttsParts・bounds、言語の区切りのある発言は ttsSegments）。canonical は kit/core/narration-parse.mjs
export { inputCanonical };
export const inputHash = (seg) => sha256Hex(inputCanonical(seg));
// 音声が古いか（§5.4）：記録の inputHash が null（分からない）か、今の口述原稿の段階（seg。なければ古い）の hash と違う
export async function isStale(record, seg) {
  if (!record || record.inputHash == null || !seg) return true;
  return record.inputHash !== await inputHash(seg);
}
// fileShas：{path: sha256}（audio/ の下は入れない）
// §3.4「2 つの層の一致」：索引と deck-meta の両方に書く項目
export const LAYER_KEYS = ['format', 'version', 'contracts', 'generator', 'docId', 'sourceSha256', 'player'];
// 値が同じか。object は両方にある鍵だけを比べる（片方にだけある知らない項目は、後のバージョンの足し分として読み飛ばす。§7.1）。配列と値はそのまま
const layerSame = (a, b) => {
  if (isObj(a) && isObj(b)) return Object.keys(a).every((k) => !Object.hasOwn(b, k) || layerSame(a[k], b[k]));
  if (Array.isArray(a) && Array.isArray(b)) return a.length === b.length && a.every((x, i) => layerSame(x, b[i]));
  return a === b;
};
// metadata から deck-meta に写す項目（§3.4・§4）。写すのは MUST なので、片方にだけあるのも違い
export const LAYER_COPIED = ['license', 'copyright', 'attribution', 'creators', 'primary', 'speakers'];
// 索引の extensions から deck-extensions に写す拡張（§9A。定義が写せというもの）：embed はそのまま、cast は画像のパスを egatari:<blobId> にしたもの
// （facePart は実行系だけ）。live は版 1 を書き出しのとき実行系に足すので、両方にあるときだけ比べる
function runtimeCopyOf(ix) {
  const x = isObj(ix.extensions) ? ix.extensions : {}, out = {};
  if (isObj(x.embed)) out.embed = x.embed;
  // 画像がファイルに無い cast は、書き手が写さない（知らせだけ）ので比べない
  if (isObj(x.cast) && castImagePaths(x.cast).every((p) => isObj(ix.files) && typeof ix.files[p] === 'string')) out.cast = castImages(x.cast, (p) => SCHEME + ix.files[p]);
  return out;
}
// Studio の v0.7.0-rc.1 まで（primary を deck-meta に写す前）の作り手か。X.Y.Z と -rc.N（+… の build の印は見ない）
export function primaryNotCopiedYet(generator) {
  if (!isObj(generator) || generator.name !== GENERATOR) return false;
  const m = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(generator.version ?? ''));
  if (!m) return false;
  const core = [+m[1], +m[2], +m[3]], pre = m[4];
  const cmp = core[0] - 0 || core[1] - 7 || core[2] - 0;
  if (cmp !== 0) return cmp < 0;
  const rc = pre && /^rc\.(\d+)$/.exec(pre);
  return !!rc && +rc[1] <= 1;
}
// 違う項目の名前の一覧（LAYER_KEYS・metadata.<写す項目>・extensions.<拡張> の順）。前の草案（preDraft）の deck-meta には player がないので、player は比べない。
// runtimeExt：実行系の deck-extensions（なければ null）
export function layerDifferences(ix, deckMeta, { preDraft = false, runtimeExt } = {}) {
  const out = LAYER_KEYS.filter((k) => !(preDraft && k === 'player') && !layerSame(ix[k], deckMeta[k]));
  const md = isObj(ix.metadata) ? ix.metadata : {};
  // primary は Studio が v0.7.0-rc.1 まで deck-meta に写していなかったので、その Studio が作ったファイルは deck-meta に無いだけなら違いにしない
  // （値が違えば違い。rc.2 から後と、ほかの作り手のファイルは無いのも違い）
  for (const k of LAYER_COPIED) {
    if (k === 'primary' && own(md, k) && !own(deckMeta, k) && primaryNotCopiedYet(ix.generator)) continue;
    if (own(md, k) !== own(deckMeta, k) || !layerSame(md[k], deckMeta[k])) out.push('metadata.' + k);
  }
  if (runtimeExt !== undefined) {
    const want = runtimeCopyOf(ix), got = isObj(runtimeExt) ? runtimeExt : {};
    const strip = (c) => { if (!isObj(c)) return c; const { facePart, ...rest } = c; return rest; };
    for (const k of Object.keys(want)) if (!own(got, k) || !layerSame(want[k], k === 'cast' ? strip(got[k]) : got[k]) || !layerSame(k === 'cast' ? strip(got[k]) : got[k], want[k])) out.push('extensions.' + k);
    const ixLive = isObj(ix.extensions) ? ix.extensions.live : undefined;
    if (own(got, 'live') && ixLive !== undefined && !layerSame(ixLive, got.live)) out.push('extensions.live');
  }
  return out;
}
export function sourceSha256(fileShas) {
  const paths = Object.keys(fileShas).filter((p) => !p.startsWith('audio/')).sort(cmpCodePoint);
  return sha256Hex(paths.map((p) => `${p}\t${fileShas[p]}\n`).join(''));
}

// 書き出しの印（index.exportedFrom、§3.1）から、写しとフォルダのどちらが書き出しの後に直されたか。印がなければ null。
// 比べるのは hash だけ（時刻は持たない）：写しの今の sourceSha256 と印の値が違えば写しを直した。folderSha（同じ docId の作業フォルダの
// 今の sourceSha256。写しとフォルダの両方があるときだけ分かる）が印の値と違えばフォルダを直した。分からなければ folderEdited は null。
// sourceMatches（readPortable の答え）が false なら、索引の sourceSha256 は写しの中身の hash ではない（手で書き換えた・壊れた）ので、印の値と
// 同じでも写しを直したことにする（印は信じられる中身の hash とだけ比べる）。形の合わない印（kind・sourceSha256 がない・型が違う）は無いものとして null
export function exportedState(index, folderSha = null, { sourceMatches = true } = {}) {
  const x = isObj(index) ? index.exportedFrom : null;
  if (!isObj(x) || x.kind !== 'folder' || typeof x.sourceSha256 !== 'string' || !RE.sha256.test(x.sourceSha256)) return null;
  const copyEdited = sourceMatches === false || index.sourceSha256 !== x.sourceSha256;
  const folderEdited = typeof folderSha === 'string' ? folderSha !== x.sourceSha256 : null;
  return { exportedSha256: x.sourceSha256, copyEdited, folderEdited, both: copyEdited && folderEdited === true };
}

// ---------------------------------------------------------------- 書き出しから外すもの（§3.3）
// [正規表現, 分類]。分類は index.excluded に入る（決まった一覧。原稿から何が外れたかには依らない）
const EXCLUDE = [
  [/(^|\/)\./, 'hidden files (.cache, .git, .env, ...)'],
  [/^(?:out|video|bundle|node_modules|__pycache__)(\/|$)/, 'build output and dependencies (out/, video/, bundle/, node_modules/)'],
  [/(^|\/)comments\.json$/, 'review notes (comments.json)'],
  [/(?:\.(?:bak|orig|swp|tmp)|~)$/i, 'backups'],
  [/\.local\.json$/i, 'local settings (*.local.json)'],
  [/(?:\.(?:pem|key|p12|pfx)$|(^|\/)(?:credentials|secrets?)(\.[^/]*)?$)/i, 'credentials'],
];
export const EXCLUDED_CATEGORIES = Object.freeze([...EXCLUDE.map((x) => x[1]), 'audio not referenced by a narration step', 'personal reference voices', 'device-specific paths in voice.json']);
export const excludedReason = (rel) => (EXCLUDE.find(([re]) => re.test(rel)) || [])[1] || null;

// voice.json：声の指定がパスなら、ファイル名（拡張子なし）だけにする。そのほかの場所らしい値は消す
export function redactVoiceJson(text) {
  let v;
  try { v = JSON.parse(text); } catch { return { text, redacted: [] }; }
  if (!isObj(v)) return { text, redacted: [] };
  const redacted = [];
  const isPath = (s) => typeof s === 'string' && (/[\\/]/.test(s) || /^~/.test(s) || /^[A-Za-z]:/.test(s));
  const out = {};
  const stemOf = (x) => x.split(/[\\/]/).pop().replace(/\.[^.]*$/, '');
  // speakers（話者の id → 声）と voices（言語 → 声か {役・話者: 声}）の中のパスも、声の名前だけにする
  const inner = (o, at) => Object.fromEntries(Object.entries(o).flatMap(([k, x]) => {
    if (isObj(x)) return [[k, inner(x, `${at}.${k}`)]];
    if (!isPath(x)) return [[k, x]];
    redacted.push(`${at}.${k}`);
    return RE.voice.test(stemOf(x)) ? [[k, stemOf(x)]] : [];
  }));
  for (const [k, x] of Object.entries(v)) {
    if ((k === 'speakers' || k === 'voices') && isObj(x)) { out[k] = inner(x, k); continue; }
    if (isPath(x)) {
      const stem = stemOf(x);
      if ((k === 'expert' || k === 'novice') && RE.voice.test(stem)) out[k] = stem;
      redacted.push(k);
    } else out[k] = x;
  }
  if (!redacted.length) return { text, redacted };
  return { text: JSON.stringify(out, null, 2) + '\n', redacted };
}
// 音声の recipe の声：公開の名前（パスならファイル名、拡張子なし）
export function voiceName(v) {
  if (typeof v !== 'string' || !v) return null;
  const stem = v.split(/[\\/]/).pop().replace(/\.wav$/i, '');
  return RE.voice.test(stem) ? stem : null;
}

// ---------------------------------------------------------------- 書き出し
const readBytesVia = (env, p) => (env.readBytes ? env.readBytes(p) : fromBase64(env.readBase64(p)));
const escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escAttr = (s) => escText(s).replace(/"/g, '&quot;');
const plain = (s) => String(s).replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\\\(|\\\)/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const stepOrder = (k) => (k === 'concl' ? Infinity : +k);
// 書き出す metadata：設定のファイル（FORMAT.CONFIG_FILE）の metadata のうち仕様の項目だけ（時刻・メールなどは入れない）
const META_KEYS = ['description', 'license', 'copyright', 'attribution', 'creators', 'edits', 'accessibility', 'curriculum', 'completion', 'derivedFrom', 'authorship', 'audience', 'citations', 'series', 'primary', 'offer'];

// この書き手が意味を知っている索引の項目（ほかは知らない項目として、作り直しても残す）
const KNOWN_INDEX = new Set(['format', 'version', 'profile', 'requires', 'contracts', 'player', 'generator', 'docId', 'entry', 'sourceSha256', 'files', 'blobs', 'audio', 'components', 'themes', 'metadata', 'excluded', 'extensions', FORMAT.ATTACH_KEY, 'exportedFrom', 'article', 'articleLinks']);
const ATTACH_KNOWN = new Set(['path', 'role', 'title', 'description']);
// JSON の値が同じか（object の項目の順は問わない）
export function sameJson(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => own(b, k) && sameJson(a[k], b[k]));
}
// 作業フォルダの設定のファイル（FORMAT.CONFIG_FILE）の添付の一覧が、索引の index.attachments と同じか（§3.3：ないときは比べない。索引にないのは []）
export function configAttachmentsMatch(conf, index) {
  if (!isObj(conf) || !own(conf, FORMAT.ATTACH_KEY)) return true;
  const want = isObj(index) && Array.isArray(index[FORMAT.ATTACH_KEY]) ? index[FORMAT.ATTACH_KEY] : [];
  return sameJson(conf[FORMAT.ATTACH_KEY], want);
}
// 1 ファイルを作業フォルダに出すときの設定のファイル（§3.3・§3.8）：docId を残し、索引の権利の表示を写し、index.attachments を書く
// （書き直す要がなければ null）。text：今の設定のファイルの文字列（なければ null）。ほかの項目はバイトのまま（kit/core/config-file.mjs）
const RIGHTS = ['license', 'copyright', 'attribution', 'creators', 'edits'];
export function folderConfig(index, text) {
  const meta = isObj(index.metadata) ? index.metadata : {};
  const list = Array.isArray(index[FORMAT.ATTACH_KEY]) ? index[FORMAT.ATTACH_KEY] : null;
  const c = text === null || text === undefined ? null : parseJsonStrict(text);
  const patch = {};
  if (!isObj(c)) { patch.docId = index.docId; patch.metadata = { ...meta }; }
  else {
    const cm = isObj(c.metadata) ? c.metadata : {};
    const add = Object.fromEntries(RIGHTS.filter((k) => own(meta, k) && !own(cm, k)).map((k) => [k, meta[k]]));
    if (Object.keys(add).length) patch.metadata = isObj(c.metadata) ? configMerge(add) : add;
  }
  if (isObj(index.extensions)) {
    const have = isObj(c) && isObj(c.extensions) ? c.extensions : {};
    // 拡張 cast（extensions/cast.md §3）：設定のファイルの形は索引と同じで faces・timing がない（書き出しが台本と音声から書く）。画像のパスは書庫のパスのまま
    const toConf = (k, v) => (k === 'cast' && isObj(v) ? Object.fromEntries(Object.entries(v).filter(([f]) => f !== 'faces' && f !== 'timing')) : v);
    const add = Object.fromEntries(Object.entries(index.extensions).filter(([k]) => ['live', 'embed', 'cast'].includes(k) && !own(have, k)).map(([k, v]) => [k, toConf(k, v)]));
    if (Object.keys(add).length) patch.extensions = configMerge(add);
  }
  if (list && list.length && !(isObj(c) && own(c, FORMAT.ATTACH_KEY))) patch[FORMAT.ATTACH_KEY] = list;
  // 本文（§9C.7）：章のある本文は読む順（article）を必ず書く。つながりの記録（articleLinks）も index と同じ値で残す
  if (isObj(index.article) && Array.isArray(index.article.chapters) && !(isObj(c) && own(c, 'article'))) patch.article = index.article;
  if (isObj(index.articleLinks) && !(isObj(c) && own(c, 'articleLinks'))) patch.articleLinks = index.articleLinks;
  if (!Object.keys(patch).length) return null;
  return updateConfig(isObj(c) ? text : null, patch);
}
// 本文（§9C.1）：index.article の値（path か chapters、と references）と、そのファイルの並び
const articleIndexOf = (ix) => ({ ...(ix.path ? { path: ix.path } : { chapters: ix.chapters.slice() }), ...(ix.references ? { references: ix.references } : {}) });
const articleFilesOf = (ix) => (!isObj(ix) ? [] : typeof ix.path === 'string' ? [ix.path] : Array.isArray(ix.chapters) ? ix.chapters.slice() : []);
// 作業フォルダに本文のファイル（article.md・article/<名前>.md）があるか（読みはしない。本文の道具を読み込むかを決める）
async function articlePresent(env, deckDir) {
  const P = env.path;
  if (typeof env.listFiles === 'function') {
    try { return env.listFiles(deckDir).some((f) => /^(?:article\.md|article\/[^/]+\.md)$/.test(P.relative(deckDir, f).split(P.sep).join('/'))); } catch { return false; }
  }
  return env.exists(P.join(deckDir, 'article.md')) || env.exists(P.join(deckDir, 'article'));
}
// 書き出しの前の id（§8.1。kit/core/slide-ids.mjs の exportIds）：作業フォルダの原稿・口述原稿・音声の記録・timeline.json・comments.json を
// 上限つきで読み、付け替えたものを {writes: {作業フォルダの中のパス: 字}} で返す。付けられない原稿（id の書式の誤り・鍵の重なり）は断る
function exportIdsFor(env, deckDir, srcPath, inDeck, opts) {
  const P = env.path;
  // 上限を超えるもの（読み取りの read-over）は組み立てと同じ build-too-large で、読む前に断る
  const bounded = (p, max, what) => { try { return env.readText(p, max); } catch (e) { if (e && e.code === 'read-over') throw new BuildLimitError(`files read (${what})`, e.n, max); throw e; } };
  const read = (rel, max) => { const p = P.join(deckDir, ...rel.split('/')); return env.exists(p) && inDeck(p) ? bounded(p, max, rel) : null; };
  const entryRel = P.relative(deckDir, P.resolve(srcPath)).split(P.sep).join('/');
  const NAMES = { deck: entryRel, narration: 'narration.md', manifest: 'audio/manifest.json', timeline: 'timeline.json', comments: 'comments.json' };
  const L = READ_LIMITS;
  const files = { deck: bounded(P.resolve(srcPath), L.source, 'source'), narration: read('narration.md', L.narration), manifest: read('audio/manifest.json', L.json), timeline: read('timeline.json', L.json), comments: read('comments.json', L.comments) };
  const x = exportIds(files, opts.idRand ? { rand: opts.idRand } : {});
  if (x.problems.length) fail('slide-ids', 'slides cannot be given ids (§8.1); fix these first: ' + x.problems.map((q) => q.msg).join('; '), x.problems);
  const writes = {}, warnings = [];
  for (const [k, text] of Object.entries(x.changed)) writes[NAMES[k]] = text;
  // 設定のファイルの中の段階・スライドの鍵（授業の部屋の活動 extensions.live.activities・metadata.authorship・articleLinks）も付け替える。ほかのバイトはそのまま
  const cfgText = x.aliases.size ? read(CFG, L.json) : null;
  if (cfgText !== null) {
    let c = null; try { c = parseJsonStrict(cfgText); } catch { c = null; }
    const rk = (k) => { const i = String(k).lastIndexOf(':'); const sk = i < 0 ? k : k.slice(0, i); return x.aliases.has(sk) && !x.ids.has(sk) ? x.aliases.get(sk) + (i < 0 ? '' : k.slice(i)) : k; };
    const remap = (o) => { let n = 0; const out = {}; for (const k of Object.keys(o)) { const nk = k === '*' ? k : rk(k); if (nk !== k) n++; if (!own(out, nk)) out[nk] = o[k]; } return n ? out : null; };
    const patch = {};
    if (isObj(c) && isObj(c.extensions) && isObj(c.extensions.live) && c.extensions.live.v === 1 && isObj(c.extensions.live.activities)) { const a = remap(c.extensions.live.activities); if (a) patch.extensions = configMerge({ live: configMerge({ activities: a }) }); }
    if (isObj(c) && isObj(c.metadata) && isObj(c.metadata.authorship)) { const a = remap(c.metadata.authorship); if (a) patch.metadata = configMerge({ authorship: a }); }
    if (isObj(c) && isObj(c.articleLinks)) { const a = remap(c.articleLinks); if (a) patch.articleLinks = a; }
    if (Object.keys(patch).length) writes[CFG] = updateConfig(cfgText, patch);
  }
  if (x.added.length) warnings.push(`${LOG}: gave ${x.added.length} ${plural(x.added.length, 'slide')} an id (§8.1) and wrote them back to the working folder: ${x.added.map((a) => `${a.key} → ${a.id}`).join(', ')}`);
  for (const o of x.orphans) warnings.push(`${LOG}: narration section "## ${o.key}" matches no slide; it was given the id ${o.id}`);
  // 確かめ：付けた後の原稿はどのスライドも id で、口述原稿のどの見出しも {#id}
  const deck = x.changed.deck ?? files.deck, narr = x.changed.narration ?? files.narration;
  const a = analyzeSlideIds(deck);
  if (a.slides.some((s) => s.rule !== 'id') || /\sdata-key\s*=/.test(sectionTags(deck))) fail('slide-ids', 'internal: a slide is still without an id after assigning ids');
  if (narr !== null && parseNarration(narr).sections?.some((s) => !s.id)) fail('slide-ids', 'internal: a narration heading is still without {#id}');
  return { writes, warnings, added: x.added, orphans: x.orphans };
}
// <section class="slide"> の開始タグだけをつないだもの（手で書いた data-key が残っていないかを見る）
function sectionTags(html) { return (html.match(/<section\b[^>]*>/gi) || []).filter((t) => /\bclass\s*=\s*["']?[^"'>]*\bslide\b/i.test(t)).join(''); }

// env：build-core の env。必須でないもの：env.readBytes(p)（なければ readBase64）、env.compressAudio、env.audioFailed
// opts：build-core の opts（theme など）に加えて
//   build(env, src, opts)  組み立ての関数（既定は build-core の build。編集アプリは自分の組み立てを渡せる）
//   carry                  読み取った文書の索引（編集アプリが作り直すとき）。知らない項目（どの深さでも）と、作られなかった拡張を残す。
//                          identity がなければ derivedFrom は carry のまま（docId を変えない保存は derivedFrom を付けも変えもしない。§7.3）
//   originalNarration      carry の文書の narration.md（あれば。行から作られた拡張を、行を消したら残さないため）
//   identity               {docId, derivedFrom}：新しい教材として保存する（新しい docId・derivedFrom。§3.6.1・§7.3）。FORMAT.CONFIG_FILE を書き直し writes に
//   fromFolder             作業フォルダからの書き出し（CLI の --portable・編集アプリの「1 ファイルを書き出す」）：index.exportedFrom（§3.1）に
//                          {kind: "folder", sourceSha256: この書き出しの sourceSha256} を書く（前の値は置き換える）。時刻・パス・名前は入れない。
//                          ないとき（1 ファイルの保存・貼り付け・deck.html だけ）は書かず、carry に exportedFrom があればそのまま残す
//                          （identity：新しい docId の教材として保存するときは外す。§3.1）
//   attachLimits           添付の上限（kit/core/attachments.mjs の ATTACH_LIMITS を変える。試験用）
//   legacyNoThemePins      1 ファイルの egatari.json に themes を書かない（v0.4.6 までの Studio が書いた 1 ファイルを作る。試験用）
//   idRand                 id のないスライドに付ける id の乱数（rand(n) → n バイト。見本を組むたびに同じ文書にする。kit/core/narration-core.mjs の newSlideId）
//   withoutLiveResults     受け付けるだけで何もしない（前の呼び手のため）。ライブの結果（kit/core/live-results.mjs。参加者の記録）は、いつも入れない：
//                          live-results/ はビルドが読まず（kit/core/build-core.mjs）、attachments/ にある結果（前のバージョンで取り込んだもの）は外して知らせる
//                          （拡張 live §3）。外したものは stats.liveResultsLeftOut（パスの配列）
//   checkSteps             false：本文のステップへのリンクを再生器で確かめない（索引だけを見る試しの書き出し。編集アプリが開くときの exportIndex。書いた文書は使わない）
// 添付（§3.8）：作業フォルダの attachments/ の下のファイル（env.listFiles(dir) → 絶対パスの配列。なければ設定のファイルに書いたものだけ）を
//   上限の内で files に入れ、設定のファイルの役割と題から index.attachments を作る（kit/core/attachments.mjs）。読むのは組み立てと同じ数え方（chargedEnv）
// 返すもの：{html, index, deckMeta, files: {path: Uint8Array}, audio, writes: {path: 文字列}（原稿に残すもの：FORMAT.CONFIG_FILE と、id を付けたときの
//   原稿・口述原稿・記録の JSON）, warnings, stats, playerChange（carry の再生器の名前が違うとき {from, to}、ほかは null）, ids: {added, orphans}}
export async function exportPortable(env0, srcPath, opts = {}) {
  const P = env0.path;
  // 記事（§9C）のある教材は、本文の道具（env.articleTools）を持たない書き手では作り直さない（作り直すと記事が落ちる：§7.2）
  if (isObj(opts.carry) && own(opts.carry, 'article') && typeof env0.articleTools !== 'function') fail('article-unsupported', 'the file has an article (§9C), which this editor does not implement: only tier A edits are possible');
  const deckDir = P.dirname(P.resolve(srcPath));
  const rel = (p) => P.relative(deckDir, p).split(P.sep).join('/');
  const warnings = [], writes = dict();
  const inDeck = (p) => env0.within(p, deckDir);

  // スライドの id（format spec §8.1）：ファイルに書く原稿は、どのスライドにも id、narration.md のどの見出しにも {#id} がある。
  // ないもの（AI が書いたばかりの原稿・旧来の鍵）にはここで付け、作業フォルダにも書き戻す（writes。docId と同じ。次の書き出しも同じ id）
  const idFix = exportIdsFor(env0, deckDir, srcPath, inDeck, opts);
  for (const w of idFix.warnings) warnings.push(w);
  const overlay = new Map();   // 絶対パス → 付け替えた字（組み立ても書き出しもこれを読む）
  for (const [rp, text] of Object.entries(idFix.writes)) { overlay.set(P.resolve(deckDir, ...rp.split('/')), text); writes[rp] = text; }
  // 本文（format spec §9C）：本文の道具（env.articleTools()：kit/core/article-page.mjs と article-messages.mjs。Node の組み立てと、本文のある教材を
  // 開いた編集アプリ（あとで読み込む app/article-tools.js）が持つ。持たない書き手は、本文のある作業フォルダを断る：黙って本文を落とさない。§7.2）
  let AT = null;
  if (await articlePresent(env0, deckDir)) {
    if (typeof env0.articleTools !== 'function') fail('article-unsupported', 'the working folder has an article (§9C), which this editor cannot write into the single file yet: export it with the CLI (npm run portable -- pack)');
    AT = await env0.articleTools();
    // 節の id（§9C.3）：id のない ## の見出しに付け、作業フォルダにも書き戻す（スライドの id と同じ。書き出しは id のない節を出さない）
    const ov = { ...env0, readText: (p, max) => { const o = overlay.get(P.resolve(p)); return o !== undefined ? o : env0.readText(p, max); } };
    const sw = AT.sectionIdWrites(ov, srcPath, opts.idRand ? { rand: opts.idRand } : {});
    for (const [rp, text] of Object.entries(sw.writes)) { overlay.set(P.resolve(deckDir, ...rp.split('/')), text); writes[rp] = text; }
    if (sw.added.length) warnings.push(`${LOG}: gave ${sw.added.length} article ${plural(sw.added.length, 'section')} an id (§9C.3) and wrote them back to the working folder: ${sw.added.map((a) => `${a.file}:${a.line} ${a.id}`).join(', ')}`);
  }
  // 組み立てが読んだファイルを記録する
  const reads = new Set();
  const over = (p) => overlay.get(P.resolve(p));
  const rec = { ...env0,
    readText(p, max) { reads.add(P.resolve(p)); const o = over(p); return o !== undefined ? o : env0.readText(p, max); },
    ...(typeof env0.readTextBytes === 'function' ? { readTextBytes(p, max) { reads.add(P.resolve(p)); const o = over(p); return o !== undefined ? { text: o, bytes: utf8Length(o) } : env0.readTextBytes(p, max); } } : {}),
    readBase64(p, max) { reads.add(P.resolve(p)); const o = over(p); return o !== undefined ? toBase64(utf8(o)) : env0.readBase64(p, max); },
    ...(typeof env0.readBytes === 'function' ? { readBytes(p, max) { const o = over(p); return o !== undefined ? utf8(o) : env0.readBytes(p, max); } } : {}),
    ...(typeof env0.size === 'function' ? { size(p) { const o = over(p); return o !== undefined ? utf8Length(o) : env0.size(p); } } : {}),
  };
  // 組み立てと書き出しで 1 つの数え方（kit/core/build-core.mjs の buildBudget・chargedEnv）：書き出しが読むもの（口述原稿・原稿のファイルの写し・
  // voice.json・設定のファイル・音声と、その圧縮の前の元のファイル・控えの JSON）も、組み立てが読むものと同じ回数と大きさの合計に、読む前に数える
  const budget = buildBudget(opts.limits, 0), LIM = budget.L;
  const env = chargedEnv(rec, budget);
  // 参照音声（AI 音声が声をまねる元の録音。voice.json が指す、作業フォルダの中のもの）：教材に入れない（format spec §5 の recipe。kit/core/ref-voice.mjs）。
  // voice.json は env0 で読む（組み立てが読んだものとして記録すると、伏せる前の voice.json が入ってしまう）。opts.voiceRefDir：名前の声のフォルダ（IRODORI_REF_DIR）
  const refVoices = referenceVoices(env0, deckDir, { refDir: opts.voiceRefDir });
  const refOf = (abs, bytes) => {
    if (!refVoices.length) return null;
    if (!bytes) {
      try {
        const n = typeof env0.size === 'function' ? env0.size(abs) : null;
        if (refVoices.some((x) => x.size === null || n === null || x.size === n)) bytes = readBytesVia(env0, abs);
      } catch { bytes = null; }
    }
    return matchReference(refVoices, rel(abs), bytes);
  };
  // 口述原稿：音声を段階に結び付け、inputHash と拡張の行に使う（build と同じ規則で読む）
  const narrPath = P.join(deckDir, 'narration.md');
  const segs = env.exists(narrPath) && inDeck(narrPath) ? parseNarration(env.readText(narrPath)) : [];
  const badSpeakers = speakerError(segs);   // 話者の宣言の誤り：書き出さない（format spec 1.2 §8.2 Errors）
  if (badSpeakers) fail('speakers', badSpeakers);
  const segByKey = new Map(segs.map((s) => [`${s.slideKey}:${s.stepKey}`, s]));
  const tag = nonce();
  const pend = [], notAudio = new Map();
  const audioRef = (key, file, v) => {
    // §5.1 の形式でないもの（.flac・.ogg・.webm など）は入れずに知らせる（ffmpeg で .wav を .m4a にする圧縮のほかは変換しない）。組み立ても音声なしにする
    if (!own(AUDIO_WRITE_MIME, P.extname(file).toLowerCase())) { if (!notAudio.has(file)) notAudio.set(file, []); notAudio.get(file).push(key); return null; }
    const ref = refOf(file);
    if (ref) { warnings.push(`${LOG}: audio for "${key}" is the reference voice "${ref.rel}" (voice.json); not included: ${REFERENCE_VOICE_RULE}`); return null; }
    if (!segByKey.has(key)) { warnings.push(`${LOG}: audio for "${key}" has no narration step; not included`); return null; }
    if (!(typeof v.dur === 'number' && v.dur > 0)) { warnings.push(`${LOG}: audio for "${key}" has no duration; not included`); return null; }
    pend.push({ key, file, v });
    return `${SCHEME}P${tag}_${pend.length - 1}`;
  };
  const metaPh = { format: FID, placeholder: tag };
  const prefixPh = `<!--archive-${tag}-->`;
  // 組み直す文書（carry）が記録した部品庫の部品は、index.js の sha256 が合う版で組む（format spec §6。kit/core/components-lock.mjs）
  let componentVersions = opts.componentVersions;
  const carryLock = isObj(opts.carry) && Array.isArray(opts.carry.components) && opts.carry.components.length ? readLock(env0, env0.ROOT) : null;
  if (!componentVersions && carryLock) componentVersions = pinsForIndex(carryLock, opts.carry.components).pins;
  // 記録したテーマも、sha256 の合う版で組む（同梱のテーマの版の固定 themes.lock.json。kit/core/themes-lock.mjs。黙って新しい色にしない）。
  // opts.updateThemes（編集アプリの「テーマを更新」）なら今の版
  let themeVersions = opts.themeVersions;
  if (!themeVersions && !opts.updateThemes && isObj(opts.carry) && Array.isArray(opts.carry.themes) && opts.carry.themes.length) {
    let tl = null;
    try { tl = readThemesLock(env0, env0.ROOT); } catch { tl = null; }
    if (tl) themeVersions = themePinsForIndex(tl, opts.carry.themes).pins;
  }
  // ファイルの決まり（§4.2）：基準のまま（外へは繋がらない）。授業の部屋の派生だけが行き先を足す（kit/core/live.mjs の addLive）
  // 本文（§9C.6）は組む前に読む：再生器の本の窓のために、本文の字を字の絞り込みに、体裁（ARTICLE_CSS）を組み立てに渡す（言語と題は原稿から）
  let art0 = null;
  if (AT) {
    let src0 = '';
    try { src0 = env.readText(srcPath); } catch { /* 組み立てが知らせる */ }
    const lang0 = (src0.match(/<html[^>]*\slang\s*=\s*["']([^"']*)["']/i)?.[1] || 'ja').trim() || 'ja';
    const title0 = plain(src0.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || plain(src0.match(/<h2[^>]*>([\s\S]*?)<\/h2>/i)?.[1] || '');
    art0 = AT.renderedArticle(env, srcPath, { lang: lang0, title: title0 });
  }
  const r = (opts.build || coreBuild)(env, srcPath, { ...opts, ...(componentVersions ? { componentVersions } : {}), ...(themeVersions ? { themeVersions } : {}), budget, embedAudio: false, audioRef, deckMeta: metaPh, runtimePrefix: prefixPh, ...(AT && AT.ARTICLE_CSS ? { articleCss: AT.ARTICLE_CSS } : {}), ...(art0 && art0.html ? { articleHtml: art0.html } : {}), policyMeta: policyMeta(policyText()) });
  for (const w of r.stats.warn) warnings.push(w);
  // 固定したパーツのバージョン（設定のファイルの components。展開したフォルダでは元のファイルの記録）が手元にない：別のバージョンで書き出さない
  // （format spec §3.3。組み立てはプレビューのためにカタログの版で続けている）。バージョンを替えるのは作成者が components を書き換えたとき（§7.2 段 C）
  // 展開したフォルダ（tools/portable.mjs の unpack が控えた記録 UNPACKED_RECORD）：同じ名前とバージョンでも、手元の写しの hash が記録と違えば使わない（§3.3）
  const unresolved = Array.isArray(r.stats.partsUnresolved) ? [...r.stats.partsUnresolved] : [];
  {
    const recPath = P.join(deckDir, ...UNPACKED_RECORD.split('/'));
    let rec = null;
    if (Array.isArray(r.stats.parts) && env.exists(recPath) && inDeck(recPath)) { try { rec = parseJsonStrict(env.readText(recPath)); } catch { rec = null; } }
    const list = isObj(rec) && Array.isArray(rec.components) ? rec.components.filter((c) => isObj(c) && typeof c.name === 'string' && typeof c.version === 'string' && typeof c.sha256 === 'string') : [];
    for (const p of r.stats.parts || []) {
      if (p.source !== 'registry' || typeof p.sha256 !== 'string') continue;
      const c = list.find((x) => x.name === p.name && x.version === p.version);
      if (c && c.sha256 !== p.sha256) unresolved.push({ name: p.name, version: p.version, used: null, hash: true });
    }
  }
  if (unresolved.length) {
    const u = unresolved;
    fail('component-unresolved', `Cannot write the file: ${u.map((x) => `${x.name} ${x.version}${x.hash ? ' (the copy here has a different hash from the file\'s record)' : ''}`).join(', ')} ${u.length === 1 ? 'is' : 'are'} not available here, and another version is never used silently (format spec §3.3). The original file still plays as it is. To use another version, change "components" in ${FORMAT.CONFIG_FILE}${u.some((x) => x.used) ? ` (available now: ${u.filter((x) => x.used).map((x) => `${x.name} ${x.used}`).join(', ')})` : ''}.`, { unresolved: u });
  }
  let html = r.html;
  if (new RegExp(`\\bid\\s*=\\s*["']?(?:${[IX_ID, RD_ID, BP, FORMAT.SIGNATURES_ID].map(reEsc).join('|')})`, 'i').test(html)) fail('reserved-id', `the deck uses a reserved id (${IX_ID}, ${RD_ID}, ${BP}…)`);
  // 本文（§9C.6）：組み立てと同じ env で読む（読んだ本文のファイル・文献・画像が依存の閉包に入る）。誤り（§9C.8）があれば書き出さない
  let art = null;
  if (AT) {
    const lang0 = (r.html.match(/<html[^>]*\slang\s*=\s*["']([^"']*)["']/i)?.[1] || 'ja').trim() || 'ja';
    art = art0;
    if (art && art.L.index) {
      const ml = /^ja\b/i.test(lang0) ? 'ja' : 'en';
      const errs = art.problems.filter((x) => x.sev === 'error');
      if (errs.length) fail('article-invalid', `the article has ${errs.length} ${plural(errs.length, 'error')} (§9C.8); fix them first (npm run check): ` + errs.slice(0, 8).map((x) => AT.articleMessage(ml, x)).join(' / '), errs);
      for (const x of art.problems) if (x.sev === 'warn') warnings.push(`${LOG}: article: ${AT.articleMessage(ml, x)}`);
      for (const w of art.warnings) warnings.push(`${LOG}: article: ${w}`);
      art.links = await AT.articleLinkReport(art.L);
      for (const x of art.links.problems) warnings.push(`${LOG}: article: ${AT.articleMessage(ml, x)}`);
      if (art.links.removed.length) warnings.push(`${LOG}: article: dropped ${art.links.removed.length} link ${plural(art.links.removed.length, 'record')} of pairs no longer linked (§9C.7): ${art.links.removed.map((x) => `${x.slide}↔${x.section}`).join(', ')}`);
    } else art = null;
  }

  // 原稿のファイル（依存の閉包）と、部品庫・テーマ庫の参照
  const files = dict();
  const compDir = vendorDir(P, env.ROOT), themeDir = P.join(env.ROOT, 'themes'), vThemeDir = themesVendorDir(P, env.ROOT);
  const regComp = new Map(), regTheme = new Map(), regThemeVer = new Map();
  const componentLock = readLock(env0, env0.ROOT);
  const componentDirs = Object.entries(r.stats.componentVersions || {}).map(([name, version]) => ({ name, version, dir: resolveComponent(P, env.ROOT, componentLock, name, version) }));
  const userThemeRoots = new Map();   // 1 ファイルに入れる利用者のテーマのフォルダ → その利用者のテーマのフォルダ（LICENSE* を足すため）
  for (const p of [...reads].sort()) {
    if (inDeck(p)) {
      const rp = rel(p);
      if (rp.startsWith('audio/')) continue;               // 音声は下で（manifest と控えの JSON は入れない）
      const why = excludedReason(rp);
      if (why) { warnings.push(`${LOG}: "${rp}" was read by the build but is excluded (${why}); the archive cannot rebuild it`); continue; }
      // キャラクターの画像（拡張 cast §3）：メタデータを外したもの（組み立てが入れた data URI と同じバイト。展開して組み直しても同じ）
      files[rp] = r.castStripped && own(r.castStripped, rp) ? r.castStripped[rp] : readBytesVia(env, p);
    } else if (env.within(p, compDir)) {
      // 場所から版を推測しない。同じ写しを指す版でも、組み立てが選んだ版を記録する。
      for (const { name, version, dir } of componentDirs) {
        if (!dir || !env.within(p, dir)) continue;
        if (!regComp.has(name)) regComp.set(name, { version, files: new Map() });
        regComp.get(name).files.set(P.relative(dir, p).split(P.sep).join('/'), readBytesVia(env, p));
      }
    } else if (env.within(p, vThemeDir)) {
      // vendor/themes/<名前>/<版>/…：同梱のテーマの前の版の写し（教材が記録した版で組んだ。kit/core/themes-lock.mjs）。今の版と同じ名前で記録する
      const [name, version] = P.relative(vThemeDir, p).split(P.sep);
      const k = P.relative(P.join(vThemeDir, name, version), p).split(P.sep).join('/');
      if (excludedFromThemeHash(k)) continue;   // README*・LICENSE*・*.md はテーマの hash に入れない（format spec §6）
      if (!regTheme.has(name)) regTheme.set(name, new Map());
      regThemeVer.set(name, version);
      regTheme.get(name).set(k, readBytesVia(env, p));
    } else if (env.within(p, themeDir)) {
      const name = P.relative(themeDir, p).split(P.sep)[0];
      const k = P.relative(P.join(themeDir, name), p).split(P.sep).join('/');
      if (excludedFromThemeHash(k)) continue;   // README*・LICENSE*・*.md はテーマの hash に入れない（format spec §6）
      if (!regTheme.has(name)) regTheme.set(name, new Map());
      regTheme.get(name).set(k, readBytesVia(env, p));
    } else {
      // 利用者のテーマのフォルダ（EGATARI_THEMES・~/.egatari/themes）のテーマ：原稿の themes/<名前>/ として入れる（ほかの端末・編集アプリでも同じテーマで組み直せる）
      const u = (Array.isArray(rec.themeDirs) ? rec.themeDirs : []).find((d) => env.within(p, d));
      if (!u) continue;
      const rp = 'themes/' + P.relative(u, p).split(P.sep).join('/');
      if (excludedFromThemeCopy(rp.split('/').slice(2).join('/'))) continue;   // 利用者のテーマの README*・*.md は写さない
      userThemeRoots.set(P.join(u, P.relative(u, p).split(P.sep)[0]), u);
      if (files[rp] || env.exists(P.join(deckDir, ...rp.split('/')))) { warnings.push(`${LOG}: "${rp}" from a user theme folder clashes with the deck's own file; not included`); continue; }
      files[rp] = readBytesVia(env, p);
    }
  }
  // 利用者のテーマの LICENSE*（最上位）：組み立ては読まないが、テーマの資源を配り直す 1 ファイルには付けて入れる（書体・ロゴの使用条件。§3.3 の閉包）。
  // テーマの hash には入れない。一覧の口（env.listFiles）があればそれで、なければよくある名前を探す
  for (const [root, u] of userThemeRoots) {
    const cands = new Set(['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENCE', 'LICENCE.txt'].map((f) => P.join(root, f)));
    if (typeof env.listFiles === 'function') { try { for (const f of env.listFiles(root) || []) if (P.dirname(f) === root) cands.add(f); } catch { /* 一覧できない */ } }
    for (const f of [...cands].sort()) {
      const base = P.basename(f);
      if (!isThemeLicense(base) || !env.exists(f) || !env.within(f, root) || !env.within(f, u)) continue;
      const rp = 'themes/' + P.relative(u, f).split(P.sep).join('/');
      if (files[rp]) continue;
      if (env.exists(P.join(deckDir, ...rp.split('/')))) { warnings.push(`${LOG}: "${rp}" from a user theme folder clashes with the deck's own file; not included`); continue; }
      files[rp] = readBytesVia(env, f);
    }
  }
  // 原稿のフォルダのテーマ（<作業フォルダ>/themes/<名前>/ など、組み立てが使ったテーマのフォルダのうち作業フォルダの中のもの）の LICENSE*（最上位）も
  // 同じく 1 ファイルに入れる（hash には入れない。利用者のテーマと同じ決まり）。作業フォルダそのものはテーマのフォルダとして扱わない
  for (const d of Array.isArray(r.stats.themeDirs) ? r.stats.themeDirs : []) {
    const root = P.resolve(d);
    if (!inDeck(root) || root === P.resolve(deckDir)) continue;
    const cands = new Set(['LICENSE', 'LICENSE.txt', 'LICENSE.md', 'LICENCE', 'LICENCE.txt'].map((f) => P.join(root, f)));
    if (typeof env.listFiles === 'function') { try { for (const f of env.listFiles(root) || []) if (P.dirname(f) === root) cands.add(f); } catch { /* 一覧できない */ } }
    for (const f of [...cands].sort()) {
      if (!isThemeLicense(P.basename(f)) || !env.exists(f) || !inDeck(f) || !env.within(f, root)) continue;
      const rp = rel(f);
      if (files[rp]) continue;
      const why = excludedReason(rp);
      if (why) { warnings.push(`${LOG}: "${rp}" (theme licence) is excluded (${why}); not included`); continue; }
      files[rp] = readBytesVia(env, f);
    }
  }
  // 原稿が参照音声を使っている（<audio src> など。組み立てが HTML に埋め込んだ）：外すと HTML に残るので、書き出しを断る
  for (const [rp, b] of Object.entries(files)) {
    const ref = matchReference(refVoices, rp, b);
    if (ref) fail('reference-voice', `"${rp}" is the reference voice "${ref.rel}" (voice.json) and the slides use it; remove it from the slides or move the recording out of the working folder: ${REFERENCE_VOICE_RULE}`, { path: rp, reference: ref.rel });
  }
  const entry = rel(P.resolve(srcPath));
  if (!files[entry]) files[entry] = readBytesVia(env, P.resolve(srcPath));
  // voice.json（TTS の設定。build は読まない）：個人のパスを伏せる
  const vPath = P.join(deckDir, 'voice.json');
  if (env.exists(vPath) && inDeck(vPath)) {
    const red = redactVoiceJson(env.readText(vPath));
    if (red.redacted.length) warnings.push(`${LOG}: voice.json: local paths redacted (${red.redacted.join(', ')})`);
    files['voice.json'] = utf8(red.text);
  }
  // 設定のファイル（FORMAT.CONFIG_FILE）：docId（一度だけ作り、原稿に残して書き出しのたびに同じものを使う）と metadata
  const ePath = P.join(deckDir, CFG);
  let econf = {}, etext = null;
  if (env.exists(ePath) && inDeck(ePath)) {
    const text = etext = env.readText(ePath);   // 上限で断るもの（build-too-large）は設定の誤りにしない
    try { econf = parseJsonStrict(text); } catch (e) { fail('bad-config', `${CFG}: ${e.message}`); }
    if (!isObj(econf)) fail('bad-config', `${CFG}: not an object`);
  }
  if (own(econf, 'docId') && !(typeof econf.docId === 'string' && RE.docId.test(econf.docId))) fail('bad-config', `${CFG}: docId "${econf.docId}" is not a lowercase UUID`);
  // 授業の部屋の設定（extensions.live。format spec の extensions/live.md）：教材には鍵を残さない（鍵は書き出す再生専用の派生にだけ入る。kit/core/live.mjs）
  if (isObj(econf.extensions) && own(econf.extensions, 'live')) {
    if (!isObj(econf.extensions.live)) fail('bad-config', `${CFG}: extensions.live is not an object`);
    if (econf.extensions.live.v === 1 && own(econf.extensions.live, 'key')) fail('bad-config', `${CFG}: extensions.live.key must not be stored in the file (the key goes only into the exported play-only file); remove it`);
  }
  // 新しい教材として保存（§7.3）：新しい docId と derivedFrom（§3.6.1）。原稿のフォルダの設定のファイルも書き換える（writes）
  if (opts.identity) {
    const id = opts.identity;
    if (!(typeof id.docId === 'string' && RE.docId.test(id.docId))) fail('bad-config', `identity: docId "${id.docId}" is not a lowercase UUID`);
    // ほかの項目（ほかの作り手の項目も）はバイトのまま（§3.3。kit/core/config-file.mjs）
    const text = updateConfig(etext, { docId: id.docId, metadata: isObj(econf.metadata) ? configMerge({ derivedFrom: id.derivedFrom || undefined }) : (id.derivedFrom ? { derivedFrom: id.derivedFrom } : {}) });
    econf = parseJsonStrict(text);
    writes[CFG] = text;
  } else if (!own(econf, 'docId')) {
    const text = updateConfig(etext, { docId: newDocId() });
    econf = parseJsonStrict(text);
    writes[CFG] = text;
  }
  files[CFG] = writes[CFG] ? utf8(writes[CFG]) : readBytesVia(env, ePath);
  const docId = econf.docId;

  // 添付（§3.8）：attachments/ の下の通常のファイル（リンクはたどらない）。上限（ATTACH_LIMITS）を超えるものは読まずに外して知らせる
  const attachList = [], liveLeft = [];
  {
    const aDir = P.join(deckDir, FORMAT.ATTACH_DIR);
    const found = [];
    const sizeOf = (p) => { if (typeof env.size !== 'function') return null; try { const n = env.size(p); return Number.isFinite(n) ? n : null; } catch (e) { if (e && e.code === 'build-not-a-file') return -1; return null; } };
    const consider = (abs) => {
      if (!inDeck(abs)) { warnings.push(`${LOG}: attachment "${rel(abs)}" is outside the working folder; not included`); return; }
      const n = sizeOf(abs);
      if (n === -1) { warnings.push(`${LOG}: attachment "${rel(abs)}" is not a regular file; not included`); return; }
      found.push({ path: rel(abs), size: n });
    };
    if (env.exists(aDir) && inDeck(aDir)) {
      if (typeof env.listFiles === 'function') for (const abs of env.listFiles(aDir)) consider(abs);
      else {
        // 一覧の口がない env：設定のファイルに書いたものだけ
        const list = Array.isArray(econf[FORMAT.ATTACH_KEY]) ? econf[FORMAT.ATTACH_KEY] : [];
        for (const e of list) if (isObj(e) && isAttachPath(e.path) && !pathProblem(e.path)) { const abs = P.join(deckDir, ...e.path.split('/')); if (env.exists(abs) && env.isFile(abs)) consider(abs); }
      }
    }
    const carryList = isObj(opts.carry) && Array.isArray(opts.carry[FORMAT.ATTACH_KEY]) ? opts.carry[FORMAT.ATTACH_KEY] : null;
    // 参照音声は添付にしない（音声はもともと添付にならないが、決まりの名前を添えて知らせる）
    for (let i = found.length - 1; i >= 0; i--) {
      const pr = matchReference(refVoices, found[i].path);
      if (pr) { warnings.push(`${LOG}: attachment "${found[i].path}" is the reference voice "${pr.rel}" (voice.json); not included: ${REFERENCE_VOICE_RULE}`); found.splice(i, 1); }
    }
    const plan = planAttachments(found, econf, { carry: carryList, limits: opts.attachLimits });
    for (const x of plan.problems) warnings.push(`${LOG}: ${problemText(x)}`);
    const L = plan.limits;
    let total = 0;
    const got = new Set();
    for (const p of plan.include) {
      // §3.8：スライドの原稿か依存が参照するファイル（組み立てが読んだもの）は描画の資産で、添付にはしない（中身は資産として入っている）
      if (reads.has(P.resolve(P.join(deckDir, ...p.split('/'))))) { warnings.push(`${LOG}: attachment "${p}" is used by the slides or a part (a rendering asset, §3.8); not listed as an attachment`); continue; }
      const b = files[p] || readBytesVia(env, P.join(deckDir, ...p.split('/')));
      // ライブの結果（拡張 live §3）：参加者の記録なので、いつも入れない（live-results/ へ移すよう知らせる）
      if (isLiveResults(b)) { liveLeft.push(p); continue; }
      // 名前を変えた参照音声の写し（中身が同じ）も外す
      const pc = matchReference(refVoices, p, b);
      if (pc) { warnings.push(`${LOG}: attachment "${p}" is the reference voice "${pc.rel}" (voice.json); not included: ${REFERENCE_VOICE_RULE}`); continue; }
      // 中身が音声・動画（名前では分からないもの）：入れない
      const media = attachMediaProblem(p, b.subarray(0, 64));
      if (media) { warnings.push(`${LOG}: ${problemText(media)}`); continue; }
      // 一覧の後で大きくなったもの：読んだ大きさで確かめ直す
      if (b.length > L.fileBytes) { warnings.push(`${LOG}: ${problemText({ code: 'attachTooLarge', path: p, n: b.length, max: L.fileBytes })}`); continue; }
      if (total + b.length > L.totalBytes) { warnings.push(`${LOG}: ${problemText({ code: 'attachTotal', path: p, n: total + b.length, max: L.totalBytes })}`); continue; }
      // 中身（§3.8 の役割ごとの型と条件。kit/core/attach-content.mjs）：入れない問題（must・should）があれば外して知らせる。気をつけるだけのものは知らせて入れる
      const insp = await inspectAttachment(p, b);
      for (const x of insp.problems) warnings.push(`${LOG}: ${problemText(x)}`);
      if (insp.problems.some(blocking)) continue;
      total += b.length;
      files[p] = b; got.add(p);
    }
    for (const x of liveLeft) warnings.push(`${LOG}: "${x}" is live session results (participants' questions and answers): not put in an Egatari file (live extension §3); move it to ${FORMAT.LIVE_RESULTS_DIR}/`);
    const carryBy = new Map((carryList || []).filter((c) => isObj(c) && typeof c.path === 'string').map((c) => [c.path, c]));
    for (const e of plan.list) if (got.has(e.path)) attachList.push(copyUnknown(e, carryBy.get(e.path), ATTACH_KNOWN));
    // §3.3：1 ファイルの設定のファイルの attachments は index.attachments と同じにする（展開したフォルダから組み直しても同じ一覧）。
    // 作業フォルダの設定のファイルは書き換えない（一覧に出ないものの項目も残す）
    const have = own(econf, FORMAT.ATTACH_KEY) ? econf[FORMAT.ATTACH_KEY] : undefined;
    if (!(have === undefined && !attachList.length) && !sameJson(have, attachList)) {
      files[CFG] = utf8(updateConfig(new TextDecoder().decode(files[CFG]), { [FORMAT.ATTACH_KEY]: attachList.length ? attachList : undefined }));
      if (have !== undefined) warnings.push(`${LOG}: ${CFG}: the copy in the single file lists only the attachments listed for readers (${attachList.length} of ${Array.isArray(have) ? have.length : 0}); the working folder's ${CFG} is unchanged`);
    }
  }
  // 1 ファイルの中の設定のファイルには、使った部品庫の部品の版（components）を書く（format spec §3.3：展開したフォルダを組み直しても版が変わらない。
  // 展開して、もう一度まとめても同じバイト）。作業フォルダの設定のファイルは変えない（作業フォルダは固定がなければ既定の版に付いていく）。
  // 作業フォルダに components があれば、それをそのまま使う（組み立てもそれで版を選んだ）
  if (r.stats.componentsCatalogue) {
    // 使ったパーツだけ（§3.3：index.components の registry の項目とちょうど同じ）。作業フォルダの設定のファイルの、使わなくなったパーツの固定は写さない
    const pins = {};
    // 同じライブラリの 2 つのバージョンが入るとき（§6.1）は、その名前だけ小さい順の配列にする。1 つなら今までどおり字（今のファイルのバイトは変わらない）。
    // 組み立てはライブラリのバージョンをパーツの requires から決めるので、配列は記録（§3.3：index.components のとおり）のためのもの
    const seen = new Map();
    for (const p of r.stats.parts) if (p.source === 'registry') { if (!seen.has(p.name)) seen.set(p.name, new Set()); seen.get(p.name).add(p.version); }
    for (const [name, vs] of seen) pins[name] = vs.size === 1 ? [...vs][0] : [...vs].sort(cmpSemver);
    files[CFG] = utf8(updateConfig(new TextDecoder().decode(files[CFG]), { componentsCatalogue: r.stats.componentsCatalogue, components: pins }));
  }
  if (!own(econf, 'components') && !r.stats.componentsCatalogue) {
    const used = {};
    for (const t of r.stats.components) {
      const name = t.slice(2);
      if (!files[`components/${name}/index.js`] && regComp.has(name) && regComp.get(name).files.has('index.js') && RE.registryName.test(name)) used[name] = regComp.get(name).version;
    }
    if (Object.keys(used).length) {
      files[CFG] = utf8(updateConfig(new TextDecoder().decode(files[CFG]), { components: Object.fromEntries(Object.keys(used).sort().map((k) => [k, used[k]])) }));
    }
  }
  // 使ったテーマ（index.themes。format spec §6）：{name, version, sha256, source, extends?}。親も別の項目に記録する。version はテーマ自身の版（§3.8。Studio の版ではない）：
  //   同梱のテーマ（registry）は固定のファイル（themes.lock.json）の版（組み立てが使った版。stats.themeVersions。同梱のテーマはどれも固定のファイルにある：
  //   npm run themes:check）。原稿のフォルダのテーマ・利用者のテーマ（embedded：1 ファイルの themes/<名前>/ に入る）は theme.json の version、
  //   なければ "local"（§6。組み直しでは sha256 で見分ける）。sha256 は組み立てが読んだファイル（文書 README*・LICENSE*・*.md を除く）の行から
  const themeHash = async (m) => { const lines = []; for (const k of [...m.keys()].sort(cmpCodePoint)) lines.push(`${k}\t${await sha256Hex(identityBytes(k, m.get(k)))}\n`); return sha256Hex(lines.join('')); };
  const ownVersion = (m) => { try { const v = m.has('theme.json') ? JSON.parse(new TextDecoder().decode(m.get('theme.json'))).version : null; return typeof v === 'string' && VERSION_RE.test(v) ? v : null; } catch { return null; } };
  const ownParent = (m) => { try { const p = m.has('theme.json') ? JSON.parse(new TextDecoder().decode(m.get('theme.json'))).extends : null; return typeof p === 'string' && p ? { extends: p } : {}; } catch { return {}; } };
  const themes = [];
  // 名前の順（前の版の写し vendor/themes/ は themes/ より後に読まれるが、記録の並びは変えない）
  for (const [name, m] of [...regTheme].sort((a, b) => cmpCodePoint(a[0], b[0]))) {
    if (!RE.registryName.test(name)) { warnings.push(`${LOG}: theme "${name}" is not a registry name (${RE.registryName}); not recorded`); continue; }
    const tv = regThemeVer.get(name) || (r.stats.themeVersions && r.stats.themeVersions[name]) || ownVersion(m) || 'local';
    themes.push({ name, version: tv, sha256: await themeHash(m), source: 'registry', ...ownParent(m) });
  }
  {
    // 原稿のフォルダの中のテーマのフォルダと、利用者のテーマのフォルダのテーマ（組み立てが使ったもの。r.stats.themeDirs）
    const userRoots = Array.isArray(rec.themeDirs) ? rec.themeDirs : [];
    const emb = [];
    for (const d of Array.isArray(r.stats.themeDirs) ? r.stats.themeDirs : []) {
      const dir = P.resolve(d);
      if (dir === P.resolve(deckDir) || env.within(dir, themeDir) || env.within(dir, vThemeDir)) continue;
      if (!inDeck(dir) && !userRoots.some((u) => env.within(dir, u))) continue;
      const name = P.basename(dir);
      if (regTheme.has(name) || emb.some((e) => e.name === name)) continue;
      const m = new Map();
      for (const p of [...reads].sort()) {
        if (!env.within(p, dir)) continue;
        const k = P.relative(dir, p).split(P.sep).join('/');
        if (!excludedFromThemeHash(k)) m.set(k, readBytesVia(env, p));
      }
      if (m.size) emb.push({ name, version: ownVersion(m) || 'local', sha256: await themeHash(m), source: 'embedded', ...ownParent(m) });
    }
    themes.push(...emb.sort((a, b) => cmpCodePoint(a.name, b.name)));
  }
  // 1 ファイルの中の設定のファイルの themes（§3.8）：index.themes のどの項目もその版で、ちょうどそれだけを書く（親のテーマ extends も、"local" も）。
  // 展開したフォルダを組み直してもテーマの色が黙って変わらない（部品の components と同じ。作業フォルダの設定のファイルは変えない）
  if (themes.length && !opts.legacyNoThemePins) {
    const pins = Object.fromEntries([...themes].sort((a, b) => cmpCodePoint(a.name, b.name)).map((t) => [t.name, t.version]));
    if (!sameJson(econf.themes, pins)) files[CFG] = utf8(updateConfig(new TextDecoder().decode(files[CFG]), { themes: pins }));
  }

  // 本文（§9C.1・§9C.7）：1 ファイルの中の設定のファイルに、章の読む順（article。展開するときに要る）と、つながりの記録（articleLinks。
  // もうつながっていない組を外したもの。index.articleLinks と同じ値）を書く。作業フォルダの設定のファイルは変えない
  if (art) {
    for (const p of [...articleFilesOf(art.L.index), ...(art.L.index.references ? [art.L.index.references] : [])]) if (!files[p]) fail('article-invalid', `the article file "${p}" was not read into the archive`);
    const cur = parseJsonStrict(new TextDecoder().decode(files[CFG]));
    const patch = {};
    if (art.L.index.chapters && !sameJson(cur.article, articleIndexOf(art.L.index))) patch.article = articleIndexOf(art.L.index);
    const links = art.links.pruned;
    if (!sameJson(cur.articleLinks, links === null ? undefined : links)) patch.articleLinks = links === null ? undefined : links;
    if (Object.keys(patch).length) files[CFG] = utf8(updateConfig(new TextDecoder().decode(files[CFG]), patch));
  }
  // 外したもの・パスの規則
  const pathErr = checkArchivePaths(Object.keys(files));
  if (pathErr.length) fail('bad-path', 'archive paths break §3.3: ' + pathErr.join('; '), pathErr);
  for (const p of Object.keys(files)) {
    if (!/^(?:text|application\/(?:json|xml))|svg/.test(mimeOf(p))) continue;
    const t = new TextDecoder().decode(files[p]);
    if (/(?:\/Users\/|\/home\/)[^\s"'<>/]+|[A-Za-z]:\\(?:Users|Documents and Settings)\\/.test(t)) warnings.push(`${LOG}: "${p}" seems to contain a device-specific path (check before sharing)`);
  }

  // 音声：埋め込みと同じく AAC に圧縮（ffmpeg がなければ WAV のまま）。同じ中身は 1 つの塊に
  const audioFiles = dict(), audio = dict(), fileOfSrc = new Map();
  const segJson = (v) => {
    const p = P.join(deckDir, 'audio', `seg_${v.digest}.json`);
    if (!v.digest || !/^[0-9a-f]+$/.test(v.digest) || !env.exists(p) || !inDeck(p)) return null;
    const text = env.readText(p);   // 上限で断るもの（build-too-large）は飲み込まない
    try { return JSON.parse(text); } catch { return null; }
  };
  for (const { key, file, v } of pend) {
    let apath = fileOfSrc.get(file);
    if (!apath) {
      // 圧縮は env の外で元のファイルを読む：chargedEnv の compressAudio が読む前に数え、数えた大きさまでだけ読ませる（通常のファイルでなければ断る）。
      // 圧縮したものは env を通して読む（数える）
      const packed = env.compressAudio ? env.compressAudio(file) : file;
      const bytes = readBytesVia(env, packed);
      const ext = P.extname(packed).toLowerCase();
      let ar = P.relative(P.join(deckDir, 'audio'), file).split(P.sep).join('/');
      if (ar.startsWith('..')) ar = P.basename(file);
      apath = 'audio/' + ar.replace(/\.[^./]*$/, '') + ext;
      if (audioFiles[apath]) fail('audio-collision', `two audio files map to ${apath}`);
      audioFiles[apath] = bytes;
      fileOfSrc.set(file, apath);
    }
    const seg = segByKey.get(key);
    const rcd = { file: apath, dur: v.dur, cues: v.sync === 'none' ? [] : (v.cues || []), sync: v.sync || 'auto', kind: v.kind || 'tts' };
    // inputHash：manifest にあればそれ（展開したフォルダ）。なければ今の口述原稿から。ただし控えの JSON の声と文で作り直した digest が
    // manifest の digest と違う（原稿を直した後に合成していない）なら、今の原稿の hash は使えないので「古い」印の値にする
    const sj = segJson(v);
    if (typeof v.inputHash === 'string' && RE.sha256.test(v.inputHash)) rcd.inputHash = v.inputHash;
    else if (own(v, 'inputHash') && v.inputHash === null) rcd.inputHash = null;   // 展開したフォルダ：分からないまま（古い）
    else {
      rcd.inputHash = await inputHash(seg);
      if (sj && sj.voice && v.digest) {
        const d = (await sha256Hex(segDigestInput(seg, sj.voice))).slice(0, 12);
        // 原稿を直した後に合成していない：どの原稿から作ったか分からないので null（§5.2。読み手は古いとみなす）
        if (d !== v.digest) { rcd.inputHash = null; warnings.push(`${LOG}: audio for "${key}" was made from older narration (stale)`); }
      }
    }
    if (rcd.kind === 'tts') rcd.recipe = isObj(v.recipe) ? v.recipe : recipeOf(sj, v, seg);
    if (v.digest) rcd.recipeDigest = String(v.digest);
    if (typeof v.processing === 'string') rcd.processing = v.processing;
    if (isOffset(v.startOffset) && v.startOffset > 0) rcd.startOffset = v.startOffset;
    audio[key] = rcd;
  }
  for (const [file, keys] of notAudio) warnings.push(`${LOG}: audio "${P.basename(file)}" (${keys.map((k) => `"${k}"`).join(', ')}) is not MP3, AAC in MP4 (.m4a) or WAV (format spec §5.1); left out, so ${plural(keys.length, 'that step', 'those steps')} play${keys.length === 1 ? 's' : ''} without audio. Convert it, e.g. ffmpeg -i "${P.basename(file)}" "${P.basename(file).replace(/\.[^.]*$/, '')}.mp3"`);
  if (env.audioFailed && env.audioFailed()) warnings.push(`${LOG}: could not compress audio to AAC (no ffmpeg?); WAV is embedded and the file is large`);

  // 塊：中身の sha256 の先頭 32 字を id に（同じ中身は 1 つ）
  const all = { ...files, ...audioFiles };
  // ライブの結果の置き場所（FORMAT.LIVE_RESULTS_DIR）の下は、どの道からも入れない（拡張 live §3。ビルドは読まないので、ここに来るのは誤り）
  { const bad = Object.keys(all).find((p) => p.split('/')[0].toLowerCase() === FORMAT.LIVE_RESULTS_DIR); if (bad) fail('live-results', `internal: "${bad}" is under ${FORMAT.LIVE_RESULTS_DIR}/ (live session results are never put in an Egatari file)`); }
  const shaOf = dict();
  for (const p of Object.keys(all)) shaOf[p] = await sha256Hex(all[p]);
  const srcSha = await sourceSha256(Object.fromEntries(Object.keys(files).map((p) => [p, shaOf[p]])));
  const fileMap = dict(), blobs = dict();
  // 塊（base64）を作る前に、できる文書の大きさを見積もって組んだ文書の上限（bundledChars）で確かめる（塊ごとの要素の分も）
  const CHUNK_TAG = `<script type="application/octet-stream" id="${BP}${'0'.repeat(32)}-0000"></script>\n`.length;
  let chunkChars = 0;
  { const seenSha = new Set();
    for (const p of Object.keys(all)) {
      if (seenSha.has(shaOf[p])) continue; seenSha.add(shaOf[p]);
      const b = all[p], n = Math.max(1, Math.ceil(b.length / LIMITS.chunkBytes));
      chunkChars += Math.ceil(b.length / 3) * 4 + n * CHUNK_TAG;
    }
    const projected = html.length + chunkChars;
    if (projected > LIM.bundledChars) throw new BuildLimitError('portable document (archive chunks)', projected, LIM.bundledChars); }
  // 塊の id と索引の記録だけを先に（base64 はすべての大きさを確かめた後に作る）
  const chunkJobs = [];
  for (const p of Object.keys(all).sort(cmpCodePoint)) {
    const id = shaOf[p].slice(0, 32);
    fileMap[p] = id;
    if (blobs[id]) { if (blobs[id].sha256 !== shaOf[p]) fail('blob-collision', `blob id collision at ${id}`); continue; }
    const b = all[p], ids = [];
    const n = Math.max(1, Math.ceil(b.length / LIMITS.chunkBytes));
    if (n - 1 > LIMITS.chunkMax) fail('too-large', `${p}: more than ${LIMITS.chunkMax + 1} chunks`);
    for (let j = 0; j < n; j++) ids.push(`${BP}${id}-${j}`);
    chunkJobs.push({ id, b, n });
    blobs[id] = { mime: p.startsWith('audio/') ? AUDIO_WRITE_MIME[P.extname(p).toLowerCase()] : isAttachPath(p) ? attachmentMime(p) : mimeOf(p), bytes: b.length, sha256: shaOf[p], chunks: ids };
  }

  // 部品とテーマ
  const components = [];
  let embeddedCode = false;
  const partTags = new Set((r.stats.parts || []).map((p) => p.tag).filter(Boolean));
  for (const t of (r.stats.legacyComponents || r.stats.components).filter((t) => !partTags.has(t))) {
    const name = t.slice(2), local = `components/${name}/index.js`;
    // sha256：同一性の hash（改行をそろえる。format spec §6、kit/core/identity-hash.mjs）
    if (files[local]) { components.push({ tag: t, name, version: 'local', sha256: await sha256Hex(normalizeEol(files[local])), source: 'embedded', path: local }); embeddedCode = true; }
    else if (regComp.has(name) && regComp.get(name).files.has('index.js')) {
      if (!RE.registryName.test(name)) { warnings.push(`${LOG}: component ${t} is not a registry name (${RE.registryName}); not recorded`); continue; }
      // version：部品庫（egatari/components）のリリースの版（format spec §6）
      components.push({ tag: t, name, version: regComp.get(name).version, sha256: await sha256Hex(normalizeEol(regComp.get(name).files.get('index.js'))), source: 'registry' });
    }
  }
  // 2.0：組み立てが実際に書いたパーツだけを依存の順に記録する。ライブラリには tag がなく、同じ名前の別の版も残す。
  // 完全なコードの同一性と、絞り込んで書いたコードの hash は別（§6.2）。埋め込みも meta の名前・版をそのまま使う。
  for (const p of r.stats.parts || []) {
    const sha256 = await sha256Hex(normalizeEol(utf8(p.fullCode)));
    if (p.source === 'registry' && sha256 !== p.sha256) fail('component-hash', `${p.name}@${p.version}: code differs from its locked sha256`);
    const c = { name: p.name, version: p.version, sha256, source: p.source, ...(p.tag ? { tag: p.tag } : {}), requires: p.requires };
    if (p.source === 'embedded') { c.path = p.path; embeddedCode = true; }
    if (p.license) c.license = p.license;
    if (p.renderers) c.renderers = p.renderers;
    if (p.subset) c.subset = { keys: p.subset.keys, ...(p.subset.names ? { names: p.subset.names } : {}), sha256: await sha256Hex(utf8(p.code.replace(/\r\n?/g, '\n'))) };   // 逃がす前のコード（format spec §6.1 Placement・§6.2）
    components.push(c);
  }
  for (const c of components) if (c.tag && r.stats.viewerInputs?.[c.tag] === true) c.viewerInput = true;
  // 原稿の中で動くもの（スクリプト・イベントの属性・javascript: の URL・取り込む SVG や HTML の中のもの・JavaScript のファイル）も、
  // 文書が持ち込むコード。読み手と同じ規則（kit/core/code-scan.mjs、§6）で中身から決める
  const deckSrc = new TextDecoder().decode(files[entry]);
  // 組んだ文書そのもの（取り込み・前処理の後。build の stats.codeReasons）と、文書に入れる原稿のファイルの全体（拡張子によらない補い）の両方で
  if (r.stats.codeReasons.length || codeReasons(files, { entry }).length) embeddedCode = true;

  // 拡張の行 → extensions.<名前>[<段階の鍵>].<欄>（同じ欄が繰り返せば配列）
  const extensions = extensionsFrom(segs);
  // 設定の live と embed は未知の版・任意の追加項目もそのまま索引へ写す（§9A）
  const confLive = isObj(econf.extensions) && isObj(econf.extensions.live) ? econf.extensions.live : null;
  if (isObj(econf.extensions)) for (const name of ['live', 'embed']) if (own(econf.extensions, name)) extensions[name] = econf.extensions[name];
  // 拡張 cast（extensions/cast.md §2・§3）：組み立てが作ったデータ（画像は data URI、faces は台本から）。誤りがあれば入れず知らせる（品質チェックが同じ code で言う）
  if (r.cast) extensions.cast = r.cast;
  else if (isObj(econf.extensions) && own(econf.extensions, 'cast')) warnings.push(`${LOG}: ${CFG}: extensions.cast has errors; the characters are left out of the file (run the quality check)`);
  // 拡張 cast の時刻（§2.3）：組み立てが音声から作った turns・mouth に、その段階の音声の塊の sha256 を audio として結ぶ
  if (r.cast && isObj(r.castTiming)) {
    const fileOfKey = new Map(pend.map(({ key, file }) => [key, file]));
    const timing = {};
    for (const k of Object.keys(r.castTiming)) {
      const ap = fileOfKey.has(k) ? fileOfSrc.get(fileOfKey.get(k)) : null;
      if (ap && audio[k] && shaOf[ap]) timing[k] = { audio: shaOf[ap], ...r.castTiming[k] };
    }
    if (Object.keys(timing).length) extensions.cast = { ...r.cast, timing };
  }

  // metadata と deck-meta
  const lang = (deckSrc.match(/<html[^>]*\slang\s*=\s*["']([^"']*)["']/i)?.[1] || 'ja').trim() || 'ja';
  const title = plain(deckSrc.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '') || plain(r.slides[0]?.title || '') || entry;
  const metadata = { title, lang };
  const em = isObj(econf.metadata) ? econf.metadata : {};
  for (const k of META_KEYS) if (own(em, k)) metadata[k] = em[k];
  // 見せるモードと見え方（§1.2）：設定のファイルになければ、読み取った文書の索引のもの（ほかの書き手の文書を保存し直すとき）。learn は talk に直し、形の合わない値は捨てる
  const carryMeta = isObj(opts.carry) && isObj(opts.carry.metadata) ? opts.carry.metadata : {};
  for (const k of ['primary', 'offer']) if (!own(metadata, k) && own(carryMeta, k)) metadata[k] = carryMeta[k];
  if (own(metadata, 'offer')) { const o = normalizeOffer(metadata.offer); if (o) metadata.offer = o; else delete metadata.offer; }
  if (own(metadata, 'primary') && !OFFER_FACES.includes(metadata.primary)) delete metadata.primary;
  if (own(em, 'title') && typeof em.title === 'string' && em.title) metadata.title = em.title;
  // 編集の記録（§3.6.1）：形の合わない項目は捨てて知らせる（ほかの項目は捨てない）
  if (own(metadata, 'edits')) {
    const ed = normalizeEdits(metadata.edits);
    if (ed.edits) metadata.edits = ed.edits; else delete metadata.edits;
    if (ed.dropped) warnings.push(`${LOG}: ${editsDroppedWarning(ed.dropped)}`);
  }
  // 話者（1.2 §3.6・§8.2）：台本の宣言から。設定のファイルや前の索引の値は使わない
  if (segs.speakers?.length) metadata.speakers = segs.speakers.map((p) => ({ ...p }));
  // player：同梱の再生器（§4.1。kit/core/player.mjs。出した版と中身が同じでなければ "+dev.<commit>"）。generator：書いたソフト（Egatari Studio）
  const pl = await resolvePlayer(env0);
  // title：人に見せる名前（spec §3.1・§4.1。name は変わらない識別子）
  const player = { name: pl.name, version: pl.version, title: pl.title };
  const generator = { name: GENERATOR, version: env.version || '0', title: GENERATOR_TITLE };
  // 作り直し（段 B・C）は再生器を替える：前の文書の再生器の名前が違えば知らせる（§4.1：保存の前に、どの再生器が入るかを使う人に言う）
  const was = isObj(opts.carry) && isObj(opts.carry.player) && typeof opts.carry.player.name === 'string' ? opts.carry.player : null;
  const playerChange = was && was.name !== player.name ? { from: { name: was.name, version: String(was.version ?? ''), ...(typeof was.title === 'string' && was.title ? { title: was.title } : {}) }, to: player } : null;
  if (playerChange) warnings.push(`${LOG}: the saved file will carry ${player.title} ${player.version} instead of its player "${playerChange.from.name}" ${playerChange.from.version}`);
  const index = {
    format: FID, version: { ...FORMAT_VERSION }, profile: embeddedCode ? 'extended' : 'core',
    requires: ['sources-v1', ...(Object.keys(audio).length ? ['audio-v1'] : []), ...(needsSpeakers(segs) ? ['speakers-v1'] : [])],
    contracts: { ...CONTRACTS }, player, generator, docId, entry, sourceSha256: srcSha, files: fileMap, blobs,
    ...(Object.keys(audio).length ? { audio } : {}),
    ...(components.length ? { components } : {}),
    ...(themes.length ? { themes } : {}),
    metadata,
    excluded: [...EXCLUDED_CATEGORIES],
    ...(Object.keys(extensions).length ? { extensions } : {}),
    ...(attachList.length ? { [FORMAT.ATTACH_KEY]: attachList } : {}),
    ...(art ? { article: articleIndexOf(art.L.index) } : {}),
    ...(art && art.links.pruned ? { articleLinks: art.links.pruned } : {}),
  };
  // 読み取った文書から作り直すとき（編集アプリ）：この書き手が知らない項目を、索引のどの深さでも残す（§7.1：metadata・音声の記録・部品とテーマ・塊・
  // 版などの中も）。口述原稿の行から作られなかった拡張も残す（§9A）。docId を変えない保存では derivedFrom を元のまま（付けも変えもしない。§7.3）
  if (isObj(opts.carry)) carryUnknown(index, opts.carry, { identity: !!opts.identity, lineExtensions: opts.originalNarration != null ? new Set(Object.keys(extensionsFrom(parseNarration(String(opts.originalNarration))))) : null });
  // 書き出しの印（§3.1）：作業フォルダからの書き出しは新しい値に置き換え、1 ファイルの保存（carry）は元のまま（carryUnknown は知っている項目を写さない）。
  // 新しい docId の教材として保存するとき（identity）は外す
  if (opts.fromFolder) index.exportedFrom = { kind: 'folder', sourceSha256: srcSha };
  else if (isObj(opts.carry) && own(opts.carry, 'exportedFrom') && !opts.identity) index.exportedFrom = opts.carry.exportedFrom;
  // 設定のファイルが extensions を持てば、live はそれが決める（編集アプリで部屋を外したら、読み取った文書の索引から戻さない）
  if (isObj(econf.extensions) && isObj(index.extensions)) {
    if (confLive) index.extensions.live = extensions.live; else delete index.extensions.live;
    // cast も設定のファイルが決める（読み取った文書の索引の古いキャラクターを戻さない）
    if (extensions.cast) index.extensions.cast = extensions.cast; else delete index.extensions.cast;
    if (!Object.keys(index.extensions).length) delete index.extensions;
  }
  const ie = validateIndex(index);
  if (ie.length) fail('invalid-index', 'produced index is invalid: ' + ie.join('; '), ie);
  const deckMeta = {
    format: FID, version: { ...FORMAT_VERSION }, contracts: { ...CONTRACTS }, player, generator, docId, title: metadata.title, lang,
    portable: true, sourceSha256: srcSha, tracking: [...TRACKING],
    ...(metadata.completion ? { completion: metadata.completion } : {}),
    // 権利の表示と作成者（format spec §4・§7.3）：再生専用の派生は索引を持たないので、ここに写したものだけが残る
    ...Object.fromEntries(DECK_META_RIGHTS.filter((k) => own(metadata, k)).map((k) => [k, k === 'creators' ? [...metadata[k]] : metadata[k]])),
    // 主な見せ方（§1.2）も写す（§3.4 の写す項目、§4 の deck-meta.primary）
    ...(own(metadata, 'primary') ? { primary: metadata.primary } : {}),
    // 編集の記録（§3.6.1・§7.3）：再生専用の派生にも「編集」が残るように
    ...(metadata.edits ? { edits: metadata.edits.map((x) => ({ ...x })) } : {}),
    // 見せるモードと見え方（§1.2）：再生専用の派生にも残るように deck-meta に写す（Player P1 が読む）
    ...(metadata.offer ? { offer: JSON.parse(JSON.stringify(metadata.offer)) } : {}),
    // 話者（§3.4 の写す項目）：字幕に名前を出す
    ...(metadata.speakers ? { speakers: metadata.speakers.map((p) => ({ ...p })) } : {}),
  };
  const me = validateDeckMeta(deckMeta);
  if (me.length) fail('invalid-deck-meta', me.join('; '), me);

  // 組み立ての出力に差し込む：deck-meta、音声の参照、読める層・索引・塊
  const oldMeta = jsonScript('deck-meta', metaPh);
  if (html.split(oldMeta).length !== 2) fail('internal', 'deck-meta placeholder not found exactly once');
  // 拡張 embed（spec の extensions/embed.md）：索引の extensions.embed を実行系の deck-extensions にも写す（どの 1 ファイルにも。再生器が読み、
  // ファイルの決まりの frame-src の行き先はここから決まる。§4.2）。deck-meta の直後（実行系より前）
  const runtimeExt = {};
  if (isObj(index.extensions)) {
    if (isObj(index.extensions.embed)) runtimeExt.embed = index.extensions.embed;
    // 拡張 cast（extensions/cast.md §2.1・§4）：プレーヤーが読むので実行系にも写す。画像は索引ではパス、実行系では egatari:<blobId>
    // （画像はファイルの塊として 1 回だけ。再生専用の派生もその塊を残す。playOnly）
    if (isObj(index.extensions.cast)) {
      const paths = castImagePaths(index.extensions.cast);
      const lost = paths.filter((p) => !own(fileMap, p));
      if (lost.length) warnings.push(`${LOG}: extensions.cast: ${lost.length} character ${plural(lost.length, 'image')} not in the file (${lost.slice(0, 3).join(', ')}); players will not show the characters`);
      else runtimeExt.cast = { ...castImages(index.extensions.cast, (p) => SCHEME + fileMap[p]), ...(typeof r.castFacePart === 'string' ? { facePart: r.castFacePart } : {}) };   // facePart は実行系だけ（§2）
    }
    const live = index.extensions.live;
    if (isObj(live) && Number.isInteger(live.v) && live.v > 1) runtimeExt.live = live;
  }
  const hasRuntimeExt = Object.keys(runtimeExt).length > 0;
  html = html.replace(oldMeta, () => jsonScript('deck-meta', deckMeta) + (hasRuntimeExt ? '\n' + jsonScript(RUNTIME_EXT_ID, runtimeExt) : ''));
  // ファイルの決まり（§4.2）：基準に、deck-extensions が宣言する行き先を足す（embed → frame-src）。組み立てが入れた基準の <meta> を置き換える
  if (hasRuntimeExt) {
    const baseMeta = policyMeta(policyText());
    if (html.split(baseMeta).length !== 2) fail('internal', 'file policy placeholder not found exactly once');
    html = html.replace(baseMeta, () => policyMeta(policyText(extensionSources(runtimeExt))));
  }
  // 音声の参照（deck-audio の src）と、その MIME（任意の mime。再生器が中身から推し量らずに済む）
  pend.forEach(({ file }, n) => {
    const ph = `"${SCHEME}P${tag}_${n}"`, id = fileMap[fileOfSrc.get(file)];
    if (html.split(ph).length !== html.split(`"src":${ph}`).length) fail('internal', 'audio placeholder found outside deck-audio');
    html = html.split(`"src":${ph}`).join(`"src":"${SCHEME}${id}","mime":"${blobs[id].mime}"`);
  });
  // つなぐ前に、組み立ての後に入れるもの（塊・索引・読める層）すべてを含めた出力の全体の大きさを、それぞれを作る前に確かめる：
  // 塊は上で見積もった字数（chunkChars）、索引は JSON にする前に下から見積もり（jsonLowerBound）、読める層は書き出す字（実体参照に直した後）を
  // 数えながら作る（readableLayer の cap）。どれも超えると分かった時点で、その文字列を作らずに断る
  let projected = html.length - prefixPh.length + chunkChars + 1;
  const room = () => LIM.bundledChars - projected;
  const ixCap = Math.min(LIMITS.indexBytes, room());
  { const lb = jsonLowerBound(index, ixCap);
    if (lb > ixCap) throw new BuildLimitError(lb > LIMITS.indexBytes ? 'portable index' : 'portable document (index)', projected + lb, lb > LIMITS.indexBytes ? LIMITS.indexBytes : LIM.bundledChars); }
  const indexText = htmlSafeJson(JSON.stringify(index, null, 1));
  if (utf8Length(indexText) > LIMITS.indexBytes) throw new BuildLimitError('portable index', utf8Length(indexText), LIMITS.indexBytes);
  const ixScript = `<script type="${FORMAT.MIME}" id="${IX_ID}" data-sha256="${await sha256Hex(indexText)}">${indexText}</script>\n`;
  projected += ixScript.length;
  if (projected > LIM.bundledChars) throw new BuildLimitError('portable document (index)', projected, LIM.bundledChars);
  const readable = readableLayer(r.slides, segs, lang, warnings, room() - 1, art ? art.html : '') + '\n';
  projected += readable.length;
  if (projected > LIM.bundledChars) throw new BuildLimitError('portable document (readable layer)', projected, LIM.bundledChars);
  // 塊（base64）：すべての大きさを確かめた後にだけ作る
  const chunks = [];
  for (const { id, b, n } of chunkJobs) for (let j = 0; j < n; j++) chunks.push(`<script type="application/octet-stream" id="${BP}${id}-${j}">${toBase64(b.subarray(j * LIMITS.chunkBytes, (j + 1) * LIMITS.chunkBytes))}</script>`);
  { const chunksLen = chunks.reduce((n, c) => n + c.length + 1, 0);
    const n = html.length - prefixPh.length + readable.length + ixScript.length + chunksLen + 1;
    if (n > LIM.bundledChars) throw new BuildLimitError('portable document', n, LIM.bundledChars); }
  const layer = readable + ixScript + chunks.join('\n') + '\n';
  if (html.split(prefixPh).length !== 2) fail('internal', 'archive placeholder not found exactly once');
  html = html.replace(prefixPh, () => layer);
  if (html.includes('\r')) html = html.replace(/\r\n?/g, '\n');
  // パーツの読める中身（§2.1 Readable content of components、#216）：パーツの中に印（data-readable）がありそうなら、書いた文書を再生器で開き
  // （env.readableParts。Node の組み立ては kit/readable-parts.mjs、編集アプリはプレビューの再生器）、スライドの最後の状態の中身を読める層に写す。
  // 再生器の字は印の名前を分けて書くので、文書に印の名前があるのはパーツ（か原稿）が使うときだけ。開けなければ写さずに知らせる（文書は正しい）
  if (opts.readableParts !== false && html.includes(READABLE_MARK)) {
    let res = null;
    if (typeof env0.readableParts !== 'function') warnings.push(`${LOG}: a part marks readable content (§2.1), and this producer cannot open the player to copy it into the readable layer`);
    else {
      try { res = await env0.readableParts(html); }
      catch (e) { warnings.push(`${LOG}: could not open the player to copy the parts' readable content into the readable layer (§2.1): ${String(e && e.message || e).split('\n')[0]}`); }
    }
    const parts = readablePartsOf(res, new Set(r.slides.map((sl) => sl.key)), (m) => warnings.push(`${LOG}: ${m}`));
    if (Object.keys(parts).length) {
      if (html.split(readable).length !== 2) fail('internal', 'readable layer not found exactly once');
      const rest = html.length - readable.length;
      const readable2 = readableLayer(r.slides, segs, lang, [], LIM.bundledChars - rest - 1, art ? art.html : '', parts) + '\n';
      html = html.replace(readable, () => readable2);
      if (html.length > LIM.bundledChars) throw new BuildLimitError('portable document (readable layer)', html.length, LIM.bundledChars);
    }
  }
  // 書いたものが §4.2 の決まりに合うこと（置き場所と中身。合わなければ書かない）
  { const pp = checkFilePolicy(html);
    if (pp.length) fail('file-policy', 'the file policy (§4.2) is not in place: ' + pp.join('; '), pp); }
  // 本文のステップへのリンク（§9C.8 の 1：ないスライド・ないステップへのリンクは誤りで、書き出さない）：書いた文書を再生器で開き、check と同じに確かめる
  // （env.articleSteps。Node の組み立ては kit/article-steps.mjs、編集アプリはプレビューの再生器。持たなければ書き出さない）
  if (art && opts.checkSteps !== false) {
    const links = AT.stepLinksOf(art.L.article);
    if (links.length) {
      if (typeof env0.articleSteps !== 'function') fail('article-unsupported', 'the article has step links, and this producer cannot check them in the player (§9C.8): export it with the CLI (npm run portable -- pack)');
      const res = await env0.articleSteps(html, links);
      const errs = AT.validateArticle(art.L.article, { ...art.L.ctx, resolveStep: AT.stepResolver(res) }).problems.filter((x) => x.code === 'articleStep');
      if (errs.length) { const ml = /^ja\b/i.test(lang) ? 'ja' : 'en'; fail('article-invalid', `the article has ${errs.length} ${plural(errs.length, 'error')} (§9C.8); fix them first (npm run check): ` + errs.slice(0, 8).map((x) => AT.articleMessage(ml, x)).join(' / '), errs); }
    }
  }
  const size = utf8Length(html);
  if (size > WARN_BYTES) warnings.push(`${LOG}: the file is ${(size / MiB).toFixed(1)} MiB (over ${WARN_BYTES / MiB} MiB): consider splitting the lesson into chapters`);
  if (size > LIMITS.fileBytes) warnings.push(`${LOG}: the file is over ${LIMITS.fileBytes / MiB} MiB; editors may refuse it`);
  // 組み直した文書（carry）の部品庫の部品のうち、記録の hash（改行をそろえる前の CRLF の hash も）が、組み直しに使った版と同じ中身を指すもの（tag の配列）。
  // 前の Windows の checkout で書き出した文書は記録の hash が今の同一性の hash と違うが、同じ部品（app の registryProblems が使う）
  const registryEquivalent = [];
  if (carryLock) {
    for (const c of opts.carry.components) {
      if (!isObj(c) || c.source !== 'registry') continue;
      const v = versionForSha(carryLock, c.name, c.sha256, c.version), f = components.find((x) => x.name === c.name && x.version === v && x.source === 'registry');
      if (v && f && f.version === v && carryLock.components[c.name].sha256[v] === f.sha256) registryEquivalent.push(c.tag || `${c.name}@${c.version}`);
    }
  }
  return { registryEquivalent, playerChange, ids: { added: idFix.added, orphans: idFix.orphans }, html, index, deckMeta, files: Object.assign(dict(), files, audioFiles), audio, writes, warnings, stats: { ...r.stats, citeproc: !!(art && art.citeproc), bytes: size, files: Object.keys(files).length, audio: Object.keys(audio).length, blobs: Object.keys(blobs).length, attachments: attachList.length, liveResultsLeftOut: liveLeft } };
}

// ---------------------------------------------------------------- 知らない項目を残す（作り直しのとき）
// この書き手が意味を知っている項目（ほかは知らない項目として残す）
export const KNOWN = Object.freeze({
  index: KNOWN_INDEX,
  metadata: new Set(['title', 'lang', ...META_KEYS, 'speakers']),
  audio: new Set(['file', 'dur', 'cues', 'sync', 'kind', 'inputHash', 'recipe', 'recipeDigest', 'alternatives', 'processing', 'startOffset']),
  component: new Set(['tag', 'name', 'version', 'sha256', 'source', 'path', 'requires', 'license', 'renderers', 'subset']),
  theme: new Set(['name', 'version', 'sha256', 'source', 'path', 'extends']),
  blob: new Set(['mime', 'bytes', 'sha256', 'chunks']),
  // contracts.runtime：前の草案の項目。知っている項目として扱い、作り直しでは写さない（1.0 の形にはない。§7.1）
  version: new Set(['major', 'minor']), contracts: new Set(['source', 'runtime']), player: new Set(['name', 'version', 'title']), generator: new Set(['name', 'version', 'title']),
});
// src の、dst にも known にもない項目を dst に写す（同じ値の参照のまま。書き出しで JSON にする）
export function copyUnknown(dst, src, known) {
  if (!isObj(dst) || !isObj(src)) return dst;
  for (const k of Object.keys(src)) if (!known.has(k) && !own(dst, k)) dst[k] = src[k];
  return dst;
}
// opts.identity：新しい docId で保存する（derivedFrom はこの書き手が付けた）。opts.lineExtensions：元の口述原稿の行から作られた拡張の名前
// （今の行から作られなければ、行を消したということなので残さない）
function carryUnknown(index, carry, opts) {
  for (const k of Object.keys(carry)) if (!KNOWN_INDEX.has(k) && !own(index, k)) index[k] = carry[k];
  // player は写さない：作り直しは再生器を替える（§4.1）ので、前の再生器の記録の項目はこの再生器のことではない
  for (const k of ['version', 'contracts', 'generator']) copyUnknown(index[k], carry[k], KNOWN[k]);
  if (isObj(carry.metadata)) {
    // 知っている項目でも、この書き手が作らなかったもの（ほかの書き手が書いた description など）は残す。
    // 権利の表示と作成者（license・copyright・attribution・creators）は写さない：開いたときに設定のファイルへ写してあり（folderConfig）、
    // 設定のファイルにないのは消したということ（「ファイルの情報…」の「ライセンスを付けない」・空の欄。handoff #88）。写すと deck-meta と食い違う
    for (const k of Object.keys(carry.metadata)) if (k !== 'derivedFrom' && !DECK_META_RIGHTS.includes(k) && !own(index.metadata, k)) index.metadata[k] = carry.metadata[k];
    if (!opts.identity) {
      if (own(carry.metadata, 'derivedFrom')) index.metadata.derivedFrom = carry.metadata.derivedFrom;
      else delete index.metadata.derivedFrom;
    }
  } else if (!opts.identity) delete index.metadata.derivedFrom;
  if (isObj(index.audio) && isObj(carry.audio)) for (const k of Object.keys(index.audio)) copyUnknown(index.audio[k], carry.audio[k], KNOWN.audio);
  if (isObj(index.blobs) && isObj(carry.blobs)) for (const id of Object.keys(index.blobs)) {
    const c = carry.blobs[id];
    if (isObj(c) && c.sha256 === index.blobs[id].sha256) copyUnknown(index.blobs[id], c, KNOWN.blob);
  }
  const byKey = (list, key) => new Map((Array.isArray(list) ? list : []).filter(isObj).map((c) => [c[key], c]));
  for (const [list, key, known] of [['components', 'tag', KNOWN.component], ['themes', 'name', KNOWN.theme]]) {
    const id = (c) => list === 'components' && !c.tag ? `${c.name}@${c.version}` : c[key];
    const old = new Map((Array.isArray(carry[list]) ? carry[list] : []).filter(isObj).map((c) => [id(c), c]));
    for (const c of Array.isArray(index[list]) ? index[list] : []) {
      const prev = old.get(id(c));
      copyUnknown(c, prev, known);
      if (isObj(prev)) for (const field of ['subset', 'renderers', 'requires']) {
        if (field === 'subset' && isObj(c[field])) copyUnknown(c[field], prev[field], new Set(['keys', 'sha256']));
        if (field === 'renderers' && isObj(c[field]) && isObj(prev[field])) for (const n of Object.keys(c[field])) copyUnknown(c[field][n], prev[field][n], new Set(['version', 'options']));
      }
    }
  }
  if (isObj(carry.extensions)) {
    const ex = index.extensions || dict();
    for (const k of Object.keys(carry.extensions)) {
      const c = carry.extensions[k];
      if (!own(ex, k)) { if (!(opts.lineExtensions && opts.lineExtensions.has(k))) ex[k] = c; continue; }
      // 行から作った拡張：段階の鍵でない項目（拡張そのものの設定など）と v は元のものを残す。段階の項目は今の行が決める
      if (isObj(c)) for (const f of Object.keys(c)) if (!RE.stepKey.test(f) && (f === 'v' || !own(ex[k], f))) ex[k][f] = c[f];
    }
    if (Object.keys(ex).length) index.extensions = ex;
  }
}

// 拡張の行（§8.2）→ {名前: {v: 1, <段階の鍵>: {欄: 値 | [値…]}}}（同じ欄が繰り返せば配列）
export function extensionsFrom(segs) {
  const extensions = dict();
  for (const s of segs) for (const x of s.ext || []) {
    const ext = (extensions[x.name] ||= Object.assign(dict(), { v: 1 }));
    const step = (ext[`${s.slideKey}:${s.stepKey}`] ||= dict());
    if (!own(step, x.field)) step[x.field] = x.value;
    else if (Array.isArray(step[x.field])) step[x.field].push(x.value);
    else step[x.field] = [step[x.field], x.value];
  }
  return extensions;
}

// TTS の控え（audio/seg_<digest>.json の voice）→ recipe（§5.2）。声は公開の名前だけ（パスは書かない）
// 言語の区切りの声（控えの voice.voices。言語 → {expert, novice}）は、その段階の区切りの言語の分だけ voices に書く
function recipeOf(sj, v, seg = null) {
  const vc = sj && isObj(sj.voice) ? sj.voice : {};
  const voice = {};
  // 話者の声を別に書く段階（speakers）では、その役の発言があるときだけ voice に書く（§5.2。だれも使わなければ {}）
  const people = seg ? speakerKeys(seg).length > 0 : false;
  const used = (role) => !people || seg.turns.some((t) => !t.speaker && t.role === role);
  for (const role of ['expert', 'novice']) { const n = voiceName(vc[role]); if (n && used(role)) voice[role] = n; }
  const processing = vc.norm || vc.trim || vc.pause_ms != null ? `trim=${vc.trim ?? '-'};norm=${vc.norm ?? '-'};pause_ms=${vc.pause_ms ?? '-'}` : 'unknown';
  const r = { engine: String(vc.engine || v.engine || 'unknown'), model: String(vc.model || 'unknown'), voice, seed: null, dictionary: typeof vc.yomi === 'string' ? vc.yomi : null, processing };
  if (seg && isObj(vc.voices)) {
    const voices = {};
    for (const l of spanLangs(seg)) {
      if (!own(vc.voices, l) || !isObj(vc.voices[l])) continue;
      const o = {};
      for (const role of ['expert', 'novice']) { const n = voiceName(vc.voices[l][role]); if (n && used(role)) o[role] = n; }
      if (Object.keys(o).length) voices[l] = o;
    }
    if (Object.keys(voices).length) r.voices = voices;
  }
  // 宣言した話者と、宣言のない facilitator・peer の声（1.2 §5.2）：この段階で話す人の分だけ
  if (seg) {
    const pick = (o) => Object.fromEntries(speakerKeys(seg).filter((k) => isObj(o) && own(o, k) && voiceName(o[k])).map((k) => [k, voiceName(o[k])]));
    const speakers = pick(vc.speakers);
    if (Object.keys(speakers).length) r.speakers = speakers;
    const sv = Object.fromEntries(spanLangs(seg).filter((l) => isObj(vc.speakerVoices) && own(vc.speakerVoices, l)).map((l) => [l, pick(vc.speakerVoices[l])]).filter(([, o]) => Object.keys(o).length));
    if (Object.keys(sv).length) r.speakerVoices = sv;
  }
  return r;
}

// §2.1 スクリプトなしで読める層：全段階の口述原稿の表示用の文字（スクリプトが動くと deck.js が隠す）。
// 記事の中の段階は番号の小さい順、concl は最後。どのスライドにも当たらない鍵の口述原稿は入れず、warnings に知らせる
// cap：書き出してよい字数（組んだ文書の上限の残り）。実体参照に直した後の字数を、その文字列を作る前に数え、超えるなら作らずに断る
// article：本文の <article id="egatari-article">（§9C.6：#egatari-readable の最後の子。なければ ''）
// parts：パーツの読める中身 {スライドの鍵: [HTML の字…]}（§2.1 Readable content of components、#216。作り直した後のもの）。ステップの div の後に写す
function readableLayer(slides, segs, lang, warnings = [], cap = Infinity, article = '', parts = {}) {
  const bySlide = new Map();
  for (const s of segs) { if (!bySlide.has(s.slideKey)) bySlide.set(s.slideKey, []); bySlide.get(s.slideKey).push(s); }
  const keys = new Set(slides.map((sl) => sl.key));
  for (const s of segs) if (!keys.has(s.slideKey)) warnings.push(`${LOG}: narration for "${s.slideKey}:${s.stepKey}" matches no slide; omitted from the readable layer`);
  let n = 0;
  const take = (k) => { n += k; if (n > cap) throw new BuildLimitError('portable document (readable layer)', n, cap); };
  const out = [];
  const push = (t) => { out.push(t); n += 1; };   // 1：つなぐ改行
  take(`<section id="${RD_ID}" lang="">`.length + escAttrLength(lang)); push(`<section id="${RD_ID}" lang="${escAttr(lang)}">`);
  for (const sl of slides) {
    const steps = (bySlide.get(sl.key) || []).slice().sort((a, b) => stepOrder(a.stepKey) - stepOrder(b.stepKey));
    const title = plain(sl.title || sl.key);
    take('<article data-slide-key=""><h2></h2>'.length + escAttrLength(sl.key) + escTextLength(title));
    push(`<article data-slide-key="${escAttr(sl.key)}"><h2>${escText(title)}</h2>`);
    for (const s of steps) { take(readableStepLength(s)); push(readableStep(s)); }
    for (const h of (Object.hasOwn(parts, sl.key) ? parts[sl.key] : [])) { take(h.length); push(h); }
    take('</article>'.length); push('</article>');
  }
  if (article) { take(article.length); push(article); }
  take('</section>'.length); push('</section>');
  return out.join('\n');
}
// 実体参照に直した後の字数（直した文字列を作らずに数える）：& → &amp;（+4）、< > → &lt; &gt;（+3）、属性の " → &quot;（+5）
function escTextLength(s) {
  s = String(s); let n = s.length;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); if (c === 38) n += 4; else if (c === 60 || c === 62) n += 3; }
  return n;
}
function escAttrLength(s) {
  s = String(s); let n = escTextLength(s);
  for (let i = 0; i < s.length; i++) if (s.charCodeAt(i) === 34) n += 5;
  return n;
}
const readableStepLength = (s) => '<div data-step-key=""></div>'.length + escAttrLength(`${s.slideKey}:${s.stepKey}`) +
  s.turns.reduce((n, t) => n + speakerNameHtml(s, t).length + (t.speaker ? ` data-speaker="${t.speaker}"`.length : 0) + '<p data-role=""></p>'.length + String(t.role).length + (Array.isArray(t.displaySegments)
    ? t.displaySegments.reduce((m, x) => m + escTextLength(x.text) + (x.lang ? '<span lang=""></span>'.length + escAttrLength(x.lang) : 0), 0) : escTextLength(t.display)), 0) +
  labelsOf(s).reduce((n, b) => n + '<p data-mark-label=""></p>'.length + escAttrLength(b.id) + escTextLength(b.label), 0);
// 強調の吹き出しの字（format spec §2.1・§8.5 Labels）：段階の発言の後に、出る順に
const labelsOf = (s) => (s.bounds || []).filter((b) => b.type === 'mark' && b.label);
// JSON.stringify(v) の字数の下限（文字列を作らずに数える。字下げと実体参照の分は数えない）。cap を超えたらそこで止めて返す
export function jsonLowerBound(v, cap = Infinity) {
  let n = 0;
  const go = (x) => {
    if (n > cap) return;
    if (x === null || typeof x === 'boolean' || typeof x === 'number') { n += String(x).length; return; }
    if (typeof x === 'string') { n += x.length + 2; return; }
    if (Array.isArray(x)) { n += 2 + Math.max(0, x.length - 1); for (const e of x) { go(e === undefined || typeof e === 'function' ? null : e); if (n > cap) return; } return; }
    if (typeof x === 'object') {
      if (typeof x.toJSON === 'function') { go(x.toJSON()); return; }
      const ks = Object.keys(x).filter((k) => x[k] !== undefined && typeof x[k] !== 'function');
      n += 2 + Math.max(0, ks.length - 1);
      for (const k of ks) { n += k.length + 3; go(x[k]); if (n > cap) return; }
    }
  };
  go(v);
  return n;
}

// 読める層の 1 段階（段 A の編集が、変わった段階の div だけをこれで書き直す）
export const readableStep = (s) => `<div data-step-key="${escAttr(`${s.slideKey}:${s.stepKey}`)}">` +
  s.turns.map((t) => `${speakerNameHtml(s, t)}<p data-role="${t.role}"${t.speaker ? ` data-speaker="${t.speaker}"` : ''}>${readableText(t)}</p>`).join('') +
  labelsOf(s).map((b) => `<p data-mark-label="${escAttr(b.id)}">${escText(b.label)}</p>`).join('') + '</div>';
// 話者が替わる所の名前（1.2 §2.1）。発言ではない。id は英小文字・数字・- だけ
function speakerNameHtml(s, t) {
  const before = s.turns[s.turns.indexOf(t) - 1];
  return t.speaker && !(before && before.speaker === t.speaker) ? `<p data-speaker-name="${t.speaker}">${escText(t.speakerName)}</p>` : '';
}
// 発言の表示の文。言語の区切り（format spec §8.2）は <span lang="…"> で包む（画面読み上げ機能がその言語で読む）
const readableText = (t) => (Array.isArray(t.displaySegments)
  ? t.displaySegments.map((x) => (x.lang ? `<span lang="${escAttr(x.lang)}">${escText(x.text)}</span>` : escText(x.text))).join('') : escText(t.display));
export const readableStepOrder = stepOrder;
export { escAttr as htmlAttr, escText as htmlText };

// ---------------------------------------------------------------- 読み取り（何も実行しない）
// parse5 の規則で文字列として解析し（スクリプトは実行しない・資源も読まない。規則はスクリプトを動かすブラウザと同じ scriptingEnabled: true。<noscript> の中は文字）、
// 形式の id（索引・塊・deck-meta・deck-audio）を持つ要素を集める。同じ id が 2 つあれば断る。
// 木は上限つきで作る（kit/core/bounded-html.mjs：要素・属性・入れ子を解析の途中で数え、超えたらその場で断る。残す文字と位置は形式の id の
// 要素のものだけ）。小さな要素を何百万も並べた文書でも、全部の木を作る前に止まる（§11）
const WATCH = new RegExp(`^(?:${reEsc(IX_ID)}|${reEsc(BP)}.*|${reEsc(FORMAT.SIGNATURES_ID)}|deck-meta|deck-audio|deck-extensions)$`, 's');
const watched = (attrs) => attrs.some((a) => a.name === 'id' && WATCH.test(a.value));
export function scanDocument(text, limits = LIMITS) {
  const doc = boundedParse(text, { watch: watched, limits: { elements: limits.elements, attributes: limits.attributes, nesting: limits.nesting }, fail });
  const byId = new Map(), dups = new Set();
  const visit = (n) => {
    if (n.attrs) {
      const ida = n.attrs.find((a) => a.name === 'id');
      if (ida && WATCH.test(ida.value)) {
        if (byId.has(ida.value)) dups.add(ida.value);
        else {
          const at = Object.create(null); for (const a of n.attrs) if (!(a.name in at)) at[a.name] = a.value;
          const html = n.namespaceURI === 'http://www.w3.org/1999/xhtml';
          let t = ''; for (const c of n.childNodes || []) if (c.nodeName === '#text') t += c.value;
          byId.set(ida.value, { tag: html ? n.tagName : `${n.namespaceURI}:${n.tagName}`, attrs: at, text: t, start: n.sourceCodeLocation?.startOffset, end: n.sourceCodeLocation?.endOffset });
        }
      }
    }
    for (const c of n.childNodes || []) visit(c);
    if (n.content) visit(n.content);
  };
  visit(doc);
  return { byId, dups: [...dups] };
}
const isScript = (el, type) => el && el.tag === 'script' && (el.attrs.type || '').trim().toLowerCase() === type;

// 再生器の deck-meta（なければ null）
export function readDeckMeta(scan) {
  const el = scan.byId.get('deck-meta');
  if (!isScript(el, 'application/json')) return null;
  try { return parseJsonStrict(el.text); } catch { return null; }
}

// 持ち運べる 1 ファイルでない文書（索引がない）が何か（読み手の知らせを分けるため。何も実行しない）：
//   'play-only'（再生専用の派生：deck-meta の format が形式の id）・'built'（組んだ発表の HTML：deck-meta はあるが形式の id でない）・
//   'source'（デッキの原稿 deck.html：deck-meta がなく、<section class="slide"> がある）・'other'
export function sourceKind(text, scan, deckMeta = readDeckMeta(scan)) {
  if (deckMeta && deckMeta.format === FID) return 'play-only';
  if (scan.byId.has('deck-meta')) return 'built';
  return startsAsHtml(text) && hasSlideSection(text) ? 'source' : 'other';   // 一度の走査（#189 の 6。kit/core/slide-sniff.mjs）
}
// input：文字列か UTF-8 のバイト列。opts.limits で上限を変えられる（試験用）
// opts.extract：取り出すだけ（§7.1・§3.5・Player P7）。知らない major の版や知らない必須の機能（requires）の文書でも、1.x の規則で索引と塊の検査が
//   通れば原稿を返す（編集も書き出し（作り直し）もさせない。extractOnly: true、extractReason: 'major' | 'feature'）。取り出しは書き出しではない
// 返すもの：{index, files: {path: Uint8Array}, audio: {stepKey: record}, deckMeta, docId, warnings, sourceMatches, extractOnly}
export async function readPortable(input, opts = {}) {
  const L = { ...LIMITS, ...(opts.limits || {}) };
  // 1. ファイルの大きさ（解析の前）
  let text;
  if (typeof input === 'string') { if (utf8Length(input) > L.fileBytes) fail('file-too-large', `file is larger than ${L.fileBytes} bytes`); text = input; }
  else {
    if (input.length > L.fileBytes) fail('file-too-large', `file is larger than ${L.fileBytes} bytes`);
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(input); } catch { fail('not-utf8', 'file is not valid UTF-8'); }
  }
  const scan = scanDocument(text, L);
  if (scan.dups.length) fail('duplicate-id', `duplicate element ids: ${scan.dups.slice(0, 5).join(', ')}`);
  const deckMeta = readDeckMeta(scan);
  const ixEl = scan.byId.get(IX_ID);
  if (!ixEl) {
    const kind = sourceKind(text, scan, deckMeta);
    fail('no-source', kind === 'play-only' ? `play-only ${FORMAT.DISPLAY_NAME} file: it carries no source to edit`
      : kind === 'built' ? `a built presentation (deck-meta without ${IX_ID}): it carries no source to edit`
        : kind === 'source' ? `a deck source file (slides without the built runtime): open its folder, or open the file alone`
          : `not a portable ${FORMAT.DISPLAY_NAME} file (no ${IX_ID})`, { kind });
  }
  if (!isScript(ixEl, FORMAT.MIME)) fail('bad-index', `${IX_ID} is not a <script type="${FORMAT.MIME}">`);
  // 2. 索引の大きさ（JSON.parse の前）とハッシュ
  if (utf8Length(ixEl.text) > L.indexBytes) fail('index-too-large', `index is larger than ${L.indexBytes} bytes`);
  const want = (ixEl.attrs['data-sha256'] || '').trim();
  if (!RE.sha256.test(want)) fail('bad-index-hash', `${IX_ID} has no valid data-sha256`);
  if (await sha256Hex(ixEl.text) !== want) fail('bad-index-hash', `${IX_ID} data-sha256 does not match its content`);
  const ix = parseJsonStrict(ixEl.text, { maxMembers: L.members, maxDepth: L.jsonDepth });
  // 3. 版・必須の機能（形の検査より先に、分かりやすい理由で断る）
  if (!isObj(ix) || ix.format !== FID) fail('bad-index', `index format is not "${FID}"`);
  const futureMajor = !isObj(ix.version) || ix.version.major !== FORMAT_VERSION.major;
  const majorOk = !futureMajor || (isObj(ix.version) && Number.isInteger(ix.version.major) && ix.version.major > FORMAT_VERSION.major);
  const unknownFeatures = Array.isArray(ix.requires) ? ix.requires.filter((f) => typeof f === 'string' && !FEATURES.includes(f)) : [];
  if (futureMajor && !(opts.extract && majorOk)) fail('unsupported-version', `${FORMAT.DISPLAY_NAME} ${isObj(ix.version) ? ix.version.major : '?'}.x is not supported by this reader (it reads 1.x); play the file or extract its source`);
  if (unknownFeatures.length && !opts.extract) fail('unknown-feature', `the file requires features this reader does not implement: ${unknownFeatures.join(', ')} (it can be played, and its source extracted, but not edited or re-exported)`);
  const extractOnly = futureMajor || unknownFeatures.length > 0;
  if (!extractOnly && isObj(ix.contracts) && Number.isInteger(ix.contracts.source) && ix.contracts.source > CONTRACTS.source) fail('unsupported-contract', `source contract ${ix.contracts.source} is newer than this reader (${CONTRACTS.source})`);
  // 4. パス（フォルダを作る前に全部。形の検査より先に、パスの理由で断る）
  if (isObj(ix.files)) {
    const fp = Object.keys(ix.files);
    if (fp.length > L.files) fail('too-many-files', `more than ${L.files} files`);
    const pe = checkArchivePaths(fp, L);
    if (pe.length) fail('bad-path', 'archive paths are not allowed: ' + pe.slice(0, 8).join('; '), pe);
    // audio/manifest.json は index.audio から作るもの（§3.3）。入っていれば、展開で記録と食い違うので断る
    if (fp.some((p) => foldPath(p) === 'audio/manifest.json')) fail('bad-path', 'audio/manifest.json must not be in files (it is derived from index.audio)');
  }
  // 1.0 の形より前の草案の文書（player がない。§7.1）：今までどおり読む（player がないことは問わない）。preDraft を返し、編集器が知らせる・断る
  const preDraft = !own(ix, 'player');
  const errs = validateIndex(ix).filter((x) => !(extractOnly && /^version\.major:/.test(x)) && !(preDraft && x === 'index: missing "player"'));
  if (errs.length) fail('invalid-index', 'index is invalid: ' + errs.slice(0, 8).join('; '), errs);
  const paths = Object.keys(ix.files);
  if (own(ix, 'entry') && !own(ix.files, ix.entry)) fail('invalid-index', `entry "${ix.entry}" is not in files`);
  if (isObj(ix.article)) for (const p of articleFilesOf(ix.article)) if (!own(ix.files, p)) fail('invalid-index', `article file "${p}" is not in files`);
  for (const p of paths) if (!own(ix.blobs, ix.files[p])) fail('invalid-index', `files["${p}"] refers to a missing blob ${ix.files[p]}`);
  if (ix.audio) for (const [k, a] of Object.entries(ix.audio)) {
    if (!own(ix.files, a.file)) fail('invalid-index', `audio["${k}"].file "${a.file}" is not in files`);
    for (const alt of a.alternatives || []) if (!own(ix.files, alt.file)) fail('invalid-index', `audio["${k}"] alternative "${alt.file}" is not in files`);
  }
  // 5. 塊：使う塊だけ、宣言の大きさ → 1 つずつの長さ（復号の前）→ 復号した累計
  const used = [...new Set(paths.map((p) => ix.files[p]))];
  let declared = 0;
  for (const id of used) {
    const b = ix.blobs[id];
    if (b.bytes > L.fileMax) fail('file-too-large', `blob ${id} is larger than ${L.fileMax} bytes`);
    declared += b.bytes;
    b.chunks.forEach((c, j) => { if (c !== `${BP}${id}-${j}`) fail('bad-chunk-id', `blob ${id}: chunk ${j} is "${c}", expected "${BP}${id}-${j}"`); });
    if (b.chunks.length - 1 > L.chunkMax) fail('bad-chunk-id', `blob ${id}: too many chunks`);
    if (paths.some((p) => ix.files[p] === id && p.startsWith('audio/')) && !AUDIO_MIME.has(b.mime)) fail('bad-mime', `blob ${id} is used as audio but its type is ${b.mime}`);
  }
  if (declared > L.archiveBytes) fail('archive-too-large', `archive is larger than ${L.archiveBytes} bytes`);
  // 取り出した大きさ（論理）：パスごとの塊の大きさの合計（いくつものパスが 1 つの塊を指せる）。パスごとの写しを作る前、復号の前に（§11）
  let logical = 0;
  for (const p of paths) logical += ix.blobs[ix.files[p]].bytes;
  if (logical > L.archiveBytes) fail('archive-too-large', `extracted files (counted per path) would be larger than ${L.archiveBytes} bytes`);
  const blobBytes = new Map();
  let total = 0;
  for (const id of used) {
    const b = ix.blobs[id], parts = [];
    let len = 0;
    for (const c of b.chunks) {
      const el = scan.byId.get(c);
      if (!el) fail('missing-chunk', `chunk ${c} is missing`);
      if (!isScript(el, 'application/octet-stream')) fail('bad-chunk', `chunk ${c} is not a <script type="application/octet-stream">`);
      if (el.text.length > L.chunkChars) fail('chunk-too-large', `chunk ${c} is longer than ${L.chunkChars} characters`);
      const d = fromBase64(el.text);
      if (!d) fail('bad-chunk', `chunk ${c} is not base64 (RFC 4648 §4, no line breaks)`);
      if (d.length > L.chunkBytes) fail('chunk-too-large', `chunk ${c} decodes to more than ${L.chunkBytes} bytes`);
      total += d.length; len += d.length;
      if (total > L.archiveBytes) fail('archive-too-large', `decoded archive is larger than ${L.archiveBytes} bytes`);
      if (len > b.bytes) fail('bad-blob', `blob ${id} is longer than declared`);
      parts.push(d);
    }
    const out = new Uint8Array(len);
    let o = 0; for (const d of parts) { out.set(d, o); o += d.length; }
    if (len !== b.bytes) fail('bad-blob', `blob ${id} has ${len} bytes, expected ${b.bytes}`);
    if (await sha256Hex(out) !== b.sha256) fail('bad-blob', `blob ${id} is corrupt (sha256 mismatch)`);
    blobBytes.set(id, out);
  }
  // 取り出した原稿に書かれたタグの数（「<」と英字・「/」・「!」の並び。拡張子によらず、組み立てが取り込みうるどのファイルも）。
  // 編集器は取り出した原稿を組み・調べるので、その解析の大きさもここで抑える（同じ塊は 1 回だけ数え、パスの数を掛ける）
  let tags = 0;
  for (const id of used) {
    const b = blobBytes.get(id);
    let n = 0;
    for (let i = 0, e = b.length - 1; i < e; i++) if (b[i] === 0x3c) { const c = b[i + 1] | 0x20; if ((c >= 0x61 && c <= 0x7a) || b[i + 1] === 0x2f || b[i + 1] === 0x21) n++; }
    tags += n * paths.filter((p) => ix.files[p] === id && !isAttachPath(p)).length;   // 添付は組み立ても解析もしない（§3.8）
    if (tags > L.sourceTags) fail('too-complex', `the source files contain more than ${L.sourceTags} tags`);
  }
  const files = dict();
  for (const p of paths) files[p] = blobBytes.get(ix.files[p]);
  // 設定のファイル（FORMAT.CONFIG_FILE）：あれば、その docId は索引の docId と同じであること（§3.3）
  if (own(files, CFG)) {
    let c;
    try { c = parseJsonStrict(new TextDecoder('utf-8', { fatal: true }).decode(files[CFG]), { maxMembers: L.members, maxDepth: L.jsonDepth }); }
    catch (e) { fail('bad-config', `${CFG}: ${e.message}`); }
    if (!isObj(c) || c.docId !== ix.docId) fail('docid-mismatch', `${CFG}: docId ${isObj(c) && typeof c.docId === 'string' ? `"${c.docId.slice(0, 40)}"` : '(missing)'} differs from the index docId ${ix.docId}`);
    // §3.3：attachments があれば index.attachments と同じであること（展開して組み直すと一覧が変わるので断る）
    if (!configAttachmentsMatch(c, ix)) fail('attachments-mismatch', `${CFG}: attachments differ from the index attachments (they must be equal, §3.3)`);
  }
  const audio = dict();
  if (ix.audio) for (const k of Object.keys(ix.audio)) audio[k] = ix.audio[k];
  // 6. ずれの確認（断らない。知らせて、段 A の編集を止めるのは編集器の役目）
  const warnings = [];
  const shas = dict();
  for (const p of paths) shas[p] = ix.blobs[ix.files[p]].sha256;
  const computed = await sourceSha256(shas);
  // §3.4：索引の値・計算し直した値・deck-meta の値のどれか 2 つが違えば「組んだ教材と原稿が食い違う」（段 A の編集はしない）
  if (computed !== ix.sourceSha256) warnings.push('the built slides and their source disagree (the index sourceSha256 does not match its files): tier A edits are not allowed');
  // §3.4「2 つの層の一致」：索引と deck-meta の両方にある項目（LAYER_KEYS）は同じ値。どれかが違えば sourceSha256 の食い違いと同じに扱う（知らせて段 A の編集をしない。編集では索引が正）
  const runtimeExtEl = scan.byId.get(RUNTIME_EXT_ID);
  let runtimeExt = null;
  if (runtimeExtEl) { try { runtimeExt = parseJsonStrict(runtimeExtEl.text); } catch { runtimeExt = { unreadable: true }; } }
  const layerDiff = deckMeta ? layerDifferences(ix, deckMeta, { preDraft, runtimeExt }) : [];
  const sourceMatches = !!deckMeta && deckMeta.sourceSha256 === ix.sourceSha256 && computed === ix.sourceSha256 && !layerDiff.length;
  if (!deckMeta) warnings.push('no deck-meta in the runtime layer');
  else {
    for (const e of validateDeckMeta(deckMeta, { preDraft })) warnings.push(e);
    if (deckMeta.sourceSha256 !== ix.sourceSha256) warnings.push('the built slides and their source disagree (deck-meta.sourceSha256 differs from the index): tier A edits are not allowed');
    for (const k of layerDiff) {
      if (k === 'sourceSha256') continue;
      const where = k.startsWith('extensions.') ? `deck-extensions.${k.slice(11)} differs from the index ${k}` : k.startsWith('metadata.') ? `deck-meta.${k.slice(9)} differs from the index ${k}` : `deck-meta.${k} differs from the index`;
      warnings.push(`the two layers disagree (${where}, §3.4): tier A edits are not allowed`);
    }
  }
  // ファイルの決まり（§4.2）：置き場所と中身（基準と、実行系が宣言した拡張の行き先だけ）。合わなければ知らせる（再生はできる。前の草案には決まりがない）
  if (preDraft) warnings.push(`the file was made with a draft of ${FORMAT.DISPLAY_NAME} before the 1.0 file shape (no player, §7.1)`);
  else for (const p of checkFilePolicy(text)) warnings.push(`not conforming: ${p}`);
  const da = scan.byId.get('deck-audio');
  if (isScript(da, 'application/json')) {
    try {
      const dj = parseJsonStrict(da.text);
      for (const [k, a] of Object.entries(dj)) {
        const m = isObj(a) && typeof a.src === 'string' && a.src.match(SRC_RE);
        if (m && !scan.byId.has(`${BP}${m[1]}-0`)) warnings.push(`deck-audio["${k}"] refers to a missing blob ${m[1]}`);
      }
    } catch (e) { warnings.push('deck-audio: ' + e.message); }
  }
  for (const w of attachmentIndexWarnings(ix)) warnings.push(w);
  if (futureMajor) warnings.push(`${FORMAT.DISPLAY_NAME} ${ix.version.major}.${ix.version.minor} is newer than this reader (1.x): the source can be extracted, not edited`);
  if (unknownFeatures.length) warnings.push(`the file requires features this reader does not implement (${unknownFeatures.join(', ')}): the source can be extracted, not edited or re-exported`);
  return { index: ix, files, audio, deckMeta, docId: ix.docId, warnings, sourceMatches, preDraft, extractOnly, extractReason: futureMajor ? 'major' : unknownFeatures.length ? 'feature' : null };
}

// ---------------------------------------------------------------- 再生専用の派生（§3.7）
// 索引と、deck-audio が <scheme><blob> で参照しない塊を除く。deck-meta は portable: false、sourceSha256 なし、docId は残す
export function playOnly(text) {
  const scan = scanDocument(text);
  if (scan.dups.length) fail('duplicate-id', `duplicate element ids: ${scan.dups.slice(0, 5).join(', ')}`);
  const meta = readDeckMeta(scan), metaEl = scan.byId.get('deck-meta');
  if (!meta || meta.format !== FID) fail('not-portable', `not a ${FORMAT.DISPLAY_NAME} file (no deck-meta with format "${FID}")`);
  const keep = new Set();
  // 拡張 cast のキャラクターの画像（extensions/cast.md §4、§3.7）：deck-extensions が egatari:<blobId> で参照する塊も残す
  const dx = scan.byId.get(RUNTIME_EXT_ID);
  if (isScript(dx, 'application/json')) {
    let x = null; try { x = parseJsonStrict(dx.text); } catch { x = null; }
    if (isObj(x) && isObj(x.cast)) for (const v of castImagePaths(x.cast)) { const m = v.match(SRC_RE); if (m) keep.add(m[1]); }
  }
  const da = scan.byId.get('deck-audio');
  if (isScript(da, 'application/json')) {
    for (const a of Object.values(parseJsonStrict(da.text))) {
      const m = isObj(a) && typeof a.src === 'string' && a.src.match(SRC_RE);
      if (m) keep.add(m[1]);
    }
  }
  const cut = [];
  for (const [id, el] of scan.byId) {
    if (el.start == null) continue;
    const m = id.match(RE.chunkId);
    if (id === IX_ID || (m && !keep.has(m[1]))) cut.push([el.start, el.end]);
  }
  const nm = { ...meta, portable: false };
  delete nm.sourceSha256;
  // The editor may have opened a file whose higher-version extension exists only
  // in the index. Preserve it before removing that index, without changing CSP.
  const ixEl = scan.byId.get(IX_ID), extEl = scan.byId.get(RUNTIME_EXT_ID);
  const extensions = ixEl ? parseJsonStrict(ixEl.text).extensions : null;
  const runtime = extEl ? parseJsonStrict(extEl.text) : {};
  let added = false;
  if (isObj(extensions) && isObj(runtime)) for (const name of ['live', 'embed', 'cast']) {
    const x = extensions[name];
    if (isObj(x) && Number.isInteger(x.v) && x.v > 1 && !own(runtime, name)) { runtime[name] = x; added = true; }
  }
  const block = added ? '\n' + jsonScript(RUNTIME_EXT_ID, runtime) : '';
  if (added && extEl) cut.push([extEl.start, extEl.end, block]);
  cut.push([metaEl.start, metaEl.end, jsonScript('deck-meta', nm) + (extEl ? '' : block)]);
  cut.sort((a, b) => b[0] - a[0]);
  let out = text;
  for (const [s, e, rep] of cut) {
    const end = rep === undefined && out[e] === '\n' ? e + 1 : e;
    out = out.slice(0, s) + (rep ?? '') + out.slice(end);
  }
  return out;
}

// ---------------------------------------------------------------- 展開したフォルダの audio/manifest.json（tts/synth.py と build が読む形）
// 音声の記録（index.audio）から作る。kind・inputHash・recipe・sync も残し、もう一度書き出すと同じ記録になるように
// opts.index：その索引（拡張 cast の時刻 extensions.cast.timing を、音声の塊の sha256 が合う段階の記録の timing に戻す。
// もう一度書き出すと、MP3・AAC のように組み立てが読めない音声でも同じ時刻になる。kit/core/cast-timing.mjs の stepTiming）
export function manifestFromAudio(audio, opts = {}) {
  const ix = isObj(opts.index) ? opts.index : null;
  const ct = ix && isObj(ix.extensions) && isObj(ix.extensions.cast) && isObj(ix.extensions.cast.timing) ? ix.extensions.cast.timing : null;
  const segments = {};
  for (const k of Object.keys(audio)) {   // 索引と同じ順（口述原稿の順）
    const a = audio[k];
    const e = { file: a.file.slice('audio/'.length), dur: a.dur, cues: a.cues };
    if (a.recipeDigest) e.digest = a.recipeDigest;
    if (a.recipe && a.recipe.engine) e.engine = a.recipe.engine;
    e.kind = a.kind; e.inputHash = a.inputHash;
    if (a.sync && a.sync !== 'auto') e.sync = a.sync;
    if (a.recipe) e.recipe = a.recipe;
    if (typeof a.processing === 'string') e.processing = a.processing;
    if (isOffset(a.startOffset) && a.startOffset > 0) e.startOffset = a.startOffset;
    const t = ct && isObj(ct[k]) ? ct[k] : null;
    const blob = t && isObj(ix.files) && isObj(ix.blobs) ? ix.blobs[ix.files[a.file]] : null;
    if (t && blob && t.audio === blob.sha256) e.timing = { sha256: t.audio, ...(Array.isArray(t.turns) ? { turns: t.turns } : {}), ...(Array.isArray(t.mouth) ? { mouth: t.mouth } : {}) };
    segments[k] = e;
  }
  return JSON.stringify({ segments }, null, 1) + '\n';
}

// 試験用・仕様の試験用の文書を作る道具：索引を差し替え、data-sha256 を付け直す（indexText は JSON の文字列そのもの）
export async function replaceIndexText(html, indexText) {
  const scan = scanDocument(html);
  const el = scan.byId.get(IX_ID);
  if (!el) fail('no-source', `no ${IX_ID}`);
  const t = htmlSafeJson(indexText);
  return html.slice(0, el.start) + `<script type="${FORMAT.MIME}" id="${IX_ID}" data-sha256="${await sha256Hex(t)}">${t}</script>` + html.slice(el.end);
}
