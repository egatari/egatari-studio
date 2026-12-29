// 品質チェックのコマンド版（kit/check.mjs）と編集アプリの品質チェックが同じ指摘を出すこと（v0.6.9）
//   node tools/test-check-parity.mjs [作業用のフォルダ]
// 見本（tools/fixtures/check-parity）：en-rawmath（英語の教材に $…$ の数式が 4 枚残る。持ち主の報告：コマンド版は rawMath のエラーと R-formula の警告を出すのに、
// 編集アプリの品質チェックは何も出さなかった）と ja-mix（です・ます・句読点の混在・旧来の鍵・data-steps・モーフの相手がない・答えが数と同時に開く m-predict・答えが出ない m-predict・本文の字数が多い枚 bodyLong・本文の箱を広げた枚 bodyAreaMoved）と
// ja-geometry（パーツの印 data-part を付けた手書きの SVG。描いた図の形の点検 R-geometry の 4 つの警告が 1 つずつ、同じ値で出る。kit/core/geometry-check.mjs。
// 分裂期の細胞で、途中のステップだけ染色体が細胞の外に出る geoOutsideFrame（handoff #46）も 1 つ、同じ値で出る。対照のスライドには出ない。
// 流れ図の data-within="Cell"（名前の形に合わない値）が geoBadMarkName を 1 つ、同じ値で出し、修正依頼に入る。
// SVG の右端ぴったりの外枠の線が欠ける geoClippedStroke（handoff #52）も 1 つ）。
// 0. 静的な棚卸し：MESSAGES のどの code も IN_EDITOR・CLI_ONLY（CLI_ONLY_PREFIX）・EDITOR_ALIAS と BUILD_WARN の行き先のちょうど 1 つに入る。
//    一覧が MESSAGES にない code を名指さない。IN_EDITOR の code は編集アプリの道筋のファイルに文字列として現れる（見本が出さない code も見る）
// 1. コマンド版を --json で走らせ、見本が狙った code を出すこと
// 2. 編集アプリ（tools/build-app.mjs で組み、127.0.0.1 で配る）で同じ見本を作業フォルダ（OPFS）として開き、品質チェックの結果（app/main.js の checkResults：
//    プレビューの答え＋原稿の文字列からの指摘＋組み立ての警告）を集める
// 3. コマンド版の code はどれも編集アプリにもある。ないものは kit/core/check-parity.mjs の CLI_ONLY（わけを 1 行）に書いたものだけ
// 4. 編集アプリの言葉はコマンド版と同じ（kit/check-messages.mjs）。rawMath は板に出て、修正依頼（kit/core/llm-fix.mjs）に R-math と一緒に入る
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shareBrowser, launch, fileUrl } from '../kit/browser.mjs';
import { message, MESSAGES } from '../kit/check-messages.mjs';
import { IN_EDITOR, CLI_ONLY, CLI_ONLY_PREFIX, EDITOR_ALIAS, BUILD_WARN, cliOnly } from '../kit/core/check-parity.mjs';
import { scaled } from './wait-scale.mjs';
import { clickCommand, clickShows } from './click-retry.mjs';
import { buildPortable } from '../kit/build.mjs';
import { silentWav } from './portable-fixtures.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-check-parity-')));
fs.mkdirSync(work, { recursive: true });
const DIST = path.join(work, 'dist');
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

const FIX = path.join(ROOT, 'tools', 'fixtures', 'check-parity');
// en-stale：en-rawmath の写しに、今の台本から作っていない音声（inputHash が null）を 1 つ足したもの（audioStale。作業用のフォルダに作る）
const STALE = path.join(work, 'en-stale');
fs.rmSync(STALE, { recursive: true, force: true });
fs.cpSync(path.join(FIX, 'en-rawmath'), STALE, { recursive: true });
fs.mkdirSync(path.join(STALE, 'audio'), { recursive: true });
fs.writeFileSync(path.join(STALE, 'audio', 'a.wav'), silentWav(1));
fs.writeFileSync(path.join(STALE, 'audio', 'manifest.json'), JSON.stringify({ segments: { 's-attn:0': { file: 'a.wav', dur: 1, inputHash: null } } }));
// ローカルの画像が埋め込まれた後、両方で同じ警告と合計になることを確かめる
const IMAGES = path.join(work, 'en-images');
fs.mkdirSync(IMAGES, { recursive: true });
const image = (bytes) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><!--';
  return svg + 'x'.repeat(bytes - svg.length - 10) + '--></svg>\n';
};
fs.writeFileSync(path.join(IMAGES, 'small.svg'), image(1048575));
fs.writeFileSync(path.join(IMAGES, 'large.svg'), image(1048577));
// 作図ツールの書き込みが残る画像（imgMeta。コマンド版と編集アプリで同じ番号・種類）
fs.writeFileSync(path.join(IMAGES, 'tool.svg'), '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="16" height="16" inkscape:export-filename="exports/a.png"><rect width="16" height="16"/></svg>\n');
fs.writeFileSync(path.join(IMAGES, 'deck.html'), '<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Images</title></head><body><div id="stage"><section class="slide noconcl" id="s-images"><h2>Images</h2><div class="body"><img src="small.svg" alt="Small image" width="16" height="16"><img src="large.svg" alt="Large image" width="16" height="16"><img src="tool.svg" alt="Tool image" width="16" height="16"></div></section></div></body></html>');
fs.writeFileSync(path.join(IMAGES, 'narration.md'), '## Images {#s-images}\n[0] Three images.\n');
// 会話の台詞（パーツの印 data-speech）の です・ます は知らせず、同じ台詞の句読点は数える。同じスライドの注・問い・本文の です・ます は知らせる
const SPEECH = path.join(work, 'ja-speech');
fs.mkdirSync(SPEECH, { recursive: true });
{
  const slide = (id, inner) => `<section class="slide noconcl" id="s-${id}"><h2>会話 ${id}</h2><div class="body">${inner}</div></section>`;
  const said = '<div><span>店員</span> <span data-speech>新しい品物と交換いたします。</span></div>';
  fs.writeFileSync(path.join(SPEECH, 'deck.html'), '<!DOCTYPE html><html lang="ja" data-theme="default"><head><meta charset="utf-8"><title>会話</title></head><body><div id="stage">'
    + slide('said', said + '<button type="button"><span>A</span><span data-speech>保証書をお預かりします。</span></button><div class="sr-only" role="status" data-speech>お客さま：助かります。</div>')
    + slide('note', said + '<div>先に謝るのが基本です。</div>') + slide('ask', said + '<div>次に言うのはどれだと思います、</div>')
    + slide('punct', '<div data-speech>値段は１，２，３の順，です．</div>') + '</div></body></html>');
  fs.writeFileSync(path.join(SPEECH, 'narration.md'), ['said', 'note', 'ask', 'punct'].map((id) => `## 会話 ${id} {#s-${id}}\n[0] 会話を見ます。\n`).join('\n'));
}
// データの項目を属性に書いたパーツ（partDataAttr）：m-bars の line（評価で AI が書いた形）と、m-curves の series。宣言した属性・data-*・aria-*・steps と、データに同じ項目がある名前だけの属性（line）では出ない
const PARTATTR = path.join(work, 'ja-partattr');
fs.mkdirSync(PARTATTR, { recursive: true });
{
  const json = (x) => `<script type="application/json">${JSON.stringify(x)}</script>`, groups = [{ label: '1 月', value: 50 }, { label: '7 月', value: 150 }], RAIN = json({ groups });
  const temp = { label: '気温', unit: '℃', values: [5, 26] }, line = JSON.stringify(temp);
  const slide = (id, part) => `<section class="slide noconcl" id="s-${id}"><h2>${id} の図</h2><div class="body">${part}</div></section>`;
  const curve = [{ label: 'A', pts: [[0, 0], [1, 1]] }];
  fs.writeFileSync(path.join(PARTATTR, 'deck.html'), '<!DOCTYPE html><html lang="ja" data-theme="default"><head><meta charset="utf-8"><title>属性</title></head><body><div id="stage">'
    + slide('line', `<m-bars al="降水量" unit="mm" per-step="0" line='${line}'>${RAIN}</m-bars>`)
    + slide('plain', `<m-bars al="降水量" unit="mm" per-step="0" steps="1" data-note="[1]" aria-label="降水量" title="[1]">${RAIN}</m-bars>`)
    // 名前だけの属性：データに line があれば描かれているので出ない。なければ出る
    + slide('bare', ['line', 'line="true"', 'line="line"'].map((x) => `<m-bars ${x} al="降水量" unit="mm" per-step="0" steps="1">${json({ groups, line: temp })}</m-bars>`).join(''))
    + slide('empty', `<m-bars line al="降水量" unit="mm" per-step="0" steps="1">${RAIN}</m-bars>`)
    + slide('json', `<m-curves xr="[0,1]" yr="[0,1]" extra='[{"x": 1}]'>${json(curve)}</m-curves>`) + '</div></body></html>');
  // m-bars の line は 2.0 のパーツにある
  fs.writeFileSync(path.join(PARTATTR, 'egatari.json'), JSON.stringify({ componentsCatalogue: JSON.parse(fs.readFileSync(path.join(ROOT, 'components2.lock.json'), 'utf8')).default }));
  fs.writeFileSync(path.join(PARTATTR, 'narration.md'), ['line', 'plain', 'bare', 'empty', 'json'].map((id) => `## ${id} の図 {#s-${id}}\n[0] 図を見る。\n[1] 値を読む。\n`).join('\n'));
}
const FIXTURES = [{ name: 'en-rawmath', lang: 'en' }, { name: 'ja-mix', lang: 'ja' }, { name: 'ja-flow', lang: 'ja' }, { name: 'ja-geometry', lang: 'ja' }, { name: 'en-stale', lang: 'en', dir: STALE }, { name: 'ja-kicker', lang: 'ja' }, { name: 'en-kicker', lang: 'en' }];
const GEO = ['geoEdgeThroughBox', 'geoLineOverLabel', 'geoLabelOverlap', 'geoLabelOutsideBox', 'geoOutsideFrame', 'geoBadMarkName', 'geoClippedStroke'];
FIXTURES.push({ name: 'en-images', lang: 'en', dir: IMAGES });
FIXTURES.push({ name: 'ja-speech', lang: 'ja', dir: SPEECH });
FIXTURES.push({ name: 'ja-partattr', lang: 'ja', dir: PARTATTR });
const dirOf = (f) => f.dir || path.join(FIX, f.name);
// 見本が出すはずの code（見本を直して減ったら気づくように）
const WANT = {
  'en-images': ['imgTooLarge', 'imgTotal', 'imgMeta'],
  'en-rawmath': ['rawMath', 'narrFormula', 'narrNote', 'narrOrphan', 'narrMissing', 'markMissing', 'imgAlt', 'svgName', 'linkUnknown', 'linkNumber', 'linkStepRange', 'linkCount', 'legacyColorClass', 'colorOutside'],
  'en-stale': ['audioStale', 'rawMath'],
  'ja-speech': ['desuMasu', 'punctMixed'],
  'ja-partattr': ['partDataAttr'],
  'ja-flow': ['compLayout'],
  'ja-kicker': ['kickerLong', 'kickerPlace', 'kickerSlide', 'bookmarkDup', 'bookmarkLong'],
  'en-kicker': ['kickerLong', 'kickerPlace', 'kickerSlide', 'bookmarkDup', 'bookmarkLong'],
  'ja-geometry': GEO,
  'ja-mix': ['readingGap', 'desuMasu', 'punctMixed', 'legacyDataKey', 'legacyIndex', 'legacyStepAttr', 'morphNoSrc', 'build', 'narrMissing', 'predictAnswerWithCount', 'predictAnswerNeverShown', 'bodyLong', 'bodyAreaMoved'],
};

// ---------------------------------------------------------------- 0. 許す一覧そのもの
ok(Object.keys(CLI_ONLY).every((c) => MESSAGES[c]) && Object.values(CLI_ONLY).every((w) => typeof w === 'string' && w.length > 10 && !w.includes('\n')),
  'allowlist: every CLI_ONLY entry is a known check code with a one-line reason');
ok(Object.keys(CLI_ONLY_PREFIX).every((p) => Object.keys(MESSAGES).some((c) => c.startsWith(p))) && cliOnly('attachForbidden') && cliOnly('articleXref') && !cliOnly('rawMath') && !cliOnly('attach'),
  'allowlist: the prefix entries match real codes (attach…, article…) and nothing else');

{
  const codes = Object.keys(MESSAGES);
  const classes = (c) => [
    IN_EDITOR.includes(c) && 'IN_EDITOR',
    Object.hasOwn(CLI_ONLY, c) && 'CLI_ONLY',
    !Object.hasOwn(CLI_ONLY, c) && cliOnly(c) && 'CLI_ONLY_PREFIX',
    Object.values(EDITOR_ALIAS).includes(c) && 'EDITOR_ALIAS',
    Object.hasOwn(BUILD_WARN, c) && 'BUILD_WARN',
  ].filter(Boolean);
  const none = codes.filter((c) => classes(c).length === 0), twice = codes.filter((c) => classes(c).length > 1).map((c) => `${c} (${classes(c).join(' + ')})`);
  const dupIn = IN_EDITOR.filter((c, k) => IN_EDITOR.indexOf(c) !== k);
  ok(!none.length, `inventory: every MESSAGES code (${codes.length}) is classified` + (none.length ? ': unclassified ' + none.join(', ') : ''));
  ok(!twice.length && !dupIn.length, 'inventory: no code is classified twice' + (twice.length || dupIn.length ? ': ' + [...twice, ...dupIn.map((c) => c + ' (IN_EDITOR twice)')].join(', ') : ''));
  const known = (c) => Object.hasOwn(MESSAGES, c);
  const stray = [...IN_EDITOR.filter((c) => !known(c)).map((c) => 'IN_EDITOR ' + c), ...Object.keys(CLI_ONLY).filter((c) => !known(c)).map((c) => 'CLI_ONLY ' + c),
    ...Object.values(EDITOR_ALIAS).filter((c) => !known(c)).map((c) => 'EDITOR_ALIAS → ' + c),
    ...Object.keys(BUILD_WARN).filter((c) => !known(c)).map((c) => 'BUILD_WARN ' + c)];
  ok(!stray.length, 'inventory: IN_EDITOR, CLI_ONLY, the alias targets and BUILD_WARN name only MESSAGES codes' + (stray.length ? ': ' + stray.join(', ') : ''));
  const counts = { IN_EDITOR: 0, CLI_ONLY: 0, CLI_ONLY_PREFIX: 0, EDITOR_ALIAS: 0, BUILD_WARN: 0 };
  for (const c of codes) for (const k of classes(c)) counts[k]++;
  console.log('  info inventory: ' + Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(', '));
  // 道筋：編集アプリが code を出すファイル（プレビューの中・原稿の文字列・作業場所の台本と音声）に、その code が文字列で現れる
  const src = ['app/frame-shim.js', 'app/main.js', 'app/llm.js', 'kit/core/layout-scan.mjs', 'kit/core/geometry-check.mjs', 'kit/core/check-source.mjs', 'kit/core/narration-parse.mjs', 'kit/core/motion-loop.mjs', 'kit/core/legacy-vocab.mjs', 'kit/core/step-style.mjs', 'kit/core/kicker.mjs', 'kit/core/caution.mjs', 'kit/core/bookmark.mjs', 'kit/core/tate-mix.mjs', 'kit/core/script-unclosed.mjs', 'kit/core/image-size.mjs', 'kit/core/image-meta-check.mjs', 'kit/core/legacy-parts.mjs', 'kit/core/cast.mjs']
    .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const unreached = IN_EDITOR.filter((c) => !new RegExp(`["'\`]${c}["'\`]`).test(src));
  ok(!unreached.length, `inventory: every IN_EDITOR code (${IN_EDITOR.length}) appears as a string in the editor's check path` + (unreached.length ? ': not found ' + unreached.join(', ') : ''));
}

// ブラウザは 1 つだけ起動し、子のプロセス（kit/check.mjs）の launch() はそこにつなぐ（kit/browser.mjs の shareBrowser）
await shareBrowser();

// ---------------------------------------------------------------- 1. コマンド版
const CLI = {};
const CLIJ = {};   // コマンド版の --json の全体（決まりの数え上げ rules を比べる）
for (const f of FIXTURES) {
  const { name, lang } = f;
  const r = spawnSync(process.execPath, ['kit/check.mjs', dirOf(f), '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { j = null; }
  ok(j && Array.isArray(j.results) && j.lang === lang, `cli ${name}: check --json ran (exit ${r.status}, lang ${j && j.lang})` + (j ? '' : '\n       ' + String(r.stderr).slice(0, 400)));
  CLI[name] = j ? j.results : [];
  CLIJ[name] = j;
  const codes = new Set(CLI[name].map((x) => x.code));
  const lack = WANT[name].filter((c) => !codes.has(c));
  ok(!lack.length, `cli ${name}: the fixture triggers the codes it is meant to (${WANT[name].length})` + (lack.length ? ': missing ' + lack.join(', ') : ''));
}
{
  const raw = CLI['en-rawmath'].filter((x) => x.code === 'rawMath');
  ok(raw.length === 4 && raw.every((x) => x.sev === 'error' && x.rule === 'R-math'), `cli en-rawmath: rawMath is an error (R-math) on 4 slides: ${raw.map((x) => x.id).join(', ')}`);
  ok(CLI['en-rawmath'].some((x) => x.code === 'narrFormula' && x.sev === 'warn' && x.rule === 'R-formula'), 'cli en-rawmath: the narration that reads a formula is an R-formula warning');
}

{
  const at = CLI['ja-partattr'].filter((x) => x.code === 'partDataAttr');
  ok(at.map((x) => `${x.id}:${x.sev}:${x.rule}:${x.data.attrs}:${x.data.fields}`).join(' ') === 's-line:warn:R-components:line:line s-empty:warn:R-components:line:line s-json:warn:R-components:extra:', `cli ja-partattr: data written as an attribute is reported, declared and global attributes are not: ${at.map((x) => x.msg).join(' / ')}`);
  const hits = CLI['ja-speech'].filter((x) => x.code === 'desuMasu');
  ok(hits.map((x) => x.id).join() === 's-note,s-ask' && !/交換|預かり|助かり/.test(hits.map((x) => x.msg).join()), `cli ja-speech: です・ます is reported in the note and the question, not in what people say: ${hits.map((x) => x.id + ' ' + JSON.stringify(x.data)).join(', ')}`);
}

// 字数は札の文字種で決める。境目ちょうどは出さず、置き場所・使えないスライドは別に知らせる
for (const name of ['ja-kicker', 'en-kicker']) {
  for (const [code, sev, ids] of [
    ['kickerLong', 'warn', ['s-wide25', 's-latin41', 's-mixed25']],
    ['kickerPlace', 'warn', ['s-misplaced', 's-duplicate', 's-after']],
    ['kickerSlide', 'info', ['s-cover', 's-sec', 's-tate']],
  ]) {
    const hits = CLI[name].filter((r) => r.code === code);
    ok(hits.map((r) => r.id).join() === ids.join() && hits.every((r) => r.sev === sev && r.rule === 'R-headings'),
      `cli ${name}: ${code} has exactly the intended slides, severity and rule`);
  }
  ok(!CLI[name].some((r) => r.code === 'narrHeadingDiffers'), `cli ${name}: kickers do not change narration heading comparisons`);
  // しおり（format spec §8.0）：同じ名前は最初のスライドに 1 つ、20 字ちょうどは出さず 21 字は出す
  const bmk = (code) => CLI[name].filter((r) => r.code === code).map((r) => r.id + '/' + r.sev).join();
  ok(bmk('bookmarkDup') === 's-good/warn' && bmk('bookmarkLong') === 's-after/warn', `cli ${name}: bookmarkDup and bookmarkLong on the intended slides (${bmk('bookmarkDup')} ${bmk('bookmarkLong')})`);
}

// 見本のフォルダを OPFS に書く（ページの中で動く）
const OPFS_WRITE = async ([dir, files]) => {
  const root = await navigator.storage.getDirectory();
  await root.removeEntry(dir, { recursive: true }).catch(() => {});
  const d = await root.getDirectoryHandle(dir, { create: true });
  for (const [rel, b64] of Object.entries(files)) {
    const parts = rel.split('/'); let dir = d;
    for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p, { create: true });
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const w = await (await dir.getFileHandle(parts[parts.length - 1], { create: true })).createWritable(); await w.write(bytes); await w.close();
  }
  window.__testDir = d;
};
// ---------------------------------------------------------------- 2. 編集アプリ
execFileSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', DIST, '--no-examples'], { stdio: 'ignore' });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(DIST, p.endsWith('/') ? p + 'index.html' : p);
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const HOST = `http://127.0.0.1:${srv.address().port}/`;
const browser = await launch();
const errs = [];

try {
  for (const theme of ['default', 'sumi']) {
    const dir = path.join(work, 'runtime-kicker-' + theme);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'deck.html'), `<!DOCTYPE html><html lang="en" data-theme="${theme}"><head><meta charset="utf-8"><title>Kicker</title></head><body><div id="stage">
  <section class="slide" id="s-kicker"><p class="kicker">Chapter two</p><!-- 間の注釈は置き場所を変えない -->
  <h2>Heading alone</h2><div class="body"><ul><li>First point</li><li>Second point</li></ul></div><div class="concl"><span>The point</span></div></section>
  <section class="slide noconcl" id="s-short"><p class="kicker">Another topic</p><h2 data-title="Short title">Full heading</h2><div class="body"><p>Body</p></div></section>
  </div></body></html>`);
    fs.writeFileSync(path.join(dir, 'narration.md'), '## Heading alone {#s-kicker}\n[0] Introduction.\n[1] First point.\n[2] Second point.\n[concl] The point.\n\n## Full heading {#s-short}\n[0] Body.\n');
    const built = await buildPortable(path.join(dir, 'deck.html'));
    ok(built.html.includes('<article data-slide-key="s-kicker"><h2>Heading alone</h2>') && built.html.includes('<article data-slide-key="s-short"><h2>Full heading</h2>'), 'portable: readable headings contain only the heading, without the kicker');
    const out = path.join(dir, 'kicker.ega.html');
    fs.writeFileSync(out, built.html);
    const runtime = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    runtime.on('pageerror', (e) => errs.push(`runtime ${theme}: ${e.message}`));
    await runtime.goto(fileUrl(out));
    await runtime.waitForFunction(() => window.DECK && DECK.ready && DECK.panes);
    await runtime.evaluate(() => document.fonts.ready);
    const r = await runtime.evaluate(() => {
      DECK.seek(0, 0, 0);
      const s = document.getElementById('s-kicker'), e = s.querySelector('.kicker'), h = s.querySelector('h2');
      const style = getComputedStyle(e), hs = getComputedStyle(h), er = e.getBoundingClientRect(), hr = h.getBoundingClientRect(), sr = s.getBoundingClientRect(), scale = sr.width / 1280;
      const headingTop = (hr.top - sr.top) / scale + parseFloat(hs.paddingTop);
      return { title: h.dataset.title, short: document.querySelector('#s-short h2').dataset.title, text: e.textContent,
        step: e.getAttribute('data-step'), max: s._max, item: s._items.includes(e), opacity: style.opacity, visibility: style.visibility,
        size: style.fontSize, transform: style.textTransform, gap: headingTop - (er.bottom - sr.top) / scale, headingTop, color: style.color, headingColor: hs.color, z: style.zIndex,
        list: [...s.querySelectorAll('li')].map((e) => e.dataset.step) };
    });
    ok(r.title === 'Heading alone' && r.short === 'Short title', 'build: generated data-title excludes the kicker and preserves an explicit short title');
    ok(r.step === null && !r.item && r.max === 3 && r.list.join() === '1,2' && r.opacity === '1' && r.visibility === 'visible', 'runtime: kicker is visible at step 0 without its own step; list and conclusion steps are unchanged');
    ok(r.text === 'Chapter two' && r.transform === 'uppercase' && r.size === '24px' && r.gap >= 8 && r.headingTop === 48, `theme ${theme}: English is capitalised by CSS, with an 8 px gap above the heading text (heading text at 48 px)`);
    if (theme === 'sumi') ok(r.z === '1' && r.color === r.headingColor, 'sumi: kicker is above the band in the band foreground colour');
    await runtime.keyboard.press('r');
    const titles = await runtime.locator('#deck-text .dx-stitle').allTextContents();
    ok(titles.length === 2 && titles[0].includes('Heading alone') && titles[1].includes('Short title') && titles.every((t) => !t.includes('Chapter two') && !t.includes('Another topic')), 'book pane: slide headings exclude the kicker');
    await runtime.close();
  }
  for (const fx of FIXTURES) {
    const { name, lang } = fx;
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: lang === 'en' ? 'en-US' : 'ja-JP' });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(`${name} pageerror: ${e.message}`));
    await page.goto(`${HOST}?lang=${lang}`);
    await page.waitForFunction(() => !!window.__APP_TEST && !!window.__APP_TEST_OPEN);
    const files = Object.fromEntries(fs.readdirSync(dirOf(fx), { recursive: true }).filter((f) => fs.statSync(path.join(dirOf(fx), f)).isFile())
      .map((f) => [f.split(path.sep).join('/'), fs.readFileSync(path.join(dirOf(fx), f)).toString('base64')]));
    await page.evaluate(OPFS_WRITE, ['parity-' + name, files]);
    ok((await page.evaluate(() => window.__APP_TEST_OPEN(window.__testDir))) === true, `editor ${name}: opened the working folder`);
    await page.waitForFunction(() => { const s = window.__APP_TEST.state(); return s.allowed && !s.building && s.loads > 0 && s.frameLoaded === s.loads; }, null, { timeout: scaled(60000) });
    const results = await page.evaluate(() => window.__APP_TEST.checkResults());
    const st = await page.evaluate(() => window.__APP_TEST.state());
    ok(Array.isArray(results) && !st.error, `editor ${name}: the quality check answered (${results ? results.length : 'no'} findings)`);
    if (!Array.isArray(results)) continue;

    // 3. コマンド版の code はどれも編集アプリにもある（CLI_ONLY を除く）
    const have = new Set(results.map((r) => EDITOR_ALIAS[r.code] || r.code));
    for (const [code, re] of Object.entries(BUILD_WARN)) if ((st.warn || []).some((w) => re.test(w))) have.add(code);
    const cliCodes = [...new Set(CLI[name].map((x) => x.code))].sort();
    const missing = cliCodes.filter((c) => !have.has(c) && !cliOnly(c));
    // バイト数・合計・画像の番号も、コマンド版と編集アプリで同じ
    for (const code of ['imgTooLarge', 'imgTotal', 'imgMeta']) {
      const cli = CLI[name].filter((x) => x.code === code).map((x) => ({ i: x.slide === null ? null : x.slide - 1, sev: x.sev, a: x.data }));
      const editor = results.filter((x) => x.code === code).map((x) => ({ i: x.i, sev: x.sev, a: x.arg }));
      ok(JSON.stringify(cli) === JSON.stringify(editor), `parity ${name}: ${code} has the same bytes, slide and severity`);
    }
    ok(!missing.length, `parity ${name}: every code the command line reports is in the editor's check, or listed in CLI_ONLY (${cliCodes.length} codes)` + (missing.length ? ': missing ' + missing.join(', ') : ''));
    // 同じ code はスライドも同じ（スライドごとの指摘：rawMath・desuMasu など、本文と台本と原稿から見るもの）
    for (const code of ['rawMath', 'desuMasu', 'punctMixed', 'narrFormula', 'narrNote', 'markMissing', 'imgAlt', 'svgName', 'linkUnknown', 'linkNumber', 'linkStepRange', 'morphNoSrc', 'legacyDataKey', 'legacyIndex', 'predictAnswerWithCount', 'predictAnswerNeverShown', 'compLayout', 'partDataAttr', ...GEO, 'geoTateSlides', 'kickerLong', 'kickerPlace', 'kickerSlide', 'bodyLong', 'bodyAreaMoved']) {
      const a = CLI[name].filter((x) => x.code === code).map((x) => `${x.slide}:${x.sev}`).sort().join(' ');
      const b = results.filter((x) => x.code === code).map((x) => `${x.i === null ? null : x.i + 1}:${x.sev}`).sort().join(' ');
      if (a || b) ok(a === b, `parity ${name}: ${code} on the same slides with the same severity (cli “${a}”, editor “${b}”)`);
    }
    // 3b. 決まりの数え上げ（#202、kit/core/check-rules.mjs）：編集アプリも同じ決まりの一覧（同じ ruleSet）を返し、コマンド版だけの決まりは skipped/notInEditor。
    // 当てはまらない決まり（excused）とその理由は、教材の性質を同じ文字列から決めるので両方で同じ
    if (CLIJ[name] && CLIJ[name].rules) {
      const er = await page.evaluate(() => window.__APP_TEST.checkRules());
      const cr = CLIJ[name].rules;
      ok(er && er.rules.map((x) => x.id).join() === cr.map((x) => x.id).join() && er.status === 'ok', `rules ${name}: the editor accounts for the same ${cr.length} rules (status ${er && er.status})`);
      const ex = (rs) => rs.filter((x) => x.state === 'excused').map((x) => x.id + '/' + x.reason).join(' ');
      const notSkipped = new Set(er ? er.rules.filter((x) => x.state !== 'skipped').map((x) => x.id) : []);
      ok(er && ex(er.rules) === ex(cr.filter((x) => notSkipped.has(x.id))) && er.rules.filter((x) => x.state === 'skipped').every((x) => x.reason === 'notInEditor'),
        `rules ${name}: the same rules are not applicable for the same reasons (${ex(cr) || 'none'}); the rest the editor does not run are notInEditor`);
    }
    // 4. 言葉：コマンド版の言葉（どこか＋何が違うか）の「何が違うか」と、編集アプリの板の言葉が同じ
    const shown = await (async () => {
      await page.evaluate(() => { window.__APP_TEST.lastCopy = null; });
      await page.evaluate(() => window.__APP_TEST.fixRequest());
      await page.waitForFunction(() => window.__APP_TEST.lastCopy, null, { timeout: scaled(30000) });
      return page.$$eval('#panel .res span:nth-child(2)', (xs) => xs.map((x) => x.textContent));
    })();
    const req = await page.evaluate(() => window.__APP_TEST.lastCopy);
    for (const r of results.filter((x) => x.arg && typeof x.arg === 'object' && MESSAGES[x.code] && CLI[name].some((c) => c.code === x.code))) {
      const text = message(lang, r.code, r.arg);
      const same = CLI[name].some((c) => c.code === r.code && (c.slide === null ? r.i === null : c.slide === r.i + 1) && c.msg.endsWith(text));
      ok(same && shown.includes(text), `messages ${name}: ${r.code} on ${r.i === null ? 'the whole deck' : 'slide ' + (r.i + 1)} reads the same as the command line, in the panel: ${text.slice(0, 90)}`);
    }
    // 修正依頼：エラー・警告はすべて入る（情報は入らない）
    for (const r of results.filter((x) => x.sev !== 'info' && x.arg && typeof x.arg === 'object' && MESSAGES[x.code])) {
      ok(req.includes(message(lang, r.code, r.arg)), `fix request ${name}: includes the ${r.code} finding`);
    }
    if (name === 'ja-geometry') {
      // 4 つの警告が 1 つずつ、コマンド版と編集アプリで同じ値（id と丸めた座標）
      const c = CLI[name].filter((x) => x.code.startsWith('geo')), e = results.filter((x) => x.code.startsWith('geo'));
      ok(GEO.every((code) => c.filter((x) => x.code === code && x.sev === 'warn').length === 1) && c.length === GEO.length, `cli ja-geometry: each of the ${GEO.length} geometry warnings once (${c.map((x) => x.code).join(', ')})`);
      ok(GEO.every((code) => e.filter((x) => x.code === code && x.sev === 'warn').length === 1) && e.length === GEO.length, `editor ja-geometry: each of the ${GEO.length} geometry warnings once (${e.map((x) => x.code).join(', ')})`);
      const same = GEO.every((code) => JSON.stringify((c.find((x) => x.code === code) || {}).data) === JSON.stringify((e.find((x) => x.code === code) || {}).arg));
      ok(same, 'parity ja-geometry: the same ids and coordinates in the command line and the editor' + (same ? '' : `: cli ${JSON.stringify(c.map((x) => x.data))} editor ${JSON.stringify(e.map((x) => x.arg))}`));
      ok(!CLI[name].some((x) => ['textOverlap', 'svgTextBox'].includes(x.code)), 'cli ja-geometry: marked labels are left to the geometry check (no textOverlap or svgTextBox for them)');
      // 枠の外：染色体 chr-r がステップ 1（後期）だけ細胞の外。最後のステップでは中なので、全部のステップを測らないと出ない。対照のスライド 3 には出ない
      const fc = c.find((x) => x.code === 'geoOutsideFrame'), fe = results.find((x) => x.code === 'geoOutsideFrame');
      ok(fc && fc.slide === 2 && fc.data.shape === 'chr-r' && fc.data.frame === 'cell' && fc.data.step === '1' && fc.data.px > 20 && fe && fe.i === 1,
        `geoOutsideFrame: the middle step of the mitosis slide, in both (cli ${JSON.stringify(fc && fc.data)})`);
      const bc = c.find((x) => x.code === 'geoBadMarkName');
      ok(bc && bc.slide === 1 && bc.data.el === 'typo' && bc.data.value === 'Cell' && req.includes('図形 typo の data-within の値が名前の形に合わない（"Cell"）'),
        `geoBadMarkName: the malformed data-within on the flow slide, in both and in the fix request (cli ${JSON.stringify(bc && bc.data)})`);
      ok(req.includes('図形 chr-r が枠 cell の外に出る') && req.includes('ステップ 1') && req.includes(`${fc && fc.data.px}px`), 'fix request ja-geometry: the shape id, the step and the overshoot in px');
      // 図の端で欠ける線（handoff #52）：外枠 outer が SVG の右端ぴったり（線の太さ 6 の半分 3 が欠ける）。左端の箱（線の太さ 2 の半分 1）は出ない
      const kc = c.find((x) => x.code === 'geoClippedStroke'), ke = results.find((x) => x.code === 'geoClippedStroke');
      ok(kc && kc.slide === 4 && kc.data.shape === 'outer' && kc.data.step === '0' && kc.data.side.right >= 2 && kc.data.side.left === 0 && kc.data.stroke === true && ke && ke.i === 3,
        `geoClippedStroke: the outer frame on the right edge of the SVG, in both (cli ${JSON.stringify(kc && kc.data)})`);
      ok(req.includes('図形 outer の線が図の端で欠ける（右端で '), 'fix request ja-geometry: the clipped stroke, its edge and px');
    }
    if (name === 'en-stale') {
      const c = CLI[name].filter((x) => x.code === 'audioStale'), e = results.filter((x) => x.code === 'audioStale');
      ok(c.length === 1 && c[0].sev === 'warn' && c[0].slide === 2 && c[0].data.k === 's-attn:0' && c[0].msg.endsWith(message('en', 'audioStale', { k: 's-attn:0', kind: 'tts' })) && /^Slide 2 .*: audio: stale — the audio of step s-attn:0 was not made from the current script/.test(c[0].msg),
        `cli en-stale: the stale audio is code audioStale (warn, slide 2), its English message after the fixed head “audio: stale —”: ${c[0] && c[0].msg}`);
      ok(e.length === 1 && e[0].sev === 'warn' && e[0].i === 1, 'editor en-stale: the same step is reported as audioStale');
    }
    if (name === 'en-rawmath') {
      const raw = results.filter((x) => x.code === 'rawMath');
      ok(raw.length === 4 && raw.every((x) => x.sev === 'error'), `editor en-rawmath: rawMath is an error on 4 slides (the owner's case): ${raw.map((x) => x.i + 1).join(', ')}`);
      ok(raw.every((x) => req.includes(message('en', 'rawMath', x.arg))) && /^- \*\*R-math\*\* /m.test(req) && (req.match(/^\d+\. \[error\] Slide \d+[^\n]*math was left unrendered/gm) || []).length === 4,
        'fix request en-rawmath: every rawMath finding is in the fix request, with the R-math standard quoted');
      ok(results.some((x) => x.code === 'narrFormula' && x.sev === 'warn') && /^- \*\*R-formula\*\* /m.test(req), 'fix request en-rawmath: the R-formula warning on the narration is in it too');
      ok(!results.some((x) => x.code === 'colorOutside' && x.sev !== 'info') && !/colou?r.*outside/i.test(req.split('## Current files')[0]), 'fix request en-rawmath: colorOutside stays info and out of the fix request');
    }
    await ctx.close();
  }

  // 5. プレビューの準備が遅い・終わらない・止まった（handoff #211）：調べていないのに「見た」としない。同時に確かめる
  //    slow：13 秒で準備が終わる → 待ってから全部の指摘（途中でスクリプトのエラーが出ても同じ：slow-error）／never：終わらず、エラーもない → 確認できませんでした／broken：スクリプトのエラーで止まる → 途中まで
  // 仕掛け（HOLD）は、編集アプリが iframe に渡す文書（srcdoc）の最初のスクリプトの前に書き入れる。addInitScript で枠に差し込むと、負荷の高い Windows の CI では
  // プレビューのスクリプトの途中か読み込みの後に入り、組み上がった DECK を隠してしまった（2026-12-26 に時刻の記録で確かめた）
  const HOLD_IN_PREVIEW = (js) => {
    const d = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, 'srcdoc');
    window.__held = 0;
    Object.defineProperty(HTMLIFrameElement.prototype, 'srcdoc', { ...d, set(v) {
      const out = String(v).replace('<script>', () => `<script>${js}</script><script>`);
      if (this.id === 'preview' && out !== String(v)) window.__held++;
      d.set.call(this, this.id === 'preview' ? out : v);
    } });
  };
  const HOLD = (mode) => {
    if (mode === 'broken') { Object.defineProperty(window, 'DECK', { configurable: true, get: () => undefined, set() {} }); return; }
    let deck, ready = false, open = false;
    Object.defineProperty(window, 'DECK', { configurable: true, get: () => deck, set(d) {
      deck = d; ready = !!d.ready;
      Object.defineProperty(d, 'ready', { configurable: true, get: () => open && ready, set(v) { ready = v; } });
    } });
    const send = document.dispatchEvent.bind(document), held = [];
    document.dispatchEvent = (e) => (e.type === 'deck:ready' && !open ? (held.push(e), true) : send(e));
    if (mode === 'slow-error') window.addEventListener('load', () => console.error('held: a script error while the preview is slow'));
    if (mode.startsWith('slow')) setTimeout(() => { open = true; held.forEach(send); }, 13000);
  };
  const fx = FIXTURES.find((f) => f.name === 'ja-mix');
  const files = Object.fromEntries(fs.readdirSync(dirOf(fx), { recursive: true }).filter((f) => fs.statSync(path.join(dirOf(fx), f)).isFile())
    .map((f) => [f.split(path.sep).join('/'), fs.readFileSync(path.join(dirOf(fx), f)).toString('base64')]));
  // 組み立ての警告がない小さな教材（警告は品質チェックができなくても修正依頼に入るので、① が空でも依頼ができる）
  const b64 = (t) => Buffer.from(t).toString('base64');
  const plain = { 'deck.html': b64('<!DOCTYPE html><html lang="ja" data-theme="default"><head><meta charset="utf-8"><title>小さな教材</title></head><body><div id="stage"><section class="slide noconcl" id="s-a"><h2>見出し</h2><div class="body"><p>本文</p></div></section></div></body></html>'),
    'narration.md': b64('## 見出し {#s-a}\n[0] 台本。\n') };
  const held = async (mode, wish = null) => {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'ja-JP', permissions: ['clipboard-read', 'clipboard-write'] });
    const page = await ctx.newPage();
    await page.goto(`${HOST}?lang=ja`);
    await page.waitForFunction(() => !!window.__APP_TEST && !!window.__APP_TEST_OPEN);
    await page.evaluate(HOLD_IN_PREVIEW, `(${HOLD})(${JSON.stringify(mode)});`);
    await page.evaluate(OPFS_WRITE, ['parity-held', wish === null ? files : plain]);
    await page.evaluate(() => window.__APP_TEST_OPEN(window.__testDir));
    await page.waitForFunction(() => { const s = window.__APP_TEST.state(); return s.allowed && !s.building && s.loads > 0 && s.frameLoaded === s.loads; }, null, { timeout: scaled(60000) });
    if (!(await page.evaluate(() => window.__held))) throw new Error(`the hold script did not get into the preview (${mode})`);
    if (wish !== null) {   // 「修正…」の ②
      await clickCommand(page, '#b-revise-cmd');
      await page.fill('#paste-wish', wish);
      await clickShows(page, '#paste-next-1', '#paste-copy-guide');
      await page.click('#paste-copy-guide');
      const h = await page.waitForFunction(() => { const m = document.getElementById('paste-copied'); return !!m && !m.hidden && m.textContent; }, null, { timeout: scaled(40000) });
      const said = await h.jsonValue();
      await ctx.close();
      return said;
    }
    await page.evaluate(() => document.getElementById('b-check').click());
    await page.waitForFunction(() => { const p = document.getElementById('check-panel'); return !!p && !p.textContent.includes('確認しています'); }, null, { timeout: scaled(40000) });
    const r = await page.evaluate(() => {
      const text = (id) => (document.getElementById(id) || {}).textContent || '';
      return { panel: text('check-panel'), rules: text('check-rules'), found: [...document.querySelectorAll('#panel .res')].map((e) => e.textContent) };
    });
    await ctx.close();
    return r;
  };
  const [slow, slowErr, never, broken, noWish, withWish] = await Promise.all([held('slow'), held('slow-error'), held('never'), held('broken'), held('never', ''), held('never', '例を身近にする')]);
  const FAILED = '確認できませんでした', PART = '品質チェックは途中までです';
  const seen = (r) => JSON.stringify({ panel: r.panel, rules: r.rules, found: r.found.map((t) => t.slice(0, 160)) });
  ok(slow.found.some((t) => t.includes('です・ます')) && !slow.panel.includes(FAILED) && !slow.rules.includes(PART), `slow preview: the check waits and reports the slides (${slow.found.length} findings, “${slow.panel}”)` + (slow.found.some((t) => t.includes('です・ます')) ? '' : ' ' + seen(slow)));
  // エラーが 1 つも出ていなければ「確認できませんでした」、出ていれば「途中まで」。どちらも「見た」とは言わない
  const unchecked = (r) => (r.panel.includes(FAILED) && !r.found.length && !r.rules) || (r.rules.includes(PART) && r.found.some((t) => t.includes('コンソールエラー')));
  ok(unchecked(never), `preview never ready: says the check could not run or is incomplete, not “no findings” ${unchecked(never) ? `(“${never.panel}”)` : seen(never)}`);
  ok(broken.rules.includes(PART) && broken.found.some((t) => t.includes('コンソールエラー')), `preview stopped by a script error: shows the error and says the check is incomplete ${broken.rules ? `(“${broken.rules}”)` : seen(broken)}`);
  ok(slowErr.found.some((t) => t.includes('です・ます')) && !slowErr.rules.includes(PART), `slow preview with a script error: still waits and reports the slides (${slowErr.found.length} findings)` + (slowErr.found.some((t) => t.includes('です・ます')) ? '' : ' ' + seen(slowErr)));
  ok(noWish.startsWith('品質チェックができなかったため') && !noWish.includes('見つかりません'), `revise, preview never ready, nothing written: says the check could not run (“${noWish}”)`);
  ok(/^コピーしました（[\d.]+ KB）。品質チェックができなかったため、その指摘は入っていません。/.test(withWish) && !withWish.includes('0 件'), `revise, preview never ready, a wish written: copied, and says the findings are not in it (“${withWish}”)`);
} finally {
  await browser.close();
  srv.close();
}
// 数え方の言葉（backlog の「1 errors」の不具合報告）：1 件の見出し長エラー・1 件の台本なし警告だけを出す見本（tools/fixtures/count-wording）で、
// コマンド版の英語の集計行が単数を使うこと（"1 error, 1 warning, …"。"1 errors"・"1 warnings" ではない）
{
  const COUNT_FIX = path.join(ROOT, 'tools', 'fixtures', 'count-wording', 'deck.html');
  const rc = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'check.mjs'), COUNT_FIX, '--lang', 'en'], { encoding: 'utf8' });
  const line = (rc.stdout.match(/^\d+ errors?, \d+ warnings?, \d+ info$/m) || [])[0] || '';
  ok(rc.status === 1 && /^1 error, 1 warning, \d+ info$/.test(line) && !/\b1 errors\b|\b1 warnings\b/.test(rc.stdout),
    `count wording: the cli summary uses the singular for 1 error and 1 warning (${line || rc.stdout.slice(0, 200)})`);
}
ok(!errs.length, 'no page errors' + (errs.length ? ': ' + errs.join(' | ') : ''));
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
