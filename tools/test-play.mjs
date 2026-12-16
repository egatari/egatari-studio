// Egatari Viewer（play/、viewer.egatari.org）の試験（npm test の test-play）
//   node tools/test-play.mjs <作業用のフォルダ>
// _play/ を一時フォルダに組み（tools/build-play.mjs。試験の部屋だけループバックを許す版）、_headers を読んで同じ見出しを付ける小さなサーバーで配る
// （Cloudflare の静的なファイルと同じ。POST /share は play/worker.js と同じ 303）。確かめること：
//  1. 組み立て：_headers（CSP・frame-ancestors・X-Frame-Options）・manifest（192・512 の画像・share_target）・sw.js の一覧（自分のファイルだけ）
//  2. 再生専用と編集可の Egatari ファイルを開く（種類の表示・題・sandbox の枠・srcdoc・信頼する先頭部分の CSP）
//  2b. キー：送りのキー（矢印・Space・PageUp/PageDown・Home/End）は、開いた直後・Viewer の帯やボタン・ライブの欄のボタン・教材の中・タブを戻った後の
//     どこにフォーカスがあっても教材を 1 つだけ動かす（tools/viewer-keys-check.mjs）。ライブの質問の欄のキーは欄に残る
//  3. sandbox：教材から親の DOM・localStorage・IndexedDB・OPFS・cookie・fetch・WebSocket・親への遷移に届かない
//  4. 枠の中を断る：見出しのあるサーバーでは読み込まれず、見出しのないサーバーでも guard.js が止める
//  5. service worker：キャッシュは自分のファイルだけ（教材を開いても増えない）・初めに開いた後はオフラインで開ける（読み込み直しも）・
//     新しい版は次に開いたときから（再生中・ほかの窓で教材を再生している間は入れ替えない。更新のボタンはない）
//  6. 最近のファイル：OPFS と IndexedDB の両方で、保存・一覧・開き直し・1 つ削除・すべて削除・残さない設定。「ファイルを開く」の下の 1 行（この端末にコピーを残す・共有の端末・すべて削除）
//  7. share_target：service worker が受けて開く／service worker がないときは知らせ
//  8. リンク：教材が頼んだリンクは決まり（kit/core/link-policy.mjs）の箱をページの側に出す。開かない scheme・相対・別の host の字・
//     同じ host の 2 度目・偽の送り手（枠でない窓）の頼みは無視
//  9. ライブのない教材は通信 0（開いてから閉じるまで要求も WebSocket もない）。教材のバイトはどの要求・WebSocket の送信にも入らない（ライブに参加しても）
//     ファイルが自分の CSP の <meta>（format spec §4.2。F1 からすべてのファイルに入る）を持っていても再生でき、その決まりも枠の中で効く
//     間違いの知らせ（Egatari ファイルでない・大きすぎる・オフラインで参加）は次にすることで終わる
// 10. ライブ：参加する前・窓の外は通信 0、参加する（ページが WebSocket を持つ。教材の枠はつながない）・質問・投票の段階で板が開く・投票・
//     このページが許さない endpoint は参加のページへのリンクだけ。試験の部屋は tools/live-fake-server.mjs
// 11. 電話の幅で横にはみ出さない・ボタンに名前がある
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { buildPlay, pageCsp } from './build-play.mjs';
import { LivePolicy } from '../kit/core/live-policy.mjs';
import { scanLesson } from '../play/scan.mjs';
import { decideLink } from '../play/links.mjs';
import { faviconSvg } from '../kit/core/favicon.mjs';
import { liveCsp } from '../kit/core/live.mjs';
import { startFakeLive } from './live-fake-server.mjs';
import { checkViewerKeys } from './viewer-keys-check.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-play-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms = 8000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await f()) return true; } catch { /* retry */ } await sleep(60); } try { return !!(await f()); } catch { return false; } };

// ---------------------------------------------------------------- fixtures
console.log('fixtures');
const deckDir = path.join(work, 'deck');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), deckDir, { recursive: true });
const deck = path.join(deckDir, 'deck.html');
await buildPortable(deck, {});   // docId
const fake = await startFakeLive();
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
// v0.6: a slide's key is its stable id (format spec §8.1; the build writes it into deck.html), not its title. The poll is on slide 2
const SLIDE2 = [...fs.readFileSync(deck, 'utf8').matchAll(/<section class="slide[^"]*"[^>]*\bid="([^"]+)"/g)][1][1];
const POLL_STEP = `${SLIDE2}:0`;
const ACTS = { '*': [{ id: 'qa', kind: 'qa' }], [POLL_STEP]: [{ id: 'p1', kind: 'poll', prompt: '学習率を大きくすると？', choices: ['速く収束', '発散しうる', '変わらない'], label: '2 枚目・ステップ 1' }] };
const cfgPath = path.join(deckDir, FORMAT.CONFIG_FILE);
const cfg0 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const playOnly = (await buildPortable(deck, { playOnly: true })).html;
const editable = (await buildPortable(deck, {})).html;
fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg0, extensions: { live: { v: 1, endpoint: fake.endpoint, activities: ACTS } } }, null, 2) + '\n');
const room = (from, to, endpoint = fake.endpoint) => ({ v: 1, optionalAddition: { kept: true }, endpoint, room: 'r-7k2q6xw4', key: 'Q2xhc3Nyb29tS2V5MDAwMD', window: { from: iso(from), to: iso(to) } });
const now = Date.now();
const live = (await buildPortable(deck, { playOnly: true, liveDevLoopback: true, live: room(now - 60e3, now + 2 * 3600e3) })).html;
const early = (await buildPortable(deck, { playOnly: true, liveDevLoopback: true, live: room(now + 3600e3, now + 7200e3) })).html;
// an endpoint this page does not allow (another loopback port): the join link only
const other = (await buildPortable(deck, { playOnly: true, liveDevLoopback: true, live: room(now - 60e3, now + 3600e3, 'http://localhost:9') })).html;
const editableLive = (await buildPortable(deck, {})).html;   // the teacher's own file: extensions.live without a key
// Live with questions only (no poll on any step)
fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg0, extensions: { live: { v: 1, endpoint: fake.endpoint, activities: { '*': [{ id: 'qa', kind: 'qa' }] } } } }, null, 2) + '\n');
const qaOnly = (await buildPortable(deck, { playOnly: true, liveDevLoopback: true, live: room(now - 60e3, now + 2 * 3600e3) })).html;
fs.writeFileSync(cfgPath, JSON.stringify(cfg0, null, 2) + '\n');
const FIX = {};
const put = (name, html) => { FIX[name] = path.join(work, name); fs.writeFileSync(FIX[name], html); };
put('lesson.play.ega.html', playOnly); put('lesson.ega.html', editable); put('live.play.ega.html', live); put('early.play.ega.html', early);
put('other.play.ega.html', other); put('teacher.ega.html', editableLive); put('qa.play.ega.html', qaOnly);
put('future.play.ega.html', live.replace(/(id="deck-extensions">)({[^<]*)/, (_, prefix, json) => prefix + JSON.stringify({ ...JSON.parse(json), live: { ...JSON.parse(json).live, v: 2 } })));
put('not-egatari.html', '<!doctype html><title>x</title><p>hello</p>');
// lesson bytes: a marker that occurs only in the file (a comment in the body), to look for in every request and WebSocket frame
const MARK = 'LESSON-BYTES-' + Math.random().toString(36).slice(2, 12);
const marked = (html) => html.replace('<body', `<!-- ${MARK} --><body`);
if (!marked(playOnly).includes(MARK) || !marked(live).includes(MARK)) throw new Error('fixtures: no <body to mark');
put('marked.play.ega.html', marked(playOnly)); put('marked-live.play.ega.html', marked(live));
// format spec §4.2: the file's own policy, first in <head> (F1 writes it into every file). Baseline: connect-src 'none' and the liveCsp shape
const BASELINE = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; connect-src 'none'; frame-src 'self' file:; worker-src 'none'; object-src 'none'; manifest-src 'none'; base-uri 'none'; form-action 'none'";
if (liveCsp('https://live.egatari.org').replace(/connect-src [^;]+/, "connect-src 'none'") !== BASELINE) throw new Error('fixtures: the §4.2 baseline no longer matches kit/core/live.mjs liveCsp');
// v0.6 writes the policy into every file itself, so only add it when the build did not
put('csp.play.ega.html', /http-equiv="Content-Security-Policy"/.test(playOnly) ? playOnly : playOnly.replace(/<head>\n?/, (h) => `${h}<meta charset="utf-8">\n<meta http-equiv="Content-Security-Policy" content="${BASELINE}">\n`));

// ---------------------------------------------------------------- 1. the build
console.log('build');
const OUT = path.join(work, '_play');
const built = await buildPlay({ out: OUT, endpoints: [fake.endpoint], devLoopback: true, tag: '' });
const headersText = fs.readFileSync(path.join(OUT, '_headers'), 'utf8');
ok(/frame-ancestors 'none'/.test(headersText) && /X-Frame-Options: DENY/.test(headersText), '_headers: frame-ancestors \'none\' and X-Frame-Options: DENY for every file');
const host = new URL(fake.endpoint).host;
ok(new RegExp(`connect-src 'self' http://${host.replace('.', '\\.')} ws://${host.replace('.', '\\.')};`).test(headersText) && /frame-src 'none'/.test(headersText) && !/unsafe-eval/.test(headersText),
  '_headers: connect-src is this page and the allowed Live endpoint only; frame-src \'none\'; no eval');
// the page's policy, exactly: srcdoc lessons inherit it, so it allows inline scripts and styles and nothing else
const CSP_FOR = (connect) => `default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src data: blob:; connect-src ${connect}; worker-src 'self'; manifest-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`;
ok(built.csp === CSP_FOR(`'self' http://${host} ws://${host}`) && headersText.includes(`  Content-Security-Policy: ${built.csp}\n`), `CSP: exactly the expected policy (${built.csp})`);
ok(pageCsp(['https://live.egatari.org'], LivePolicy()) === CSP_FOR("'self' https://live.egatari.org wss://live.egatari.org"), 'CSP: the production build connects only to itself (the service worker\'s install) and the built-in Live endpoint');
const manifest = JSON.parse(fs.readFileSync(path.join(OUT, 'manifest.webmanifest'), 'utf8'));
ok(manifest.icons.map((i) => i.sizes).join() === '192x192,512x512' && manifest.icons.every((i) => fs.existsSync(path.join(OUT, i.src))), 'manifest: the 192 and 512 px logo icons, present in the build');
ok(fs.readFileSync(path.join(OUT, 'icons', 'icon-512.png')).equals(fs.readFileSync(path.join(ROOT, 'assets', 'logo', 'icon-512.png'))), 'manifest: icon-512.png is assets/logo/icon-512.png unchanged (the え mark)');
ok(manifest.name === 'Egatari Viewer' && manifest.short_name === 'Ega Viewer', `manifest: name "Egatari Viewer", home-screen name "Ega Viewer" (${manifest.name} / ${manifest.short_name})`);
ok(fs.readFileSync(path.join(OUT, 'icons', 'favicon.svg'), 'utf8') === faviconSvg() && fs.readFileSync(path.join(OUT, 'icons', 'favicon.ico')).equals(fs.readFileSync(path.join(ROOT, 'assets', 'logo', 'favicon.ico'))),
  'icons: the え favicon (the SVG of exported .ega.html files, and assets/logo/favicon.ico), not Studio\'s す');
{ const html = fs.readFileSync(path.join(OUT, 'index.html'), 'utf8');
  ok(/<title>Egatari Viewer<\/title>/.test(html) && /name="apple-mobile-web-app-title" content="Ega Viewer"/.test(html) && !/Egatari Play/.test(html) && !/id="b-update"/.test(html),
    'index.html: titled Egatari Viewer, home-screen title Ega Viewer, no "Egatari Play", no update button'); }
ok(manifest.share_target && manifest.share_target.method === 'POST' && manifest.share_target.enctype === 'multipart/form-data' && manifest.share_target.params.files[0].name === 'lesson', 'manifest: share_target POST multipart with the file field "lesson"');
const swText = fs.readFileSync(path.join(OUT, 'sw.js'), 'utf8');
ok(swText.includes(JSON.stringify(built.version)) && !/\.put\s*\(/.test(swText.split('\n').filter((l) => !/^\s*\/\//.test(l)).join('\n')), 'sw.js: versioned; never calls cache.put (only the install list is cached)');
ok(built.files.every((f) => f === './' || fs.existsSync(path.join(OUT, f))) && !built.files.some((f) => /_headers|sw\.js/.test(f)), 'sw.js: the list is the page\'s own files (not sw.js, not _headers)');
{ let e1 = ''; try { await buildPlay({ out: path.join(work, 'bad'), endpoints: ['http://example.org'], devLoopback: false }); } catch (e) { e1 = e.message; } ok(/not an https origin/.test(e1), 'build: refuses a non-https Live endpoint'); }
// the scanner runs nothing and reads only the JSON blocks
{ const a = scanLesson(playOnly), b = scanLesson(editable), c = scanLesson(live), d = scanLesson('<!doctype html><p>x'), t = scanLesson(editableLive);
  ok(a.ok && a.kind === 'play-only' && b.ok && b.kind === 'editable' && a.meta.docId && a.meta.docId === b.meta.docId, 'scan: play-only and editable files, same docId');
  ok(c.ok && c.liveFrom === 'deck-extensions' && c.live.room === 'r-7k2q6xw4' && !d.ok && d.error === 'not-egatari', 'scan: live from deck-extensions; a page that is not an Egatari file is refused');
  ok(t.ok && t.liveFrom === 'index' && !('key' in t.live), 'scan: the teacher\'s editable file carries extensions.live in the index, without a key');
  const tricky = playOnly.replace('<body', '<body><!-- <script type="application/json" id="deck-extensions">{"live":{"v":1}}</script> -->');
  ok(scanLesson(tricky).live === null, 'scan: a block inside a comment is not read'); }
// the link rule as the page applies it
{ const h = new Set();
  ok(decideLink({ href: 'next.ega.html', text: '' }, h).reason === 'relative' && decideLink({ href: 'javascript:alert(1)', text: '' }, h).reason === 'scheme'
    && decideLink({ href: 'file:///etc/passwd', text: '' }, h).reason === 'scheme', 'link rule: relative links, javascript: and file: are refused');
  const d = decideLink({ href: '//example.org/a', text: 'example.org' }, h);
  ok(d.verdict === 'confirm' && d.url === 'https://example.org/a' && !d.must, 'link rule: //host is https://host');
  ok(decideLink({ href: 'https://evil.example/', text: 'https://bank.example' }, h).reasons.includes('mismatch'), 'link rule: text naming another host is confirmed every time'); }

// ---------------------------------------------------------------- server: _headers like Cloudflare; POST /share like play/worker.js
function parseHeaders(text) {
  const rules = []; let cur = null;
  for (const line of text.split('\n')) {
    if (!line.trim() || line.startsWith('#')) continue;
    if (!/^\s/.test(line)) { cur = { path: line.trim(), headers: [] }; rules.push(cur); continue; }
    const i = line.indexOf(':'); cur.headers.push([line.slice(0, i).trim(), line.slice(i + 1).trim()]);
  }
  return rules;
}
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon' };
function serve(dir, { headers = true } = {}) {
  const extra = new Map(), reqs = [];
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    // the browser's own update check of the service worker script (header Service-Worker: script) is marked: it may reach the server even
    // while the page is offline (see the offline check below)
    reqs.push(req.method + ' ' + u.pathname + (req.headers['service-worker'] === 'script' ? ' (update check)' : ''));
    if (extra.has(u.pathname)) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(extra.get(u.pathname)); return; }
    if (u.pathname === '/share' && req.method === 'POST') { req.resume(); res.writeHead(303, { Location: '/?share=nosw' }); res.end(); return; }
    let p = decodeURIComponent(u.pathname); if (p.endsWith('/')) p += 'index.html';
    const f = path.join(dir, ...p.split('/').filter(Boolean));
    if (!f.startsWith(dir) || path.basename(f) === '_headers' || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end(); return; }
    const h = { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' };
    if (headers) for (const r of parseHeaders(fs.readFileSync(path.join(dir, '_headers'), 'utf8'))) if (r.path === '/*' || r.path === u.pathname) for (const [k, v] of r.headers) h[k] = v;
    res.writeHead(200, h); res.end(fs.readFileSync(f));
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ url: `http://127.0.0.1:${srv.address().port}/`, extra, reqs, close: () => new Promise((c) => { srv.closeAllConnections(); srv.close(c); }) })));
}
const site = await serve(OUT);
const bare = await serve(OUT, { headers: false });   // a host that sends no headers (the JS check must refuse framing)
const framer = await serve(work, { headers: false });
{ const h = await new Promise((r) => http.get(site.url, (res) => { res.resume(); r(res.headers); }));
  ok(h['content-security-policy'] === built.csp && h['x-frame-options'] === 'DENY', 'served: the page carries exactly that policy and X-Frame-Options: DENY');
  ok(/(^|, *)no-transform(,|$)/.test(h['cache-control'] || ''), `served: the page is no-transform, so the CDN injects nothing into it (${h['cache-control']})`); }
{ const h = await new Promise((r) => http.get(site.url + 'play.js', (res) => { res.resume(); r(res.headers); }));
  ok(!/no-transform/.test(h['cache-control'] || ''), 'served: the scripts are not no-transform (the CDN may still compress them)'); }
const browser = await launch();
// check --json: higher versions are informational, even with an unfamiliar shape.
{ const dir = path.join(work, 'check-future');
  fs.cpSync(deckDir, dir, { recursive: true });
  fs.writeFileSync(path.join(dir, FORMAT.CONFIG_FILE), JSON.stringify({ ...cfg0, extensions: { live: { v: 2, activities: 'opaque' }, embed: { v: 2, items: 'opaque' } } }));
  const c = spawnSync(process.execPath, ['kit/check.mjs', path.join(dir, 'deck.html'), '--json'], { cwd: ROOT, encoding: 'utf8' });
  const result = JSON.parse(c.stdout);
  const notices = result.results.filter((r) => r.code === 'extensionVersion');
  ok(notices.length === 2 && notices.every((r) => r.sev === 'info') && notices.map((r) => r.data.name).sort().join(',') === 'embed,live', 'check --json: higher live/embed v are extensionVersion info only');
}

async function page(url = site.url, opts = {}) {
  const ctx = await browser.newContext({ locale: 'ja-JP', viewport: opts.viewport || { width: 1280, height: 800 }, serviceWorkers: opts.sw === false ? 'block' : 'allow' });
  // no test reaches the network: anything but this machine is answered here (links opened in a new tab)
  await ctx.route(/^https?:\/\/(?!127\.0\.0\.1[:/])/, (r) => r.fulfill({ status: 200, contentType: 'text/plain', body: 'outside' }));
  const p = await ctx.newPage();
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  if (url) { await p.goto(url); await p.waitForSelector('html[data-ready]', { timeout: scaled(15000) }); }
  return { ctx, p, errors, close: () => ctx.close() };
}
const lessonFrame = async (p) => { await p.waitForSelector('#lesson'); let f = null; await until(async () => { f = (await (await p.$('#lesson')).contentFrame()); return f && await f.evaluate(() => !!(window.DECK && DECK.ready)); }, scaled(15000)); return f; };
const openFixture = async (p, name) => { await p.setInputFiles('#file', FIX[name]); };
const state = (p) => p.evaluate(() => window.__play.state());

// ---------------------------------------------------------------- 2. open a play-only and an editable file
console.log('open');
{ const o = await page();
  await openFixture(o.p, 'lesson.play.ega.html');
  const f = await lessonFrame(o.p);
  ok(!!f, 'play-only: the lesson plays (DECK.ready in the frame)');
  ok(await o.p.textContent('#lesson-kind') === 'Egatari ファイル（再生専用）', 'play-only: shown as 「Egatari ファイル（再生専用）」');
  const attrs = await o.p.$eval('#lesson', (e) => ({ sandbox: e.getAttribute('sandbox'), src: e.getAttribute('src'), srcdoc: e.srcdoc.slice(0, 400) }));
  ok(attrs.sandbox === 'allow-scripts' && attrs.src === null, `the frame: sandbox="allow-scripts" only, srcdoc (no src) (${attrs.sandbox})`);
  ok(/^<!DOCTYPE html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none';[^"]*connect-src 'none'/.test(attrs.srcdoc), 'the frame: the trusted prefix carries the preview policy (connect-src \'none\') before the file\'s bytes');
  ok(await f.evaluate(() => location.search) === '?embed=1' && await f.evaluate(() => DECK.slides.length) > 1, 'the frame: the lesson runs in embedding mode (?embed=1) with its slides');
  ok(await o.p.evaluate(() => document.querySelector('#lesson-title').textContent.length > 0), 'the lesson\'s title is in the bar');
  await o.p.click('#b-close');
  ok(await until(() => o.p.evaluate(() => !document.querySelector('#lesson') && !document.querySelector('#start').hidden)), 'close: back to the start, the frame removed');
  await openFixture(o.p, 'lesson.ega.html');
  await lessonFrame(o.p);
  ok(await o.p.textContent('#lesson-kind') === 'Egatari ファイル（編集可）', 'editable: shown as 「Egatari ファイル（編集可）」, and it plays');
  await o.p.click('#b-lang');
  ok(await o.p.textContent('#lesson-kind') === 'Egatari file (editable)' && await o.p.evaluate(() => document.documentElement.lang) === 'en', 'English: the kind reads "Egatari file (editable)"');
  await o.p.click('#b-lang');
  await o.p.click('#b-close');
  await openFixture(o.p, 'not-egatari.html');
  ok(await until(() => o.p.evaluate(() => /^Egatari ファイルではありません。Egatari Studio からエクスポートした \.ega\.html のファイルを選んでください。$/.test(document.querySelector('#msg').textContent))) && !(await o.p.$('#lesson')),
    'not an Egatari file: refused with a message that ends with what to do (choose a .ega.html exported from Egatari Studio); nothing runs');
  // a file over the limit (100 MB): refused before it is read, with what to do
  await o.p.evaluate(() => window.__play.openFile({ size: 100 * 1024 * 1024 + 1 }, 'big.ega.html'));
  ok(await until(() => o.p.evaluate(() => /^ファイルが大きすぎます（100 MB まで）。ファイルの作成者に、100 MB までのファイルを依頼してください。$/.test(document.querySelector('#msg').textContent))) && !(await o.p.$('#lesson')),
    'too large: refused with a message that ends with what to do');
  await o.p.click('#b-lang');
  await o.p.evaluate(() => window.__play.openFile({ size: 100 * 1024 * 1024 + 1 }, 'big.ega.html'));
  ok(await until(() => o.p.evaluate(() => /Ask the person who made it/.test(document.querySelector('#msg').textContent))), 'too large (English): the same, in English');
  await o.p.click('#b-lang');
  ok(o.errors.length === 0, `no page errors (${o.errors.join(' | ')})`);
  await o.close(); }

// ---------------------------------------------------------------- 2b. the keys: the navigation keys move the lesson wherever the focus is (tools/viewer-keys-check.mjs)
console.log('keys');
{ const o = await page(site.url, { sw: false });
  await openFixture(o.p, 'lesson.play.ega.html');
  const f = await lessonFrame(o.p);
  ok(await until(() => f.evaluate(() => document.hasFocus())), 'keys: the lesson\'s frame has the focus once it has loaded (Chrome loses the focus given before the lesson replaced the empty document)');
  await checkViewerKeys({ ctx: o.ctx, p: o.p, f, ok, until, engine: 'Chromium' });
  ok(o.errors.length === 0, `keys: no page errors (${o.errors.join(' | ')})`);
  await o.close(); }

// A newer extension is ignored by the Viewer host even when the file permits its endpoint.
{ const o = await page();
  const sockets = []; o.p.on('websocket', (w) => sockets.push(w.url()));
  await openFixture(o.p, 'future.play.ega.html');
  await lessonFrame(o.p);
  const st = await o.p.evaluate(() => window.__play.state());
  ok(!st.playing.live && st.live === null && !(await o.p.isVisible('#live-start')) && !(await o.p.isVisible('#b-live')), 'higher live v: the Viewer starts the lesson without Live controls or host');
  ok(sockets.length === 0, 'higher live v: the Viewer opens no WebSocket');
  await o.close(); }

// ---------------------------------------------------------------- 3. sandbox isolation
console.log('sandbox');
{ const o = await page();
  await o.p.evaluate(async () => {
    localStorage.setItem('secret', 's3cret'); document.cookie = 'c=1; path=/';
    const root = await navigator.storage.getDirectory(); const h = await root.getFileHandle('secret.txt', { create: true }); const w = await h.createWritable(); await w.write('s3cret'); await w.close();
  });
  await openFixture(o.p, 'lesson.play.ega.html');
  const f = await lessonFrame(o.p);
  const r = await f.evaluate(async () => {
    const out = {};
    const t = async (k, fn) => { try { out[k] = await fn(); } catch (e) { out[k] = 'blocked:' + (e && e.name); } };
    await t('origin', () => location.origin);
    await t('parentDom', () => window.parent.document.title);
    await t('localStorage', () => localStorage.getItem('secret'));
    await t('cookie', () => document.cookie);
    await t('indexedDB', () => new Promise((res, rej) => { const q = indexedDB.open('egatari-viewer'); q.onsuccess = () => res('opened'); q.onerror = () => rej(q.error); }));
    await t('opfs', async () => { const root = await navigator.storage.getDirectory(); return (await (await root.getFileHandle('secret.txt')).getFile()).text(); });
    await t('fetch', () => Promise.race([fetch('/').then((x) => 'fetched ' + x.status), new Promise((res) => setTimeout(() => res('timeout'), 1500))]));
    await t('ws', () => new Promise((res) => { try { const s = new WebSocket('ws://127.0.0.1:1/'); s.onerror = () => res('error'); s.onopen = () => res('open'); setTimeout(() => res('pending'), 800); } catch (e) { res('blocked:' + e.name); } }));
    await t('topNav', () => { window.top.location.href = 'https://example.org/'; return 'navigated?'; });
    return out;
  });
  ok(r.origin === 'null', `the lesson has an opaque origin (${r.origin})`);
  ok(/^blocked/.test(r.parentDom), `the lesson cannot reach the page's DOM (${r.parentDom})`);
  ok(/^blocked/.test(r.localStorage) && !/s3cret/.test(r.cookie), `the lesson cannot read the page's localStorage or cookies (${r.localStorage}, "${r.cookie}")`);
  ok(/^blocked/.test(r.indexedDB) && /^blocked/.test(r.opfs), `the lesson cannot open the page's IndexedDB or OPFS (${r.indexedDB}, ${r.opfs})`);
  ok(/^blocked/.test(r.fetch) && r.ws !== 'open', `the lesson cannot fetch or open a WebSocket (${r.fetch}, ${r.ws})`);
  await sleep(300);
  ok(o.p.url() === site.url && await o.p.$('#lesson') !== null, `the lesson cannot navigate the page (${r.topNav})`);
  await o.close(); }

// ---------------------------------------------------------------- 4. framed refusal
console.log('framed');
{ const o = await page(null);
  framer.extra.set('/frame-site.html', `<!doctype html><iframe id="x" src="${site.url}" style="width:600px;height:400px"></iframe>`);
  framer.extra.set('/frame-bare.html', `<!doctype html><iframe id="x" src="${bare.url}" style="width:600px;height:400px"></iframe>`);
  await o.p.goto(framer.url + 'frame-site.html'); await sleep(800);
  const inner = o.p.frames().find((f) => f !== o.p.mainFrame());
  const loaded = inner ? await inner.evaluate(() => !!document.querySelector('#start')).catch(() => false) : false;
  ok(!loaded, 'with the headers: the browser refuses to show the page in a frame (frame-ancestors \'none\', X-Frame-Options)');
  await o.p.goto(framer.url + 'frame-bare.html'); await sleep(800);
  const inner2 = o.p.frames().find((f) => f !== o.p.mainFrame());
  const v = inner2 ? await inner2.evaluate(() => ({ framed: document.documentElement.hasAttribute('data-framed'), msg: getComputedStyle(document.getElementById('framed')).display, start: getComputedStyle(document.getElementById('main')).display, ready: document.documentElement.hasAttribute('data-ready') })) : null;
  ok(v && v.framed && v.msg === 'block' && v.start === 'none' && !v.ready, `without the headers: guard.js refuses (only the refusal shows; the page does not start) (${JSON.stringify(v)})`);
  await o.close(); }

// ---------------------------------------------------------------- 5. service worker
console.log('service worker');
{ const o = await page();
  // what each document of the Viewer saw of its service worker (kept across reloads in sessionStorage): printed when a takeover check fails
  await o.ctx.addInitScript(() => { const L = (m) => { try { const a = JSON.parse(sessionStorage.getItem('__swlog') || '[]'); a.push(`${Date.now() % 1e6} ${m}`); sessionStorage.setItem('__swlog', JSON.stringify(a.slice(-30))); } catch { /* no log */ } };
    L('document'); if (navigator.serviceWorker) { navigator.serviceWorker.addEventListener('message', (e) => L('message ' + JSON.stringify(e.data))); navigator.serviceWorker.addEventListener('controllerchange', () => L('controllerchange'));
      // the page's requests to a worker (handoff #201: did the launching page send 'activate-if-idle', and to a worker in which state?)
      const post = ServiceWorker.prototype.postMessage;
      ServiceWorker.prototype.postMessage = function (m, ...rest) { L(`post ${JSON.stringify(m)} to ${this.state}`); return post.call(this, m, ...rest); };
      const regState = async (when) => { try { const r = await navigator.serviceWorker.getRegistration(); L(`${when}: active ${r && r.active && r.active.state}, waiting ${r && r.waiting && r.waiting.state}, installing ${r && r.installing && r.installing.state}, controlled ${!!navigator.serviceWorker.controller}`); } catch { /* no log */ } };
      addEventListener('DOMContentLoaded', () => { regState('loaded'); setTimeout(() => regState('1 s'), 1000); setTimeout(() => regState('5 s'), 5000); }); } });
  const swDiag = async (p) => { try { return JSON.stringify(await p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return { log: JSON.parse(sessionStorage.getItem('__swlog') || '[]'), version: document.getElementById('version').textContent, active: r && r.active && r.active.state, waiting: r && r.waiting && r.waiting.state, caches: await caches.keys(), now: Date.now() % 1e6 }; })); } catch (e) { return 'no diagnostics: ' + e.message; } };
  await o.p.evaluate(() => navigator.serviceWorker.ready);
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]');
  ok(await until(() => o.p.evaluate(() => !!navigator.serviceWorker.controller)), 'the service worker controls the page');
  const cached = (p = o.p) => p.evaluate(async () => { const out = {}; for (const k of await caches.keys()) out[k] = (await (await caches.open(k)).keys()).map((r) => r.url).sort(); return out; });
  const want = built.files.map((f) => new URL(f, site.url).href).sort();
  let c = await cached();
  ok(Object.keys(c).length === 1 && JSON.stringify(Object.values(c)[0]) === JSON.stringify(want), `the cache holds exactly the page's own files (${Object.values(c)[0]?.length} of ${want.length})`);
  ok(['./', './play.js', './reader.js', './play.css', './guard.js', './manifest.webmanifest', './icons/icon-192.png', './icons/favicon.svg'].every((f) => built.files.includes(f)),
    'the app shell is precached: page, script, reader Worker, style sheet, guard, manifest and icons (the page loads no font file)');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p);
  c = await cached();
  ok(JSON.stringify(Object.values(c)[0]) === JSON.stringify(want) && Object.keys(c).length === 1, 'after opening a lesson: the cache is unchanged (the lesson file is not cached)');
  // offline after the first visit: a new navigation and a reload both open the Viewer, its icons and manifest, and a lesson plays
  const before = site.reqs.length;
  await o.ctx.setOffline(true);
  await o.p.goto(site.url); await o.p.waitForSelector('html[data-ready]', { timeout: scaled(10000) }).catch(() => {});
  ok(await o.p.evaluate(() => document.documentElement.hasAttribute('data-ready')), 'offline: the page opens from the service worker');
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]', { timeout: scaled(10000) }).catch(() => {});
  ok(await o.p.evaluate(() => document.documentElement.hasAttribute('data-ready') && document.querySelector('.logo-light').complete && document.querySelector('.logo-light').naturalWidth > 0),
    'offline: a reload opens the page again, with its logo');
  ok(await o.p.evaluate(async () => (await fetch('./manifest.webmanifest')).ok && (await fetch('./icons/icon-192.png')).ok && (await fetch('./icons/favicon.svg')).ok), 'offline: the manifest and icons come from the cache');
  await openFixture(o.p, 'lesson.play.ega.html');
  ok(!!(await lessonFrame(o.p)), 'offline: a lesson plays');
  // The browser checks for an update of sw.js about 1 s after a navigation (Soft Update). That fetch is made by the browser itself, so
  // Playwright's setOffline does not stop it, and on a slow runner (macOS CI) it lands inside the offline part. It is not the Viewer
  // fetching anything: on a real offline device it fails and the old worker stays. Only that check may reach the server here.
  const reached = site.reqs.slice(before).filter((r) => r !== 'GET /sw.js (update check)');
  ok(reached.length === 0, `offline: nothing the Viewer asked for reached the server (${reached.join(', ')}; the browser's update checks of sw.js: ${site.reqs.length - before - reached.length})`);
  await o.p.click('#b-close');
  await o.ctx.setOffline(false);
  // a new version, rebuilt into the same folder. It is found while a lesson plays: it installs and waits; nothing is swapped
  const v1 = built.version;
  const b2 = await buildPlay({ out: OUT, endpoints: [fake.endpoint], devLoopback: true, tag: 'v2' });
  // Once on macOS CI the lesson never opened here (#lesson not visible in 30 s). A takeover while the file is read would reload the page (play/main.js S.opening
  // now prevents it); if it happens again, print what the documents saw of the worker
  await openFixture(o.p, 'lesson.play.ega.html'); const f1 = await lessonFrame(o.p).catch(async (e) => { console.log('service worker log: ' + await swDiag(o.p)); throw e; });
  await f1.evaluate(() => DECK.go(1, 0));
  await o.p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  ok(await until(() => o.p.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); return !!(r && r.waiting); }), scaled(15000)), 'a new version: it installs and waits');
  await sleep(1500);
  ok(await o.p.textContent('#version') === v1 && await o.p.$('#lesson') !== null && await f1.evaluate(() => DECK.state().slide) === 2,
    'a new version found while a lesson plays: nothing is swapped (same version, the lesson still at its slide, no reload)');
  ok(!(await o.p.$('#update')) && !(await o.p.$('#b-update')), 'no update notice or button: a new version is used from the next launch');
  // another window launched while the first one plays: the new version still waits (the worker grants a takeover only to a lone window)
  const p2 = await o.ctx.newPage();
  await p2.goto(site.url); await p2.waitForSelector('html[data-ready]');
  // the new window asks again each second while it launches (play/main.js): wait past its whole launch (10 s from its registration)
  await until(() => p2.evaluate(() => window.__play.state().sw), scaled(15000)); await sleep(10500);
  ok(await p2.textContent('#version') === v1 && await o.p.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting) && await f1.evaluate(() => DECK.state().slide) === 2,
    'a second window while a lesson plays: the new version still waits through the second window\'s launch; the playing lesson is untouched');
  await p2.close();
  // the next launch: every window of the Viewer closed, then opened again
  const NEXT_LAUNCH_MS = 90000;
  await o.p.close();
  // With no window left, the browser activates the waiting worker by itself once the old one has gone idle (Chrome stops it, waits 1 s,
  // then runs the new worker's activate). A launch is a later moment, so the test waits for that activation (seen through the DevTools
  // ServiceWorker domain from a blank tab, which is no client) before it opens the Viewer again.
  // Opening the Viewer while the old worker is still running instead hits a race in Chrome, not in the Viewer: the navigation makes Chrome
  // stop the old worker, which then stays "activated" (never redundant), the new one stays "installed", and the navigation never commits
  // (no fetch and no activate event reach either worker). It never committed within 90 s on macOS CI (run 40675601284, both attempts);
  // locally under CPU load it showed in about 1 of 15 tries, always with the old worker still running at the goto, and once waited > 400 s.
  // The activation itself is quick, but under full CPU load its caches.delete alone took 8 to 26 s locally: allow NEXT_LAUNCH_MS for it.
  const p3 = await o.ctx.newPage();
  { const cdp = await o.ctx.newCDPSession(p3), st = new Map();
    cdp.on('ServiceWorker.workerVersionUpdated', (e) => { for (const v of e.versions) st.set(+v.versionId, `${v.status}/${v.runningStatus}`); });
    await cdp.send('ServiceWorker.enable');
    const newest = () => st.get(Math.max(...st.keys())) || '';
    const activated = await until(() => /^activated\//.test(newest()), NEXT_LAUNCH_MS);
    const seen = [...st].map(([id, s]) => `${id}:${s}`).join(' ');
    await cdp.detach();
    if (!activated) throw new Error(`the next launch: with every window closed, the browser did not activate the waiting version within ${NEXT_LAUNCH_MS / 1000} s (${seen})`); }
  // the page may still reload once as it takes over: wait for the page, not for the first load
  await p3.goto(site.url, { waitUntil: 'commit', timeout: scaled(30000) }); await p3.waitForSelector('html[data-ready]', { timeout: scaled(30000) });
  ok(await until(async () => { await p3.waitForSelector('html[data-ready]'); return await p3.textContent('#version') === b2.version; }, scaled(15000)), `the next launch: version ${b2.version}`);
  c = await cached(p3);
  ok(Object.keys(c).length === 1 && Object.keys(c)[0].endsWith(b2.version), 'the next launch: only the new version\'s cache remains');
  // a launch at the start screen with a version waiting (a home-screen app that was never closed, then opened): taken over at once
  // (an update found more than 10 s after the launch waits even at the start screen: the Viewer is in use, not being launched)
  // The page's launch is the 10 s after its service worker registration resolves (play/main.js initSW), which can come well after
  // html[data-ready] on a slow runner: count the 10 s from there (state().sw), or the update below is found while the page still launches
  const inUse = async (p) => { await until(() => p.evaluate(() => window.__play.state().sw), scaled(15000)); await sleep(10500); };
  await inUse(p3);
  await p3.evaluate(() => caches.open('egatari-play-0.4.8-0000000000'));   // a cache under the name before the rename
  const b3 = await buildPlay({ out: OUT, endpoints: [fake.endpoint], devLoopback: true, tag: 'v3' });
  await p3.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  ok(await until(() => p3.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting), scaled(15000)) && await p3.textContent('#version') === b2.version,
    'a third version found while the Viewer is in use: it waits (no reload)');
  await p3.evaluate(() => { try { const a = JSON.parse(sessionStorage.getItem('__swlog') || '[]'); a.push(`${Date.now() % 1e6} goto`); sessionStorage.setItem('__swlog', JSON.stringify(a)); } catch { /* no log */ } });
  // the workers' states while the launch waits (handoff #201): printed with the page's log when the takeover check fails
  const workers = await o.ctx.newCDPSession(p3), wlog = [];
  workers.on('ServiceWorker.workerVersionUpdated', (e) => { for (const v of e.versions) wlog.push(`${Date.now() % 1e6} v${v.versionId}:${v.status}/${v.runningStatus}`); });
  await workers.send('ServiceWorker.enable');
  await p3.goto(site.url, { waitUntil: 'commit', timeout: NEXT_LAUNCH_MS }); await p3.waitForSelector('html[data-ready]', { timeout: NEXT_LAUNCH_MS });   // as above: the takeover may be slow, and the page may reload once
  { const took = await until(async () => { await p3.waitForSelector('html[data-ready]'); return await p3.textContent('#version') === b3.version; }, scaled(15000));
    ok(took, `a launch at the start screen (the only window): the waiting version takes over (${b3.version})` + (took ? '' : ' ' + await swDiag(p3) + ' workers ' + JSON.stringify(wlog.slice(-20)))); }
  await workers.detach().catch(() => {});
  ok(await until(async () => { const k = await p3.evaluate(() => caches.keys()); return k.length === 1 && k[0] === 'egatari-viewer-' + b3.version; }, scaled(10000)), 'activate: only the egatari-viewer- cache of this version remains (the old egatari-play- cache is deleted)');
  // a launch while another window of the Viewer is still open: the worker answers 'busy'; the launching page asks again each second,
  // so when the other window closes during the launch, the waiting version takes over (the previous page of the same tab, still
  // unloading, is such a window for a moment on a slow device)
  await inUse(p3);
  const b4 = await buildPlay({ out: OUT, endpoints: [fake.endpoint], devLoopback: true, tag: 'v4' });
  await p3.evaluate(async () => { const r = await navigator.serviceWorker.getRegistration(); await r.update(); });
  ok(await until(() => p3.evaluate(async () => !!(await navigator.serviceWorker.getRegistration()).waiting), scaled(15000)) && await p3.textContent('#version') === b3.version, 'a fourth version: it waits');
  // the other window plays a lesson, so it never asks for the takeover itself
  const p4 = await o.ctx.newPage();
  await p4.goto(site.url); await p4.waitForSelector('html[data-ready]');
  await openFixture(p4, 'lesson.play.ega.html'); await lessonFrame(p4);
  await p3.goto(site.url, { waitUntil: 'commit', timeout: NEXT_LAUNCH_MS }); await p3.waitForSelector('html[data-ready]', { timeout: NEXT_LAUNCH_MS });
  await until(() => p3.evaluate(() => window.__play.state().sw), scaled(15000));
  await sleep(1500);
  const waitedForP4 = await p3.textContent('#version') === b3.version;
  await p4.close();
  { const took = await until(async () => { await p3.waitForSelector('html[data-ready]'); return await p3.textContent('#version') === b4.version; }, scaled(15000));
    ok(waitedForP4 && took, `a launch while another window plays a lesson, which then closes: the version waits while it is open (${waitedForP4}), then takes over (${b4.version})` + (took ? '' : ' ' + await swDiag(p3))); }
  await o.ctx.close();
  built.version = b4.version; built.files = b4.files; }

// ---------------------------------------------------------------- 6. recent files
console.log('recent files');
for (const store of ['opfs', 'idb']) {
  const o = await page(site.url + (store === 'idb' ? '?store=idb' : ''));
  ok((await state(o.p)).store === store, `${store}: the store in use`);
  ok(/この端末にだけ保存されます/.test(await o.p.textContent('#recent')), `${store}: the notice 「この端末にだけ保存されます」`);
  ok(await o.p.textContent('#recent-store') === '保存先：このブラウザの中', `${store}: 「保存先：このブラウザの中」 (no OPFS or IndexedDB on screen)`);
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await openFixture(o.p, 'lesson.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 2));
  ok(await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 2, `${store}: both files are listed`);
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]');
  await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 2));
  ok(await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 2, `${store}: kept after a reload`);
  await o.p.click('#recent-list li:first-child .open');
  ok(!!(await lessonFrame(o.p)) && await o.p.textContent('#lesson-kind') === 'Egatari ファイル（編集可）', `${store}: opening from the list plays the newest (the editable one)`);
  await o.p.click('#b-close');
  ok(await o.p.getAttribute('#recent-list li:first-child .del', 'aria-label') !== null, `${store}: each delete button names its file`);
  await o.p.click('#recent-list li:first-child .del');
  ok(await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 1)), `${store}: one file deleted`);
  if (store === 'opfs') ok(await o.p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('recent'); let n = 0; for await (const [k] of d.entries()) if (k.endsWith('.html')) n++; return n; }) === 1, 'opfs: the deleted file is gone from OPFS');
  o.p.once('dialog', (d) => d.accept());
  await o.p.click('#b-clear');
  ok(await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 0 && !document.getElementById('recent-empty').hidden)), `${store}: 「すべて削除」 empties the list`);
  await o.p.uncheck('#keep');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await sleep(300);
  ok(await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 0, `${store}: with 「開いたファイルを「最近のファイル」に保存する」 off, nothing is kept`);
  await o.p.check('#keep');
  await o.close();
}

// 「共有の端末」: no recent files kept, and the ones kept are deleted; the choice is remembered
console.log('shared device');
{ const o = await page();
  ok(!(await o.p.isChecked('#shared')) && await o.p.isChecked('#keep'), 'shared device: off by default; keeping recent files on');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  ok(await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 1)), 'shared device off: the file is kept');
  await o.p.check('#shared');
  ok(await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 0)), 'shared device on: the kept files are deleted');
  ok(await o.p.evaluate(async () => { const d = await (await navigator.storage.getDirectory()).getDirectoryHandle('recent'); let n = 0; for await (const [k] of d.entries()) if (k.endsWith('.html')) n++; return n; }) === 0, 'shared device on: nothing left in OPFS');
  ok(await o.p.isDisabled('#keep') && !(await o.p.isChecked('#keep')), 'shared device on: keeping is off and cannot be turned on');
  ok(/複数の人で使う端末/.test(await o.p.textContent('#shared-note')) && await o.p.getAttribute('#shared', 'aria-describedby') === 'shared-note', 'shared device: a short explanation, tied to the switch');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await sleep(300);
  ok(await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 0, 'shared device on: an opened file is not kept');
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]');
  ok(await o.p.isChecked('#shared') && await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 0, 'shared device: remembered after a reload');
  await o.p.uncheck('#shared');
  ok(!(await o.p.isDisabled('#keep')) && await o.p.isChecked('#keep'), 'shared device off again: keeping comes back');
  await o.close(); }

// The line under 「ファイルを開く」: copies of opened files are kept on this device (the default), with a link to 「共有の端末」
// and 「すべて削除」 (schools share iPads and Chromebooks). The text follows the real state: kept, not kept, shared device
console.log('device copies line');
{ const o = await page();
  const line = () => o.p.textContent('#keep-line-text');
  const clearShown = () => o.p.evaluate(() => !document.getElementById('keep-line-clear').hidden);
  ok(await o.p.evaluate(() => { const l = document.getElementById('keep-line'); return !!l && l.previousElementSibling === document.getElementById('drop') && l.getBoundingClientRect().height > 0; }),
    'device copies: the line sits right under the file picker and is visible');
  ok(await line() === '開いたファイルのコピーを、この端末の「最近のファイル」に 10 件まで保存します。', `device copies: by default it says copies are kept, up to 10 (${await line()})`);
  ok(await o.p.getAttribute('#a-keep-shared', 'href') === '#shared' && await o.p.textContent('#a-keep-shared') === '共有の端末', 'device copies: a link to the 「共有の端末」 switch, by its name');
  ok(!(await clearShown()), 'device copies: no 「すべて削除」 while nothing is kept');
  await o.p.click('#a-keep-shared');
  ok(await o.p.evaluate(() => document.activeElement && document.activeElement.id === 'shared') && !(await o.p.isChecked('#shared')), 'device copies: the link moves focus to the switch and does not change it');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  ok(await until(() => clearShown()) && await o.p.textContent('#b-keep-clear') === 'すべて削除', 'device copies: once a copy is kept, the line offers 「すべて削除」');
  // EGATARI_SHOTS_DIR=<dir>：画面の確かめ用に、1280 と 390 の幅で開く画面を撮る（日本語と英語、コピーが 1 つある状態。試験の合否には使わない）
  if (process.env.EGATARI_SHOTS_DIR) {
    fs.mkdirSync(process.env.EGATARI_SHOTS_DIR, { recursive: true });
    for (const width of [1280, 390]) {
      const q = await page(site.url, { viewport: { width, height: width > 600 ? 800 : 844 } });
      await openFixture(q.p, 'lesson.play.ega.html'); await lessonFrame(q.p); await q.p.click('#b-close');
      await until(() => q.p.evaluate(() => !document.getElementById('keep-line-clear').hidden));
      for (const l of ['ja', 'en']) {
        if (l === 'en') { await q.p.click('#b-lang'); await sleep(200); }
        await q.p.evaluate(() => document.activeElement && document.activeElement.blur());
        await q.p.screenshot({ path: path.join(process.env.EGATARI_SHOTS_DIR, `viewer-device-copies-${l}-${width}.png`) });
      }
      await q.close();
    }
  }
  o.p.once('dialog', (d) => d.dismiss());
  await o.p.click('#b-keep-clear');
  await sleep(200);
  ok(await o.p.evaluate(() => document.querySelectorAll('#recent-list li').length) === 1, 'device copies: 「すべて削除」 asks first (dismissed: nothing deleted)');
  o.p.once('dialog', (d) => d.accept());
  await o.p.click('#b-keep-clear');
  ok(await until(() => o.p.evaluate(() => document.querySelectorAll('#recent-list li').length === 0)) && !(await clearShown()), 'device copies: 「すべて削除」 in the line deletes the copies, as the button in Recent files does');
  await o.p.uncheck('#keep');
  ok(await line() === '開いたファイルは、この端末に保存しません。', 'device copies: with keeping off, the line says nothing is kept');
  await o.p.check('#keep');
  await o.p.check('#shared');
  ok(await line() === '共有の端末：開いたファイルは、この端末に保存しません。', 'device copies: on a shared device, the line says so');
  await o.p.click('#b-lang');
  ok(await until(async () => await line() === 'Shared device: opened files are not kept on this device.') && await o.p.textContent('#a-keep-shared') === 'Shared device', `device copies: English, shared device (${await line()})`);
  await o.p.uncheck('#shared');
  ok(await until(async () => await line() === 'A copy of each file you open is kept on this device, in Recent files (up to 10).'), `device copies: English, the default (${await line()})`);
  await o.p.click('#b-lang');
  await o.close(); }

// ---------------------------------------------------------------- 6b. persistent storage (play/main.js maybeRequestPersist, docs/viewer.md)
// WebKit does not evict an origin once navigator.storage.persist() has succeeded for it, so the page asks once per launch, right
// after the first file lands in recents, and shows navigator.storage.persisted()'s actual answer under the device-only notice.
console.log('persistent storage');
const persistPage = async ({ persisted = false, reject = false } = {}) => {
  const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 1280, height: 800 }, serviceWorkers: 'block' });
  await ctx.addInitScript(([persistedVal, rej]) => {
    const orig = navigator.storage;
    const getDirectory = orig && typeof orig.getDirectory === 'function' ? orig.getDirectory.bind(orig) : undefined;
    const estimate = orig && typeof orig.estimate === 'function' ? orig.estimate.bind(orig) : undefined;
    window.__persistCalls = 0;
    const stub = { getDirectory, estimate,
      persist: () => { window.__persistCalls++; return rej ? Promise.reject(new Error('nope')) : Promise.resolve(true); },
      persisted: () => Promise.resolve(!!persistedVal) };
    Object.defineProperty(navigator, 'storage', { configurable: true, get: () => stub });
  }, [persisted, reject]);
  const p = await ctx.newPage();
  await p.goto(site.url); await p.waitForSelector('html[data-ready]');
  return { ctx, p, calls: () => p.evaluate(() => window.__persistCalls), close: () => ctx.close() };
};
{ const o = await persistPage({ persisted: false });
  ok(await o.p.isHidden('#recent-persist'), 'persistent storage: the line is hidden on a cold load with nothing kept');
  ok(await o.calls() === 0, 'persistent storage: not called on a cold load with nothing kept');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  ok(await until(async () => await o.calls() === 1), 'persistent storage: called once, right after the first file lands in recents');
  ok(await until(async () => await o.p.textContent('#recent-persist') === 'ブラウザが空き容量や日数で削除することがあります'),
    'persistent storage: persisted() false shows the second line');
  await openFixture(o.p, 'lesson.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await sleep(300);
  ok(await o.calls() === 1, 'persistent storage: a second file opened the same launch does not ask again');
  await o.close(); }
{ const o = await persistPage({ persisted: true });
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  ok(await until(async () => await o.p.textContent('#recent-persist') === 'この端末に保存します（ブラウザが自動で削除しない設定）'),
    'persistent storage: persisted() true shows the first line');
  await o.close(); }
{ const o = await persistPage({ persisted: false });
  await o.p.check('#shared');
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p); await o.p.click('#b-close');
  await sleep(300);
  ok(await o.calls() === 0, 'persistent storage: never called in shared-device mode');
  ok(await o.p.isHidden('#recent-persist'), 'persistent storage: the line stays hidden in shared-device mode');
  await o.close(); }
{ const o = await persistPage({ persisted: false, reject: true });
  await openFixture(o.p, 'lesson.play.ega.html');
  ok(!!(await lessonFrame(o.p)), 'persistent storage: playback is unaffected when persist() rejects');
  await o.p.click('#b-close');
  ok(await until(async () => await o.calls() === 1), 'persistent storage: still asked once even though it rejects (errors ignored)');
  await o.close(); }

// ---------------------------------------------------------------- 7. share_target
console.log('share target');
const shareForm = `<!doctype html><meta charset="utf-8"><form id="f" method="post" action="/share" enctype="multipart/form-data"><input type="file" name="lesson" id="i"><input type="text" name="title" value="x"></form>`;
site.extra.set('/__test/share.html', shareForm);
{ const o = await page();
  await o.p.evaluate(() => navigator.serviceWorker.ready);
  await o.p.goto(site.url + '__test/share.html');
  await o.p.setInputFiles('#i', FIX['lesson.play.ega.html']);
  await Promise.all([o.p.waitForURL((u) => u.pathname === '/' && !u.search, { timeout: scaled(15000) }).catch(() => {}), o.p.evaluate(() => document.getElementById('f').submit())]);
  const f = await lessonFrame(o.p);
  ok(!!f && await o.p.textContent('#lesson-kind') === 'Egatari ファイル（再生専用）', 'share_target: the service worker receives the shared file and the page plays it');
  ok(!site.reqs.includes('POST /share'), 'share_target: the file never reaches the server');
  const c = await o.p.evaluate(async () => { let n = 0; for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) if (!/\/(|guard\.js|play\.(js|css)|reader\.js|manifest\.webmanifest|icons\/[^/]+)$/.test(new URL(r.url).pathname)) n++; return n; });
  ok(c === 0, 'share_target: the shared file is not cached');
  await o.close(); }
{ const o = await page(null, { sw: false });
  await o.p.goto(site.url + '__test/share.html');
  await o.p.setInputFiles('#i', FIX['lesson.play.ega.html']);
  await Promise.all([o.p.waitForURL((u) => u.pathname === '/', { timeout: scaled(10000) }).catch(() => {}), o.p.evaluate(() => document.getElementById('f').submit())]);
  await o.p.waitForSelector('html[data-ready]');
  ok(await until(() => o.p.evaluate(() => /受け取れませんでした/.test(document.getElementById('msg').textContent))), 'share_target without a service worker: the server answers 303 and the page asks to open the app and share again');
  await o.close(); }

// ---------------------------------------------------------------- 8. links
console.log('links');
{ const o = await page();
  await openFixture(o.p, 'lesson.play.ega.html');
  const f = await lessonFrame(o.p);
  // a link in the lesson, clicked by the viewer (a trusted click in the frame)
  const click = async (href, text) => {
    await f.evaluate(([h, t]) => { const a = document.createElement('a'); a.id = 'tl'; a.href = h; a.textContent = t; a.style.cssText = 'position:fixed;left:20px;top:20px;z-index:99999;font-size:24px;background:#fff'; document.body.appendChild(a); }, [href, text]);
    await f.click('#tl');
    await f.evaluate(() => { const a = document.getElementById('tl'); if (a) a.remove(); });
  };
  const sent = [];
  await o.p.exposeFunction('__sawMessage', (m) => sent.push(m));
  await o.p.evaluate(() => window.addEventListener('message', (e) => { if (e.data && e.data.egatari === 'openLink') window.__sawMessage(e.data); }));
  const shut = async (how = 'cancel') => { if (how === 'esc') await o.p.keyboard.press('Escape'); else await o.p.click('#b-link-cancel'); await sleep(1600); };
  const box = () => o.p.evaluate(() => { const d = document.getElementById('link-box'); const vis = (id) => !document.getElementById(id).hidden; return { open: d.open, title: document.getElementById('link-t').textContent, host: vis('link-host') ? document.getElementById('link-host').textContent : '', url: vis('link-url') ? document.getElementById('link-url').textContent : '', notes: [...document.querySelectorAll('#link-n li')].map((l) => l.textContent), openHidden: document.getElementById('a-link-open').hidden, openText: document.getElementById('a-link-open').textContent, href: document.getElementById('a-link-open').getAttribute('href'), rel: document.getElementById('a-link-open').rel, focus: document.activeElement && document.activeElement.id }; });
  await click('https://example.org/page', '参考');
  let b = null; await until(async () => (b = await box()).open);
  ok(sent.length === 1 && JSON.stringify(Object.keys(sent[0]).sort()) === '["egatari","href","text"]' && sent[0].href === 'https://example.org/page' && sent[0].text === '参考',
    `the viewer's click sends the spec's {egatari: "openLink", href, text} (${JSON.stringify(sent[0])})`);
  ok(b.open && b.host === 'example.org' && b.url === 'https://example.org/page' && b.href === 'https://example.org/page' && !b.openHidden, 'a link out of the lesson: the page shows the destination host and address in its own box');
  ok(b.rel.includes('noopener') && b.rel.includes('noreferrer') && b.focus === 'b-link-cancel' && await o.p.textContent('#b-link-cancel') === 'キャンセル', 'the box: opens with noopener noreferrer; the focus starts on 「キャンセル」');
  ok(await f.evaluate(() => document.getElementById('deck-extlink') === null), 'the player\'s own box does not appear (the page handles it)');
  const [popup] = await Promise.all([o.ctx.waitForEvent('page', { timeout: scaled(5000) }).catch(() => null), o.p.click('#a-link-open')]);
  ok(!!popup, 'Open: a new tab, only after the tap in the page\'s box');
  if (popup) await popup.close();
  await until(async () => !(await box()).open);
  await sleep(1600);
  // §11 (f): the same https host again: a plain 「開く」 with the host name, no warning; still a tap in the page
  const pages0 = o.ctx.pages().length;
  await click('https://example.org/other', 'また');
  await until(async () => (b = await box()).open);
  ok(b.open && b.title === 'example.org' && b.openText === '開く' && b.notes.length === 0 && !b.url && !b.host, `the same host again: a plain 「開く」 with the host name, no warning (${b.title} / ${b.openText})`);
  ok(o.ctx.pages().length === pages0, 'the same host again: nothing opens before the tap');
  await shut();
  await click('https://evil.example/', 'https://bank.example/login');
  await until(async () => (b = await box()).open);
  ok(b.open && b.notes.some((n) => /別のサイト/.test(n)) && /確認して/.test(b.title), 'text naming another host: confirmed, with the reason');
  await o.p.keyboard.press('Escape');
  await until(async () => !(await box()).open);
  ok(!(await box()).open, 'Escape closes the box');
  // A slow runner can deliver the click after the pause has ended (then the box opens, as it should). So check what the pause did
  // with the request that arrived: try again (close, click at once) until one arrives inside the pause, and check it was dropped
  let quiet = 0, again = null, dropped = null;
  for (let tries = 0; tries < 4; tries++) {
    quiet = await o.p.evaluate(() => window.__play.links.quietMs());
    await click('https://example.com/', 'again');
    await sleep(300);
    again = await box();
    const last = await o.p.evaluate(() => window.__play.links.last());
    if (last && last.busy) { dropped = !again.open; break; }
    if (again.open) await o.p.click('#b-link-cancel');   // arrived after the pause: close it and try again right away
  }
  ok(dropped === true, `right after a box closes, a new request is ignored for a moment (a lesson cannot keep the box up) (pause left ${quiet} ms${again && again.open ? ', box: ' + again.title : ''}${dropped === null ? ', no request arrived inside the pause in 4 tries' : ''})`);
  if (again && again.open) await shut(); else await sleep(1600);
  await click('javascript:alert(1)', 'x');
  await until(async () => (b = await box()).open);
  ok(b.open && b.openHidden && b.title === 'このリンクは開けません', 'javascript: is refused (no Open button)');
  await shut();
  await click('next.ega.html', 'next');
  await until(async () => (b = await box()).open);
  ok(b.open && b.openHidden && b.notes.some((n) => /同じ場所にあるほかのファイル/.test(n)), 'a relative link (a file next to the lesson) is refused with a reason');
  await shut();
  const n0 = sent.length;
  await f.evaluate(() => { const a = document.createElement('a'); a.href = 'https://example.net/'; a.textContent = 'x'; document.body.appendChild(a); a.click(); a.remove(); });
  await sleep(400);
  ok(sent.length === n0 && !(await box()).open, 'a click made by lesson script (not the viewer) sends nothing');
  await click('#' + (await f.evaluate(() => DECK.slides[1].id || '2')), 'in-lesson');
  await sleep(300);
  ok(sent.length === n0 && !(await box()).open, 'a link inside the lesson stays with the player (no message, no box)');
  await click('https://example.org/' + 'x', 'y'.repeat(400));
  await until(async () => sent.length > n0);
  ok(sent[sent.length - 1].text.length === 200, 'the text is cut to 200 characters');
  await until(async () => (await box()).open); await shut();
  // a link with a download attribute: {download: true}; the page refuses it, showing the host
  await f.evaluate(() => { const a = document.createElement('a'); a.id = 'tl'; a.href = 'https://files.example/handout.pdf'; a.textContent = '配布資料'; a.setAttribute('download', ''); a.style.cssText = 'position:fixed;left:20px;top:20px;z-index:99999;font-size:24px;background:#fff'; document.body.appendChild(a); });
  const n1 = sent.length;
  await f.click('#tl'); await f.evaluate(() => document.getElementById('tl').remove());
  await until(async () => (b = await box()).open);
  ok(sent.length === n1 + 1 && sent[n1].download === true && Object.keys(sent[n1]).length === 4, `a download link sends download: true (${JSON.stringify(sent[n1])})`);
  ok(b.open && b.title === 'このファイルからは、ほかのファイルを保存できません' && b.host === 'files.example' && b.openHidden && !b.href, `a download is refused: the host and 「このファイルからは、ほかのファイルを保存できません」, nothing to open (${b.title} / ${b.host})`);
  const pages1 = o.ctx.pages().length;
  await shut();
  ok(o.ctx.pages().length === pages1, 'a download: nothing opened');
  for (const v of [false, 'true', 1]) {
    await f.evaluate((d) => window.parent.postMessage({ egatari: 'openLink', href: 'https://x.example/', text: '', download: d }, '*'), v);
    await sleep(300);
    ok(!(await box()).open, `download must be exactly true: ${JSON.stringify(v)} is ignored`);
  }
  // forged requests: from the page's own window are ignored; from the frame they are untrusted and still go through the rule
  await o.p.evaluate(() => window.postMessage({ egatari: 'openLink', href: 'https://example.net/', text: '' }, '*'));
  await sleep(300);
  ok(!(await box()).open, 'a request that does not come from the lesson\'s frame is ignored');
  await f.evaluate(() => window.parent.postMessage({ egatari: 'openLink', href: 'data:text/html,<b>x</b>', text: '' }, '*'));
  await until(async () => (b = await box()).open);
  ok(b.open && b.openHidden, 'a request posted by lesson code is still judged by the rule (data: refused, no Open)');
  await shut();
  for (const [m, what] of [[{ egatari: 'openLink', href: 'https://x.example/', text: 'z'.repeat(201) }, 'text over 200 characters'], [{ egatari: 'openLink', href: 'https://x.example/', text: '', extra: 1 }, 'an extra member'], [{ egatari: 'openLink', href: 7, text: '' }, 'a non-string href']]) {
    await f.evaluate((mm) => window.parent.postMessage(mm, '*'), m);
    await sleep(300);
    ok(!(await box()).open, `a malformed request (${what}) is ignored`);
  }
  await o.close(); }

// ---------------------------------------------------------------- 9. zero network for a lesson without live
console.log('no network');
{ const o = await page();
  await o.p.evaluate(() => navigator.serviceWorker.ready);
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]');
  await sleep(500);
  const reqs = [], ws = [];
  o.ctx.on('request', (r) => { if (!/^(data|blob|about):/.test(r.url())) reqs.push(r.url()); });
  o.p.on('websocket', (w) => ws.push(w.url()));
  const before = fake.connections.length;
  await openFixture(o.p, 'lesson.play.ega.html');
  const f = await lessonFrame(o.p);
  await f.evaluate(() => { DECK.go(1, 0); DECK.go(2, 0); });
  await sleep(1500);
  await o.p.click('#b-close');
  ok(reqs.length === 0 && ws.length === 0 && fake.connections.length === before, `a lesson without live: no request and no WebSocket from opening to closing (${reqs.join(', ')})`);
  ok(await o.p.$eval('#b-live', (b) => b.hidden), 'a lesson without live: no Live button');
  await o.close(); }

// ---------------------------------------------------------------- 9b. no lesson bytes on the network; the file's own policy
console.log('lesson bytes and the file\'s policy');
{ const o = await page();
  await o.p.evaluate(() => navigator.serviceWorker.ready); await o.p.reload(); await o.p.waitForSelector('html[data-ready]'); await sleep(300);
  const seen = [];   // every request (the page, its Workers and the service worker) and every WebSocket frame sent: url and body
  o.ctx.on('request', (r) => { seen.push(r.url() + ' ' + (r.postData() || '')); });
  o.p.on('websocket', (w) => { seen.push(w.url()); w.on('framesent', (fr) => seen.push(String(fr.payload))); });
  const srv0 = site.reqs.length;
  fake.reset();
  await openFixture(o.p, 'marked.play.ega.html');
  const f = await lessonFrame(o.p);
  ok(!!f && await f.evaluate(() => DECK.slides.length) > 1, 'lesson bytes: the marked lesson plays');
  await f.evaluate(() => { DECK.go(1, 0); DECK.go(2, 0); });
  await o.p.click('#b-close');
  // a lesson with Live: join, ask and vote; only the question and the vote go out
  await openFixture(o.p, 'marked-live.play.ega.html');
  await o.p.waitForSelector('#b-start-join', { state: 'visible' });
  await o.p.click('#b-start-join');
  const g = await lessonFrame(o.p);
  ok(await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected')), 'lesson bytes: the marked lesson with Live joins');
  await o.p.fill('#live-q', 'しつもん'); await o.p.click('#b-send');
  await until(() => fake.messages.some((m) => m.t === 'ask'));
  await g.evaluate(() => DECK.go(1, 0));
  await until(() => o.p.isVisible('#live fieldset[data-poll="p1"]'));
  await o.p.check('#live fieldset[data-poll="p1"] input[value="0"]'); await o.p.click('#live fieldset[data-poll="p1"] button.vote');
  await until(() => fake.messages.some((m) => m.t === 'vote'));
  await o.p.click('#b-close');
  // the shared file of an Android share goes to the service worker in memory only; recent files stay in this browser's storage
  const leaked = seen.filter((x) => x.includes(MARK) || x.includes('<!DOCTYPE html>') || x.includes('deck-meta'));
  ok(seen.length > 0 && leaked.length === 0 && !JSON.stringify(fake.messages).includes(MARK), `no lesson bytes in any request or WebSocket frame (${seen.length} looked at; ${leaked.map((x) => x.slice(0, 80)).join(' | ')})`);
  ok(site.reqs.slice(srv0).every((r) => /^GET /.test(r)), `the Viewer's own server got no upload (${site.reqs.slice(srv0).join(', ')})`);
  await o.close(); }
// the file's own CSP <meta> (§4.2): it plays in the sandbox, and both policies apply (the prefix's and the file's)
{ const o = await page();
  await openFixture(o.p, 'csp.play.ega.html');
  const f = await lessonFrame(o.p);
  ok(!!f && await f.evaluate(() => DECK.slides.length) > 1, 'a file with its own §4.2 CSP <meta> plays in the sandbox');
  const r = await f.evaluate(async () => {
    const pol = [];
    document.addEventListener('securitypolicyviolation', (e) => pol.push(e.originalPolicy));
    let fetched = 'no';
    try { await fetch('https://example.org/'); fetched = 'yes'; } catch { fetched = 'blocked'; }
    await new Promise((res) => setTimeout(res, 300));
    return { metas: [...document.querySelectorAll('meta[http-equiv="Content-Security-Policy"]')].map((m) => m.content), pol, fetched };
  });
  const norm = (p) => p.split(';').map((x) => x.trim().split(/\s+/).join(' ')).filter(Boolean).sort().join('; ');
  ok(r.metas.length === 2 && norm(r.metas[1]) === norm(BASELINE), `the frame carries the prefix's policy and then the file's own (${r.metas.length} policies)`);
  ok(r.fetched === 'blocked' && r.pol.some((p) => norm(p) === norm(BASELINE)) && r.pol.some((p) => /'unsafe-eval'/.test(p)),
    `both apply: a fetch from the lesson is reported against the file's policy and the prefix's (${r.pol.length} reports)`);
  ok(o.errors.length === 0, `no page errors (${o.errors.join(' | ')})`);
  await o.close(); }
// joining a Live while offline: said at once, with what to do; the lesson still plays
{ const o = await page();
  fake.reset();
  await openFixture(o.p, 'live.play.ega.html');
  await o.p.waitForSelector('#b-start-join', { state: 'visible' });
  await o.ctx.setOffline(true);
  await o.p.click('#b-start-join');
  ok(!!(await lessonFrame(o.p)), 'offline Join: the lesson plays');
  ok(await until(() => o.p.evaluate(() => /^この端末はネットワークに接続していません。Wi-Fi などに接続してから、「もう一度試す」を押してください。参加しなくてもファイルは見られます$/.test(document.getElementById('live-msg').textContent))),
    'offline Join: the message says the device is offline and what to do');
  ok(await o.p.textContent('#b-join') === 'もう一度試す' && await o.p.isEnabled('#b-join') && fake.connections.length === 0, 'offline Join: 「もう一度試す」 is offered; nothing was attempted');
  await o.ctx.setOffline(false);
  await o.p.click('#b-join');
  ok(await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected')), 'offline Join: back online, 「もう一度試す」 joins');
  await o.p.click('#b-close');
  await o.close(); }

// ---------------------------------------------------------------- 10. live: the start screen first, then the frame
console.log('live');
const hasFrame = (p) => p.evaluate(() => !!document.getElementById('lesson'));
{ const o = await page();
  const ws = [], frameReqs = [];
  o.p.on('websocket', (w) => ws.push(w.url()));
  o.ctx.on('request', (r) => { try { if (r.frame() && r.frame().parentFrame()) frameReqs.push(r.url()); } catch { /* detached */ } });
  fake.reset();
  await openFixture(o.p, 'live.play.ega.html');
  await o.p.waitForSelector('#live-start', { state: 'visible' });
  ok(!(await hasFrame(o.p)), 'live: a start screen first; the lesson\'s frame is not placed yet');
  ok(/127\.0\.0\.1/.test(await o.p.textContent('#live-dest')) && await o.p.isEnabled('#b-start-join') && await o.p.isVisible('#b-watch') && (await o.p.textContent('#live-start-window')).length > 0,
    'live: the start screen shows Join, the window and the destination host, and 「参加しないで見る」');
  ok(await o.p.evaluate(() => document.activeElement && document.activeElement.id === 'b-start-join'), 'live: the focus starts on Join');
  await sleep(300);
  ok(fake.connections.length === 0 && ws.length === 0, 'live: nothing connects before Join');
  await o.p.click('#b-start-join');
  const f = await lessonFrame(o.p);
  ok(await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected')), 'live: Join connects (one tap), then the lesson plays');
  ok(await f.evaluate(() => getComputedStyle(document.getElementById('live-mark')).display) === 'none' && await f.evaluate(() => DECK.live.state().context) === 'framed',
    'live: the lesson\'s own Live mark is hidden and its player, framed, does not connect');
  const c0 = fake.connections[0] || {};
  ok(fake.connections.length === 1 && c0.query.room === 'r-7k2q6xw4' && Object.keys(c0.query).length === 1 && c0.join && c0.join.key === 'Q2xhc3Nyb29tS2V5MDAwMD' && /^[A-Za-z0-9_-]{16,43}$/.test(c0.join.pid),
    'live: one WebSocket to the declared endpoint with the room only in the address; the key and a random pid in the join message');
  ok(c0.origin === site.url.replace(/\/$/, ''), `live: the page holds the connection (Origin ${c0.origin}), not the lesson (Origin null)`);
  ok(frameReqs.length === 0, 'live: the lesson\'s frame made no request');
  ok((await state(o.p)).layout.mode === 'side', 'live with polls at 1280 x 800: the side pane');
  await o.p.fill('#live-q', 'もう一度説明してください');
  { const k0 = await f.evaluate(() => DECK.state().key);
    await o.p.focus('#live-q'); await o.p.keyboard.press('ArrowLeft'); await o.p.keyboard.press('Space'); await o.p.keyboard.press('Backspace'); await o.p.keyboard.press('End');
    await sleep(300);
    ok(await f.evaluate(() => DECK.state().key) === k0 && await o.p.inputValue('#live-q') === 'もう一度説明してください', 'live: the arrows, Space and End in the question field stay in the field (not handed to the lesson)'); }
  await o.p.click('#b-send');
  ok(await until(() => fake.messages.some((m) => m.t === 'ask' && m.text === 'もう一度説明してください' && m.activity === 'qa')), 'live: a question is sent (ask)');
  ok(await until(() => o.p.evaluate(() => /質問を送信しました/.test(document.getElementById('live-msg').textContent))), 'live: the ack is shown');
  { await f.evaluate(() => DECK.go(0, 0, false));
    await o.p.click('#b-live');   // the focus into the Live pane (a button there), as a viewer does
    await o.p.focus('#b-send');
    await o.p.keyboard.press('ArrowRight');
    ok(await until(() => f.evaluate(() => DECK.state().slide === 2)), 'live: → with the focus on a button in the Live pane moves the lesson (handed over by the page)');
    await f.evaluate(() => DECK.go(0, 0, false)); }
  const ask = fake.messages.find((m) => m.t === 'ask');
  ok(ask && Object.keys(ask).sort().join() === 'activity,ref,step,t,text,v', `live: only what the activity needs (${ask && Object.keys(ask).join(',')})`);
  await f.evaluate(() => DECK.go(1, 0));
  ok(await until(() => o.p.evaluate((k) => window.__play.state().live.step === k, POLL_STEP)), 'live: the page learns the step from the lesson\'s position events');
  ok(await until(() => o.p.isVisible('#live fieldset[data-poll="p1"]')), 'live: a step with a poll shows the poll in the pane');
  await o.p.check('#live fieldset[data-poll="p1"] input[value="1"]');
  await o.p.click('#live fieldset[data-poll="p1"] button.vote');
  ok(await until(() => fake.messages.some((m) => m.t === 'vote' && m.activity === 'p1' && m.choice === 1 && m.step === POLL_STEP)), 'live: a vote is sent for that step');
  ok(!fake.messages.some((m) => /pos|position|time|play/i.test(m.t)), 'live: no viewing position or timing is sent');
  await f.evaluate(() => DECK.go(2, 0));
  ok(await until(() => o.p.evaluate(() => !document.querySelector('#live fieldset[data-poll="p1"]'))), 'live: leaving the step removes its poll');
  await o.p.evaluate((k) => window.postMessage({ egatari: 'position', slideKey: k, stepKey: '0' }, '*'), SLIDE2);
  await sleep(200);
  ok((await state(o.p)).live.step !== POLL_STEP, 'live: a position message that does not come from the frame is ignored');
  ok(await o.p.textContent('#b-leave') === '退出する', 'live: the leave button reads 「退出する」');
  await o.p.click('#b-leave');
  ok(await until(() => fake.open === 0), 'live: 「退出する」 closes the connection');
  ok(await until(() => o.p.isVisible('#b-join')), 'live: after leaving, Join is offered again in the same place');
  await o.p.click('#b-close');
  ok(await until(() => fake.open === 0) && fake.connections.length === 1, 'live: closing the lesson leaves no connection');
  await o.close(); }
// 「参加しないで見る」: the lesson plays and nothing reaches the network
{ const o = await page();
  await o.p.evaluate(() => navigator.serviceWorker.ready); await o.p.reload(); await o.p.waitForSelector('html[data-ready]'); await sleep(300);
  const reqs = [], ws = [];
  o.ctx.on('request', (r) => { if (!/^(data|blob|about):/.test(r.url())) reqs.push(r.url()); });
  o.p.on('websocket', (w) => ws.push(w.url()));
  fake.reset();
  await openFixture(o.p, 'live.play.ega.html');
  await o.p.click('#b-watch');
  const f = await lessonFrame(o.p);
  await f.evaluate(() => { DECK.go(1, 0); DECK.go(2, 0); });
  await sleep(1200);
  ok(reqs.length === 0 && ws.length === 0 && fake.connections.length === 0 && fake.http.length === 0, `「参加しないで見る」: the lesson plays with no request and no WebSocket (${reqs.join(', ')})`);
  ok(await o.p.isVisible('#b-join') && (await state(o.p)).live.state === 'off', '「参加しないで見る」: Join stays available in the Live controls');
  await o.close(); }
{ const o = await page();
  fake.reset();
  await openFixture(o.p, 'early.play.ega.html');
  await o.p.waitForSelector('#live-start', { state: 'visible' });
  ok(await o.p.isDisabled('#b-start-join') && /始まります/.test(await o.p.textContent('#live-start-state')) && await o.p.evaluate(() => document.activeElement && document.activeElement.id === 'b-watch'),
    'live before the window: says when it starts; Join disabled; the focus on 「参加しないで見る」');
  await o.p.click('#b-watch'); await lessonFrame(o.p);
  ok(fake.connections.length === 0, 'live before the window: no connection');
  await o.p.click('#b-close');
  await openFixture(o.p, 'other.play.ega.html');
  await o.p.waitForSelector('#live-start', { state: 'visible' });
  const href = await o.p.getAttribute('#a-start-join', 'href');
  ok(await o.p.isHidden('#b-start-join') && await o.p.isVisible('#a-start-join') && href === 'http://localhost:9/join#room=r-7k2q6xw4&key=Q2xhc3Nyb29tS2V5MDAwMD' && await o.p.getAttribute('#a-start-join', 'rel') === 'noopener noreferrer',
    'live at an endpoint this page does not allow: only the join page link (the key after #, noopener noreferrer), no Join');
  ok(/localhost:9/.test(await o.p.textContent('#live-dest')), 'live: the join link shows its host');
  ok(await o.p.textContent('#live-start-notice') === 'このライブ（localhost:9）には、ブラウザの新しいタブで参加します。Egatari Viewer が自分で接続するのは、決まったライブのサービスだけだからです。',
    'live at another endpoint: the start screen says it opens in a browser tab, and why');
  await o.p.click('#b-watch'); await lessonFrame(o.p);
  ok(fake.connections.length === 0, 'live: still no connection');
  await o.p.click('#b-close');
  await openFixture(o.p, 'teacher.ega.html'); await lessonFrame(o.p);
  ok(await o.p.$eval('#b-live', (b) => b.hidden) && await o.p.isHidden('#live-start'), 'the teacher\'s editable file (Live settings without a key): no Live, no start screen');
  await o.close(); }

// ---------------------------------------------------------------- 10b. the layout, chosen once from the activities and the screen
// the frame's geometry never changes while the lesson plays (only on rotation), and the controls never lie over it
// (except the overlay for 16:9 phones in landscape, the default there: its indicator is always shown over the top edge)
console.log('layout');
const geo = (p) => p.evaluate(() => { const g = (id) => { const e = document.getElementById(id); if (!e || e.closest('[hidden]')) return null; const r = e.getBoundingClientRect(); if (!r.width || !r.height) return null; return { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) }; }; return { frame: g('lesson'), live: g('live'), bar: g('bar'), mode: window.__play.state().layout && window.__play.state().layout.mode }; });
const overlap = (a, b) => !!(a && b) && !(b.x >= a.x + a.w || b.y >= a.y + a.h || b.x + b.w <= a.x || b.y + b.h <= a.y);
const SIZES = [[375, 667], [667, 375], [844, 390], [1280, 800]];
const WANT = { polls: { '375x667': 'bottom', '667x375': 'overlay', '844x390': 'slack', '1280x800': 'side' }, nopolls: { '375x667': 'bar', '667x375': 'overlay', '844x390': 'slack', '1280x800': 'bar' } };
for (const [kind, fix] of [['polls', 'live.play.ega.html'], ['nopolls', 'qa.play.ega.html'], ['none', 'lesson.play.ega.html']]) {
  for (const [w, h] of SIZES) {
    const o = await page(site.url, { viewport: { width: w, height: h } });
    await openFixture(o.p, fix);
    if (kind !== 'none') { await o.p.waitForSelector('#live-start', { state: 'visible' }); await o.p.click(kind === 'polls' ? '#b-start-join' : '#b-watch'); }
    const f = await lessonFrame(o.p);
    if (kind === 'polls') await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected'));
    const g0 = await geo(o.p);
    const tag = `${kind} ${w}x${h}`;
    if (kind === 'none') { ok(g0.mode === 'none' && !g0.live && g0.frame.w === w, `${tag}: no Live, the frame fills the width (${JSON.stringify(g0.frame)})`); await o.close(); continue; }
    ok(g0.mode === WANT[kind][`${w}x${h}`], `${tag}: the layout is ${WANT[kind][`${w}x${h}`]} (${g0.mode})`);
    if (g0.mode === 'overlay') ok(g0.frame.w === w && g0.frame.h === h && g0.live.h === 28 && g0.live.y === 0, `${tag}: overlay: the frame keeps the full screen; the indicator (28 px) lies over its top edge from the start`);
    else ok(!overlap(g0.frame, g0.live), `${tag}: the Live controls do not lie over the frame (frame ${JSON.stringify(g0.frame)}, live ${JSON.stringify(g0.live)})`);
    if (w > h && h <= 500) ok(!g0.bar && (g0.mode !== 'slack' || g0.frame.h === h), `${tag}: phone landscape: no page bar; with slack the stage fills the height`);
    await f.evaluate(() => DECK.go(1, 0)); await sleep(300);
    if (await o.p.isVisible('#b-poll')) await o.p.click('#b-poll');
    await sleep(200);
    const g1 = await geo(o.p);
    ok(JSON.stringify(g1.frame) === JSON.stringify(g0.frame) && (g0.mode === 'overlay' || !overlap(g1.frame, g1.live)), `${tag}: a poll step (and opening the poll) leaves the frame as it is${g0.mode === 'overlay' ? '' : ' and uncovered'}`);
    ok(await o.p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${tag}: no horizontal scroll`);
    if (kind === 'polls') {
      // touch targets: each choice's whole row, and every visible control in the Live area: 44 px tall where it fits, 24 x 24 in the 28 px strip
      const t = await o.p.evaluate(() => [...document.querySelectorAll('#live fieldset label, #live button')].filter((e) => e.offsetParent !== null && !e.closest('[hidden]'))
        .map((e) => { const r = e.getBoundingClientRect(); return { n: (e.textContent || e.getAttribute('aria-label') || '').trim().slice(0, 10), w: Math.round(r.width), h: Math.round(r.height) }; }));
      const minH = g0.mode === 'strip' ? 24 : 44;
      const small = t.filter((x) => x.h < minH || x.w < 24);
      ok(t.some((x) => /収束/.test(x.n)) && small.length === 0, `${tag}: touch targets (poll rows and controls) at least ${minH} px tall and 24 px wide (${small.map((x) => `${x.n} ${x.w}x${x.h}`).join(', ') || t.length + ' checked'})`);
    }
    if (kind === 'polls') await o.p.screenshot({ path: path.join(work, `layout-${w}x${h}.png`) });
    await o.close();
  }
}
// the strip, the alternative for 16:9 phones in landscape (NO_SLACK_VARIANT; ?noslack=strip): the stage shrinks by 28 px and nothing lies over the frame
{ const o = await page(site.url + '?noslack=strip', { viewport: { width: 667, height: 375 } });
  await openFixture(o.p, 'live.play.ega.html'); await o.p.click('#b-start-join'); const f = await lessonFrame(o.p);
  await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected'));
  const g = await geo(o.p);
  ok(g.mode === 'strip' && g.frame.y === 28 && g.frame.h === 347 && g.live.h === 28 && !overlap(g.frame, g.live), `strip variant 667x375: a 28 px strip above the frame, nothing over it (${JSON.stringify(g)})`);
  await f.evaluate(() => DECK.go(1, 0)); await o.p.click('#b-poll');
  await o.p.waitForSelector('#live fieldset[data-poll="p1"]', { state: 'visible' });
  const t = await o.p.evaluate(() => [...document.querySelectorAll('#live fieldset label, #live button')].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  const g2 = await geo(o.p);
  ok(JSON.stringify(g2.frame) === JSON.stringify(g.frame) && !overlap(g2.frame, g2.live) && t.length >= 4 && t.every(([w, h]) => w >= 24 && h >= 24), `strip variant: the poll replaces the strip (frame unchanged, uncovered), rows and buttons at least 24 x 24 (${t.map((x) => x.join('x')).join(', ')})`);
  await o.close(); }
// the overlay (the default for 16:9 phones in landscape): indicator controls and the poll sheet's targets
{ const o = await page(site.url, { viewport: { width: 667, height: 375 } });
  await openFixture(o.p, 'live.play.ega.html'); await o.p.click('#b-start-join'); const f = await lessonFrame(o.p);
  await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected'));
  const ind = await o.p.evaluate(() => [...document.querySelectorAll('#live button')].filter((e) => e.offsetParent !== null).map((e) => Math.round(e.getBoundingClientRect().height)));
  await f.evaluate(() => DECK.go(1, 0)); await o.p.click('#b-poll');
  await o.p.waitForSelector('#live fieldset[data-poll="p1"]', { state: 'visible' });
  const t = await o.p.evaluate(() => [...document.querySelectorAll('#live fieldset label, #live button')].filter((e) => e.offsetParent !== null).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; }));
  ok(ind.every((h) => h >= 24) && t.length >= 4 && t.every(([w, h]) => w >= 24 && h >= 44), `overlay (default): indicator controls at least 24 px (${ind.join(',')}), the poll sheet's rows and buttons at least 44 px tall (${t.map((x) => x.join('x')).join(', ')})`);
  await o.close(); }
// rotation in the iPad Home Screen app: right after turning, innerHeight can still be the portrait one (above all after the status
// bar was shown in portrait), and a page that scrolled hid the bar and moved the slide off the top. The page never scrolls while
// playing and the layout is taken again once the rotation settles
{ const o = await page(site.url, { viewport: { width: 834, height: 1194 } });
  await openFixture(o.p, 'lesson.play.ega.html'); await lessonFrame(o.p);
  ok(await o.p.evaluate(() => getComputedStyle(document.body).overflow === 'hidden' && (window.scrollTo(0, 500), window.scrollY === 0)), 'iPad rotation: the page does not scroll while a lesson plays');
  await o.p.evaluate(() => { const stale = window.innerHeight; Object.defineProperty(window, 'innerHeight', { configurable: true, get: () => stale });
    setTimeout(() => { delete window.innerHeight; }, 300); });
  await o.p.setViewportSize({ width: 1194, height: 834 });
  await new Promise((r) => setTimeout(r, 1200));
  const g = await geo(o.p);
  ok(g.bar && g.bar.y === 0 && g.frame && g.frame.y >= g.bar.h && g.frame.y + g.frame.h <= 834 && g.frame.w === 1194 && await o.p.evaluate(() => window.scrollY === 0),
    `iPad rotation with a stale innerHeight: the bar stays at the top and the frame fits the landscape screen (bar ${JSON.stringify(g.bar)}, frame ${JSON.stringify(g.frame)})`);
  await o.close(); }
// rotation: laid out once more, and the controls follow; focus order in the pane
{ const o = await page(site.url, { viewport: { width: 375, height: 667 } });
  await openFixture(o.p, 'live.play.ega.html'); await o.p.click('#b-start-join'); await lessonFrame(o.p);
  ok(await until(() => o.p.evaluate(() => window.__play.state().live.state === 'connected')), 'rotation: joined in portrait');
  const p0 = await geo(o.p);
  await o.p.setViewportSize({ width: 844, height: 390 });
  await until(async () => (await geo(o.p)).mode === 'slack');
  const p1 = await geo(o.p);
  ok(p0.mode === 'bottom' && p1.mode === 'slack' && p1.frame.h === 390 && !overlap(p1.frame, p1.live), `rotation to landscape: laid out again once (bottom → slack, ${JSON.stringify(p1.frame)})`);
  await o.p.click('#b-leave');
  ok(await until(() => fake.open === 0), 'rotation: 「退出する」 works right after');
  await o.p.setViewportSize({ width: 375, height: 667 });
  await until(async () => (await geo(o.p)).mode === 'bottom');
  ok(JSON.stringify((await geo(o.p)).frame) === JSON.stringify(p0.frame), 'rotation back: the portrait layout again');
  await o.p.focus('#b-live'); await o.p.keyboard.press('Enter');
  ok(await o.p.evaluate(() => document.activeElement && document.activeElement.closest('#live') !== null), 'the Live button moves the focus into the pane');
  await o.p.keyboard.press('Escape');
  ok(await o.p.evaluate(() => document.activeElement && document.activeElement.id === 'b-live'), 'Escape returns the focus to the Live button');
  await o.close(); }

// ---------------------------------------------------------------- 10b. the add-to-home-screen hint (iPhone, iPad only; not standalone; until dismissed)
console.log('home-screen hint');
{ const IPAD_SAFARI = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
  const IPAD_CHROME = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/130.0.0.0 Mobile/15E148 Safari/604.1';
  const IPADOS_DESKTOP = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15';
  const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36';
  const open = async ({ ua, standalone = false, touch = 0 } = {}) => {
    const ctx = await browser.newContext({ locale: 'ja-JP', viewport: { width: 820, height: 1180 }, ...(ua ? { userAgent: ua } : {}), serviceWorkers: 'block' });
    await ctx.addInitScript(([sa, tp]) => { if (sa) Object.defineProperty(navigator, 'standalone', { value: true }); if (tp) Object.defineProperty(navigator, 'maxTouchPoints', { value: tp }); }, [standalone, touch]);
    const p = await ctx.newPage(); await p.goto(site.url); await p.waitForSelector('html[data-ready]');
    return { ctx, p, shown: () => p.isVisible('#install'), text: () => p.textContent('#install-text') };
  };
  let o = await open({ ua: IPAD_SAFARI });
  ok(await o.shown() && await o.text() === 'ホーム画面に追加すると、オフラインでも開けます：「共有」（□に↑の形）→「表示を増やす」→「ホーム画面に追加」→「追加」。' && await o.p.isHidden('#b-install'),
    'iPad Safari, in a browser tab: the hint shows, with the iOS labels');
  await o.p.click('#b-lang');
  ok(/Share → "View More" → "Add to Home Screen" → "Add"/.test(await o.text()), 'the hint in English');
  await o.p.click('#b-lang');
  ok(await o.p.getAttribute('#b-install-x', 'aria-label') === 'この案内を閉じる', 'the × has a name');
  await o.p.click('#b-install-x');
  ok(!(await o.shown()), 'dismissed: the hint hides');
  await o.p.reload(); await o.p.waitForSelector('html[data-ready]');
  ok(!(await o.shown()), 'dismissed: it stays hidden after a reload (remembered on this device)');
  await o.ctx.close();
  o = await open({ ua: IPAD_SAFARI, standalone: true });
  ok(!(await o.shown()), 'iPad opened from the Home Screen (standalone): no hint');
  await o.ctx.close();
  o = await open({ ua: IPAD_CHROME });
  ok(await o.shown() && await o.text() === 'ホーム画面に追加すると、オフラインでも開けます：「共有」→「表示を増やす」→「ホーム画面に追加」（「Web アプリとして開く」はオンのまま）→「追加」。', 'Chrome on iPad (CriOS): 「表示を増やす」 and 「Web アプリとして開く」はオンのまま');
  await o.ctx.close();
  o = await open({ ua: IPADOS_DESKTOP, touch: 5 });
  ok(await o.shown(), 'iPadOS asking for the desktop site (a Mac with touch): the hint shows');
  await o.ctx.close();
  // Android: nothing until the browser offers installing; then a real 「インストール」 button that calls prompt(); a PC never shows one
  const offer = (p) => p.evaluate(() => { const e = new Event('beforeinstallprompt', { cancelable: true }); e.prompt = () => { window.__prompted = (window.__prompted || 0) + 1; return Promise.resolve(); }; e.userChoice = Promise.resolve({ outcome: 'accepted' }); window.dispatchEvent(e); return e.defaultPrevented; });
  o = await open({ ua: ANDROID });
  ok(!(await o.shown()), 'Android before the browser offers installing: no hint');
  ok(await offer(o.p) && await until(() => o.shown()) && await o.p.isVisible('#b-install') && await o.p.textContent('#b-install') === 'インストール' && await o.text() === 'この端末にインストールすると、オフラインでも開けます。',
    'Android with beforeinstallprompt: the line with a 「インストール」 button');
  await o.p.click('#b-install');
  ok(await until(() => o.p.evaluate(() => window.__prompted === 1)) && await until(async () => !(await o.shown())), 'Android: 「インストール」 calls prompt(), then the line hides');
  await o.ctx.close();
  o = await open({ ua: ANDROID, standalone: true });
  await offer(o.p);
  ok(!(await o.shown()), 'Android running standalone: no install button');
  await o.ctx.close();
  o = await open({ ua: '' });
  ok(!(await o.shown()), 'desktop: no hint');
  ok(!(await offer(o.p)) && !(await o.shown()), 'desktop with beforeinstallprompt: no install button (the browser keeps its own)');
  await o.ctx.close(); }

// ---------------------------------------------------------------- 11. phone width and names
console.log('phone width');
{ const o = await page(site.url, { viewport: { width: 375, height: 740 } });
  const noScroll = () => o.p.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
  ok(await noScroll(), 'phone width: the start page has no horizontal scroll');
  const unnamed = await o.p.evaluate(() => [...document.querySelectorAll('button, a[href], input, textarea')].filter((e) => !e.closest('[hidden]') && e.offsetParent !== null)
    .filter((e) => !((e.getAttribute('aria-label') || e.textContent || '').trim() || (e.labels && e.labels.length) || e.id === 'file')).map((e) => e.outerHTML.slice(0, 80)));
  ok(unnamed.length === 0, `every visible control has a name (${unnamed.join(' | ')})`);
  ok(await o.p.evaluate(() => !!document.querySelector('label[for="file"]')) && await o.p.$eval('#file', (i) => i.accept.includes('.html')), 'the file picker has a label and accepts .html');
  await o.p.screenshot({ path: path.join(work, 'phone-start.png') });
  await o.close(); }

await browser.close();
await site.close(); await bare.close(); await framer.close(); await fake.close();
console.log(fails ? `\n${fails} FAILED` : '\nall ok');
process.exit(fails ? 1 : 0);
