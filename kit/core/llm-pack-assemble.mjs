// AI への指示（kit/core/llm-pack.mjs）の組み立ての本体。材料（kit/core/llm-pack-data.mjs の PACK と同じ形）を引数で受け取る。
// tools/make-llm-guide.mjs は作りたての材料で、kit/core/llm-pack.mjs は書き出した材料で同じ関数を使う。Node にもブラウザにも依存しない
//   材料：{sets: [束の名前…], en|ja: {common, request?, sets: {束: 文章}, components: {タグ: {set, row, entry, sup?, ext?: {束: 文章}}}, tableHead, supNote, briefNote, extHead}}
//   部品の段と束（パーツライブラリ 2.0 の manifest の tier・set。handoff/parts-tiers-2026-10-27.md §1）：
//     set が 'standard' の部品（標準）は共通の本体にいつも入る。束の名前の部品（専門）は、その束を選んだときだけ束の指示に入る。
//     特殊（extra）の部品は材料に入らない（指示には入れない。make スキルが README への道だけを持つ）
//   common・束の文章の {{CATALOG}} にその場所の部品の一覧と説明、{{EXTENSIONS}} にほかの部品のその束向けの節が入る
//   exclude：使わせない部品（新規作成で印を外したパーツ）。一覧・説明・拡張の節から除き、
//     <!--part:m-x[,m-y]--> … <!--/part--> で囲んだ文（見本のスライドとその口述原稿、部品の名前を出す文）は、その部品が exclude にあれば丸ごと除く
//   {{PURPOSES}}：言いたいこと → パーツ → ステップの表を、組み立てのときに作る（材料の purposes・parts・partsSrc。入っている束・exclude・外した札 off に合わせる）
//   plan：お使いの AI のプラン。'free'（既定）では、標準の部品のうち中核の 4 つ（FREE_CORE）だけを詳しく書き、ほかの標準の部品は一覧の 1 行だけにする
//     （標準すべてが無料のプランの上限に収まるように。backlog #125）。'paid' はどの部品も詳しく書く。専門の部品はどちらのプランでも詳しく書く
//   short：無料のプランで、中核の 4 つも一覧の 1 行だけにする（束を足して上限を越えたとき、新規作成が外す候補より先に使う。kit/core/new-deck.mjs の fitPlan）
//   full：無料のプランで詳しく書く標準の部品（既定は中核の 4 つ。short なら []）。渡せば short より先に読む。授業・研修のときは freeFull が m-predict も足す（handoff #108）
//   named：順位で組む指示（新規作成 ④。handoff #43）。配列なら、exclude にない部品はどれも詳しく書き（プランで paidOnly を除かず、一覧の 1 行だけにしない）、
//     named の部品は言いたいことの表に名前だけ載せる（説明・一覧の行はない。表の下の 1 文が「使わない」と言う）。rankedPack が順位から決める
import { purposesTable } from './purposes.mjs';

// 指示の大きさの上限（KB = 1024 バイト。生成した指示で、頼みたいことは記入欄のまま。写す文に入る内容・場面の節は数えない）。
//   free：無料のプラン。目安は Gemini の無料アカウント・教育用アカウント（32K トークン）。Gemini の count_tokens で測ると
//         1,000 トークン ≈ 3.2 KB なので、45 KB ≈ 14K トークン。32K の窓に、ふつうの返事（4K トークン ほど）と
//         修正のやりとり 2 回分（1.5K トークン ほど ずつ）を残せる（owner 決定、2026-11-03、backlog #169）。
//         標準の部品すべて（束なし）が収まること（越えたら npm run gen が止まる）。束を足して越えたら、新規作成のメーターが外す候補を出す（kit/core/new-deck.mjs）
//   paid：有料のプラン。PAID_PACK_KB まで
export const PAID_PACK_KB = 150;   // 有料のプランの上限（仮の値。変えるならここだけ）
export const FREE_PACK_KB = 45;
export const PACK_CAP_KB = Object.freeze({ free: FREE_PACK_KB, paid: PAID_PACK_KB });
// 無料のプランのもう 1 つの上限：貼り付けの長さ（UTF-16 の単位の数＋改行の数）。Gemini の貼り付けの上限（owner の試し、2026-11-05：LF の文で
// UTF-16 の 32,173 単位あたり、CRLF に数えて 32,682 で切れる）。CRLF で貼るブラウザがあるので改行は 2 つに数える（CRLF counts 2）。無料のプランは
// ファイルで渡せないので、頼みたいことを書き足す分を残して 31,000（2026-11-06 決定）。英語は 1 文字 ≈ 1 バイトなので 45 KB より先にこちらに届く。
// 無料のプランの目安は min(45 KB（バイト）, 31,000（貼り付けの長さ）)：fitSize がこの 2 つを 1 つの物差しにする
export const FREE_PASTE_UNITS = 31000;
// 貼り付けの長さ：UTF-16 の単位の数＋改行（LF）の数
export function pasteUnits(text) {
  const s = String(text);
  let lf = 0;
  for (let i = s.indexOf('\n'); i >= 0; i = s.indexOf('\n', i + 1)) lf++;
  return s.length + lf;
}
const utf8Bytes = (s) => new TextEncoder().encode(String(s)).length;
// 目安に収める物差し（fitPlan・fitPack の sizeOf に渡す。バイトに換算した大きさ）：有料のプランは UTF-8 のバイト数。無料のプランは、バイト数と、
// 貼り付けの長さを 45 KB : 31,000 の比でバイトに換算したものの大きいほう。fitSize(text, 'free') <= FREE_PACK_KB * 1024 なら、両方の上限の中
export function fitSize(text, plan = 'free') {
  const bytes = utf8Bytes(text);
  if (planName(plan) === 'paid') return bytes;
  return Math.max(bytes, pasteUnits(text) * FREE_PACK_KB * 1024 / FREE_PASTE_UNITS);
}

// 標準の部品の段の名前（材料の部品の set）
export const STANDARD = 'standard';
export const PLANS = Object.freeze(['free', 'paid']);
// 中核の 4 つ：無料のプランでも詳しく書く標準の部品（作者の決定 2026-10-21・2026-11-26：棒グラフ・流れ図・比べる表と、共通の部品の目次。handoff #108）
export const FREE_CORE = Object.freeze(['m-bars', 'm-compare', 'm-flow', 'm-menu']);
export const planName = (plan) => (plan === 'paid' ? 'paid' : 'free');
// 授業のときだけ詳しく書く標準の部品（handoff #108、作者の決定 2026-11-26）：予想と答え（m-predict）。SCORM の確認問題に使うので、説明は今の詳しさのまま。
// 新規作成の ① が授業・研修（category 'teaching'）か、④ の伝えたいこと「予想してから確かめる」（'predict'）に印があるとき。ほかは一覧の 1 行だけ
export const TEACHING_FULL = Object.freeze(['m-predict']);
export const PREDICT_PURPOSE = 'predict';
export const teachingFull = ({ category = null, purposes = [] } = {}) => category === 'teaching' || (Array.isArray(purposes) && purposes.includes(PREDICT_PURPOSE));
// 無料のプランで詳しく書く標準の部品（briefParts・packOptsOf の full に渡す）：中核の 4 つと、teachingFull なら TEACHING_FULL。short のときは渡さない（中核の 4 つと同じに短くする）
export const freeFull = (choice = {}) => [...new Set([...FREE_CORE, ...(teachingFull(choice) ? TEACHING_FULL : [])])].sort();
// 一覧の 1 行だけにする部品（無料のプランの、中核の 4 つ以外の標準の部品。short なら中核の 4 つも）
export function briefParts(data, plan = 'free', short = false, full = null) {
  if (planName(plan) === 'paid') return [];
  const keep = Array.isArray(full) ? full : short ? [] : FREE_CORE;
  return Object.keys(data.en.components).sort().filter((t) => data.en.components[t].set === STANDARD && !data.en.components[t].paidOnly && !keep.includes(t));
}
export function normalizeSets(sets, data) {
  if (sets === undefined || sets === null) return [];
  if (sets === 'all') return [...data.sets];
  const list = typeof sets === 'string' ? sets.split(',') : [...sets];
  const want = new Set(list.map((s) => String(s).trim()).filter(Boolean));
  for (const s of want) if (!data.sets.includes(s)) throw new Error(`llm-pack: unknown part set "${s}" (known: ${data.sets.join(', ')})`);
  return data.sets.filter((s) => want.has(s));   // 重ねて渡しても 1 回、順は決まった順
}

export const langOf = (data, lang) => data[lang === 'ja' ? 'ja' : 'en'];
const tidy = (s) => s.replace(/\n{3,}/g, '\n\n').trim();
// 部品に結び付いた文：exclude の部品があれば除き、なければ印だけを外す
// 有料のプランだけの文（<!--paid-->…<!--/paid-->）：無料のプランでは除き、有料のプランでは印だけを外す（無料のプランの貼り付けの長さに入らない行。handoff #85）
// 無料のプランだけの文（<!--free-->…<!--/free-->）：その逆。有料の文の短い形を無料の束に入れる（R-style、handoff #170）
export const planSpans = (text, plan) => text
  .replace(/<!--paid-->([\s\S]*?)<!--\/paid-->/g, (_, inner) => (planName(plan) === 'paid' ? inner : ''))
  .replace(/<!--free-->([\s\S]*?)<!--\/free-->/g, (_, inner) => (planName(plan) === 'paid' ? '' : inner));
export const partSpans = (text, exclude = []) => text.replace(/<!--part:([a-z0-9,-]+)-->([\s\S]*?)<!--\/part-->/g, (_, tags, inner) => (tags.split(',').some((t) => exclude.includes(t)) ? '' : inner));

// gone：組み立てに入らない部品（説明の中でその名前を出す所を除く。<!--part:…--> は make-llm-guide の markRefs が付ける）。
// brief：一覧の 1 行だけの部品（説明の節を出さない）
// free：無料のプラン。部品に無料のプランの説明（free。tools/make-llm-guide.mjs の FREE_EDITS）があればそれを使う
// freeRows：無料のプランの一覧の行（freeRow：「データの形」の欄から、step・at・tone を 3 つとも受け付ける項目からその 3 つを外し、印 † を付けた行。handoff #95）を使う
// fieldsNote：一覧の上に、その印の 1 行（材料の fieldsNote）を書く（共通の本体の一覧だけ。束の一覧は §3 の決まりに従う）
function catalog(D, names, gone = [], brief = [], { free = false, freeRows = false, fieldsNote = false } = {}) {
  if (!names.length) return '';
  const rows = names.map((n) => partSpans((freeRows && D.components[n].freeRow) || D.components[n].row, gone)).join('\n');
  const full = names.filter((n) => !brief.includes(n));
  const sup = full.some((n) => D.components[n].sup);
  const short = names.length > full.length;
  return (fieldsNote && D.fieldsNote ? D.fieldsNote + '\n\n' : '') + D.tableHead + '\n' + rows + '\n\n' + (short ? D.briefNote + '\n\n' : '') + (sup ? D.supNote + '\n\n' : '') + full.map((n) => partSpans((free && D.components[n].free) || D.components[n].entry, gone)).join('\n\n');
}
function extensions(D, set, exclude = [], gone = exclude) {
  return Object.keys(D.components).sort().filter((n) => !exclude.includes(n) && D.components[n].ext && D.components[n].ext[set])
    .map((n) => D.extHead.replace('{name}', n) + '\n\n' + partSpans(D.components[n].ext[set], gone)).join('\n\n');
}
// 組み立てに入らない部品：exclude と、標準でも入っている束（sets）の部品でもないもの
export function goneParts(data, lang, exclude, sets) {
  const D = langOf(data, lang);
  const ss = new Set(sets);
  return Object.keys(D.components).filter((n) => exclude.includes(n) || !(D.components[n].set === STANDARD || ss.has(D.components[n].set)));
}
export const membersOf = (D, set) => Object.keys(D.components).sort().filter((n) => D.components[n].set === set);

// 共通の本体（標準の部品の一覧と説明・言いたいことの表）。sets：入っている束（表が指す部品を決める。既定 [] は標準だけ。null ならすべて）。off：外した札
// 有料のプランの指示にだけ入る部品（材料の paidOnly：受け皿のない束のパーツ。tools/make-llm-guide.mjs の hasReceiver）
export const paidOnlyParts = (data) => Object.keys(data.en.components).sort().filter((t) => data.en.components[t].paidOnly);
export function commonOf(data, lang, { exclude: exclude0 = [], sets = [], off = [], plan = 'free', short = false, full = null, named = null } = {}) {
  const D = langOf(data, lang);
  const ranked = Array.isArray(named);
  const exclude = planName(plan) === 'free' && !ranked ? [...new Set([...exclude0, ...paidOnlyParts(data)])] : exclude0;
  const ss = sets === null ? [...data.sets] : normalizeSets(sets, data);
  const gone = goneParts(data, lang, exclude, ss);
  const table = () => (data.purposes ? purposesTable(data.purposes, data.parts || [], lang, data.partsSrc || '', { exclude, sets: ss, off, ...(ranked ? { named } : {}) }) : '');
  return tidy(partSpans(planSpans(D.common, plan), exclude).replace('{{PURPOSES}}', table)
    .replace('{{CATALOG}}', () => { const free = planName(plan) === 'free'; const cat = catalog(D, membersOf(D, STANDARD).filter((n) => !exclude.includes(n)), gone, ranked ? [] : briefParts(data, plan, short, full), { free, freeRows: free, fieldsNote: free });
      // 標準のパーツがすべて外れても、束の一覧（freeRow）のために 1 行は書く
      return cat || (free && ss.length && D.fieldsNote ? D.fieldsNote : ''); }));
}
// 1 つの束の指示。sets：一緒に入る束（説明の中の名前を残す部品を決める。既定はこの束だけ）。
// plan：既定は 'paid'（docs/llm-parts の全体の指示）。'free' では束の見本（<!--paid-->）を除き、一覧は無料のプランの行（freeRow）にする（handoff #95）
// brief：一覧の 1 行だけにするこの束の専門のパーツ（無料のプランで目安に収める段。fitPlan の SET_BRIEF_ORDER、handoff #170）
export function partOf(data, name, lang, { exclude = [], sets = [name], plan = 'paid', brief = [] } = {}) {
  const D = langOf(data, lang);
  if (!D.sets[name]) throw new Error(`llm-pack: unknown part set "${name}"`);
  const gone = goneParts(data, lang, exclude, [...new Set([name, ...sets])]);
  return tidy(partSpans(planSpans(D.sets[name], plan), exclude).replace('{{CATALOG}}', () => catalog(D, membersOf(D, name).filter((n) => !exclude.includes(n)), gone, brief, { freeRows: planName(plan) === 'free' })).replace('{{EXTENSIONS}}', () => extensions(D, name, exclude, gone)));
}

// 利用者が埋める「頼みたいこと」（記入欄の付いた頼み方。新しく作る／渡した資料と話し合いの内容で）。いちばん最後に付く
export const requestOf = (data, lang) => tidy(langOf(data, lang).request || '');

// sets：選んだ束（'a,b'・配列・'all'）。plan：'free'（既定）| 'paid'（詳しさだけが変わる）
// briefSet：一覧の 1 行だけにする専門のパーツ（無料のプランだけ。fitPlan の束の専門のパーツを縮める段）
export function packParts(data, { sets = [], lang = 'en', exclude = [], off = [], plan = 'free', short = false, full = null, named = null, briefSet = [] } = {}) {
  const ss = normalizeSets(sets, data);
  const brief = planName(plan) === 'free' ? briefSet : [];
  return [commonOf(data, lang, { exclude, sets: ss, off, plan, short, full, named }), ...ss.map((s) => partOf(data, s, lang, { exclude, sets: ss, plan: planName(plan), brief }))];
}
export function assemble(data, { sets = [], lang = 'en', exclude = [], off = [], plan = 'free', short = false, full = null, named = null, briefSet = [] } = {}) {
  const parts = [...packParts(data, { sets, lang, exclude, off, plan, short, full, named, briefSet }), requestOf(data, lang)].filter(Boolean);
  return parts.join('\n\n') + '\n';
}

// 選んだパーツ（タグ）だけの組み立ての引数 {sets, exclude, plan, short?}：選んだ専門のパーツの束を入れ、選ばないパーツは除く（新規作成と同じ。
// kit/core/llm-pack.mjs の partsPackOpts はこの指示の材料で）
export function packOptsOf(data, tags, plan = 'free', { short = false, full = null, brief = [] } = {}) {
  const want = new Set(tags || []), all = Object.keys(data.en.components);
  const on = all.filter((t) => want.has(t));
  return {
    sets: data.sets.filter((s) => on.some((t) => data.en.components[t].set === s)),
    exclude: all.filter((t) => !want.has(t)).sort(),
    plan: planName(plan),
    ...(short && planName(plan) === 'free' ? { short: true } : {}),
    ...(Array.isArray(full) && planName(plan) === 'free' ? { full: [...new Set(full)].sort() } : {}),
    ...(brief.length && planName(plan) === 'free' ? { briefSet: [...new Set(brief)].filter((t) => want.has(t)).sort() } : {}),
  };
}

// ---------------------------------------------------------------- 順位で組む指示（新規作成 ④。handoff #43、作者の決定 2026-11-19）
// order：パーツの順位（kit/core/new-deck.mjs の rankParts）。上から k 個を詳しく書き、残りは言いたいことの表に名前だけ。軽量（free）も詳細（paid）も同じ仕組みで、
// 違うのは上限だけ（capBytes。fitSize で測る：軽量は 45 KB と貼り付けの長さ 31,000 の小さいほう、詳細は 150 KB）。k は上限に収まるいちばん大きい数
// （説明を足すほど指示は長くなるので、二分探索）。材料にない部品（特殊・ローカル）は順位から除く。
//   rankedOpts(data, described, named, plan) → {sets, exclude, plan, named}（assemble・packWithRequest に渡す）
//   rankedPack(data, order, plan, {textOf, capBytes}) → {described, named, text, size, over}。textOf(opts) は組んだ指示（頼みたいことも入れる）
export function rankedOpts(data, described, named, plan = 'free') {
  const { sets, exclude } = packOptsOf(data, described, plan);
  return { sets, exclude, plan: planName(plan), named: named.filter((t) => data.en.components[t]) };
}
export function rankedPack(data, order, plan, { textOf, capBytes }) {
  const tags = [...new Set(order)].filter((t) => data.en.components[t]);
  const build = (k) => { const text = textOf(rankedOpts(data, tags.slice(0, k), tags.slice(k), plan)); return { k, text, size: fitSize(text, plan) }; };
  let best = build(0);
  if (best.size <= capBytes) {
    let lo = 0, hi = tags.length;
    const all = build(hi);
    if (all.size <= capBytes) best = all;
    else {
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; const r = build(mid); if (r.size <= capBytes) { lo = mid; best = r; } else hi = mid; }
    }
  }
  return { described: tags.slice(0, best.k), named: tags.slice(best.k), text: best.text, size: best.size, over: best.size > capBytes };
}

// ---------------------------------------------------------------- 無料のプランの目安に収める（backlog #125）。編集アプリ・コマンド・npm run gen が同じ関数を使う
// 外す候補：sizeOf(tags) は選んだパーツで組んだ指示のバイト数。keep は候補にしない（fitPlan では標準のパーツ）。
// 1 つずつ外したときに減る大きさの大きい順に、越えた分に届くまで（届かなければ候補の全部）
export function trimCandidates(ticked, { sizeOf, capBytes, keep = new Set() }) {
  const all = sizeOf(ticked), over = all - capBytes;
  if (over <= 0) return [];
  const gain = ticked.filter((t) => !keep.has(t)).map((t) => [t, all - sizeOf(ticked.filter((x) => x !== t))]).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const out = [];
  let sum = 0;
  for (const [t, g] of gain) { if (sum >= over) break; out.push(t); sum += g; }
  return out;
}

// 目安に収める（backlog #125）：無料のプランで目安を越えたら、まず中核の 4 つ（棒グラフ・比べる表・流れ図・目次）の説明も短くする（short）。
// それでも越えるなら、束が 1 つのときは中核の 4 つのほかの標準のパーツを、その束の外す順（dropOrderOf。ふつうは SINGLE_SET_DROP_ORDER）に（選んだ束のパーツは外さない）、
// 束が 2 つ以上のときは印の付いた専門のパーツだけ（外したときに減る大きさの大きい順。標準のパーツは候補にしない）。
// sizeOf(tags, short) は選んだパーツで組んだ指示のバイト数。keep：ほかに候補にしないパーツ（サンプルから引き継いだパーツ。backlog #130。束が 1 つのときも外さない）。→ {short, candidates}
// 束が 1 つの無料のプランでは、標準のパーツを外す前に、その束の専門のパーツの説明を一覧の 1 行に縮める（brief。SET_BRIEF_ORDER の順に、収まったところで止める。
// どのパーツも名前と形は残る。handoff #170、規格化の案 2026-12-11）。sizeOf(tags, short, brief) の brief は 1 行にする専門のパーツ。→ {short, brief, candidates}
export function fitPlan(data, ticked, plan, { sizeOf, capBytes, keep: also = [] }) {
  const short = planName(plan) === 'free' && sizeOf(ticked, false, []) > capBytes;
  const sets = new Set(ticked.filter((t) => data.en.components[t] && data.en.components[t].set !== STANDARD).map((t) => data.en.components[t].set));
  if (planName(plan) === 'free' && sets.size === 1) {
    const set = [...sets][0];
    const brief = briefCandidates(ticked, { sizeOf: (b) => sizeOf(ticked, short, b), capBytes, keep: also, order: briefOrderOf(set) });
    return { short, brief, candidates: singleSetCandidates(ticked, { sizeOf: (tags) => sizeOf(tags, short, brief), capBytes, keep: also, order: dropOrderOf(set) }) };
  }
  const keep = new Set(ticked.filter((t) => !data.en.components[t] || data.en.components[t].set === STANDARD || also.includes(t)));
  return { short, brief: [], candidates: trimCandidates(ticked, { sizeOf: (tags) => sizeOf(tags, short, []), capBytes, keep }) };
}

// 束ごとの、専門のパーツの説明を一覧の 1 行に縮める順（使われにくいものから。ここにない束・パーツは縮めない）。
// 規格化の表（2026-12-11）：毎晩の評価の最初の生成 12,895 本で、そのパーツを使ったスライドの数の少ない順。同じ数なら説明の長い順（縮めて減る量が多い）。
// 数は評価の題材の数を映していて、利用者の使い方ではない（0 は題材がまだないだけ）。題材が増えたら数え直す。
// パーツが 1 つだけの束（algo の m-network・english の m-syntax）は、縮めるとその束を選んだ意味が薄れるので載せない
export const SET_BRIEF_ORDER = Object.freeze({
  tools: Object.freeze(['m-fieldmap', 'm-focus', 'm-order', 'm-numeric', 'm-scroll', 'm-timer', 'm-checklist', 'm-callout', 'm-chat', 'm-chat-choice']),
  math: Object.freeze(['m-construct', 'm-numberline', 'm-hissan', 'm-tape', 'm-sweep']),
  stats: Object.freeze(['m-seq', 'm-heatmap', 'm-boxplot', 'm-hist']),
  data: Object.freeze(['m-mapping', 'm-sampling', 'm-balance', 'm-ci', 'm-folds', 'm-code']),
  ml: Object.freeze(['m-contour', 'm-classify2d', 'm-nnet']),
  maps: Object.freeze(['m-map-world', 'm-map-japan']),
  kokugo: Object.freeze(['m-gendai', 'm-kobun', 'm-kanbun']),
  music: Object.freeze(['m-score', 'm-keyboard']),
  business: Object.freeze(['m-diverge', 'm-market']),
  science: Object.freeze(['m-orbit', 'm-particles']),
});
export const briefOrderOf = (set) => (Object.prototype.hasOwnProperty.call(SET_BRIEF_ORDER, set) ? SET_BRIEF_ORDER[set] : []);
function briefCandidates(ticked, { sizeOf, capBytes, keep = [], order = [] }) {
  const out = [];
  if (sizeOf(out) <= capBytes) return out;
  for (const t of order) {
    if (!ticked.includes(t) || keep.includes(t)) continue;
    out.push(t);
    if (sizeOf(out) <= capBytes) break;
  }
  return out;
}

// 束を 1 つだけ選んだ無料のプランの指示で、中核の 4 つを短くしても越えるときに外す標準のパーツと、その順（maintainers の決定、2026-11-06）。
// 選んだ束のパーツと中核の 4 つ（FREE_CORE。この並びの m-menu・m-compare は飛ばす）は外さない。この順に 1 つずつ外し、収まったところで止める。
// m-predict（TEACHING_FULL）は並びにない：中核だったころと同じに外さない（handoff #108 で中核を出た。外すかどうかは決めていない）
// 図表（m-pie・m-scatter・m-curves）を最後にするのは、教科の束（stats・data・math・maps・science）が図表に頼るから（stats では m-scatter と m-curves が
// m-hist の隣で使われる）。m-kpi はビジネスの札なので早めに、m-cards は何にでも使う形なので図表のすぐ前に。
// maintainers の順の 1 番目「選んでいない束のパーツを先に外す」は、今は起きない（新規作成もコマンドも、指示に入る専門のパーツはどれも選んだ束のもの）
// ので書かない。束を 2 つ以上選んだときは今までどおり（trimCandidates：専門のパーツだけを、減る大きさの大きい順に）
export const SINGLE_SET_DROP_ORDER = Object.freeze(['m-fishbone', 'm-quad', 'm-cycle', 'm-venn', 'm-tree', 'm-timeline', 'm-menu', 'm-kpi', 'm-compare', 'm-cards', 'm-pie', 'm-scatter', 'm-curves']);
// 束ごとの外す順（handoff #106、規格化の判断 2026-11-30）：ここにない束は SINGLE_SET_DROP_ORDER。
// math：樹形図（m-tree、確率・場合の数）と円グラフ（m-pie、割合・データの活用）は授業で効くので残し、数学で使う場面のほぼない
// m-timeline と m-kpi を先に外す（m-construct を足した英語の無料の指示で、足りない約 800 単位をこの 2 つの 868 で作る）
export const SET_DROP_ORDER = Object.freeze({
  math: Object.freeze(['m-fishbone', 'm-quad', 'm-cycle', 'm-venn', 'm-timeline', 'm-kpi', 'm-tree', 'm-menu', 'm-compare', 'm-cards', 'm-pie', 'm-scatter', 'm-curves']),
});
export const dropOrderOf = (set) => (Object.prototype.hasOwnProperty.call(SET_DROP_ORDER, set) ? SET_DROP_ORDER[set] : SINGLE_SET_DROP_ORDER);
function singleSetCandidates(ticked, { sizeOf, capBytes, keep = [], order = SINGLE_SET_DROP_ORDER }) {
  const out = [];
  if (sizeOf(ticked) <= capBytes) return out;
  for (const t of order) {
    if (FREE_CORE.includes(t) || !ticked.includes(t) || keep.includes(t)) continue;
    out.push(t);
    if (sizeOf(ticked.filter((x) => !out.includes(x))) <= capBytes) break;
  }
  return out;
}

// 目安に収めた後の選び方（コマンドの kit/llm-pack.mjs と npm run gen の大きさの表が使う。編集アプリで［候補を外す］を押した後と同じ）：fitPlan の候補を外し、
// 外した後でもう一度 fitPlan で short を決める（外して収まれば、中核の 4 つの説明は詳しいまま）。
// → {tags: 残るパーツ, short, dropped: 外したパーツ, bytes, over: まだ目安を越えるか}
export function fitPack(data, ticked, plan, { sizeOf, capBytes, keep = [] }) {
  const first = fitPlan(data, ticked, plan, { sizeOf, capBytes, keep });
  const tags = ticked.filter((t) => !first.candidates.includes(t));
  const { short, brief } = first.candidates.length ? fitPlan(data, tags, plan, { sizeOf, capBytes, keep }) : first;
  const bytes = sizeOf(tags, short, brief);
  return { tags, short, brief, dropped: first.candidates, bytes, over: bytes > capBytes };
}
