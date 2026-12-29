// チャットの AI に教材を書かせる指示（AI instruction pack）の材料と docs を作る。手で直さない
//   node tools/make-llm-guide.mjs            書く：kit/core/llm-pack-data.mjs（組み立ての材料）と、
//                                            plugins/egatari/ と skills/studio/SKILL.md の版の行と、
//                                            docs/authoring-with-llms(.ja).md（共通の本体）・docs/llm-parts/<束>(.ja).md（束ごとの部分）
//   node tools/make-llm-guide.mjs --zip <out-dir> [--lang ja|en]  egatari-make-skill.zip（make/ 以下。Node の組み込みだけ）
//   node tools/make-llm-guide.mjs --check    今のファイルが作り直したものと同じか・大きさ（npm test。違えば・大きすぎれば終了コード 1）
// 組み立ては kit/core/llm-pack-assemble.mjs の assemble（編集アプリ・kit/llm-pack.mjs・修正依頼と同じ関数）。docs はその出力そのもの
//
// パーツの段と束（handoff/parts-tiers-2026-10-27.md §1、backlog #125）：パーツライブラリ 2.0 の既定のカタログ（components2.lock.json の default）の
// manifest（vendor/components-2/manifest-<版>.json）の tier・set で決める。標準（standard）は共通の本体にいつも入り、専門（specialized）は
// その束（set）を選んだときだけ束の指示に入る。特殊（extra）は指示に入れない（make スキルの extra.md に README への道だけ）
//
// 材料（どれかを直したら作り直す）：
//   tools/llm-guide/template.md・template.ja.md   共通の本体（英語が正本）。{{…}} を下の中身で置き換える
//   docs/llm-book.md・llm-book.ja.md              make の「本と配置」（手書きの正本）。スキルの頭にそのまま差し込む
//   docs/llm-book-ref.md・llm-book-ref.ja.md      make の references/book.md（本を頼まれたときだけ読む。en は references/en/book.md）
//   tools/llm-guide/sets/<束>.md・.ja.md          束ごとの部分。{{CATALOG}}（その束の部品）・{{EXTENSIONS}}（標準の部品のその束向けの節）・{{WORKED …}}
//   docs/contract.md・contract.ja.md              {{contract §N "頭の字"}}：その節の箇条書きのうち、その字で始まる 1 つ（見つからなければ失敗）
//   vendor/components/sha256/<hash>/README.md・index.js  既定のカタログの部品の写し（components.lock.json の content 表で引く）。frontmatter の name・summary・steps・props と、
//                                                 props の型・既定値・説明（static props）・データの形（static shape）・README の本文。
//                                                 本文の <!-- llm: <束> --> … <!-- llm: end --> はその束の部分に「拡張」として（標準の部品だけ。前の系列の名前
//                                                 （business など）は LEGACY_SERIES で束に読み替える）、<!-- llm: omit --> … <!-- llm: end --> は指示に入れない
//   vendor/components-2/manifest-<版>.json         部品の tier・set と {{PURPOSES}}：言いたいこと → パーツ → ステップの表（版を固定した URL 付き）。
//                                                 manifest に purposes がなければ kit/core/purposes.mjs の FALLBACK。どちらを使ったかは材料の purposes.source
//   tools/llm-guide/worked/<名前>/                {{WORKED 名前 "見出し"}}：見本の deck.html と narration.md（npm test が組んで検査する）
// 大きさ（--check。sizeReport）：無料のプランの標準すべて（束なし）は 35 KB を超えれば警告・45 KB か貼り付けの長さ 31,000（UTF-16 の単位の数＋改行の数。
// FREE_PASTE_UNITS）を超えれば失敗。標準と 1 つの束は、越えるなら中核の 4 つも短くし、専門のパーツも外して収めた大きさで、それでも越えれば知らせるだけ。有料のプランは標準と 2 つの束のどの組も 150 KB まで（越えれば失敗）、すべての束は越えれば知らせるだけ（PACK_CAP_KB）
// 1 行目の i18n の印（tools/i18n-pairs.mjs）は残す。作り直して中身が変わったら、両方を見比べて npm run i18n -- --stamp で印を付け直す
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { splitStamp } from './i18n-pairs.mjs';
import { readRegularText, READ_LIMITS } from '../kit/bounded-read.mjs';
import { writeZip } from '../kit/core/zip-write.mjs';
import { parseLock, resolveCatalogueContent, LOCK_FILE } from '../kit/core/components-lock.mjs';
import { renderedFieldNames } from '../kit/core/parts2.mjs';
import { assemble, commonOf, partOf, membersOf, requestOf, PACK_CAP_KB, FREE_PASTE_UNITS, pasteUnits, fitSize, partSpans, planSpans, STANDARD, FREE_CORE, fitPack, packOptsOf } from '../kit/core/llm-pack-assemble.mjs';
import { purposesFrom } from '../kit/core/purposes.mjs';
import { partDesc } from '../kit/core/part-labels.mjs';
import { cliRange } from '../kit/core/cli-pin.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const rel = (...p) => path.join(ROOT, ...p);
const read = (...p) => fs.readFileSync(rel(...p), 'utf8').replace(/\r\n/g, '\n');
// 束の並び（parts-tiers §1.1 の順。manifest にあってここにない束は、後ろに名前の順で足す）
export const SET_ORDER = ['stats', 'data', 'algo', 'ml', 'math', 'maps', 'kokugo', 'english', 'music', 'business', 'tools'];
// 前の系列（部品庫 1.x の series）の名前 → 束。README の <!-- llm: 系列 --> の拡張の節を束に読み替える（部品庫が束の名前に直したら要らない）
export const LEGACY_SERIES = Object.freeze({ academic: ['stats', 'math', 'science'], business: ['business'], kokugo: ['kokugo'], english: ['english'], music: ['music'], social: ['maps'], info: [] });
export const DATA_FILE = 'kit/core/llm-pack-data.mjs';
export const commonFile = (lang) => (lang === 'ja' ? 'docs/authoring-with-llms.ja.md' : 'docs/authoring-with-llms.md');
export const partFile = (s, lang) => `docs/llm-parts/${s}${lang === 'ja' ? '.ja' : ''}.md`;
// KB（1024 バイト）。fail：無料のプランの標準すべて。free：無料のプランの上限（標準と束。越えたら知らせるだけ）。paid：有料のプラン。
// paste：無料のプランのもう 1 つの上限（貼り付けの長さ = UTF-16 の単位の数＋改行の数。FREE_PASTE_UNITS。KB ではない）
export const LIMITS = { warn: 35, fail: PACK_CAP_KB.free, free: PACK_CAP_KB.free, paid: PACK_CAP_KB.paid, paste: FREE_PASTE_UNITS };
// 2 つの束の組。'a+b' の名前で大きさを持つ
export const pairsOf = (sets) => sets.flatMap((a, i) => sets.slice(i + 1).map((b) => [a, b]));
// いちばん大きい組：[名前, KB]
export const largestPair = (pairs) => Object.entries(pairs).reduce((m, x) => (!m || x[1] > m[1] ? x : m), null);

// ---------------------------------------------------------------- 既定のカタログ（パーツライブラリ 2.0）
// → {version, tag, source, manifest, parts: {名前: 版}}
export function catalogue(version) {
  const lock2 = JSON.parse(read('components2.lock.json'));
  const v = version || lock2.default, cat = lock2.catalogues[v];
  if (!cat) throw new Error(`components2.lock.json: default ${v} is not a catalogue`);
  return { version: v, tag: cat.tag, source: lock2.source, manifest: JSON.parse(read('vendor', 'components-2', `manifest-${v}.json`)), parts: cat.parts, lock2 };
}
// 束の受け皿（tools/llm-guide/sets/<束>.md）があるか。受け皿のない束（univ。パーツのセットを多重ラベルにするまで先生に見せない、作者 11/17、
// handoff/parts-labels-2026-11-17.md）のパーツは、有料のプランの指示にだけ標準のパーツとして入れる（材料の paidOnly）。束の名前はどこにも出さない。
// 無料のプランの一覧の 1 行にも載せたいが、英語の標準すべてが貼り付けの長さ 31,000 を越える（部品庫 2.13.0 で 31,588）ので、今は載せない
export const hasReceiver = (s) => fs.existsSync(rel('tools', 'llm-guide', 'sets', s + '.md'));
// manifest の専門の部品の set（受け皿のないものも）
const manifestSets = (manifest) => new Set(Object.values(manifest.components).filter((c) => c.kind === 'element' && c.tier === 'specialized' && c.set).map((c) => c.set));
// 束の並び：manifest の専門の部品の set のうち受け皿のあるものを SET_ORDER の順に
export function setsOf(manifest) {
  const have = new Set([...manifestSets(manifest)].filter(hasReceiver));
  return [...SET_ORDER.filter((s) => have.has(s)), ...[...have].filter((s) => !SET_ORDER.includes(s)).sort()];
}
// 受け皿のない束 → そのパーツ（タグ）
export function unreceivedOf(manifest) {
  const out = {};
  for (const c of Object.values(manifest.components)) if (c.kind === 'element' && c.tier === 'specialized' && c.set && !hasReceiver(c.set)) (out[c.set] ||= []).push(c.tag);
  for (const s of Object.keys(out)) out[s].sort();
  return out;
}

// ---------------------------------------------------------------- 段と束（パーツライブラリ 2.0 の manifest）
// パーツの画面の名前（manifest の display。components 2.2.0 から）→ {ja, en} | null。display は「日本語 / English」の 1 つの文字列か {ja, en}。
// kit/core/part-labels.mjs が新規作成 ④ の名前にこれを使い、表の名前（PART_LABELS の ja・en）はこれのないパーツだけに使う
export function displayOf(c, version = '') {
  const d = c.display;
  if (d == null) return null;
  const where = `manifest-${version}.json: ${c.tag} display ${JSON.stringify(d)}`;
  if (typeof d === 'object' && typeof d.ja === 'string' && typeof d.en === 'string' && d.ja.trim() && d.en.trim()) return { ja: d.ja.trim(), en: d.en.trim() };
  if (typeof d !== 'string') throw new Error(`${where} is neither "ja / en" nor {ja, en}`);
  const xs = d.split(' / ');
  if (xs.length !== 2 || !xs[0].trim() || !xs[1].trim()) throw new Error(`${where} is not "ja / en"`);
  return { ja: xs[0].trim(), en: xs[1].trim() };
}
// → {catalogue, parts: {タグ: {tier, set?, purposes, display?: {ja, en}}}, purposes: [{id, label: {ja, en}, into?}]}。manifest の要素のパーツすべて（特殊も。一覧が特殊を除く）
export function tiersFrom(cat = catalogue()) {
  const m = cat.manifest;
  const parts = {};
  const els = Object.values(m.components).filter((c) => c.kind === 'element' && c.tag).sort((a, b) => (a.tag < b.tag ? -1 : 1));
  for (const c of els) {
    // 段 local（ローカル（CLI）向け、backlog #213）：ローカルのツールの出力が要るパーツ（m-trace）。チャットの指示にも新規作成の一覧・言いたいことにも入れない
    // （段と束の一覧から外す。CLI のスキルの参照 references/parts/local.md にだけ書く）。知らない段は今までどおり投げる（古い Studio が黙って指示に入れないように）
    if (c.tier === 'local') continue;
    if (!['standard', 'specialized', 'extra'].includes(c.tier)) throw new Error(`manifest-${cat.version}.json: ${c.tag} has tier ${JSON.stringify(c.tier)}`);
    if (c.tier === 'specialized' && !c.set) throw new Error(`manifest-${cat.version}.json: ${c.tag} is specialized without a set`);
    const display = displayOf(c, cat.version);
    // 受け皿のない束のパーツは束の名前なしで（新規作成の一覧に出すが、初めは印を付けない。指示は有料のプランにだけ入る：材料の paidOnly）
    // 題材・読み手のラベル（パーツ集 2.16.0 から。handoff #43）：README に書いたものだけ（書いていない＝どれにも合う）
    const labels = { ...(c.subjects && c.subjects.length ? { subjects: [...c.subjects] } : {}), ...(c.audiences && c.audiences.length ? { audiences: [...c.audiences] } : {}) };
    if (c.tier === 'specialized' && !hasReceiver(c.set)) { parts[c.tag] = { tier: 'specialized', purposes: [...(c.purposes || [])], ...labels, ...(display ? { display } : {}) }; continue; }
    parts[c.tag] = { tier: c.tier, ...(c.set ? { set: c.set } : {}), purposes: [...(c.purposes || [])], ...labels, ...(display ? { display } : {}) };
  }
  // tile（'own' | 'none'。{into} は into に）と reserved も写す：新規作成 ④ の札は tile が 'own' で reserved でないもの（handoff #43 ④）
  const purposes = (m.purposes || []).map((p) => ({ id: p.id, label: p.label || { ja: p.ja, en: p.en }, ...(p.tile && p.tile.into ? { into: p.tile.into } : {}),
    ...(p.tile === 'own' || p.tile === 'none' ? { tile: p.tile } : {}), ...(p.reserved ? { reserved: true } : {}) }));
  // 題材・読み手の一覧も manifest のまま（Studio に一覧を書かない。handoff #43、規格化 11/20）。古いカタログ（欄がない）では書かない。reserved（まだ使うパーツがない）も写す
  // keywords：題材を ② の言葉から推す語（パーツ集 2.18.0 から。{ja, en}、1 字の語は {w, not}。handoff #69）
  const list = (xs) => xs.map((x) => ({ id: x.id, label: x.label || { ja: x.ja, en: x.en }, ...(x.reserved ? { reserved: true } : {}), ...(x.keywords ? { keywords: x.keywords } : {}) }));
  return { catalogue: cat.version, parts, purposes, ...(m.subjects ? { subjects: list(m.subjects) } : {}), ...(m.audiences ? { audiences: list(m.audiences) } : {}) };
}

// パーツ → それを parts に持つサンプル（examples/*/sample.json）の数。0 のパーツは書かない。キーは名前の順
export function sampleUsage(dir = rel('examples')) {
  const n = {};
  for (const d of fs.readdirSync(dir, { withFileTypes: true }).filter((x) => x.isDirectory()).map((x) => x.name).sort()) {
    const f = path.join(dir, d, 'sample.json');
    if (!fs.existsSync(f)) continue;
    const parts = JSON.parse(readRegularText(f, { max: READ_LIMITS.json }).text).parts;   // 上限つきの読み手で（tools/test-raw-reads.mjs）
    for (const t of new Set(Array.isArray(parts) ? parts : [])) if (typeof t === 'string') n[t] = (n[t] || 0) + 1;
  }
  return Object.fromEntries(Object.keys(n).sort().map((t) => [t, n[t]]));
}

// ---------------------------------------------------------------- 部品
function frontmatter(text) {
  const m = text.match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return [{}, text];
  const fm = {};
  for (const line of m[1].split('\n')) { const x = line.match(/^([\w-]+):\s*(.*)$/); if (x) fm[x[1]] = x[2].trim(); }
  return [fm, m[2].trim()];
}
// README.en.md（部品庫の英語の説明。README.md の隣）の frontmatter：summary・steps と、props（字下げした「  名前: 英語の説明」の行の表）だけ。
// 読み方は部品庫の tools/lint.mjs の frontmatterEn() と同じ（ここで新しい決まりを作らない）
export function frontmatterEn(text) {
  const m = text.replace(/\r\n?/g, '\n').match(/^---\n([\s\S]*?)\n---/);
  if (!m) return null;
  const o = {};
  let map = null;
  for (const line of m[1].split('\n')) {
    const sub = line.match(/^ {2}([\w-]+):\s*(.*)$/), x = line.match(/^([\w-]+):\s*(.*)$/);
    if (sub && map) map[sub[1]] = sub[2].trim();
    else if (x) { map = null; if (x[2].trim() === '') o[x[1]] = map = {}; else o[x[1]] = x[2].trim(); }
  }
  return o;
}
// 英語の指示で、README.en.md のある部品は英語の説明を使う：summary・steps・props の説明（欄ごとに、なければ README.md・index.js のまま）と本文。
// 名前・構造・props の並びは README.md と index.js のまま。日本語の指示は変えない
// README.en.md の example:（英語の字の見本。1 行の JSON）は、static shape.example と同じ形（キー・並びの長さ・数・真偽）でなければならない（字だけが違ってよい）
function sameShape(a, b) {
  if (typeof a === 'string' && typeof b === 'string') return true;
  if (Array.isArray(a) || Array.isArray(b)) return Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => sameShape(x, b[i]));
  if (a && b && typeof a === 'object' && typeof b === 'object') { const ka = Object.keys(a).sort(), kb = Object.keys(b).sort(); return ka.join() === kb.join() && ka.every((k) => sameShape(a[k], b[k])); }
  return a === b;
}
function enExample(c, text) {
  const where = `${c.fm.name}: README.en.md example`;
  let en, src = c.shape && c.shape.example;
  try { en = JSON.parse(text); } catch (e) { throw new Error(`${where} is not JSON (${e.message})`); }
  if (src === undefined) throw new Error(`${where}: the part has no static shape.example to replace`);
  // 字の見本（m-menu の <a href> など、JSON でない static shape.example）は、example: も JSON の字（"…"）で書く
  if (typeof src === 'string') { try { src = JSON.parse(src); } catch { if (typeof en !== 'string') throw new Error(`${where}: static shape.example is text (not JSON), so example: must be a JSON string`); return en; } }
  if (!sameShape(src, en)) throw new Error(`${where}: its keys or structure differ from static shape.example (only strings may differ)`);
  return en;
}
function enView(c) {
  if (!c.en) return c;
  const { fm, body, ext } = c.en;
  const shape = typeof fm.example === 'string' && fm.example ? { ...c.shape, example: enExample(c, fm.example) } : c.shape;
  const pick = (k) => (typeof fm[k] === 'string' && fm[k] ? fm[k] : c.fm[k]);
  const map = fm.props && typeof fm.props === 'object' ? fm.props : {};
  const props = new Map([...c.props].map(([n, d]) => [n, { ...d, doc: map[n] || d.doc }]));
  for (const n of Object.keys(map)) if (!props.has(n)) props.set(n, { type: '', dflt: '', doc: map[n] });
  return { ...c, fm: { ...c.fm, summary: pick('summary'), steps: pick('steps') }, body, ext, props, shape, timingProps: c.props, enSource: true };
}
// static props = { name: {type: "…", default: …, doc: "…"}, … }（1 行に 2 つ以上あってもよい）
// 値の宣言の中の入れ子（shape: {…}・example: […]）は除いてから読む（{…} が入れ子になると下の正規表現が切れる）
function dropNested(js) {
  let out = '', i = 0;
  const re = /,\s*(?:shape|example):\s*[[{]/g;
  let m;
  while ((m = re.exec(js))) {
    let j = m.index + m[0].length, depth = 1;
    while (j < js.length && depth) { const c = js[j]; if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') depth--; else if (c === '"' || c === "'") { const q = c; j++; while (j < js.length && js[j] !== q) j += js[j] === '\\' ? 2 : 1; } j++; }
    out += js.slice(i, m.index); i = j; re.lastIndex = j;
  }
  return out + js.slice(i);
}
// static shape = {…};（データの形。props ではない）を除く
function dropShape(js) {
  const m = /static shape\s*=\s*\{/.exec(js);
  if (!m) return js;
  let j = m.index + m[0].length, depth = 1;
  while (j < js.length && depth) { const c = js[j]; if (c === '{' || c === '[') depth++; else if (c === '}' || c === ']') depth--; else if (c === '"' || c === "'") { const q = c; j++; while (j < js.length && js[j] !== q) j += js[j] === '\\' ? 2 : 1; } j++; }
  return js.slice(0, m.index) + js.slice(j);
}
function propDocs(js0) {
  const js = dropNested(dropShape(js0));
  const m = js.match(/static props\s*=\s*\{([\s\S]*?)\n\s*\};/);
  const out = new Map();
  if (!m) return out;
  for (const x of m[1].matchAll(/"?([\w-]+)"?\s*:\s*\{([^{}]*)\}/g)) {
    const body = x[2];
    const type = body.match(/type:\s*"(\w+)"/)?.[1] || '';
    const dflt = body.match(/default:\s*((?:\[[^\]]*\]|"[^"]*"|[^,}]+))/)?.[1]?.trim() ?? '';
    const doc = body.match(/doc:\s*"([^"]*)"/)?.[1] || '';
    out.set(x[1], { type, dflt, doc });
  }
  return out;
}
// 軸の値は説明のない部品がある（* を付けて補う）
const AXIS = {
  en: { xr: 'x range [min, max]', yr: 'y range [min, max]', xt: 'x tick values', yt: 'y tick values', xf: 'x tick decimals', yf: 'y tick decimals', xl: 'x axis name (`*italic*` `_sub` `^sup`)', yl: 'y axis name' },
  ja: { xr: '横軸の範囲 [min, max]', yr: '縦軸の範囲 [min, max]', xt: '横軸の目盛りの値', yt: '縦軸の目盛りの値', xf: '横軸の目盛りの小数桁', yf: '縦軸の目盛りの小数桁', xl: '横軸の名前（`*斜体*` `_下付き` `^上付き`）', yl: '縦軸の名前' },
};
// 見本のファイル・リポジトリの中の場所・スキルへの参照は、チャットの AI には開けないので除く
function stripRepoRefs(body) {
  return cleanReadme(body).split('\n').filter((ln) => !/demo\.html|examples\/|tools\/|(?:motion-components|egatari:parts) スキル/.test(ln)).join('\n')
    .replace(/\n?（(?:motion-slides|egatari:make) スキル §\d+「[^」]*」）/g, '').replace(/\n{3,}/g, '\n\n').trim()
    // 中身を除いて空になった「注意」の見出しも除く
    .replace(/\n+(?:#{1,6} )?注意\s*$/, '').replace(/\n(?:#{1,6} )?注意\n+(?=#{1,6} )/g, '\n');
}
// 部品庫の README の本文を、チャットの AI に渡す形にする（どの部品にも同じ規則。vendor/ は書き換えない）
//  - 相対リンク [字](../../SECURITY.md) は字だけにする（AI には開けない。http(s):・mailto:・# で始まるものは残す）。括弧の中に残ったファイル名だけの言及
//    （「（…。SECURITY.md）」）と、中が空になった括弧は除く
//  - 版の経緯（「v1.0.2 から」「since v1.0.2」）は除く（AI に要るのは今の決まりだけ）
//  - 見せ方（variant）の行は名前の並びだけにする：見せ方はシード値で選ばれ、AI が書くものではない（動きの説明は要らない。大きさを抑える。format spec §8.4）
const VARIANT_LINE = /^- 見せ方（`variant`[^）\n]*）：(.*)$/gm;
function shortVariants(body) {
  return body.replace(VARIANT_LINE, (_, rest) => {
    const names = [...rest.split('書かなければ')[0].matchAll(/`([a-z][a-z0-9-]*)`(?=（)/g)].map((m) => '`' + m[1] + '`');
    return `- 見せ方（\`variant\`）：${names.join('・')}。書かなければ資料のシード値で選ばれる（書かなくてよい）`;
  });
}
function cleanReadme(body) {
  return shortVariants(body)
    .replace(/\[([^\]]+)\]\((?![a-z][a-z0-9+.-]*:|#)[^)\s]*\)/gi, '$1')
    .replace(/[（(]\s*(?:since\s+)?v\d+(?:\.\d+)+\s*(?:から|onwards?)?[。.、,]?\s*/gi, (m) => m.slice(0, 1))
    .replace(/\b(?:since|from)\s+v\d+(?:\.\d+)+[,;]?\s*/gi, '')
    .replace(/v\d+(?:\.\d+)+\s*から[。、]?/g, '')
    .replace(/[。.、,]\s*[\w./-]+\.md(?=[）)])/g, '')
    .replace(/[（(]\s*[\w./-]+\.md\s*[）)]/g, '')
    .replace(/[（(]\s*[）)]/g, '');
}
// 部品庫の日本語の字の作った言葉（札・帯・区画・窓など）を、指示では王道の言葉に言い換える（#223。handoff/ux-wording-principles.md の 6b）。
// 部品の節と一覧の行に、書いた順に replaceAll で掛ける（英語の字には当たらない）。見つからなくても失敗しない：部品庫の README が直れば、その行を消す
// 部品庫 2.13.0 で、それまでの言い換え（29 個）はどれも部品庫の README の側で直り、当たるものがなくなったので外した（v0.6.15。外しても指示は 1 バイトも変わらない）
const JA_WORDS = {};
export const jaWords = (name, s) => (JA_WORDS[name] || []).reduce((x, [a, b]) => x.replaceAll(a, b), s);
// 部品の README・props の言い方が、この指示のほかの決まりとぶつかるとき、指示の側で言い換える（部品庫は変えない）。
// find が部品の節にないときは失敗させる（部品庫が直ったら、この言い換えも要らないか見直す）
const PACK_EDITS = {
  // v0.6.3: ctx.live is dormant until the service sends reveals (#112).
  'm-predict': [
    { find: 'live の投票の id（live 拡張のある再生で、見せてよいと決まった集計を棒に出す）',
      ja: '投票の id（今は見る人・作者の数を使う）', en: 'Live poll ID (v0.6.3 receives no live counts; viewer/author counts are used)' },
    { find: '- `poll="p1"`：live の投票の集計を出す',
      ja: '- `poll="p1"`：v0.6.3 は結果公開の送信元がなく、`ctx.live.poll(id)` は null。見る人・作者の数を使う',
      en: '- `poll="p1"`: reserved for future reveals. No live source sends reveals yet; `ctx.live.poll(id)` returns null, so viewer/author counts are used' },
  ],
  // 積み上げ棒の描き方（色の満ち方・名前の置き場所）は AI の書き方に関わらないので短く（大きさを抑える）
  'm-bars': [
    { find: '下の系列から順に色が満ちながら棒が合計まで伸び、合計を棒の端に（`unit` 付き）、それぞれの値を区切りの中に単位なしで書く（区切りが字より小さければ書かない）。系列の名前は、縦棒なら最後の組の棒の右、横棒なら最初の組の棒の上に、区切りの真ん中にそろえて書く。軸の上限は合計から決める。組の `tone` は合計の数字の色になる（区切りの色は系列の色のまま）。',
      ja: '合計を棒の端に、それぞれの値を区切りの中に書く。軸の上限は合計から決まる。組の `tone` は合計の数字の色。', en: '合計を棒の端に、それぞれの値を区切りの中に書く。軸の上限は合計から決まる。組の `tone` は合計の数字の色。' },
  ],
  // m-flow の前の色の経緯の言い換えは、部品庫 v1.13.0 が README から消したので要らなくなった
  // m-gendai の描き方（測り方）の言い換えは、部品庫 2.2.0（trimmed candidate, c2-base）が <!-- llm: omit --> に
  // 移したので要らなくなった（m-kobun の札の説明と同じ経緯。部品庫が直ったら見直す、のとおり）
  // range：鍵盤に入らない鍵を書く誤りが多いので、使う鍵を全部含めることを先に言う（規格の求め。0.6.0）
  'm-keyboard': [
    { find: '- `range`：両端は白鍵、1〜3 オクターブ', ja: '- `range`：使う鍵を全部含め、1 オクターブ以上（例 C4-C5）。両端は白鍵、3 オクターブまで', en: '- `range`：使う鍵を全部含め、1 オクターブ以上（例 C4-C5）。両端は白鍵、3 オクターブまで（Include every key you use, at least one octave (e.g. C4-C5). Both ends on white keys, up to 3 octaves.）' },
  ],
  'm-menu': [
    // 初稿には id を書かない（R-noids）：目次は取り込みの後に足す
    { find: '目次、授業の単元の選び方、「どこから見るか」を選ばせる 1 枚に使う。', ja: '目次、授業の単元の選び方、「どこから見るか」を選ばせる 1 枚に使う。目次は取り込んだ後に足す。初稿では普通の箇条書き。', en: '目次、授業の単元の選び方、「どこから見るか」を選ばせる 1 枚に使う。目次は取り込んだ後に足す。初稿では普通の箇条書き。（Add the menu after import; in the first draft use a plain list.）' },
    { find: 'id は `npm run ids` が付けたもの。', ja: 'id は取り込みのときに付く。', en: 'id は取り込みのときに付く。' },
    // 初稿に外部のファイルを参照しない
    { find: '  <a href="lesson2.ega.html" data-sub="次の課">返り点の練習</a>\n', ja: '', en: '' },
  ],
};
// 無料のプランだけで外す行（d5 2026-11-15）：中核の 4 つの説明のうち、無料のプランの大きさ（貼り付けの長さ）に見合わない詳しい行。
// データの形の欄（err?・sig? など）は残し、有料のプランは全部を書く。find は節の 1 行そのまま（なければ失敗）
const FREE_EDITS = {
  // m-bars 2.1.0（部品庫 2.9.0）：誤差棒と有意差の括弧の注記。統計の詳しさなので無料のプランでは書かない。2.1.1（部品庫 2.16.0 の README）でも同じ行のままと確かめた
  'm-bars': {
    version: '2.1.1',   // この版からの行。古い版（行がない）には掛けない
    reviewed: '2.2.0',  // 見直した最後の版。もっと新しい版では警告して見直す。2.2.0（雨温図・人口ピラミッド）でも 2 行は同じ。日本語は余裕があるので、足された行も残す（英語は en2）
    en: ['- err: ± number or `[low, high]`; per series for `values`',
      '- sig: `[{"from": 0, "to": 2, "label": "**"}]` brackets groups 0 and 2 (`group`: series in a group); vertical, unstacked only'],
    // 2.2.0 の英語：雨温図と人口ピラミッドの行は、一覧の行（FREE_ROW_EDITS）に要ることを書いたので節では外す（一覧の行だけの指示で描けることは、パーツ集 2.29.0 の評価 B で確かめた）。
    // 残すと、「授業・研修」の指示（m-predict も詳しく）が貼り付けの上限を超え、中核の 4 つがみな 1 行に縮む。count は属性の表と重なる
    en2: ['| `mirror` | bool | `false` | 2 series back to back |',
      '- Climate graph: `"line": {"label": "Temperature", "unit": "°C", "values": [3.2, …], "range": [-10, 30]}` over bars (with `al`, `unit`); line axis left, bar axis right; one value per group (`null` = gap); drawn one step after the bars (`step`). Same `max` and `range` across cities. Only for charts read this way by convention; otherwise use two charts',
      '- Population pyramid: `mirror="true"`, 2 series, positive values; **the first group is at the bottom** (youngest first, unlike `orient="h"`); all in step 1. Same `max` across charts',
      '- `line` and `mirror` hide values except in groups with `"show": "value"`',
      '- Values appear once a bar is fully grown; `count="true"` counts them up'],
    version2: '2.2.0',
    ja: ['- `err`：± 数か `[下, 上]`（区間の端）。`values` の組では系列ごと。何の区間かは見出しか図の下の文に書く（スライドに脚注はない）',
      '- `sig`：`[{"from": 0, "to": 2, "label": "**"}]` で組 0 と組 2 を括弧でつなぐ（`group` で組の中の系列どうし）。縦棒の、積み上げでない棒だけ'],
  },
};
// src：節の元の言語（README.en.md を使う英語の節なら 'en'、README.md の字なら 'ja'。README.en.md のない生成でも英語の節は README.md の字）
const verCmp = (a, b) => { const x = a.split('.').map(Number), y = b.split('.').map(Number); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
function freeEntryOf(name, src, entry, version, warnings) {
  const lang = src;
  const fe = FREE_EDITS[name];
  const lines = fe && fe[src];
  if (!lines) return null;
  if (fe.version && verCmp(version, fe.version) < 0) return null;
  const seen = fe.reviewed || fe.version;
  if (seen && verCmp(version, seen) > 0) warnings.push(`${name}: FREE_EDITS were last reviewed for ${seen}, the part is ${version}; review them`);
  let out = entry;
  for (const l of [...lines, ...(fe[src + '2'] && verCmp(version, fe.version2) >= 0 ? fe[src + '2'] : [])]) {
    if (!out.split('\n').includes(l)) throw new Error(`FREE_EDITS ${name} (${lang}): ${JSON.stringify(l)} is not a line of the entry any more (review tools/make-llm-guide.mjs)`);
    out = out.split('\n').filter((x) => x !== l).join('\n');
  }
  return out.replace(/\n{3,}/g, '\n\n');
}
// README.en.md を使う部品の英語の節の言い換え。PACK_EDITS は README.md の日本語に向けたものなので、同じ直しを英語の字に向けて書く
// （決まりは同じ：find が英語の節になければ失敗）。m-bars の言い換えは大きさだけのもので、英語の字はもう短いので要らない
const EN_EDITS = {
  // m-bars：README.en.md の積み上げ棒は 1 行の短い書き方（パーツ集 2.16.0 で確かめた）。言い換えは要らないことを書いておく（警告を出さない）
  'm-bars': [],
  'm-predict': [
    { find: '| live poll id |', to: '| poll id (no live counts yet) |' },
    { find: '- `poll="p1"`: live poll totals', to: '- `poll="p1"`: reserved; no live reveals yet (`ctx.live.poll(id)` is null), so viewer/author counts are used' },
  ],
  // m-flow 2.1.2（パーツ集 2.22.0）：箱の間隔の目安が足され、英語の無料のパックが上限を 1 超えた（31,001）。同じ中身で短く
  // （規格化 11/23、#95 で無料の指示を短くするまでのつなぎ）。version：この版の README の行。ほかの版（古い見本の組み立て）には掛けない
  'm-flow': [
    { version: '2.1.2', find: '; boxes 40+ px apart.', to: '; 40+ px gaps.' },
  ],
  'm-menu': [
    { find: 'Contents; choosing where to start.', to: 'Contents; choosing where to start. Add the menu after import; in the first draft use a plain list.' },
    { find: 'ids from `npm run ids`', to: 'ids are added on import' },
    { find: '  <a href="lesson2.ega.html" data-sub="Next">Drill</a>\n', to: '' },
  ],
};
function applyEnEdits(name, body, version) {
  let out = body;
  for (const e of EN_EDITS[name] || []) {
    if (e.version && e.version !== version) continue;   // その版の README のための言い換え
    if (!out.includes(e.find)) throw new Error(`EN_EDITS ${name}: ${JSON.stringify(e.find)} is not in the README.en.md entry any more (review tools/make-llm-guide.mjs)`);
    out = out.replace(e.find, () => e.to);
  }
  return out;
}
// 一覧の行（内容・データの形の欄）の言い換え。PACK_EDITS と同じ決まり（find が行になければ失敗）。lang があればその言語の行だけ（データの形の注記は言語ごと）
const ROW_EDITS = {
  'm-keyboard': [
    // 0.6.0 のプレーヤーは events(k) を呼ばないので、部品は音を鳴らさない。音は #114（0.6.3）で入る：そのとき「光らせて音も鳴らす」に戻す
    { find: '音階・和音・半音と全音を光らせて音も鳴らす', to: '音階・和音・半音と全音を光らせる' },
    { lang: 'ja', find: '（両端は白鍵、1〜3 オクターブ）', to: '（使う鍵を全部含め、1 オクターブ以上（例 C4-C5）。両端は白鍵、3 オクターブまで）' },
    { lang: 'en', find: '(white keys at both ends, 1–3 octaves)', to: '(include every key you use, at least one octave (e.g. C4-C5); white keys at both ends, up to 3 octaves)' },
  ],
};
function applyRowEdits(name, row, lang) {
  let out = row;
  for (const e of (ROW_EDITS[name] || []).filter((x) => !x.lang || x.lang === lang)) {
    if (!out.includes(e.find)) throw new Error(`ROW_EDITS ${name}: ${JSON.stringify(e.find)} is not in the ${lang} catalog row any more (review tools/make-llm-guide.mjs)`);
    out = out.replace(e.find, () => e.to);
  }
  return out;
}
function applyPackEdits(name, body, lang) {
  let out = body;
  for (const e of PACK_EDITS[name] || []) {
    if (!out.includes(e.find)) throw new Error(`PACK_EDITS ${name}: ${JSON.stringify(e.find)} is not in the component entry any more (review tools/make-llm-guide.mjs)`);
    out = out.replace(e.find, () => e[lang]);
  }
  return out;
}
// 部品のデータの形（static shape。kit/shape.js）：index.js を vm で読み、DECK.define に渡されたクラスから取る
function shapeApi() {
  const ctx = {};
  vm.createContext(ctx);
  vm.runInContext(read('kit', 'shape.js'), ctx, { filename: 'kit/shape.js' });
  return ctx.DECK.shape;
}
// 2.0 の部品は egatariParts.define(meta, factory)：factory に依存のライブラリ（deps）を渡すとクラスを返す。データの形と props はクラスの static だけなので、
// deps は何を読んでも代わりのもの（継いでクラスにもできる関数）を返すもので足りる。1.x の DECK.define も読む
const stub = () => new Proxy(function () {}, {
  get: (t, k) => (typeof k === 'symbol' ? (k === Symbol.toPrimitive ? () => '' : k === Symbol.iterator ? [][Symbol.iterator] : undefined) : k === 'prototype' ? {} : stub()),
  apply: () => stub(), construct: () => stub(),
});
function classOf(js, name) {
  let cls = null;
  const D = { define: (n, c) => { if (n === name) cls = c; }, MotionElement: class {} };
  const deps = stub();
  const P = { define: (meta, factory) => { if (meta && meta.element === name) cls = factory(deps); } };
  const ctx = { DECK: D, egatariParts: P, window: { DECK: D, egatariParts: P } };
  vm.createContext(ctx);
  try { vm.runInContext(js, ctx, { filename: name + '/index.js' }); } catch (e) { throw new Error(`components: ${name}/index.js could not be read for its shape: ${e.message}`); }
  return cls;
}
// README の本文を、部品の場所の文章と <!-- llm: 束 --> の節（拡張）に分ける。<!-- llm: omit --> の節は捨てる。前の系列の名前は束に読み替える
function splitBlocks(body, file, sets) {
  const own = [], ext = {};
  let cur = null;
  for (const ln of body.split('\n')) {
    const m = ln.match(/^<!--\s*llm:\s*([\w-]+)\s*-->\s*$/);
    if (m) {
      if (m[1] === 'end') { if (cur === null) throw new Error(`${file}: <!-- llm: end --> without a block`); cur = null; continue; }
      if (cur !== null) throw new Error(`${file}: <!-- llm: ${m[1]} --> inside another block (close it with <!-- llm: end -->)`);
      if (m[1] !== 'omit' && !sets.includes(m[1]) && !LEGACY_SERIES[m[1]]) throw new Error(`${file}: <!-- llm: ${m[1]} --> names an unknown part set (known: ${sets.join(', ')}, or omit)`);
      cur = m[1];
      continue;
    }
    if (/<!--\s*llm:/.test(ln)) throw new Error(`${file}: malformed llm marker: ${ln}`);
    if (cur === null) own.push(ln); else if (cur !== 'omit') for (const k of sets.includes(cur) ? [cur] : LEGACY_SERIES[cur].filter((x) => sets.includes(x))) (ext[k] = ext[k] || []).push(ln);
  }
  // omit の節だけは、閉じずにファイルの終わりまで続いてよい（部品庫 2.1.0 の m-orbit の README は終わりの印がない。指示に入れないので害がない）
  if (cur !== null && cur !== 'omit') throw new Error(`${file}: <!-- llm: ${cur} --> is not closed (<!-- llm: end -->)`);
  return { own: own.join('\n'), ext: Object.fromEntries(Object.entries(ext).map(([k, v]) => [k, v.join('\n').trim()])) };
}
// 既定のカタログの要素のパーツ（特殊・ローカルを含む）：[{fm, tier, set, body, ext, props, shape, rawProps}]。set は 'standard'・束の名前・'extra'・'local'
// readmeEn（試験用。generate の opts.readmeEn）：false なら README.en.md を読まない。{タグ: 字}ならそのタグの README.en.md の代わりにその字（null は「ない」）
function components(cat, sets, readmeEn = {}) {
  const lock = parseLock(read(LOCK_FILE));
  const out = [];
  for (const [name, c] of Object.entries(cat.manifest.components).sort(([a], [b]) => (a < b ? -1 : 1))) {
    if (c.kind !== 'element' || !c.tag) continue;
    const v = cat.parts[name];
    if (!v) throw new Error(`components2.lock.json: catalogue ${cat.version} has no version of ${name}`);
    const dir = resolveCatalogueContent(path, ROOT, lock, cat.lock2, cat.version, name, v);
    const file = `${name}@${v} (${path.relative(ROOT, dir).split(path.sep).join('/')}/README.md)`;
    if (!fs.existsSync(path.join(dir, 'README.md'))) throw new Error(`${file} is missing (npm run components:update)`);
    const [fm, body] = frontmatter(read(path.relative(ROOT, path.join(dir, 'README.md'))));
    const js = fs.existsSync(path.join(dir, 'index.js')) ? read(path.relative(ROOT, path.join(dir, 'index.js'))) : '';
    if (fm.name !== c.tag) throw new Error(`${file}: frontmatter name ${fm.name} is not ${c.tag}`);
    const set = c.tier === 'extra' ? 'extra' : c.tier === 'local' ? 'local' : c.tier === 'standard' || !sets.includes(c.set) ? STANDARD : c.set;
    const blocks = splitBlocks(body, file, sets);
    if (Object.keys(blocks.ext).length && set !== STANDARD) throw new Error(`${file}: <!-- llm: … --> extension blocks are only for standard parts (this one is ${c.tier})`);
    const cls = js ? classOf(js, fm.name) : null;
    let en = null;
    const enOver = readmeEn && Object.hasOwn(readmeEn, fm.name);
    const etext0 = readmeEn === false ? null : enOver ? readmeEn[fm.name] : fs.existsSync(path.join(dir, 'README.en.md')) ? read(path.relative(ROOT, path.join(dir, 'README.en.md'))) : null;
    if (typeof etext0 === 'string') {
      const efile = file.replace(/README\.md\)$/, 'README.en.md)');
      const etext = etext0.replace(/\r\n?/g, '\n');
      const efm = frontmatterEn(etext);
      if (!efm) throw new Error(`${efile}: no frontmatter`);
      const eblocks = splitBlocks(frontmatter(etext)[1], efile, sets);
      if (Object.keys(eblocks.ext).sort().join() !== Object.keys(blocks.ext).sort().join()) throw new Error(`${efile}: llm blocks (${Object.keys(eblocks.ext).join(', ') || 'none'}) are not README.md's (${Object.keys(blocks.ext).join(', ') || 'none'})`);
      en = { fm: efm, body: eblocks.own, ext: eblocks.ext };
    }
    // 受け皿のない束のパーツ（univ）：標準として有料のプランの指示にだけ（paidOnly）
    out.push({ fm, set, ...(c.tier === 'specialized' && set === STANDARD ? { paidOnly: true } : {}), build: c.build, body: blocks.own, ext: blocks.ext, props: propDocs(js), shape: staticShape(cls, fm.name || c.tag), rawProps: (cls && cls.props) || {}, ...(en ? { en } : {}) });
  }
  return out;
}
const cell = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
// データの形の短い書き方（一覧の欄）と見本（詳しい節）
const SH = shapeApi();
// データの形の決まりの型（kit/shape.js の brief の conv）：どの部品でもこの型の欄は、一覧に名前だけ書く（指示の大きさ。無料のプランの 45 KB）。
// 決まりは tools/llm-guide/template(.ja).md の §3 の初めに書く（変えたらそこも）。違う型の欄（m-hist の label など）は今までどおり型を書く
const SHAPE_CONV = { label: 'str', tex: 'str', note: 'str', tone: 'str', step: 'int', at: 'num' };
// 組み立てが足す欄（形式 §6.2：build.fields の欄の描いた結果 texHtml・abcSvg など、と renderers）は AI が書かないので、データの形から除く
function withoutBuilt(schema, build) {
  if (!build || !build.fields || !schema) return schema;
  const s = JSON.parse(JSON.stringify(schema));
  const drop = (o, names) => {
    if (!o || !o.properties) return;
    for (const n of names) delete o.properties[n];
    if (Array.isArray(o.required)) o.required = o.required.filter((n) => !names.includes(n));
  };
  drop(s, ['renderers']);
  for (const [field, renderer] of Object.entries(build.fields)) {
    const segs = field.split('.');
    let o = s;
    for (const seg of segs.slice(0, -1)) {
      const name = seg.replace(/\[\]$/, '');
      o = o && o.properties && o.properties[name];
      if (o && seg.endsWith('[]')) o = o.items;
    }
    drop(o, renderedFieldNames(renderer, segs[segs.length - 1].replace(/\[\]$/, '')));
  }
  return s;
}
// 無料のプランの一覧の欄（handoff #95、規格化 11/23 の (c)）：step・at・tone を 3 つとも受け付ける項目（任意で、型が決まりの型）だけ、その 3 つを欄から外し、
// 項目の後ろに印（FIELDS_MARK）を付ける。一覧の上の 1 行（fieldsNote）が「印の項目は step・at・tone も書ける」と言う。
// 3 つそろわない項目は外さない（受け付けない欄を書かせると品質チェックの「知らない欄」になる）。label は外さない（見える字そのもの）。
// 項目の欄がその 3 つだけなら外さない。行を字で探さず、static shape から欄を作るところで外す
export const FIELDS_MARK = '†';
const MARKED = ['step', 'at', 'tone'];
const MARK_KEY = '__egatari_fields_mark__';
function withoutCommon(schema) {
  const s = JSON.parse(JSON.stringify(schema));
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (o.properties) {
      for (const v of Object.values(o.properties)) walk(v);
      const names = Object.keys(o.properties);
      const takes = (n) => o.properties[n] && !(o.required || []).includes(n) && SH.brief(o.properties[n], SHAPE_CONV) === SHAPE_CONV[n];
      if (MARKED.every(takes) && names.length > MARKED.length) {
        for (const n of MARKED) delete o.properties[n];
        o.properties[MARK_KEY] = { type: 'string' };   // 印の置き場（brief の後で FIELDS_MARK にする）
      }
    }
    if (o.items) (Array.isArray(o.items) ? o.items : [o.items]).forEach(walk);
    for (const k of ['anyOf', 'oneOf']) if (Array.isArray(o[k])) o[k].forEach(walk);
  };
  walk(s);
  return s;
}
const markOf = (brief) => {
  const out = brief.split(`,${MARK_KEY}?:str}`).join('}' + FIELDS_MARK);
  if (out.includes(MARK_KEY)) throw new Error(`the free data shape kept its mark key: ${brief}`);
  return out;
};
function shapeBrief(c, lang, free = false) {
  const sh = c.shape;
  if (!sh) return '';
  const ja = lang === 'ja';
  if (sh.text) return ja ? '要素の中の字（JSON ではない）' : 'text inside the element (not JSON)';
  if (sh.links) return ja ? '子の `<a href>`（JSON ではない）' : 'child `<a href>` links (not JSON)';
  if (!sh.schema) {
    const attrs = Object.entries(c.rawProps).filter(([, d]) => d && d.shape).map(([n, d]) => `${n}="${JSON.stringify(d.example ?? d.default)}"`);
    return (ja ? '属性だけ（JSON の子なし）' : 'attributes only (no JSON child)') + (attrs.length ? ': `' + attrs.join(' ') + '`' : '');
  }
  // note は {en, ja} か、1 つの言語の字（部品庫 v1.2.0 の m-tree など）
  const note = !sh.note ? '' : typeof sh.note === 'string' ? sh.note : sh.note[lang] || sh.note.en || sh.note.ja || '';
  const schema = withoutBuilt(sh.schema, c.build);
  return '`' + (free ? markOf(SH.brief(withoutCommon(schema), SHAPE_CONV)) : SH.brief(schema, SHAPE_CONV)) + '`' + (note ? ' — ' + note : '');
}
// パーツの static shape（データの形と例）。vm で読んだクラスにないとき、仮の物（Proxy の関数）が返ることがあるので、
// ふつうのオブジェクトでなければ「no static shape」と言って止める（パーツ集 2.17 の候補の m-scroll で .replace の中で落ちた。handoff #64）
export function staticShape(cls, name) {
  const sh = cls ? cls.shape : undefined;
  if (sh === undefined || sh === null) return sh;
  if (typeof sh !== 'object' || Array.isArray(sh)) throw new Error(`${name}: no static shape (the class gives a ${typeof sh}; give the part a static shape = {schema, example})`);
  return sh;
}
function shapeExample(c, lang) {
  const sh = c.shape;
  if (!sh || sh.example === undefined) return '';
  const ja = lang === 'ja';
  const ex = typeof sh.example === 'string' ? sh.example : JSON.stringify(sh.example);
  const where = sh.schema ? (ja ? 'データ（子の `<script type="application/json">`）の例' : 'Data example (child `<script type="application/json">`)') : (ja ? '書き方の例' : 'Example');
  return `${where}: \`${ex.replace(/\n/g, '⏎')}\``;
}
const TIMING = /秒数|（秒）/;
// 無料のプランの一覧の行だけの言い換え（find は行にそのまま。なければ失敗）。セットを足した指示では m-bars の説明の節がなく、この 1 行だけになるので、
// 雨温図と人口ピラミッドは要る属性までここに書く（書かないと、ふつうの棒グラフになり、品質チェックも通ってしまう。パーツ集 2.29.0 の評価 B）
// lang は行の元の言語（FREE_EDITS と同じ。README.en.md のない生成では英語の指示も ja）。version より古い版には掛けない
const FREE_ROW_VERSION = { 'm-bars': '2.2.0' };
const FREE_ROW_EDITS = {
  'm-bars': [
    { find: ',sig?:{from:int,to:int,group?:int,label?,step?}[]', to: '' },
    { find: ',scale?:{step,max?:num,at?}[]', to: '' },
    { find: ',digits?:int,tone?,step?}', to: '}' },
    { find: ' (value or values),…]', to: ',…]' },
    { lang: 'en', find: 'stacked, climate graph, population pyramid); axis max can widen', to: 'stacked); climate graph: `line`, props `al` `unit`; population pyramid: `mirror="true"`, 2 series, first group lowest' },
    { lang: 'en', find: 'from 0 by step (', to: 'from 0 (' },
    { lang: 'en', find: 'max group/scale step (default 1 group per step)', to: '1 per group; line +1; mirror 1' },
    { lang: 'ja', find: '組の step と scale の step の最大（既定は組 1 つ = 1 ステップ。per-step で n 組ずつ）', to: '組 1 つ = 1（per-step で n 組ずつ）。`line` は +1、`mirror` は全部で 1' },
    { find: ',show?:"value"', to: '' },
    { find: ',max?:num}', to: '}' },
    { lang: 'ja', find: '・雨温図・人口ピラミッド）。値の軸の上限をステップで広げて「軸を突き抜ける伸び」も見せられる', to: '）。雨温図は `line` と属性 `al`・`unit`、人口ピラミッドは属性 `mirror="true"` と系列 2 つ（最初の組がいちばん下）' },
  ],
};
function freeRowOf(name, lang, row, version) {
  if (FREE_ROW_VERSION[name] && verCmp(version, FREE_ROW_VERSION[name]) < 0) return row;
  let out = row;
  for (const e of (FREE_ROW_EDITS[name] || []).filter((x) => !x.lang || x.lang === lang)) {
    if (!out.includes(e.find)) throw new Error(`FREE_ROW_EDITS ${name}: ${JSON.stringify(e.find)} is not in the ${lang} free row any more (review tools/make-llm-guide.mjs)`);
    out = out.replace(e.find, () => e.to);
  }
  return out;
}
const TABLE_HEAD = { ja: '| パーツ | 内容 | steps | データの形 |\n|---|---|---|---|', en: '| part | what it shows | steps | data shape |\n|---|---|---|---|' };
// free：無料のプランの行（データの形の欄から、どの項目にも付く欄を外す。shapeBrief）
const rowOf = (c, lang, free = false) => jaWords(c.fm.name, applyRowEdits(c.fm.name, `| \`<${c.fm.name}>\` | ${cell(c.fm.summary)} | ${cell(c.fm.steps)} | ${cell(shapeBrief(c, lang, free))} |`, lang));
// README の見出し（## 書き方 など）は、この部品の節（###）の下に下げる
const demote = (s) => s.replace(/^(#{1,4}) /gm, (_, h) => '#'.repeat(Math.min(6, h.length + 2)) + ' ');
function entryOf(c, lang, shown = new Set()) {
  const H = lang === 'ja' ? ['値', '型', '既定', '意味'] : ['prop', 'type', 'default', 'meaning'];
  let sup = false;
  // 秒で測る値（動きの速さ・ずれ）は表に載せない：既定のままで口述原稿に合う（§3 の前書きに書いてある）
  const rows = (c.fm.props || '').split(',').map((p) => p.trim()).filter(Boolean).filter((p) => !TIMING.test(((c.timingProps || c.props).get(p) || {}).doc || '')).map((p) => {
    const d = c.props.get(p) || { type: '', dflt: '', doc: '' };
    let doc = d.doc;
    if (!doc && AXIS[lang][p]) { doc = AXIS[lang][p] + ' *'; sup = true; }
    return `| \`${p}\` | ${d.type} | ${d.dflt && d.dflt !== 'undefined' ? '`' + cell(d.dflt) + '`' : ''} | ${cell(doc)} |`;
  });
  // README に書き方の囲み（```）があれば、データの形の見本の行は同じことなので出さない
  // 系列の見本（抜き出し）がその部品を使っていれば、それが見本になる（#99：大きさを抑える）
  const ex = /^```/m.test(c.body) || shown.has(c.fm.name) ? '' : shapeExample(c, lang);
  // README の「子の JSON：`{…}`。」の行は、一覧の「データの形」の欄と同じことなので、データの形があるときはコードを外し、後ろの文（あれば）だけ残す
  const body = !(c.shape && c.shape.schema) ? c.body
    : c.enSource ? c.body.replace(/^Child JSON: `[^`\n]*`\.?[ \t]*(.*)$/gm, (_, rest) => rest)   // README.en.md の同じ行
    : c.body.replace(/^子の JSON：`[^`\n]*`[。.]?(?:（([^）\n]*)）。?)?[ \t]*(.*)$/gm, (_, paren, rest) => [paren ? `子の JSON の並び：${paren}。` : '', rest].filter(Boolean).join(''));
  const details = (rows.length ? `| ${H.join(' | ')} |\n|---|---|---|---|\n${rows.join('\n')}\n\n` : '') + body;
  const entry = `### \`<${c.fm.name}>\`\n\n` + (ex ? ex + '\n\n' : '') + demote(stripRepoRefs(c.enSource ? applyEnEdits(c.fm.name, details, c.fm.version) : applyPackEdits(c.fm.name, details, lang)));
  return { entry: jaWords(c.fm.name, entry.trim()), sup };
}

// 部品の説明の中で、ほかの部品の名前を出す所（「比べるなら `m-compare`」など）を <!--part:m-x--> で囲む：その部品が組み立てに入らない
// （外した言いたいこと・選んでいない分野・無料版で読み込まない部品）とき、組み立て（kit/core/llm-pack-assemble.mjs の partSpans）が除く。
// 名前が括弧（…）の中なら括弧ごと、そうでなければその文（。まで。箇条書きの印は残す）を囲む
export function markRefs(text, self, known) {
  return text.split('\n').map((line) => {
    const spans = [];
    for (const m of line.matchAll(/(?<![\w<-])`?(m-[a-z0-9]+(?:-[a-z0-9]+)*)`?(?![\w-])/g)) {
      const t = m[1];
      if (t === self || !known.has(t)) continue;
      let a = -1, depth = 0;
      for (let i = m.index - 1; i >= 0; i--) { if (line[i] === '）') depth++; else if (line[i] === '（') { if (depth === 0) { a = i; break; } depth--; } }
      let b = -1; depth = 0;
      if (a >= 0) for (let i = m.index; i < line.length; i++) { if (line[i] === '（') depth++; else if (line[i] === '）') { if (depth === 0) { b = i + 1; break; } depth--; } }
      if (a >= 0 && b > 0) {
        // 括弧の中に、名前より前の文（。で終わる）があれば、それは残し、名前のある文から括弧の終わりの手前までを囲む
        const dot = line.lastIndexOf('。', m.index);
        const nx = line.indexOf('。', m.index), inner = nx > 0 && nx < b - 1;
        if (dot > a) spans.push([dot + 1, inner ? nx + 1 : b - 1, t]);
        else if (inner) spans.push([a + 1, nx + 1, t]);   // （`m-bars` と同じ。3 桁ごとにカンマ）→（3 桁ごとにカンマ）
        else spans.push([a, b, t]);
        continue;
      }
      const lead = (line.match(/^\s*(?:[-*] |\d+\. )?/) || [''])[0].length;
      // 表の行なら、その桁の中だけ（桁の区切り | を越えない）
      const cellA = line.startsWith('|') ? line.lastIndexOf(' | ', m.index) + 3 : lead;
      const cellB = line.startsWith('|') ? line.indexOf(' |', m.index) : line.length;
      let s0 = line.lastIndexOf('。', m.index); s0 = s0 < cellA ? cellA : s0 + 1;
      let e0 = line.indexOf('。', m.index); e0 = e0 < 0 || e0 >= cellB ? cellB : e0 + 1;
      spans.push([s0, e0, t]);
    }
    if (!spans.length) return line;
    // 重なる囲みは 1 つにまとめる（名前を合わせる）
    spans.sort((x, y) => x[0] - y[0]);
    const merged = [];
    for (const [a, b, t] of spans) {
      const last = merged[merged.length - 1];
      if (last && a < last[1]) { last[1] = Math.max(last[1], b); if (!last[2].includes(t)) last[2].push(t); } else merged.push([a, b, [t]]);
    }
    let out = line;
    for (const [a, b, ts] of merged.reverse()) out = out.slice(0, a) + `<!--part:${ts.join(',')}-->` + out.slice(a, b) + '<!--/part-->' + out.slice(b);
    return out;
  }).join('\n');
}

// ---------------------------------------------------------------- 約束事（docs/contract.md）の箇条書き
function contractBullet(text, sec, prefix, file) {
  const m = text.match(new RegExp(`^## ${sec}\\. [^\\n]*\\n([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm'));
  if (!m) throw new Error(`${file}: section §${sec} not found`);
  const bullet = m[1].split('\n').find((ln) => ln.startsWith('- ' + prefix));
  if (!bullet) throw new Error(`${file} §${sec}: no bullet starting with ${JSON.stringify(prefix)} (update tools/llm-guide/template)`);
  return bullet.slice(2).trim();
}

// ---------------------------------------------------------------- 組み立て
const GENERATED = (contract) => `<!-- generated by tools/make-llm-guide.mjs from tools/llm-guide/, docs/${contract} and vendor/components/*/README.md; do not edit by hand -->`;
const AI_HEAD = /^# (Instructions for the AI|AI への指示)\s*$/m;
// 最後の「頼みたいこと」（記入欄の付いた頼み方）。組み立てでは束の指示の後ろ、いちばん最後に付く
const REQ_HEAD = /^# (What I want|頼みたいこと)\s*$/m;
const KB = (s) => Buffer.byteLength(s, 'utf8') / 1024;
const PLACEHOLDER = /\{\{(?:SIZE|CATALOG|EXTENSIONS|WORKED|contract|GENERATED|SETS_LIST|PACK_VERSION|PURPOSES)/;
// 指示の版：材料（版の行を除く。英語と日本語の両方）の SHA-256 の先頭 8 字。指示の文章が変われば変わり、変わらなければ同じ（手で上げない）
const PACK_VERSION = '{{PACK_VERSION}}';

// スキルには貼り付け用の大きさの上限を掛けない。パーツの説明は同じ材料から束（セット）ごとに分ける：標準・束ごと（専門）と、特殊は README への道だけ
const skillTerms = (text) => Object.entries({ '部品': 'パーツ', '口述原稿': '台本', '段階': 'ステップ', 'デッキ': 'スライド', '頼む文': '指示', '注目の演出': '強調', '動く図': 'パーツ', '言いたいこと': '伝えたいこと', '学ぶ人': '学習者', '検査': '品質チェック' }).reduce((s, [from, to]) => s.replaceAll(from, to), text);

const CLI_RANGE = cliRange(JSON.parse(read('package.json')).version);   // X.Y.x（X.Y.0 の候補の間は ~X.Y.0-0。kit/core/cli-pin.mjs）
export const MAKE_SKILL_DIR = 'plugins/egatari/skills/make';

// Docs links pinned to the release tag (package.json version; the release step sets it, then re-runs gen).
export const docUrl = (name, anchor = '') => `https://github.com/egatari/egatari-studio/blob/v${JSON.parse(read('package.json')).version}/docs/${name}${anchor ? '#' + anchor : ''}`;
// {{DOC name#anchor}} in a source text becomes the pinned URL
const docLinks = (text) => text.replace(/\{\{DOC ([\w.-]+)(?:#(\S+?))?\}\}/g, (_, n, a) => docUrl(n, a));
// Hand-written skill text: <!-- generated: doc name#anchor -->…<!-- /generated: doc --> gets the pinned URL
export function studioDocs(text) {
  return text.replace(/(<!-- generated: doc ([\w.-]+)(?:#(\S+?))? -->)[^<]*(<!-- \/generated: doc -->)/g, (_, o, n, a, c) => o + docUrl(n, a) + c);
}

// スキルの版：プラグインの版（package.json の version。plugin.json と同じ）。スキルが起動時に、doctor の行や開いたファイルの Studio の版と比べ、
// 新しい Studio があれば「スキルが古い版です」と 1 回だけ知らせる（v0.6.10）。指示の版（data.version）には入れない
export const skillVersion = () => JSON.parse(read('package.json')).version;

// Studio is hand-written. Only this marked block (instruction version and skill version) belongs to the generator.
export function studioVersion(text, version, skill = skillVersion()) {
  // 前の名前（指示の版・スキルの版）の印も読み、今の名前で書き直す（backlog #205）
  const marker = /(?<=<!-- generated: instruction-version -->\n)\*\*指示の(?:版|バージョン)：[a-f0-9]{8}\*\*(?:\n\*\*スキルの(?:版|バージョン)：[^*\n]+\*\*)?(?=\n<!-- \/generated: instruction-version -->)/g;
  if ([...text.matchAll(marker)].length !== 1) throw new Error('studio needs exactly one marked instruction-version line');
  return text.replace(marker, `**指示のバージョン：${version}**\n**スキルのバージョン：${skill}**`);
}

// 使い終わりの感想を報告する手順（handoff #91）。make の references/feedback.md（en は references/en/feedback.md）と studio の references/feedback.md に同じ文を書く
export const feedbackRef = (language) => skillTerms('<!-- generated; do not edit by hand -->\n' + splitStamp(read('docs', language === 'ja' ? 'llm-feedback.ja.md' : 'llm-feedback.md')).body.trim() + '\n');

// local：ローカル（CLI）向けのパーツ [{tag, ja, en, src}]（#213）。references/parts/local.md に README の本文を書く（なければ書かない）
export function skillFiles(data, lang = 'ja', local = []) {
  if (!['ja', 'en'].includes(lang)) throw new Error(`invalid skill language: ${lang}`);
  const files = {}, head = '<!-- generated; do not edit by hand -->\n';
  const sets = new Map([[STANDARD, membersOf(data.ja, STANDARD)], ...data.sets.map((s) => [s, membersOf(data.ja, s)]), ['extra', [...(data.extra || [])]]]);
  for (const set of sets.keys()) if (!/^[a-z][a-z0-9-]*$/.test(set)) throw new Error(`invalid skill part set: ${set}`);
  for (const language of ['ja', 'en']) {
    const ja = language === 'ja', D = data[language];
    const refDir = `references/parts/${ja ? '' : 'en/'}`;
    // 名前だけでは何のパーツか分からないので、新規作成の一覧と同じ 1 行の説明を添える
    const pointer = (tag) => `### \`<${tag}>\`\n\n${partDesc(tag, language) ? partDesc(tag, language) + (ja ? '。' : '. ') : ''}[README](${data.partsSrc}${tag.replace(/^m-/, '')}/README.md)`;
    for (const [set, tags] of sets) {
      const extra = set === 'extra';
      const entries = tags.sort().map((tag) => extra ? pointer(tag) : partSpans(D.components[tag].entry));
      const ext = extra ? [] : Object.values(D.components).filter((c) => c.ext?.[set]).map((c) => partSpans(c.ext[set]));
      const table = extra || !tags.length ? '' : D.tableHead + '\n' + tags.map((tag) => partSpans(D.components[tag].row)).join('\n') + '\n\n';
      files[`${MAKE_SKILL_DIR}/${refDir}${set}.md`] = skillTerms(head + `# ${ja ? set + ' のパーツ' : set + ' parts'}\n\n${ja ? '指示のバージョン：' : 'Instruction version: '}${data.version}\n\n` + table + [...entries, ...ext].join('\n\n') + '\n').replace(/\bnode /g, '`node` ');
    }
    if (local.length) {
      const intro = ja
        ? 'ローカル（CLI）向けのパーツ。Claude Code・Codex などの CLI で、ローカルのツールの出力（例：トレーサーが書くコードの実行の記録）から作る。対話型 AI への指示には含まれない。そのツールを動かせないときは使わない。'
        : 'Local (CLI) only parts. Made in a CLI such as Claude Code or Codex from the output of a local tool (for example, a tracer\'s record of running code). They are not in the instructions for AI chatbots. Do not use them when you cannot run the tool.';
      // README の本文はパーツ集のリポジトリから見たパス（tools/trace.py など）で書かれる。スキルは Studio のリポジトリの外でも読まれるので、
      // そのパスはパーツ集のものだと書き添え、リポジトリの中の場所の前置き（tools/）は外す（tools/test-plugin.mjs の makeForbidden）
      const repoPaths = (t) => {
        const named = new Set();
        const out = t.replace(/\btools\/([A-Za-z0-9_.-]+\/?)/g, (_, p) => { named.add(p.replace(/\/$/, '')); return p; });
        if (!named.size) return out;
        const list = [...named].map((p) => `\`${p}\``).join(ja ? '・' : ', ');
        return out + '\n\n' + (ja ? `${list} はパーツ集のリポジトリ（egatari/components）の tools フォルダにある。そこから取ってきて使う。`
          : `${list} ${named.size > 1 ? 'are' : 'is'} in the tools folder of the parts library repository (egatari/components). Get ${named.size > 1 ? 'them' : 'it'} from there.`);
      };
      const body = (x) => `### \`<${x.tag}>\`\n\n${repoPaths(String((ja ? x.ja : x.en || x.ja) || '').trim())}\n\n[README](${x.src}${x.tag.replace(/^m-/, '')}/README${ja ? '' : '.en'}.md)`;
      files[`${MAKE_SKILL_DIR}/${refDir}local.md`] = skillTerms(head + `# ${ja ? 'local のパーツ' : 'local parts'}\n\n${intro}\n\n` + [...local].sort((a, b) => (a.tag < b.tag ? -1 : 1)).map(body).join('\n\n') + '\n');
    }
    const links = [...sets.keys(), ...(local.length ? ['local'] : [])].map((set) => `- [${set}](${refDir}${set}.md)`).join('\n');
    const common = partSpans(planSpans(D.common, 'paid')
      .replace('{{CATALOG}}', ja ? 'パーツは上のセットごとの参照ファイルから、必要なものだけ読む。' : 'Read only the parts you need from the set references above.')
      .replace('{{PURPOSES}}', ja ? 'パーツの候補はセットごとの参照ファイルで選ぶ。' : 'Choose candidate parts from the set references.'));
    const book = splitStamp(read('docs', ja ? 'llm-book.ja.md' : 'llm-book.md')).body.trim();
    files[`${MAKE_SKILL_DIR}/references/${ja ? '' : 'en/'}book.md`] = skillTerms(head + docLinks(splitStamp(read('docs', ja ? 'llm-book-ref.ja.md' : 'llm-book-ref.md')).body.trim()) + '\n');
    // 使い終わりの感想を報告する手順（handoff #91）：make と studio のスキルが同じ文を読む（2 か所で食い違わないように、正本は docs/llm-feedback(.ja).md の 1 つ）
    files[`${MAKE_SKILL_DIR}/references/${ja ? '' : 'en/'}feedback.md`] = feedbackRef(language);
    const text = ja ? `---
name: make
description: Egatari Studio で、構成案から Egatari のスライド・ステップ・パーツ・台本・本を作る。「動きのあるスライドを作って」「Egatari にして」「Egatari ファイルを作って」「教材を作って」で使う。Use for making Egatari slides, scripts and books.
---

${head}
Always reply in the language the user writes in. Write slides and narration in the file's language.

# egatari:make：スライドと台本を作る

Egatari は、スライド・台本・音声・本を 1 つの HTML ファイルにまとめる形式です。ブラウザで再生でき、生成 AI で作成・修正できます（[仕様](https://github.com/egatari/egatari-spec)）。Egatari Studio はその編集アプリ <https://studio.egatari.org/>。[English](SKILL.en.md)

**指示のバージョン：${data.version}**
**スキルのバージョン：${skillVersion()}**

Studio でコピーした指示書の「指示のバージョン」（前のバージョンの Studio では「指示の版」）と違えば、利用者に「新しいパーツがあります」（new parts are available）と伝える。
Claude Code では \`/plugin update egatari@egatari\`。Codex では \`npx egatari@${CLI_RANGE} skills update\`。更新の道がないツールでは案内を省き、\`egatari --version\` のバージョンを利用者に伝える。
対話型 AI では Studio の『AI のスキルをダウンロード』で追加し直す。

インストールしたら、自動更新を有効にするよう利用者に依頼する。スキルの指示と品質チェックは Studio のバージョンごとに変わる。Claude Code では \`/plugin\` → Marketplaces → egatari → Enable auto-update（公式でないマーケットプレイスは、初めは自動更新が切れている）。Codex では Studio のリリースのたびに \`npx egatari@${CLI_RANGE} skills update\`。対話型 AI では Studio を更新したら『AI のスキルをダウンロード』で追加し直す。

**古いバージョンの通知**：利用者が開いたファイルを Studio が作っていれば、その Studio のバージョンが書いてある。Egatari ファイル（\`.ega.html\`）では \`<script id="deck-meta">\` の \`"generator":{"name":"egatari-studio","version":"…"}\`、作業フォルダではビルドの出力 \`out/deck.html\` の \`deck-meta\` の \`"version"\`。そのバージョンが上の「スキルのバージョン」の行のバージョンより新しいときだけ（バージョンは数で比べる。0.6.10 は 0.6.9 より新しい）、次の 1 行を伝え、作業は止めずに続ける。伝えるのは 1 回の会話で 1 回だけ（studio スキルと合わせて 1 回）。<バージョン> は「スキルのバージョン」の行のバージョン。

- Claude Code：「Egatari のスキルが古いバージョン（<バージョン>）です。/plugin で更新できます（Marketplaces → egatari → Enable auto-update で自動に）。」
- Codex：「Egatari のスキルが古いバージョン（<バージョン>）です。\`npx egatari@${CLI_RANGE} skills update\` で更新できます。」
- 対話型 AI：「Egatari のスキルが古いバージョン（<バージョン>）です。Studio の『AI のスキルをダウンロード』で追加し直せます。」

ファイルのバージョンがスキルのバージョンと同じか古いとき、バージョンが読めないときは何も言わない。Studio でコピーした指示書は「指示のバージョン」の行しか持たず、どちらが新しいかはわからないので、この通知には使わない（上の「新しいパーツがあります」だけに使う）。

## 進め方

まず材料・対象・長さ・言語・テーマを確認し、構成案を見せる。各項目は見出し・伝えたいこと・おすすめのパーツと理由・結論の行・材料。数値を作らない。利用者が構成案とパーツを承認したら書く。話者は既定で 1 人、掛け合いは依頼されたときだけ。

スライドには話す順に要点だけを置く。1 枚に入らない説明は台本に、証明・細かい表・追加の実験は付録の章か本に置き、スライドを詰めない。

構成案を見せたら、承認を得るまで止まる（ファイルを書かない）。続きは利用者の回答を受けてから（\`codex exec\` なら resume で）。

下の共通の書き方に従う。書き終えたら、ファイルを書けるかどうかに応じて「書き終えたら」の手順で渡す。修正依頼を受けたら、その指摘を修正して返す。

## パーツを選ぶ

構成案のパーツは標準（standard）と専門（セットごと）から選ぶ。標準はいつも、専門はファイルの内容に合うセットだけを読む。特殊（extra）は README への道だけを載せる：材料にその形がはっきり要るときだけ、その README を読んで使う。大きさの上限や軽量・詳細の絞り込みは貼り付ける指示書だけのもので、このスキルには掛けない。予想してから確かめる（\`m-predict\`）は、授業・研修のファイルか、作者が聞き手に予想させたいと言ったときだけ構成案に入れる（SCORM の確認問題になる）。

${links}

${book}

## 音声を付ける

Studio の音声のパネルで付けるよう利用者に案内する（この PC で AI 音声を作る・録音・Google Colab）。egatari-studio をインストールしていれば、その studio スキルの手順でローカルで付けられる。

## 書き終えたら

ファイルを書けるなら、新しいフォルダに \`deck.html\` と \`narration.md\` と、\`{"componentsCatalogue": "2"}\` だけの \`egatari.json\` を書く（新しいファイルはパーツライブラリ 2 でビルドする。ここに出てくるパーツは 2 のもの。\`egatari.json\` がないと前の 1 のままビルドされ、2 だけのパーツがビルドのエラーになる）。この場合は、下の R-output の灰色の枠（コードブロック）の代わりにファイルで渡す。\`egatari-studio:studio\` が使えれば、そのスキルへ進み、品質チェック・id の付与・ビルドを行い、Egatari ファイル（\`.ega.html\`）で仕上げる。使えなければ、Chrome か Edge で <https://studio.egatari.org/> を開き、スタート画面か「ファイル」メニューの「フォルダで作業する…」（Work in a folder…）でそのフォルダを選ぶよう利用者に依頼する。Safari・Firefox では、2 つのファイルの内容を「新規作成…」→「AI の出力を貼り付ける」（New… → “Paste the AI’s output”）に貼り付けるよう依頼する。

ファイルを書けなければ、Studio の「新規作成…」→「AI の出力を貼り付ける」に貼り付けられるように、下の R-output に従い、\`deck.html\` と \`narration.md\` の 2 つのコードブロックを返す。

どちらの場合も、初稿にスライドの id を書かない（R-noids）。Studio か id を付けるツールが後で付ける。修正では今ある id を変えない。

依頼されていないファイル（README・説明の文書・補助のフォルダ）は作らない。作るのは deck.html・narration.md・egatari.json と、数値や図に要るときだけ scripts/・data/・figs/。

## 使い終わりの感想を報告する

利用者が「感想を送って」「不具合を報告して」と言ったとき、または作業の終わりに品質チェックが一度で通った・何度も直した、という場面では、[報告の手順](references/feedback.md) を読んで従う（studio のスキルと同じ文）。利用者が送ると決めるまで、報告のための材料を集めない。同意なしに送らない。

${common}
` : `---
name: make
description: Make Egatari slides, steps, parts, scripts and books for Egatari Studio, starting from an outline. Use for “make animated slides”, “make this into Egatari”, “make an Egatari file” or “make a lesson”.
---

${head}
Always reply in the language the user writes in. Write slides and narration in the file's language.

# egatari:make: Make slides and script

Egatari is a format that bundles slides, script, audio and a book into a single HTML file. It plays in any browser, and generative AI can write and edit it ([specification](https://github.com/egatari/egatari-spec)). Egatari Studio is its editor: <https://studio.egatari.org/>.

**Instruction version: ${data.version}**
**Skill version: ${skillVersion()}**

If this differs from the version of the instructions copied in Studio, tell the user “new parts are available”.
In Claude Code, use \`/plugin update egatari@egatari\`. In Codex, use \`npx egatari@${CLI_RANGE} skills update\`. If a tool has no update path, leave out the instruction and tell the user the version from \`egatari --version\`.
In an AI chatbot, add it again with "Download the AI skill" in Studio.

After installing, have the user turn on automatic updates: the skill's instructions and quality checks change with each Studio release. In Claude Code: \`/plugin\` → Marketplaces → egatari → Enable auto-update (marketplaces other than the official one start with auto-update off). In Codex: run \`npx egatari@${CLI_RANGE} skills update\` after each Studio release. In an AI chatbot: when Studio is updated, add the skill again with "Download the AI skill".

**Old-version notice**: a file the user opens records the version of the Studio that made it. In a single file (\`.ega.html\`) it is \`"generator":{"name":"egatari-studio","version":"…"}\` in \`<script id="deck-meta">\`; in a working folder it is \`"version"\` in \`deck-meta\` of the build output \`out/deck.html\`. Only when that version is newer than the skill version above (compare as numbers: 0.6.10 is newer than 0.6.9), say the line below and keep working (do not stop). Say it once per conversation (once in total with the studio skill). <version> is the skill version.

- Claude Code: “The Egatari skill is an old version (<version>). You can update it with /plugin (Marketplaces → egatari → Enable auto-update keeps it updated automatically).”
- Codex: “The Egatari skill is an old version (<version>). You can update it with \`npx egatari@${CLI_RANGE} skills update\`.”
- AI chatbot: “The Egatari skill is an old version (<version>). You can add it again with “Download the AI skill” in Studio.”

Say nothing when the file's version is the same as the skill version or older, or cannot be read. Instructions copied in Studio carry only the instruction version, which does not tell which is newer, so do not use them for this notice (only for “new parts are available” above).

## Workflow

First confirm the materials, audience, length, language and theme, and show an outline. Each item has a heading, what to convey, a recommended part and why, a conclusion line and materials. Never invent numbers. Write after the user approves the outline and parts. Use one speaker by default; write a dialogue only when asked.

Put only the key points on a slide, in the order you speak them. Explanation that does not fit on one slide goes into the script, and proofs, detailed tables and extra experiments into an appendix chapter or the book; do not crowd the slides.

After showing the outline, stop until the user approves it (write no files). Continue after the user's reply (with \`codex exec\`, by resuming the session).

Follow the shared writing rules below. When finished, use “When you finish” to deliver files or code blocks, according to your capabilities. For a fix request, fix the findings and return the result.

## Choose parts

Choose the parts for the outline from the standard parts and the specialized sets. Always read standard; read only the specialized sets that fit the content. Extra parts have README pointers only: read an extra part's README and use it only when the material clearly needs it. Size caps and light/detailed filtering apply only to pasted instruction packs, not to this skill. Put \`m-predict\` (predict, then check) in the outline only for teaching or training files, or when the author wants the audience to predict (it becomes a SCORM check question).

${links}

${book}

## Add audio

Ask the user to add audio in Studio's audio panel (make AI voice on this computer, record, or Google Colab). If egatari-studio is installed, follow its studio skill to add audio locally.

## When you finish

If you can write files, write \`deck.html\`, \`narration.md\` and an \`egatari.json\` containing only \`{"componentsCatalogue": "2"}\` into a new folder (new files are built with parts library 2, which the parts described here belong to; without \`egatari.json\` the folder builds with the older library 1, and parts only library 2 has stop the build). Deliver these files instead of the code blocks required by R-output below. If \`egatari-studio:studio\` is available, continue with that skill for quality checks, ids and building; it finishes with an Egatari file (\`.ega.html\`). Otherwise ask the user to open <https://studio.egatari.org/> in Chrome or Edge and select the folder using “Work in a folder…” (フォルダで作業する…) on the start screen or in the File menu. In Safari or Firefox, paste the contents of the two files into New… → “Paste the AI’s output” (新規作成… →「AI の出力を貼り付ける」).

If you cannot write files, return the two code blocks \`deck.html\` and \`narration.md\` following R-output below, ready to paste into Studio's New… → “Paste the AI’s output”.

In both cases, do not write slide ids in a first draft (R-noids). Studio or the ids tool adds them later. Preserve existing ids when fixing a file.

Do not create files that were not asked for (a README, explanatory documents, helper folders). Create only deck.html, narration.md and egatari.json, and scripts/, data/ and figs/ only when numbers or figures need them.

## Report feedback

When the user says “send feedback” or “report a bug”, or at the end of the work when the quality check passed the first time or only after many fixes, read and follow [the feedback steps](references/en/feedback.md) (the same text as the studio skill). Gather no material for the report until the user agrees to send it. Never send without consent.

${common}
`;
    files[`${MAKE_SKILL_DIR}/${ja ? 'SKILL.md' : 'SKILL.en.md'}`] = skillTerms(text);
  }
  if (lang === 'en') files[`${MAKE_SKILL_DIR}/SKILL.md`] = files[`${MAKE_SKILL_DIR}/SKILL.en.md`];
  files['plugins/egatari/.claude-plugin/plugin.json'] = JSON.stringify({ name: 'egatari', version: JSON.parse(read('package.json')).version, description: 'Make Egatari files with the make skill.', skills: './skills/' }, null, 2) + '\n';
  return files;
}

// 戻り値：{files: {相対パス: 中身（i18n の印の行なし）}, sizes: {en|ja: {free, freeSets, paid, paidSets, paidPairs, paidAll}}（KB）, data, warnings, enParts}
//   opts.manifest：言いたいことの表だけを、この manifest から作る（試験用）。opts.tiers：段と束の一覧（新規作成 ④）を差し替える
//   opts.readmeEn：部品庫の README.en.md を差し替える（試験用。false はどれも読まない。{タグ: 字 | null}）。戻り値の enParts は英語の説明を使った部品
export function generate(opts = {}) {
  const warnings = [];
  const cat = catalogue(opts.catalogue);  // opts.catalogue：既定でない版の部品庫で作る（試験が前の版の材料と比べるため）
  const SETS = setsOf(cat.manifest);
  for (const [s, tags] of Object.entries(unreceivedOf(cat.manifest))) warnings.push(`part set ${s} (${tags.join(', ')}) has no tools/llm-guide/sets/${s}.md: its parts go with the standard parts on the paid plan only`);
  // opts.addLocal（試験用）：ローカル（CLI）向けのパーツを足して作る [{fm: {name}, body, en?: {body}}]（指示が変わらないことを確かめる）
  const all = [...components(cat, SETS, opts.readmeEn), ...(opts.addLocal || []).map((c) => ({ ...c, set: 'local' }))];
  const comps = all.filter((c) => c.set !== 'extra' && c.set !== 'local');
  // ローカル（CLI）向けのパーツ（#213）：data（指示の材料・指示のバージョン）に入れず、CLI のスキルの参照にだけ README の本文を書く
  const localParts = all.filter((c) => c.set === 'local').map((c) => ({ tag: c.fm.name, ja: c.body, en: c.en ? c.en.body : null, src: `${cat.source}/blob/${cat.tag}/components/` }));
  // 言いたいこと：既定のカタログの manifest（あれば）か、決めた表（kit/core/purposes.mjs）。札に写らない id・形の合わない項目は知らせる
  const allParts = comps.map((c) => ({ tag: c.fm.name, set: c.set }));
  const manifest = opts.manifest !== undefined ? opts.manifest : cat.manifest;
  const { warnings: pw, unmapped, ...P } = purposesFrom(manifest, { vendored: allParts.map((c) => c.tag) });
  warnings.push(...pw);
  const src = `${cat.source}/blob/${cat.tag}/components/`;
  // 表（{{PURPOSES}}）は組み立てのときに作る（入っている束・外した言いたいことに合わせる。kit/core/llm-pack-assemble.mjs）
  const data = { sets: SETS, purposes: P, parts: allParts, extra: all.filter((c) => c.set === 'extra').map((c) => c.fm.name), partsSrc: src };
  // 束の見本が抜き出しで見せる部品（{{WORKED 名前 "見出し" 部品}}）
  const shownInWorked = new Set(SETS.flatMap((x) => [...read('tools', 'llm-guide', 'sets', x + '.md').matchAll(/\{\{WORKED \w+ "[^"]+" (m-[a-z0-9]+(?:-[a-z0-9]+)*)\}\}/g)].map((m) => m[1])));
  const pre = {};
  for (const lang of ['en', 'ja']) {
    const ja = lang === 'ja';
    const contractFile = ja ? 'docs/contract.ja.md' : 'docs/contract.md';
    const contract = read(contractFile);
    // 系列の見本は抜き出し（{{WORKED 名前 "見出し" 部品}}）：その部品を使うスライドとその口述原稿の節だけ。骨組みと表紙は §6 の共通の見本と同じなので載せない
    // （見本のファイルそのものは、npm test がそのまま組んで検査する）
    const excerpt = (name, title, tag) => {
      const deck = read('tools', 'llm-guide', 'worked', name, 'deck.html'), narr = read('tools', 'llm-guide', 'worked', name, 'narration.md');
      const secs = [...deck.matchAll(/<section class="slide[^"]*">[\s\S]*?<\/section>/g)].map((m) => m[0]).filter((s) => s.includes('<' + tag));
      if (!secs.length) throw new Error(`tools/llm-guide/worked/${name}/deck.html: no slide uses <${tag}>`);
      const heads = secs.map((s) => (s.match(/<h2>([^<]*)<\/h2>/) || [])[1]);
      const nsecs = narr.split(/\n(?=## )/).filter((x) => heads.includes(x.match(/^## (.*)$/m)?.[1]?.trim()));
      if (nsecs.length !== secs.length) throw new Error(`tools/llm-guide/worked/${name}/narration.md: no section for each slide with <${tag}>`);
      const note = ja ? '（そのパーツを使うスライドだけ。`deck.html` の骨組みは §6 の例と同じ）' : '(only the slides with the part; the rest of `deck.html` is as in §6)';
      // 部品を外した組み立てでは、この見本ごと除く（<!--part:…-->）
      // 無料のプランでは束の見本を載せない（見本は §6 の共通の見本 1 つ。handoff #95）：<!--paid-->
      return `<!--paid--><!--part:${tag}-->### ${title}\n\n${note}\n\n\`\`\`deck.html\n${secs.join('\n\n')}\n\`\`\`\n\n\`\`\`narration.md\n${nsecs.map((x) => x.trim()).join('\n\n')}\n\`\`\`<!--/part--><!--/paid-->`;
    };
    // 見本の全体：部品を使うスライドとその口述原稿の節を <!--part:m-x--> で囲む（その部品を外した組み立てでは、そのスライドがなくなる）
    const worked = (name, title) => {
      let deck = read('tools', 'llm-guide', 'worked', name, 'deck.html').trim(), narr = read('tools', 'llm-guide', 'worked', name, 'narration.md').trim();
      const heads = [];
      deck = deck.replace(/\n*(<section class="slide[^"]*">[\s\S]*?<\/section>)/g, (m, sec) => {
        const tags = [...new Set([...sec.matchAll(/<(m-[a-z0-9]+(?:-[a-z0-9]+)*)[\s>]/g)].map((x) => x[1]))];
        if (!tags.length) return m;
        heads.push([(sec.match(/<h[12]>([^<]*)<\/h[12]>/) || [])[1], tags]);
        return `<!--part:${tags.join(',')}-->${m}<!--/part-->`;
      });
      for (const [h, tags] of heads) {
        const re = new RegExp(`\\n*## ${h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\n[\\s\\S]*?(?=\\n## |$)`);
        if (!re.test(narr)) throw new Error(`tools/llm-guide/worked/${name}/narration.md: no section "${h}"`);
        narr = narr.replace(re, (m) => `<!--part:${tags.join(',')}-->${m}<!--/part-->`);
      }
      return `### ${title}\n\n\`\`\`deck.html\n${deck}\n\`\`\`\n\n\`\`\`narration.md\n${narr}\n\`\`\``;
    };
    const fill = (tpl) => tpl
      .replace(/\{\{contract §(\d+) "([^"]+)"\}\}/g, (_, sec, prefix) => contractBullet(contract, sec, prefix, contractFile))
      .replace(/\{\{WORKED ([\w-]+) "([^"]+)"(?: (m-[a-z0-9]+(?:-[a-z0-9]+)*))?\}\}/g, (_, n, t, tag) => (tag ? excerpt(n, t, tag) : worked(n, t)));
    // 型紙も英語と日本語の組（1 行目の印は写さない）
    const full = fill(splitStamp(read('tools', 'llm-guide', ja ? 'template.ja.md' : 'template.md')).body)
      .replace('{{GENERATED}}', GENERATED(path.basename(contractFile)));
    const i = full.search(AI_HEAD);
    if (i < 0) throw new Error(`tools/llm-guide/template${ja ? '.ja' : ''}.md: no "# ${ja ? 'AI への指示' : 'Instructions for the AI'}" heading`);
    pre[lang] = full.slice(0, i).replace(/\n{3,}/g, '\n\n');
    const j = full.search(REQ_HEAD);
    if (j < i) throw new Error(`tools/llm-guide/template${ja ? '.ja' : ''}.md: no "# ${ja ? '頼みたいこと' : 'What I want'}" heading after the instructions`);
    const D = {
      common: full.slice(i, j).trim(), request: full.slice(j).trim(), sets: {}, components: {}, tableHead: TABLE_HEAD[lang],
      supNote: ja ? '（* はこの指示が補った説明）' : '(* = description added by this guide)',
      // 無料のプランで一覧の 1 行だけの部品（kit/core/llm-pack-assemble.mjs の briefParts）
      // 無料のプランの共通の本体の一覧の上の 1 行（一覧の行は freeRow。kit/core/llm-pack-assemble.mjs の catalog。handoff #95）
      fieldsNote: ja ? `${FIELDS_MARK} の項目には step・at・tone も書ける。` : `Items marked ${FIELDS_MARK} also take step, at and tone.`,
      briefNote: ja ? '下に説明の節がないパーツは、表の「データの形」のとおりに子の JSON か属性を書き、ほかの属性は既定のままにする。' : 'For a part without a section below, write the child JSON or attributes as its “data shape” column says and leave the other attributes at their defaults.',
      extHead: ja ? '### `<{name}>`：このセットの拡張（パーツの説明は §3）' : '### `<{name}>`: extension for this part set (the part is described in §3)',
    };
    if (!D.common.includes('{{CATALOG}}')) throw new Error(`template${ja ? '.ja' : ''}.md: no {{CATALOG}}`);
    const known = new Set(comps.map((c) => c.fm.name));
    for (const c0 of comps) {
      // README.md の言い換え（PACK_EDITS）は README.md の日本語に向けたものなので、英語の説明には掛けない
      const c = lang === 'en' ? enView(c0) : c0;
      if (c.enSource && PACK_EDITS[c.fm.name] && !EN_EDITS[c.fm.name]) warnings.push(`${c.fm.name}: README.en.md is used for the en pack; PACK_EDITS (${PACK_EDITS[c.fm.name].length}) are not applied to it and there are no EN_EDITS`);
      const e = entryOf(c, lang, shownInWorked);
      const ext = Object.fromEntries(Object.entries(c.ext).map(([s, x]) => [s, markRefs(demote(stripRepoRefs(x)), c.fm.name, known)]));
      const freeEntry = freeEntryOf(c.fm.name, lang === 'en' && c.enSource ? 'en' : 'ja', e.entry, c.fm.version, warnings);
      const row = rowOf(c, lang), freeRow = freeRowOf(c.fm.name, lang === 'en' && c.enSource ? 'en' : 'ja', rowOf(c, lang, true), c.fm.version);
      D.components[c.fm.name] = { set: c.set, row: markRefs(row, c.fm.name, known), ...(freeRow !== row ? { freeRow: markRefs(freeRow, c.fm.name, known) } : {}), entry: markRefs(e.entry, c.fm.name, known), ...(freeEntry ? { free: markRefs(freeEntry, c.fm.name, known) } : {}), ...(e.sup ? { sup: true } : {}), ...(c0.paidOnly ? { paidOnly: true } : {}), ...(Object.keys(ext).length ? { ext } : {}) };
    }
    for (const s of SETS) {
      const f = `tools/llm-guide/sets/${s}${ja ? '.ja' : ''}.md`;
      if (!fs.existsSync(rel(f))) throw new Error(`${f} is missing`);
      const text = fill(splitStamp(read(f)).body).trim();
      if (!text.includes('{{CATALOG}}')) throw new Error(`${f}: no {{CATALOG}}`);
      D.sets[s] = text;
    }
    data[lang] = D;
  }
  // 英語の説明（README.en.md）を使う部品は、README.en.md が決める字（一覧の summary と steps の欄 + 説明の節）の合計が、日本語の同じ合計より長くない
  // （貼り付けの長さ：UTF-16 + 改行。無料のプランの 31,000 に効くのは指示の合計）。一覧の「データの形」の欄は数えない：その注記は index.js の
  // static shape.note から来るもので、README.en.md では変えられない
  const over = [];
  for (const c of comps.filter((x) => x.en)) {
    const total = (v, lang) => pasteUnits(cell(v.fm.summary)) + pasteUnits(cell(v.fm.steps)) + pasteUnits(data[lang].components[c.fm.name].entry);
    const en = total(enView(c), 'en'), ja = total(c, 'ja');
    if (en > ja) over.push(`${c.fm.name}: en ${en} > ja ${ja} (summary+steps+entry)`);
  }
  if (over.length) throw new Error(`README.en.md is longer than README.md in the pack (paste units, UTF-16 + LF):\n  ${over.join('\n  ')}`);
  for (const lang of ['en', 'ja']) if (!data[lang].common.includes(PACK_VERSION)) throw new Error(`template${lang === 'ja' ? '.ja' : ''}.md: no ${PACK_VERSION} line`);
  data.version = createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 8);
  for (const lang of ['en', 'ja']) data[lang].common = data[lang].common.replace(PACK_VERSION, data.version);
  // 段と束（新規作成 ④ のパーツの一覧。handoff/parts-tiers-2026-10-27.md §1・§2）：パーツライブラリ 2.0 の既定のカタログの manifest
  // （components2.lock.json の default → vendor/components-2/manifest-<版>.json）の tier・set・purposes と、伝えたいことの名前。
  // 指示の文章ではないので、指示の版（data.version）には入れない
  // usage：パーツを使うサンプルの数（examples/*/sample.json の parts。新規作成 ④ の順位の同点を分ける。handoff #43 ④）。毎晩の評価の回数はこのリポジトリにないので使わない
  data.tiers = opts.tiers !== undefined ? opts.tiers : { ...tiersFrom(cat), usage: sampleUsage() };

  const files = {};
  files[DATA_FILE] = '// generated by tools/make-llm-guide.mjs from tools/llm-guide/, docs/contract*.md and vendor/components/*/README.md; do not edit by hand\n'
    + '// AI への指示の材料。組み立ては kit/core/llm-pack.mjs（buildPack）\n'
    + `export const PACK = ${JSON.stringify(data, null, 1)};\n`;
  // 大きさ（KB）：無料のプランの標準すべて・標準＋1 つの束と、有料のプランの標準すべて・標準＋2 つの束（どの組も）・すべての束（docs が見せる指示の全体）
  const sizes = {};
  const PAIRS = pairsOf(SETS);
  for (const lang of ['en', 'ja']) {
    const kb = (sets, plan, short = false) => KB(assemble(data, { sets, lang, plan, short }));
    // 無料のプラン：新規作成とコマンド（kit/llm-pack.mjs）が写すのと同じ、目安に収めた指示（llm-pack-assemble.mjs の fitPack：越えたら中核の 4 つを短く、
    // それでも越えれば専門のパーツを外す）。目安は 45 KB と貼り付けの長さ 31,000 の小さいほう（fitSize）。freeFit は束ごとの {short, dropped}。
    // 大きさ（KB）と貼り付けの長さ（freePaste…）は、収めた指示そのものを測る
    const textOf = (tags, short, brief = []) => assemble(data, { ...packOptsOf(data, tags, 'free', { short, brief }), lang });
    const fitted = (sets) => {
      const f = fitPack(data, [...membersOf(data[lang], STANDARD).filter((t) => !data[lang].components[t].paidOnly), ...sets.flatMap((s) => membersOf(data[lang], s))], 'free', { sizeOf: (tags, short, brief) => fitSize(textOf(tags, short, brief), 'free'), capBytes: LIMITS.free * 1024 });
      const text = textOf(f.tags, f.short, f.brief);
      return { ...f, kb: Buffer.byteLength(text, 'utf8') / 1024, paste: pasteUnits(text) };
    };
    const std = fitted([]);
    const fits = Object.fromEntries(SETS.map((s) => [s, fitted([s])]));
    sizes[lang] = {
      free: std.kb, freePaste: std.paste, freeStandardShort: std.short || std.dropped.length > 0,
      freeSets: Object.fromEntries(SETS.map((s) => [s, fits[s].kb])), freeSetsPaste: Object.fromEntries(SETS.map((s) => [s, fits[s].paste])), freeFit: Object.fromEntries(SETS.map((s) => [s, { short: fits[s].short, brief: fits[s].brief || [], dropped: fits[s].dropped }])),
      freeShort: SETS.filter((s) => fits[s].short),
      paid: kb([], 'paid'), paidSets: Object.fromEntries(SETS.map((s) => [s, kb([s], 'paid')])),
      paidPairs: Object.fromEntries(PAIRS.map((p) => [p.join('+'), kb(p, 'paid')])), paidAll: kb('all', 'paid'),
    };
  }
  const f1 = (x) => x.toFixed(1) + ' KB';
  for (const lang of ['en', 'ja']) {
    const ja = lang === 'ja';
    // docs は有料のプランの指示の全体（kit/llm-pack.mjs --sets all --plan paid と同じ）：共通の本体と頼みたいこと、束ごとの部分。どの部品も説明がある
    const list = SETS.map((s) => {
      const names = membersOf(data[lang], s).map((n) => '`' + n + '`').join(ja ? '・' : ', ');
      return ja ? `[${s}](llm-parts/${s}.ja.md)（${names}）` : `[${s}](llm-parts/${s}.md) (${names})`;
    }).join(ja ? '、' : '; ');
    const z = sizes[lang];
    const core = FREE_CORE.map((t) => '`' + t + '`').join(ja ? '・' : ', ');
    // 無料のプランの行は貼り付けの長さ（UTF-16 の単位の数＋改行の数）とその上限も。有料のプランはファイルで渡せるので —
    const n0 = (n) => n.toLocaleString('en-US');
    const rows = ja
      ? [[`軽量の指示：標準のパーツすべて（${core} のほかは一覧の 1 行だけ）`, z.free, LIMITS.free, z.freePaste], ...SETS.map((s) => [`軽量の指示：標準＋${s}${z.freeShort.includes(s) ? '（中核の 4 つも一覧の 1 行だけ' + (z.freeFit[s].brief.length ? `、${z.freeFit[s].brief.join('・')} も一覧の 1 行だけ` : '') + (z.freeFit[s].dropped.length ? `、${z.freeFit[s].dropped.join('・')} を外す` : '') + '）' : ''}`, z.freeSets[s], LIMITS.free, z.freeSetsPaste[s]]), ['詳細の指示：標準のパーツすべて', z.paid, LIMITS.paid], [`詳細の指示：すべてのセット（このファイルとすべてのセットの指示）${z.paidAll > LIMITS.paid ? '。上限を越えても知らせるだけ' : ''}`, z.paidAll, LIMITS.paid]]
      : [[`Light instructions: every standard part (only one catalogue line each, except ${core})`, z.free, LIMITS.free, z.freePaste], ...SETS.map((s) => [`Light instructions: standard + ${s}${z.freeShort.includes(s) ? ' (the core four shortened too' + (z.freeFit[s].brief.length ? `; ${z.freeFit[s].brief.join(', ')} shortened to one catalogue line` : '') + (z.freeFit[s].dropped.length ? `; ${z.freeFit[s].dropped.join(', ')} left out` : '') + ')' : ''}`, z.freeSets[s], LIMITS.free, z.freeSetsPaste[s]]), ['Detailed instructions: every standard part', z.paid, LIMITS.paid], [`Detailed instructions: every part set (this file and every set pack)${z.paidAll > LIMITS.paid ? '; over the cap it is a warning only' : ''}`, z.paidAll, LIMITS.paid]];
    const table = (ja ? '| 指示 | 大きさ | 上限 | 貼り付けの長さ | 上限 |\n|---|---:|---:|---:|---:|\n' : '| Pack | Size | Cap | Paste length | Cap |\n|---|---:|---:|---:|---:|\n')
      + rows.map(([w, kb, cap, paste]) => `| ${w} | ${f1(kb)} | ${cap} KB | ${paste === undefined ? '—' : n0(paste)} | ${paste === undefined ? '—' : n0(LIMITS.paste)} |`).join('\n');
    const preamble = pre[lang].replace('{{SIZE_TABLE}}', table).replace('{{SETS_LIST}}', list);
    files[commonFile(lang)] = preamble + commonOf(data, lang, { sets: [], plan: 'paid' }) + '\n\n' + requestOf(data, lang) + '\n';
    for (const s of SETS) {
      files[partFile(s, lang)] = `<!-- generated by tools/make-llm-guide.mjs (part set ${s}, full pack; paste it after ${path.basename(commonFile(lang))}); do not edit by hand -->\n` + partOf(data, s, lang, { sets: SETS }) + '\n';
    }
  }
  Object.assign(files, skillFiles(data, opts.skillLang, localParts));
  files['kit/instruction-version.json'] = JSON.stringify({ instruction: data.version }, null, 2) + '\n';   // egatari doctor が、入れたスキルの指示の版と比べる
  files['skills/studio/SKILL.md'] = studioDocs(studioVersion(read('skills/studio/SKILL.md'), data.version));
  files['skills/studio/references/feedback.md'] = feedbackRef('ja');   // studio のスキルは日本語で書く（make の ja と同じ文）
  for (const [f, text] of Object.entries(files)) if (f !== DATA_FILE && PLACEHOLDER.test(text)) throw new Error(`unreplaced placeholder in ${f}: ${text.match(PLACEHOLDER)[0]}`);
  for (const [f, text] of Object.entries(files)) if (f !== DATA_FILE && /<!--\/?part/.test(text)) throw new Error(`a <!--part:…--> marker is left in ${f} (unbalanced in tools/llm-guide/)`);
  return { files, sizes, data, warnings, enParts: comps.filter((c) => c.en).map((c) => c.fm.name) };
}

// Deterministic ZIP (stored entries, UTF-8 names, 1980-01-01; kit/core/zip-write.mjs). No dependencies.
export function makeSkillZip(files) {
  const entries = Object.entries(files).filter(([f]) => f.startsWith(MAKE_SKILL_DIR + '/')).sort(([a], [b]) => a.localeCompare(b));
  return Buffer.from(writeZip(entries.map(([file, text]) => ['make/' + file.slice(MAKE_SKILL_DIR.length + 1), Buffer.from(text)])));
}
export function writeMakeSkillZip(out, files = generate().files) {
  fs.mkdirSync(out, { recursive: true });
  const dest = path.join(out, 'egatari-make-skill.zip');
  fs.writeFileSync(dest, makeSkillZip(files));
  return dest;
}

// 大きさの検査：[{lang, what, plan, sets, kb, max, level: 'ok'|'warn'|'fail'}]（plan・sets：どの指示か。上限を越えたときに組み直して中を見せる）
//   無料のプラン：標準すべて（束なし）は LIMITS.fail を越えれば失敗・LIMITS.warn を越えれば警告。標準＋1 つの束は LIMITS.free を越えれば知らせるだけ（over。
//   新規作成のメーターが外す候補を出す）。有料のプラン：標準＋2 つの束のどの組も LIMITS.paid まで（失敗）、すべての束（いちばん大きいとき）は越えれば知らせるだけ
export function sizeReport(sizes) {
  const out = [];
  for (const [lang, z] of Object.entries(sizes)) {
    // 標準すべては、短くも外しもせずに収まること（越えて短くしたら失敗）
    // 貼り付けの長さ（paste）も無料のプランの上限（LIMITS.paste）。標準すべてが越えれば失敗（収めるために短くしても失敗）
    const pasteOver = (n) => n !== undefined && n > LIMITS.paste;
    out.push({ lang, what: 'free standard', plan: 'free', sets: [], kb: z.free, paste: z.freePaste, max: LIMITS.fail, level: z.free > LIMITS.fail || pasteOver(z.freePaste) || z.freeStandardShort ? 'fail' : z.free > LIMITS.warn ? 'warn' : 'ok' });
    for (const [s, kb] of Object.entries(z.freeSets)) { const paste = (z.freeSetsPaste || {})[s]; out.push({ lang, what: 'free standard+' + s, plan: 'free', sets: [s], freeSet: true, short: (z.freeShort || []).includes(s), brief: ((z.freeFit || {})[s] || {}).brief || [], dropped: ((z.freeFit || {})[s] || {}).dropped || [], kb, paste, max: LIMITS.free, level: kb > LIMITS.free || pasteOver(paste) ? 'over' : 'ok' }); }
    out.push({ lang, what: 'paid standard', plan: 'paid', sets: [], kb: z.paid, max: LIMITS.paid, level: z.paid > LIMITS.paid ? 'fail' : 'ok' });
    for (const [p, kb] of Object.entries(z.paidPairs)) out.push({ lang, what: 'paid standard+' + p, plan: 'paid', sets: p.split('+'), paidPair: true, kb, max: LIMITS.paid, level: kb > LIMITS.paid ? 'fail' : 'ok' });
    out.push({ lang, what: 'paid every set', plan: 'paid', sets: 'all', worst: true, kb: z.paidAll, max: LIMITS.paid, level: z.paidAll > LIMITS.paid ? 'warn' : 'ok' });
  }
  return out;
}
// 指示の中の大きい節：見出し（# ・## ・### 。コードの囲みの中の行は見出しにしない）で分け、バイト数の大きい順に n 個
export function largestSections(text, n = 3) {
  const secs = [];
  let cur = { head: '(before the first heading)', bytes: 0 }, fence = null;
  for (const ln of String(text).split('\n')) {
    const f = ln.match(/^(`{3,}|~{3,})/);
    if (f) { if (!fence) fence = f[1]; else if (ln.startsWith(fence) && !ln.slice(fence.length).trim()) fence = null; }
    if (!fence && !f && /^#{1,3} \S/.test(ln)) { if (cur.bytes) secs.push(cur); cur = { head: ln.trim(), bytes: 0 }; }
    cur.bytes += Buffer.byteLength(ln, 'utf8') + 1;
  }
  secs.push(cur);
  return secs.sort((a, b) => b.bytes - a.bytes).slice(0, n);
}
// 上限を越えた指示の知らせ：どの指示か（プラン・言語・束）、何バイト越えたか、大きい節 3 つ
export function overMessage(r, data) {
  const text = assemble(data, { sets: r.sets, lang: r.lang, plan: r.plan, short: !!r.short });
  const bytes = Buffer.byteLength(text, 'utf8'), over = bytes - r.max * 1024;
  const top = largestSections(text).map((x) => `${x.head} (${x.bytes} B)`).join('; ');
  const sets = r.sets === 'all' ? 'every set' : r.sets.length ? r.sets.join('+') : '(none)';
  return `pack over the cap: plan ${r.plan}, lang ${r.lang}, part sets ${sets}: ${bytes} B, ${over} B over ${r.max} KB (${r.max * 1024} B). Largest sections: ${top}`;
}

// 1 行目の i18n の印は残し、それより後ろを比べる・書く
function current(file) { return fs.existsSync(rel(file)) ? fs.readFileSync(rel(file), 'utf8') : null; }
const bodyOf = (text) => splitStamp(text).body;
// 前の形の指示（全体版・core 版）と、今の束にない部分のファイル（前の系列の docs/llm-parts/academic.md など）：作り直すと消す（--check では古いもの）
function leftovers(files, sets) {
  const out = ['docs/authoring-with-llms.core.md', 'docs/authoring-with-llms.core.ja.md'].filter((f) => fs.existsSync(rel(f)));
  const dir = rel('docs', 'llm-parts');
  if (fs.existsSync(dir)) for (const n of fs.readdirSync(dir)) { const s = n.replace(/(\.ja)?\.md$/, ''); if (!sets.includes(s) || !/\.md$/.test(n)) out.push('docs/llm-parts/' + n); }
  for (const dir of ['skills/make', 'skills/parts', 'skills/video']) if (fs.existsSync(rel(dir))) out.push(dir);
  const walk = (dir) => {
    if (!fs.existsSync(rel(dir))) return;
    for (const e of fs.readdirSync(rel(dir), { withFileTypes: true })) {
      const f = dir + '/' + e.name;
      if (e.isDirectory()) walk(f);
      else if (!Object.hasOwn(files, f)) out.push(f);
    }
  };
  walk('plugins/egatari');
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const zi = process.argv.indexOf('--zip');
  if (zi >= 0) {
    if (!process.argv[zi + 1] || process.argv[zi + 1].startsWith('--')) throw new Error('--zip requires an output directory');
    const li = process.argv.indexOf('--lang');
    const lang = li < 0 ? 'ja' : process.argv[li + 1];
    if (!['ja', 'en'].includes(lang)) throw new Error('--lang requires ja or en');
    console.log(writeMakeSkillZip(process.argv[zi + 1], generate({ skillLang: lang }).files));
    process.exit(0);
  }
  const check = process.argv.includes('--check');
  const { files, sizes, warnings, data } = generate();
  for (const w of warnings) console.warn('warning: ' + w);
  let stale = 0;
  fs.mkdirSync(rel('docs', 'llm-parts'), { recursive: true });
  for (const [file, text] of Object.entries(files)) {
    const now = current(file);
    const kept = now ? splitStamp(now).stamp : null;
    const next = (kept ? `<!-- i18n: pair=${kept.pair} sha256=${kept.hash} -->\n` : '') + text;
    if (check) {
      if (now === null || bodyOf(now).replace(/\r\n/g, '\n') !== text) { stale++; console.error(`stale: ${file} (run: node tools/make-llm-guide.mjs)`); }
      else console.log(`ok ${file} (${KB(text).toFixed(1)} KB)`);
    } else if (now !== next) {
      fs.mkdirSync(path.dirname(rel(file)), { recursive: true });
      fs.writeFileSync(rel(file), next);
      console.log(`wrote ${file} (${KB(text).toFixed(1)} KB)`);
    } else console.log(`unchanged ${file}`);
  }
  for (const f of leftovers(files, data.sets)) {
    if (check) { stale++; console.error(`stale: ${f} should not exist (run: node tools/make-llm-guide.mjs)`); }
    else { fs.rmSync(rel(f), { recursive: true, force: true }); console.log(`removed ${f}`); }
  }
  let fail = 0;
  // 有料のプランの 2 つの束の組はどれも確かめ、越えたものは全部出す。越えていなければ、言語ごとにいちばん大きい組だけを出す
  const shownPaid = Object.fromEntries(Object.entries(sizes).map(([lang, z]) => [lang, 'paid standard+' + largestPair(z.paidPairs)[0]]));
  for (const r of sizeReport(sizes)) {
    const line = `size ${r.lang} ${r.what}: ${r.kb.toFixed(1)} KB${r.paste !== undefined ? `, paste length ${r.paste} (cap ${LIMITS.paste})` : ''}${r.paidPair ? ` (largest pair; cap ${r.max} KB)` : r.worst ? ` (every set at once on the paid plan; cap ${r.max} KB, a warning only, never a failure)` : r.freeSet ? ` (fitted to ${r.max} KB and ${LIMITS.paste} paste length as New… and kit/llm-pack.mjs copy it${r.short ? ': the core four shortened too' : ''}${r.brief.length ? `; ${r.brief.join(', ')} shortened to one line` : ''}${r.dropped.length ? `; left out ${r.dropped.join(', ')}` : ''})` : ''}`;
    if (r.paidPair && r.level !== 'fail' && r.what !== shownPaid[r.lang]) continue;
    if (r.level === 'fail') { fail++; console.error(`${line} — over the limit (${r.max} KB${r.paste !== undefined ? `, paste length ${LIMITS.paste}` : ''})`); console.error('  ' + overMessage(r, data)); }
    else if (r.level === 'warn' && r.worst) { console.warn(`warning: ${line} — over ${r.max} KB`); console.warn('  ' + overMessage(r, data)); }
    else if (r.level === 'warn') console.warn(`warning: ${line} — over the ${LIMITS.warn} KB target`);
    else if (r.level === 'over') console.log(`${line} — over ${r.max} KB or ${LIMITS.paste} paste length`);
    else console.log(line);
  }
  if (check && (stale || fail)) process.exit(1);
  if (!check && fail) process.exit(1);
  if (!check) console.log('after comparing the English and Japanese files: npm run i18n -- --stamp docs/authoring-with-llms.ja.md ' + data.sets.map((s) => partFile(s, 'ja')).join(' '));
}
