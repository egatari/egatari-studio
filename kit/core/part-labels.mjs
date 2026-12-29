// 部品の画面の名前と絵と 1 行の説明（新規作成 ④ のパーツの一覧）。
// 名前の正本は部品庫 2.x の既定のカタログ（components2.lock.json の default）の manifest の display（vendor/components-2/manifest-<版>.json）。
// ブラウザでは manifest を読めないので、npm run gen（tools/make-llm-guide.mjs の displayOf）が kit/core/llm-pack-data.mjs の tiers.parts.<タグ>.display に写す
// （npm run gen:check が古い写しを見つけ、tools/part-labels-check.mjs が名前と manifest を比べる）。
// ここに置くのは、絵（icon。app/llm.js の ICONS の名前）と 1 行の説明（desc）と、manifest に display のない部品の名前（ja・en）だけ。
// 表にない部品は、名前は display（なければ m-… のまま）、絵は汎用（部品庫に部品が増えたら、ここに 1 行足す）
//   PART_LABELS                 {タグ: {ja, en, icon, desc: {ja, en}}}（desc：新規作成 ④ のパーツの一覧の 1 行の説明。何を描くか）
//   partLabel(tag, lang)        → 画面の名前
//   partDesc(tag, lang)         → 1 行の説明（表にない部品は ''）
//   partIcon(tag)               → 絵の名前
//   standardParts(lang)         → 標準パーツ（FREE_CORE。無料のプランの共通の本体が説明する部品）の名前の並び
//   partOrder(tags)             → 並べる順（標準パーツ、それから表の順）
import { FREE_CORE } from './llm-pack-assemble.mjs';
import { PACK } from './llm-pack-data.mjs';

// manifest の display：{タグ: {ja, en}}
export const MANIFEST_NAMES = Object.freeze(Object.fromEntries(Object.entries((PACK.tiers && PACK.tiers.parts) || {})
  .filter(([, x]) => x.display).map(([t, x]) => [t, Object.freeze({ ja: x.display.ja, en: x.display.en })])));

// 絵と説明（と、display のない部品の名前）
const LOCAL = {
  'm-bars': { ja: '棒グラフ', en: 'Bar chart', icon: 'bars', desc: { ja: '棒の長さで量を比べる', en: 'Compares amounts by bar length' } },
  'm-flow': { ja: '流れ図', en: 'Flow diagram', icon: 'flow', desc: { ja: '手順や工程を矢印でつなぐ', en: 'Steps of a process joined by arrows' } },
  'm-menu': { ja: '目次', en: 'Contents', icon: 'menu', desc: { ja: 'スライドへのリンクを並べた目次', en: 'A contents page of links to slides' } },
  'm-curves': { ja: '折れ線グラフ', en: 'Line chart', icon: 'line', desc: { ja: '時間とともに変わる量を線で', en: 'Values that change over time, as lines' } },
  'm-kpi': { ja: '数字のカード', en: 'Key numbers', icon: 'kpi', desc: { ja: '大事な数字を大きく見せる', en: 'Shows one important number, large' } },
  'm-quad': { ja: 'マトリックス', en: 'Matrix', icon: 'matrix', desc: { ja: '2 つの軸で 4 つに分けて置く', en: 'Places items in four quadrants on two axes' } },
  'm-compare': { ja: '比べる表', en: 'Comparison table', icon: 'compare', desc: { ja: '2 つ（3 つまで）を並べて項目ごとに比べる', en: 'Compares two (or three) side by side, row by row' } },
  'm-pie': { ja: '円グラフ', en: 'Pie chart', icon: 'part', desc: { ja: '全体の中の割合', en: 'Shares of a whole' } },
  'm-cycle': { ja: '循環', en: 'Cycle', icon: 'cycle', desc: { ja: 'くり返す流れを輪にする', en: 'Stages that repeat, in a ring' } },
  'm-fishbone': { ja: '特性要因図', en: 'Fishbone diagram', icon: 'cause', desc: { ja: '結果に効く原因を魚の骨の形に', en: 'Causes of a result, as a fishbone' } },
  'm-scatter': { ja: '散布図', en: 'Scatter plot', icon: 'scatter', desc: { ja: '2 つの量の関係を点で', en: 'How two quantities relate, as dots' } },
  'm-timeline': { ja: '年表', en: 'Timeline', icon: 'timeline', desc: { ja: '出来事や期間を時間の軸に並べる', en: 'Events and periods along a time axis' } },
  'm-tree': { ja: '階層の木', en: 'Tree', icon: 'tree', desc: { ja: '上から枝分かれする階層や分類', en: 'A hierarchy or classification, branching down' } },
  'm-venn': { ja: 'ベン図', en: 'Venn diagram', icon: 'venn', desc: { ja: '集合の重なり', en: 'How sets overlap' } },
  'm-collect': { ja: '回答のまとめ', en: 'Grouping answers', icon: 'collect', desc: { ja: '回答をまとめて分ける', en: 'Gathers answers and sorts them into groups' } },
  'm-sweep': { ja: 'パラメータを動かす', en: 'Parameter sweep', icon: 'sweep', desc: { ja: 'パラメータを動かして関数の形の変化を見せる', en: 'Moves a parameter to show how a function changes' } },
  'm-market': { ja: '市場規模の円', en: 'Market size circles', icon: 'market', desc: { ja: '市場規模（TAM・SAM・SOM）を入れ子の円で', en: 'Market size (TAM, SAM, SOM) as nested circles' } },
  'm-kanbun': { ja: '漢文', en: 'Kanbun', icon: 'kanbun', desc: { ja: '返り点を付けて訓読の順にたどり、書き下す', en: 'Return marks, reading order and the rendered text' } },
  'm-kobun': { ja: '古文', en: 'Kobun', icon: 'kobun', desc: { ja: '語に切って品詞を色分けし、現代語訳と並べる', en: 'Words split and coloured by part of speech, with a modern translation' } },
  'm-gendai': { ja: '現代文の読解', en: 'Modern text reading', icon: 'gendai', desc: { ja: '傍線・指す内容への矢印・段落の役割を図にする', en: 'Underlines, arrows to what words refer to, and paragraph roles' } },
  'm-codetree': { icon: 'codetree', desc: { ja: 'ハフマン木で 0 と 1 の並びを復号する', en: 'Decodes a string of 0s and 1s with a Huffman tree' } },
  'm-map-japan': { ja: '日本地図', en: 'Map of Japan', icon: 'map', desc: { ja: '都道府県を塗り分け、点や矢印を置く', en: 'Prefectures shaded, with points and arrows' } },
  'm-predict': { ja: '予想と答え', en: 'Predict and check', icon: 'predict', desc: { ja: '予想を聞いてから答えを見せる', en: 'Asks for a guess, then shows the answer' } },
  'm-timer': { ja: 'タイマー', en: 'Timer', icon: 'timer', desc: { ja: '演習やグループワークの残り時間', en: 'Time left for an exercise or group work' } },
  'm-hist': { ja: 'ヒストグラム', en: 'Histogram', icon: 'hist', desc: { ja: 'データの分布を柱で', en: 'The distribution of data, as columns' } },
  'm-boxplot': { ja: '箱ひげ図', en: 'Box plot', icon: 'boxplot', desc: { ja: '分布を箱とひげで比べる', en: 'Compares distributions with boxes and whiskers' } },
  'm-seq': { ja: '分布の更新', en: 'Updating distribution', icon: 'dist', desc: { ja: '観測を加えるたびに分布が変わるようす', en: 'A distribution updated with each observation' } },
  'm-hissan': { ja: '筆算', en: 'Column arithmetic', icon: 'hissan', desc: { ja: '筆算を 1 けたずつ', en: 'Column arithmetic, one digit at a time' } },
  'm-numberline': { ja: '数直線', en: 'Number line', icon: 'numberline', desc: { ja: '数の位置と動きを数直線に', en: 'Numbers and moves on a number line' } },
  'm-tape': { ja: 'テープ図', en: 'Tape diagram', icon: 'tape', desc: { ja: '量の関係をテープ図・線分図で', en: 'Quantities as tape or line diagrams' } },
  'm-kakijun': { ja: '書き順', en: 'Stroke order', icon: 'kakijun', desc: { ja: 'かなの書き順を 1 画ずつ', en: 'Stroke order of kana, one stroke at a time' } },
  'm-keyboard': { ja: '鍵盤', en: 'Keyboard', icon: 'keyboard', desc: { ja: '鍵盤で音階や和音を示す', en: 'Scales and chords on a piano keyboard' } },
  'm-syntax': { ja: '英文の構造', en: 'Sentence structure', icon: 'syntax', desc: { ja: '英文の S V O C M と句・節', en: 'S V O C M, phrases and clauses of a sentence' } },
  'm-heatmap': { ja: 'ヒートマップ', en: 'Heatmap', icon: 'heatmap', desc: { ja: '表の値を色の濃さで', en: 'Values in a grid, as shades' } },
  'm-map-world': { ja: '世界地図', en: 'World map', icon: 'mapworld', desc: { ja: '国や地域を塗り分け、点や矢印を置く', en: 'Countries shaded, with points and arrows' } },
  'm-cards': { ja: 'カード', en: 'Cards', icon: 'menu', desc: { ja: 'アイコン付きのカードを並べて 1 枚ずつ出す', en: 'Cards with icons, shown one at a time' } },
  'm-score': { ja: '楽譜', en: 'Score', icon: 'keyboard', desc: { ja: '五線譜を 1 音ずつ出して鳴らす', en: 'Staff notation, one note at a time, with sound' } },
  'm-particles': { icon: 'cycle', desc: { ja: '粒子の動きで、状態や変化の仕組みを見せる', en: 'Particles in motion, showing how a state or a change works' } },
  'm-orbit': { ja: '月の満ち欠け', en: 'Moon phases', icon: 'cycle', desc: { ja: '月の位置と見える形を並べて動かす', en: 'The Moon’s position and its visible shape, moving together' } },
  'm-molecule': { icon: 'other', desc: { ja: '分子の立体の模型を、ステップごとに向きを変えて見せる', en: 'A 3D ball-and-stick model of a molecule, turned to a new view at each step' } },
  'm-mapping': { icon: 'dist', desc: { ja: '実験の結果を数値に対応させ、確率分布を作る', en: 'Maps outcomes to numbers and builds a probability distribution' } },
  'm-sampling': { icon: 'collect', desc: { ja: '母集団から標本を取り、標本分布を積み上げる', en: 'Draws samples from a population and builds up the sampling distribution' } },
  'm-ci': { icon: 'boxplot', desc: { ja: '区間を重ね、母平均を含む割合で信頼水準を示す', en: 'Repeated intervals; the share that contains the mean shows the confidence level' } },
  'm-folds': { icon: 'matrix', desc: { ja: 'k 分割交差検証のフォールドを順に替え、誤差と平均を示す', en: 'Rotates the validation fold and shows each error and the mean' } },
  'm-balance': { icon: 'numberline', desc: { ja: '確率の重りを置き、期待値でつり合う様子を示す', en: 'Probabilities as weights that balance at the expected value' } },
  'm-callout': { icon: 'callout', desc: { ja: '画面の画像に番号を置き、手順を 1 つずつ説明する', en: 'Numbered marks on a screenshot, explained one step at a time' } },
  'm-checklist': { icon: 'checklist', desc: { ja: '確かめる項目に 1 つずつ ✓ を付ける', en: 'Items to check, ticked one at a time' } },
  'm-diverge': { icon: 'waterfall', desc: { ja: '基準から増減を積み上げ、合計まで見せる', en: 'Increases and decreases stacked from a baseline to the total' } },
  'm-code': { icon: 'syntax', desc: { ja: '短いコードを行ごとに説明し、出力を見せる', en: 'Explains short code line by line, then shows the output' } },
  'm-network': { icon: 'tree', desc: { ja: 'グラフの探索や最短経路を、頂点と辺の上で 1 ステップずつ', en: 'Graph search and shortest paths, one step at a time on nodes and edges' } },
  'm-nnet': { icon: 'flow', desc: { ja: 'ニューラルネットの順伝播を層ごとに計算して見せる', en: 'A neural network’s forward pass, computed layer by layer' } },
  'm-classify2d': { icon: 'scatter', desc: { ja: '2 次元の点と、分類の領域・境界をモデルの出力どおりに', en: 'Points in 2-D with a classifier’s regions and boundaries, as the model output them' } },
  'm-contour': { icon: 'heatmap', desc: { ja: '2 変数の関数の等高線と勾配、勾配降下法の道', en: 'Contours of a two-variable function, its gradient and a descent path' } },
  'm-ctable': { icon: 'compare', desc: { ja: '分散分析表・分割表を計算のステップごとに埋める', en: 'ANOVA and contingency tables, filled in step by step' } },
  'm-vector': { icon: 'matrix', desc: { ja: '平面のベクトルと 2 × 2 の行列の変換を 1 ステップずつ', en: 'Plane vectors and 2 × 2 matrix maps, one step at a time' } },
  'm-contrast': { icon: 'compare', desc: { ja: '問いごとに従来の答えと本研究の答えを並べて、研究の位置づけを示す', en: 'Positions the work by setting earlier answers and this work side by side, question by question' } },
  'm-matrix': { icon: 'compare', desc: { ja: '研究の位置づけを、2 本の軸の表か研究 × 要素の表でステップごとに埋める', en: 'Positions studies in a two-axis table or a studies × elements table, filled step by step' } },
  'm-scroll': { icon: 'timeline', desc: { ja: '縦に長い図を枠に入れ、ステップごとに決めた所までスクロールする', en: 'A tall figure in a fixed frame, scrolled to set places step by step' } },
  // パーツ集 2.24.0
  'm-construct': { icon: 'other', desc: { ja: 'コンパスと定規の作図を 1 手ずつ見せる。点を動かしても変わらない量も示す', en: 'Compass-and-straightedge constructions, one move at a time, and what stays the same as a point moves' } },
  'm-numeric': { icon: 'predict', desc: { ja: '数を入力して答える問い。答えのステップで正解と比べる', en: 'A question answered by typing a number, checked at the answer step' } },
  'm-order': { icon: 'checklist', desc: { ja: 'カードを正しい順に並べ替える問い', en: 'A question answered by putting cards in the right order' } },
  // パーツ集 2.25.0
  'm-fieldmap': { icon: 'flow', desc: { ja: '書類の欄と入力の画面の欄を、番号と線で 1 組ずつ結ぶ', en: 'Joins a field on a document to its field on the input screen, one numbered pair at a time' } },
  'm-focus': { icon: 'callout', desc: { ja: '画面の画像や大きな図の一部へ、ステップごとに寄る', en: 'Zooms in on parts of a screenshot or large figure, one place per step' } },
  // パーツ集 2.29.0
  'm-chat': { icon: 'chat', desc: { ja: '会話を 1 行ずつ、吹き出しで見せる', en: 'A conversation in speech balloons, one line at a time' } },
  'm-chat-choice': { icon: 'chat', desc: { ja: '会話の途中で次に言うことを選び、その後の会話を見比べる', en: 'Choose what to say next in a conversation and compare how it goes on' } },
  'm-model3d': { icon: 'other', desc: { ja: '3D モデルのファイル（.glb・.stl）を、向きを変え、分け、切って見せる', en: 'A 3D model from a file (.glb, .stl), turned, pulled apart or cut step by step' } },
};
// 名前は manifest の display を先に。display だけあって表にない部品も名前を出す（絵は汎用）
export const PART_LABELS = Object.freeze(Object.fromEntries([...Object.keys(LOCAL), ...Object.keys(MANIFEST_NAMES).filter((t) => !LOCAL[t])]
  .map((t) => [t, Object.freeze({ icon: 'other', ...LOCAL[t], ...MANIFEST_NAMES[t] })])));
export const partLabel = (tag, lang) => (PART_LABELS[tag] ? PART_LABELS[tag][lang === 'ja' ? 'ja' : 'en'] : tag);
export const partDesc = (tag, lang) => (PART_LABELS[tag] && PART_LABELS[tag].desc ? PART_LABELS[tag].desc[lang === 'ja' ? 'ja' : 'en'] : '');
export const partIcon = (tag) => (PART_LABELS[tag] ? PART_LABELS[tag].icon : 'other');
export const standardParts = (lang) => FREE_CORE.map((t) => partLabel(t, lang));
// 並べる順：標準パーツ（FREE_CORE）、それから表の順（表にない部品は最後に名前の順）
const ORDER = [...FREE_CORE, ...Object.keys(PART_LABELS).filter((t) => !FREE_CORE.includes(t))];
export const partOrder = (tags) => [...tags].sort((a, b) => {
  const i = ORDER.indexOf(a), j = ORDER.indexOf(b);
  return (i < 0 ? ORDER.length : i) - (j < 0 ? ORDER.length : j) || (a < b ? -1 : a > b ? 1 : 0);
});
