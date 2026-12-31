// 品質チェック（kit/check.mjs）の指摘の言葉（日本語・英語）。どの指摘も「何が違うか」と「どう直すか」を言い、規格があればその名前
// （docs/authoring-with-llms.md の R-…）を添える。どこか（スライドの番号・id・見出し、ステップ）は check.mjs が前に付ける
//   MESSAGES[code] = {rule?, ja(a), en(a)}    a はその知らせの値。rule は規格の名前の文字列か、a から決める関数（ruleOf）
//   where(lang, {n, id, title, step})         「スライド 3「見出し」（s-k3f9q2）、ステップ 2」 / "Slide 3 “Heading” (s-k3f9q2), step 2"
import { CLIP_ATTR } from './core/layout-scan.mjs';
import { plural } from './core/plural.mjs';
import { catalogueMessage } from './core/parts2.mjs';
import { LEGACY_PARTS_MESSAGES } from './core/legacy-parts.mjs';
import { CAST_MESSAGES } from './core/cast.mjs';
import { DEFAULT_METRICS, limitsOf, metricsWarningJa } from './core/theme-metrics.mjs';
import { bodyWarningJa } from './core/theme-body-style.mjs';
import { quoteJa } from './core/quote-ja.mjs';
import { PREDICT_COUNT_STEP } from './core/predict-steps.mjs';
import { ARTICLE_MESSAGES, articleMessage } from './core/article-messages.mjs';

// 値にないときの既定（テーマの寸法の既定。kit/core/theme-metrics.mjs）：結論の行の上端・1 行の高さ・横の右の限り
const DEF_CONCL_TOP = DEFAULT_METRICS.concl.top, DEF_LINE = DEFAULT_METRICS.body.line, DEF_RIGHT = limitsOf(DEFAULT_METRICS).right;

// 同じスライドのほかの箇所の数（n は箇所の数。1 つなら何も足さない）
const moreJa = (a) => (a.n > 1 ? ` ほか ${a.n - 1} か所` : '');
const moreEn = (a) => (a.n > 1 ? ` and ${a.n - 1} more` : '');
// 表紙と章の扉に置ける子要素（kit/layouts.css の .cover・.sec。docs/reference.md「Sections and classes」）。textOffSlide・textOverlap が添える
const PLACE_JA = {
  cover: '。表紙に置けるのは .venue（会場）・h1（題名）・.au（著者・所属）で、ロゴはテーマが入れる。副題は h1 の 2 行目（<br> のあと）か .venue に書く。ほかの字を追加するなら、deck.html の <style> で position:absolute と top を決めて空いた場所に置く',
  sec: '。章の扉に置けるのは h1（章の名前）と .lead（一言）。ほかの字を追加するなら、deck.html の <style> で position:absolute と top を決めて空いた場所に置く',
};
const PLACE_EN = {
  cover: '; a cover holds .venue (venue), h1 (title) and .au (authors, affiliation), and the theme adds the logos: put a subtitle on a second line of the h1 (after <br>) or in .venue, and place any other text in free space with position:absolute and top in the <style> of deck.html',
  sec: '; a section divider holds h1 (chapter name) and .lead (one line): place any other text in free space with position:absolute and top in the <style> of deck.html',
};
// 図の形の知らせ（R-geometry）の座標：スライドの座標（px）
const geoPt = (p) => (Array.isArray(p) ? `${p[0]}, ${p[1]}` : '');
const geoSeg = (q) => (Array.isArray(q) ? `${q[0]}, ${q[1]} → ${q[2]}, ${q[3]}` : '');
const geoRect = (q) => (Array.isArray(q) ? `${q[0]}, ${q[1]} – ${q[2]}, ${q[3]}` : '');
// 原稿のデータにある id か（@ で始まる id はパーツの中の箱・端）
const geoOwn = (id) => !!id && !String(id).startsWith('@');
const geoSides = (px, lang) => {
  const name = lang === 'en' ? { left: 'left', right: 'right', top: 'top', bottom: 'bottom' } : { left: '左', right: '右', top: '上', bottom: '下' };
  const xs = Object.keys(name).filter((k) => px && px[k] > 0).map((k) => `${name[k]} ${px[k]}px`);
  return xs.join(lang === 'en' ? ', ' : '・');
};
// 図の端で欠ける辺（geoClippedStroke）：「右端で 2px」・"right edge by 2px"
const geoEdges = (px, lang) => {
  const name = lang === 'en' ? { left: 'left', right: 'right', top: 'top', bottom: 'bottom' } : { left: '左', right: '右', top: '上', bottom: '下' };
  const xs = Object.keys(name).filter((k) => px && px[k] > 0).map((k) => (lang === 'en' ? `${name[k]} edge by ${px[k]}px` : `${name[k]}端で ${px[k]}px`));
  return xs.join(lang === 'en' ? ', ' : '・');
};
// id のない形（rect#3）：スライドの中で何番目のその種類の要素か
const geoNth = (id, lang) => {
  const m = /^([a-z]+)#(\d+)$/.exec(String(id || ''));
  if (!m) return '';
  return lang === 'en' ? ` (the ${m[2]}${['th', 'st', 'nd', 'rd'][(m[2] % 100 > 10 && m[2] % 100 < 14) || m[2] % 10 > 3 ? 0 : m[2] % 10]} <${m[1]}> on the slide)` : `（スライドの中の ${m[2]} つ目の <${m[1]}>）`;
};
const WHERE_JA = { slides: 'スライド', narration: '台本', article: '本' }, WHERE_EN = { slides: 'slides', narration: 'script', article: 'book' };
const mibOf = (n) => (n / 1048576).toFixed(1) + ' MiB';
// 画像の埋め込み情報の種類（kit/core/image-meta.mjs の imageMetadataFound の順）
const META_KIND = {
  gps: { ja: 'GPS の位置', en: 'GPS location' }, exif: { ja: 'Exif', en: 'Exif' }, xmp: { ja: 'XMP', en: 'XMP' }, iptc: { ja: 'IPTC', en: 'IPTC' },
  text: { ja: '注記', en: 'text notes' }, metadata: { ja: 'SVG の metadata', en: 'SVG metadata' }, tool: { ja: '作図ツールの書き込み', en: 'drawing-tool data' },
};
const metaKinds = (l, kinds) => (kinds || []).map((k) => META_KIND[k]?.[l] || k).join(l === 'ja' ? '・' : ', ');
// 添付（§3.8）の型と条件の言葉
const ROLE_JA = { source: '元の原稿', pdf: 'PDF', code: 'コード', data: 'データ', supplement: '補足資料' };
const ROLE_ALLOWED = {
  ja: { pdf: 'PDF', data: 'CSV・TSV・JSON・テキスト・xlsx', code: 'プログラムの原稿・テキスト・ipynb・環境の定義（requirements.txt・pyproject.toml・environment.yml など）', source: 'TeX・Markdown・テキスト（BibTeX など）・docx', supplement: 'PNG・JPEG・WebP・PDF・テキスト' },
  en: { pdf: 'PDF', data: 'CSV, TSV, JSON, text, xlsx', code: 'program source, text, ipynb, environment definitions (requirements.txt, pyproject.toml, environment.yml, …)', source: 'TeX, Markdown, text (e.g. BibTeX), docx', supplement: 'PNG, JPEG, WebP, PDF, text' },
};
const FORBID = {
  ja: { script: 'OS が実行する・スクリプトとして開く形式（.js・.bat・.ps1・.command など。JavaScript の原稿は .mjs・.cjs・.ts にする）', executable: '実行できるファイル', wasm: 'WebAssembly', 'office-legacy': '古い形式の Office（doc・xls・ppt）か RTF', 'office-macro': 'マクロを入れられる Office（docm・xlsm など）', html: 'HTML', svg: 'SVG', egatari: 'ほかの Egatari ファイル（.ega.html）', archive: 'アーカイブ・入れ物（ZIP など）' },
  en: { script: 'a file type that operating systems run or open as a script (.js, .bat, .ps1, .command, …; attach JavaScript source as .mjs, .cjs or .ts)', executable: 'an executable', wasm: 'WebAssembly', 'office-legacy': 'a legacy Office document (doc, xls, ppt) or RTF', 'office-macro': 'a macro-enabled Office document (docm, xlsm, …)', html: 'HTML', svg: 'SVG', egatari: 'another Egatari file (.ega.html)', archive: 'an archive or container (ZIP, …)' },
};
const UNSAFE = {
  ja: { javascript: 'PDF に JavaScript がある', 'auto-action': 'PDF に開いたときに動く、文書の中へ移る（GoTo）のほかの動作（OpenAction・AA）がある', action: 'PDF に、文書の中へ移る（GoTo）とリンクを開く（URI）のほかの動作がある', launch: 'PDF にほかのプログラムを起こす動作（Launch）がある', 'embedded-file': 'PDF にファイルが埋め込まれている',
    'active-content': 'PDF に動く中身（XFA・RichMedia）がある', macro: 'マクロ（vbaProject）がある', activex: 'ActiveX のコントロールがある', 'embedded-object': '埋め込んだ object（OLE など）がある',
    'external-link': '外のファイル・データへの参照（外部リンク）がある', 'external-data': '外のデータを取りにいく（接続・Web クエリ・WEBSERVICE などの関数）', dde: 'DDE を使う数式がある', 'field-code': '実行する・取りにいくフィールド（DDEAUTO・INCLUDETEXT など）がある', 'remote-template': '外のテンプレートを使う' },
  en: { javascript: 'the PDF contains JavaScript', 'auto-action': 'the PDF runs an action other than going to a place in the document (GoTo) when opened (OpenAction, AA)', action: 'the PDF has actions other than going to a place in the document (GoTo) and opening a link (URI)', launch: 'the PDF can launch programs (Launch)', 'embedded-file': 'the PDF carries embedded files',
    'active-content': 'the PDF has active content (XFA, RichMedia)', macro: 'the document contains macros (vbaProject)', activex: 'the document contains ActiveX controls', 'embedded-object': 'the document contains embedded objects (OLE, …)',
    'external-link': 'the document refers to external files or data (external links)', 'external-data': 'the document fetches external data (connections, web queries, functions such as WEBSERVICE)', dde: 'a formula uses DDE', 'field-code': 'a field code runs or fetches something (DDEAUTO, INCLUDETEXT, …)', 'remote-template': 'the document uses a remote template' },
};
const stepJa = (s) => (s === 'concl' ? '結論のステップ' : `ステップ ${s}`);
const stepEn = (s) => (s === 'concl' ? 'conclusion step' : `step ${s}`);

export function where(lang, { n, id, title, step }) {
  if (n === null || n === undefined) return lang === 'en' ? 'Whole file' : 'ファイル全体';
  const st = step === null || step === undefined ? '' : (lang === 'en' ? ', ' + stepEn(step) : '、' + stepJa(step));
  return lang === 'en'
    ? `Slide ${n}${title ? ` “${title}”` : ''}${id ? ` (${id})` : ''}${st}`
    : `スライド ${n}${title ? quoteJa(title) : ''}${id ? `（${id}）` : ''}${st}`;
}

// テーマの寸法のずれ（themeMetricsDrift）の項目：{field, declared, measured, by}。measured は数か [下, 上]（body.floor・tate.floor）
function driftList(items, lang) {
  const ja = lang === 'ja';
  return (items || []).map((x) => {
    const m = Array.isArray(x.measured) ? (ja ? `本文の下端 ${x.measured[0]}〜${x.field === 'body.floor' ? `ページ番号の上端 ${x.measured[1]}` : x.measured[1]} の間のはず` : `should lie between the body bottom ${x.measured[0]} and ${x.field === 'body.floor' ? `the page number top ${x.measured[1]}` : x.measured[1]}`)
      : x.field === '--bar-h' ? (ja ? `${x.measured}px、720 − body.floor の ${x.declared}px まで` : `${x.measured}px, at most 720 − body.floor = ${x.declared}px`)
      : (ja ? `描いた箱は ${x.measured}` : `rendered ${x.measured}`);
    const by = x.by === 'deck' ? (ja ? '、スライドの CSS' : ', the slides\' CSS') : (ja ? '、テーマの CSS' : ', theme CSS');
    return x.field === '--bar-h' ? `--bar-h ${m}${by}` : `${x.field} ${x.declared}${ja ? '：' : ': '}${m}${by}`;
  }).join(ja ? '；' : '; ');
}
function driftHow(a, lang) {
  const ja = lang === 'ja', theme = (a.items || []).some((x) => x.by !== 'deck'), deck = (a.items || []).some((x) => x.by === 'deck');
  const t = theme ? (ja ? `テーマの CSS に合う metrics を theme.json に書く（node tools/theme-metrics.mjs measure ${a.theme} が描いた箱の値を出す）か、CSS を宣言に合わせる`
    : `write metrics in theme.json that match the theme's CSS (node tools/theme-metrics.mjs measure ${a.theme} prints the rendered values), or make the CSS match the declaration`) : '';
  const d = deck ? (ja ? 'deck.html の <style> で体裁の箱（.body・.concl・見出し）を動かさない。動かすならテーマで動かし、テーマの metrics に宣言する（スライドの CSS では限りは変わらない）'
    : 'do not move the layout boxes (.body, .concl, the heading) in the <style> of deck.html; move them in a theme and declare them in its metrics (the slides\' CSS does not change the limits)') : '';
  return [t, d].filter(Boolean).join(ja ? '。' : '; ');
}

// 本文の点検（format spec §9C.8。kit/core/article-messages.mjs）：a は {...知らせの値, file, line, spec}
const ARTICLE = Object.fromEntries(Object.keys(ARTICLE_MESSAGES).map((c) => [c, {
  ja: (a) => articleMessage('ja', { code: c, data: a, file: a.file, line: a.line, spec: a.spec }),
  en: (a) => articleMessage('en', { code: c, data: a, file: a.file, line: a.line, spec: a.spec }),
}]));
export const MESSAGES = {
  ...ARTICLE,
  'component-requires-missing': {
    ja: (a) => `パーツ ${a.part} が必要とする ${a.requires} がありません。パーツを更新してください`,
    en: (a) => `Part ${a.part} requires ${a.requires}, which is not available. Update the parts.`,
  },
  // 選んだカタログ（既定は部品庫 1.x、egatari.json の componentsCatalogue で 2.x）にない要素。言葉は kit/core/parts2.mjs と共有（編集アプリ・組み立ても使う）
  'component-not-in-catalogue': {
    ja: (a) => catalogueMessage('ja', a),
    en: (a) => catalogueMessage('en', a),
  },
  // 1.x の形のパーツ（handoff #121 の 2。言葉は kit/core/legacy-parts.mjs と共有）
  ...LEGACY_PARTS_MESSAGES,
  // 拡張 cast（egatari.json の extensions.cast と台本の {face:…}。言葉は kit/core/cast.mjs と共有。handoff #142 の 1）
  ...CAST_MESSAGES,
  // ---------------------------------------------------------------- 組み立て・id・鍵
  build: { rule: (a) => (/^narration: スライドが見つからない/.test(a.w) ? 'R-headings' : null), ja: (a) => a.w + (/^narration: スライドが見つからない/.test(a.w) ? '：narration.md の「## 見出し」をスライドの見出しと同じ文字にするか、見出しの後ろに {#スライドの id} を書く（R-headings）' : ''),
    en: (a) => a.w + (/^narration: スライドが見つからない/.test(a.w) ? ': make the “## heading” in narration.md the same text as the slide heading, or end it with {#slide id} (R-headings)' : '') },
  // 鍵（見出し）の重なり（slide key: …）は R-headings。id の書式・id の重なりは規格の名前なし
  slideId: { rule: (a) => (/^slide key: /.test(a.msg) ? 'R-headings' : null), ja: (a) => a.msg, en: (a) => a.msg },
  legacyDataKey: { ja: (a) => `スライドの id「${a.key}」が手書きの data-key で決まっている（${a.line} 行目）：<section> に id を付ける（npm run ids）`, en: (a) => `the slide id “${a.key}” comes from a hand-written data-key (line ${a.line}): give the <section> an id (npm run ids)` },
  legacyIndex: { ja: (a) => `見出しも id もないので、スライドの id が位置の「${a.key}」になり、スライドを挿入すると変わる（${a.line} 行目）：<section> に id を付ける（npm run ids）`, en: (a) => `no heading and no id, so the slide id is the position “${a.key}” and changes when slides are inserted (line ${a.line}): give the <section> an id (npm run ids)` },
  // 1.0 の語彙にない書き方（format spec §8.0。kit/core/legacy-vocab.mjs）。警告だけ
  legacyColorClass: { ja: (a) => `クラス「${a.what}」は色の名前で、1.0 の語彙にない（${a.n} か所、最初は ${a.line} 行目）：意味のクラス「${a.to}」にする（term は用語・問い、emph は結論・問題、muted は既知のこと）`,
    en: (a) => `the class “${a.what}” names a colour and is not in the 1.0 vocabulary (${a.n} ${plural(a.n, 'place')}, first on line ${a.line}): use the meaning class “${a.to}” (term for terms and questions, emph for conclusions and problems, muted for known results)` },
  legacyStepAttr: { ja: (a) => `${a.what} は 1.0 の語彙にない（${a.n} か所、最初は ${a.line} 行目）：ステップの数と動きは要素の data-step と data-at、線の class="draw"、パーツの steps から決まる（format spec §8.0）。${a.what} を削除する`,
    en: (a) => `${a.what} is not in the 1.0 vocabulary (${a.n} ${plural(a.n, 'place')}, first on line ${a.line}): the number of steps and the motion come from data-step and data-at on elements, class="draw" on strokes and the steps of parts (format spec §8.0); remove ${a.what}` },
  // data-step の要素の transform・opacity（handoff #128。kit/core/step-style.mjs）
  stepStyleLost: { ja: (a) => `data-step の要素に書いた ${a.what}（${a.how === 'rule' ? `<style> の規則「${a.sel}」` : a.how === 'attr' ? 'SVG の opacity 属性' : 'style 属性'}）は効かない：ステップの出し入れでプレーヤーが ${a.what} を書き換える（${a.n} か所、最初は ${a.line} 行目）。外側に data-step の箱を置き、${a.what} はその中の要素に付ける`,
    en: (a) => `the ${a.what} written on a data-step element (${a.how === 'rule' ? `the <style> rule “${a.sel}”` : a.how === 'attr' ? 'the SVG opacity attribute' : 'its style attribute'}) has no effect: the player rewrites ${a.what} as the step appears (${a.n} ${plural(a.n, 'place')}, first on line ${a.line}). Wrap the element in an outer box with the data-step and put the ${a.what} on the element inside` },
  // テーマの色の語彙の外の色（format spec §8.4。kit/core/color-vocab.mjs）：じかに書いた色（literal）と、相対色で色相を変えた色（hue）。情報だけ（教材は組める。修正依頼には入らない）
  colorOutside: { rule: 'R-colors', ja: (a) => (a.kind === 'hue'
    ? `相対色の構文で色相を変えた色は、役割のない新しい色になる（${a.n} か所、最初は ${a.line} 行目：${a.list}）。テーマの色に揃えるなら、役割の色 var(--emph) などをそのまま使う（淡くするなら color-mix() で役割と --bg を混ぜ、明るさ・不透明度だけを変えるなら色相は h のまま）`
    : `色をじかに書いている（${a.n} か所、最初は ${a.line} 行目：${a.list}）。テーマの色に揃えるなら、テーマの class（term・emph・muted）か変数 var(--fg) var(--term) var(--emph) var(--muted) var(--accent2) var(--line) var(--lit) を使う`),
    en: (a) => (a.kind === 'hue'
      ? `a colour derived by changing the hue (relative colour syntax) is a new colour without a role (${a.n} ${plural(a.n, 'place')}, first on line ${a.line}: ${a.list}); to follow the theme, use the role colour as it is (var(--emph) …); to make it lighter, mix the role with --bg in color-mix(), and when only lightness or opacity changes keep the hue h`
      : `colours are written directly (${a.n} ${plural(a.n, 'place')}, first on line ${a.line}: ${a.list}); to follow the theme, use its classes (term, emph, muted) or variables var(--fg) var(--term) var(--emph) var(--muted) var(--accent2) var(--line) var(--lit)`) },
  legacyLectureMode: { ja: (a) => `<html data-mode="lecture"> は 1.0 の語彙にない（${a.line} 行目）：見せ方は再生の設定の「先のステップを薄く見せる」で選ぶ。スライド（deck.html）からは削除する`,
    en: (a) => `<html data-mode="lecture"> is not in the 1.0 vocabulary (line ${a.line}): the participant chooses “Show later steps faintly” in the player; remove it from the slides (deck.html)` },
  narrHeadingDiffers: { rule: 'R-headings', ja: (a) => `narration.md ${a.line} 行目の見出し${quoteJa(a.heading)}がスライドの見出し${quoteJa(a.slide)}と違う（{#${a.id}} で対応しているので動きは変わらない）`, en: (a) => `the script heading “${a.heading}” (narration.md line ${a.line}) differs from the slide heading “${a.slide}” (matched by {#${a.id}}, so nothing breaks)` },
  // ---------------------------------------------------------------- リンク
  linkFileMissing: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）の先のファイル ${a.file} が作業フォルダから見つからない：ファイルを置くか、リンクを修正する（Egatari ファイル（.ega.html）には含まれない）`, en: (a) => `the link “${a.text}” (href="${a.href}") points to ${a.file}, which is not in the working folder: add the file or fix the link (it is not packed into the Egatari file (.ega.html))` },
  linkEmpty: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）に行き先がない（# だけ）：href="#<スライドの id>" にする`, en: (a) => `the link “${a.text}” (href="${a.href}") has no target (only #): use href="#<slide id>"` },
  linkUnknown: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）の行き先のスライド「${a.slide}」がない：あるスライドの id（npm run ids で付けたもの）を書く`, en: (a) => `the link “${a.text}” (href="${a.href}") points to slide “${a.slide}”, which does not exist: use an existing slide id (from npm run ids)` },
  linkNumberRange: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）のスライド ${a.slide} がない（${a.count} 枚）：スライドの id で #<id> と書く`, en: (a) => `the link “${a.text}” (href="${a.href}") points to slide ${a.slide}, but the file has ${a.count}: link by slide id, #<id>` },
  linkNoConcl: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）の先のスライド「${a.slide}」に結論（.concl）のステップがない：:concl を削除するか、ステップの番号にする`, en: (a) => `the link “${a.text}” (href="${a.href}") asks for the conclusion step of “${a.slide}”, which has none: drop :concl or use a step number` },
  linkStepRange: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）の先のスライド「${a.slide}」にステップ ${a.step} がない（ステップは 0〜${a.max}${a.concl ? '、結論は concl' : ''}）：あるステップにする`, en: (a) => `the link “${a.text}” (href="${a.href}") asks for step ${a.step} of “${a.slide}”, which has steps 0–${a.max}${a.concl ? ' and concl' : ''}: use an existing step` },
  linkBadStep: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）のステップの指定「${a.step}」が読めない：使えるステップの指定は 0・1・… と concl`, en: (a) => `the link “${a.text}” (href="${a.href}") has an unreadable step label “${a.step}”: the valid step labels are 0, 1, … and concl` },
  linkNumber: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）は番号なので、スライドを挿入するとずれる：スライドの id で #<id> と書く`, en: (a) => `the link “${a.text}” (href="${a.href}") uses a slide number, which shifts when slides are inserted: link by slide id, #<id>` },
  linkNoId: { ja: (a) => `リンク「${a.text}」（href="${a.href}"）の先のスライドに id がなく、見出しを編集すると切れる：npm run ids で id を付けて #<id> と書く`, en: (a) => `the link “${a.text}” (href="${a.href}") targets a slide without an id, so it breaks when the heading changes: run npm run ids and link to #<id>` },
  linkCount: { ja: (a) => `スライドへのリンク：${a.ok} 本（ほかのファイルへ ${a.other} 本）`, en: (a) => `links to slides: ${a.ok} (to other files: ${a.other})` },
  // ---------------------------------------------------------------- 参照音声（AI 音声が声をまねる元の録音。format spec §5 の recipe。kit/core/ref-voice.mjs）
  // where：slides（スライドが使う：エクスポートが断る）・audio（audio/manifest.json のステップの音声：入れない）・attachments（添付：入れない）・folder（作業フォルダのほかの所）
  // 音声が古いステップ（K。format spec §5.4）。v0.6.8 までは code が言葉そのもの（'audio: stale — …'）だった。頭の「audio: stale — 」は変えない
  audioStale: {
    ja: (a) => `audio: stale — ステップ ${a.k} の音声は今の台本から作ったものではない（${a.kind === 'recorded' ? '録音' : a.kind === 'imported' ? '取り込み' : 'AI 音声'}。編集アプリの「音声」で録音し直すか、tts/synth.py で作り直す）`,
    en: (a) => `audio: stale — the audio of step ${a.k} was not made from the current script (${a.kind === 'recorded' ? 'recorded' : a.kind === 'imported' ? 'imported' : 'AI voice'}; record it again in the editor's “Audio” panel, or make it again with tts/synth.py)`,
  },
  refVoice: {
    ja: (a) => `参照音声「${a.path}」（voice.json の声の元の録音）が${{ slides: 'スライドで使われている：Egatari ファイルには参照音声を含めないので、Egatari ファイル（.ega.html）へのエクスポートは断る。スライドから削除する', audio: ' audio/manifest.json でステップの音声になっている：Egatari ファイル（.ega.html）には含めない（そのステップは音声なし）。その声で作った音声に置き換える', attachments: '添付の場所（attachments/）にある：Egatari ファイル（.ega.html）には含めない', folder: '作業フォルダの中にある：Egatari ファイル（.ega.html）には含めないが、作業フォルダごと人に渡すと一緒に渡る' }[a.where]}。録音は作業フォルダの外に置き、voice.json にはその場所か名前を書く（Egatari ファイルには、その声で作った音声だけが含まれる）`,
    en: (a) => `the reference voice “${a.path}” (the recording a voice in voice.json imitates) ${{ slides: 'is used by the slides: an Egatari file does not carry reference voices, so export to an Egatari file (.ega.html) is refused. Remove it from the slides', audio: 'is a step\'s audio in audio/manifest.json: it is left out of the Egatari file (.ega.html) and that step has no audio. Replace it with audio made with the voice', attachments: 'is in the attachments folder (attachments/): it is left out of the Egatari file (.ega.html)', folder: 'is inside the working folder: it is left out of the Egatari file (.ega.html), but goes along if you share the whole working folder' }[a.where]}. Keep the recording outside the working folder and give its location or name in voice.json (an Egatari file carries only the audio made with the voice)`,
  },
  keyLike: {
    ja: (a) => `${a.file} ${a.line} 行目に API キーらしい文字があります`,
    en: (a) => `${a.file} line ${a.line} may contain an API key`,
  },
  // ---------------------------------------------------------------- 添付（attachments/。format spec §3.8）
  extensionVersion: { ja: (a) => `拡張 ${a.name} の v${a.v} には未対応（対応は v${a.supported}）：拡張を使わず、そのまま保持する。使うには対応するバージョンで開く`, en: (a) => `extension ${a.name} v${a.v} is not supported (implements v${a.supported}): ignore and preserve it; open in a supporting version to use it` },
  attachBadConfig: { ja: (a) => `egatari.json の attachments が読めない（${a.why}）：[{"path": "attachments/…", "role": "pdf", "title": "…"}] の形にする`, en: (a) => `attachments in egatari.json cannot be read (${a.why}): use [{"path": "attachments/…", "role": "pdf", "title": "…"}]` },
  attachBadName: { ja: (a) => `添付「${a.path}」の名前は使えない（${a.why}）：attachments/ の下の、ふつうの名前（.. ・ \\ ・ : * ? " < > | ・制御文字・末尾の点や空白・CON などの予約名なし）にする`, en: (a) => `the attachment name “${a.path}” is not allowed (${a.why}): use a plain name under attachments/ (no .., \\, : * ? " < > |, control characters, trailing dot or space, or reserved names such as CON)` },
  attachExcluded: { ja: (a) => `添付「${a.path}」は Egatari ファイル（.ega.html）に含まれない（${a.why}）：含めるなら名前を変更する`, en: (a) => `the attachment “${a.path}” is left out of the Egatari file (.ega.html) (${a.why}): rename it to include it` },
  attachDuplicate: { ja: (a) => `添付「${a.path}」が egatari.json に 2 度書いてある（「${a.other}」と同じ。大文字小文字は区別しない）：1 つにする`, en: (a) => `the attachment “${a.path}” is listed twice in egatari.json (same as “${a.other}”, ignoring case): keep one entry` },
  attachBadRole: { ja: (a) => `添付「${a.path}」の役割「${a.role}」は使えない：source・pdf・code・data・supplement のどれかにする（読み手の一覧に表示されない）`, en: (a) => `the attachment “${a.path}” has the role “${a.role}”: use source, pdf, code, data or supplement (it is not listed for readers)` },
  attachBadTitle: { ja: (a) => `添付「${a.path}」の題（title）が使えない${a.why ? `（${a.why}）` : ''}：${a.max} 字までの 1 行にする（Egatari ファイルには含まれるが、読み手の一覧に表示されない）`, en: (a) => `the title of the attachment “${a.path}” cannot be used${a.why ? ` (${a.why})` : ''}: use one line of at most ${a.max} characters (it is packed into the Egatari file but not listed for readers)` },
  attachMissing: { ja: (a) => `egatari.json の添付「${a.path}」のファイルがない：attachments/ に置くか、項目を削除する`, en: (a) => `the attachment “${a.path}” in egatari.json does not exist: put the file in attachments/ or remove the entry` },
  attachNoRole: { ja: (a) => `添付「${a.path}」に役割がない：egatari.json の attachments に {"path": "${a.path}", "role": "pdf"}（source・pdf・code・data・supplement）を書く（Egatari ファイルには含まれるが、読み手の一覧に表示されない）`, en: (a) => `the attachment “${a.path}” has no role: add {"path": "${a.path}", "role": "pdf"} (source, pdf, code, data or supplement) to attachments in egatari.json (it is packed into the Egatari file but not listed for readers)` },
  attachNoTitle: { ja: (a) => `添付「${a.path}」に題（title）がない：egatari.json の attachments の項目に "title": "…"（ダウンロードの一覧に表示する短い名前）を書く（題は必須。Egatari ファイルには含まれるが、読み手の一覧に表示されない）`, en: (a) => `the attachment “${a.path}” has no title: add "title": "…" (a short name for the download list) to its entry in egatari.json (a title is required; it is packed into the Egatari file but not listed for readers)` },
  attachMedia: { ja: (a) => `添付「${a.path}」は${a.kind === 'video' ? '動画' : '音声'}（${a.by === 'content' ? '中身' : '名前'}から）：音声と動画は添付にできない（Egatari ファイルに含まれない）。ファイルで鳴らすならスライド（deck.html）から参照する`, en: (a) => `the attachment “${a.path}” is ${a.kind === 'video' ? 'a video' : 'audio'} (by its ${a.by === 'content' ? 'content' : 'name'}): audio and video cannot be attached (it is not packed into the Egatari file); reference it from the slides (deck.html) if the file plays it` },
  attachType: { ja: (a) => a.role ? `添付「${a.path}」（.${a.ext}）は役割「${ROLE_JA[a.role] || a.role}」に含められない（§3.8。この役割は ${ROLE_ALLOWED.ja[a.role] || '?'}）：役割を変更するか、許される形式にする（Egatari ファイルに含まれない）` : `添付「${a.path}」（.${a.ext}）は添付にできない形式（§3.8 の役割ごとの形式のどれでもない）：PDF・CSV・テキスト・画像（PNG・JPEG・WebP）などにする（Egatari ファイルに含まれない）`,
    en: (a) => a.role ? `the attachment “${a.path}” (.${a.ext}) is not allowed for the role ${a.role} (§3.8; this role takes ${ROLE_ALLOWED.en[a.role] || '?'}): change the role or the format (it is not packed into the Egatari file)` : `the attachment “${a.path}” (.${a.ext}) is not a format that may be attached (none of the formats of §3.8): use PDF, CSV, text, images (PNG, JPEG, WebP) and so on (it is not packed into the Egatari file)` },
  attachForbidden: { ja: (a) => `添付「${a.path}」は${FORBID.ja[a.kind] || a.kind}（${a.by === 'content' ? '中身' : '名前'}から）：§3.8 では添付にできない（開くと動くもの・入れ物は含めない。Egatari ファイルに含まれない）`,
    en: (a) => `the attachment “${a.path}” is ${FORBID.en[a.kind] || a.kind} (by its ${a.by === 'content' ? 'content' : 'name'}): §3.8 does not allow it (nothing that runs when opened, no containers; it is not packed into the Egatari file)` },
  attachMismatch: { ja: (a) => `添付「${a.path}」の中身が名前の形式（${a.kind}）と合わない${a.actual ? `（中身は ${a.actual}）` : ''}${a.why ? `（${a.why}）` : ''}：§3.8 では中身と形式が合うものだけを含める。正しいファイルにする（Egatari ファイルに含まれない）`,
    en: (a) => `the content of the attachment “${a.path}” does not match its format (${a.kind})${a.actual ? ` (it looks like ${a.actual})` : ''}${a.why ? ` (${a.why})` : ''}: §3.8 takes only files whose content matches their type; use the right file (it is not packed into the Egatari file)` },
  attachPolyglot: { ja: (a) => `添付「${a.path}」はほかの形式（${a.also}）を重ねたファイル：§3.8 では添付にできない。元のアプリでエクスポートし直す（Egatari ファイルに含まれない）`,
    en: (a) => `the attachment “${a.path}” is also ${a.also} (a file of two types): §3.8 does not allow it; export it again from the app that made it (it is not packed into the Egatari file)` },
  attachUnsafe: { ja: (a) => `添付「${a.path}」：${UNSAFE.ja[a.what] || a.what}${a.detail ? `（${a.detail}）` : ''}。§3.8 の条件に合わない：それを除いて保存し直す（PDF は印刷し直す・Office はマクロや外の参照を除く）（Egatari ファイルに含まれない）`,
    en: (a) => `the attachment “${a.path}”: ${UNSAFE.en[a.what] || a.what}${a.detail ? ` (${a.detail})` : ''}, which §3.8 does not allow: save it again without that (print the PDF again; remove macros or external references in Office) (it is not packed into the Egatari file)` },
  attachUnchecked: { ja: (a) => `添付「${a.path}」は中身を確認できない（${a.why}）：§3.8 では確認できないものは含めない。暗号化や特別な圧縮を解除して保存し直す（Egatari ファイルに含まれない）`,
    en: (a) => `the attachment “${a.path}” cannot be checked (${a.why}): §3.8 attachments are checked before packing; save it again without encryption or unusual compression (it is not packed into the Egatari file)` },
  attachInjection: { ja: (a) => `添付「${a.path}」の ${a.n} 個の値が = + - @ やタブで始まり、表計算のソフトで数式として読まれうる${a.row ? `（最初は ${a.row} 行 ${a.col} 列）` : a.where ? `（${a.where}）` : ''}：意図したものか確認する（含める）`,
    en: (a) => `${a.n} ${plural(a.n, 'value')} in the attachment “${a.path}” ${a.n === 1 ? 'starts' : 'start'} with = + - @ or a tab and may be read as formulas by a spreadsheet${a.row ? ` (first at row ${a.row}, column ${a.col})` : a.where ? ` (in ${a.where})` : ''}: check that this is intended (it is packed)` },
  attachPrivate: { ja: (a) => `添付「${a.path}」に${({ 'private key': '秘密鍵', 'access key': 'アクセスキー', 'password or token': 'パスワードかトークン', 'device-specific path': 'この端末のパス' })[a.what] || a.what}らしい文字がある：配布する前に確認して削除する（含める）`,
    en: (a) => `the attachment “${a.path}” seems to contain a ${({ 'device-specific path': 'path specific to this device' })[a.what] || a.what}: check and remove it before sharing (it is packed)` },
  attachBadDescription: { ja: (a) => `添付「${a.path}」の説明（description）が使えない（${a.why}）：${a.max} 字までの 1〜2 文（改行なし）にする（説明なしで一覧に表示する）`,
    en: (a) => `the description of the attachment “${a.path}” cannot be used (${a.why}): write one or two sentences, at most ${a.max} characters, without line breaks (listed without it)` },
  attachTooLarge: { ja: (a) => `添付「${a.path}」が大きすぎる（${mibOf(a.n)}。1 つ ${mibOf(a.max)} まで）：小さくするか、別の場所で配布する（Egatari ファイルに含まれない）`, en: (a) => `the attachment “${a.path}” is too large (${mibOf(a.n)}; at most ${mibOf(a.max)} each): make it smaller or share it elsewhere (it is not packed into the Egatari file)` },
  attachTotal: { ja: (a) => `添付を合わせると大きすぎる（「${a.path}」で ${mibOf(a.n)}。合わせて ${mibOf(a.max)} まで）：減らす（この添付から後は Egatari ファイルに含まれない）`, en: (a) => `the attachments are too large together (${mibOf(a.n)} with “${a.path}”; at most ${mibOf(a.max)}): remove some (this one and later ones are not packed into the Egatari file)` },
  attachCount: { ja: (a) => `添付が多すぎる（${a.max} 個まで）：「${a.path}」は Egatari ファイルに含まれない`, en: (a) => `too many attachments (at most ${a.max}): “${a.path}” is not packed into the Egatari file` },
  attachList: { ja: (a) => `添付：${a.n} 個（${a.size}。読み手の一覧に ${a.listed} 個）。Egatari ファイル（.ega.html）の再生ではダウンロードだけで、再生専用（--play-only）には含まれない`, en: (a) => `attachments: ${a.n} (${a.size}; ${a.listed} listed for readers). In the Egatari file (.ega.html) they are download-only; play-only files (--play-only) do not carry them` },
  // ---------------------------------------------------------------- 体裁（はみ出し・字数・表記）
  // 止まらない繰り返しの動き（kit/core/motion-loop.mjs。ファイルに 1 回、作業フォルダのパーツは 1 パーツに 1 回で a.part・a.where が付く）
  motionLoop: { rule: 'R-motion',
    ja: (a) => `${a.part ? `パーツ ${a.part}（${a.where}）の CSS に、` : ''}止まらずに繰り返す動きが ${a.n} か所ある（${a.decls.join('・')}）：視差効果を減らす設定の端末では止まるよう、${a.part ? 'そのパーツの CSS の ' : ''}@media (prefers-reduced-motion: reduce) の中で animation を止める（animation: none など）`,
    en: (a) => `${a.part ? `in the CSS of the part ${a.part} (${a.where}), ` : ''}${a.n === 1 ? 'an animation repeats' : `${a.n} animations repeat`} forever (${a.decls.join('; ')}): stop it inside @media (prefers-reduced-motion: reduce)${a.part ? ' in that part\'s CSS' : ''} (for example animation: none), so that it stops on devices set to reduce motion` },
  kickerLong: { rule: 'R-headings', ja: (a) => `肩見出しが長い（${a.n} ${a.latin ? '文字' : '字分'}。${a.latin ? 'ラテン文字は 40 文字まで' : '24 字分まで。全角 1・半角 0.5'}）：${quoteJa(a.t)}を短くする`, en: (a) => `the kicker has ${a.n} ${a.latin ? 'characters' : 'units'}, over ${a.max} (${a.latin ? 'Latin script' : 'full-width 1, ASCII 0.5'}): shorten “${a.t}”` },
  kickerPlace: { rule: 'R-headings', ja: () => '肩見出し（.kicker）はスライドに 1 つだけ、見出しの直前に置く', en: () => 'place just one kicker (.kicker) per slide, immediately before the heading' },
  // 縦と横の入れ替わり（#70。kit/core/tate-mix.mjs）：表紙と扉を除いて 3 回以上
  tateMixed: { ja: (a) => `縦書きと横書きのスライドが ${a.n} 回入れ替わります（表紙と扉を除く）。読む向きと、見出し・結論の行の位置がそのたびに変わるので、縦か横にそろえ、横書きでしか置けない図や表のスライドはまとめて置いてください`, en: (a) => `Vertical and horizontal slides switch ${a.n} times (not counting the cover and dividers). The reading direction and the heading and conclusion positions change each time: keep one direction, and put the slides with a figure or table that works only horizontally together` },
  // しおり（format spec §8.0。kit/core/bookmark.mjs）：字数は code point
  bookmarkDup: { ja: (a) => `しおりの名前「${a.name}」が ${a.n} 枚のスライドにあります。どれに飛ぶか分かるよう、名前を変えてください`, en: (a) => `The bookmark name “${a.name}” is on ${a.n} ${plural(a.n, 'slide')}. Give each a different name so it is clear where it goes` },
  bookmarkLong: { ja: (a) => `しおりの名前「${a.name}」は ${a.n} 字です。ツールバーに収まるよう、20 字までにしてください`, en: (a) => `The bookmark name “${a.name}” is ${a.n} characters long. Keep it to 20 or fewer so it fits the toolbar` },
  cautionEmpty: { rule: 'R-caution', ja: () => '注意・警告の枠（.caution）にラベル以外の本文を書く', en: () => 'write body text besides the label in the caution or warning box (.caution)' },
  cautionLabel: { rule: 'R-caution', ja: () => '注意・警告のラベルはビルドが付けるので、枠の先頭に書いたラベルを削除する', en: () => 'remove the label written at the start of the caution or warning box; the build adds it' },
  kickerSlide: { rule: 'R-headings', ja: () => '表紙・章の扉・縦書きのスライド（layout-tate）には肩見出し（.kicker）を置かない', en: () => 'do not use a kicker (.kicker) on a cover, chapter divider or vertical slide (layout-tate)' },
  titleLong: { rule: 'R-title', ja: (a) => `見出しが ${a.n} 字で長い（26 字まで。全角 1・半角 0.5）：${quoteJa(a.t)}を短くするか、要点を結論の行に移動する`, en: (a) => `the heading has ${a.n} units, over 26 (full-width 1, ASCII 0.5): shorten “${a.t}” or move the point to the conclusion line` },
  titleLongEn: { rule: 'R-title', ja: (a) => `見出しが ${a.n} 文字で長い（英文は 60 文字まで）：${quoteJa(a.t)}を短くする`, en: (a) => `the heading has ${a.n} characters, over 60: shorten “${a.t}”` },
  titleColon: { rule: 'R-title', ja: (a) => `見出し${quoteJa(a.t)}がコロンで終わっている：コロンを取り、見出しだけで言い切る`, en: (a) => `the heading “${a.t}” ends with a colon: remove it and let the heading stand on its own` },
  tateTitle: { rule: 'R-title', ja: (a) => `縦組みの見出しが列に収まらない（${a.h}px > ${a.max}px。14 字ほどまで）：見出しを短くする`, en: (a) => `the vertical heading does not fit its column (${a.h}px > ${a.max}px, about 14 characters): shorten it` },
  conclLong: { rule: 'R-concl', ja: (a) => `結論の行が ${a.n} 字で長い（35 字まで）：「${a.t}」を 1 つの短い文にする`, en: (a) => `the conclusion line has ${a.n} units, over 35: make “${a.t}” one short sentence` },
  conclLongEn: { rule: 'R-concl', ja: (a) => `結論の行が ${a.n} 文字で長い（英文は 70 文字まで）：${quoteJa(a.t)}を短くする`, en: (a) => `the conclusion line has ${a.n} characters, over 70: shorten “${a.t}”` },
  conclOverflow: { rule: 'R-concl', ja: () => '結論の行が枠からはみ出す：結論の行を短くして 1 行に収める', en: () => 'the conclusion line overflows its box: shorten it to one line' },
  // 結論の行の上端（conclTop）・1 行の高さ（line）・右の限り（bodyRight の lim）はテーマの寸法（metrics）が既定と違うときだけ値にある（なければ既定の値）
  bodyBottom: { rule: 'R-fit',
    ja: (a) => { const L = a.line || DEF_LINE, o = Math.ceil(a.px - a.lim), n = Math.max(1, Math.ceil(o / L)); return `本文が下に ${o} px はみ出す（${a.px}px > ${a.lim}px${a.concl ? `、結論の行の上端は ${a.conclTop ?? DEF_CONCL_TOP}px` : ''}）${partNote(a, true)}：本文をおよそ ${n} 行（1 行 ${L} px）減らすか、パーツを ${o} px 低くするか、スライドを 2 枚に分ける（字は縮めない）`; },
    en: (a) => { const L = a.line || DEF_LINE, o = Math.ceil(a.px - a.lim), n = Math.max(1, Math.ceil(o / L)); return `the body overflows at the bottom by ${o} px (${a.px}px > ${a.lim}px${a.concl ? `; the conclusion line starts at ${a.conclTop ?? DEF_CONCL_TOP}px` : ''})${partNote(a, false)}: cut about ${n} line${n > 1 ? 's' : ''} (${L} px each), make the part ${o} px lower, or split the slide in two (do not shrink text)`; } },
  bodyRight: { rule: 'R-fit', ja: (a) => `本文が右にはみ出す（${a.px}px > ${a.lim ?? DEF_RIGHT}px）${partNote(a, true)}：長い式や表を分けるか、横並び（.cols）の幅を見直す`, en: (a) => `the body overflows to the right (${a.px}px > ${a.lim ?? DEF_RIGHT}px)${partNote(a, false)}: break the long equation or table, or rebalance the .cols widths` },
  tateBodyHead: { rule: 'R-fit', ja: (a) => `本文が見出しの列に重なる（${a.px}px > ${a.lim}px）${partNote(a, true)}：縦書きの本文を減らすか、スライドを分ける`, en: (a) => `the body runs into the heading column (${a.px}px > ${a.lim}px)${partNote(a, false)}: cut the vertical text or split the slide` },
  bodyConclCol: { rule: 'R-fit', ja: (a) => `本文が結論の列に重なる（${a.px}px < ${a.lim}px）${partNote(a, true)}：縦書きの本文を減らすか、スライドを分ける`, en: (a) => `the body runs into the conclusion column (${a.px}px < ${a.lim}px)${partNote(a, false)}: cut the vertical text or split the slide` },
  bodyLeft: { rule: 'R-fit', ja: (a) => `本文が左にはみ出す（${a.px}px < ${a.lim}px）${partNote(a, true)}：縦書きの本文を減らすか、スライドを分ける`, en: (a) => `the body overflows to the left (${a.px}px < ${a.lim}px)${partNote(a, false)}: cut the vertical text or split the slide` },
  // テーマの寸法の宣言（theme.json の metrics。docs/contract.md §12）。教材に 1 回。テーマの知らせなので規格の名前はない
  themeMetricsDrift: {
    ja: (a) => `テーマ「${a.theme}」の${a.declared ? '寸法の宣言（theme.json の metrics）と描いた体裁の箱が違う' : '体裁の箱が既定の位置から動いているのに、寸法の宣言（theme.json の metrics）がない'}（${driftList(a.items, 'ja')}）。本文の場所の限りは${a.declared ? '宣言' : '既定'}の値で決めるので、はみ出しの指摘がずれる：${driftHow(a, 'ja')}`,
    en: (a) => `the theme “${a.theme}” ${a.declared ? 'renders its layout boxes differently from its declared geometry (metrics in theme.json)' : 'moves layout boxes from their default positions but declares no geometry (metrics in theme.json)'} (${driftList(a.items, 'en')}). The body limits come from the ${a.declared ? 'declared' : 'default'} values, so overflow findings may be off: ${driftHow(a, 'en')}` },
  metricsFontLoad: {
    ja: (a) => `テーマ「${a.theme}」の寸法と描いた箱を比べなかった：同梱のフォント（${(a.fonts || []).join('・')}）が読み込めず、代わりのフォントでは測らないため（themeMetricsDrift を確認していない）：npm ci か node tools/get-fonts.mjs でフォントをそろえて再ビルドするか、テーマの --font-sans に同梱のフォントを指定する`,
    en: (a) => `the theme “${a.theme}” was not compared with its rendered boxes: the bundled fonts (${(a.fonts || []).join(', ')}) did not load, and a fallback font is never measured (themeMetricsDrift was not checked): restore the fonts (npm ci or node tools/get-fonts.mjs) and rebuild, or put a bundled font in the theme's --font-sans` },
  // 本文の箱がテーマの宣言より大きい（kit/core/layout-scan.mjs。ファイルの CSS が本文の表示領域を広げた）
  bodyAreaMoved: { rule: 'R-fit',
    ja: (a) => `本文の表示領域がテーマの位置より大きい（上 ${a.top}px・左 ${a.left}px・右 ${a.right}px。テーマは上 ${a.dTop}px・左 ${a.dLeft}px・右 ${a.dRight}px）：ファイルの CSS で本文の箱（.body）を動かさない。入らない説明は台本に、証明や細かい表は付録の章か本に移す。テーマとして変えるなら theme.json の metrics で宣言する`,
    en: (a) => `the body text area is larger than the theme places it (top ${a.top}px, left ${a.left}px, right ${a.right}px; the theme has top ${a.dTop}px, left ${a.dLeft}px, right ${a.dRight}px): do not move the body box (.body) with the file's CSS. Move explanation that does not fit into the script, and proofs or detailed tables into an appendix chapter or the book; a theme that changes the area declares it in metrics in theme.json` },
  // テーマの CSS が本文の表示領域・字の大きさを変える（kit/core/theme-body-style.mjs。組み立ての警告をデッキに 1 回にまとめる）
  themeBodyStyle: { rule: 'R-fit',
    ja: (a) => `テーマ「${a.theme}」の CSS が本文の表示領域か文字サイズを変えている：${a.list.map(bodyWarningJa).join('；')}。テーマは色・字の形・飾りを変えるもので、本文の文字サイズは変えない。本文の表示領域を変えるときは theme.json の metrics で宣言する（docs/contract.md §12）。入らない説明は台本に、証明や細かい表は付録の章か本に移す`,
    en: (a) => `the CSS of the theme “${a.theme}” changes the body text area or the text size: ${a.list.join('; ')}. A theme changes colours, typefaces and decoration, not the body text size; a theme that changes the body text area declares it in metrics in theme.json (docs/contract.md §12). Move explanation that does not fit into the script, and proofs or detailed tables into an appendix chapter or the book` },
  themeMetricsInvalid: {
    ja: (a) => `テーマ「${a.theme}」の寸法の宣言（theme.json の metrics）に使えない値がある：${a.list.map(metricsWarningJa).join('；')}。その値の代わりに親のテーマ（なければ既定）の値で品質チェックした：theme.json の metrics を修正する（docs/contract.md §12、node tools/theme-metrics.mjs measure <テーマ> で描いた箱の値を出せる）`,
    en: (a) => `the theme “${a.theme}” declares geometry (metrics in theme.json) that cannot be used: ${a.list.join('; ')}. The quality check used the parent theme's (or the default) values instead: fix metrics in theme.json (docs/contract.md §12; node tools/theme-metrics.mjs measure <theme> prints the rendered values)` },
  fontsExtraMissing: {
    ja: (a) => `フォント（${(a.fonts || []).join('・')}）は別のパッケージ ${a.pkg} にあり、インストールされていないのでファイルに含まれない（開く端末のフォントで表示される）：${a.install} でインストールして再ビルドする（npx なら npx -p egatari -p ${a.pkg} egatari …）。または既定のフォントのテーマにする`,
    en: (a) => `the fonts (${(a.fonts || []).join(', ')}) are in the separate package ${a.pkg}, which is not installed, so they are not embedded (each device shows its own font): install it with ${a.install} and build again (with npx: npx -p egatari -p ${a.pkg} egatari …), or use a theme with the default fonts` },
  // 埋め込んだ字体のどれにもない字（kit/core/font-coverage.mjs。#178 (4)）。where：slides | narration | article
  fontNotCovered: {
    ja: (a) => `ファイルのフォントにない字があります（${(a.groups || []).map((g) => `${WHERE_JA[g.where] || g.where}：${g.chars}`).join('、')}）。この字は開く端末のフォントで表示されるので、端末によって見え方が変わります：どの端末でも同じに見せるには、フォントにある字に変更する（∎ なら □ や ■、記号なら式の中に書く）`,
    en: (a) => `Some characters are not in the file's fonts (${(a.groups || []).map((g) => `${WHERE_EN[g.where] || g.where}: ${g.chars}`).join('; ')}). They show in the font of the device that opens the file, so they look different on each device: to look the same everywhere, use characters the fonts have (for ∎, □ or ■; for symbols, write them in math)` },
  fontNotEmbedded: {
    ja: (a) => `ファイルに入っていないフォントです（${(a.fonts || []).join('・')}）。開く端末によって見え方が変わります：どの端末でも同じに見せるには、ファイルに含められるフォント（docs/reference.ja.md「フォント」の一覧）から選ぶ`,
    en: (a) => `This font is not embedded in the file (${(a.fonts || []).join(', ')}), so it looks different on each device: to look the same everywhere, choose a font that goes into the file (the list in docs/reference.md, “Fonts”)` },
  secHeading: { ja: (a) => `章の扉の題が h2 で書かれている（${quoteJa(a.t)}）：章の扉（<section class="slide sec">）の題は h1 にする`, en: (a) => `the chapter divider's title is written with h2 (“${a.t}”): write the title of a divider (<section class="slide sec">) as h1` },
  textContrast: { rule: 'R-colors', ja: (a) => `字と地のコントラストが低い（${a.ratio}:1 < ${a.min}:1、<${a.tag}>「${a.t}」）：テーマの色に戻す（スライドに書いた色・地の色を削除し、テーマの class と変数だけを使う）`, en: (a) => `low contrast between text and background (${a.ratio}:1 < ${a.min}:1, <${a.tag}> “${a.t}”): go back to the theme colors (remove colors and backgrounds written on the slide; use only theme classes and variables)` },
  // 本文の字数（kit/core/layout-scan.mjs。警告：行き先の台本・付録の章・本を言う）。a.en は英語の規則（語数）
  bodyLong: { rule: 'R-fit',
    ja: (a) => `本文が約 ${a.n} ${a.en ? '語' : '字'}で多い（目安は ${a.lim} ${a.en ? '語' : '字'}）：入りきらない説明は台本に、証明や細かい表は付録の章か本に移す。それでも多ければスライドを分ける`,
    en: (a) => `the body text has about ${a.n} ${a.en ? 'words' : 'characters'} (aim for ${a.lim}): move explanation that does not fit into the script, and proofs or detailed tables into an appendix chapter or the book; if it is still long, split the slide` },
  smallText: { rule: 'R-fit', ja: (a) => `字が小さい（${a.px}px：「${a.t}」。本文は 27px、表・図は 24px から）：font-size を書かず既定の大きさに戻し、入らなければスライドを分ける`, en: (a) => `text is too small (${a.px}px: “${a.t}”; body text needs 27px, tables and figures 24px): remove the font-size and split the slide if it does not fit` },
  smallSvgText: { rule: 'R-fit', ja: (a) => `図の中の字が小さい（${a.px}px、24px から）：字を 24px 以上に上げる。その場の <svg> なら viewBox を表示する画素で書く（viewBox の幅 = 表示の幅）か、font-size を 24 × viewBox の幅 ÷ 表示の幅 以上にする`, en: (a) => `text inside a figure is too small (${a.px}px, at least 24px): raise it to 24px or more; for an inline <svg>, write the viewBox in the pixels it is shown at (viewBox width = displayed width) or use font-size ≥ 24 × viewBox width ÷ displayed width` },
  // 切れる字・外に出る字（kit/core/layout-scan.mjs。警告）。わざと切るところは要素に印（CLIP_ATTR）を付けると見ない
  textClipped: { rule: 'R-fit', ja: (a) => `字が箱で切れている（「${a.t}」${moreJa(a)}、${a.px}px）：箱（overflow が hidden など）を大きくするか、字を減らすか、スライドを分ける。わざと切って見せるなら、その要素に ${CLIP_ATTR} を付ける`, en: (a) => `text is cut off by its box (“${a.t}”${moreEn(a)}, ${a.px}px): make the box (overflow hidden or similar) larger, cut the text or split the slide; if the clipping is intended, add ${CLIP_ATTR} to that element` },
  svgTextOut: { rule: 'R-fit',
    ja: (a) => (a.edge === 'viewBox' ? `図の字が SVG の枠（viewBox）で切れている（「${a.t}」${moreJa(a)}、${a.px}px）：viewBox を広げるか、字を枠の内に置く` : `図の字がスライドの外に出る（「${a.t}」${moreJa(a)}、${a.px}px）：パーツや図を小さくするか位置を修正するか、ラベルを短くする`),
    en: (a) => (a.edge === 'viewBox' ? `text in a figure is cut off by its SVG viewport (viewBox) (“${a.t}”${moreEn(a)}, ${a.px}px): widen the viewBox or move the text inside it` : `text in a figure goes off the slide (“${a.t}”${moreEn(a)}, ${a.px}px): make the part or figure smaller, move it, or shorten the label`) },
  // part：字を描いたパーツの名前（分かるとき）。m-flow は箱の幅 w、ほかのパーツは字を短くするかパーツを広く置く（handoff #137）
  svgTextBox: { rule: 'R-fit',
    ja: (a) => a.part && a.part !== 'm-flow'
      ? `図の字が箱からはみ出す（${a.part}、「${a.t}」${moreJa(a)}、${a.px}px）：字（ラベル・単位など）を短くするか、${a.part} を広く置く（幅・高さ、並べる数を減らす）`
      : `図の字がラベルの枠からはみ出す（「${a.t}」${moreJa(a)}、${a.px}px）：ラベルを短くするか改行するか、枠を広げる（m-flow なら w を大きくする）`,
    en: (a) => a.part && a.part !== 'm-flow'
      ? `text in a figure overflows its box (${a.part}, “${a.t}”${moreEn(a)}, ${a.px}px): shorten the text (label, unit…) or make ${a.part} larger (width, height, or fewer items in a row)`
      : `text in a figure overflows its label frame (“${a.t}”${moreEn(a)}, ${a.px}px): shorten the label, break it into lines, or widen the frame (in m-flow, a larger w)` },
  outsideBody: { rule: 'R-fit',
    ja: (a) => `本文（.body）の外に置いた字が${{ slide: `スライドの外に出る（${a.px}px）`, title: '見出しに重なる', concl: '結論の行に重なる', pn: 'ページ番号に重なる' }[a.why] || 'はみ出す'}（「${a.t}」${moreJa(a)}）：本文の中に置くか、位置を修正する`,
    en: (a) => `text placed outside the body (.body) ${{ slide: `goes off the slide (${a.px}px)`, title: 'overlaps the heading', concl: 'overlaps the conclusion line', pn: 'overlaps the page number' }[a.why] || 'overflows'} (“${a.t}”${moreEn(a)}): put it inside the body or fix its position` },
  // パーツの直下の <svg> がパーツの要素の箱から出る（backlog #208）。a：tag・index・label（compName）・px・n
  partSvgOut: { rule: 'R-fit',
    ja: (a) => `${compName(a, true)}の図（いちばん外側の <svg>）がパーツの箱からはみ出す（${a.px}px${moreJa(a)}）：パーツのコードで、その <svg> に width と height を付ける（または style で width:100%;height:100%）`,
    en: (a) => `the figure (outermost <svg>) of ${compName(a, false)} sticks out of the part's box (${a.px}px${moreEn(a)}): in the part's code, give that <svg> a width and height (or width:100%;height:100% in its style)` },
  // 横並び（.cols）の列からはみ出す中身（handoff Issue #40）。a：col（はみ出した列。左から、縦の並びは上から）・cols（列の数）・into（重なる隣の列）・px・t・n・v（列が上下に並ぶ）
  colOverflow: { rule: 'R-fit',
    ja: (a) => `横並び（.cols）の${a.v ? '上' : '左'}から ${a.col} 列目の中身が列の幅を超え、${a.into ? `${a.into} 列目に重なる` : 'はみ出す'}（「${a.t}」${moreJa(a)}、${a.px}px）：式や語を短くするか、長い式は列の外の別の行に置くか、列を減らして幅を広げる`,
    en: (a) => `content in column ${a.col} of ${a.cols} (from the ${a.v ? 'top' : 'left'}) of a side-by-side layout (.cols) is wider than the column and ${a.into ? `overlaps column ${a.into}` : 'sticks out'} (“${a.t}”${moreEn(a)}, ${a.px}px): shorten the formula or words, put a long formula on its own line outside the columns, or use fewer columns so each is wider` },
  // 字の箱がスライドの外に出る・重なる（どのスライドでも。#64）と、表の短いセルの語が割れる（#65）。警告。表紙と章の扉では置ける子要素を添える
  textOffSlide: { rule: 'R-fit',
    ja: (a) => `字がスライドの外に出る（「${a.t}」${moreJa(a)}、${a.px}px）：字を短くするか、位置を修正して 1280×720 の内に収める${PLACE_JA[a.kind] || ''}`,
    en: (a) => `text goes off the slide (“${a.t}”${moreEn(a)}, ${a.px}px): shorten it or move it inside the 1280×720 slide${PLACE_EN[a.kind] || ''}` },
  textOverlap: { rule: 'R-fit',
    ja: (a) => `${a.with === 'band' ? `文字がスライドの装飾（色の付いた部分）に重なる（「${a.t}」${moreJa(a)}）` : `文字の枠がほかの文字に重なる（「${a.t}」と「${a.u}」${moreJa(a)}）`}：重ならない位置に置き直すか、字を減らす${a.svg ? (a.component === 'm-flow' ? '。m-flow の逆向きの辺には shift を付ける' : a.component === 'm-quad' ? '。m-quad の項目の x/y を変え、象限の名前と重ならない位置に動かす' : a.component ? `。パーツ <${a.component}> のデータを変え、ラベルどうしが重ならないようにする` : '。字の x/y か text-anchor を変えるか、軸の名前を軸の端より外に置く') : ''}${PLACE_JA[a.kind] || ''}`,
    en: (a) => `${a.with === 'band' ? `text overlaps the slide's decorative band (“${a.t}”${moreEn(a)})` : `a text box overlaps other text (“${a.t}” and “${a.u}”${moreEn(a)})`}: move it to free space or cut the text${a.svg ? (a.component === 'm-flow' ? '; add shift to the reverse edge in m-flow' : a.component === 'm-quad' ? '; change the item’s x/y in m-quad to move it away from the quadrant name' : a.component ? `; change the data in the part <${a.component}> so the labels do not meet` : '; change the text’s x/y or text-anchor, or put the axis name beyond the axis end') : ''}${PLACE_EN[a.kind] || ''}` },
  cellWordBreak: { rule: 'R-fit',
    ja: (a) => `表のセルの短い語が途中で折り返している（「${a.t}」が ${a.lines} 行：${a.split}${moreJa(a)}）：表の列を減らすか、語を短くするか、その列を広げる（ほかの列の字を減らす）`,
    en: (a) => `a short word in a table cell breaks across lines (“${a.t}” on ${a.lines} lines: ${a.split}${moreEn(a)}): use fewer columns, shorten the word, or widen that column (cut text in the other columns)` },
  desuMasu: { rule: 'R-style', ja: (a) => `スライドの字に です・ます がある（「${a.t}」）：スライドは常体（だ・である、体言止め）で書く。です・ます は台本だけ`, en: (a) => `the slide text uses です・ます (“${a.t}”): write slides in plain style (だ・である or a noun ending); keep です・ます for the script` },
  rawMath: { rule: 'R-math', ja: (a) => `数式が KaTeX で組まれずに残っている（「${a.t}」）：\\( … \\) か \\[ … \\] で囲み、$ … $ は使わない`, en: (a) => `math was left unrendered (“${a.t}”): wrap it in \\( … \\) or \\[ … \\], not $ … $` },
  katexError: { rule: 'R-math', ja: (a) => `KaTeX が式を組めない（「${a.t}」）：式の書き方を修正する（< は \\lt、使えるマクロは \\hlE \\hlT \\hlM \\htmlId \\htmlData \\morph）`, en: (a) => `KaTeX cannot render an equation (“${a.t}”): fix its syntax (write < as \\lt; allowed macros are \\hlE \\hlT \\hlM \\htmlId \\htmlData \\morph)` },
  // 同じ重さの短い要点だけの本文（kit/core/layout-scan.mjs、backlog #189。情報だけ：直すかは作成者が決める）
  cardsHint: { rule: 'R-purpose', ja: () => '同じ重さの短い要点なら、カード（m-cards）にすると見やすいことがあります', en: () => 'Short, equal points may read better as cards (m-cards)' },
  // 本文の釣り合い（R-balance の段 1、情報。kit/core/fill-measure.mjs）：数だけを言う。直し方は段 2 で足す（字で埋めさせない）
  // 横組み：重心は光学的な中心（上から 45%）に対して、空きは下 − 上。縦組み：重心は左右の真ん中に対して、空きは左 − 右
  balance: { rule: 'R-balance',
    ja: (a) => (a.tate
      ? `中身が右に寄っている（重心が中心より ${Math.abs(Math.round(a.hOffset))}% 右、左に ${Math.round(a.left - a.right)}% の空き）`
      : `中身が上に寄っている（重心が光学的な中心より ${Math.abs(Math.round(a.vOffset))}% 上、下に ${Math.round(a.bottom - a.top)}% の空き）`),
    en: (a) => (a.tate
      ? `Content sits to the right (centre of mass ${Math.abs(Math.round(a.hOffset))}% right of the centre; ${Math.round(a.left - a.right)}% empty on the left)`
      : `Content sits high (centre of mass ${Math.abs(Math.round(a.vOffset))}% above the optical centre; ${Math.round(a.bottom - a.top)}% empty at the bottom)`) },
  // 描いた図の形（kit/core/geometry-check.mjs、backlog #201、R-geometry。警告、縦書きの数は情報）。パーツが付けた印（data-part）の id と座標（スライドの 1280×720）を言い、
  // AI が原稿のデータで直せる直し方を 1 つ添える（画素の位置を直させない）。@ で始まる id はパーツの中の箱・端（データにない）
  geoEdgeThroughBox: { rule: 'R-geometry',
    ja: (a) => `図の線 ${a.edge} が、つないでいない箱 ${a.box} の中を通る（${geoSeg(a.seg)}）：パーツのデータで${geoOwn(a.box) ? `箱 ${a.box} の位置を変えるか、` : ''}線 ${a.edge} の位置をずらして箱をよける（m-flow なら${geoOwn(a.box) ? `箱の x・y か、` : ''}線の shift）`,
    en: (a) => `figure line ${a.edge} passes through box ${a.box}, which it does not connect (${geoSeg(a.seg)}): in the part's data, ${geoOwn(a.box) ? `move box ${a.box} or ` : ''}shift line ${a.edge} so it goes around the box (in m-flow, ${geoOwn(a.box) ? `the box's x and y, or ` : ''}the line's shift)` },
  geoLineOverLabel: { rule: 'R-geometry',
    ja: (a) => `図の線 ${a.edge} が字「${a.t}」（${a.label} の字）を横切る（${geoPt(a.at)}）：パーツのデータで ${geoOwn(a.label) ? `${a.label} か` : ''}線の端（${a.from}・${a.to}）の並びを変え、線が字をよけるようにする${a.halo ? '（字に縁取りがあるので読めるが、よけるほうが読みやすい）' : ''}`,
    en: (a) => `figure line ${a.edge} crosses the text “${a.t}” (label of ${a.label}) (${geoPt(a.at)}): in the part's data, reorder ${geoOwn(a.label) ? `${a.label} or ` : ''}the ends of the line (${a.from}, ${a.to}) so the line goes around the text${a.halo ? ' (the text has a halo, so it stays readable, but it reads better clear of the line)' : ''}` },
  geoLabelOverlap: { rule: 'R-geometry',
    ja: (a) => (a.mark
      ? `図の字「${a.t}」（${a.label} の字）が点 ${a.other} に重なる（${geoRect(a.rect)}）：パーツのデータで ${a.label} か ${a.other} の値を変えて離す`
      : `図の字「${a.t}」（${a.label} の字）と「${a.u}」（${a.other} の字）が重なる（${geoRect(a.rect)}）：パーツのデータで ${a.label} か ${a.other} の位置を離すか、字を短くする`),
    en: (a) => (a.mark
      ? `figure text “${a.t}” (label of ${a.label}) overlaps point ${a.other} (${geoRect(a.rect)}): change the values of ${a.label} or ${a.other} in the part's data to move them apart`
      : `figure texts “${a.t}” (label of ${a.label}) and “${a.u}” (label of ${a.other}) overlap (${geoRect(a.rect)}): move ${a.label} or ${a.other} apart in the part's data, or shorten the text`) },
  geoLabelOutsideBox: { rule: 'R-geometry',
    ja: (a) => `図の字「${a.t}」が箱 ${a.box} の縁を越える（${geoSides(a.px, 'ja')}）：字を短くするか改行するか、パーツのデータで箱 ${a.box} を大きくする（m-flow なら w・h）`,
    en: (a) => `figure text “${a.t}” goes past the border of box ${a.box} (${geoSides(a.px, 'en')}): shorten the text, break it into lines, or make box ${a.box} larger in the part's data (in m-flow, w and h)` },
  // 図形が枠の外に出る（handoff #46）：data-within の図形と data-frame の枠。いちばん大きくはみ出したステップと量、外に出るステップの一覧
  geoOutsideFrame: { rule: 'R-geometry',
    ja: (a) => `図形 ${a.shape} が枠 ${a.frame} の外に出る（${a.px}px、${stepJa(a.step)}、${geoPt(a.at)}${Array.isArray(a.steps) && a.steps.length > 1 ? `。外に出るステップは ${a.steps.map((x) => (x === 'concl' ? '結論' : x)).join('・')}` : ''}）：そのステップの図形 ${a.shape} の位置か大きさを、パーツのデータか図の座標で変えて、枠 ${a.frame} の内側に収める（枠を大きくしてもよい）`,
    en: (a) => `figure shape ${a.shape} goes outside frame ${a.frame} (by ${a.px}px at ${stepEn(a.step)}, at ${geoPt(a.at)}${Array.isArray(a.steps) && a.steps.length > 1 ? `; outside at steps ${a.steps.map((x) => (x === 'concl' ? 'conclusion' : x)).join(', ')}` : ''}): at that step, move or shrink shape ${a.shape} in the part's data or the figure's coordinates so it stays inside frame ${a.frame} (or make the frame larger)` },
  // 枠の中の印の値が名前 1 つでない（handoff #46）：その印は測っていない。kind は shape（data-within）か frame（data-frame）
  geoBadMarkName: { rule: 'R-geometry',
    ja: (a) => `${a.kind === 'frame' ? '枠' : '図形'} ${a.el} の ${a.attr} の値が名前の形に合わない（"${a.value}"）：小文字の英字で始まる名前 1 つにする`,
    en: (a) => `the ${a.attr} value of ${a.kind === 'frame' ? 'frame' : 'shape'} ${a.el} is not a name ("${a.value}"): use one name that starts with a lowercase letter (a–z, 0–9 and -)` },
  // 図形の線が図の端で欠ける（handoff #52）：インラインの SVG の形の線が、SVG の見える範囲の端で切れる。いちばん大きく欠けたステップと、欠けた辺ごとの量、欠けるステップの一覧。
  // id のない形は「種類#n」（スライドの中で n 番目のその種類の要素）。形そのものが端を越える（stroke が false）なら、線の太さの半分でなく形を寄せる
  geoClippedStroke: { rule: 'R-geometry',
    ja: (a) => `図形 ${a.shape}${geoNth(a.shape, 'ja')}${a.stroke === false ? '' : ' の線'}が図の端で欠ける（${geoEdges(a.side, 'ja')}、${stepJa(a.step)}${Array.isArray(a.steps) && a.steps.length > 1 ? `。欠けるステップは ${a.steps.map((x) => (x === 'concl' ? '結論' : x)).join('・')}` : ''}）：${a.stroke === false ? '図形を図の内側へ寄せるか小さくする' : '図形を内側へ線の太さの半分以上寄せる'}か、viewBox を広げる`,
    en: (a) => `figure shape ${a.shape}${geoNth(a.shape, 'en')}${a.stroke === false ? ' is' : '\'s stroke is'} cut off at the edge of the figure (${geoEdges(a.side, 'en')} at ${stepEn(a.step)}${Array.isArray(a.steps) && a.steps.length > 1 ? `; cut off at steps ${a.steps.map((x) => (x === 'concl' ? 'conclusion' : x)).join(', ')}` : ''}): ${a.stroke === false ? 'move the shape inside the figure or make it smaller' : 'move the shape inward by at least half its stroke width'}, or widen the viewBox` },
  geoTateSlides: { rule: 'R-geometry',
    ja: (a) => `縦書きのスライド ${a.n} 枚の図は、図の形の点検で測っていない：その図の線・箱・字の重なりは目で確認する`,
    en: (a) => `the figures on ${a.n} vertical (layout-tate) slide${a.n === 1 ? '' : 's'} were not measured by the figure geometry check: check their lines, boxes and text for overlaps by eye` },
  step0: { ja: (a) => `ステップ 0 の本文：「${a.t}」`, en: (a) => `body text at step 0: “${a.t}”` },
  punctMixed: { rule: 'R-style', ja: (a) => `句読点が混ざっている：${a.minor}が ${a.n} 個あり、スライドの多くは${a.major}：このスライドも${a.major}にそろえる`, en: (a) => `mixed punctuation: ${a.n} × ${a.minor} while most of the slides use ${a.major}: use ${a.major} on this slide too` },
  // ---------------------------------------------------------------- 台本
  // テンプレートのまま（kit/core/template-text.mjs）：仮の台本の行・スライドに残ったテンプレートの字
  narrPlaceholder: { ja: (a) => `台本がテンプレートの仮の行のまま（narration.md ${a.line} 行目「${a.t}」）：話す言葉に書き換える（このままでは AI 音声が読み、字幕にも出る）`, en: (a) => `the script is still the template placeholder (narration.md line ${a.line}, “${a.t}”): replace it with what you say (otherwise the AI voice reads it and it shows in the captions)` },
  templateText: { ja: (a) => `テンプレートの字が残っている：${a.list}。自分の内容に書き換える`, en: (a) => `template text left on the slide: ${a.listEn}. Replace it with your own content` },
  // 話者の宣言「@speaker <id> <役> <名前>」（kit/core/narration-parse.mjs の parseSpeakerLine）：誤りがあると書き出しと音声作成を止める
  narrSpeaker: {
    ja: (a) => `話者の宣言「${a.t}」が正しくない（narration.md ${a.line} 行目）：${{ form: '「@speaker <id> <役> <名前>」の形で書く', id: 'id は英小文字で始まる、英小文字・数字・- の 32 字まで（expert・novice・facilitator・peer は使えない）', role: '役は expert・novice・facilitator・peer のどれか', name: '名前に : ： { } は使えず、Expert・Novice・Facilitator・Peer・E・N も名前にできない', dupId: '同じ id の話者がもうある', dupName: '同じ名前の話者がもうある', place: '宣言は最初の見出し（##）より前に書く' }[a.why]}。直すまで書き出せない`,
    en: (a) => `the speaker declaration “${a.t}” is not valid (narration.md line ${a.line}): ${{ form: 'write @speaker <id> <role> <name>', id: 'the id is a lowercase letter, then up to 31 of a–z, 0–9 and - (not expert, novice, facilitator or peer)', role: 'the role is expert, novice, facilitator or peer', name: 'a name has no : or { }, and is not Expert, Novice, Facilitator, Peer, E or N', dupId: 'another speaker has this id', dupName: 'another speaker has this name', place: 'declare speakers before the first ## heading' }[a.why]}. The file cannot be exported until this is fixed`,
  },
  narrNote: { ja: (a) => `発表者への指示 ${a.t} の書式が正しくない（narration.md ${a.line} 行目）：{note:…} を } で閉じ、中に { や } を書かない`, en: (a) => `invalid presenter instruction (stage direction) ${a.t} (narration.md line ${a.line}): close {note:…} with } and do not put { or } inside` },
  // 言語の指定 {lang:<言語タグ>|<文>}（format spec §8.2。kit/core/narration-parse.mjs の langSpanProblems）：書き損じはエラー、台本と同じ言語の指定は情報
  narrLangSpan: {
    ja: (a) => a.why === 'tag' ? `言語の指定 ${a.t} の言語タグ「${a.tag}」が正しくない（narration.md ${a.line} 行目）：en・en-US・fr のような BCP 47 の言語タグを書く`
      : a.why === 'empty' ? `言語の指定 ${a.t} に文がない（narration.md ${a.line} 行目）：| の後ろに、その言語で読む文を書く`
      : `言語の指定 ${a.t} の書式が正しくない（narration.md ${a.line} 行目）：{lang:言語タグ|文} を } で閉じ、中に { や } を書かない（読みや {cue} が要るなら、指定を 2 つに分けて、その間に書く）`,
    en: (a) => a.why === 'tag' ? `invalid language tag “${a.tag}” in the language span ${a.t} (narration.md line ${a.line}): write a BCP 47 language tag such as en, en-US or fr`
      : a.why === 'empty' ? `empty language span ${a.t} (narration.md line ${a.line}): write the text to read in that language after the |`
      : `invalid language span ${a.t} (narration.md line ${a.line}): close {lang:tag|text} with } and do not put { or } inside (for a reading or a {cue}, split it into two spans and put it between them)` },
  narrLangSpanSame: {
    ja: (a) => `言語の指定 ${a.t} の言語（${a.tag}）が台本の言語（${a.lang}）と同じ（narration.md ${a.line} 行目）：この指定は要らない。文だけを残してよい`,
    en: (a) => `the language span ${a.t} is in the script’s own language (${a.tag}; the script is ${a.lang}) (narration.md line ${a.line}): it is not needed, keep just the text` },
  // 強調の効果（format spec §8.2。kit/core/narration-parse.mjs の MARK_EFFECTS）：5 つのほかはエラー
  markEffect: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}|${a.effect}} の効果「${a.effect}」はない（narration.md ${a.line} 行目）：underline・circle・box・spot・laser のどれかにするか、効果を省いて下線（underline）にする`, en: (a) => `the emphasis {mark:${a.id}|${a.effect}} has an unknown effect “${a.effect}” (narration.md line ${a.line}): use underline, circle, box, spot or laser, or leave the effect out for an underline` },
  // 強調の選択肢と吹き出し（format spec §8.5 Labels。kit/core/narration-parse.mjs の markFindings、置き場所は DECK.markLabels）
  markOption: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}|…} に「${a.name}=」という指定はない（narration.md ${a.line} 行目）：目印のそばに字を出すなら label=、消えるまでの秒数なら hold= と書く`, en: (a) => `the emphasis {mark:${a.id}|…} has no option “${a.name}=” (narration.md line ${a.line}): write label= for a text beside the target, or hold= for the seconds it stays` },
  markLabelEmpty: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}|…|label=} の吹き出しに字がない（narration.md ${a.line} 行目）：短い言葉を書くか、label= を削除する`, en: (a) => `the label of the emphasis {mark:${a.id}|…|label=} is empty (narration.md line ${a.line}): write a few words, or remove label=` },
  markLabelLong: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}} の吹き出し「${a.t}」が長い（narration.md ${a.line} 行目）：全角 ${a.max} 字までの短い言葉にし、説明は台本で話す`, en: (a) => `the label “${a.t}” of the emphasis {mark:${a.id}} is long (narration.md line ${a.line}): keep it to about 40 characters and explain the rest in the script` },
  markLabelLaser: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}|laser} の吹き出し「${a.t}」は 1.5 秒で消える（narration.md ${a.line} 行目）：hold=4 のように秒数を書くか、laser のほかの効果にする`, en: (a) => `the label “${a.t}” of the emphasis {mark:${a.id}|laser} disappears after 1.5 s (narration.md line ${a.line}): give a time such as hold=4, or use another effect` },
  markLabelPlace: { rule: 'R-marks',
    ja: (a) => `強調 {mark:${a.id}} の吹き出し「${a.t}」${{ text: 'がほかの字に重なる', target: 'が目印に重なる', line: 'と目印をつなぐ線が、ほかの字の上を通る', wide: 'がスライドの幅に入らず、字を小さくした' }[a.why]}：字を短くするか、目印のまわりを空ける`,
    en: (a) => `the label “${a.t}” of the emphasis {mark:${a.id}} ${{ text: 'covers other text', target: 'covers its target', line: 'is joined to its target by a line that crosses other text', wide: 'is wider than the slide and was made smaller' }[a.why]}: shorten it, or leave some space around the target` },
  narrMissing: { rule: 'R-narr-steps', ja: (a) => `このステップの台本がない：narration.md のこのスライドの節に [${a.step}] の行を書く（そのステップで現れるものについて話す）`, en: (a) => `no script for this step: add a [${a.step}] line to this slide’s section of narration.md (about what appears at that step)` },
  // 予想（m-predict）の答えが、数の棒と −1・＋1 の操作（パーツのステップ 1）と同時かそれより前に開く（kit/core/predict-steps.mjs。answer-step が 1 以下）
  predictAnswerWithCount: { rule: 'R-steps',
    ja: () => `予想（m-predict）の答えが、人数を数えるステップと同時に出ます。answer-step を ${PREDICT_COUNT_STEP + 1} 以上にして、数えてから答えを開いてください。`,
    en: () => `The prediction (m-predict) shows its answer at the same step as the vote count. Set answer-step to ${PREDICT_COUNT_STEP + 1} or more so the class counts first, then sees the answer.` },
  // 予想（m-predict）の steps が答えのステップ（answer-step）より小さい：プレーヤーはパーツのステップを steps で止めるので、答えが出ない（kit/core/predict-steps.mjs）
  predictAnswerNeverShown: { rule: 'R-steps',
    ja: () => '予想（m-predict）の答えが出ません。steps が answer-step より小さくなっています。steps を answer-step 以上にしてください。',
    en: () => 'The prediction (m-predict) never shows its answer: steps is smaller than answer-step. Set steps to answer-step or more.' },
  narrFormula: { rule: 'R-formula', ja: (a) => `台本が式を読み上げている（「${a.t}」）：記号や演算子を書かず、式の意味を言葉で言う`, en: (a) => `the script reads an equation aloud (“${a.t}”): say what it means in words, without symbols and operators` },
  narrLang: { ja: (a) => `台本の言語（${a.lang}。${a.source === 'voice.json' ? 'voice.json の lang' : '発言の文字から'}）がスライドの言語（${a.deck}）と違う：式の読み上げと長い発言は、発言ごとにその言語の規則で見た`, en: (a) => `the script language (${a.lang}, ${a.source === 'voice.json' ? 'from lang in voice.json' : 'from the text'}) differs from the slide language (${a.deck}): equations read aloud and long turns were checked with the rules of each turn's language` },
  turnLong: { ja: (a) => `1 回の発言が長い（${a.n} ${a.unit}）：2 つの発言か 2 つのステップに分けるとよい`, en: (a) => `a long turn (${a.n} ${a.unit === '字' ? 'characters' : 'words'}): consider splitting it into two turns or two steps` },
  // パーツのデータが合わないスライド：台本とステップの数は、データを直してから確かめ直す（narrMissing・narrOrphan はそのスライドでは出さない）
  narrRecheck: { ja: (a) => `このスライドのパーツ ${(a.comps || []).map((t) => `<${t}>`).join('・')} はデータが合わず描けないので、台本とステップの数はデータを修正してから確認し直す（台本は削除しない）`,
    en: (a) => `the part ${(a.comps || []).map((t) => `<${t}>`).join(', ')} on this slide cannot draw its data, so the script and the step count are checked again after its data is fixed (keep the script)` },
  // a = {step, line, end, range, static, keys, n, concl, target, lines: [{n, text}], comps: [パーツの名前…]}（keys 以下は narration-lint の orphanDetail）
  narrOrphan: { rule: 'R-narr-steps',
    ja: (a) => {
      const L = a.end > a.line ? `${a.line}〜${a.end}` : `${a.line}`;
      if (!a.keys) return `台本の [${a.step}] に当たるステップがスライドにない（narration.md ${L} 行目。このスライドのステップは ${a.range.ja}）：その行を前のステップに移動するか、${a.step === 'concl' ? 'スライドに結論の行 <div class="concl"><span>…</span></div> を追加する（noconcl・static を削除する）' : a.static ? 'static を削除してステップを付ける' : `スライドに data-step="${a.step}" の要素を追加する`}`;
      const add = a.step === 'concl' ? 'スライドに結論の行 <div class="concl"><span>…</span></div> を追加する（noconcl・static を削除する）' : a.static ? 'static を削除してステップを付ける' : `スライドに data-step="${a.step}" の要素を追加する`;
      const lines = (a.lines || []).map((l) => `${l.n} 行目「${l.text.trim()}」`).join('、');
      return `台本の [${a.step}] に当たるステップがスライドにない${a.line ? `（narration.md ${L} 行目）` : ''}。このスライドのステップは${a.static ? 'static なので 0 だけ' : `番号が 0〜${a.n}${a.concl ? ' と結論' : ''}`}で、使えるステップの指定は ${a.keys.map((k) => `[${k}]`).join(' ')}。`
        + `修正の方法：(1) 行の頭の「[${a.step}]」を削除し、その発言を前のステップ [${a.target}] の発言の後ろに続ける（前のステップに合わせる）か、(2) ${add}`
        + (lines ? `。修正する行：${lines}` : '')
        + (a.comps && a.comps.length ? `。このスライドのパーツ ${a.comps.map((t) => `<${t}>`).join('・')} はデータが合わず描けないので、そのステップを数えていない：先にパーツのデータを修正する（R-components）` : '');
    },
    en: (a) => {
      const L = a.end > a.line ? `lines ${a.line}–${a.end}` : `line ${a.line}`;
      if (!a.keys) return `script [${a.step}] has no matching step on the slide (narration.md ${L}; the slide has ${a.range.en}): move the line into an existing step, or ${a.step === 'concl' ? 'add a conclusion line <div class="concl"><span>…</span></div> (remove noconcl / static)' : a.static ? 'remove static and add steps' : `add an element with data-step="${a.step}"`}`;
      const add = a.step === 'concl' ? 'add a conclusion line <div class="concl"><span>…</span></div> to the slide (remove noconcl / static)' : a.static ? 'remove static and add steps' : `add an element with data-step="${a.step}" to the slide`;
      const lines = (a.lines || []).map((l) => `line ${l.n}: “${l.text.trim()}”`).join('; ');
      return `script [${a.step}] has no matching step on the slide${a.line ? ` (narration.md ${L})` : ''}. The slide has ${a.static ? 'only step 0 (static)' : `steps 0–${a.n}${a.concl ? ' and concl' : ''}`}; the valid step labels are ${a.keys.map((k) => `[${k}]`).join(' ')}. `
        + `Fix: (1) delete “[${a.step}]” at the start of the line and append its turns to the previous step [${a.target}] (merge into that step), or (2) ${add}`
        + (lines ? `. Lines to change: ${lines}` : '')
        + (a.comps && a.comps.length ? `. The part ${a.comps.map((t) => `<${t}>`).join(', ')} on this slide cannot draw its data, so its steps are not counted: fix its data first (R-components)` : '');
    } },
  readingExpr: { rule: 'R-reading', ja: (a) => `読みの指定 ${a.t} が式を読んでいる（narration.md ${a.line} 行目）：読みは 1 つの記号か用語だけに付け（{θ|シータ}）、式は意味を言葉で言う`, en: (a) => `the reading ${a.t} reads an expression (narration.md line ${a.line}): give readings to single symbols or terms only ({θ|theta}) and say the relation in words` },
  readingGap: { rule: 'R-reading', ja: (a) => `「${a.t}」に読みがない（narration.md ${a.line} 行目）：${a.first} 行目では {${a.t}|${a.reading}} と読みを付けている。読みは出てくる所ごとに当たるので、ここにも {${a.t}|${a.reading}} と付ける。読みなしで正しく読まれる語なら、{${a.t}|${a.reading}} のほうを削除して ${a.t} にそろえる（かなの読みは抑揚を崩しやすい）`, en: (a) => `“${a.t}” has no reading here (narration.md line ${a.line}): line ${a.first} gives it {${a.t}|${a.reading}}. A reading applies only where it is written, so add {${a.t}|${a.reading}} here too. If the term is read correctly without one, remove the reading at line ${a.first} instead so every occurrence is plain ${a.t} (a kana reading can break the accent)` },
  readingSeveral: { rule: 'R-reading', ja: (a) => `読みの指定 ${a.t} に記号が 2 つ以上ある（narration.md ${a.line} 行目）：記号ごとに分ける（{θ|シータ} と {η|イータ}）`, en: (a) => `the reading ${a.t} covers several symbols (narration.md line ${a.line}): give each symbol its own reading ({θ|theta} and {η|eta})` },
  // ---------------------------------------------------------------- 色・パーツ・強調・モーフ・読み上げ
  palette: { ja: (a) => `パレット：${a.v} ${a.css} = rgb(${a.rgb})${a.ratio ? ` vs --bg → コントラスト ${a.ratio}:1` : ''}`, en: (a) => `palette: ${a.v} ${a.css} = rgb(${a.rgb})${a.ratio ? ` vs --bg → contrast ${a.ratio}:1` : ''}` },
  contrastLow: { rule: 'R-colors', ja: (a) => `${a.v} と --bg のコントラストが低い（${a.ratio}:1 < ${a.min}:1）：テーマの色を修正する（スライドの中で色を書いていれば削除し、テーマの class と変数だけを使う）`, en: (a) => `low contrast between ${a.v} and --bg (${a.ratio}:1 < ${a.min}:1): fix the theme colors (remove any colors written in the slides; use only theme classes and variables)` },
  compOrder: { ja: (a) => `パーツの描画が呼び出し順に依存している（ステップ ${a.k}）：render(k, t) が前の呼び出しの状態に依存しないようにパーツを修正する（docs/contract.md §3）`, en: (a) => `the part draws differently depending on call order (step ${a.k}): make render(k, t) independent of previous calls (docs/contract.md §3)` },
  compOrderDetail: { ja: (a) => `品質チェック（呼び出し順）の詳しい結果（ステップ ${a.k}）：${a.note}`, en: (a) => `quality check details (call order, step ${a.k}): ${a.note}` },
  markMissing: { rule: 'R-marks', ja: (a) => `強調 {mark:${a.id}} の目印がこのスライドにない：目印の要素に id="${a.id}" か data-mark="${a.id}" を付ける（式の一部は \\htmlId{${a.id}}{…}）か、{mark:…} を削除する`, en: (a) => `the emphasis {mark:${a.id}} has no target on this slide: put id="${a.id}" or data-mark="${a.id}" on the element (\\htmlId{${a.id}}{…} in math), or remove the {mark:…}` },
  marks: { ja: (a) => `強調：${a.list}`, en: (a) => `emphasis: ${a.list}` },
  morphNoSrc: { ja: (a) => `モーフの元のスライド「${a.want}」が見つからない：data-morph="元のスライドの id" にするか、空にして前のスライドから`, en: (a) => `the morph source slide “${a.want}” was not found: set data-morph to the slide id of the source slide, or leave it empty for the previous slide` },
  morphNoIds: { ja: (a) => `モーフ：元のスライド「${a.src}」と同じ data-id の要素がない：動かす要素の両方に同じ data-id を付ける（式の一部は \\morph{ID}{…}）`, en: (a) => `morph: no element shares a data-id with the source slide “${a.src}”: give the moving elements the same data-id on both slides (\\morph{ID}{…} in math)` },
  morphPairs: { ja: (a) => `モーフ（「${a.src}」から）：${a.ids}`, en: (a) => `morph (from “${a.src}”): ${a.ids}` },
  morphLater: { ja: (a) => `モーフ：ステップ 0 で見えないので動かさない：${a.ids}`, en: (a) => `morph: not moved because not visible at step 0: ${a.ids}` },
  morphDupSrc: { ja: (a) => `モーフ：元のスライドに data-id「${a.id}」が 2 つ以上ある（初めのものだけを使う）：1 つにする`, en: (a) => `morph: the source slide has data-id “${a.id}” more than once (only the first is used): keep one` },
  morphDupDst: { ja: (a) => `モーフ：data-id「${a.id}」が 2 つ以上ある（初めのものだけを使う）：1 つにする`, en: (a) => `morph: data-id “${a.id}” appears more than once (only the first is used): keep one` },
  imgTooLarge: { ja: (a) => `ファイルに埋め込む画像 ${a.image} が 1 MiB を超えている（${mibOf(a.n)}）：必要な部分を切り抜くか、幅 1600 px ほどの JPEG・WebP で保存する`, en: (a) => `the file’s embedded image ${a.image} is over 1 MiB (${mibOf(a.n)}): crop it or save it as JPEG/WebP about 1600 px wide` },
  imgMeta: { ja: (a) => `ファイルに埋め込む画像 ${a.image} に埋め込み情報（${metaKinds('ja', a.kinds)}）が残っている：元の画像を egatari strip-meta <画像> --replace で外すか、編集アプリの「画像を挿入…」で入れ直す（どちらも画素は変えない）`, en: (a) => `the file’s embedded image ${a.image} still carries embedded information (${metaKinds('en', a.kinds)}): remove it from the original with egatari strip-meta <image> --replace, or insert the image again with Insert image… in the editor (neither changes the pixels)` },
  imgTotal: { ja: (a) => `ファイルに埋め込む画像は ${a.count} 枚、合計 ${mibOf(a.n)}（パーツ自身の画像を除く）`, en: (a) => `the file has ${a.count} embedded ${plural(a.count, 'image')}, totalling ${mibOf(a.n)} (excluding parts' own images)` },
  imgAlt: { ja: (a) => `alt の無い画像が ${a.n} 枚（${a.list}）：内容を alt="…" に書く（飾りなら alt=""）`, en: (a) => `${a.n} ${plural(a.n, 'image')} without alt (${a.list}): describe ${a.n === 1 ? 'it' : 'them'} in alt="…" (alt="" if decorative)` },
  svgName: { ja: (a) => `名前の無い SVG の図が ${a.n} 個：aria-label="…" か <title>…</title> を付ける（飾りなら aria-hidden="true"）`, en: (a) => `${a.n} SVG ${plural(a.n, 'figure')} without a name: add aria-label="…" or <title>…</title> (aria-hidden="true" if decorative)` },
  compName: { ja: (a) => `名前の無いパーツ：${a.list}（読み上げ用に aria-label="…" を付けられる）`, en: (a) => `parts without a name: ${a.list} (an aria-label="…" helps screen readers)` },
  timelineTotal: { ja: (a) => `タイムライン合計：${a.s} 秒（${a.n} ステップ）`, en: (a) => `timeline total: ${a.s} s (${a.n} ${plural(a.n, 'step')})` },
  slideLength: { ja: (a) => `この枚の長さ：${a.s} 秒`, en: (a) => `slide length: ${a.s} s` },
  compLayout: { rule: 'R-fit',
    ja: (a) => `${compName(a, true)}を置く場所が足りない：${a.msg}。パーツを置く場所を広げるか、表示する内容を減らす`,
    en: (a) => `${compName(a, false)} does not have enough room: ${a.msg}. Give the part more space or show less content` },
  // パーツが ctx.report で知らせた見た目の問題（format spec §8.4 の code：range・size・theme ほか）。range（値が表示する範囲の外）は直し方を言う（handoff Issue #40）
  compReport: { rule: 'R-components',
    ja: (a) => (a.code === 'range'
      ? `${compName(a, true)}の値が表示する範囲の外にある：${a.msg}。範囲の属性（xr・yr など）を、値がすべて入るように書く`
      : `${compName(a, true)}からの知らせ：${a.msg}。表示する値や量、テーマの色を確認する`),
    en: (a) => (a.code === 'range'
      ? `${compName(a, false)} has values outside the range it shows: ${a.msg}. Set its range attributes (such as xr and yr) so that every value fits`
      : `${compName(a, false)} reports a problem: ${a.msg}. Check the values, the amount of content and the theme colours`) },
  compData: { rule: 'R-components',
    ja: (a) => `${compName(a, true)}のデータが合わない：${compWhat(a, true)}${compHow(a, true) ? `。${compHow(a, true)}` : ''}`,
    en: (a) => `${compName(a, false)} has data it cannot draw: ${compWhat(a, false)}${compHow(a, false) ? `. Write it like this: ${compHow(a, false)}` : ''}` },
  // データの項目を属性に書いた（kit/core/layout-scan.mjs）：パーツは読まないので、その項目は描かれない
  partDataAttr: { rule: 'R-components',
    ja: (a) => `${compName(a, true)}は属性 ${a.attrs.join('・')} を読まないので、その内容は表示されない。${a.fields.length ? `${a.fields.join('・')} は属性ではなくデータの項目：` : ''}子の <script type="application/json"> の JSON に書く${a.fields.length ? `（{…, "${a.fields[0]}": …}）` : ''}`,
    en: (a) => `${compName(a, false)} does not read the ${plural(a.attrs.length, 'attribute')} ${a.attrs.join(', ')}, so that content is not shown. ${a.fields.length ? `${a.fields.join(', ')} ${a.fields.length === 1 ? 'is a data field, not an attribute' : 'are data fields, not attributes'}: write ${a.fields.length === 1 ? 'it' : 'them'}` : 'Write it'} in the JSON of the child <script type="application/json">${a.fields.length ? ` ({…, "${a.fields[0]}": …})` : ''}` },
  // 閉じていない <script>（kit/core/script-unclosed.mjs、handoff #96）：後ろのスライドが <script> の中の文字になる。見出しは 4 つまで並べる
  scriptUnclosed: { rule: 'R-components',
    ja: (a) => `${a.line} 行目の <script> に </script> がない。そのため後ろの${a.n ? `スライド ${a.n} 枚（${(a.headings || []).slice(0, 4).map((h) => quoteJa(h || '見出しなし')).join('')}${a.n > 4 ? '…' : ''}）` : 'すべて'}が <script> の中の文字になり、スライドとして読めない（台本の節も結べない）。<script> の中身（JSON など）のすぐ後ろに </script> を書く`,
    en: (a) => `the <script> on line ${a.line} has no </script>. So ${a.n ? `the ${a.n === 1 ? '' : `${a.n} `}${plural(a.n, 'slide')} after it (${(a.headings || []).slice(0, 4).map((h) => `“${h || 'no heading'}”`).join(', ')}${a.n > 4 ? ', …' : ''}) ${a.n === 1 ? 'is' : 'are'}` : 'everything after it is'} read as script text, ${a.n === 1 ? 'not as a slide (and its section in narration.md matches no slide)' : 'not as slides (and their sections in narration.md match no slide)'}. Write </script> right after the script's content (the JSON)` },
  consoleError: { ja: (a) => `コンソールエラー：${a.e}（スライドのパーツやスクリプトを修正する）`, en: (a) => `console error: ${a.e} (fix the slides’ part or script)` },
};

// ---------------------------------------------------------------- パーツのデータ（kit/deck.js の DECK.componentErrors。形は kit/shape.js）
// a = {tag, label, index, kind, path, why, expected, got, key, near, keys, attrKeys, arrayKey, inner, msg, attr, dataLike, shape, example}
function compWhat(a, ja) {
  const p = (x) => (x ? x + (ja ? ' ' : '') : ja ? 'データ全体' : 'the data');
  const innerOf = (i) => (!i ? '' : i.why === 'unknown'
    ? (ja ? `${a.arrayKey}${i.path} の欄「${i.key}」はない${i.near ? `（${i.near} と書く）` : ''}` : `${a.arrayKey}${i.path}: there is no field “${i.key}”${i.near ? ` (write ${i.near})` : ''}`)
    : (ja ? `${a.arrayKey}${i.path} も違う（${i.expected} のはずが ${i.got}）` : `${a.arrayKey}${i.path} is also wrong (expected ${i.expected}, got ${i.got})`));
  switch (a.kind) {
    case 'shape':
      if (a.why === 'required') return ja ? `${p(a.path.replace(/\.?[^.[\]]+$/, ''))}に欄 ${a.key} がない（${a.expected}）` : `${p(a.path.replace(/\.?[^.[\]]+$/, ''))} has no field ${a.key} (${a.expected})`;
      if (a.why === 'unknown') return ja ? `欄「${a.path}」はない${a.near ? `（${a.near} のこと？）` : ''}。使える欄：${a.expected}` : `there is no field “${a.path}”${a.near ? ` (did you mean ${a.near}?)` : ''}; the fields are: ${a.expected}`;
      if (a.why === 'anyOf') return ja ? `${p(a.path)}に ${a.expected} のどちらかが要る（今は ${a.got}）` : `${p(a.path)} needs ${a.expected} (it is ${a.got})`;
      if (a.why === 'minItems') return ja ? `${p(a.path)}は ${a.n} 個以上要る（今は ${a.got}）` : `${p(a.path)} needs at least ${a.n} ${plural(a.n, 'item')} (it is ${a.got})`;
      if (a.why === 'maxItems') return ja ? `${p(a.path)}は ${a.n} 個まで（今は ${a.got}）` : `${p(a.path)} takes at most ${a.n} ${plural(a.n, 'item')} (it is ${a.got})`;
      if (a.keys && a.keys.length) {
        // 配列のはずが object：{"series": [...], "xr": [...]} のような形
        const extra = [];
        if (a.arrayKey) extra.push(ja ? `「${a.arrayKey}」という欄はない。その中の配列そのものをデータにする` : `“${a.arrayKey}” is not a field: make the array inside it the data itself`);
        if (a.attrKeys && a.attrKeys.length) extra.push(ja ? `${a.attrKeys.join('・')} は JSON ではなく <${a.tag}> の属性に書く（${a.attrKeys[0]}="…"）` : `${a.attrKeys.join(', ')} are attributes of <${a.tag}>, not JSON fields (${a.attrKeys[0]}="…")`);
        if (a.inner) extra.push(innerOf(a.inner));
        return ja ? `${p(a.path)}は配列（${a.expected}）のはずが ${a.got}${extra.length ? '：' + extra.join('。') : ''}` : `${p(a.path)} must be an array (${a.expected}) but is ${a.got}${extra.length ? ': ' + extra.join('; ') : ''}`;
      }
      return ja ? `${p(a.path)}は ${a.expected} のはずが ${a.got}` : `${p(a.path)} must be ${a.expected} but is ${a.got}`;
    case 'missing': return ja ? 'データ（子の <script type="application/json">）がない' : 'there is no data (child <script type="application/json">)';
    case 'json': return ja ? `データの JSON が読めない（${a.msg}）。JSON の書き方（" で囲んだ名前、最後の , なし）に修正する` : `the data is not valid JSON (${a.msg}): fix the JSON syntax (quoted names, no trailing commas)`;
    case 'attrJson': return ja ? `属性 ${a.attr} の値が JSON として読めない（${a.msg}）` : `the attribute ${a.attr} is not valid JSON (${a.msg})`;
    case 'attr': return ja ? `属性 ${a.attr}${a.path ? ` の ${a.path}` : ''} は ${a.expected} のはずが ${a.got}` : `the attribute ${a.attr}${a.path ? ` at ${a.path}` : ''} must be ${a.expected} but is ${a.got}`;
    case 'notText': return ja ? 'このパーツは JSON ではなく、要素の中に字で書く' : 'this part is written as text inside the element, not as JSON';
    case 'empty': return ja ? '要素の中に字がない' : 'there is no text inside the element';
    case 'notLinks': return ja ? 'このパーツは JSON ではなく、子のリンク <a href> で書く' : 'this part is written as child <a href> links, not as JSON';
    case 'noLinks': return ja ? '子のリンク <a href> がない' : 'there are no child <a href> links';
    // パーツが ctx.report で知らせた（format spec §8.4。code は data・attr・error など。msg はパーツの言葉で [名前] から始まる）
    case 'report': return ja ? `パーツが知らせた（${a.code}）：${a.msg}` : `the part reported (${a.code}): ${a.msg}`;
    default: return a.dataLike
      ? (ja ? `パーツが描けずに止まった（${a.msg}）。データの形がパーツの形と合っていないときに出る誤り` : `the part stopped while drawing (${a.msg}); this usually means the data does not have the part’s shape`)
      : (ja ? `パーツが描けずに止まった（${a.msg}）` : `the part stopped while drawing (${a.msg})`);
  }
}
function compHow(a, ja) {
  const ex = a.example ? (ja ? `例：${a.example}` : `example: ${a.example}`) : '';
  if (a.kind === 'attr' || a.kind === 'attrJson') return ex ? (ja ? `例：${a.attr}='${a.example}'` : `example: ${a.attr}='${a.example}'`) : '';
  if (a.shape) return ja ? `データの形は ${a.shape}${ex ? `。${ex}` : ''}` : `the data is ${a.shape}${ex ? `; ${ex}` : ''}`;
  return ex;
}
// 本文のはみ出しの原因がパーツのとき（a.part。kit/core/layout-scan.mjs）、そのパーツを言う（backlog #196）
function partNote(a, ja) {
  if (!a.part) return '';
  return ja ? `。はみ出しているのは${compName(a.part, true)}` : `; ${compName(a.part, false)} sticks out`;
}
function compName(a, ja) {
  const n = a.index > 0 ? (ja ? `（${a.index + 1} 個目）` : ` (#${a.index + 1})`) : '';
  return ja ? `パーツ <${a.tag}>${n}${a.label ? `「${a.label}」` : ''}` : `the part <${a.tag}>${n}${a.label ? ` “${a.label}”` : ''}`;
}

// 知らせの規格の名前（なければ null）。rule は文字列か、値 a から決める関数
export function ruleOf(code, a = {}) {
  const m = MESSAGES[code];
  const r = m && (typeof m.rule === 'function' ? m.rule(a) : m.rule);
  return r || null;
}

// 描き方の揺れとして通した描き比べの説明（指摘ではない。kit/check.mjs の --json の renderNoise。backlog #210）
// image：上限を超えたが、違う画素がどれもパーツのラスター画像の上だったもの（handoff #144）
// edge：上限を超えたが、数がパーツの図形の縁の画素の 2 % 以下で、わずかにずれた縁で説明できたもの（handoff #178）
const RENDER_NOISE = {
  ja: (a) => a.image
    ? `パーツの描画の揺れを許した（ステップ ${a.k}）：2 回の描画でパーツの DOM はバイトまで同じで、違う画素 ${a.n} 個は上限 ${a.cap} を超えるが、${a.faint ? `縁から遠いわずかな違いの ${a.faint} 個（ばらばらで、各チャンネル 24/255 以下）のほかは` : ''}どれも縁にあり、どれもパーツのラスター画像（<img>・SVG の <image>。置き場所は 2 回で同じ）の上にある（画像を縮めて描くときの揺れで、呼び出し順への依存ではない。kit/render-compare.mjs）`
    : `パーツの描画の揺れを許した（ステップ ${a.k}）：2 回の描画でパーツの DOM はバイトまで同じで、違う画素 ${a.n} 個は${a.faint ? `、縁から遠いわずかな違いの ${a.faint} 個（ばらばらで、各チャンネル 24/255 以下）のほかは` : ''}どれも図形の縁にあり、上限 ${a.cap}${a.edge ? `（パーツの図形の縁の画素 ${a.edges} 個の 2 %。ずれた縁で説明できない画素は ${a.interpMiss} 個で 1 割以下）` : ''} 以下（描き方のアンチエイリアスの揺れで、呼び出し順への依存ではない。kit/render-compare.mjs）`,
  en: (a) => a.image
    ? `renderer noise accepted (step ${a.k}): the part DOM was byte-identical in both renders and the ${a.n} differing ${plural(a.n, 'pixel')}, over the cap of ${a.cap}, all lie on edges${a.faint ? ` except ${a.faint} isolated faint ${plural(a.faint, 'pixel')} (each channel ≤ 24/255)` : ''} and all on raster images of the part (<img> or SVG <image>, in the same place in both renders) (scaled-image sampling noise, not call-order dependence; kit/render-compare.mjs)`
    : `renderer noise accepted (step ${a.k}): the part DOM was byte-identical in both renders and the ${a.n} differing ${plural(a.n, 'pixel')} all lie on shape edges${a.faint ? ` except ${a.faint} isolated faint ${plural(a.faint, 'pixel')} (each channel ≤ 24/255)` : ''}, within the cap of ${a.cap}${a.edge ? ` (2 % of the part's ${a.edges} edge pixels; ${a.interpMiss} not explained by a slightly shifted edge, at most 10 %)` : ''} (anti-aliasing noise, not call-order dependence; kit/render-compare.mjs)`,
};
export const renderNoiseMessage = (lang, a = {}) => (lang === 'en' ? RENDER_NOISE.en : RENDER_NOISE.ja)(a);

export function message(lang, code, a = {}) {
  const m = MESSAGES[code];
  if (!m) return code;
  const t = (lang === 'en' ? m.en : m.ja)(a);
  const rule = ruleOf(code, a);
  // 規格の名前は、言葉の中に書いていなければ最後に添える
  return rule && !t.includes(rule) ? t + (lang === 'en' ? ` (${rule})` : `（${rule}）`) : t;
}

// パーツの見た目の知らせ（§8.4）。データ・属性・例外は componentErrors が別に扱う。
export function partReportFinding(r) {
  if (!r || r.kind !== 'report' || ['data', 'attr', 'error'].includes(r.code)) return null;
  return { slide: r.slide, sev: 'warn', code: r.code === 'layout' ? 'compLayout' : 'compReport', a: r };
}
