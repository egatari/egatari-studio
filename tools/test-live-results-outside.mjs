// test-all: unit
// ライブの結果（参加者の記録。拡張 live §3）は Egatari ファイルにも派生にも入らないこと（Node だけ。ブラウザの試験は tools/test-live-results.mjs）
//   node tools/test-live-results-outside.mjs
// 1. 作業フォルダの live-results/ の結果：エクスポートした Egatari ファイル・再生専用のどこにも跡がない（目立つ質問の字・中身の sha256・base64 を探す）。
//    スライドが live-results/ のファイルを参照しても読まない（知らせる）
// 2. attachments/ にある結果（前のバージョンで取り込んだもの）：いつも外して知らせる（stats.liveResultsLeftOut）。withoutLiveResults: false でも、
//    --without-live-results（受け付けるだけ）でも同じ
// 3. コマンドの attach：live-results/ に置き、egatari.json を変えない。同じものは断る。.gitignore があって live-results/ がなければ知らせる
// 4. 前のバージョンのファイル（添付に結果がある）の展開と、編集アプリの「フォルダに書き出す」の中身：live-results/ に書き、添付の一覧から落とす
// 5. relocateResults・gitignoreCovers
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildPortable } from '../kit/build.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { readPortable } from '../kit/core/portable.mjs';
import { tierA } from '../kit/core/tier-a.mjs';
import { relocateResults, gitignoreCovers, isLiveResults } from '../kit/core/live-results.mjs';
import { unpack, importLiveResults } from './portable.mjs';
import { workspaceFromPortable, folderFiles } from '../app/portable-ws.js';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-live-outside-'));
let fails = 0;
const ok = (c, m) => { console.log((c ? '  ok   ' : '  FAIL ') + m); if (!c) fails++; };
const CFG = FORMAT.CONFIG_FILE, KEY = FORMAT.ATTACH_KEY, RDIR = FORMAT.LIVE_RESULTS_DIR;
const enc = new TextEncoder(), dec = new TextDecoder();
const FIX = JSON.parse(fs.readFileSync(path.join(ROOT, ...FORMAT.LIVE_VENDOR_DIR.split('/'), 'fixtures', 'http', 'results.json'), 'utf8'));
// 目立つ質問の字（出力のどこかにあれば漏れ）
const MARK = 'QZX-distinctive-question-4b7e';
const R = JSON.parse(JSON.stringify(FIX));
R.responses[0].text = MARK + ' なぜ勾配が消えるのですか';
const RB = Buffer.from(JSON.stringify(R, null, 1));
const SHA = crypto.createHash('sha256').update(RB).digest('hex');
const B64 = RB.toString('base64').slice(0, 40);
// 出力に跡がないか（字・sha256・base64・JSON の字としての escape も）
const clean = (html) => !html.includes(MARK) && !html.includes(JSON.stringify(MARK).slice(1, -1)) && !html.includes(SHA) && !html.includes(B64);
const portableCli = (...a) => spawnSync(process.execPath, [path.join(ROOT, 'tools', 'portable.mjs'), ...a], { encoding: 'utf8' });
const newDeck = (name) => {
  const d = path.join(work, name);
  fs.cpSync(path.join(ROOT, 'examples', 'minimal'), d, { recursive: true });
  return d;
};
ok(isLiveResults(RB), 'the test results are live results');

// ---------------------------------------------------------------- 1. live-results/
console.log('live-results/');
{
  const d = newDeck('outside');
  fs.mkdirSync(path.join(d, RDIR));
  fs.writeFileSync(path.join(d, RDIR, 'live-r-7k2q6xw4-2026-10-30.json'), RB);
  const r = await buildPortable(path.join(d, 'deck.html'), {});
  ok(clean(r.html), '(a) the exported Egatari file has no trace of the results in live-results/ (question text, sha256, base64)');
  const p = await readPortable(r.html);
  ok(!Object.keys(p.files).some((x) => x.toLowerCase().startsWith(RDIR + '/')) && !(p.index[KEY] || []).length && (r.stats.liveResultsLeftOut || []).length === 0, '(a) no file under live-results/ and no attachment in the file; nothing to report');
  const play = await buildPortable(path.join(d, 'deck.html'), { playOnly: true });
  ok(clean(play.html), '(a) the play-only file has no trace either');
  // スライドが live-results/ のファイルを参照しても読まない
  const deck = fs.readFileSync(path.join(d, 'deck.html'), 'utf8');
  fs.writeFileSync(path.join(d, RDIR, 'pic.png'), Buffer.from(MARK));
  fs.writeFileSync(path.join(d, 'deck.html'), deck.replace(/<\/h2>/, `</h2><img src="${RDIR}/pic.png" alt="">`));
  const r2 = await buildPortable(path.join(d, 'deck.html'), {});
  ok(clean(r2.html) && !r2.html.includes(Buffer.from(MARK).toString('base64')) && r2.warnings.some((w) => w.includes(`${RDIR}/pic.png`) && w.includes('ライブの結果')), '(a) a slide that refers to a file under live-results/ does not get it, with a notice: ' + (r2.warnings.find((w) => w.includes('ライブの結果')) || '(none)'));
  ok(!Object.keys((await readPortable(r2.html)).files).some((x) => x.startsWith(RDIR)), '(a) and the file carries no live-results/ path');
}

// ---------------------------------------------------------------- 2. attachments/ にある結果
console.log('attachments/');
{
  const d = newDeck('in-attachments');
  await buildPortable(path.join(d, 'deck.html'), {});   // docId
  fs.mkdirSync(path.join(d, 'attachments'));
  const P1 = 'attachments/live-r-7k2q6xw4-2026-10-30.json';
  fs.writeFileSync(path.join(d, ...P1.split('/')), RB);
  fs.writeFileSync(path.join(d, 'attachments', 'notes.txt'), 'notes\n');
  const conf = JSON.parse(fs.readFileSync(path.join(d, CFG), 'utf8'));
  conf[KEY] = [{ path: P1, role: 'data', title: 'ライブの結果（r-7k2q6xw4、2026-10-30）' }, { path: 'attachments/notes.txt', role: 'supplement', title: 'Notes' }];
  fs.writeFileSync(path.join(d, CFG), JSON.stringify(conf, null, 2) + '\n');
  const cfgBefore = fs.readFileSync(path.join(d, CFG), 'utf8');
  for (const [name, opts] of [['default', {}], ['withoutLiveResults: false', { withoutLiveResults: false }], ['withoutLiveResults: true', { withoutLiveResults: true }]]) {
    const r = await buildPortable(path.join(d, 'deck.html'), opts);
    const p = await readPortable(r.html);
    const w = r.warnings.find((x) => x.includes(`"${P1}" is live session results`));
    ok(clean(r.html) && !p.files[P1] && p.index[KEY].length === 1 && p.index[KEY][0].path === 'attachments/notes.txt' && !dec.decode(p.files[CFG]).includes(P1),
      `(b/c) ${name}: the results in attachments/ are left out (the other attachment stays; the file's ${CFG} does not list them)`);
    ok(!!w && /not put in an Egatari file \(live extension §3\); move it to live-results\//.test(w) && JSON.stringify(r.stats.liveResultsLeftOut) === JSON.stringify([P1]) && !('liveResults' in r.stats), `(b/c) ${name}: warned and reported in stats.liveResultsLeftOut`);
  }
  ok(fs.readFileSync(path.join(d, CFG), 'utf8') === cfgBefore && fs.existsSync(path.join(d, ...P1.split('/'))), '(b) the working folder is unchanged (the results stay where they are)');
  const out = path.join(work, 'cli.ega.html');
  const pk = portableCli('pack', d, '-o', out, '--without-live-results');
  ok(pk.status === 0 && /is live session results/.test(pk.stderr) && clean(fs.readFileSync(out, 'utf8')), '(c) CLI pack --without-live-results is accepted (no effect): left out with the warning' + (pk.status ? ': ' + pk.stderr : ''));
  const bo = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'build.mjs'), d, '--portable', '-o', path.join(work, 'build.ega.html')], { encoding: 'utf8' });
  ok(bo.status === 0 && clean(fs.readFileSync(path.join(work, 'build.ega.html'), 'utf8')) && !/this file contains live session results/.test(bo.stderr), '(c) node kit/build.mjs --portable: left out too');
}

// ---------------------------------------------------------------- 3. コマンドの attach
console.log('attach');
{
  const d = newDeck('attach');
  await buildPortable(path.join(d, 'deck.html'), {});
  const cfg0 = fs.readFileSync(path.join(d, CFG), 'utf8');
  const res = path.join(work, 'results.json');
  fs.writeFileSync(res, RB);
  const a = portableCli('attach', d, res);
  const P = `${RDIR}/live-r-7k2q6xw4-2026-10-30.json`;
  ok(a.status === 0 && fs.readFileSync(path.join(d, ...P.split('/'))).equals(RB) && fs.readFileSync(path.join(d, CFG), 'utf8') === cfg0 && !fs.existsSync(path.join(d, 'attachments')), `cli attach: puts the results in ${P}; ${CFG} unchanged; no attachments/` + (a.status ? ': ' + a.stderr : ''));
  ok(/participants typed/.test(a.stderr) && !/\.gitignore/.test(a.stderr + a.stdout), 'cli attach: the privacy line; no .gitignore notice without a .gitignore');
  const dup = portableCli('attach', d, res);
  ok(dup.status === 1 && /already in live-results\//.test(dup.stderr), 'cli attach: the same results again are refused');
  ok(clean((await buildPortable(path.join(d, 'deck.html'), {})).html), 'cli attach, then export: no trace');
  // .gitignore
  const other = path.join(work, 'other.json');
  fs.writeFileSync(other, JSON.stringify({ ...R, room: 'r-bbbbbbbb' }));
  fs.writeFileSync(path.join(d, '.gitignore'), '.cache/\ncomments.json\n');
  const g1 = await importLiveResults(d, other, { lang: 'en' });
  ok(g1.path === `${RDIR}/live-r-bbbbbbbb-2026-10-30.json` && g1.warnings.some((w) => /\.gitignore does not list live-results\//.test(w)), 'attach: a .gitignore without live-results/ gets a notice (en)');
  ok(fs.readFileSync(path.join(d, '.gitignore'), 'utf8') === '.cache/\ncomments.json\n', 'attach: the .gitignore is not edited');
  fs.writeFileSync(path.join(d, '.gitignore'), '.cache/\nlive-results/\n');
  const other2 = path.join(work, 'other2.json');
  fs.writeFileSync(other2, JSON.stringify({ ...R, room: 'r-cccccccc' }));
  const g2 = await importLiveResults(d, other2, { lang: 'ja' });
  ok(!g2.warnings.some((w) => /gitignore/.test(w)), 'attach: no notice when the .gitignore lists live-results/');
}

// ---------------------------------------------------------------- 4. 前のバージョンのファイル：展開・フォルダに書き出す
console.log('older file');
{
  const d = newDeck('older');
  const r0 = await buildPortable(path.join(d, 'deck.html'), {});
  // 前のバージョンのファイルを作る：段 A の保存で結果を添付に足す（段 A は中身を見ない。前のバージョンの書き出しと同じく添付に入る）
  const p0 = await readPortable(r0.html);
  const files = new Map(Object.entries(p0.files));
  const P1 = 'attachments/live-r-7k2q6xw4-2026-10-30.json';
  files.set(P1, new Uint8Array(RB));
  files.set(CFG, enc.encode(JSON.stringify({ ...JSON.parse(dec.decode(files.get(CFG))), [KEY]: [{ path: P1, role: 'data', title: 'ライブの結果（r-7k2q6xw4、2026-10-30）' }] }, null, 2) + '\n'));
  const a = await tierA(r0.html, files, {});
  ok(a.ok && (await readPortable(a.html)).files[P1], 'setup: a single file that carries results as an attachment (as an earlier version wrote it)' + (a.ok ? '' : ` [${a.code}] ${a.reason}`));
  if (a.ok) {
    const f = path.join(work, 'older.ega.html');
    fs.writeFileSync(f, a.html);
    const u = path.join(work, 'unpacked');
    const r = await unpack(f, u);
    const to = `${RDIR}/live-r-7k2q6xw4-2026-10-30.json`;
    const cfg = JSON.parse(fs.readFileSync(path.join(u, CFG), 'utf8'));
    ok(fs.existsSync(path.join(u, ...to.split('/'))) && fs.readFileSync(path.join(u, ...to.split('/'))).equals(RB) && !fs.existsSync(path.join(u, ...P1.split('/'))) && !(cfg[KEY] || []).some((e) => e.path === P1),
      `unpack: the results go to ${to}, not attachments/, and leave the attachments list of ${CFG}`);
    ok(r.warnings.some((w) => w.includes(`"${P1}" is live session results`) && w.includes(to)), 'unpack: with a notice');
    ok(clean((await buildPortable(path.join(u, 'deck.html'), {})).html), 'unpack, then export: no trace');
    // 編集アプリの「フォルダに書き出す」の中身
    const ws = workspaceFromPortable('older.ega.html', await readPortable(a.html));
    const ff = folderFiles(ws);
    const fcfg = JSON.parse(dec.decode(ff.get(CFG)));
    ok(ff.has(to) && !ff.has(P1) && !(fcfg[KEY] || []).some((e) => e.path === P1), 'editor “export to a folder”: the same (live-results/, not attachments/)');
  }
}

// ---------------------------------------------------------------- 5. 純ロジック
console.log('logic');
{
  const files = new Map([['attachments/a.json', new Uint8Array(RB)], ['attachments/b.json', enc.encode('{"a":1}')], [`${RDIR}/a.json`, enc.encode('x')]]);
  const cfg = JSON.stringify({ otherTool: { x: 1 }, [KEY]: [{ path: 'attachments/a.json', role: 'data' }, { path: 'attachments/b.json', role: 'data' }] }, null, 2) + '\n';
  const r = relocateResults(files, cfg);
  ok(r.moved.length === 1 && r.moved[0].to === `${RDIR}/a-2.json` && files.has(`${RDIR}/a-2.json`) && files.has('attachments/b.json') && !files.has('attachments/a.json'), 'relocateResults: moves only results, and does not overwrite a name already there');
  ok(JSON.parse(r.cfgText)[KEY].length === 1 && r.cfgText.includes('"otherTool": {\n    "x": 1\n  }'), 'relocateResults: drops only that attachment record (other members kept)');
  const yes = ['live-results/', 'live-results', '/live-results/', '**/live-results/', 'live-results/*', '# x\nlive-results/\n', '*'];
  const no = ['', '.cache/\ncomments.json', 'results/', 'live-results/\n!live-results/keep.json', '# live-results/'];
  ok(yes.every(gitignoreCovers) && !no.some(gitignoreCovers), 'gitignoreCovers: the usual ways of listing live-results/');
}

fs.rmSync(work, { recursive: true, force: true });
console.log(fails ? `live results outside the file: ${fails} FAILED` : 'live results outside the file: all ok');
process.exit(fails ? 1 : 0);
