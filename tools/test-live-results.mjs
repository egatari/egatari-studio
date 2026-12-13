// ライブの結果を取り込む（拡張 live §3。kit/core/live-results.mjs）の試験。結果は参加者の記録なので、作業フォルダの live-results/ にだけ置き、
// Egatari ファイルにも派生にも入れない（Node だけの確かめは tools/test-live-results-outside.mjs）
//   node tools/test-live-results.mjs [作業用のフォルダ] [--shots 画像のフォルダ]（editor-live-results.png）
// 1. 形：写しの Schema（FORMAT.LIVE_VENDOR_DIR の $defs/results）と同じ判定（ajv と比べる）・壊れた JSON・UTF-8 でない・10 MiB を超えるもの・要約・
//    置く場所（live-results/live-<ライブ>-<日付>.json）・部屋の照合
// 2. コマンド：npm run portable -- attach（live-results/ に置く。部屋が違えば知らせて置く・同じものは断る・壊れたもの・大きすぎるもの）→ pack にも
//    再生専用（ライブを付けたものも）にも入らない。--without-live-results は受け付けるだけ
// 3. 編集アプリ（作業フォルダ、OPFS）：添付の板の「ライブの結果を取り込む…」。断る（壊れた JSON・大きすぎる）、はじめての知らせ（一度だけ）、
//    部屋が違えば知らせる、「ライブの結果」の節の要約（字は文字として）、.gitignore の知らせ、削除。添付にある結果（前のバージョン）の印と
//    「ファイルの外に移す」。エクスポートは尋ねずに結果を含めない。再生専用にも入らない。1 ファイル（メモリ）では表示だけで、作業場所に書かない
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawnSync, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import Ajv from 'ajv/dist/2020.js';
import { launch } from '../kit/browser.mjs';
import { buildPortable } from '../kit/build.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { readPortable } from '../kit/core/portable.mjs';
import { tierA } from '../kit/core/tier-a.mjs';
import { parseNarration } from '../kit/core/narration-core.mjs';
import { parseResults, skippedNotice, isLiveResults, summarizeResults, summaryLines, resultsPath, roomMatch, RESULTS_MAX_BYTES } from '../kit/core/live-results.mjs';
import { ATTACH_LIMITS } from '../kit/core/attachments.mjs';
import { clickDlg } from './click-retry.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PROTO = path.join(ROOT, ...FORMAT.LIVE_VENDOR_DIR.split('/'));
const args = process.argv.slice(2);
const si = args.indexOf('--shots');
const SHOTS = si >= 0 ? path.resolve(args[si + 1]) : null;
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
const work = path.resolve(args.find((a, i) => !a.startsWith('--') && !(si >= 0 && i === si + 1)) || fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-live-results-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const enc = new TextEncoder();
const CFG = FORMAT.CONFIG_FILE, KEY = FORMAT.ATTACH_KEY;
const FIX = fs.readFileSync(path.join(PROTO, 'fixtures', 'http', 'results.json'));
const R0 = JSON.parse(FIX.toString('utf8'));
const clone = (x) => JSON.parse(JSON.stringify(x));
// 学ぶ人の字に見せかけたマークアップ（どれも文字として出ること）
const XSS = '<img src=x onerror="window.__xss=1">';
const R1 = clone(R0);
R1.activities['s-k3f9q2:2'][0].prompt = XSS;
R1.activities['s-k3f9q2:2'][0].choices = ['<b id="xss-b">A</b>', 'B', 'C'];
R1.responses[0].text = '<script>window.__xss=2</script>';
R1.responses[1].name = '<img src=x onerror=window.__xss=3>';
R1.responses.push({ kind: 'poll', activity: 'p1', step: 's-k3f9q2:2', pid: 'q8Jk3nRy0MxS5uAb', at: '2026-10-30T09:21:00.000Z', choice: 1 },
  { kind: 'poll', activity: 'p1', step: 's-k3f9q2:2', pid: 'r9Kl4oSz1NyT6vBc', at: '2026-10-30T09:22:00.000Z', choice: 2 });
const R1B = Buffer.from(JSON.stringify(R1, null, 1));

// ---------------------------------------------------------------- 1. 形
console.log('shape');
{
  const ajv = new Ajv({ allErrors: true, strict: false, loadSchema: () => { throw new Error('no network'); } });
  const SCHEMA = JSON.parse(fs.readFileSync(path.join(PROTO, 'schema.json'), 'utf8'));
  ajv.addSchema(SCHEMA);
  const sv = ajv.getSchema(SCHEMA.$id + '#/$defs/results');
  ok(!!sv && sv(R0) && parseResults(FIX).ok, 'the vendored fixture http/results.json is valid results (schema and parseResults)');
  const m = (f) => { const x = clone(R0); f(x); return x; };
  const cases = [
    ['fixture', R0], ['xss strings', R1],
    ['v 2', m((x) => { x.v = 2; })], ['no exportedAt', m((x) => { delete x.exportedAt; })],
    ['bad room', m((x) => { x.room = 'r-ABCDEFGH'; })], ['bad window', m((x) => { x.window.from = '2026-10-30 09:00'; })], ['activities bad step', m((x) => { x.activities['no-colon'] = []; })], ['poll 13 choices', m((x) => { x.activities['s-k3f9q2:2'][0].choices = Array(13).fill('c'); })], ['prompt 301', m((x) => { x.activities['s-k3f9q2:2'][0].prompt = 'あ'.repeat(301); })],
    ['qa without hidden', m((x) => { delete x.responses[0].hidden; })], ['text 500 emoji', m((x) => { x.responses[0].text = '😀'.repeat(500); })], ['text 501', m((x) => { x.responses[0].text = 'a'.repeat(501); })],
    ['name 41', m((x) => { x.responses[1].name = 'n'.repeat(41); })], ['choice 12', m((x) => { x.responses.find((r) => r.kind === 'poll').choice = 12; })], ['choice 1.5', m((x) => { x.responses.find((r) => r.kind === 'poll').choice = 1.5; })],
    ['bad pid', m((x) => { x.responses[1].pid = 'short'; })], ['bad item id', m((x) => { x.responses[0].id = 'q-1'; })], ['responses not a list', m((x) => { x.responses = {}; })], ['empty responses', m((x) => { x.responses = []; })], ['array', [R0]],
  ];
  const disagree = cases.filter(([, v]) => !!sv(v) !== parseResults(enc.encode(JSON.stringify(v))).ok).map(([n]) => n);
  ok(disagree.length === 0, `parseResults agrees with the vendored schema on ${cases.length} cases (${disagree.join(', ') || 'all agree'})`);
  ok(parseResults(enc.encode('{"v":1,')).code === 'not-json' && parseResults(new Uint8Array([0xff, 0xfe, 0x00])).code === 'not-utf8' && parseResults(enc.encode('{"v":1}')).code === 'not-results', 'bad JSON, non-UTF-8 and other JSON are refused with a code');
  ok(parseResults(new Uint8Array(RESULTS_MAX_BYTES + 1)).code === 'too-large' && RESULTS_MAX_BYTES === ATTACH_LIMITS.fileBytes, 'over 10 MiB (the §3.8 attachment limit) is refused before parsing');
  ok(isLiveResults(FIX) && !isLiveResults(enc.encode('{"a":1}')) && !isLiveResults(enc.encode('x,y\n1,2\n')), 'isLiveResults: by content');
  const s = summarizeResults(R1);
  ok(s.questions === 2 && s.responses === 6 && s.polls.length === 1 && s.polls[0].id === 'p1' && s.polls[0].counts.join() === '0,2,1' && s.polls[0].total === 3, 'summary: number of questions and the tally per poll');
  const inferred = summarizeResults({ ...R0, activities: {} });
  ok(inferred.polls.length === 1 && inferred.polls[0].counts.join() === '0,1' && summaryLines(inferred, 'en')[1] === 'Poll p1 — #1: 0 · #2: 1', 'summary: a poll without declared choices is tallied by index');
  ok(summaryLines(s, 'ja')[0] === '質問 2 件' && summaryLines(s, 'ja')[1] === `投票 p1「${XSS}」 — <b id="xss-b">A</b>: 0 · B: 2 · C: 1`, 'summary lines (the strings are kept as text)');
  ok(resultsPath(R1) === `${FORMAT.LIVE_RESULTS_DIR}/live-r-7k2q6xw4-2026-10-30.json`, 'path: live-results/live-<room>-<date>.json');
  ok(resultsPath(R0, (p) => p.endsWith('2026-10-30.json')) === `${FORMAT.LIVE_RESULTS_DIR}/live-r-7k2q6xw4-2026-10-30-2.json`, 'path: a second import of the same room and day gets -2');
  ok(roomMatch(R0, { room: 'r-7k2q6xw4' }) === 'match' && roomMatch(R0, { room: 'r-aaaaaaaa' }) === 'mismatch' && roomMatch(R0, null) === 'none', 'roomMatch: match, mismatch, none');
  // 知らない項目・種類は無視して知らせる（拡張 live §3）。質問の strokes・sourceSha256・group・reply と「わからない」（kind:"confused"）は
  // egatari/live の結果の形（写しの fixture にもある）として知っているので、そのまま残す。形が壊れた既知の項目は今までどおり断る
  const Kr = parseResults(FIX);
  ok(Kr.ok && Kr.skipped.members.length === 0 && Object.keys(Kr.skipped.kinds).length === 0 && skippedNotice(Kr.skipped, 'ja') === null && Kr.results.responses.length === R0.responses.length && Kr.results.responses.some((x) => x.kind === 'confused') && JSON.stringify(Kr.results.responses[1]) === JSON.stringify(R0.responses[1]) && Kr.results.activities['*'].length === R0.activities['*'].length, 'tolerant: strokes/sourceSha256/group/reply and confused are known: the fixture is kept as it is, nothing skipped, no notice');
  const L = clone(R0);
  L.futureThing = { a: 1 }; L.window.tz = 'x'; L.activities['*'][0].futureThing = 1; L.responses[0].futureThing = 2;
  const rt = { kind: 'rating', activity: 'p1', step: 's-k3f9q2:2', stars: 4, anything: [1] };
  L.responses.push(rt, { ...rt, stars: 2 }, { ...rt, stars: 5 });
  const Lr = parseResults(enc.encode(JSON.stringify(L)));
  const sorted = (a) => [...a].sort().join();
  ok(Lr.ok && sorted(Lr.skipped.members) === 'futureThing,tz' && JSON.stringify(Lr.skipped.kinds) === '{"rating":3}', `tolerant: made-up members and kinds are accepted and reported (${JSON.stringify(Lr.skipped)})`);
  ok(Lr.ok && !('futureThing' in Lr.results) && !('futureThing' in Lr.results.responses[0]) && 'reply' in Lr.results.responses[1] && Lr.results.responses.length === R0.responses.length && !Lr.results.responses.some((x) => x.kind === 'rating') && Lr.results.activities['*'].length === R0.activities['*'].length, 'tolerant: unknown members and kinds are dropped from the parsed result, the known ones are kept');
  ok(summarizeResults(Lr.results).responses === R0.responses.length && isLiveResults(enc.encode(JSON.stringify(L))), 'tolerant: the summary counts only known responses; isLiveResults accepts it');
  ok(/futureThing/.test(skippedNotice(Lr.skipped, 'en')) && /rating ×3/.test(skippedNotice(Lr.skipped, 'en')) && /このバージョンの Studio が知らない項目（.*futureThing.*rating/.test(skippedNotice(Lr.skipped, 'ja')), 'tolerant: the notice lists member and kind names (ja and en)');
  const PI = R0.responses.findIndex((x) => x.kind === 'poll');
  const bad = (f) => { const x = clone(L); f(x); return parseResults(enc.encode(JSON.stringify(x))); };
  const rejected = [
    ['known member malformed', bad((x) => { x.responses[PI].choice = 99; })], ['qa text type', bad((x) => { x.responses[0].text = 5; })], ['missing required', bad((x) => { delete x.responses[0].hidden; })],
    ['bad room', bad((x) => { x.room = 'nope'; })], ['v 2', bad((x) => { x.v = 2; })], ['kind missing', bad((x) => { delete x.responses[1].kind; })],
    ['kind not a string', bad((x) => { x.responses[1].kind = 7; })], ['activity kind missing', bad((x) => { x.activities['*'] = [{ id: 'z' }]; })], ['window bad', bad((x) => { x.window.from = 'now'; })],
    ['bad poll activity', bad((x) => { x.activities['s-k3f9q2:2'][0].choices = Array(13).fill('c'); })],
    ['strokes malformed', bad((x) => { x.responses[1].strokes = [{ x: 1, y: 2 }]; })], ['group malformed', bad((x) => { x.responses[1].group = 'g-1'; })],
    ['reply malformed', bad((x) => { x.responses[1].reply = 'ok'; })], ['sourceSha256 malformed', bad((x) => { x.responses[1].sourceSha256 = 'abc'; })],
  ].filter(([, r]) => r.ok).map(([n]) => n);
  ok(rejected.length === 0, `tolerant: anything malformed in a known member is still rejected (${rejected.join(', ') || 'all rejected'})`);
  ok(parseResults(new Uint8Array(RESULTS_MAX_BYTES + 1)).code === 'too-large', 'tolerant: the size limit still applies');
  globalThis.__L = L;
}

// ---------------------------------------------------------------- 2. コマンド
console.log('cli');
const deckDir = path.join(work, 'deck');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), deckDir, { recursive: true, filter: (x) => !/[\\/]out([\\/]|$)/.test(path.relative(ROOT, x)) });
const cfgPath = path.join(deckDir, CFG);
const LIVE = { v: 1, endpoint: FORMAT.LIVE_ENDPOINT, room: 'r-7k2q6xw4', activities: R0.activities };
await buildPortable(path.join(deckDir, 'deck.html'), {});   // docId
const playBefore = (await buildPortable(path.join(deckDir, 'deck.html'), { playOnly: true })).html;
const cfg0 = JSON.parse(fs.readFileSync(cfgPath, 'utf8'));
const portableCli = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'portable.mjs'), ...a], { encoding: 'utf8' });
const resFile = path.join(work, 'results.json'), otherFile = path.join(work, 'other.json'), badFile = path.join(work, 'bad.json'), bigFile = path.join(work, 'big.json');
fs.writeFileSync(resFile, R1B);
fs.writeFileSync(otherFile, JSON.stringify({ ...R0, room: 'r-bbbbbbbb' }));
fs.writeFileSync(badFile, '{"v":1,"room":');
fs.writeFileSync(bigFile, Buffer.alloc(RESULTS_MAX_BYTES + 1, 0x20));
const RD = FORMAT.LIVE_RESULTS_DIR;
{
  fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg0, extensions: { live: LIVE } }, null, 2) + '\n');
  const cfgText = fs.readFileSync(cfgPath, 'utf8');
  const a = portableCli('attach', deckDir, resFile);
  const P1 = `${RD}/live-r-7k2q6xw4-2026-10-30.json`;
  ok(a.status === 0 && fs.readFileSync(path.join(deckDir, ...P1.split('/'))).equals(R1B) && fs.readFileSync(cfgPath, 'utf8') === cfgText && !fs.existsSync(path.join(deckDir, 'attachments')),
    'cli attach: the results go to live-results/live-<room>-<date>.json; egatari.json is unchanged and nothing is attached' + (a.status ? ': ' + a.stderr : ''));
  ok(/participants typed/.test(a.stderr) && !/room r-/.test(a.stderr.replace(/live-r-/g, '')), 'cli attach: prints the privacy line; no room warning when the room matches');
  const dup = portableCli('attach', deckDir, resFile);
  ok(dup.status === 1 && /already in live-results/.test(dup.stderr), 'cli attach: the same results again are refused');
  const bad = portableCli('attach', deckDir, badFile), big = portableCli('attach', deckDir, bigFile);
  ok(bad.status === 1 && /not live session results/.test(bad.stderr) && big.status === 1 && /larger than 10485760/.test(big.stderr), 'cli attach: bad JSON and an oversize file are refused');
  const oth = portableCli('attach', deckDir, otherFile);
  ok(oth.status === 0 && /results are for room r-bbbbbbbb, but this file's live settings name room r-7k2q6xw4; added anyway/.test(oth.stderr) && fs.existsSync(path.join(deckDir, RD, 'live-r-bbbbbbbb-2026-10-30.json')), 'cli attach: a room mismatch warns but adds');
  const sha = crypto.createHash('sha256').update(R1B).digest('hex');
  const b64 = R1B.toString('base64').slice(0, 40);
  const pk = portableCli('pack', deckDir, '-o', path.join(work, 'with.ega.html'));
  const wt = fs.readFileSync(path.join(work, 'with.ega.html'), 'utf8');
  const w = await readPortable(wt);
  ok(pk.status === 0 && !(w.index[KEY] || []).length && !Object.keys(w.files).some((p) => p.startsWith(RD + '/') || p.startsWith('attachments/')) && !wt.includes(sha) && !wt.includes(b64) && !wt.includes('window.__xss'), 'cli pack: the Egatari file carries no results');
  const pk2 = portableCli('pack', deckDir, '-o', path.join(work, 'without.ega.html'), '--without-live-results');
  const wo = fs.readFileSync(path.join(work, 'without.ega.html'), 'utf8');
  ok(pk2.status === 0 && !wo.includes(sha) && !wo.includes(b64) && !(((await readPortable(wo)).index[KEY]) || []).length, 'cli pack --without-live-results: accepted (no effect; no results either way)');
  const bo = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'build.mjs'), deckDir, '--portable', '--without-live-results', '-o', path.join(work, 'without2.ega.html')], { encoding: 'utf8' });
  ok(bo.status === 0 && !(await readPortable(fs.readFileSync(path.join(work, 'without2.ega.html'), 'utf8'))).index[KEY], 'cli build --portable --without-live-results: the same');
  // 再生専用：ライブの有無によらず結果は入らない（拡張 live §3）
  const po = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'build.mjs'), deckDir, '--play-only', '-o', path.join(work, 'p.play.ega.html')], { encoding: 'utf8' });
  const play = fs.readFileSync(path.join(work, 'p.play.ega.html'), 'utf8');
  ok(po.status === 0 && !play.includes(sha) && !play.includes(b64) && !play.includes('window.__xss') && !play.includes(`id="${FORMAT.INDEX_ID}"`), 'play-only: no results (no blob, no hash, no learner text, no index)');
  ok(play === playBefore, 'play-only: byte-identical to the play-only export before the results were imported');
  const now = Date.now(), iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
  const lr = await buildPortable(path.join(deckDir, 'deck.html'), { playOnly: true, live: { v: 1, endpoint: FORMAT.LIVE_ENDPOINT, room: 'r-7k2q6xw4', key: 'Q2xhc3Nyb29tS2V5MDAwMD', window: { from: iso(now), to: iso(now + 3600e3) } } });
  ok(!lr.html.includes(sha) && !lr.html.includes(b64) && !lr.html.includes('window.__xss') && !lr.html.includes('勾配が消える'), 'play-only with a live room: no results either');
  // 次の試験のため、作業フォルダを結果のない状態に戻す
  fs.rmSync(path.join(deckDir, RD), { recursive: true });
  fs.writeFileSync(cfgPath, JSON.stringify({ ...cfg0, extensions: { live: LIVE } }, null, 2) + '\n');
}

{
  // 知らない項目のある結果：取り込む（コマンドは知らせを出す）。取り込んだファイルは元の bytes のまま
  const t = path.join(work, 'deck-tolerant');
  fs.cpSync(deckDir, t, { recursive: true });
  fs.writeFileSync(path.join(t, CFG), JSON.stringify({ ...cfg0, extensions: { live: LIVE } }, null, 2) + '\n');
  const LB = Buffer.from(JSON.stringify(globalThis.__L, null, 1));
  const lf = path.join(work, 'results-newer.json'); fs.writeFileSync(lf, LB);
  const a = portableCli('attach', t, lf);
  const lp = path.join(t, FORMAT.LIVE_RESULTS_DIR, 'live-r-7k2q6xw4-2026-10-30.json');
  ok(a.status === 0 && fs.existsSync(lp) && fs.readFileSync(lp).equals(LB), 'cli attach: results with unknown items are imported, and the stored file keeps the original bytes');
  ok(/知らない項目（.*futureThing.*rating/.test(a.stderr + a.stdout), `cli attach: prints the skipped notice (${(a.stderr + a.stdout).trim().split('\n').pop().slice(0, 120)})`);
}

// ---------------------------------------------------------------- 3. 編集アプリ
console.log('editor');
{
  const DIST = path.join(work, 'dist');
  execFileSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', DIST, '--no-examples'], { stdio: 'inherit' });
  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json' };
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(DIST, p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const BASE = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await launch();
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, locale: 'ja-JP' });
  const page = await ctx.newPage();
  const errs = [], away = [];
  page.on('pageerror', (e) => errs.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
  ctx.on('request', (r) => { const u = r.url(); if (!/^(data|blob|about):/.test(u) && !u.startsWith(BASE)) away.push(u); });
  try {
    await page.goto(BASE + '?lang=ja');
    await page.waitForSelector('#drop');
    const toastText = async () => (await page.textContent('#toast')) || '';
    const waitIdle = async () => { await page.waitForFunction(() => !document.querySelector('#dlg[open]') && !window.__APP_TEST.attachBusy() && document.getElementById('attach-list'), null, { timeout: scaled(30000) }); await page.waitForTimeout(200); };
    const ff = {};
    for (const f of ['deck.html', 'narration.md', CFG]) ff[f] = fs.readFileSync(path.join(deckDir, f)).toString('base64');
    await page.evaluate(async (files) => {
      const root = await navigator.storage.getDirectory();
      await root.removeEntry('lrdeck', { recursive: true }).catch(() => {});
      const d = await root.getDirectoryHandle('lrdeck', { create: true });
      for (const [rel, b64] of Object.entries(files)) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); const w = await (await d.getFileHandle(rel, { create: true })).createWritable(); await w.write(u); await w.close(); }
      window.__fd = d;
      window.__testDir = await root.getDirectoryHandle('lrout', { create: true });
    }, ff);
    await page.evaluate(() => window.__APP_TEST_OPEN(window.__fd));
    await page.waitForFunction(() => window.__APP_TEST.state().kind === 'folder' && window.__APP_TEST.state().loads > 0, null, { timeout: scaled(30000) });
    const fread = (rel) => page.evaluate(async (rel) => { try { const parts = rel.split('/'); const n = parts.pop(); let d = window.__fd; for (const x of parts) d = await d.getDirectoryHandle(x); return await (await (await d.getFileHandle(n)).getFile()).text(); } catch { return null; } }, rel);
    const outRead = (name) => page.evaluate(async (n) => { try { return await (await (await window.__testDir.getFileHandle(n)).getFile()).text(); } catch { return null; } }, name);
    const exportTo = async (sel, name) => {
      await page.evaluate(async (n) => { window.__APP_TEST.saveHandle = await window.__testDir.getFileHandle(n, { create: true }); }, name);
      await page.evaluate((s) => document.querySelector(s).click(), sel);
      // 参加者用（再生のみ）…は窓で聞く（ライブは付けない）
      if (sel === '#b-export-play') { await page.waitForSelector('#dlg[open] #play-live'); await clickDlg(page, '#dlg-export'); }
    };
    const waitFile = async (name) => { let t = ''; for (let i = 0; i < 300 && t.length < 1000; i++) { await page.waitForTimeout(100); t = (await outRead(name)) || ''; } return t; };
    // 結果を取り込む前の再生専用
    await exportTo('#b-export-play', 'before.play.ega.html');
    const playBeforeApp = await waitFile('before.play.ega.html');
    // 添付の板（ファイル ▾ → ファイルの情報…）
    await page.evaluate(() => document.getElementById('b-info').click());
    await page.waitForSelector('#attach-list');
    ok((await page.textContent('#attach-live')) === 'ライブの結果を取り込む…', 'editor: the attachments panel has 「ライブの結果を取り込む…」');
    // 断る：壊れた JSON・大きすぎる
    await page.setInputFiles('#attach-live-file', { name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"v":1,"room":') });
    await page.waitForFunction(() => /取り込めません/.test(document.getElementById('toast').textContent), null, { timeout: scaled(10000) });
    ok(/ライブの結果の JSON ではないので取り込めません/.test(await toastText()) && !(await page.$('#dlg[open]')) && (await fread('attachments/live-r-7k2q6xw4-2026-10-30.json')) === null, 'editor: bad JSON is refused with a clear message');
    await page.setInputFiles('#attach-live-file', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ hello: 'world' })) });
    await page.waitForTimeout(400);
    ok(/ライブの結果の JSON ではないので取り込めません/.test(await toastText()) && !(await page.$('#dlg[open]')), 'editor: JSON that is not results is refused');
    await page.setInputFiles('#attach-live-file', { name: 'big.json', mimeType: 'application/json', buffer: Buffer.alloc(RESULTS_MAX_BYTES + 1, 0x20) });
    await page.waitForFunction(() => /大きすぎて/.test(document.getElementById('toast').textContent), null, { timeout: scaled(10000) });
    ok(/10\.0 MB まで/.test(await toastText()), 'editor: an oversize file is refused (10 MiB)');
    // 取り込む：はじめての知らせ（部屋は合う）
    const RD = FORMAT.LIVE_RESULTS_DIR;
    const cfgBefore = await fread(CFG);
    await page.setInputFiles('#attach-live-file', { name: 'results.json', mimeType: 'application/json', buffer: R1B });
    await page.waitForSelector('#dlg[open] #live-results-privacy');
    ok(/参加者が打った字/.test(await page.textContent('#live-results-privacy')) && /live-results\//.test(await page.textContent('#live-results-privacy')) && /Egatari ファイルには含めません/.test(await page.textContent('#live-results-privacy')) && /どこにもアップロードしません/.test(await page.textContent('#live-results-privacy')) && !(await page.$('#dlg #live-results-mismatch')) && !(await page.$('#dlg #live-results-session')),
      'editor: the first import shows the privacy notice (kept in live-results/, not in the Egatari file, not uploaded; no room warning when the room matches)');
    await clickDlg(page, '#dlg-ok');
    await waitIdle();
    const P1 = `${RD}/live-r-7k2q6xw4-2026-10-30.json`;
    ok((await fread(P1)) === R1B.toString('utf8') && (await fread(CFG)) === cfgBefore && (await fread('attachments/live-r-7k2q6xw4-2026-10-30.json')) === null,
      'editor: the results are written to live-results/; egatari.json is unchanged and nothing is attached');
    ok(!/gitignore/.test(await toastText()), 'editor: no .gitignore notice when the working folder has no .gitignore');
    const row = `#live-results-list [data-live-result="${P1}"]`;
    ok(!!(await page.$('#live-results-section h4')) && (await page.textContent('#live-results-section h4')) === 'ライブの結果' && /Egatari ファイルには含まれません/.test(await page.textContent('#live-results-section')), 'editor: the panel lists results in their own section 「ライブの結果」 with a note that they are not part of the Egatari file');
    ok((await page.textContent(`${row} .attach-badge`)) === '参加者の回答' && !(await page.$(`#attach-list [data-attach="${P1}"]`)), 'editor: the row is marked 「参加者の回答」, and it is not in the attachments list');
    const lines = await page.$$eval(`${row} .attach-live div`, (xs) => xs.map((x) => x.textContent));
    ok(lines.length === 2 && lines[0] === '質問 2 件' && lines[1] === `投票 p1「${XSS}」 — <b id="xss-b">A</b>: 0 · B: 2 · C: 1`, 'editor: the summary shows the number of questions and the tally per poll: ' + JSON.stringify(lines));
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'editor-live-results.png') });
    ok(await page.evaluate(() => window.__xss === undefined && !document.querySelector('#live-results-section img, #xss-b')), 'editor: the participant strings render as text (no element, no script run)');
    // 部屋が違う結果（知らせは一度だけなので、出るのは部屋の知らせ）。.gitignore（live-results/ なし）があれば知らせる
    await page.evaluate(async () => { const w = await (await window.__fd.getFileHandle('.gitignore', { create: true })).createWritable(); await w.write('.cache/\ncomments.json\n'); await w.close(); });
    await page.setInputFiles('#attach-live-file', { name: 'other.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ ...R0, room: 'r-bbbbbbbb' })) });
    await page.waitForSelector('#dlg[open] #live-results-mismatch');
    ok(/r-bbbbbbbb/.test(await page.textContent('#live-results-mismatch')) && /r-7k2q6xw4/.test(await page.textContent('#live-results-mismatch')) && !(await page.$('#dlg #live-results-privacy')), 'editor: a room mismatch shows a warning (and still allows the import); the privacy notice is not repeated');
    await clickDlg(page, '#dlg-ok');
    await waitIdle();
    const P2 = `${RD}/live-r-bbbbbbbb-2026-10-30.json`;
    ok(!!(await page.$(`#live-results-list [data-live-result="${P2}"] .attach-live`)) && (await fread(P2)) !== null, 'editor: the mismatched results are imported after the warning');
    ok(/\.gitignore に live-results\/ がありません/.test(await toastText()) && (await fread('.gitignore')) === '.cache/\ncomments.json\n', 'editor: a .gitignore without live-results/ gets a notice; the .gitignore is not edited');
    // 同じものをもう一度：知らせなしで（部屋が合う）、断る
    await page.setInputFiles('#attach-live-file', { name: 'results.json', mimeType: 'application/json', buffer: R1B });
    await page.waitForFunction(() => /もう取り込んであります/.test(document.getElementById('toast').textContent), null, { timeout: scaled(10000) });
    ok(!(await page.$('#dlg[open]')), 'editor: the privacy notice is shown only once; the same results again are refused');
    // 削除：live-results/ から
    await page.click(`[data-live-result-remove="${P2}"]`);
    await page.waitForSelector('#dlg[open] #live-results-remove-ask');
    await clickDlg(page, '#dlg-ok');
    await waitIdle();
    ok((await fread(P2)) === null && !(await page.$(`#live-results-list [data-live-result="${P2}"]`)) && (await fread(P1)) !== null, 'editor: deleting results removes them from live-results/');
    // 添付にある結果（前のバージョンで取り込んだもの）：印と「ファイルの外に移す」
    const PA = 'attachments/live-r-7k2q6xw4-2026-10-31.json';
    const RA = Buffer.from(JSON.stringify({ ...R1, window: { from: '2026-10-31T09:00:00Z', to: '2026-10-31T10:00:00Z' } }, null, 1));
    await page.evaluate(async ([b64, cfg]) => {
      const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const a = await window.__fd.getDirectoryHandle('attachments', { create: true });
      let w = await (await a.getFileHandle('live-r-7k2q6xw4-2026-10-31.json', { create: true })).createWritable(); await w.write(u); await w.close();
      w = await (await window.__fd.getFileHandle('egatari.json')).createWritable(); await w.write(cfg); await w.close();
    }, [RA.toString('base64'), JSON.stringify({ ...JSON.parse(cfgBefore), [KEY]: [{ path: PA, role: 'data', title: 'ライブの結果（r-7k2q6xw4、2026-10-31）' }] }, null, 2) + '\n']);
    // 板は開いたまま（情報のボタンは開いている板を描き直さない）：外から書いたので描き直す
    await page.evaluate(() => window.__APP_TEST.attachRefresh());
    await page.waitForSelector(`#attach-list [data-attach="${PA}"] [data-attach-live-note]`);
    ok(/前のバージョンで取り込んだもの/.test(await page.textContent(`[data-attach-live-note="${PA}"]`)) && !!(await page.$(`[data-attach-move-out="${PA}"]`)), 'editor: results under attachments/ are marked, with 「ファイルの外に移す」');
    // エクスポート：尋ねずに、結果を含めない（知らせに添える）
    await exportTo('#b-export-portable', 'export.ega.html');
    const ex = await readPortable(await waitFile('export.ega.html'));
    const sha1 = crypto.createHash('sha256').update(R1B).digest('hex'), shaA = crypto.createHash('sha256').update(RA).digest('hex');
    const exText = await outRead('export.ega.html');
    ok(!(await page.$('#dlg[open]')) && !(ex.index[KEY] || []).length && !Object.keys(ex.files).some((p) => p.startsWith('attachments/') || p.startsWith(RD + '/')) && !exText.includes(sha1) && !exText.includes(shaA) && !exText.includes('window.__xss'),
      'editor: exporting an Egatari file asks nothing and carries no results (neither live-results/ nor the old attachment)');
    ok(/参加者の記録なので含めませんでした/.test(await toastText()), 'editor: the export notice says the results in the attachments were left out');
    // ファイルの外に移す
    await page.click(`[data-attach-move-out="${PA}"]`);
    await waitIdle();
    const movedTo = `${RD}/live-r-7k2q6xw4-2026-10-31.json`;
    ok((await fread(PA)) === null && (await fread(movedTo)) === RA.toString('utf8') && !(JSON.parse(await fread(CFG))[KEY] || []).some((e) => e.path === PA) && !!(await page.$(`#live-results-list [data-live-result="${movedTo}"]`)), 'editor: 「ファイルの外に移す」 moves them to live-results/ and drops the attachment record');
    // 再生専用：入らない
    await exportTo('#b-export-play', 'after.play.ega.html');
    const play = await waitFile('after.play.ega.html');
    ok(!(await page.$('#dlg[open]')) && !play.includes(sha1) && !play.includes(R1B.toString('base64').slice(0, 40)) && !play.includes('window.__xss') && !play.includes(`id="${FORMAT.INDEX_ID}"`), 'editor: the play-only export carries no results (and asks nothing)');
    ok(play === playBeforeApp, 'editor: the play-only export is byte-identical to the one before the import');
    // 1 ファイル（メモリの作業場所）：表示だけで、作業場所に書かない
    await page.evaluate((b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return window.__APP_TEST.openFile({ bytes: u, name: 'lesson' + '.ega.html' }); }, exText ? Buffer.from(exText).toString('base64') : '');
    await page.waitForFunction(() => window.__APP_TEST.state().kind === 'memory' && window.__APP_TEST.state().loads > 0, null, { timeout: scaled(30000) });
    await page.evaluate(() => document.getElementById('b-info').click());
    await page.waitForSelector('#attach-list');
    await page.setInputFiles('#attach-live-file', { name: 'results.json', mimeType: 'application/json', buffer: R1B });
    await page.waitForSelector('#dlg[open] #live-results-session');
    ok(/ファイルには保存しません/.test(await page.textContent('#live-results-session')) && /もう一度ダウンロードできます/.test(await page.textContent('#live-results-session')), 'editor (single file): the import notice says the results are only shown and not saved in the file');
    await clickDlg(page, '#dlg-ok');
    await page.waitForSelector(`#live-results-list [data-live-result="${P1}"]`);
    const memFiles = await page.evaluate(() => Object.keys(window.__APP_TEST.files() || {}));
    ok(!memFiles.some((p) => p.startsWith(RD + '/')) && /閉じるまで表示するだけ/.test(await page.textContent('#live-results-section')), 'editor (single file): shown in the panel, not written into the in-memory folder');
    // 前のバージョンの 1 ファイル（添付に結果を持つ）：台本だけ直しても段 A では保存せず、組み直して結果を外す（拡張 live §3）
    {
      const p0 = await readPortable(exText);
      const files = new Map(Object.entries(p0.files));
      const PO = 'attachments/live-r-7k2q6xw4-2026-10-29.json';
      const RO = Buffer.from(JSON.stringify({ ...R1, window: { from: '2026-10-29T09:00:00Z', to: '2026-10-29T10:00:00Z' } }, null, 1));
      files.set(PO, new Uint8Array(RO));
      files.set(CFG, enc.encode(JSON.stringify({ ...JSON.parse(new TextDecoder().decode(files.get(CFG))), [KEY]: [{ path: PO, role: 'data', title: 'ライブの結果' }] }, null, 2) + '\n'));
      const older = await tierA(exText, files, {});
      ok(older.ok && (await readPortable(older.html)).files[PO], 'setup: an older single file that carries results as an attachment' + (older.ok ? '' : ` [${older.code}] ${older.reason}`));
      const seg = parseNarration(new TextDecoder().decode(p0.files['narration.md']))[0] || null;
      const key = seg ? `${seg.slideKey}:${seg.stepKey}` : null;
      await page.evaluate((b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return window.__APP_TEST.openFile({ bytes: u, name: 'older.ega.html' }); }, Buffer.from(older.html).toString('base64'));
      await page.waitForFunction(() => window.__APP_TEST.state().kind === 'memory' && window.__APP_TEST.state().loads > 0, null, { timeout: scaled(30000) });
      await page.evaluate(async () => { window.__APP_TEST.saveHandle = await window.__testDir.getFileHandle('older-saved.ega.html', { create: true }); });
      const g = await page.evaluate((k) => window.__APP_TEST.api('GET', '/__dev/narration?key=' + encodeURIComponent(k)), key);
      const post = page.evaluate(([k, rev, turns]) => { const i = k.lastIndexOf(':'); return window.__APP_TEST.api('POST', '/__dev/narration', { slideKey: k.slice(0, i), stepKey: k.slice(i + 1), rev, turns }); }, [key, g && g.rev, ((g && g.turns) || []).map((t) => ({ role: t.role, text: t.text + '（直した）' }))]);
      if (await Promise.race([post.then(() => false), page.waitForSelector('#dlg[open] #rights-list', { timeout: scaled(8000) }).then(() => true, () => false)])) await clickDlg(page, '#dlg-ok');
      ok(key && g && g.turns && (await post)._status === 200, `setup: the script of ${key} is edited (a change that tier A could save)`);
      const sv = page.evaluate(() => window.__APP_TEST.save('save'));
      const why = await page.waitForSelector('#dlg[open] #tier-b-why', { timeout: scaled(60000) }).then(() => page.textContent('#tier-b-why'), () => null);
      ok(!!why && /ライブの結果/.test(why), 'editor: saving an older file with results attached rebuilds instead of tier A, and says why: ' + JSON.stringify(why));
      if (why) await clickDlg(page, '#dlg-rebuild');
      await sv;
      await page.waitForFunction(() => window.__APP_TEST.state().portable && !window.__APP_TEST.state().portable.dirty, null, { timeout: scaled(60000) });
      const savedText = await page.evaluate(async () => new TextDecoder().decode(new Uint8Array(await (await window.__APP_TEST.saveHandle.getFile()).arrayBuffer())));
      const sp = await readPortable(savedText);
      const shaO = crypto.createHash('sha256').update(RO).digest('hex');
      ok((await page.evaluate(() => window.__APP_TEST.state().portable.lastTier)) === 'B' && !sp.files[PO] && !(sp.index.attachments || []).some((e) => e.path === PO) && !savedText.includes(shaO) && !savedText.includes(RO.toString('base64').slice(0, 40)) && new TextDecoder().decode(sp.files['narration.md']).includes('（直した）'),
        'editor: the saved file keeps the script edit and carries no results (no blob, no record, no sha256)');
    }
    ok(errs.length === 0, 'editor: no console errors ' + JSON.stringify(errs.slice(0, 5)));
    ok(away.length === 0, `editor: no request outside its own origin (${away.slice(0, 3).join(', ')})`);
  } finally {
    await ctx.close();
    await browser.close();
    srv.close();
  }
}
console.log(fails ? `live results: ${fails} FAILED` : 'live results: all ok');
process.exit(fails ? 1 : 0);
