// 部品庫 2.0 の受け口（format spec §6.1・§6.2・§8.4。backlog #123）：同梱の再生器が 2.0 のパーツを動かすか
// test-all: serial（部品の時計（ctx.extend の実時間・自動再生が段階の終わりを待つ）を数百ミリ秒の待ちで確かめる。--jobs が 2 以上でも、最後にほかと重ねずに走らせる）
//   node tools/test-parts-host.mjs [出力先]
// 教材 tools/fixtures/parts2/（egatari.json の componentsCatalogue で 2.0。m-bars・m-flow・m-kakijun は content 表で引く写し、
// m-probe・m-boom・m-orphan は作業フォルダの埋め込みのパーツ）を組んで開き、確かめること：
//   組み立て：登録簿がパーツより前・パーツが依存の順・m-flow の tex を KaTeX で描いて texHtml と renderers を足す・m-kakijun の塊を教材の字に絞る
//   登録簿：status() は {defined, failed: [{name, version, reason}]}。factory が投げたパーツ（factory）と、それに頼るパーツ（dependency）は失敗として記録され、
//   その要素（failed[].element）は字の代わり（data-part-failure="define"）と品質チェックへの知らせ。要素の名前がぶつかる教材は組まずに断る
//   組み立て：meta が字のままの object でない埋め込みのパーツは書かずに知らせる。絞り込みの字は原稿の全部（属性の値も）・口述原稿・パーツに渡すデータ・glyphs
//   ctx：mount に mode・preview・slide・lang・slides・go・report・visited（deck はない）。slides は凍った [{key, title, steps, concl}]
//   守り（2 段）：mount・render で投げたパーツは base が止めて ctx.report("error") し、デッキは動き続ける
//   report：size は DECK.componentReports にだけ、error・data は DECK.componentErrors にも
//   layout：起動・窓の大きさが変わった・隠れていたスライドが見えた・隠れていた文書が見えた（visibilitychange）ときに呼ばれ、そのあと描き直す（entered なし）
//   entered：別のスライドから入った最初の描画だけ true。印刷（beforeprint/afterprint）・DECK.aside の描画とその戻り・動画のコマでは false
//   ctx.go：スライドへのリンクと同じに動く。知らないスライドは false
//   DECK なし：登録簿と shape・base・bars だけのページ（deck.js なし）で m-bars が mount・render できる（Appendix A 1A）
//   1.x：componentsCatalogue のない教材（examples/minimal）には登録簿が入らず、部品は DECK.MotionElement のまま
//   選んだカタログにない要素（#165。format spec §6）：1.x の教材の <m-score>（2.x だけ）・ライブラリの名前・2.x の版への固定・2.0.0 の教材の <m-cards>（2.1.0 から）は
//   組まずに断り、check --json は component-not-in-catalogue（ja・en）。2.x を選べば組める。原稿の <script> が定義する名前・注釈の中の名前・どこにもない名前は断らない。
//   手で作ったファイル（1.x の再生器に登録簿なしの 2.0 のパーツ）は ReferenceError を出さず、その要素を DECK.componentErrors に知らせ、後ろの部品は動く
import fs from 'node:fs';
import { resolveComponent } from '../kit/core/components-lock.mjs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const contentLock = JSON.parse(fs.readFileSync(path.join(ROOT, 'components.lock.json'), 'utf8'));
const partFile = (n, v) => path.join(resolveComponent(path, ROOT, contentLock, n, v), 'index.js');
const out = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-parts-host-')));
fs.mkdirSync(out, { recursive: true });
let fail = 0;
const eq2 = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const build = (src, dst, extra = []) => execFileSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), src, '-o', dst, ...extra], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

// ---------------------------------------------------------------- 組み立て
const deck = path.join(out, 'parts2.html');
// 知らせ（⚠）は stderr に出る：両方を読む
const run1 = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(ROOT, 'tools/fixtures/parts2/deck.html'), '-o', deck], { encoding: 'utf8' });
const log = run1.stdout + run1.stderr;
ok(run1.status === 0, `the 2.0 lesson builds (${run1.status})`);
const html = fs.readFileSync(deck, 'utf8');
const order = [...html.matchAll(/<script data-egatari-part="([a-z][a-z0-9-]*@[0-9][^"]*)">/g)].map((m) => m[1]);
// §6.1 Placement：登録簿は <script data-egatari-registry>、パーツは 1 つずつ <script data-egatari-part="name@version">、どれも同梱のプレーヤーの script より前
const regAt = html.indexOf('<script data-egatari-registry>'), playerAt = html.indexOf('window.DECK = window.DECK || {}');
ok(regAt >= 0 && regAt < html.indexOf('<script data-egatari-part="shape@1.0.0">') && html.lastIndexOf('<script data-egatari-part=') < playerAt, 'the registry is written before every part, and every part before the bundled player (§6.1 Placement)');
{
  // 要素の中身は E(code) だけ：逆にすると、記録の sha256（逃がす前のコード）に合う
  const { placementUnescape } = await import('../kit/core/parts2.mjs');
  const m = html.match(/<script data-egatari-part="bars@[^"]+">([\s\S]*?)<\/script>/);
  const lock2 = JSON.parse(fs.readFileSync(path.join(ROOT, 'components2.lock.json'), 'utf8'));
  const v = m && /data-egatari-part="bars@([^"]+)"/.exec(m[0])[1];
  const sha = (await import('node:crypto')).createHash('sha256').update(placementUnescape(m[1]).replace(/\r\n?/g, '\n')).digest('hex');
  ok(m && sha === lock2.parts.bars[v].sha256, `the element holds E(code): undone, it hashes to the recorded sha256 of bars@${v}`);
}
{
  // 信頼する範囲（組み立てが入れた実行系）は、パーツの要素も 1 つずつ数える（前は 1 つに数え、実行系の全体を作成者のコードと読んで、編集アプリがコードの確かめを出したまま止まった）
  const { build: buildDeck } = await import('../kit/build.mjs');
  const fx = path.join(out, 'crlf');
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), fx, { recursive: true, filter: (s) => !/[\\/](out|\.cache)$/.test(s) });
  const r0 = buildDeck(path.join(fx, 'deck.html'), { subset: false, noAudio: true });
  ok(!r0.stats.codeReasons.some((x) => /trusted part/.test(x)), `the runtime range is read as inserted: registry, parts and player (${r0.stats.codeReasons.filter((x) => /trusted/.test(x)).join('; ') || 'ok'})`);
  // Windows で作った CRLF のパーツ：LF にそろえて書く（断らない。ファイルに CR を書かない）
  const pf = path.join(fx, 'components/probe/index.js');
  fs.writeFileSync(pf, fs.readFileSync(pf, 'utf8').replace(/\r?\n/g, '\r\n'));
  const r1 = buildDeck(path.join(fx, 'deck.html'), { subset: false, noAudio: true });
  const el = /<script data-egatari-part="probe@[^"]+">([\s\S]*?)<\/script>/.exec(r1.html);
  ok(el && !el[1].includes('\r') && !r1.stats.warn.some((w) => /refused: part probe/.test(w)), 'an embedded part saved with CRLF is written with LF, not refused');
}
const at = (n) => order.findIndex((x) => x.startsWith(n + '@'));
ok(at('shape') >= 0 && at('shape') < at('base') && at('base') < at('bars') && at('base') < at('markup-reader') && at('markup-reader') < at('flow') && at('boom') < at('orphan') && at('probe') > at('base'),
  `parts in dependency order: ${order.join(' ')}`);
ok(order.length === new Set(order).size, 'each name@version is written once');
const flowJson = /<m-flow[^>]*><script type="application\/json">([\s\S]*?)<\/script>/.exec(html);
const flowData = flowJson ? JSON.parse(flowJson[1]) : null;
ok(flowData && /class="katex"/.test(flowData.nodes[0].texHtml || '') && !/katex-mathml/.test(flowData.nodes[0].texHtml), 'm-flow: nodes[].tex rendered at build time as texHtml (KaTeX, output html as the part declares)');
ok(flowData && flowData.renderers && flowData.renderers.katex && /^\d+\.\d+\.\d+$/.test(flowData.renderers.katex.version) && flowData.renderers.katex.options.output === 'html', `m-flow: renderers record ${JSON.stringify(flowData && flowData.renderers)}`);
const meta = /\/\*@egatari-block stroke-meta\*\/(.*?)\/\*@egatari-block-end\*\//s.exec(html);
const kept = meta ? Object.keys(JSON.parse(meta[1])).filter((k) => !k.startsWith('_')) : [];
ok(kept.includes('あ') && kept.includes('さ') && !kept.includes('ぬ') && kept.length < 60, `m-kakijun: stroke data subset to the lesson's characters (${kept.length} kept)`);
ok(kept.includes('ひ') && kept.includes('ほ') && kept.includes('ね'), "subset text: an attribute value (text=\"…&#x3072;\"), the data passed to parts (\\u307b) and the part's glyphs (ね) count");
const strokes = /\/\*@egatari-block strokes\*\/(.*?)\/\*@egatari-block-end\*\//s.exec(html);
const keptS = strokes ? (() => { const v = JSON.parse(strokes[1]); return Array.isArray(v) ? v.map((x) => x.char) : Object.keys(v).filter((k) => !k.startsWith('_')); })() : [];
ok(keptS.length > 0 && keptS.every((k) => kept.includes(k)) && kept.every((k) => keptS.includes(k)), `both declared blocks are subset on their own to the same text (${keptS.length} / ${kept.length})`);
ok(/refused: components\/nonlit\/index\.js: the meta of egatariParts\.define is not a literal JSON object/.test(log) && !/\/\/ ---- nonlit@/.test(html), 'an embedded part whose meta is not a literal object is reported and not written');
ok(!/component not found|is not in components2/.test(log), 'no part is missing from the build');
// 要素の名前がぶつかる教材は組まずに断る（§6.1 Order：名前の違う 2 つのパーツが <m-pie> を定義する。作り手がパーツを直す、§7.2 段 C）
{
  const cdir = path.join(out, 'conflict-src');
  fs.rmSync(cdir, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), cdir, { recursive: true });
  for (const [n, code] of [['pie', 'egatariParts.define({name: "mypie", version: "0.1.0", requires: {base: "1.0.0"}, element: "m-pie"}, function(d){ return class extends d.base.Part {}; });'],
    ['zz', 'egatariParts.define({name: "zz", version: "0.1.0", requires: {pie: "2.0.0"}, element: "m-zz"}, function(d){ return class extends HTMLElement {}; });']]) {
    fs.mkdirSync(path.join(cdir, 'components', n), { recursive: true });
    fs.writeFileSync(path.join(cdir, 'components', n, 'index.js'), code + '\n');
  }
  fs.writeFileSync(path.join(cdir, 'deck.html'), fs.readFileSync(path.join(cdir, 'deck.html'), 'utf8').replace(/<\/div>\r?\n<\/body>/, '<section class="slide" id="p-five"><h2>ぶつかり</h2><div class="body"><m-pie aria-label="円"></m-pie><m-zz aria-label="z"></m-zz></div></section>\n</div>\n</body>'));
  const rc = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(cdir, 'deck.html'), '-o', path.join(out, 'conflict.html')], { encoding: 'utf8' });
  ok(rc.status !== 0 && /<m-pie> is defined by .*one file defines an element name once/.test(rc.stdout + rc.stderr) && !fs.existsSync(path.join(out, 'conflict.html')),
    `two parts defining one element name: the build refuses and reports the conflict (${rc.status}; ${(rc.stdout + rc.stderr).split('\n').find((l) => /m-pie/.test(l)) || ''})`);
}
// 必要なパーツの版がない教材は組まずに断る。原稿の check もブラウザの起動前にエラーを返す。
{
  const dir = path.join(out, 'requires-missing-src'), dst = path.join(out, 'requires-missing.html');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.rmSync(dst, { force: true });
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), dir, { recursive: true });
  fs.mkdirSync(path.join(dir, 'components', 'needs'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'components', 'needs', 'index.js'), 'egatariParts.define({name: "needs", version: "0.1.0", requires: {base: "9.9.9", absent: "1.0.0"}, element: "m-needs"}, function(){ return class extends HTMLElement {}; });\n');
  const src = path.join(dir, 'deck.html');
  fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replace(/<\/div>\r?\n<\/body>/, '<section class="slide" id="p-needs"><h2>依存不足</h2><div class="body"><m-needs></m-needs></div></section>\n</div>\n</body>'));
  for (const extra of [[], ['--portable']]) {
    const rc = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), src, '-o', dst, ...extra], { encoding: 'utf8' });
    const log = rc.stdout + rc.stderr;
    ok(rc.status === 1 && log.includes('Part needs@0.1.0 requires base@9.9.9, which is not available. Update the parts.')
      && log.includes('Part needs@0.1.0 requires absent@1.0.0, which is not available. Update the parts.') && !fs.existsSync(dst),
    `missing requirements: build refuses, reports each requirement and writes no output (${extra.join(' ') || 'plain'})`);
  }
  for (const lang of ['ja', 'en', null]) {
    const rc = spawnSync(process.execPath, [path.join(ROOT, 'kit/check.mjs'), src, '--json', ...(lang ? ['--lang', lang] : [])], { encoding: 'utf8' });
    let result; try { result = JSON.parse(rc.stdout); } catch { /* checked below */ }
    const expected = lang === 'en' ? 'Part needs@0.1.0 requires base@9.9.9, which is not available. Update the parts.'
      : 'パーツ needs@0.1.0 が必要とする base@9.9.9 がありません。パーツを更新してください';
    ok(rc.status === 1 && result?.ok === false && result.counts.error === 2 && result.results.every((r) => r.code === 'component-requires-missing' && r.sev === 'error')
      && result.results.some((r) => r.msg.includes(expected)), `source check reports component-requires-missing in ${lang || 'deck language'} without a browser`);
  }
  fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replace('lang="ja"', 'lang="en"'));
  const enCheck = spawnSync(process.execPath, [path.join(ROOT, 'kit/check.mjs'), src], { encoding: 'utf8' });
  ok(enCheck.status === 1 && enCheck.stdout.includes('[error] Whole file: Part needs@0.1.0 requires base@9.9.9, which is not available. Update the parts.'), 'source check text follows the English deck language');
  fs.writeFileSync(src, fs.readFileSync(src, 'utf8').replaceAll('m-needs', 'm-uncatalogued'));
  const unknown = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), src, '-o', dst], { encoding: 'utf8' });
  ok(unknown.status === 0 && /component not found: m-uncatalogued/.test(unknown.stderr) && fs.existsSync(dst), 'an unknown top-level part still warns and builds');
}
// 選んだカタログにない要素（#165）：組まずに断り、直し方（egatari.json の "componentsCatalogue"）を言う。check も同じ言葉のエラー
const catDir = path.join(out, 'catalogue-src'), catSrc = path.join(catDir, 'deck.html'), catDst = path.join(out, 'catalogue.html');
{
  fs.rmSync(catDir, { recursive: true, force: true });
  fs.rmSync(catDst, { force: true });
  fs.mkdirSync(catDir, { recursive: true });
  const deckOf = (body, lang = 'en') => `<!DOCTYPE html><html lang="${lang}" data-theme="default"><head><meta charset="utf-8"><title>Catalogue</title></head>
<body><div id="stage"><section class="slide" id="score"><h2>Score</h2><div class="body">${body}</div></section></div>
<script>DECK.define("m-mine", class extends DECK.MotionElement {});</script></body></html>`;
  const SCORE = '<m-score aria-label="a scale"><script type="application/json">{"abc":"X:1\\nK:C\\nCDEF|"}</script></m-score>';
  const BARS = '<m-bars aria-label="b"><script type="application/json">{"groups":[{"label":"A","value":1}]}</script></m-bars>';
  const run = (tool, extra = []) => spawnSync(process.execPath, [path.join(ROOT, tool), catSrc, ...extra], { encoding: 'utf8' });
  const conf = (o) => { if (o) fs.writeFileSync(path.join(catDir, 'egatari.json'), JSON.stringify(o)); else fs.rmSync(path.join(catDir, 'egatari.json'), { force: true }); };
  // 1.x（既定）の教材が 2.x だけの <m-score> を使う
  fs.writeFileSync(catSrc, deckOf(`${SCORE}${BARS}<m-mine aria-label="mine"></m-mine><!-- <m-cards></m-cards> --><m-nowhere aria-label="n"></m-nowhere>`));
  conf(null);
  let rc = run('kit/build.mjs', ['-o', catDst]);
  ok(rc.status === 1 && rc.stderr.includes('<m-score> is not in parts library 1.x (the default)') && rc.stderr.includes('set "componentsCatalogue": "2" in egatari.json') && !/at build|\n\s+at /.test(rc.stderr) && !fs.existsSync(catDst),
    `1.x lesson using <m-score>: the build refuses, says what to set in egatari.json and writes nothing (${rc.status}; ${rc.stderr.split('\n')[0]})`);
  ok(!/m-mine|m-cards|m-nowhere/.test(rc.stderr.split('\n').filter((l) => !/^\s*⚠/.test(l)).join('\n')), 'the deck\'s own element, a name inside a comment and a name in no catalogue are not refused');
  rc = run('kit/build.mjs', ['-o', catDst, '--portable']);
  ok(rc.status === 1 && rc.stderr.includes('<m-score> is not in parts library 1.x') && !fs.existsSync(catDst), 'the portable export refuses it the same way');
  for (const lang of ['en', 'ja']) {
    rc = run('kit/check.mjs', ['--json', '--lang', lang]);
    let r; try { r = JSON.parse(rc.stdout); } catch { /* checked below */ }
    const want = lang === 'en' ? 'Set "componentsCatalogue": "2"' : 'egatari.json に "componentsCatalogue": "2" と書いて';
    const want2 = lang === 'en' ? 'set "componentsCatalogue": "2" in egatari.json' : want;
    ok(rc.status === 1 && r?.ok === false && r.counts.error === 1 && r.results[0].code === 'component-not-in-catalogue' && r.results[0].sev === 'error'
      && r.results[0].data.tag === 'm-score' && r.results[0].data.hint === 'select2' && r.results[0].data.value === '2' && r.results[0].msg.includes(want2),
    `check --json (${lang}) reports component-not-in-catalogue with the fix (${r ? r.results.map((x) => x.code + ': ' + x.msg).join(' | ') : rc.stdout.slice(0, 200)})`);
  }
  // 2.x を選べば組める
  conf({ componentsCatalogue: '2' });
  rc = run('kit/build.mjs', ['-o', catDst]);
  ok(rc.status === 0 && fs.existsSync(catDst) && /<script data-egatari-part="score@/.test(fs.readFileSync(catDst, 'utf8')), `the same lesson with "componentsCatalogue": "2" builds with the score part (${rc.status} ${rc.stderr.split('\n')[0]})`);
  // 2.0.0 を選んだ教材の <m-cards>（2.1.0 から）、ライブラリのパーツの名前、1.x の教材の 2.x の版への固定
  fs.writeFileSync(catSrc, deckOf('<m-cards aria-label="c"></m-cards><m-plot aria-label="p"></m-plot>'));
  conf({ componentsCatalogue: '2.0.0' });
  rc = run('kit/check.mjs', ['--json', '--lang', 'en']);
  let r2; try { r2 = JSON.parse(rc.stdout); } catch { /* checked below */ }
  const by = (t) => r2 && r2.results.find((x) => x.data && x.data.tag === t);
  ok(rc.status === 1 && by('m-cards')?.data.hint === 'select2' && by('m-cards').msg.includes('not in parts library 2.0.0') && by('m-cards').msg.includes('"componentsCatalogue": "2"')
    && by('m-plot')?.data.hint === 'library' && /plot is a library part/.test(by('m-plot').msg), `2.0.0 lesson: <m-cards> (2.1.0) and <m-plot> (a library part) are errors (${r2 ? r2.results.map((x) => x.msg).join(' | ') : ''})`);
  fs.writeFileSync(catSrc, deckOf(BARS));
  conf({ components: { bars: '2.0.0' } });
  rc = run('kit/build.mjs', ['-o', catDst]);
  ok(rc.status === 1 && rc.stderr.includes('<m-bars> is pinned to 2.0.0') && rc.stderr.includes('remove the "bars" pin'), `1.x lesson pinning a 2.x version: refused (${rc.stderr.split('\n')[0]})`);
  conf(null);
  rc = run('kit/build.mjs', ['-o', catDst]);
  ok(rc.status === 0, 'without the pin the 1.x lesson builds');
}
// 2.0 の教材も持ち運べる 1 ファイルにする（索引の照合・往復は test-parts-portable）。
{
  const tmpDeck = path.join(out, 'portable-src');
  fs.rmSync(tmpDeck, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), tmpDeck, { recursive: true });
  const portable = build(path.join(tmpDeck, 'deck.html'), path.join(out, 'parts.ega.html'), ['--portable']);
  ok(/egatari-index/.test(fs.readFileSync(path.join(out, 'parts.ega.html'), 'utf8')), 'a 2.0 lesson exports as a single file');
}

// Small clock/input lesson: the same fixture exercises talk (and a stray ?mode=learn, read as talk), video and authored output.
const ctxDir = path.join(out, 'ctx-src'), ctxDeck = path.join(out, 'ctx.html');
fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), ctxDir, { recursive: true });
fs.writeFileSync(path.join(ctxDir, 'deck.html'), `<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Context clock</title></head>
<body><div id="stage"><section class="slide" id="clock"><h2>Clock</h2><div class="body">
<m-probe id="input-clock" input-clock data-from="1" style="display:block;width:500px;height:100px"></m-probe></div></section>
<section class="slide" id="other"><h2>Other</h2><div class="body">Other slide</div></section></div></body></html>`);
fs.writeFileSync(path.join(ctxDir, 'narration.md'), '## Clock {#clock}\n[0] Clock.\n[1] Start.\n[2] Compare.\n## Other {#other}\n[0] Other.\n');
fs.writeFileSync(path.join(ctxDir, 'timeline.json'), JSON.stringify({ 'clock:1': { dur: .2 }, 'clock:2': { dur: .2 } }));
build(path.join(ctxDir, 'deck.html'), ctxDeck);

// The real vendored predict part must tolerate the dormant live bridge (#112).
const predictDir = path.join(out, 'predict-src'), predictDeck = path.join(out, 'predict.html');
fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), predictDir, { recursive: true });
fs.writeFileSync(path.join(predictDir, 'deck.html'), `<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Dormant live prediction</title></head>
<body><div id="stage"><section class="slide" id="prediction"><h2>Prediction</h2><div class="body">
<m-predict poll="p1" style="display:block;width:1000px;height:400px"><script type="application/json">{"choices":[{"label":"A"},{"label":"B"},{"label":"C"}],"answer":2,"counts":[14,3,9]}</script></m-predict>
</div></section></div></body></html>`);
fs.writeFileSync(path.join(predictDir, 'narration.md'), '## Prediction {#prediction}\n[0] Predict.\n[1] Count.\n[2] Compare.\n');
fs.rmSync(path.join(predictDir, 'timeline.json'), { force: true });
build(path.join(predictDir, 'deck.html'), predictDeck);
ok(partFile('predict', '2.0.0') === path.join(ROOT, 'vendor/components/sha256/2ec05263e6fe8c9cfd7919e4e8031202997d40dceaa93b962fb47c29c3aa972d/index.js')
  && fs.readFileSync(predictDeck, 'utf8').includes('<script data-egatari-part="predict@2.0.1">'), 'prediction lesson uses the real vendored predict@2.0.1');

// Node の部分だけでも、組み立て・索引の受け口を確かめられる。
if (process.env.EGATARI_TEST_NO_BROWSER === '1') {
  console.log('SKIP browser host checks');
  process.exit(fail ? 1 : 0);
}

// 配置を測ってから出る知らせ：CLI がほかの画面を検査して開き直しても失わない。
{
  const dir = path.join(out, 'layout-report-src');
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), dir, { recursive: true });
  const probe = path.join(dir, 'components/probe/index.js');
  fs.writeFileSync(probe, fs.readFileSync(probe, 'utf8').replace('layout(ctx){', 'layout(ctx){ if (this.id === "probe-a" && this.closest(".slide").classList.contains("active")) ctx.report("layout", "[probe] labels need more room");'));
  for (const lang of ['ja', 'en']) {
    const checked = spawnSync(process.execPath, [path.join(ROOT, 'kit/check.mjs'), path.join(dir, 'deck.html'), '--json', '--lang', lang], { encoding: 'utf8', maxBuffer: 64 << 20 });
    const result = JSON.parse(checked.stdout), finding = result.results.find((r) => r.code === 'compLayout' && r.data.msg.includes('labels need more room'));
    ok(finding && finding.sev === 'warn' && finding.id === 'p-one' && /m-probe/.test(finding.msg), `CLI: layout report survives other slides and reloads (${lang})`);
  }
}

// ---------------------------------------------------------------- 再生
const b = await launch();
const open = async (url, vp = { width: 1280, height: 720 }) => {
  const p = await b.newPage({ viewport: vp });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(url);
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(20000) });
  await p.evaluate(() => document.fonts.ready);
  return { p, errs };
};
const { p, errs } = await open(fileUrl(deck));
// A live client with no reveals and no live client both retain author counts.
for (const hasLive of [true, false]) {
  const prediction = await open(fileUrl(predictDeck));
  const result = await prediction.p.evaluate((hasLive) => {
    const calls = [];
    if (hasLive) DECK.live = { poll: (id) => { calls.push(id); return null; } };
    else delete DECK.live;
    DECK.go(0, 1, false);
    const el = document.querySelector('m-predict');
    // Also exercise a host context that omits live entirely (rather than passing null).
    if (!hasLive) el.render(1, Infinity, { mode: 'talk', preview: false, entered: false });
    return { live: !!el._ctx.live, poll: el._ctx.live ? el._ctx.live.poll('p1') : null, calls,
      values: el.rows.map((r) => r.val.textContent),
      bars: el.rows.every((r) => +r.bar.getAttribute('width') > 0 && +r.bar.getAttribute('opacity') > 0),
      controls: el.rows.every((r) => r.ctl.style.display !== 'none'), fields: el.rows.map((r) => r.field.value),
      liveLabel: el.liveEl.getAttribute('opacity'), errors: DECK.componentErrors };
  }, hasLive);
  const label = hasLive ? 'ctx.live.poll returns null' : 'no ctx.live';
  ok(result.live === hasLive && result.poll === null && (hasLive ? result.calls.length > 1 && result.calls.every((id) => id === 'p1') : result.calls.length === 0),
    `m-predict: ${label} fixture reaches the expected context`);
  ok(eq2(result.values, ['14', '3', '9']) && result.bars && result.controls && eq2(result.fields, ['14', '3', '9']) && result.liveLabel === '0',
    `m-predict: ${label} renders author counts, editable controls and no live label`);
  ok(result.errors.length === 0 && prediction.errs.length === 0, `m-predict: ${label} has no component or page errors (${prediction.errs.join(' | ')})`);
  await prediction.p.close();
}
// 既に組まれた依存不足のファイルも開けて、残るパーツとスライドは再生できる。
{
  const oldFile = path.join(out, 'old-requires-missing.html');
  const oldHtml = html.replace('name: "probe", version: "0.1.0", requires: {base: "1.0.0"}', 'name: "probe", version: "0.1.0", requires: {base: "9.9.9"}');
  ok(oldHtml !== html, 'existing-file fixture has an unavailable requirement');
  fs.writeFileSync(oldFile, oldHtml);
  const old = await open(fileUrl(oldFile));
  const status = await old.p.evaluate(() => egatariParts.status());
  ok(status.failed.some((f) => f.name === 'probe' && f.reason === 'missing') && status.defined.includes('bars@2.0.0'), 'existing file: missing requirement is reported while other parts are defined');
  await old.p.evaluate(() => DECK.go(1, 1, false));
  ok(await old.p.evaluate(() => DECK.state().slide === 2 && DECK.state().step === 1) && old.errs.length === 0, 'existing file: playback continues without uncaught errors');
  await old.p.close();
}
const st = await p.evaluate(() => egatariParts.status());
ok(eq2(Object.keys(st), ['defined', 'failed']) && st.failed.some((f) => f.name === 'boom' && f.element === 'm-boom' && f.reason === 'factory') && st.failed.some((f) => f.name === 'orphan' && f.element === 'm-orphan' && f.reason === 'dependency'),
  `registry status(): the failed factory (factory) and its dependant (dependency): ${st.failed.map((f) => f.name + ': ' + f.reason).join(' | ')}`);
ok(['bars@2.0.0', 'flow@2.0.1', 'kakijun@2.0.0', 'probe@0.1.0'].every((t) => st.defined.includes(t)), 'registry defined the element parts');
const fb = await p.evaluate(() => ['m-boom', 'm-orphan'].map((t) => { const e = document.querySelector(t); const x = e && e.querySelector('[data-part-failure="define"]'); return x ? x.textContent : null; }));
ok(fb[0] === '作れないパーツ' && fb[1] === '頼る先が作れないパーツ', `failed parts show their text equivalent (${JSON.stringify(fb)})`);
const m0 = await p.evaluate(() => window.__probe.mounts.find((m) => m.id === 'probe-a'));
ok(m0 && ['extend', 'go', 'lang', 'live', 'mode', 'preview', 'report', 'slide', 'slides', 'visited'].every((k) => m0.keys.includes(k)) && !m0.hasDeck, `ctx at mount: ${m0 && m0.keys.join(',')} (no deck)`);
ok(m0 && m0.lang === 'ja' && m0.slide === 'p-one' && m0.frozen && JSON.stringify(m0.slides[0]) === JSON.stringify(['p-one', '棒と試験のパーツ', 3, true]) && JSON.stringify(m0.slides[3]) === JSON.stringify(['p-four', '絞り込み', 3, false]),
  `ctx.slides: ${JSON.stringify(m0 && m0.slides)}`);
ok(await p.evaluate(() => !!document.querySelector('m-bars svg rect, m-bars svg path')), 'm-bars 2.0 drew its SVG');
const lay0 = await p.evaluate(() => window.__probe.layouts.filter((x) => x.id === 'probe-a').length);
ok(lay0 >= 1, `layout called for the visible slide at start (${lay0})`);

// 守りと知らせ
await p.evaluate(() => DECK.go(1, 1, false));
await p.waitForTimeout(300);
const s2 = await p.evaluate(() => ({
  state: DECK.state(), step1: document.querySelector('#p-two [data-step="1"]').classList.contains('on'),
  fr: document.querySelector('#probe-render [data-part-failure="error"]') && document.querySelector('#probe-render [data-part-failure="error"]').textContent,
  fm: !!document.querySelector('#probe-mount [data-part-failure="error"]'),
  errors: DECK.componentErrors.map((r) => [r.tag, r.code || r.kind, r.msg]), reports: DECK.componentReports.map((r) => [r.tag, r.code, r.msg]),
}));
ok(s2.state.slide === 2 && s2.state.step === 1 && s2.step1, 'the deck keeps going after parts throw (slide 2, step 1 shown)');
ok(s2.fr === '描けない試験のパーツ' && s2.fm, 'mount and render exceptions are contained by base (fallback with the text equivalent)');
ok(s2.errors.some((e) => e[0] === 'm-probe' && e[1] === 'error' && /^\[probe\] render: probe render failed/.test(e[2])) && s2.errors.some((e) => e[1] === 'error' && /^\[probe\] mount/.test(e[2])), 'contained exceptions reach DECK.componentErrors as ctx.report("error")');
ok(s2.reports.some((r) => r[0] === 'm-probe' && r[1] === 'size') && !s2.errors.some((e) => e[1] === 'size'), 'ctx.report("size") is in DECK.componentReports, not in the errors');
ok(s2.errors.filter((e) => /^\[probe\] render/.test(e[2])).length === 1, 'the same report is kept once');
ok(errs.length === 0, `no uncaught page errors (${errs.join(' | ')})`);

// entered と layout（隠れていたスライドが見えた）
const mark = () => p.evaluate(() => { window.__probe.renders.length = 0; window.__probe.layouts.length = 0; });
const renders = () => p.evaluate(() => window.__probe.renders.filter((r) => r.id === 'probe-a'));
await mark();
await p.evaluate(() => DECK.go(0, 0, false));
let r = await renders();
ok(r.length >= 1 && r[0].entered === true, `entering slide 1 from slide 2: entered true (${JSON.stringify(r.map((x) => x.entered))})`);
ok((await p.evaluate(() => window.__probe.layouts.filter((x) => x.id === 'probe-a').length)) >= 1, 'layout called when the hidden slide becomes visible');
await mark();
await p.evaluate(() => DECK.next());
await p.waitForTimeout(200);
r = await renders();
ok(r.length >= 1 && r.every((x) => x.entered === false), 'stepping within the slide: entered false');
// 印刷：beforeprint で全部のスライドを描き、afterprint で戻る。どれも entered false
await mark();
await p.evaluate(() => { window.dispatchEvent(new Event('beforeprint')); window.dispatchEvent(new Event('afterprint')); });
r = await renders();
ok(r.length >= 2 && r.every((x) => x.entered === false), `print renders and the return: entered false (${r.length} renders)`);
ok((await p.evaluate(() => DECK.state())).slide === 1, 'after print the viewer is back on slide 1');
// 縮図（DECK.aside）：別のスライドを描いて戻る
await mark();
await p.evaluate(() => DECK.aside(() => { DECK.seek(2, 0, Infinity); DECK.seek(1, 0, Infinity); DECK.seek(0, 1, Infinity); }));
r = await renders();
ok(r.length >= 2 && r.every((x) => x.entered === false), 'DECK.aside renders and the return: entered false');
await mark();
await p.evaluate(() => DECK.go(1, 0, false));
await p.evaluate(() => DECK.go(0, 0, false));
r = await renders();
ok(r.length >= 1 && r[0].entered === true, 'a real jump after them still enters (entered true)');
// 文書が隠れて、また見えた（visibilitychange。§8.4 Layout）
await mark();
await p.evaluate(() => {
  const set = (v) => { Object.defineProperty(document, 'visibilityState', { value: v, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
  set('hidden');
  window.__hiddenLayouts = window.__probe.layouts.length;
  set('visible');
});
const vis = await p.evaluate(() => ({ hidden: window.__hiddenLayouts, after: window.__probe.layouts.filter((x) => x.id === 'probe-a').length }));
r = await renders();
ok(vis.hidden === 0 && vis.after >= 1 && r.length >= 1 && r.every((x) => x.entered === false), `visibilitychange to visible: layout (${vis.after}) then a render without entering; nothing while hidden`);
// 大きさが変わった
await mark();
await p.setViewportSize({ width: 900, height: 600 });
await p.waitForTimeout(300);
const lays = await p.evaluate(() => window.__probe.layouts.filter((x) => x.id === 'probe-a').length);
r = await renders();
ok(lays >= 1 && r.length >= 1 && r.every((x) => x.entered === false), `resize: layout (${lays}) then a render without entering`);
// ctx.go と ctx.visited
const go = await p.evaluate(() => {
  const c = document.getElementById('probe-a')._ctx;
  const bad = c.go('no-such-slide');
  const before = c.visited('p-three');
  const good = c.go('p-three');
  return { bad, before, good, state: DECK.state(), after: c.visited('p-three') };
});
ok(go.bad === false && go.good === true && go.state.slide === 3 && go.before === false && go.after === true, `ctx.go moves like a link; ctx.visited (${JSON.stringify(go)})`);
ok((await p.evaluate(() => DECK.links().depth)) === 1, 'ctx.go is a link: the back trail has one entry');
// m-flow は描いた式を出し、描いていないという知らせはない
await p.evaluate(() => DECK.go(2, DECK.slides[2]._max, false));
await p.waitForTimeout(300);
const fl = await p.evaluate(() => ({ katex: document.querySelectorAll('m-flow .katex').length, notRendered: DECK.componentReports.some((r) => /not rendered/.test(r.msg)) }));
ok(fl.katex === 2 && !fl.notRendered, `m-flow shows the build-time rendered formulas (${fl.katex} .katex)`);
await p.evaluate(() => DECK.go(3, DECK.slides[3]._max, false));
await p.waitForTimeout(400);
ok(await p.evaluate(() => document.querySelectorAll('m-kakijun svg path').length > 0 && !DECK.componentErrors.some((r) => r.tag === 'm-kakijun')), 'm-kakijun draws from the subset data');
await p.screenshot({ path: path.join(out, 'kakijun.png') });
await p.close();

// 動画のコマ：entered はいつも false
{
  const v = await open(fileUrl(deck) + '?mode=video');
  await v.p.evaluate(() => { window.__probe.renders.length = 0; DECK.seek(1, 0, Infinity); DECK.seek(0, 0, 0); DECK.seek(0, 1, 0.2); });
  const vr = await v.p.evaluate(() => window.__probe.renders.filter((r) => r.id === 'probe-a'));
  ok(vr.length >= 2 && vr.every((x) => x.entered === false), 'video frames: entered false');
  await v.p.close();
}

// ctx.extend: actual input controls, live time past duration, step/jump reset, authored outputs and autoplay.
for (const mode of ['talk', 'learn']) {
  const clockPage = await open(fileUrl(ctxDeck) + '?mode=' + mode), cp = clockPage.p;
  if (mode === 'learn') ok(await cp.evaluate(() => DECK.mode === 'talk' && document.querySelector('#input-clock')._ctx.mode === 'talk'), 'learn: ?mode=learn is read as talk, and parts get ctx.mode "talk" (Player P1)');
  await cp.evaluate(() => DECK.go(0, 1, true));
  const baseline = await cp.evaluate(() => JSON.stringify(DECK.timeline()));
  await cp.locator('[data-extend="60"]').click();
  await cp.locator('[data-extend="0"]').click();
  await cp.waitForTimeout(350);
  let result = await cp.evaluate(() => ({ inputs: __probe.inputs, last: __probe.renders.filter((r) => r.id === 'input-clock').at(-1),
    duration: document.querySelector('#input-clock').duration(1), tl: JSON.stringify(DECK.timeline()) }));
  ok(eq2(result.inputs, [60, 60]) && result.last.t > .2 && result.last.t !== 'inf' && result.duration === .2 && result.tl === baseline,
    `${mode}: extend(+60/0) returns totals, live clock passes duration(k), duration and timeline unchanged`);
  await cp.locator('[data-extend="-60"]').click();
  // The step (0.2 s) has already run past its end, so -60 stops where nothing remains: total = elapsed - duration.
  const shortened = await cp.evaluate(() => __probe.inputs.at(-1));
  ok(shortened >= 0 && shortened < 60, `${mode}: extend(-60) stops at zero remaining (${shortened})`);
  await cp.locator('[data-extend="60"]').click();
  await cp.evaluate(() => { DECK.next(); DECK.prev(); });
  ok(await cp.evaluate((shortened) => document.querySelector('#input-clock')._ctx.extend(0) === 60 + shortened && __probe.renders.some((r) => r.reset), shortened), `${mode}: input survives forward/back steps and ctx.reset`);
  const aside = await cp.evaluate(() => {
    __probe.renders.length = 0;
    DECK.aside(() => DECK.seek(0, 1, Infinity));
    window.dispatchEvent(new Event('beforeprint')); window.dispatchEvent(new Event('afterprint'));
    return { renders: __probe.renders, extension: document.querySelector('#input-clock')._ctx.extend(0), tl: JSON.stringify(DECK.timeline()) };
  });
  ok(aside.renders.some((r) => r.extension === 0 && r.t === 'inf') && aside.extension === 60 + shortened && aside.tl === baseline,
    `${mode}: print/aside use author values and preserve viewer totals on return`);
  await cp.evaluate(() => DECK.go(0, 1, false));
  ok(await cp.evaluate(() => document.querySelector('#input-clock')._ctx.extend(0) === 0), `${mode}: same-slide jump resets extension`);
  await cp.locator('[data-extend="60"]').click();
  await cp.evaluate(() => { DECK.go(1, 0, false); DECK.prev(); DECK.prev(); });
  ok(await cp.evaluate(() => document.querySelector('#input-clock')._ctx.extend(0) === 0), `${mode}: re-entry from another slide resets extension`);
  await cp.evaluate(() => { DECK.go(0, 1, true); DECK.autoplay(true); document.querySelector('[data-extend="60"]').click(); });
  await cp.waitForTimeout(350);
  ok(await cp.evaluate(() => DECK.state().step === 1 && document.querySelector('#input-clock')._ctx.extend(0) === 60), `${mode}: autoplay waits past the authored step end`);
  await cp.locator('[data-extend="-60"]').click();
  // 縮めると自動再生の終わりの時計が残り 0 で掛け直され（kit/deck.js の scheduleAutoEnd）、次の段階へ進む。進むまで待つ（固定の 80 ms では、遅い macOS の CI で
  // 時計と描画が間に合わずに落ちた）。縮めなければ 60 秒待つので、5 秒の期限で「縮めると進む」を見分けられる
  // 進んだ後も自動再生は続く。段階 2 は 0.2 秒で終わり、次のスライド（Other）の段階 0 へ移るので、step は 0 に戻る。
  // 遅い CI では、待ちが解けてから見直すまでにそこまで進み、step だけを見ると落ちた（handoff #120）。「進んだ」＝段階 2 以上か、次のスライド
  const advanced = () => { const s = DECK.state(); return s.slide > 1 || s.step >= 2; };
  const moved = await cp.waitForFunction(advanced, null, { timeout: scaled(5000) }).then(() => true, () => false);
  ok(moved, `${mode}: shortening the elapsed autoplay wait advances ` + JSON.stringify(await cp.evaluate(() => DECK.state())));
  await cp.evaluate(() => DECK.autoplay(false));

  // Stub the live layer with its real aggregate store; no connection, service or server is involved.
  const bridge = fs.readFileSync(path.join(ROOT, 'kit/live.js'), 'utf8');
  await cp.evaluate((code) => {
    DECK.go(0, 1, false);
    window.__noLive = document.querySelector('#input-clock')._ctx.live === null;
    DECK.live = new Function('live', code + '; return {poll: pollResult, setPollResult: setPollResult};')(
      { activities: { 'clock:1': [{ id: 'p1', kind: 'poll', choices: ['A', 'B'] }] } });
    DECK.live.setPollResult('p1', { revealed: false, counts: [2, 1] });
  }, bridge.slice(bridge.indexOf('var pollResults ='), bridge.indexOf('function setState(s, why)')));
  ok(await cp.evaluate(() => __noLive && __probe.renders.at(-1).counts === null), `${mode}: ctx.live is null without live; unrevealed counts unavailable`);
  await cp.evaluate(() => DECK.live.setPollResult('p1', { revealed: true, counts: [1, 1] }));
  ok(await cp.evaluate(() => __probe.renders.at(-1).counts === null), `${mode}: fewer than three answers unavailable`);
  await cp.evaluate(() => DECK.live.setPollResult('p1', { revealed: true, counts: [2, 1] }));
  ok(await cp.evaluate(() => JSON.stringify(__probe.renders.at(-1).counts) === '[2,1]' && !__probe.renders.at(-1).entered), `${mode}: revealed counts redraw the current step without entry`);
  const liveAside = await cp.evaluate(() => {
    __probe.renders.length = 0;
    DECK.aside(() => DECK.seek(0, 1, Infinity));
    window.dispatchEvent(new Event('beforeprint')); window.dispatchEvent(new Event('afterprint'));
    return __probe.renders.map((r) => r.counts);
  });
  ok(liveAside[0] === null && eq2(liveAside.at(-1), [2, 1]), `${mode}: exported/print rendering omits counts and viewer rendering restores them`);
  ok(clockPage.errs.length === 0, `${mode}: input/live fixture has no page errors (${clockPage.errs.join(' | ')})`);
  await cp.close();
}
{
  const video = await open(fileUrl(ctxDeck) + '?mode=video');
  const result = await video.p.evaluate(() => {
    DECK.live = { poll: () => [2, 1] };
    DECK.seek(0, 1, .3);
    const ctx = document.querySelector('#input-clock')._ctx, tl = JSON.stringify(DECK.timeline());
    return { result: ctx.extend(60), live: ctx.live, total: DECK.stepExtension(0, 1),
      unchanged: tl === JSON.stringify(DECK.timeline()), last: __probe.renders.at(-1) };
  });
  ok(result.result === 0 && result.total === 0 && result.live === null && result.unchanged && result.last.t === .3 && result.last.counts === null,
    'video: extension commands ignored, author time/timeline retained and live counts omitted');
  await video.p.close();
}

// DECK なし（Appendix A 1A：再生器は ctx のほかは何も渡さない）
{
  const pg = await b.newPage();
  const errs2 = [];
  pg.on('pageerror', (e) => errs2.push(e.message));
  const v2 = (n, v) => fs.readFileSync(partFile(n, v), 'utf8');
  const scripts = [fs.readFileSync(path.join(ROOT, 'kit/parts-registry.js'), 'utf8'), v2('shape', '1.0.0'), v2('base', '1.0.0'), v2('bars', '2.0.0')];
  await pg.setContent(`<!doctype html><html lang="en"><body><m-bars id="b" style="display:block;width:800px;height:400px"><script type="application/json">{"groups":[{"label":"A","value":1},{"label":"B","value":2}]}</script></m-bars></body></html>`);
  for (const s of scripts) await pg.addScriptTag({ content: s });
  const res = await pg.evaluate(() => {
    const reports = [];
    const ctx = { mode: 'talk', preview: false, slide: 's1', instant: true, entered: true, lang: 'en', slides: Object.freeze([Object.freeze({ key: 's1', title: 'S', steps: 2, concl: false })]),
      go: () => false, report: (c, m) => reports.push([c, m]), visited: () => false };
    const e = document.getElementById('b');
    e.mount(ctx);
    e.render(e.steps, Infinity, ctx);
    return { deck: typeof window.DECK, steps: e.steps, svg: !!e.querySelector('svg'), reports };
  });
  ok(res.deck === 'undefined' && res.steps === 2 && res.svg && res.reports.length === 0 && errs2.length === 0, `m-bars runs with the registry and a ctx only, no DECK (${JSON.stringify(res)}${errs2.length ? ' ' + errs2.join(' | ') : ''})`);
  await pg.close();
}

// 1.x の教材は変わらない
{
  const min = path.join(out, 'minimal.html');
  build(path.join(ROOT, 'examples/minimal/deck.html'), min);
  const mh = fs.readFileSync(min, 'utf8');
  ok(!/data-egatari-registry/.test(mh) && !mh.includes('defineProperty(globalThis, "egatariParts"') && /DECK\.define\("m-sweep"/.test(mh), 'a 1.x lesson gets no registry and keeps DECK.define');
  const m = await open(fileUrl(min));
  const x = await m.p.evaluate(() => { const c = DECK.slides.flatMap((s) => s._comps)[0]; return { v1: c instanceof DECK.MotionElement, v2: c._v2, reg: window.egatariParts ? (window.egatariParts.playerGuard ? 'guard' : 'registry') : 'none', errors: DECK.componentErrors.length }; });
  ok(x.v1 && x.v2 === false && x.reg === 'guard' && x.errors === 0 && m.errs.length === 0, `1.x parts stay DECK.MotionElement; only the player's guard stands in for the registry (${JSON.stringify(x)})`);
  await m.p.close();
}
// "componentsCatalogue": "2" の教材でも、原稿自身の <script> が使う 1.x の補助（DECK.define・DECK.MotionElement・DECK.el）は残す（黙って動かなくならない）
{
  const inl = path.join(out, 'inline-define.html');
  fs.writeFileSync(catSrc, `<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Inline</title></head>
<body><div id="stage"><section class="slide" id="inl"><h2>Inline</h2><div class="body"><m-mine aria-label="mine" style="display:block;height:100px"></m-mine>
<m-bars aria-label="b" style="height:300px"><script type="application/json">{"groups":[{"label":"A","value":1},{"label":"B","value":2}]}</script></m-bars></div></section></div>
<script>DECK.define("m-mine", class extends DECK.MotionElement { static steps = 1; mount(){ this.appendChild(DECK.el("svg", {width: 10, height: 10})); } });</script></body></html>`);
  fs.writeFileSync(path.join(catDir, 'egatari.json'), JSON.stringify({ componentsCatalogue: '2' }));
  build(catSrc, inl);
  const ih = fs.readFileSync(inl, 'utf8');
  ok(/<script data-egatari-registry>/.test(ih) && /DECK\.define = function/.test(ih), 'catalogue 2 with the deck\'s own DECK.define: the registry and the 1.x helpers are both written');
  const m = await open(fileUrl(inl));
  const x = await m.p.evaluate(() => ({ mine: !!customElements.get('m-mine') && !!document.querySelector('m-mine svg'), bars: !!document.querySelector('m-bars svg'), reg: window.egatariParts && !window.egatariParts.playerGuard, errors: DECK.componentErrors.length }));
  ok(x.mine && x.bars && x.reg && x.errors === 0 && m.errs.length === 0, `catalogue 2: the deck's inline DECK.define part and the 2.x part both run (${JSON.stringify(x)}${m.errs.length ? ' ' + m.errs.join(' | ') : ''})`);
  await m.p.close();
  // 補助を使わない 2.x だけの教材は今までどおり外す
  fs.writeFileSync(catSrc, fs.readFileSync(catSrc, 'utf8').replace(/<script>DECK\.define[\s\S]*?<\/script>/, '').replace(/<m-mine[^>]*><\/m-mine>/, ''));
  build(catSrc, inl);
  ok(!/DECK\.define = function/.test(fs.readFileSync(inl, 'utf8')), 'catalogue 2 without the 1.x helpers in the deck: the player stays without them');
}
// 手で作ったファイル：1.x の再生器に、登録簿なしで 2.0 のパーツ（score）を足す。ReferenceError を出さず、要素を知らせ、後ろの 1.x の部品は動く
{
  const hand = path.join(out, 'hand-made.html');
  fs.writeFileSync(catSrc, `<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Hand</title></head>
<body><div id="stage"><section class="slide" id="hand"><h2>Hand</h2><div class="body"><m-sweep aria-label="s"></m-sweep></div></section></div></body></html>`);
  fs.rmSync(path.join(catDir, 'egatari.json'), { force: true });
  build(catSrc, hand);
  let h = fs.readFileSync(hand, 'utf8');
  const at2 = h.indexOf('// ---- m-sweep');
  h = h.slice(0, at2) + '// ---- m-score (hand-made)\n' + fs.readFileSync(partFile('score', '2.0.0'), 'utf8').replace(/<\/script/gi, '<\\/script') + '\n' + h.slice(at2);
  h = h.replace('<m-sweep translate="no" aria-label="s">', '<m-score aria-label="a scale"></m-score><m-sweep translate="no" aria-label="s">');   // 組み立てがパーツに translate="no" を付ける（#194）
  fs.writeFileSync(hand, h);
  const m = await open(fileUrl(hand));
  const x = await m.p.evaluate(() => ({ errs: DECK.componentErrors.map((e) => ({ tag: e.tag, phase: e.phase, reason: e.reason, msg: e.msg })), score: !!customElements.get('m-score'), sweep: !!customElements.get('m-sweep'),
    box: (document.querySelector('m-score [data-part-failure]') || {}).textContent || '' }));
  const e0 = x.errs.find((e) => e.tag === 'm-score');
  ok(m.errs.length === 0 && e0 && e0.phase === 'define' && e0.reason === 'registry' && /componentsCatalogue/.test(e0.msg) && !x.score && x.sweep && x.box === 'a scale',
    `hand-made 1.x file with a 2.x part: no ReferenceError, the element is reported in DECK.componentErrors and the parts after it still run (${JSON.stringify(x)}${m.errs.length ? ' ' + m.errs.join(' | ') : ''})`);
  await m.p.close();
}
// 作業フォルダのパーツが、逃がしたコードを元に戻せない字（<\/script・<\!--・CR）を持つ：書かずに知らせる（format spec §6.1 Placement）
{
  const dir = path.join(out, 'unsafe-src'), src = path.join(dir, 'deck.html'), dst = path.join(out, 'unsafe.html');
  fs.mkdirSync(path.join(dir, 'components', 'unsafe'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'egatari.json'), JSON.stringify({ componentsCatalogue: '2' }));
  fs.writeFileSync(path.join(dir, 'components', 'unsafe', 'index.js'), 'egatariParts.define({name: "unsafe", version: "0.1.0", element: "m-unsafe"}, function(){\n  var s = "<\\/script>";\n  return class extends HTMLElement { get steps(){ return 0; } mount(){} render(){} };\n});\n');
  fs.writeFileSync(src, `<!DOCTYPE html><html lang="en" data-theme="default"><head><meta charset="utf-8"><title>Unsafe</title></head>
<body><div id="stage"><section class="slide" id="u"><h2>Unsafe</h2><div class="body"><m-unsafe aria-label="u" style="display:block;height:50px"></m-unsafe></div></section></div></body></html>`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), src, '-o', dst], { encoding: 'utf8' });
  const h = fs.existsSync(dst) ? fs.readFileSync(dst, 'utf8') : '';
  ok(/refused: part unsafe@0\.1\.0 .*§6\.1 Placement/.test(r.stdout + r.stderr) && !h.includes('data-egatari-part="unsafe@0.1.0"'), `a working folder's part whose code has <\\/script is not written, and the build says why (${(r.stdout + r.stderr).split('\n').find((l) => /unsafe/.test(l)) || ''})`);
}
await b.close();
console.log(fail ? `${fail} failed` : 'all ok');
process.exit(fail ? 1 : 0);
