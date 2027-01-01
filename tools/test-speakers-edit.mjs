// 台本の欄の話者（server/editor-ui.js の話者の選択と「話者…」の欄、app/devapi.js の /__dev/narration/speakers）の試験：編集アプリで 1 ファイルを開いて直す
//   node tools/test-speakers-edit.mjs [--shots <フォルダ>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { makeDeck } from './portable-fixtures.mjs';
import { buildPortable } from '../kit/build.mjs';
import { launch } from '../kit/browser.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { answerCreator } from './edit-role-answer.mjs';
import { clickDlg } from './click-retry.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const si = process.argv.indexOf('--shots'), SHOTS = si >= 0 ? path.resolve(process.argv[si + 1]) : null;
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-speakers-edit-'));
let n = 0;
const ok = async (name, f) => { await f(); n++; console.log(`  ok ${name}`); };
const DECL = '@speaker okawa expert 大川\n\n';
const D = makeDeck(path.join(work, 'A'));
fs.rmSync(path.join(D, 'audio'), { recursive: true, force: true });
const base = fs.readFileSync(path.join(D, 'narration.md'), 'utf8').replace(/^@x-[^\n]*\n/gm, '').replace(/^\[0\][^\n]*$/m, '[0] 大川: 始めます。\n    Facilitator: 進めます。');
fs.writeFileSync(path.join(D, 'narration.md'), DECL + base);
const file = (await buildPortable(path.join(D, 'deck.html'), {})).html;
const DIST = path.join(work, 'dist');
execFileSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', DIST, '--no-examples'], { stdio: 'ignore' });
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.svg': 'image/svg+xml' };
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname), f = path.join(DIST, p.endsWith('/') ? p + 'index.html' : p);
  if (!f.startsWith(DIST + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const browser = answerCreator(await launch());
try {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'ja-JP' })).newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(`http://127.0.0.1:${srv.address().port}/`);
  await page.waitForSelector('#drop');
  assert.ok(await page.evaluate(([b, name]) => window.__APP_TEST.openFile({ bytes: new TextEncoder().encode(b), name }), [file, 'a' + FORMAT.FILE_EXT]));
  const idle = () => page.waitForFunction(() => window.__APP_TEST.state().portable && !window.__APP_TEST.state().building, null, { timeout: scaled(60000) });
  await idle();
  const narr = async () => Buffer.from((await page.evaluate(() => window.__APP_TEST.files()))['narration.md'], 'base64').toString('utf8');
  const until = async (re) => { const t = Date.now(); for (;;) { const s = await narr(); if (re.test(s)) return s; if (Date.now() - t > scaled(20000)) assert.fail(`timeout ${re}: ${s}`); await page.waitForTimeout(150); } };
  const shot = async (name) => { if (SHOTS) { fs.mkdirSync(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, name) }); } };
  const sel = (j) => page.locator('#dev-narr .dev-turn select').nth(j);
  await page.click('#b-narr');
  // 権利の確かめ（最初の編集の前）
  await page.waitForFunction(() => document.querySelector('#dlg[open] #dlg-ok') || document.querySelector('#dev-narr .dev-turn .dv-text'), null, { timeout: scaled(20000) });
  if (await page.$('#dlg[open] #dlg-ok')) await clickDlg(page, '#dlg-ok');
  await page.waitForSelector('#dev-narr .dev-turn .dv-text', { timeout: scaled(20000) });

  await ok('選択に宣言した話者と 4 つの役。今の発言の話者が選ばれている', async () => {
    assert.deepEqual(await sel(0).evaluate((e) => [...e.options].map((o) => [o.value, o.textContent])), [['@okawa', '大川（説明役）'], ['expert', '説明役（Expert）'], ['novice', '質問役（Novice）'], ['facilitator', '進行役（Facilitator）'], ['peer', '対話役（Peer）']]);
    assert.deepEqual([await sel(0).inputValue(), await sel(1).inputValue()], ['@okawa', 'facilitator']);
  });
  await ok('文だけを直して保存しても、話者は変わらない。足した発言は交互の人', async () => {
    await page.locator('#dev-narr .dev-turn .dv-text').first().fill('では始めます。');
    await page.locator('#dev-narr button', { hasText: '発言を追加' }).click();
    assert.equal(await sel(2).inputValue(), '@okawa');
    await page.locator('#dev-narr .dev-turn .dv-text').nth(2).fill('はい。');
    await page.click('#dev-spk-btn');
    await page.fill('#dev-spk-name', 'ユウ');
    await page.click('#dev-spk-add');
    assert.match(await page.textContent('#dev-spk-msg'), /保存するか/);
    await page.locator('#dev-narr .dev-turn .dv-text').nth(2).press('Meta+Enter');
    await until(/\[0\] 大川: では始めます。\n {4}Facilitator: 進めます。\n {4}大川: はい。\n/);
    await idle();
  });
  await ok('話者を足す：宣言が書かれ、選択に出る', async () => {
    await page.waitForFunction(() => document.querySelector('#dev-spk-name') && !document.querySelector('#dev-narr .dv-dirty'));
    await page.fill('#dev-spk-name', 'ユウ');
    await page.selectOption('#dev-spk-role', 'novice');
    await page.click('#dev-spk-add');
    await until(/^@speaker okawa expert 大川\n@speaker speaker-1 novice ユウ\n\n/);
    await page.waitForFunction(() => /ユウ を追加しました/.test((document.querySelector('#dev-spk-msg') || {}).textContent || ''), null, { timeout: scaled(20000) });
    await sel(1).selectOption('@speaker-1');
    await shot('speakers-edit.png');
    await page.locator('#dev-narr .dev-turn .dv-text').nth(1).press('Meta+Enter');
    await until(/\n {4}ユウ: 進めます。\n/);
    await idle();
  });
  await ok('名前を変える：宣言とすべての発言を 1 度に。使えない名前・発言のある人の削除は断る', async () => {
    await page.waitForFunction(() => document.querySelector('#dev-spk [data-id="speaker-1"]') && !document.querySelector('#dev-narr .dv-dirty'));
    await page.fill('#dev-spk [data-id="speaker-1"]', '大川');
    await page.press('#dev-spk [data-id="speaker-1"]', 'Enter');
    await page.waitForFunction(() => /ほかにいます/.test(document.querySelector('#dev-spk-msg').textContent));
    await page.click('#dev-spk button[aria-label="削除 ユウ"]');
    await page.waitForFunction(() => /発言が台本にあります/.test(document.querySelector('#dev-spk-msg').textContent));
    // 知らせが出た後にプレビューが読み込み直される（保存の後の組み直しが遅れて届く）と、欄は作り直される。知らせは残る
    await page.evaluate(() => { document.querySelector('#dev-spk').dataset.old = '1'; const f = document.getElementById('preview'); if (f.srcdoc) f.srcdoc = f.srcdoc; else f.src = f.src; });
    await page.waitForFunction(() => { const e = document.querySelector('#dev-spk'); return e && !e.dataset.old && e.querySelector('#dev-spk-msg'); }, null, { timeout: scaled(20000) });
    assert.match(await page.textContent('#dev-spk-msg'), /発言が台本にあります/);
    await page.fill('#dev-spk [data-id="speaker-1"]', 'ミン');
    await page.press('#dev-spk [data-id="speaker-1"]', 'Enter');
    const s = await until(/@speaker speaker-1 novice ミン\n/);
    assert.ok(/\n {4}ミン: 進めます。\n/.test(s) && !s.includes('ユウ'));
  });
  assert.deepEqual(errs, []);
  console.log(`speakers-edit: ${n} ok`);
} finally {
  await browser.close();
  srv.close();
  fs.rmSync(work, { recursive: true, force: true });
}
