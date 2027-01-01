// Egatari ファイルを順につなぐ（handoff #132。tools/join.mjs・kit/core/join.mjs）の試験
//   node tools/test-join.mjs [作業用のフォルダ]
// A：試験用の小さな教材（スライドの id s-intro1・s-step22、音声 2 つ（inputHash が今の台本に合う）、印 {mark:pt} と要素の id="pt"、図 img/x.svg）
// B：A の写し（同じスライドの id・要素の id・図のパス、図の中身だけ違う、別の docId、href="#s-intro1" と href="#2" のリンク）
// C：examples/minimal（sumi で、sweep を 1.12.0 に固定）、C2：examples/minimal（今の sweep）
// 確かめること：つないだ 1 ファイルが読め、新しい docId・derivedFrom が 3 件の配列。B のスライドの id は付け直され、台本の見出し・音声の記録が
//   ついてくる。B の音声は古くならない（品質チェックに audioStale がない）。B の要素の id は付け直され、data-mark="pt" が残る。B の図は joined-2/ に移る。
//   B のリンクは付け直した id と、ずらした番号を指す。テーマの違いと sweep の版の違いを知らせる。品質チェックの error が 0。Studio のプレーヤーで再生できる。
//   断るもの：license の違い・再生専用・本文（article）・言語の違い・同じ docId
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeDeck } from './portable-fixtures.mjs';
import { join } from './join.mjs';
import { unpack } from './portable.mjs';
import { buildPortable } from '../kit/build.mjs';
import { readPortable, playOnly, inputHash } from '../kit/core/portable.mjs';
import { joinFolders, JoinError } from '../kit/core/join.mjs';
import { parseNarration } from '../kit/narration.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { answerCreator } from './edit-role-answer.mjs';
import { clickCommand, clickDlg } from './click-retry.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motion-join-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const CFG = FORMAT.CONFIG_FILE;
const rd = (f) => fs.readFileSync(f, 'utf8');
const editJson = (f, fn) => { const j = JSON.parse(rd(f)); fn(j); fs.writeFileSync(f, JSON.stringify(j, null, 2) + '\n'); };
const pack = async (dir, name) => { const r = await buildPortable(path.join(dir, 'deck.html'), {}); const f = path.join(work, name + FORMAT.FILE_EXT); fs.writeFileSync(f, r.html); return f; };

// ---------------------------------------------------------------- 材料
const A = makeDeck(path.join(work, 'A'));
fs.mkdirSync(path.join(A, 'img'));
fs.writeFileSync(path.join(A, 'img', 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#36c"/></svg>');
fs.writeFileSync(path.join(A, 'deck.html'), rd(path.join(A, 'deck.html')).replace('<p data-step="1">次の段階</p>', '<p data-step="1"><span id="pt">次の段階</span> <img alt="図" src="img/x.svg" width="40"></p>'));
fs.writeFileSync(path.join(A, 'narration.md'), rd(path.join(A, 'narration.md')).replace('[1] 次の段階です。', '[1] {mark:pt}次の段階です。'));
// 音声の inputHash を今の台本に合わせる（古くない音声）
const fresh = async (dir) => {
  const segs = parseNarration(rd(path.join(dir, 'narration.md')));
  const byKey = new Map(segs.map((s) => [`${s.slideKey}:${s.stepKey}`, s]));
  const f = path.join(dir, 'audio', 'manifest.json'), m = JSON.parse(rd(f));
  for (const [k, e] of Object.entries(m.segments)) e.inputHash = await inputHash(byKey.get(k));
  fs.writeFileSync(f, JSON.stringify(m, null, 1));
};
await fresh(A);
const B = path.join(work, 'B');
fs.cpSync(A, B, { recursive: true });
fs.writeFileSync(path.join(B, 'img', 'x.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><rect width="10" height="10" fill="#c33"/></svg>');
fs.writeFileSync(path.join(B, 'deck.html'), rd(path.join(B, 'deck.html')).replace('<h2>一歩ずつ</h2>', '<h2>一歩ずつ</h2><p><a href="#s-intro1">はじめへ</a> <a href="#2">2 枚目へ</a></p>'));
editJson(path.join(B, CFG), (j) => { j.docId = '7d1e2f30-4a5b-4c6d-8e9f-001122334455'; j.metadata.copyright = '© 2026 Second Author'; j.metadata.creators = ['Second Author']; });
const C = path.join(work, 'C');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), C, { recursive: true, filter: (f) => !/[\\/]out$/.test(f) });
fs.writeFileSync(path.join(C, 'deck.html'), rd(path.join(C, 'deck.html')).replace('data-theme="default"', 'data-theme="sumi"'));
fs.writeFileSync(path.join(C, CFG), JSON.stringify({ docId: '9a8b7c6d-5e4f-4a3b-8c2d-1e0f00112233', metadata: { license: 'CC-BY-4.0', copyright: '© 2026 Test Author' }, components: { sweep: '1.12.0' } }, null, 2) + '\n');
// C2：examples/minimal（default、sweep は今の版）。C と同じライブラリの違う版
const C2 = path.join(work, 'C2');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), C2, { recursive: true, filter: (f) => !/[\\/]out$/.test(f) });
fs.writeFileSync(path.join(C2, CFG), JSON.stringify({ docId: '0f1e2d3c-4b5a-4968-8776-655443322110', metadata: { license: 'CC-BY-4.0', copyright: '© 2026 Test Author' } }, null, 2) + '\n');
const fa = await pack(A, 'a'), fb = await pack(B, 'b'), fc = await pack(C, 'c'), fc2 = await pack(C2, 'c2');
const ixOf = async (f) => (await readPortable(new Uint8Array(fs.readFileSync(f)))).index;
const [ia, ib, ic, ic2] = [await ixOf(fa), await ixOf(fb), await ixOf(fc), await ixOf(fc2)];
ok(ia.docId !== ib.docId && ib.docId !== ic.docId, 'three different documents');

// ---------------------------------------------------------------- つなぐ
const out = path.join(work, 'abc' + FORMAT.FILE_EXT);
const r = await join([fa, fb, fc, fc2], { out });
const J = await readPortable(new Uint8Array(fs.readFileSync(out)));
ok(J.index.docId !== ia.docId && J.index.docId === r.docId, `a new docId (${J.index.docId})`);
const df = J.index.metadata.derivedFrom;
ok(Array.isArray(df) && df.length === 4 && df.map((x) => x.docId).join() === [ia.docId, ib.docId, ic.docId, ic2.docId].join() && df.every((x, i) => x.sourceSha256 === [ia, ib, ic, ic2][i].sourceSha256), 'derivedFrom lists the four sources in order');
ok(J.index.metadata.license === 'CC-BY-4.0' && J.index.metadata.copyright === '© 2026 Test Author; © 2026 Second Author', `rights: one license, copyrights in order without repeats (${J.index.metadata.copyright})`);
ok(r.warnings.some((w) => /theme sumi was changed to default/.test(w)), 'the theme difference is reported');
ok(r.warnings.some((w) => /c\.ega\.html: part sweep 1\.12\.0 was moved to 1\.13\.1/.test(w)), `the parts version difference is reported (${r.warnings.filter((w) => /sweep/.test(w))})`);
const U = path.join(work, 'joined');
await unpack(out, U);
const deck = rd(path.join(U, 'deck.html')), narr = rd(path.join(U, 'narration.md'));
const ids = [...deck.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
ok(ids.length === 2 + 2 + 6 + 6 && new Set(ids).size === ids.length, `16 slides with unique ids (${ids.join(' ')})`);
ok(ids[0] === 's-intro1' && ids[1] === 's-step22' && ids[2] !== 's-intro1' && ids[3] !== 's-step22', 'the first file keeps its ids; the second file\'s colliding ids are reassigned');
const heads = [...narr.matchAll(/^## .*\{#([^}]+)\}/gm)].map((m) => m[1]);
ok(ids.slice(0, 4).every((id) => heads.includes(id)), 'the script headings follow the reassigned ids');
const man = JSON.parse(rd(path.join(U, 'audio', 'manifest.json'))).segments;
ok(man[`${ids[2]}:0`] && man[`${ids[3]}:0`] && man['s-intro1:0'], 'the audio records follow the reassigned ids');
ok(/id="pt-2" data-mark="pt"/.test(deck) && (deck.match(/\{mark:pt\}|id="pt"/g) || []).length >= 1, 'the second file\'s element id is reassigned and keeps its mark name (data-mark)');
ok((narr.match(/\{mark:pt\}/g) || []).length === 2, 'the script keeps {mark:pt} in both files (audio input hash unchanged)');
ok(/src="joined-2\/img\/x\.svg"/.test(deck) && fs.existsSync(path.join(U, 'joined-2', 'img', 'x.svg')) && /#c33/.test(rd(path.join(U, 'joined-2', 'img', 'x.svg'))) && /#36c/.test(rd(path.join(U, 'img', 'x.svg'))), 'a different file at the same path moves to joined-2/ and the slide points to it');
ok(deck.includes(`href="#${ids[2]}"`) && deck.includes('href="#4"'), 'links: #s-intro1 → the reassigned id, #2 → #4 (shifted by the first file\'s 2 slides)');
// 品質チェック：error 0、B の音声は古くない
const ck = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'check.mjs'), path.join(U, 'deck.html'), '--json'], { encoding: 'utf8', maxBuffer: 64 << 20 });
const res = JSON.parse(ck.stdout).results;
ok(!res.some((x) => x.sev === 'error'), `quality check: no errors (${res.filter((x) => x.sev === 'error').map((x) => x.code)})`);
ok(!res.some((x) => x.code === 'audioStale'), `the joined audio is not stale (${res.filter((x) => x.code === 'audioStale').map((x) => x.data && x.data.k)})`);
// 再生
const b = await launch();
try {
  const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errs = [];
  p.on('pageerror', (e) => errs.push(e.message));
  await p.goto(fileUrl(out));
  await p.waitForFunction(() => window.DECK && DECK.ready);
  const n = await p.evaluate(() => DECK.slides.length);
  const comp = await p.evaluate(() => (DECK.componentErrors || []).length);
  // 付け直した要素の印：B の段階 1 で {mark:pt} が描ける
  const mk = await p.evaluate((id) => { const i = DECK.slides.findIndex((s) => s._key === id); DECK.seek(i, 1, Infinity); return !!DECK.slides[i].querySelector('svg.marks path'); }, ids[3]);
  ok(n === 16 && comp === 0 && errs.length === 0, `plays in Studio's player (${n} slides, ${comp} part reports, errors ${JSON.stringify(errs)})`);
  ok(mk, 'the mark {mark:pt} draws on the second file\'s slide (found by data-mark)');
} finally { await b.close(); }

// ---------------------------------------------------------------- 入れる場所（作者 2026-12-01）：先頭・1 枚目の後ろ
const X = path.join(work, 'X'); fs.cpSync(A, X, { recursive: true });
editJson(path.join(X, CFG), (j) => { j.docId = '3a4b5c6d-7e8f-4901-a2b3-c4d5e6f70812'; });
fs.writeFileSync(path.join(X, 'deck.html'), rd(path.join(X, 'deck.html')).replace('<p class="sub">試験用</p>', '<p class="sub">試験用 <a id="lnk" href="#2">2 枚目へ</a></p>'));
const fx = await pack(X, 'x'), ix = await ixOf(fx);
for (const [at, want, xLink, bLink] of [[0, 'b b x x', '#4', '#2'], [1, 'x b b x', '#4', '#3']]) {
  const o = path.join(work, `at${at}` + FORMAT.FILE_EXT);
  const rr = await join([fx, fb], { out: o, at });
  const UU = path.join(work, `at${at}`);
  await unpack(o, UU);
  const dk = rd(path.join(UU, 'deck.html')), nr = rd(path.join(UU, 'narration.md'));
  const sl = [...dk.matchAll(/<section\b[^>]*\bid="([^"]+)"[\s\S]*?<\/section>/g)];
  const who = sl.map((m) => (/2 枚目へ/.test(m[0]) && /id="lnk"/.test(m[0]) ? 'x' : /はじめへ/.test(m[0]) || (m[1] !== 's-intro1' && m[1] !== 's-step22') ? 'b' : 'x')).join(' ');
  ok(who === want, `at ${at}: slide order ${who} (want ${want})`);
  const J2 = await readPortable(new Uint8Array(fs.readFileSync(o)));
  const order = at === 0 ? [ib.docId, ix.docId] : [ix.docId, ib.docId];
  ok(J2.index.metadata.derivedFrom.map((x) => x.docId).join() === order.join(), `at ${at}: derivedFrom in the order the material first appears`);
  ok(J2.index.metadata.title === ix.metadata.title && /data-theme="default"/.test(dk), `at ${at}: title and theme stay the open lesson's`);
  ok(new RegExp(`id="lnk" href="${xLink}"`).test(dk), `at ${at}: the open lesson's #2 link points to ${xLink}`);
  ok(dk.includes(`href="${bLink}">2 枚目へ`), `at ${at}: the joined file's #2 link points to ${bLink}`);
  const hk = [...nr.matchAll(/^## .*\{#([^}]+)\}/gm)].map((m) => m[1]);
  ok(hk.join() === sl.map((m) => m[1]).join(), `at ${at}: the script sections follow the slide order`);
  ok(rr.docId === J2.index.docId, `at ${at}: new docId`);
}

// ---------------------------------------------------------------- 断るもの
const refuse = async (label, files, code) => {
  try { await join(files, { out: path.join(work, 'refused' + FORMAT.FILE_EXT) }); ok(false, `${label}: refused`); } catch (e) { ok(e instanceof JoinError && e.code === code, `${label}: refused (${e.code}: ${e.message})`); }
};
const D = path.join(work, 'D'); fs.cpSync(A, D, { recursive: true });
editJson(path.join(D, CFG), (j) => { j.docId = '1b2c3d4e-5f60-4718-8293-a4b5c6d7e8f9'; j.metadata.license = 'CC-BY-SA-4.0'; });
await refuse('a different license', [fa, await pack(D, 'd')], 'license');
const E = path.join(work, 'E'); fs.cpSync(A, E, { recursive: true });
editJson(path.join(E, CFG), (j) => { j.docId = '2c3d4e5f-6071-4829-93a4-b5c6d7e8f901'; });
fs.writeFileSync(path.join(E, 'deck.html'), rd(path.join(E, 'deck.html')).replace('<html lang="ja"', '<html lang="en"'));
await refuse('a different language', [fa, await pack(E, 'e')], 'lang');
await refuse('the same document twice', [fa, fa], 'same-doc');
const po = path.join(work, 'po' + FORMAT.FILE_EXT); fs.writeFileSync(po, playOnly(rd(fa)));
await refuse('a play-only file', [fa, po], 'no-source');
// 本文（article）：核に、本文を持つ索引を渡す
try {
  await joinFolders([{ name: 'a', files: { 'deck.html': fs.readFileSync(path.join(A, 'deck.html')) }, index: ia }, { name: 'book', files: { 'deck.html': fs.readFileSync(path.join(A, 'deck.html')), 'article.md': new Uint8Array([35]) }, index: { ...ib, article: { path: 'article.md' } } }]);
  ok(false, 'a file with a book: refused');
} catch (e) { ok(e instanceof JoinError && e.code === 'article', `a file with a book: refused (${e.code})`); }

// ---------------------------------------------------------------- 名前の付いた話者（編集アプリの分。核の試験は tools/test-speakers-join.mjs）
function speakerDeck(name, docId, decl, turn) {
  const d = path.join(work, name);
  fs.cpSync(A, d, { recursive: true });
  fs.rmSync(path.join(d, 'audio'), { recursive: true, force: true });
  editJson(path.join(d, CFG), (j) => { j.docId = docId; });
  fs.writeFileSync(path.join(d, 'narration.md'), decl + rd(path.join(d, 'narration.md')).replace(/^\[0\][^\n]*$/m, '[0] ' + turn));
  return d;
}

// ---------------------------------------------------------------- 編集アプリ：ファイル ▸ 別の Egatari ファイルを後ろにつなぐ…
{
  const DIST = path.join(work, 'dist');
  execFileSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', DIST, '--no-examples'], { stdio: 'ignore' });
  const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
  const srv = http.createServer((req, res) => {
    const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    const file = path.join(DIST, p.endsWith('/') ? p + 'index.html' : p);
    if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const browser = answerCreator(await launch());
  const errs = [];
  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'ja-JP' });
    let page = await ctx.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForSelector('#drop');
    const b64 = (f) => fs.readFileSync(f).toString('base64');
    const open = (f) => page.evaluate(([b, name]) => { const s = atob(b), u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return window.__APP_TEST.openFile({ bytes: u, name }); }, [b64(f), path.basename(f)]);
    const pick = (fs_) => page.evaluate((list) => { window.__APP_TEST.joinPicker = async () => list.map(([b, name]) => new File([Uint8Array.from(atob(b), (c) => c.charCodeAt(0))], name)); }, fs_.map((f) => [b64(f), path.basename(f)]));
    ok(await open(fa), 'editor: a.ega.html opens');
    await page.waitForFunction(() => window.__APP_TEST.state().portable && !window.__APP_TEST.state().building, null, { timeout: scaled(60000) });
    // 断る：再生専用のファイル
    await pick([po]);
    await clickCommand(page, '#b-join');
    await clickDlg(page, '#dlg-pick');
    const code = await page.waitForSelector('#join-refuse', { timeout: scaled(60000) }).then((h) => h.getAttribute('data-code'));
    const why = await page.textContent('#join-refuse');
    ok(code === 'no-source' && /再生専用/.test(why), `editor: a play-only file is refused with a reason (${code}: ${why})`);
    await clickDlg(page, '#dlg-ok');
    // 同じ名前で役の違う話者：新しい名前を聞く
    await pick([await pack(speakerDeck('S3', '5f60718a-93a4-45c6-97e8-f90112233445', '@speaker sato novice 佐藤\n\n', '佐藤: 質問です。'), 's3')]);
    ok(await open(await pack(speakerDeck('S4', '60718a93-a4b5-46d7-88f9-011223344556', '@speaker sato expert 佐藤\n\n', '佐藤: 説明です。'), 's4')), 'editor: a file with a named speaker opens');
    await page.waitForFunction(() => !window.__APP_TEST.state().building, null, { timeout: scaled(60000) });
    await clickCommand(page, '#b-join');
    await clickDlg(page, '#dlg-pick');
    await page.waitForSelector('#join-speaker', { timeout: scaled(60000) });
    ok(/「佐藤」（質問する人）.*（説明する人）/.test(await page.textContent('#join-speaker-lead')), 'editor: a speaker with the same name and another role: asks for a new name');
    await page.fill('#join-speaker', 'Expert');
    await clickDlg(page, '#dlg-ok');
    await page.waitForSelector('#join-speaker-why', { timeout: scaled(20000) });
    await page.fill('#join-speaker', '佐藤（学生）');
    await clickDlg(page, '#dlg-ok');
    await page.waitForFunction(() => { const s = window.__APP_TEST.state(); return s.portable && Array.isArray(s.portable.derivedFrom) && !s.building; }, null, { timeout: scaled(60000) });
    const sn = Buffer.from((await page.evaluate(() => window.__APP_TEST.files()))['narration.md'], 'base64').toString('utf8');
    ok(sn.startsWith('@speaker sato expert 佐藤\n@speaker sato-2 novice 佐藤（学生）\n') && sn.includes('佐藤（学生）: 質問です。') && sn.includes('佐藤: 説明です。'), 'editor: joined with the new name in the declaration and the turns');
    page = await ctx.newPage(); page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForSelector('#drop');
    ok(await open(fa), 'editor: a.ega.html opens again');
    await page.waitForFunction(() => window.__APP_TEST.state().portable && !window.__APP_TEST.state().building, null, { timeout: scaled(60000) });
    // つなぐ：b と c
    const before = (await page.evaluate(() => window.__APP_TEST.state())).portable.docId;
    await pick([fb, fc]);
    await clickCommand(page, '#b-join');
    ok(await page.isChecked('#join-at-end') && !!(await page.$('#join-at-start')) && /PDF の結合/.test(await page.textContent('#join-lead')), 'editor: the join board offers where to put the files (end by default, start) and says it joins like merging PDFs');
    await clickDlg(page, '#dlg-pick');
    await page.waitForSelector('#join-notes', { timeout: scaled(90000) });
    const notes = await page.$$eval('#join-notes li', (li) => li.map((x) => [x.getAttribute('data-code'), x.textContent]));
    ok(notes.some(([c, t]) => c === 'theme' && /sumi/.test(t) && /default/.test(t)), `editor: the theme difference is shown in Japanese (${JSON.stringify(notes)})`);
    await clickDlg(page, '#dlg-ok');
    await page.waitForFunction(() => !window.__APP_TEST.state().building, null, { timeout: scaled(60000) });
    const st = (await page.evaluate(() => window.__APP_TEST.state())).portable;
    ok(st.docId !== before && Array.isArray(st.derivedFrom) && st.derivedFrom.length === 3 && st.derivedFrom[0].docId === ia.docId, `editor: the joined lesson has a new docId and derivedFrom of 3 (${st.docId})`);
    ok(st.dirty === true, 'editor: the joined lesson is not saved yet (unsaved changes)');
    const files = await page.evaluate(() => window.__APP_TEST.files());
    const dk = Buffer.from(files['deck.html'], 'base64').toString('utf8');
    ok((dk.match(/<section\b[^>]*\bclass="[^"]*\bslide\b/g) || []).length === 10, 'editor: 10 slides (2 + 2 + 6)');
    // つないだ（保存していない）教材から別のファイルを開く：「変更を破棄」で開ける（つなぐ知らせの窓を閉じた close の知らせが遅れて届き、
    // 次の確かめの窓を「キャンセル」で終わらせて押しても閉じなくなっていた。app/main.js の ask）
    {
      await page.waitForFunction(() => { const s = window.__APP_TEST.state(); return !s.building && s.loads > 0 && s.frameLoaded === s.loads; }, null, { timeout: scaled(60000) });
      const reopened = open(fa);
      await page.waitForSelector('#dlg-discard', { timeout: scaled(60000) });
      await page.click('#dlg-discard');
      const res = await Promise.race([reopened, new Promise((r) => setTimeout(() => r('pending'), scaled(30000)))]);
      const st3 = await page.evaluate(() => ({ open: !!document.querySelector('dialog[open]'), doc: window.__APP_TEST.state().portable && window.__APP_TEST.state().portable.docId }));
      ok(res === true && !st3.open && st3.doc === ia.docId, `editor: after joining, Discard opens another file (${res}, ${JSON.stringify(st3)})`);
    }
    // 先頭に入れる：b を a の前に（新しいページで a を開き直す）
    await ctx.close();
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'ja-JP' });
    page = await ctx2.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForSelector('#drop');
    ok(await open(fa), 'editor: a.ega.html opens again in a new page');
    await page.waitForFunction((d) => { const s = window.__APP_TEST.state(); return s.portable && s.portable.docId === d && !s.building; }, ia.docId, { timeout: scaled(60000) });
    await pick([fb]);
    await clickCommand(page, '#b-join');
    await page.check('#join-at-start');
    await clickDlg(page, '#dlg-pick');
    await page.waitForFunction((d) => { const s = window.__APP_TEST.state(); return s.portable && s.portable.docId !== d && !s.building; }, (await page.evaluate(() => window.__APP_TEST.state())).portable.docId, { timeout: scaled(90000) });
    const st2 = (await page.evaluate(() => window.__APP_TEST.state())).portable;
    const dk2 = Buffer.from((await page.evaluate(() => window.__APP_TEST.files()))['deck.html'], 'base64').toString('utf8');
    const first = (dk2.match(/<section\b[^>]*\bid="([^"]+)"/) || [])[1];
    ok(st2.derivedFrom.map((x) => x.docId).join() === [ib.docId, ia.docId].join() && first !== 's-intro1' && /はじめへ/.test(dk2.slice(0, dk2.indexOf('s-intro1'))), `editor: at the start, b's slides come first and derivedFrom starts with b (${first})`);
    await ctx2.close();
    // 今のスライドの後ろ：開いたばかりの a は 1 枚目にいる → a1、b、b、a2
    const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 860 }, locale: 'ja-JP' });
    page = await ctx3.newPage();
    page.on('pageerror', (e) => errs.push(e.message));
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.waitForSelector('#drop');
    ok(await open(fa), 'editor: a.ega.html opens in a third page');
    await page.waitForFunction((d) => { const s = window.__APP_TEST.state(); return s.portable && s.portable.docId === d && !s.building && s.pos && s.pos.i === 0; }, ia.docId, { timeout: scaled(60000) });
    await pick([fb]);
    await clickCommand(page, '#b-join');
    const afterLabel = await page.textContent('label:has(#join-at-after)');
    await page.check('#join-at-after');
    await clickDlg(page, '#dlg-pick');
    await page.waitForFunction((d) => { const s = window.__APP_TEST.state(); return s.portable && s.portable.docId !== d && !s.building; }, ia.docId, { timeout: scaled(90000) });
    const dk3 = Buffer.from((await page.evaluate(() => window.__APP_TEST.files()))['deck.html'], 'base64').toString('utf8');
    const ids3 = [...dk3.matchAll(/<section\b[^>]*\bid="([^"]+)"/g)].map((m) => m[1]);
    ok(/1 枚目/.test(afterLabel) && ids3.length === 4 && ids3[0] === 's-intro1' && ids3[3] === 's-step22' && !['s-intro1', 's-step22'].includes(ids3[1]), `editor: after the current slide (${afterLabel.trim()}): a1, b, b, a2 (${ids3.join(' ')})`);
    await ctx3.close();
  } finally { await browser.close(); srv.close(); }
  ok(errs.length === 0, `editor: no page errors (${errs.join(' / ')})`);
}

console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
