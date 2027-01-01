// 品質チェックのコマンド版（kit/check.mjs）と編集アプリ（app/frame-shim.js・app/main.js・app/llm.js）の揃え方。tools/test-check-parity.mjs が使う
// コマンド版が出す code は、ここの CLI_ONLY にない限り、同じ教材で編集アプリも出す（v0.6.9：rawMath がコマンド版だけにあり、
// 規格の担当の評価は通るのに、Studio の利用者には見えず修正依頼にも入らなかった）。Node にもブラウザにも依存しない
//   IN_EDITOR        編集アプリの品質チェックがコマンド版と同じ名前で出す code（kit/check-messages.mjs の MESSAGES のキー）
//   CLI_ONLY         コマンド版だけの code → そのわけ（1 行）。前方一致の印は CLI_ONLY_PREFIX
//   MESSAGES のキーは、IN_EDITOR・CLI_ONLY（と CLI_ONLY_PREFIX）・EDITOR_ALIAS と BUILD_WARN の行き先の、ちょうど 1 つに入る（tools/test-check-parity.mjs の 0.）。
//   新しい code を足したら、どれかに入れないと試験が落ちる（v0.6.9：rawMath がどこにも入らないまま、コマンド版だけにあった）
//   EDITOR_ALIAS     編集アプリが前からの名前で出す code → コマンド版の code
//   BUILD_WARN       編集アプリが品質チェックの板の「組み立ての警告」（S.warn）に出すもの：コマンド版の code → その警告の行の形
//   cliOnly(code)    わけ（CLI_ONLY か CLI_ONLY_PREFIX）か null
export const IN_EDITOR = Object.freeze([
  // 原稿の文字列から（kit/core/check-source.mjs）
  'slideId', 'legacyDataKey', 'legacyIndex', 'legacyColorClass', 'legacyStepAttr', 'legacyLectureMode', 'stepStyleLost', 'colorOutside', 'narrHeadingDiffers',
  'kickerLong', 'kickerPlace', 'kickerSlide', 'motionLoop',
  'cautionEmpty', 'cautionLabel',
  // しおり（kit/core/bookmark.mjs）
  'bookmarkDup', 'bookmarkLong',
  // 縦と横の入れ替わり（kit/core/tate-mix.mjs）
  'tateMixed',
  // 閉じていない <script>（kit/core/script-unclosed.mjs）
  'scriptUnclosed',
  // 組み立てた文書の埋め込み画像から（kit/core/image-size.mjs）
  'imgTooLarge', 'imgTotal',
  // 組み立てた文書の埋め込み画像の Exif・XMP など（kit/core/image-meta-check.mjs）
  'imgMeta',
  'narrNote', 'narrSpeaker', 'narrLangSpan', 'narrLangSpanSame', 'narrFormula', 'turnLong', 'narrLang', 'predictAnswerWithCount', 'predictAnswerNeverShown',
  // app/main.js・app/llm.js（作業場所の原稿と台本から）
  'refVoice', 'audioStale', 'narrPlaceholder', 'templateText', 'readingExpr', 'readingSeveral', 'readingGap',
  // 体裁の検査（kit/core/layout-scan.mjs。bodyBottom・bodyRight は EDITOR_ALIAS）
  'titleLong', 'titleLongEn', 'titleColon', 'tateTitle', 'conclLong', 'conclLongEn', 'conclOverflow', 'tateBodyHead', 'bodyConclCol', 'bodyLeft',
  'smallText', 'smallSvgText', 'textClipped', 'svgTextOut', 'svgTextBox', 'outsideBody', 'partSvgOut', 'colOverflow', 'textOffSlide', 'textOverlap', 'cellWordBreak', 'bodyLong', 'bodyAreaMoved',
  'secHeading', 'textContrast', 'cardsHint',
  // 拡張 cast の face の顔の四角の中の本文（kit/core/layout-scan.mjs。handoff #142 の 3）
  'castHeadBody',
  // 描いた図の形（kit/core/geometry-check.mjs。R-geometry）
  'geoEdgeThroughBox', 'geoLineOverLabel', 'geoLabelOverlap', 'geoLabelOutsideBox', 'geoOutsideFrame', 'geoBadMarkName', 'geoClippedStroke', 'geoTateSlides',
  // プレビューの中（app/frame-shim.js）
  'themeMetricsDrift', 'metricsFontLoad', 'fontNotEmbedded', 'desuMasu', 'rawMath', 'katexError', 'punctMixed', 'narrRecheck',
  'linkEmpty', 'linkUnknown', 'linkNumberRange', 'linkNoConcl', 'linkStepRange', 'linkBadStep', 'linkNumber', 'linkNoId', 'linkCount',
  'markMissing', 'markEffect', 'markOption', 'markLabelEmpty', 'markLabelLong', 'markLabelLaser', 'markLabelPlace', 'morphNoSrc', 'morphNoIds', 'morphPairs', 'morphLater', 'morphDupSrc', 'morphDupDst', 'imgAlt', 'svgName', 'compName',
  'compLayout', 'compReport', 'compData', 'partDataAttr', 'consoleError',
  // 1.x の形のパーツ（kit/core/legacy-parts.mjs。組み立ての stats.legacyParts から。handoff #121 の 2）
  'partsLibrary1', 'legacyLocalPart', 'legacyPartApi',
  // 拡張 cast（kit/core/cast.mjs。組み立ての stats.castFindings から。台本の {face:…} は kit/core/check-source.mjs。handoff #142 の 1）
  'castInvalid', 'castImageMissing', 'castImageType', 'castImageTooLarge', 'castImageSize', 'castTotal', 'castLarge', 'castNoCredit', 'castSpeakerUnknown', 'narrFaceNoCast', 'narrFace', 'narrFaceUnknown',
]);
export const CLI_ONLY = Object.freeze({
  balance: 'needs screenshots: it rasterizes the slide body to find the centre of mass (kit/fill-scan.mjs)',
  compOrder: 'needs screenshots: reopens the deck and compares renders of every component step in two orders (slow)',
  compOrderDetail: 'detail line of compOrder (screenshots)',
  step0: 'info listing of what each slide shows at step 0, for reviewers; not a problem to fix',
  palette: 'info listing of the colour roles; the contrast findings themselves run in the editor (contrast)',
  marks: 'info listing of the marks per step; markMissing runs in the editor',
  timelineTotal: 'info listing of the deck length; not a problem to fix',
  slideLength: 'info listing of the slide lengths; not a problem to fix',
  fontNotCovered: 'info; measured on the subset fonts of the command-line build (the editor preview is not subset; saving warns with font-fallback)',
  linkFileMissing: 'needs the filesystem: checks that a linked file exists next to the deck',
  fontsExtraMissing: 'needs the @egatari/fonts-extra npm package on disk; the editor bundles its fonts',
  extensionVersion: 'info; reads extension versions from egatari.json on disk',
  keyLike: 'scans configuration files on disk for possible API keys',
  'component-requires-missing': 'the build stops; the editor shows the same message as a build error',
  'component-not-in-catalogue': 'the build stops; the editor shows the same message (catalogueMessage) as a build error',
});
// 添付（attachments/）：編集アプリは「添付」の板とエクスポートで同じ決まり（kit/core/attachments.mjs）を見る。中身を全部読むので品質チェックには入れない。
// 本（article）：編集アプリは本の板（app/book.js）で同じ検査（kit/core/article.mjs の validateArticle）を見る
export const CLI_ONLY_PREFIX = Object.freeze({
  attach: 'needs the attachments/ folder on disk; the editor checks attachments in its Attachments panel and on export (same rules)',
  article: 'the editor validates the book in its Book panel (app/book.js, same validateArticle)',
});
export const EDITOR_ALIAS = Object.freeze({
  overflowBottom: 'bodyBottom', overflowRight: 'bodyRight',
  noNarration: 'narrMissing', orphanNarration: 'narrOrphan', contrast: 'contrastLow',
});
export const BUILD_WARN = Object.freeze({
  build: /^(?!theme-metrics: |theme-body: |mark: 目印|slide key: )/,
  themeMetricsInvalid: /^theme-metrics: /,
  themeBodyStyle: /^theme-body: /,
});
export function cliOnly(code) {
  if (Object.hasOwn(CLI_ONLY, code)) return CLI_ONLY[code];
  for (const [p, why] of Object.entries(CLI_ONLY_PREFIX)) if (code.startsWith(p) && code.length > p.length && /[A-Z]/.test(code[p.length])) return why;
  return null;
}
