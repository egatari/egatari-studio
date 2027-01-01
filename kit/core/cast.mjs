// 拡張 cast（format spec の extensions/cast.md §2・§3、handoff #142 の 1）：作業フォルダの egatari.json の extensions.cast を確かめ、
// 画像をメタデータを外した data URI にして、台本の {face:…} から faces を書いた、ファイルの cast のデータ（§2）を作る。
// 組み立て（kit/core/build-core.mjs）が呼び、品質チェックのコマンド版（kit/check.mjs）と編集アプリ（app/main.js）が同じ code で知らせる。
// Node にもブラウザにも依存しない（読み込みは渡された read を通す）
//
//   validateCast(cast) → {findings: [{sev, code, a}], images: [{at, path, size}]}
//       形の誤りは castInvalid（a.at：extensions.cast の中の場所、a.why：わけ）。layers のキャラクターに credit がなければ castNoCredit（警告）
//   buildCast(cast, {read, segs}) → {data, findings, stripped, uris}
//       read(path) → Uint8Array | null（作業フォルダの中の相対パス。なければ null）。segs：parseNarration の段階
//       data：§2 の cast の索引の形（画像は 1 ファイルの中のパス＝作業フォルダのパス、faces は台本から。authoring の faces・timing は使わない）。エラーがあれば null
//       stripped：{パス: メタデータを外したバイト}（1 ファイルにはこれを入れる。kit/core/portable.mjs）。uris：{パス: data URI}（1 ファイルでない組み立て用）
//   castImages(data, ref) → 画像のパスを ref(パス) に置き換えた写し（deck-extensions の形：data URI か egatari:<blobId>。§2.1・§4）
//   castImagePaths(data) → [パス]（layers の画像）
//   castHasDrawnLook(data) → 描いた顔（look.kind "face"）のキャラクターがいるか。CAST_FACE_PART：それを描くライブラリのパーツの名前（facePart、§2）
//   faceWithoutCast(segs) → [{sev: 'info', code: 'narrFaceNoCast', a: {n}}] か []（台本に {face} があるのに extensions.cast がないとき、ファイルに 1 つ）
//   stepFaces(turns) → [[turn, bound | null, 表情], …]（§2 の faces の 1 段階分。知らない表情は入れない）
//   stripImageMetadata(bytes, mime) → Uint8Array | null（kit/core/image-meta.mjs から。PNG の tEXt・zTXt・iTXt・eXIf・tIME など、WebP の EXIF・XMP を外す。読めなければ null）
//   imageInfo(bytes) → {mime, w, h} | null（PNG か WebP だけ）
//   castLayout(data, speakers) → {form, sides, size, scale, attr} | null（§2.4 の場所。form がなければ null。sides：キャラクターのいる側 ['left'?, 'right'?]、
//       size：顔の大きさ（face だけ。'small' | 'medium' | 'large'、band は null）、scale：頭の四角の 1 辺の --cast-head に対する倍（1・1.5・2）、
//       attr：<html data-cast> の値（"face right"・"face left right large"・"band"。kit/cast.css が読む。組み立てが書く。small は書かない）
//   CAST_SIZES：顔の大きさ（§2 size）と、その倍（kit/core/layout-scan.mjs は data-cast の語から同じ倍を読む）
//   CAST_MESSAGES：品質チェックの言葉（kit/check-messages.mjs が読む）。castHeadBody は体裁の検査（kit/core/layout-scan.mjs）が出す
import { NOTE, FACE_EXPRESSIONS } from './narration-parse.mjs';
import { quoteJa } from './quote-ja.mjs';
import { stripImageMetadata } from './image-meta.mjs';

// 埋め込み情報を外す処理は kit/core/image-meta.mjs（編集アプリの「画像を挿入…」と同じもの）
export { stripImageMetadata };

// 上限（§2.1）：200 KB・8 MB・2 MB は 10 進（厳しいほうに読む。ほかのプレーヤーが 10 進で確かめても通るように）
export const CAST_LIMITS = Object.freeze({ characters: 8, side: 1024, imageBytes: 200000, totalBytes: 8000000, warnBytes: 2000000 });
const ID = /^[a-z][a-z0-9-]{0,31}$/;
// 顔の大きさ（§2 size・§2.4）：頭の四角の 1 辺はテーマの --cast-head（small）の 1・1.5・2 倍。form が face のときだけ効く
export const CAST_SIZES = Object.freeze({ small: 1, medium: 1.5, large: 2 });
const STYLES = ['round', 'square', 'drop'];
export const CAST_PARTS = Object.freeze({ base: ['default'], eyes: ['open', 'closed', 'half'], mouth: ['closed', 'open', 'a', 'i', 'u', 'e', 'o'], brows: ['default'], other: ['default'] });
const REQUIRED = { eyes: 'open', mouth: 'closed' };
// テーマの色の役割（format spec §8.4「Theme colours」）
const COLOURS = new Set(['fg', 'emph', 'term', 'accent2', 'muted', 'line', 'lit', 'caution', 'warn', 'series-1', 'series-2', 'series-3', 'series-4',
  ...['white', 'black', 'red', 'green', 'yellow', 'blue', 'brown', 'purple', 'pink', 'orange', 'gray'].map((c) => 'obj-' + c)]);
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const num = (v) => typeof v === 'number' && Number.isFinite(v);
// 作業フォルダの中の相対パス（/ 区切り。絶対パス・..・\・: は使わない）
const relPath = (p) => typeof p === 'string' && p.length > 0 && p.length <= 512 && !/^\//.test(p) && !/[\\:]/.test(p) && !p.split('/').some((x) => x === '' || x === '.' || x === '..');

export function validateCast(cast) {
  const findings = [], images = [];
  const bad = (at, why, extra = {}) => findings.push({ sev: 'error', code: 'castInvalid', a: { at: at ? 'extensions.cast.' + at : 'extensions.cast', why, ...extra } });
  if (!isObj(cast)) { bad('', 'notObject'); return { findings, images }; }
  if (cast.v !== 1) bad('v', 'v');
  if (own(cast, 'form') && !['face', 'band'].includes(cast.form)) bad('form', 'form');
  if (own(cast, 'size') && !own(CAST_SIZES, cast.size)) bad('size', 'headSize');
  const chars = cast.characters;
  const ids = new Set();
  if (!isObj(chars)) bad('characters', 'characters');
  else {
    const list = Object.keys(chars);
    if (list.length > CAST_LIMITS.characters) bad('characters', 'tooMany', { n: list.length, max: CAST_LIMITS.characters });
    for (const id of list) {
      if (!ID.test(id)) { bad(`characters.${id}`, 'id'); continue; }
      ids.add(id);
      character(chars[id], `characters.${id}`, id);
    }
  }
  // 役（§2）：form を書いたら expert が要る。novice は任意。どちらも characters のキャラクター
  if (own(cast, 'roles') && !isObj(cast.roles)) bad('roles', 'roles');
  const roles = isObj(cast.roles) ? cast.roles : {};
  if (own(cast, 'form') && !own(roles, 'expert')) bad('roles.expert', 'expert');
  for (const r of Object.keys(roles)) {
    if (!['expert', 'novice'].includes(r)) bad(`roles.${r}`, 'roles');
    else if (typeof roles[r] !== 'string' || !ids.has(roles[r])) bad(`roles.${r}`, 'roleUnknown', { id: String(roles[r]) });
  }
  if (own(cast, 'side')) {
    if (!isObj(cast.side)) bad('side', 'side');
    else for (const r of Object.keys(cast.side)) if (!['expert', 'novice'].includes(r) || !['left', 'right'].includes(cast.side[r])) bad(`side.${r}`, 'side');
  }
  // 話者ごとのキャラクター（§2 speakers。1.2）：{"<宣言した話者の id>|facilitator|peer": "<キャラクターの id>"}。宣言にない鍵は castSpeakers が知らせる
  if (own(cast, 'speakers')) {
    if (!isObj(cast.speakers)) bad('speakers', 'speakers');
    else for (const k of Object.keys(cast.speakers)) if (typeof cast.speakers[k] !== 'string' || !ids.has(cast.speakers[k])) bad(`speakers.${k}`, 'roleUnknown', { id: String(cast.speakers[k]) });
  }
  return { findings, images };

  function character(c, at, id) {
    if (!isObj(c)) { bad(at, 'notObject'); return; }
    const nm = c.name;
    if (!(typeof nm === 'string' && nm.trim()) && !(isObj(nm) && Object.keys(nm).length && Object.values(nm).every((x) => typeof x === 'string' && x.trim()))) bad(`${at}.name`, 'name');
    if (typeof c.colour !== 'string' || !COLOURS.has(c.colour)) bad(`${at}.colour`, 'colour');
    for (const k of ['credit', 'license']) if (own(c, k) && typeof c[k] !== 'string') bad(`${at}.${k}`, 'text');
    if (own(c, 'motion')) motion(c.motion, `${at}.motion`);
    const look = c.look;
    if (!isObj(look) || !['face', 'layers'].includes(look.kind)) { bad(`${at}.look`, 'look'); return; }
    if (look.kind === 'face') { if (!STYLES.includes(look.style)) bad(`${at}.look.style`, 'style'); return; }
    // 重ねた絵（§2.1）
    const size = look.size;
    const sizeOk = Array.isArray(size) && size.length === 2 && size.every((x) => Number.isInteger(x) && x >= 1 && x <= CAST_LIMITS.side);
    if (!sizeOk) bad(`${at}.look.size`, 'size', { max: CAST_LIMITS.side });
    if (!Array.isArray(look.layers) || !look.layers.length) { bad(`${at}.look.layers`, 'layers'); return; }
    look.layers.forEach((l, j) => {
      const la = `${at}.look.layers[${j}]`;
      if (!isObj(l)) { bad(la, 'notObject'); return; }
      if (!own(CAST_PARTS, l.part)) { bad(`${la}.part`, 'part'); return; }
      if (!isObj(l.images) || !Object.keys(l.images).length) { bad(`${la}.images`, 'images'); return; }
      for (const st of Object.keys(l.images)) {
        const [base, expr, more] = st.split('@');
        if (more !== undefined || !CAST_PARTS[l.part].includes(base)) bad(`${la}.images.${st}`, 'state', { part: l.part, states: CAST_PARTS[l.part] });
        else if (expr !== undefined && !FACE_EXPRESSIONS.includes(expr)) bad(`${la}.images.${st}`, 'expression', { expr });
        else if (!relPath(l.images[st])) bad(`${la}.images.${st}`, 'path');
        else images.push({ at: `extensions.cast.${la}.images.${st}`, path: l.images[st], size: sizeOk ? size : null, layer: j, state: st });
      }
      if (REQUIRED[l.part] && !own(l.images, REQUIRED[l.part])) bad(`${la}.images`, 'required', { part: l.part, state: REQUIRED[l.part] });
    });
    if (!(typeof c.credit === 'string' && c.credit.trim())) findings.push({ sev: 'warn', code: 'castNoCredit', a: { id } });
  }
  function motion(m, at) {
    if (!isObj(m)) { bad(at, 'motion'); return; }
    const want = { blink: { every: 'pos', spread: 'unit', for: 'pos' }, sway: { x: 'any', y: 'any', period: 'pos' } };
    for (const k of Object.keys(m)) {
      if (!want[k] || !isObj(m[k])) { bad(`${at}.${k}`, 'motion'); continue; }
      for (const f of Object.keys(m[k])) {
        const kind = want[k][f], v = m[k][f];
        const ok = kind === 'pos' ? num(v) && v > 0 : kind === 'unit' ? num(v) && v >= 0 && v <= 1 : kind === 'any' ? num(v) : false;
        if (!ok) bad(`${at}.${k}.${f}`, 'motion');
      }
    }
  }
}

// speakers（§2）の、宣言した話者でも facilitator・peer でもない鍵（プレーヤーは使わない）：[{sev: 'warn', code: 'castSpeakerUnknown', a: {ids}}] か []
export function castSpeakers(cast, speakers = []) {
  const ids = isObj(cast) && isObj(cast.speakers) ? Object.keys(cast.speakers).filter((k) => k !== 'facilitator' && k !== 'peer' && !speakers.some((s) => s.id === k)) : [];
  return ids.length ? [{ sev: 'warn', code: 'castSpeakerUnknown', a: { ids } }] : [];
}

// ---------------------------------------------------------------- 台本の表情 → faces（§2：[turn, bound, 表情]）
// bound：その発言の中で表情より前にある区切りのうち最後のもの（段階の bounds の番号）。発言の区切りより前なら null
const TOKEN = /\{(cue|mark:[^{}]*|face:[^{}]*)\}/g;
export function stepFaces(turns) {
  const out = [];
  let nb = 0;
  (turns || []).forEach((t, ti) => {
    const first = nb;
    for (const m of String(t.raw ?? '').replace(NOTE, '').matchAll(TOKEN)) {
      if (!m[1].startsWith('face:')) { nb++; continue; }
      const e = m[1].slice(5).trim();
      if (FACE_EXPRESSIONS.includes(e)) out.push([ti, nb > first ? nb - 1 : null, e]);
    }
  });
  return out;
}
export function castFaces(segs) {
  const faces = {};
  for (const s of segs || []) {
    const f = stepFaces(s.turns);
    if (f.length) faces[`${s.slideKey}:${s.stepKey}`] = f;
  }
  return faces;
}

// ---------------------------------------------------------------- 画像
const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const le24 = (b, i) => b[i] | (b[i + 1] << 8) | (b[i + 2] << 16);
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b) => b.length >= 8 && PNG_SIG.every((x, i) => b[i] === x);
const isWebp = (b) => b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP';

export function imageInfo(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (isPng(b)) return b.length >= 24 && ascii(b, 12, 4) === 'IHDR' ? { mime: 'image/png', w: u32(b, 16), h: u32(b, 20) } : null;
  if (!isWebp(b) || b.length < 30) return null;
  const kind = ascii(b, 12, 4);
  if (kind === 'VP8X') return { mime: 'image/webp', w: le24(b, 24) + 1, h: le24(b, 27) + 1 };
  if (kind === 'VP8 ' && b[23] === 0x9d && b[24] === 0x01 && b[25] === 0x2a) return { mime: 'image/webp', w: (b[26] | (b[27] << 8)) & 0x3fff, h: (b[28] | (b[29] << 8)) & 0x3fff };
  if (kind === 'VP8L' && b[20] === 0x2f) { const v = le32(b, 21); return { mime: 'image/webp', w: (v & 0x3fff) + 1, h: ((v >>> 14) & 0x3fff) + 1 }; }
  return null;
}

function base64(b) {
  let bin = '';
  for (let i = 0; i < b.length; i += 0x8000) bin += String.fromCharCode.apply(null, b.subarray(i, i + 0x8000));
  return btoa(bin);
}

// ---------------------------------------------------------------- 組み立て
export function buildCast(cast, { read, segs } = {}) {
  const { findings, images } = validateCast(cast);
  if (!findings.some((f) => f.code === 'castInvalid')) findings.push(...castSpeakers(cast, segs && segs.speakers));
  const stripped = {}, uris = {};
  let total = 0;
  for (const im of images) {
    const raw = typeof read === 'function' ? read(im.path) : null;
    if (!raw) { findings.push({ sev: 'error', code: 'castImageMissing', a: { at: im.at, path: im.path } }); continue; }
    const info = imageInfo(raw);
    const clean = info ? stripImageMetadata(raw, info.mime) : null;
    if (!clean) { findings.push({ sev: 'error', code: 'castImageType', a: { at: im.at, path: im.path } }); continue; }
    total += clean.length;
    if (clean.length > CAST_LIMITS.imageBytes) findings.push({ sev: 'error', code: 'castImageTooLarge', a: { at: im.at, path: im.path, n: clean.length, max: CAST_LIMITS.imageBytes } });
    if (im.size && (info.w !== im.size[0] || info.h !== im.size[1])) findings.push({ sev: 'error', code: 'castImageSize', a: { at: im.at, path: im.path, w: info.w, h: info.h, want: im.size } });
    stripped[im.path] = clean;
    if (!own(uris, im.path)) uris[im.path] = `data:${info.mime};base64,${base64(clean)}`;
  }
  if (total > CAST_LIMITS.totalBytes) findings.push({ sev: 'error', code: 'castTotal', a: { n: total, max: CAST_LIMITS.totalBytes } });
  else if (total > CAST_LIMITS.warnBytes) findings.push({ sev: 'warn', code: 'castLarge', a: { n: total, warn: CAST_LIMITS.warnBytes } });
  if (findings.some((f) => f.sev === 'error')) return { data: null, findings, stripped, uris };
  // ファイルの cast（§2）：authoring の形をそのまま写し（知らない項目も残す。画像はパスのまま＝1 ファイルの中のパス）、faces を台本から
  const data = JSON.parse(JSON.stringify(cast));
  delete data.faces; delete data.timing;
  const faces = castFaces(segs);
  if (Object.keys(faces).length) data.faces = faces;
  return { data, findings, stripped, uris };
}
// 描いた顔（§2.1 look.kind "face"）を描くライブラリのパーツの名前（facePart。版は選んだカタログから：kit/core/build-core.mjs）
export const CAST_FACE_PART = 'cast-face';
// 描いた顔のキャラクターがいるか（設定のファイルの extensions.cast でも、組み立てが作ったデータでも）
export function castHasDrawnLook(data) {
  return isObj(data) && isObj(data.characters) && Object.values(data.characters).some((c) => isObj(c) && isObj(c.look) && c.look.kind === 'face');
}
export function castImagePaths(data) {
  const out = [];
  for (const c of isObj(data) && isObj(data.characters) ? Object.values(data.characters) : []) {
    if (!isObj(c) || !isObj(c.look) || c.look.kind !== 'layers' || !Array.isArray(c.look.layers)) continue;
    for (const l of c.look.layers) if (isObj(l) && isObj(l.images)) for (const v of Object.values(l.images)) if (typeof v === 'string') out.push(v);
  }
  return out;
}
export function castImages(data, ref) {
  const out = JSON.parse(JSON.stringify(data));
  for (const c of isObj(out.characters) ? Object.values(out.characters) : []) {
    if (!isObj(c) || !isObj(c.look) || c.look.kind !== 'layers' || !Array.isArray(c.look.layers)) continue;
    for (const l of c.look.layers) if (isObj(l) && isObj(l.images)) for (const st of Object.keys(l.images)) l.images[st] = ref(l.images[st]);
  }
  return out;
}
// 場所（§2.4）：役の側は side（既定 expert 右・novice 左）。1 人の話し手のファイルは expert だけ。form がなければ場所を変えない（null）
// speakers：台本の話者の宣言。speakers（§2）のキャラクターは、その話者の役の側（facilitator は expert、peer は novice の側）
export function castLayout(data, speakers = []) {
  if (!isObj(data) || !['face', 'band'].includes(data.form)) return null;
  const roles = isObj(data.roles) ? data.roles : {}, side = isObj(data.side) ? data.side : {};
  const DEF = { expert: 'right', novice: 'left' };
  const set = new Set();
  for (const r of ['expert', 'novice']) if (typeof roles[r] === 'string') set.add(side[r] === 'left' || side[r] === 'right' ? side[r] : DEF[r]);
  const sideOf = (r) => { const x = r === 'novice' || r === 'peer' ? 'novice' : 'expert'; return side[x] === 'left' || side[x] === 'right' ? side[x] : DEF[x]; };
  for (const k of isObj(data.speakers) ? Object.keys(data.speakers) : []) {
    const role = k === 'facilitator' || k === 'peer' ? k : (speakers.find((s) => s.id === k) || {}).role;
    if (role && typeof data.speakers[k] === 'string') set.add(sideOf(role));
  }
  const sides = ['left', 'right'].filter((x) => set.has(x));
  if (data.form !== 'face') return { form: data.form, sides, size: null, scale: 1, attr: 'band' };
  const size = own(CAST_SIZES, data.size) ? data.size : 'small';
  return { form: data.form, sides, size, scale: CAST_SIZES[size], attr: ['face', ...sides, ...(size === 'small' ? [] : [size])].join(' ') };
}
// 台本に {face} があるのに、egatari.json に extensions.cast がない（表情は外れるだけ。§2.5）：ファイルに 1 つの情報
const FACE_ANY = /\{face:[^{}]*\}/g;
export function faceWithoutCast(segs) {
  let n = 0;
  for (const s of segs || []) for (const t of s.turns || []) n += (String(t.raw ?? '').replace(NOTE, '').match(FACE_ANY) || []).length;
  return n ? [{ sev: 'info', code: 'narrFaceNoCast', a: { n } }] : [];
}

// ---------------------------------------------------------------- 言葉（日本語・英語）
const kb = (n) => `${Math.round(n / 100) / 10} KB`;
const mb = (n) => `${Math.round(n / 100000) / 10} MB`;
const WHY = {
  notObject: { ja: () => '{…}（object）で書いてください', en: () => 'write it as an object ({…})' },
  v: { ja: () => '"v" は 1 にしてください', en: () => 'set "v" to 1' },
  form: { ja: () => '"face" か "band" にしてください（書かなければ、キャラクターはパーツの中だけで使います）', en: () => 'use "face" or "band" (without it, the characters are used inside parts only)' },
  characters: { ja: () => '{"<id>": {…}} の形でキャラクターを書いてください', en: () => 'list the characters as {"<id>": {…}}' },
  tooMany: { ja: (a) => `キャラクターは ${a.max} 人までです（今は ${a.n} 人）`, en: (a) => `at most ${a.max} characters (now ${a.n})` },
  id: { ja: () => 'id は英小文字で始め、英小文字・数字・- の 32 字までにしてください', en: () => 'an id starts with a lowercase letter and has up to 32 lowercase letters, digits and -' },
  roles: { ja: () => '{"expert": "<id>", "novice": "<id>"} の形にしてください', en: () => 'use {"expert": "<id>", "novice": "<id>"}' },
  expert: { ja: () => 'form を書いたときは、roles.expert に話し手のキャラクターの id を書いてください', en: () => 'with "form", set roles.expert to the id of the speaker\'s character' },
  roleUnknown: { ja: (a) => `キャラクター "${a.id}" が characters にありません`, en: (a) => `character "${a.id}" is not in "characters"` },
  speakers: { ja: () => '{"<話者の id>": "<キャラクターの id>"} の形にしてください（宣言していない進行する人・対等に話す人は facilitator・peer）', en: () => 'use {"<speaker id>": "<character id>"} (facilitator and peer for turns of these roles without a declared speaker)' },
  side: { ja: () => '{"expert": "right", "novice": "left"} のように、"left" か "right" にしてください', en: () => 'use "left" or "right", as in {"expert": "right", "novice": "left"}' },
  name: { ja: () => '名前は文字列か、{"ja": "…", "en": "…"} のように言語ごとの文字列にしてください', en: () => 'a name is a string, or strings per language such as {"ja": "…", "en": "…"}' },
  colour: { ja: () => 'テーマの色の役割の名前（term・emph・accent2 など）にしてください', en: () => 'use the name of a theme colour role (term, emph, accent2, …)' },
  text: { ja: () => '文字列にしてください', en: () => 'use a string' },
  motion: { ja: () => 'blink の every・for と sway の period は 0 より大きい数、spread は 0〜1、sway の x・y は数にしてください', en: () => 'blink every and for and sway period are numbers above 0, spread is 0–1, sway x and y are numbers' },
  look: { ja: () => '{"kind": "face", "style": …} か {"kind": "layers", "size": …, "layers": […]} にしてください', en: () => 'use {"kind": "face", "style": …} or {"kind": "layers", "size": …, "layers": […]}' },
  headSize: { ja: () => '"small"（小）・"medium"（中）・"large"（大）のどれかにしてください（書かなければ "small"）', en: () => 'use "small", "medium" or "large" (without it, "small")' },
  style: { ja: () => '"round"・"square"・"drop" のどれかにしてください', en: () => 'use "round", "square" or "drop"' },
  size: { ja: (a) => `[幅, 高さ]（どちらも 1〜${a.max} の整数、px）にしてください`, en: (a) => `use [width, height] (integers 1–${a.max}, px)` },
  layers: { ja: () => '層を 1 つ以上、配列で書いてください', en: () => 'list one or more layers in an array' },
  part: { ja: () => '"base"・"eyes"・"mouth"・"brows"・"other" のどれかにしてください', en: () => 'use "base", "eyes", "mouth", "brows" or "other"' },
  images: { ja: () => '{"<状態>": "<画像のパス>"} の形で 1 つ以上書いてください', en: () => 'give one or more images as {"<state>": "<image path>"}' },
  state: { ja: (a) => `${a.part} で使える状態は ${a.states.join('・')} です（表情ごとの絵は <状態>@<表情>）`, en: (a) => `the states of ${a.part} are ${a.states.join(', ')} (a picture per expression is <state>@<expression>)` },
  expression: { ja: (a) => `表情 "${a.expr}" はありません。使える表情：${FACE_EXPRESSIONS.join('・')}`, en: (a) => `there is no expression "${a.expr}"; the expressions are ${FACE_EXPRESSIONS.join(', ')}` },
  required: { ja: (a) => `${a.part} には状態 "${a.state}" の画像が要ります`, en: (a) => `${a.part} needs an image for the state "${a.state}"` },
  path: { ja: () => '作業フォルダの中の相対パス（例 "cast/bob/eyes-open.png"）にしてください', en: () => 'use a path relative to the working folder (e.g. "cast/bob/eyes-open.png")' },
};
const why = (lang, a) => (WHY[a.why] || WHY.notObject)[lang](a);
// castHeadBody の中身の言い方：字はそのまま引く。字でないもの（layout-scan が '<名前>' で渡す）は、図形（rect）・画像（img）・要素（div）
const HEAD_SHAPE = /^(rect|circle|ellipse|line|polyline|polygon|path|use|text)$/, HEAD_IMAGE = /^(img|image|canvas|video|picture|object|embed|iframe)$/;
function headWhat(t, L) {
  const m = /^<([a-z][a-z0-9-]*)>$/.exec(String(t || ''));
  if (!m) return L === 'ja' ? quoteJa(t) : `“${t}”`;
  const k = HEAD_SHAPE.test(m[1]) ? ['図形', 'a shape'] : HEAD_IMAGE.test(m[1]) ? ['画像', 'an image'] : ['要素', 'an element'];
  return L === 'ja' ? `の${k[0]}（${m[1]}）` : `${k[1]} (${m[1]})`;
}

export const CAST_MESSAGES = {
  castInvalid: {
    ja: (a) => `egatari.json の ${a.at} の書き方が正しくありません：${why('ja', a)}。直すまで、キャラクターはファイルに入りません`,
    en: (a) => `${a.at} in egatari.json is not valid: ${why('en', a)}. The characters are left out of the file until this is fixed.`,
  },
  castImageMissing: {
    ja: (a) => `キャラクターの画像 ${a.path} が作業フォルダにありません（egatari.json の ${a.at}）。パスを直すか、画像を置いてください`,
    en: (a) => `the character image ${a.path} is not in the working folder (${a.at} in egatari.json). Fix the path or add the image.`,
  },
  castImageType: {
    ja: (a) => `キャラクターの画像 ${a.path} が PNG でも WebP でもないか、読めません（egatari.json の ${a.at}）。PNG か WebP で書き出し直してください`,
    en: (a) => `the character image ${a.path} is not a readable PNG or WebP (${a.at} in egatari.json). Export it again as PNG or WebP.`,
  },
  castImageTooLarge: {
    ja: (a) => `キャラクターの画像 ${a.path} が ${kb(a.n)} あります（1 つ ${kb(a.max)} まで）。画像を小さくしてください`,
    en: (a) => `the character image ${a.path} is ${kb(a.n)} (at most ${kb(a.max)} each). Make the image smaller.`,
  },
  castImageSize: {
    ja: (a) => `キャラクターの画像 ${a.path} の大きさが ${a.w}×${a.h} px で、look.size の ${a.want[0]}×${a.want[1]} px と違います。どの層の画像も同じ大きさにしてください`,
    en: (a) => `the character image ${a.path} is ${a.w}×${a.h} px, not the ${a.want[0]}×${a.want[1]} px of look.size. Make every layer image the same size.`,
  },
  castTotal: {
    ja: (a) => `キャラクターの画像が合わせて ${mb(a.n)} あります（${mb(a.max)} まで）。画像を小さくするか、減らしてください`,
    en: (a) => `the character images total ${mb(a.n)} (at most ${mb(a.max)}). Make them smaller or use fewer.`,
  },
  castLarge: {
    ja: (a) => `キャラクターの画像が合わせて ${mb(a.n)} あり、ファイルが重くなります（目安は ${mb(a.warn)} まで）`,
    en: (a) => `the character images total ${mb(a.n)}, which makes the file heavy (aim for ${mb(a.warn)} or less).`,
  },
  castSpeakerUnknown: {
    ja: (a) => `extensions.cast.speakers の ${a.ids.map((x) => `"${x}"`).join('・')} は、台本で宣言した話者（@speaker）にありません。このキャラクターの割り当ては使われません`,
    en: (a) => `extensions.cast.speakers names ${a.ids.map((x) => `"${x}"`).join(', ')}, which ${a.ids.length === 1 ? 'is not a speaker' : 'are not speakers'} declared in the script (@speaker). ${a.ids.length === 1 ? 'This entry is' : 'These entries are'} not used.`,
  },
  castNoCredit: {
    ja: (a) => `キャラクター "${a.id}" の絵に credit がありません。絵の作者と出典を credit に書いてください（再配布を禁じる素材はファイルに入れられません）`,
    en: (a) => `character "${a.id}" has pictures but no credit. Write the artist and source in "credit" (material whose terms forbid redistribution cannot go into a file).`,
  },
  narrFace: {
    ja: (a) => `表情 ${a.t} の書き方が正しくありません（narration.md ${a.line} 行目）：{face:…} を } で閉じ、中に { や } を書かないでください`,
    en: (a) => `invalid expression ${a.t} (narration.md line ${a.line}): close {face:…} with } and do not put { or } inside`,
  },
  narrFaceNoCast: {
    ja: (a) => `台本に表情 {face:…} が ${a.n} か所ありますが、egatari.json にキャラクター（extensions.cast）がないので、表情は使われません。キャラクターを出すときは extensions.cast を書いてください`,
    en: (a) => `the script has ${a.n} ${a.n === 1 ? 'expression' : 'expressions'} {face:…}, but egatari.json has no characters (extensions.cast), so ${a.n === 1 ? 'it is' : 'they are'} not used. Add extensions.cast to show characters.`,
  },
  // 顔の四角の中の本文（§2.4。form が face のとき、kit/core/layout-scan.mjs）。a.side：'right' | 'left'、a.head：四角の 1 辺（px）、a.t：入った字（なければ要素の名前）
  castHeadBody: {
    rule: 'R-fit',
    ja: (a) => `${a.side === 'left' ? '左' : '右'}下のキャラクターの顔の場所（${a.head} px 四方）に本文${headWhat(a.t, 'ja')}が入っている。プレーヤーではキャラクターに隠れる：本文を減らすか、内側か上へ動かす`,
    en: (a) => `body content is inside the character's head square at the bottom ${a.side === 'left' ? 'left' : 'right'} (${a.head} px): ${headWhat(a.t, 'en')}. Players draw the character over it: cut the body or move it inwards or up`,
  },
  narrFaceUnknown: {
    ja: (a) => `表情 "${a.expr}" はありません（narration.md ${a.line} 行目の ${a.t}。使われずに外れます）。使える表情：${FACE_EXPRESSIONS.join('・')}`,
    en: (a) => `there is no expression "${a.expr}" (${a.t}, narration.md line ${a.line}; it is dropped). The expressions are ${FACE_EXPRESSIONS.join(', ')}.`,
  },
};
