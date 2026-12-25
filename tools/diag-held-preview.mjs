// Temporary diagnosis (never merged): only the held-preview part of test-check-parity.mjs, with a timeline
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
const FIXTURES = [{ name: 'en-rawmath', lang: 'en' }, { name: 'ja-mix', lang: 'ja' }, { name: 'ja-flow', lang: 'ja' }, { name: 'ja-geometry', lang: 'ja' }, { name: 'en-stale', lang: 'en', dir: STALE }, { name: 'ja-kicker', lang: 'ja' }, { name: 'en-kicker', lang: 'en' }];
const GEO = ['geoEdgeThroughBox', 'geoLineOverLabel', 'geoLabelOverlap', 'geoLabelOutsideBox', 'geoOutsideFrame', 'geoBadMarkName', 'geoClippedStroke'];
FIXTURES.push({ name: 'en-images', lang: 'en', dir: IMAGES });
const dirOf = (f) => f.dir || path.join(FIX, f.name);
// 見本が出すはずの code（見本を直して減ったら気づくように）
const WANT = {
  'en-images': ['imgTooLarge', 'imgTotal', 'imgMeta'],
  'en-rawmath': ['rawMath', 'narrFormula', 'narrNote', 'narrOrphan', 'narrMissing', 'markMissing', 'imgAlt', 'svgName', 'linkUnknown', 'linkNumber', 'linkStepRange', 'linkCount', 'legacyColorClass', 'colorOutside'],
  'en-stale': ['audioStale', 'rawMath'],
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
  const src = ['app/frame-shim.js', 'app/main.js', 'app/llm.js', 'kit/core/layout-scan.mjs', 'kit/core/geometry-check.mjs', 'kit/core/check-source.mjs', 'kit/core/motion-loop.mjs', 'kit/core/legacy-vocab.mjs', 'kit/core/step-style.mjs', 'kit/core/kicker.mjs', 'kit/core/caution.mjs', 'kit/core/bookmark.mjs', 'kit/core/tate-mix.mjs', 'kit/core/script-unclosed.mjs', 'kit/core/image-size.mjs', 'kit/core/image-meta-check.mjs', 'kit/core/legacy-parts.mjs', 'kit/core/cast.mjs']
    .map((f) => fs.readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
  const unreached = IN_EDITOR.filter((c) => !new RegExp(`["'\`]${c}["'\`]`).test(src));
  ok(!unreached.length, `inventory: every IN_EDITOR code (${IN_EDITOR.length}) appears as a string in the editor's check path` + (unreached.length ? ': not found ' + unreached.join(', ') : ''));
}

// ブラウザは 1 つだけ起動し、子のプロセス（kit/check.mjs）の launch() はそこにつなぐ（kit/browser.mjs の shareBrowser）
await shareBrowser();

// ---------------------------------------------------------------- 1. コマンド版
const CLI = {};
const CLIJ = {};   // コマンド版の --json の全体（決まりの数え上げ rules を比べる）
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
  // 5. プレビューの準備が遅い・終わらない・止まった（handoff #211）：調べていないのに「見た」としない。同時に確かめる
  //    slow：13 秒で準備が終わる → 待ってから全部の指摘（途中でスクリプトのエラーが出ても同じ：slow-error）／never：終わらず、エラーもない → 確認できませんでした／broken：スクリプトのエラーで止まる → 途中まで
  const HOLD = (mode) => {
    if (window === top) return;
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
    const page = await ctx.newPage(); const T0 = Date.now(), tag = mode + (wish === null ? '' : '+wish');
    const L = (m) => console.log(`[${tag}] ${((Date.now() - T0) / 1000).toFixed(1)} ${m}`);
    page.on('console', (m) => { const t = m.text(); if (t.startsWith('PROBE')) L(t); else if (m.type() === 'error' || m.type() === 'warning') L(`console.${m.type()} ${t.slice(0, 300)}`); });
    page.on('pageerror', (e) => L('pageerror ' + e.message)); page.on('requestfailed', (r) => L('requestfailed ' + r.url().slice(0, 120) + ' ' + (r.failure() || {}).errorText));
    // Timeline: when the frame gets the request, how late its timers run, and when the answer reaches the editor
    await page.addInitScript(() => {
      const t = Date.now(), who = window === top ? 'editor' : 'frame', p = (m) => console.log(`PROBE ${who} +${Date.now() - t} ${m}`);
      let last = Date.now(); setInterval(() => { const n = Date.now(); if (n - last > 1000) p(`timer late by ${n - last - 250} ms`); last = n; }, 250);
      if (who === 'editor') { window.addEventListener('message', (e) => { if (e.data && e.data.type === 'app-check-result') p(`got result load=${e.data.load} incomplete=${e.data.incomplete} n=${e.data.results && e.data.results.length}`); }); return; }
      window.addEventListener('message', (e) => { if (e.data && e.data.type === 'app-check') p(`got app-check id=${e.data.id} wait=${e.data.wait} DECK=${!!window.DECK} visible=${document.visibilityState}`); });
      window.addEventListener('error', (e) => p('error ' + e.message)); window.addEventListener('unhandledrejection', (e) => p('rejection ' + (e.reason && e.reason.message || e.reason)));
      window.addEventListener('load', () => p('load srcdoc=' + location.href)); });
    await page.addInitScript(HOLD, mode);
    await page.goto(`${HOST}?lang=ja`);
    await page.waitForFunction(() => !!window.__APP_TEST && !!window.__APP_TEST_OPEN);
    await page.evaluate(OPFS_WRITE, ['parity-held', wish === null ? files : plain]);
    await page.evaluate(() => window.__APP_TEST_OPEN(window.__testDir));
    await page.waitForFunction(() => { const s = window.__APP_TEST.state(); return s.allowed && !s.building && s.loads > 0 && s.frameLoaded === s.loads; }, null, { timeout: scaled(60000) });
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
    L('click check'); await page.evaluate(() => document.getElementById('b-check').click());
    await page.waitForFunction(() => { const p = document.getElementById('check-panel'); return !!p && !p.textContent.includes('確認しています'); }, null, { timeout: scaled(40000) });
    L('panel done ' + JSON.stringify(await page.evaluate(() => { const s = window.__APP_TEST.state(); return { ...s.lastQuickCheck, loads: s.loads, frameLoaded: s.frameLoaded }; })));
    const r = await page.evaluate(() => {
      const text = (id) => (document.getElementById(id) || {}).textContent || '';
      return { panel: text('check-panel'), rules: text('check-rules'), found: [...document.querySelectorAll('#panel .res')].map((e) => e.textContent) };
    });
    await ctx.close();
    return r;
  };
  const runs = [['slow'], ['slow-error'], ['never'], ['broken'], ['never', ''], ['never', '例を身近にする']], res = [];
  if (process.env.HELD_SERIAL) for (const a of runs) res.push(await held(...a)); else res.push(...await Promise.all(runs.map((a) => held(...a))));
  const [slow, slowErr, never, broken, noWish, withWish] = res;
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
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
