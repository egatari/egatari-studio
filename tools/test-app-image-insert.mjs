// 画像を挿入…（スライド ▾。app/image-insert.js・kit/core/image-insert.mjs。handoff #85）の編集アプリの試験
//   node tools/test-app-image-insert.mjs [作業用のフォルダ]
// 開いた 1 ファイル（examples/minimal）の 2 枚目（本文の箇条が 1 つずつ出るスライド）で：
// 1. 窓の言葉（見出し・ファイル・置き方の 5 つ・代替テキスト・飾り・出すステップ・ボタン）。背景は出さない。
//    画像がない間・代替テキストがない間は［挿入］を押せず、すぐ左にわけ。「飾りの画像」に印で欄が使えなくなり押せる
// 2. 1 MiB を超える画像で大きさの知らせ（警告だけ）。PNG・JPEG・WebP・SVG でないファイルは断る。貼り付けでも入る
// 3. PNG を代替テキスト付き・本文の中（半分）・ステップ 1 で挿入：原稿は insertImage と同じバイト、プレビューでその画像が読めて幅が本文の半分、
//    ステップ 1 で出る。スライド一覧の「元に戻す」（画像の挿入）で原稿がバイトまで戻る
// 4. 編集パネルの HTML の欄に画像を持ってくると「画像をここにドロップすると挿入します」、落とすと同じ窓がそのファイルで開く
// 5. 英語の画面の言葉
// 6. 画像の一部を隠す（handoff #141）：PNG を選ぶと「画像の一部を隠す」が出る（SVG では出ずに、PNG に変換する旨）。プレビューの上のドラッグで範囲 1（塗りつぶす）、
//    「範囲を追加」と矢印キーで範囲 2（ぼかす）。挿入した原稿の data: をページで読み、範囲の中に元の一意の色が 1 つもなく（塗りつぶしは黒）、範囲の外は元の色のまま。
//    元の画像のバイト（base64 の一部）が原稿にない。元の埋め込み情報の塊（tEXt・iTXt・zTXt・tIME・eXIf）が焼き込んだ PNG にない。範囲を足して消せば、
//    埋め込み情報だけを外したバイト（kit/core/image-meta.mjs。画素の塊はそのまま）が入る
// 7. 埋め込み情報を外す（handoff #152。SVG のコメント・metadata・描いた道具の書き込みは #153）：GPS・名前の入った Exif（Orientation 6）・XMP・COM を持つ JPEG（ページの canvas で作った本物）を範囲なしで挿入すると、
//    原稿の data: は stripImageMetadata のバイトで、GPS・名前・XMP の字がなく、向きだけの Exif が残る。ページで読むと、元の画像と同じ縦横（40 × 80）で画素も同じ
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import zlib from 'node:zlib';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch } from '../kit/browser.mjs';
import { answerCreator } from './edit-role-answer.mjs';
import { nodeEnv } from '../kit/build.mjs';
import { exportPortable } from '../kit/core/portable.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { insertImage, dataUrl } from '../kit/core/image-insert.mjs';
import { stripImageMetadata, exifWithOrientation } from '../kit/core/image-meta.mjs';
import { clickCommand, clickDlg, clickUntil } from './click-retry.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-app-image-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

// 小さな本物の PNG（w × h、1 色）
function png(w, h, rgb) {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(rgb, y * (w * 3 + 1) + 1 + x * 3);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const PNG = png(80, 40, [40, 120, 200]);
// 一意の色の模様の PNG（w × h）：範囲に入れる所は位置ごとに違う色、ほかは位置で決まる背景
function sigPng(w, h) {
  const px = (x, y) => [(x * 3) & 255, (y * 5) & 255, 64 + ((x + y) & 63)];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set(px(x, y), y * (w * 3 + 1) + 1 + x * 3);
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  // 埋め込み情報の塊（名前の字・EXIF・時刻）：焼き込んだ画像に残らないこと
  const meta = [chunk('tEXt', Buffer.from('Author\0Taro Yamada', 'latin1')), chunk('iTXt', Buffer.from('Title\0\0\0\0\0山田太郎', 'utf8')),
    chunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0', 'latin1'), zlib.deflateSync(Buffer.from('ID 1234-5678'))])), chunk('tIME', Buffer.from([0x07, 0xea, 12, 6, 10, 0, 0])),
    chunk('eXIf', Buffer.concat([Buffer.from('MM\0*\0\0\0\x08', 'latin1'), Buffer.from('Owner: Taro Yamada')]))];
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...meta, chunk('IDAT', zlib.deflateSync(raw, { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
}
const pngChunks = (buf) => { const out = []; for (let p = 8; p + 8 <= buf.length;) { const len = buf.readUInt32BE(p); out.push(buf.toString('latin1', p + 4, p + 8)); p += 12 + len; } return out; };
const SIG = sigPng(200, 100);
// 描いた道具の書き込み（コメント・metadata・Inkscape の属性）を持つ SVG（handoff #153）：プレビューの data: からは外れている
const SVG = Buffer.from('<!-- Fakename drew this -->\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:export-filename="D:\\Fakename\\logo.png" width="40" height="20"><metadata><dc:creator>Fakename</dc:creator></metadata><rect width="40" height="20" fill="#08c"/></svg>');
// 1.5 MiB の本物の PNG（圧縮しない IDAT）。IEND の後ろに詰めたものは、埋め込み情報を外すときに落ちるので使わない
const BIG = (() => {
  const crc = (b) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; };
  const chunk = (type, data) => { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); };
  const w = 1024, h = 512, ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(Buffer.alloc((w * 3 + 1) * h), { level: 0 })), chunk('IEND', Buffer.alloc(0))]);
})();
// 本物の JPEG（ページの canvas で作る）の SOI の後ろに、GPS・名前の入った Exif（Orientation 6、ビッグエンディアン）・XMP・COM を足す
const jseg = (m, body) => Buffer.concat([Buffer.from([0xff, m, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
const EXIF6 = Buffer.concat([Buffer.from('Exif\0\0MM\0*\0\0\0\x08', 'latin1'),
  Buffer.from([0, 3, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0x01, 0x3b, 0, 2, 0, 0, 0, 14, 0, 0, 0, 50, 0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 64, 0, 0, 0, 0]),
  Buffer.from('Taro Fakename\0', 'latin1'),
  Buffer.from([0, 2, 0, 1, 0, 2, 0, 0, 0, 2, 0x4e, 0, 0, 0, 0, 3, 0, 2, 0, 0, 0, 2, 0x45, 0, 0, 0, 0, 0, 0, 0])]);
const withMeta = (jpg) => Buffer.concat([jpg.subarray(0, 2), jseg(0xe1, EXIF6),
  jseg(0xe1, Buffer.from('http://ns.adobe.com/xap/1.0/\0<x:xmpmeta><exif:GPSLatitude>37,26N</exif:GPSLatitude><dc:creator>Taro Fakename</dc:creator></x:xmpmeta>', 'latin1')),
  jseg(0xfe, Buffer.from('Taken by Taro Fakename', 'latin1')), jpg.subarray(2)]);

// ---------------------------------------------------------------- 材料と配る
const dir = path.join(work, 'pf');
fs.cpSync(path.join(ROOT, 'examples', 'minimal'), dir, { recursive: true, filter: (x) => !/[\\/](out|audio)([\\/]|$)/.test(path.relative(ROOT, x)) });
const pf = await exportPortable(nodeEnv, path.join(dir, 'deck.html'), {});
const DIST = path.join(work, 'dist');
execFileSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', DIST, '--no-examples'], { stdio: 'ignore' });
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.svg': 'image/svg+xml', '.png': 'image/png' };
const srv = http.createServer((req, res) => {
  const p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const file = path.join(DIST, p.endsWith('/') ? p + 'index.html' : p);
  if (!file.startsWith(DIST + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) { res.writeHead(404); return res.end('not found'); }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => srv.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${srv.address().port}/`;
const browser = answerCreator(await launch());
const errs = [];
async function session(lang, fn) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: lang === 'ja' ? 'ja-JP' : 'en-US' });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errs.push(`${lang} pageerror: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errs.push(`${lang} console: ${m.text()}`); });
  await page.goto(BASE + (lang === 'en' ? '?lang=en' : ''));
  await page.waitForSelector('#drop');
  try { await fn(page); } finally { await ctx.close(); }
}
const state = (page) => page.evaluate(() => window.__APP_TEST.state());
const loads = async (page) => (await state(page)).loads;
const waitLoads = (page, n) => page.waitForFunction((n) => { const s = window.__APP_TEST.state(); return s.loads > n && s.frameLoaded === s.loads && !window.__APP_TEST.slides().busy; }, n, { timeout: scaled(60000) });
const frame = (page) => page.frames().find((f) => f.parentFrame() === page.mainFrame() && f.name() !== 'sl-thumbs');
const memFile = async (page, rel) => { const f = await page.evaluate(() => window.__APP_TEST.files()); return f && f[rel] ? Buffer.from(f[rel], 'base64').toString('utf8') : null; };
async function openBytes(page, html, name) {
  const n = await loads(page);
  const b64 = Buffer.from(html).toString('base64');
  const r = await page.evaluate(([b64, name]) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return window.__APP_TEST.openFile({ bytes: u, name }); }, [b64, name]);
  await waitLoads(page, n);
  return r;
}
async function goSlide(page, i, k = 0) {
  await frame(page).evaluate(([i, k]) => DECK.go(i, k, false), [i, k]);
  await page.waitForFunction(([i, k]) => { const s = window.__APP_TEST.state(); return s.pos && s.pos.i === i && s.pos.k === k; }, [i, k], { timeout: scaled(5000) }).catch(() => {});
}
// 窓の様子
const dialog = (page) => page.evaluate(() => {
  const t = (s) => (document.querySelector(s) || {}).textContent || null;
  const go = document.getElementById('dlg-insert'), note = document.getElementById('img-go-note');
  return {
    title: t('#dlg-title'), pick: t('#img-pick'), place: t('#img-place legend'), places: [...document.querySelectorAll('#img-place label')].map((l) => l.textContent),
    checked: (document.querySelector('#img-place input:checked') || {}).value, alt: t('#img-alt-label'), deco: t('#img-deco-label'),
    step: t('.img-step-row label'), steps: [...document.querySelectorAll('#img-step option')].map((o) => o.textContent),
    insert: go && go.textContent, cancel: t('#dlg-cancel'), disabled: !!(go && go.disabled), why: note && !note.hidden ? note.textContent : '', describedby: go && go.getAttribute('aria-describedby'),
    big: document.getElementById('img-big').hidden ? '' : t('#img-big'), err: document.getElementById('img-err').hidden ? '' : t('#img-err'),
    altDisabled: document.getElementById('img-alt').disabled, preview: !document.getElementById('img-preview').hidden,
  };
});
// 合成のファイルを窓へ（貼り付け・ドロップ）。type は 'paste' | 'drop'
const synth = (page, sel, type, b64, name, mime) => page.evaluate(([sel, type, b64, name, mime]) => {
  const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  const dt = new DataTransfer(); dt.items.add(new File([u], name, { type: mime }));
  const t = document.querySelector(sel);
  if (type === 'paste') t.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  else { t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); if (type === 'drop') t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); }
}, [sel, type, b64, name, mime]);

// スライド ▾ の「画像を挿入…」。初めの編集では先に権利の確認が出る（「続ける」）
async function openImage(page) {
  await clickCommand(page, '#b-image');
  const rights = await page.waitForSelector('#dlg[open] #rights-list', { timeout: scaled(1500) }).catch(() => null);
  if (rights) await clickDlg(page, '#dlg-ok');
  await page.waitForSelector('#dlg[open] #img-dialog');
}

try {
  await session('ja', async (page) => {
    ok(await openBytes(page, pf.html, 'img' + FORMAT.FILE_EXT) === true, 'ja: opens');
    const deck0 = await memFile(page, 'deck.html');
    await goSlide(page, 1);
    // ---------------------------------------------------------------- 1. 窓
    await openImage(page);
    let d = await dialog(page);
    ok(d.title === '画像を挿入' && d.pick === '画像を選ぶ…（PNG・JPEG・WebP・SVG）' && d.place === '置き方'
      && JSON.stringify(d.places) === JSON.stringify(['本文の中（全幅）', '本文の中（半分）', '本文の中（3 分の 1）', '2 列の左', '2 列の右']) && d.checked === 'half'
      && d.alt === '代替テキスト（画像の内容を短い文で）' && d.deco === '飾りの画像（読み上げない）' && d.step === '出すステップ'
      && JSON.stringify(d.steps) === JSON.stringify(['最初から', 'ステップ 1', 'ステップ 2', 'ステップ 3', 'ステップ 4']) && d.insert === '挿入' && d.cancel === 'キャンセル',
    'ja: the dialog words, five placements (no background), half by default, steps up to one after the last ' + JSON.stringify(d));
    ok(d.disabled && d.why === '画像を選ぶか、貼り付けるかドロップしてください' && d.describedby === 'img-go-note', 'ja: without an image 挿入 cannot be pressed and says why ' + JSON.stringify(d.why));
    // ---------------------------------------------------------------- 2. 大きさの知らせ・種類・貼り付け
    await page.setInputFiles('#img-file', { name: 'big.png', mimeType: 'image/png', buffer: BIG });
    await page.waitForFunction(() => !document.getElementById('img-big').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    d = await dialog(page);
    ok(d.big === 'この画像は 1.5 MB あります。1 MB を超える画像はファイルが重くなるので、小さくしてから入れることをおすすめします', 'ja: an image over 1 MiB shows the size notice ' + JSON.stringify(d.big));
    ok(d.disabled && d.why === '代替テキストを入力するか、「飾りの画像」に印を付けてください', 'ja: without alt text 挿入 cannot be pressed: ' + d.why);
    await page.setInputFiles('#img-file', { name: 'note.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a......') });
    await page.waitForFunction(() => !document.getElementById('img-err').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    ok((await dialog(page)).err === 'PNG・JPEG・WebP・SVG の画像を選んでください', 'ja: a GIF is refused');
    await synth(page, '#img-alt', 'paste', PNG.toString('base64'), 'image.png', 'image/png');
    await page.waitForFunction(() => document.getElementById('img-big').hidden && document.getElementById('img-err').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    d = await dialog(page);
    ok(d.big === '' && d.err === '' && d.preview, 'ja: pasting a small PNG replaces it (no size notice, a preview)');
    await clickUntil(page, '#img-deco', () => page.waitForFunction((s) => document.querySelector(s)?.checked === true, '#img-deco', { timeout: scaled(2500) }));
    d = await dialog(page);
    ok(d.altDisabled && !d.disabled && d.why === '', 'ja: 「飾りの画像」 disables the alt field and enables 挿入');
    await clickUntil(page, '#img-deco', () => page.waitForFunction((s) => document.querySelector(s)?.checked === false, '#img-deco', { timeout: scaled(2500) }));
    await page.fill('#img-alt', '勾配の向きを示す図');
    d = await dialog(page);
    ok(!d.altDisabled && !d.disabled, 'ja: typing alt text enables 挿入');
    // ---------------------------------------------------------------- 3. 挿入・プレビュー・元に戻す
    await page.selectOption('#img-step', '1');
    const n = await loads(page);
    await clickDlg(page, '#dlg-insert');
    await waitLoads(page, n).catch(() => {});
    const deck1 = await memFile(page, 'deck.html');
    const want = insertImage(deck0, 1, { src: dataUrl(PNG, 'image/png'), alt: '勾配の向きを示す図', placement: 'half', step: 1 });
    ok(deck1 === want, 'ja: the source is exactly insertImage(half, step 1, alt) on slide 2');
    ok(/<div class="fig" data-step="1"><img src="data:image\/png;base64,[^"]+" alt="勾配の向きを示す図" style="display:block;width:50%;height:auto;margin:0 auto"><\/div>/.test(deck1), 'ja: <img src="data:image/png…" alt> in a .fig with data-step="1"');
    await goSlide(page, 1, 1);
    const pv = await frame(page).waitForFunction(() => {
      const s = document.querySelectorAll('#stage section.slide')[1], img = s && s.querySelector('.fig img');
      if (!img || !img.complete || !img.naturalWidth) return null;
      const body = s.querySelector('.body').getBoundingClientRect(), r = img.getBoundingClientRect();
      return { alt: img.alt, nw: img.naturalWidth, ratio: r.width / body.width, aspect: r.width / r.height, step: img.closest('[data-step]').getAttribute('data-step'), op: getComputedStyle(img.closest('.fig')).opacity };
    }, null, { timeout: scaled(10000) }).then((h) => h.jsonValue()).catch(() => null);
    ok(pv && pv.alt === '勾配の向きを示す図' && pv.nw === 80 && Math.abs(pv.ratio - 0.5) < 0.01 && Math.abs(pv.aspect - 2) < 0.05 && pv.step === '1' && Number(pv.op) > 0.9,
      'ja: the preview shows the image at half the body width, aspect kept, at step 1 ' + JSON.stringify(pv));
    await page.waitForFunction(() => { const b = document.getElementById('b-undo'); return b && !b.disabled; }, null, { timeout: scaled(10000) });
    ok(await page.evaluate(() => (window.__APP_TEST.slides().undo || {}).label) === '画像の挿入', 'ja: the undo entry is 「画像の挿入」');
    const n2 = await loads(page);
    await page.click('#b-undo');
    await waitLoads(page, n2);
    ok(await memFile(page, 'deck.html') === deck0, 'ja: undo (↶ in the toolbar) restores the source byte for byte');
    // ---------------------------------------------------------------- 4. 編集パネルの HTML の欄へのドロップ
    await goSlide(page, 1);
    await page.click('#b-edit');
    const f = frame(page);
    await f.waitForFunction(() => document.documentElement.classList.contains('dev-edit'));
    await f.locator('#stage .slide.active li').first().dblclick();
    await page.waitForFunction(() => { const t = document.querySelector('#dev-editor textarea'); return t && !t.disabled; }, null, { timeout: scaled(10000) });
    await synth(page, '#dev-editor textarea', 'over', PNG.toString('base64'), 'drop.png', 'image/png');
    ok(await page.evaluate(() => { const e = document.getElementById('dev-drop'); return e && e.classList.contains('on') && getComputedStyle(e).display !== 'none' ? e.textContent : null; }) === '画像をここにドロップすると挿入します',
      'ja: dragging an image over the HTML field shows 「画像をここにドロップすると挿入します」');
    await synth(page, '#dev-editor textarea', 'drop', PNG.toString('base64'), 'drop.png', 'image/png');
    await page.waitForSelector('#dlg[open] #img-dialog', { timeout: scaled(5000) }).catch(() => {});
    await page.waitForFunction(() => !document.getElementById('img-preview').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    d = await dialog(page).catch(() => null);
    ok(!!d && d.title === '画像を挿入' && d.preview && d.why === '代替テキストを入力するか、「飾りの画像」に印を付けてください' && !(await page.$('#dev-editor')),
      'ja: dropping it closes the unchanged HTML field and opens the same dialog with the file');
    await clickDlg(page, '#dlg-cancel');
    ok(await memFile(page, 'deck.html') === deck0, 'ja: cancel changes nothing');

    // ---------------------------------------------------------------- 6. 画像の一部を隠す
    await page.waitForSelector('#dev-editor', { state: 'detached', timeout: scaled(5000) }).catch(() => {});
    await goSlide(page, 1);
    await openImage(page);
    await page.setInputFiles('#img-file', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: SVG });
    await page.waitForFunction(() => !document.getElementById('img-preview').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    const hideState = () => page.evaluate(() => ({ hide: !document.getElementById('img-hide').hidden, svg: document.getElementById('img-svg-note').hidden ? '' : document.getElementById('img-svg-note').textContent,
      legend: (document.querySelector('#img-hide legend') || {}).textContent, hint: (document.getElementById('img-hide-hint') || {}).textContent, blur: (document.getElementById('img-hide-blur-note') || {}).textContent, add: (document.getElementById('img-hide-add') || {}).textContent }));
    let h = await hideState();
    ok(!h.hide && h.svg === 'SVG の画像は一部を隠せません。隠したいときは、PNG に変換してから挿入してください', 'ja: an SVG shows no hiding section, only the hint to convert to PNG ' + JSON.stringify(h));
    const svgSrc = await page.evaluate(() => document.getElementById('img-preview').src);
    const svgBytes = Buffer.from(svgSrc.slice(svgSrc.indexOf(',') + 1), 'base64');
    ok(svgSrc.startsWith('data:image/svg+xml;base64,') && Buffer.compare(svgBytes, Buffer.from(stripImageMetadata(SVG, 'image/svg+xml'))) === 0 && !svgBytes.includes(Buffer.from('akename')) && svgBytes.includes(Buffer.from('<rect')),
      'ja: an SVG goes in as stripImageMetadata\'s bytes: no comment, metadata or Inkscape attributes, the drawing kept (handoff #153)');
    await page.setInputFiles('#img-file', { name: 'shot.png', mimeType: 'image/png', buffer: SIG });
    await page.waitForFunction(() => !document.getElementById('img-hide').hidden && document.getElementById('img-preview').naturalWidth === 200, null, { timeout: scaled(5000) }).catch(() => {});
    h = await hideState();
    ok(h.hide && h.svg === '' && h.legend === '画像の一部を隠す' && h.add === '範囲を追加'
      && h.hint === 'プレビューの上をドラッグして、隠す範囲を選びます。挿入する前に画像そのものを書き換えるので、隠した部分の元の画像はファイルに残りません'
      && h.blur === '名前や番号は「塗りつぶす」で隠してください。「ぼかす」は、字が少ないと元の字を推し量れることがあります', 'ja: a PNG shows 「画像の一部を隠す」 ' + JSON.stringify(h));
    // 範囲 1：プレビューの上を本物のマウスでドラッグ（画像の 10〜60 × 10〜40 px あたり）
    const R = await page.evaluate(() => { const r = document.getElementById('img-preview').getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; });
    const toScreen = (x, y) => [R.x + (x / 200) * R.w, R.y + (y / 100) * R.h];
    await page.mouse.move(...toScreen(10, 10));
    await page.mouse.down();
    await page.mouse.move(...toScreen(35, 25), { steps: 4 });
    await page.mouse.move(...toScreen(60, 40), { steps: 4 });
    await page.mouse.up();
    // 範囲 2：「範囲を追加」（画像の 30%,40% から 40% × 20%）を矢印キーで右へ 20 回（+20%）動かし、ぼかすに
    await page.click('#img-hide-add');
    ok(await page.evaluate(() => document.activeElement && document.activeElement.classList.contains('img-box') && document.activeElement.getAttribute('aria-label')) === '範囲 2（塗りつぶす）', 'ja: 「範囲を追加」 adds 範囲 2 and focuses its frame');
    for (let k = 0; k < 20; k++) await page.keyboard.press('ArrowRight');
    await page.selectOption('#img-area-mode-2', 'blur');
    const rows = await page.evaluate(() => [...document.querySelectorAll('#img-hide-list li')].map((li) => ({ label: li.querySelector('label').textContent, modes: [...li.querySelectorAll('option')].map((o) => o.textContent), value: li.querySelector('select').value, remove: li.querySelector('button').textContent, aria: li.querySelector('button').getAttribute('aria-label') })));
    ok(rows.length === 2 && rows[0].label === '範囲 1' && JSON.stringify(rows[0].modes) === JSON.stringify(['塗りつぶす', 'ぼかす']) && rows[0].value === 'fill' && rows[1].value === 'blur'
      && rows[0].remove === '削除' && rows[1].aria === '範囲 2 を削除', 'ja: the list: 範囲 1 塗りつぶす (default), 範囲 2 ぼかす, 削除 ' + JSON.stringify(rows));
    const rects = await page.evaluate(() => [...document.querySelectorAll('#img-boxes .img-box')].map((b) => ({ l: parseFloat(b.style.left), t: parseFloat(b.style.top), w: parseFloat(b.style.width), h: parseFloat(b.style.height), mode: b.dataset.mode })));
    ok(rects.length === 2 && Math.abs(rects[0].l - 5) < 2 && Math.abs(rects[0].w - 25) < 2 && Math.abs(rects[1].l - 50) < 0.5 && rects[1].mode === 'blur', 'ja: two frames on the preview, the second moved by the arrow keys ' + JSON.stringify(rects));
    await page.fill('#img-alt', '画面の写し');
    const n3 = await loads(page);
    await clickDlg(page, '#dlg-insert');
    await waitLoads(page, n3).catch(() => {});
    const deck3 = await memFile(page, 'deck.html');
    const src3 = (/<img src="(data:image\/png;base64,[^"]+)" alt="画面の写し"/.exec(deck3 || '') || [])[1];
    ok(!!src3, 'ja: the redacted image is inserted as a PNG data: URL');
    // 元の画像のバイトが原稿にないこと：元の base64 の真ん中の 200 字（範囲の中の行も外の行も含む）
    const b64 = SIG.toString('base64');
    ok(src3 && !deck3.includes(b64.slice(Math.floor(b64.length / 2), Math.floor(b64.length / 2) + 200)) && !deck3.includes(b64.slice(100, 300)) && src3 !== dataUrl(SIG, 'image/png'), 'ja: the original image bytes are not in deck.html');
    const baked = src3 ? Buffer.from(src3.slice(src3.indexOf(',') + 1), 'base64') : Buffer.alloc(0);
    const chunks = pngChunks(baked);
    ok(pngChunks(SIG).includes('eXIf') && chunks.length > 0 && chunks.every((x) => ['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND'].includes(x)) && !baked.includes(Buffer.from('Yamada')),
      'ja: the baked PNG has no tEXt/iTXt/zTXt/tIME/eXIf chunk (only IHDR, PLTE, tRNS, IDAT, IEND) ' + JSON.stringify(chunks));
    // ページで画素を読む：範囲（画像の画素。ドラッグの丸めのため境目の 2 px は除き、外も境目から 4 px は見ない）の中に元の色がない、外は元のまま
    const px = src3 ? await page.evaluate(async ([src, b1, b2]) => {
      const img = new Image(); img.src = src; await img.decode();
      const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
      const g = c.getContext('2d'); g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      const orig = (x, y) => [(x * 3) & 255, (y * 5) & 255, 64 + ((x + y) & 63)];
      const at = (x, y) => [...d.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 3)];
      const same = (a, b) => a.every((v, i) => v === b[i]);
      const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
      const r = { w: c.width, h: c.height, fillKept: 0, fillNotBlack: 0, blurKept: 0, outsideChanged: 0 };
      for (let y = 0; y < c.height; y++) for (let x = 0; x < c.width; x++) {
        const p = at(x, y), o = orig(x, y);
        if (inside(b1, x, y)) { if (same(p, o)) r.fillKept++; if (!same(p, [0, 0, 0])) r.fillNotBlack++; }
        else if (inside(b2, x, y)) { if (same(p, o)) r.blurKept++; }
        else if (!inside({ x: b1.x - 4, y: b1.y - 4, w: b1.w + 8, h: b1.h + 8 }, x, y) && !inside({ x: b2.x - 4, y: b2.y - 4, w: b2.w + 8, h: b2.h + 8 }, x, y) && !same(p, o)) { r.outsideChanged++; if ((r.ex = r.ex || []).length < 8) r.ex.push([x, y, p, o]); }
      }
      return r;
    }, [src3, { x: 12, y: 12, w: 46, h: 26 }, { x: 102, y: 42, w: 76, h: 16 }]) : null;
    ok(px && px.w === 200 && px.h === 100 && px.fillKept === 0 && px.fillNotBlack === 0 && px.blurKept === 0 && px.outsideChanged === 0,
      'ja: in the image: the filled area is black, no original colour is left in the blurred area, outside is unchanged ' + JSON.stringify(px));
    const n4 = await loads(page);
    await page.click('#b-undo');
    await waitLoads(page, n4);
    // 範囲を足して消すと、今までどおり元のバイトのまま入る
    await goSlide(page, 1);
    await openImage(page);
    await page.setInputFiles('#img-file', { name: 'shot.png', mimeType: 'image/png', buffer: SIG });
    await page.waitForFunction(() => !document.getElementById('img-hide').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    await page.click('#img-hide-add');
    await page.keyboard.press('Delete');
    ok(await page.evaluate(() => document.querySelectorAll('#img-boxes .img-box').length === 0 && document.activeElement && document.activeElement.id === 'img-hide-add'), 'ja: Delete on a frame removes it and focus returns to 「範囲を追加」');
    await page.fill('#img-alt', '画面の写し');
    const n5 = await loads(page);
    await clickDlg(page, '#dlg-insert');
    await waitLoads(page, n5).catch(() => {});
    const SIG0 = stripImageMetadata(SIG, 'image/png');
    const deck5 = await memFile(page, 'deck.html');
    ok(SIG0 && deck5 === insertImage(deck0, 1, { src: dataUrl(SIG0, 'image/png'), alt: '画面の写し', placement: 'half', step: 0 }), 'ja: with no area the bytes go in with only the metadata stripped');
    const src5 = Buffer.from(((/<img src="data:image\/png;base64,([^"]+)" alt="画面の写し"/.exec(deck5 || '') || [])[1]) || '', 'base64');
    const idat = (buf) => { const out = []; for (let p = 8; p + 8 <= buf.length;) { const len = buf.readUInt32BE(p); if (buf.toString('latin1', p + 4, p + 8) === 'IDAT') out.push(buf.subarray(p, p + 12 + len)); p += 12 + len; } return Buffer.concat(out); };
    ok(src5.length && pngChunks(src5).every((x) => ['IHDR', 'IDAT', 'IEND'].includes(x)) && !src5.includes(Buffer.from('Yamada')) && idat(src5).equals(idat(SIG)),
      'ja: with no area: no tEXt/iTXt/zTXt/tIME/eXIf, the IDAT bytes unchanged ' + JSON.stringify(pngChunks(src5)));

    // ---------------------------------------------------------------- 7. 埋め込み情報を外す（JPEG・GPS・向き）
    const n6 = await loads(page);
    await page.click('#b-undo');
    await waitLoads(page, n6);
    const jpgB64 = await page.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 80; c.height = 40;
      const g = c.getContext('2d'); g.fillStyle = '#c82020'; g.fillRect(0, 0, 40, 40); g.fillStyle = '#2020c8'; g.fillRect(40, 0, 40, 40);
      return c.toDataURL('image/jpeg', 0.9).split(',')[1];
    });
    const JPG = withMeta(Buffer.from(jpgB64, 'base64'));
    const JPG0 = stripImageMetadata(JPG, 'image/jpeg');
    ok(JPG.includes(Buffer.from('Fakename')) && JPG.includes(Buffer.from('GPSLatitude')) && JPG0 && !Buffer.from(JPG0).includes(Buffer.from('Fakename')), 'ja: the JPEG fixture has GPS, a name and XMP; the stripped one has none');
    await goSlide(page, 1);
    await openImage(page);
    await page.setInputFiles('#img-file', { name: 'photo.jpg', mimeType: 'image/jpeg', buffer: JPG });
    await page.waitForFunction(() => !document.getElementById('img-preview').hidden && document.getElementById('img-preview').naturalWidth > 0, null, { timeout: scaled(5000) }).catch(() => {});
    await page.fill('#img-alt', '写真');
    const n7 = await loads(page);
    await clickDlg(page, '#dlg-insert');
    await waitLoads(page, n7).catch(() => {});
    const deck7 = await memFile(page, 'deck.html');
    ok(deck7 === insertImage(deck0, 1, { src: dataUrl(JPG0, 'image/jpeg'), alt: '写真', placement: 'half', step: 0 }), 'ja: the JPEG goes in as stripImageMetadata\'s bytes');
    const src7 = ((/<img src="(data:image\/jpeg;base64,[^"]+)" alt="写真"/.exec(deck7 || '') || [])[1]) || '';
    const bin7 = Buffer.from(src7.slice(src7.indexOf(',') + 1), 'base64');
    ok(src7 && !['GPS', 'Fakename', 'ns.adobe.com', 'xmpmeta', 'Taken by'].some((x) => bin7.includes(Buffer.from(x))) && bin7.includes(jseg(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), exifWithOrientation(6)])))
      && !bin7.includes(EXIF6.subarray(0, 40)), 'ja: the data: URL has no GPS, name, XMP or comment; only an orientation Exif is left');
    // ページで読む：元の画像と同じ向き（Orientation 6 で 40 × 80）・同じ画素
    const look = src7 ? await page.evaluate(async ([a, b]) => {
      const read = async (src) => {
        const img = new Image(); img.src = src; await img.decode();
        const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        return { w: img.naturalWidth, h: img.naturalHeight, px: Array.from(g.getImageData(0, 0, c.width, c.height).data) };
      };
      const x = await read(a), y = await read(b);
      return { before: [x.w, x.h], after: [y.w, y.h], samePixels: x.px.length === y.px.length && x.px.every((v, i) => v === y.px[i]), top: y.px.slice(0, 3), bottom: y.px.slice(y.px.length - 4, y.px.length - 1) };
    }, ['data:image/jpeg;base64,' + JPG.toString('base64'), src7]) : null;
    ok(look && look.before[0] === 40 && look.before[1] === 80 && look.after[0] === 40 && look.after[1] === 80 && look.samePixels,
      'ja: in the page the stripped JPEG keeps the rotation (40 × 80, as the original) and the same pixels ' + JSON.stringify(look && { before: look.before, after: look.after, same: look.samePixels, top: look.top, bottom: look.bottom }));
  });

  // ---------------------------------------------------------------- 5. 英語
  await session('en', async (page) => {
    ok(await openBytes(page, pf.html, 'img-en' + FORMAT.FILE_EXT) === true, 'en: opens');
    await goSlide(page, 0);
    ok(await page.evaluate(() => document.getElementById('b-image').textContent) === 'Insert image…', 'en: 「Insert image…」 in the Slide menu');
    await openImage(page);
    await page.setInputFiles('#img-file', { name: 'big.png', mimeType: 'image/png', buffer: BIG });
    await page.waitForFunction(() => !document.getElementById('img-big').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    const d = await dialog(page);
    ok(d.title === 'Insert image' && d.pick === 'Choose image… (PNG, JPEG, WebP, SVG)' && d.place === 'Placement'
      && JSON.stringify(d.places) === JSON.stringify(['In the body (full width)', 'In the body (half)', 'In the body (one third)', 'Left column', 'Right column'])
      && d.alt === 'Alt text (describe the image briefly)' && d.deco === 'Decorative (not read aloud)' && d.step === 'Show at' && JSON.stringify(d.steps) === JSON.stringify(['From the start'])
      && d.insert === 'Insert' && d.cancel === 'Cancel' && d.why === 'Enter alt text, or mark the image as decorative'
      && d.big === 'This image is 1.5 MB. Images over 1 MB make the file heavy; consider making it smaller first',
    'en: the dialog words; the title slide (static) offers only “From the start” ' + JSON.stringify(d));
    await page.click('#img-hide-add');
    const e = await page.evaluate(() => ({ legend: document.querySelector('#img-hide legend').textContent, hint: document.getElementById('img-hide-hint').textContent, blur: document.getElementById('img-hide-blur-note').textContent, add: document.getElementById('img-hide-add').textContent,
      label: document.querySelector('#img-hide-list label').textContent, modes: [...document.querySelectorAll('#img-hide-list option')].map((o) => o.textContent), remove: document.querySelector('#img-hide-list button').textContent,
      aria: document.querySelector('#img-hide-list button').getAttribute('aria-label'), frame: document.activeElement.getAttribute('aria-label'), keys: document.getElementById('img-area-keys').textContent }));
    ok(e.legend === 'Hide part of the image' && e.add === 'Add area' && e.label === 'Area 1' && JSON.stringify(e.modes) === JSON.stringify(['Fill', 'Blur']) && e.remove === 'Remove' && e.aria === 'Remove area 1'
      && e.frame === 'Area 1 (Fill)' && e.keys === 'Arrow keys move it, Shift+arrow keys resize it, and Delete removes it'
      && e.hint === 'Drag on the preview to select an area to hide. The image itself is changed before it is inserted, so the original pixels of hidden areas are not kept in the file'
      && e.blur === 'Hide names and numbers with Fill. With only a few characters, blurred text can sometimes be guessed', 'en: the hiding words ' + JSON.stringify(e));
    await page.setInputFiles('#img-file', { name: 'logo.svg', mimeType: 'image/svg+xml', buffer: SVG });
    await page.waitForFunction(() => !document.getElementById('img-svg-note').hidden, null, { timeout: scaled(5000) }).catch(() => {});
    ok(await page.evaluate(() => document.getElementById('img-svg-note').textContent) === "Parts of an SVG image can't be hidden. To hide part of it, convert it to PNG first, then insert it", 'en: the SVG hint');
    await clickDlg(page, '#dlg-cancel');
  });
  ok(!errs.length, 'no page errors ' + JSON.stringify(errs));
} finally { await browser.close(); srv.close(); }
console.log(fails ? `\n${fails} FAILED` : '\nOK');
process.exit(fails ? 1 : 0);
