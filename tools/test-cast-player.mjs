// 拡張 cast のプレーヤー（handoff #142 の 4、format spec の extensions/cast.md §2.1・§2.2・§2.6・§2.7・§2.8・§8・§9。kit/deck.js の「キャラクター」の節・
// kit/core/cast-play.mjs・kit/cast.css・kit/tools.js・render/render.mjs・tools/video.mjs）の試験
// test-all: platform（--platform でも走らせる：帯と進み具合の線の位置は字体と箱の寸法による）
//   node tools/test-cast-player.mjs [作業フォルダ] [--old <古い Studio のフォルダ>]（--old：その kit で組んで、直す前に落ちる試験を確かめる）
// 1. 計算（kit/core/cast-play.mjs）：FNV-1a・mulberry32 の値、瞬きの間隔、揺れ、話しているターン、口、表情、SHA-256
// 2. 初めの様子：face はキャラクターを出し台詞（字幕）を出さない、band は両方出す。k とボタンで出し入れし、ファイルごとにこの端末に覚える。埋め込みの prefs の characters
// 3. 話している役は濃く、ほかは薄い。口は timing.mouth の区間で開き、mouth がなければ 1 秒に 8 回。timing の audio が音声と違えば使わない
// 4. 同じ (i, k, t) は同じ絵（2 つのページ・動画の書き出しと同じ seek の順）。スライドが違えば瞬きが違う。スライドの時刻はステップの境で続く
// 5. 手で見ているとき：ステップの長さを過ぎても瞬きを続ける。動きを減らす設定では止まった絵（目は開き、口は閉じ、揺れない）
// 6. 印刷・本の形には出さない。部品の ctx.cast。動画のキャラクターなし（?characters=0・--no-characters）。帯の字と頭は進み具合の線にかからない
// 7. 重ねた絵（layers）：状態の絵を切り替える。ファイルの情報にクレジットとライセンス。帯の台詞はキャラクターの色の枠、face の台詞は名前から
// 8. 顔のパーツ（facePart、§2・core §6.1 の get。handoff #148）：パーツライブラリ 2 のカタログに cast-face があれば、要素のパーツがなくても書き、
//    deck-extensions に facePart（索引の cast には書かない）。プレーヤーは get の値の make で描く（.cast-face）。なければ facePart なしで自分の顔（.cast-temp）。
//    get が null・make が投げる・set が投げる・形の違う facePart は自分の顔。登録簿の get（数えない・知らない名前は null・凍った値）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);
const oi = argv.indexOf('--old');
const KIT_ROOT = oi >= 0 ? path.resolve(argv[oi + 1]) : ROOT;   // 組むのに使う Studio（--old なら直す前のもの）
const rest = argv.filter((a, i) => !(oi >= 0 && (i === oi || i === oi + 1)));
const { shareBrowser, launch, fileUrl } = await import(pathToFileURL(path.join(ROOT, 'kit', 'browser.mjs')).href);
const { build } = await import(pathToFileURL(path.join(KIT_ROOT, 'kit', 'build.mjs')).href);
const { joinParts, encodeWav } = await import(pathToFileURL(path.join(ROOT, 'kit', 'core', 'audio-core.mjs')).href);
const { timingRecord } = await import(pathToFileURL(path.join(ROOT, 'kit', 'core', 'cast-timing.mjs')).href);
const { FORMAT } = await import(pathToFileURL(path.join(ROOT, 'kit', 'core', 'format.mjs')).href);
let CP = null;
try { CP = await import(pathToFileURL(path.join(KIT_ROOT, 'kit', 'core', 'cast-play.mjs')).href); } catch { CP = null; }
await shareBrowser();

const work = rest[0] ? path.resolve(rest[0]) : fs.mkdtempSync(path.join(os.tmpdir(), 'test-cast-player-'));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

let n = 0, fail = 0;
const t = async (name, fn) => {
  n++;
  try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e.message).split('\n').slice(0, 6).join('\n     ')); }
};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// ---------------------------------------------------------------- 作業フォルダ
// 区間の列 [[秒, 振幅], …] → 正弦波（tools/test-cast-timing.mjs と同じ）
function tones(list, sr = 44100) {
  const len = list.reduce((s, [d]) => s + Math.round(d * sr), 0), out = new Float32Array(len);
  let o = 0;
  for (const [d, a] of list) { const m = Math.round(d * sr); for (let i = 0; i < m; i++) out[o + i] = a * Math.sin((2 * Math.PI * 440 * i) / sr); o += m; }
  return out;
}
const LOUD = 0.3;
// PNG（w×h、1 色）
function crc32(buf) { let c, crc = 0xffffffff; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; crc = (crc >>> 8) ^ c; } return (crc ^ 0xffffffff) >>> 0; }
function png(w, h, [r, g, b, a]) {
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc32(td)); return Buffer.concat([len, td, c]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) raw.set([r, g, b, a], y * (w * 4 + 1) + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const CHARS = {
  bob: { name: { ja: 'ボブ', en: 'Bob' }, colour: 'term', look: { kind: 'face', style: 'round' } },
  alice: { name: 'アリス', colour: 'emph', look: { kind: 'face', style: 'drop' }, motion: { blink: { every: 0.4, spread: 0.3, for: 0.15 } }, credit: 'アリスの絵：試験', license: 'CC-BY-4.0' },
};
const LOG = `DECK.define("m-cast-log", class extends DECK.MotionElement {
  static steps = 0;
  render(k, t, ctx){ window.__castCtx = ctx.cast === undefined ? "absent" : ctx.cast; this.textContent = "log"; }
});
`;
const DECK_HTML = `<!DOCTYPE html>
<html lang="ja" data-theme="default">
<head><meta charset="utf-8"><title>キャラクターの試験</title></head>
<body>
<div id="stage">
<section class="slide noconcl" id="s-aaaaaa"><h2>一枚目</h2><div class="body"><p>本文</p><p data-step="1">次の点</p></div></section>
<section class="slide noconcl" id="s-bbbbbb"><h2>二枚目</h2><div class="body"><p>本文</p><m-cast-log style="display:block;height:20px"></m-cast-log></div></section>
<section class="slide noconcl" id="s-cccccc"><h2>三枚目</h2><div class="body"><p>音声のないスライド</p></div></section>
</div>
</body>
</html>
`;
const NARR = `## 一枚目 {#s-aaaaaa}
[0] Expert: {face:happy}こんにちは。
Novice: はい、よろしくお願いします。
[1] Expert: 次の点です。
## 二枚目 {#s-bbbbbb}
[0] Expert: 二枚目です。
## 三枚目 {#s-cccccc}
[0] Novice: 音声はありません。
`;
const A0 = joinParts([[tones([[0.3, LOUD], [0.2, 0], [0.3, LOUD]])], [tones([[0.5, LOUD]])]], 44100);
const A1 = { pcm: tones([[0.6, LOUD]]), dur: 0.6 };
const B0 = { pcm: tones([[0.8, LOUD]]), dur: 0.8 };
const DOC = { face: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e01', band: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e02', layers: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e03', none: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e04', faceLarge: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e05' };
// c：extensions.cast（null なら書かない）。o.embedAudio：音声を data URI で入れる。edit(ext)：組んだ後に deck-extensions の cast を書き換える
function make(name, c, o = {}) {
  const dir = path.join(work, name);
  const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); fs.writeFileSync(path.join(dir, rel), bytes); };
  put('deck.html', DECK_HTML);
  put('narration.md', o.narr || NARR);
  put('components/cast-log/index.js', LOG);
  const segs = {};
  for (const [key, a, turns] of [['s-aaaaaa:0', A0, A0.turns], ['s-aaaaaa:1', A1, null], ['s-bbbbbb:0', B0, null]]) {
    const w = encodeWav(a.pcm, 44100), file = `seg_${key.replace(/[^a-z0-9]/g, '_')}.wav`;
    put(`audio/${file}`, w);
    segs[key] = { file, dur: a.dur, cues: [], kind: 'recorded', inputHash: null, ...(turns ? { timing: timingRecord({ sha256: sha(w), turns }) } : {}) };
  }
  put('audio/manifest.json', JSON.stringify({ segments: segs }));
  for (const [p, col] of [['cast/carol/base.png', [200, 200, 255, 255]], ['cast/carol/eyes-open.png', [0, 0, 0, 255]], ['cast/carol/eyes-closed.png', [80, 80, 80, 255]],
    ['cast/carol/mouth-closed.png', [255, 0, 0, 255]], ['cast/carol/mouth-open.png', [0, 128, 0, 255]]]) put(p, png(4, 4, col));
  put(FORMAT.CONFIG_FILE, JSON.stringify({ docId: o.docId || DOC.none, ...(o.conf || {}), ...(c ? { extensions: { cast: c } } : {}) }));
  const out = path.join(dir, 'out', 'deck.html');
  const r = (o.build || build)(path.join(dir, 'deck.html'), { out, subset: false, ...(o.embedAudio ? { embedAudio: true } : {}) });
  let html = r.html;
  if (o.edit) {
    const re = /(<script type="application\/json" id="deck-extensions">)([\s\S]*?)(<\/script>)/;
    const m = html.match(re);
    const ext = JSON.parse(m[2]);
    o.edit(ext.cast);
    html = html.replace(re, (_, a, _b, z) => a + JSON.stringify(ext).replace(/</g, '\\u003c') + z);
  }
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, html);
  return { dir, out, html };
}
const CAST = (form, extra = {}) => ({ v: 1, form, characters: CHARS, roles: { expert: 'bob', novice: 'alice' }, ...extra });
const FACE = make('face', CAST('face'), { docId: DOC.face });
const BAND = make('band', CAST('band'), { docId: DOC.band });
const EMB = make('embed', CAST('face'), { embedAudio: true, docId: DOC.face });
const NOMOUTH = make('nomouth', CAST('face'), { edit: (c) => { for (const k of Object.keys(c.timing || {})) delete c.timing[k].mouth; } });
const BADSHA = make('badsha', CAST('face'), { embedAudio: true, edit: (c) => { for (const k of Object.keys(c.timing || {})) c.timing[k].audio = '0'.repeat(64); } });
const LAYERS = make('layers', { v: 1, form: 'face', characters: { ...CHARS, carol: { name: 'キャロル', colour: 'accent2', credit: 'キャロルの絵：試験', license: 'CC0-1.0',
  look: { kind: 'layers', size: [4, 4], layers: [{ part: 'base', images: { default: 'cast/carol/base.png' } }, { part: 'eyes', images: { open: 'cast/carol/eyes-open.png', closed: 'cast/carol/eyes-closed.png' } },
    { part: 'mouth', images: { closed: 'cast/carol/mouth-closed.png', open: 'cast/carol/mouth-open.png' } }] }, motion: { blink: { every: 0.5, spread: 0.2, for: 0.2 } } } },
roles: { expert: 'carol', novice: 'alice' } }, { docId: DOC.layers });
const NONE = make('none', null);
const extOf = (html) => JSON.parse(html.match(/<script type="application\/json" id="deck-extensions">([\s\S]*?)<\/script>/)?.[1] || 'null');

const b = await launch();
async function open(file, { query = '', ctx = null, viewport = { width: 1280, height: 720 }, reduced = false } = {}) {
  const c = ctx || await b.newContext({ viewport, reducedMotion: reduced ? 'reduce' : 'no-preference' });
  const page = await c.newPage();
  const errs = [];
  page.on('pageerror', (e) => errs.push(e.message));
  await page.goto(fileUrl(file) + query);
  await page.waitForFunction(() => window.DECK && window.DECK.ready, null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  page.errs = errs;
  page.ctx = c;
  return page;
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// 動画の画面：(i, k, t) を描いて、描いたキャラクターの様子
const frameAt = (page, i, k, tt) => page.evaluate(([i, k, tt]) => { DECK.seek(i, k, tt === null ? Infinity : tt); return DECK.castFrame(); }, [i, k, tt]);
const LEAD = 0.25;   // 音声のある段階の lead（kit/deck.js の T.lead）

// ---------------------------------------------------------------- 1. 計算
await t('cast-play: FNV-1a 32-bit and mulberry32 give the reference values; the blink seed is FNV-1a of "<id>\\n<slide key>"', () => {
  assert.ok(CP, 'kit/core/cast-play.mjs exists');
  assert.equal(CP.fnv1a32(''), 0x811c9dc5);
  assert.equal(CP.fnv1a32('a'), 0xe40c292c);
  assert.equal(CP.fnv1a32('foobar'), 0xbf9cf968);
  assert.equal(CP.fnv1a32('é'), CP.fnv1a32('é'));
  assert.notEqual(CP.fnv1a32('é'), CP.fnv1a32('é'.normalize('NFD')));
  const r = CP.mulberry32(1);
  assert.equal(r(), 0.6270739405881613);
  assert.equal(r(), 0.002735721180215478);
  assert.equal(CP.blinkSeed('bob', 's-aaaaaa'), CP.fnv1a32('bob\ns-aaaaaa'));
  assert.equal(CP.sha256Sync(new TextEncoder().encode('abc')), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});
await t('cast-play: blink starts after every × (1 + spread × (2u − 1)) from the slide start; half, closed for "for" seconds, half; Infinity and negative times are open', () => {
  const bl = { every: 4, spread: 0.5, for: 0.15 }, r = CP.mulberry32(CP.blinkSeed('bob', 's-x'));
  const first = 4 * (1 + 0.5 * (2 * r() - 1)), second = first + 4 * (1 + 0.5 * (2 * r() - 1));
  assert.ok(first >= 2 && first <= 6 && second - first >= 2 && second - first <= 6);
  const at = (x, half = true) => CP.eyesAt(bl, 'bob', 's-x', x, half);
  assert.equal(at(first - 0.01), 'open');
  assert.equal(at(first + 0.01), 'half');
  assert.equal(at(first + 0.01, false), 'open', 'without a half image the half phase stays open');
  assert.equal(at(first + CP.CAST_PLAY.half + 0.07), 'closed');
  assert.equal(at(first + CP.CAST_PLAY.half + 0.15 + 0.01), 'half');
  assert.equal(at(first + 2 * CP.CAST_PLAY.half + 0.15 + 0.01), 'open');
  assert.equal(at(second + 0.1), 'closed');
  assert.equal(at(Infinity), 'open');
  assert.equal(at(-1), 'open');
  assert.equal(CP.eyesAt(null, 'bob', 's-x', first + 0.1, true), CP.eyesAt({}, 'bob', 's-x', first + 0.1, true), 'defaults every 4, spread 0.5, for 0.15');
});
await t('cast-play: sway is a sine of slide time; speaking turn, mouth (intervals, 8 changes a second, still without timing) and expressions', () => {
  assert.deepEqual(CP.swayAt(null, 3), { x: 0, y: 0 });
  const s = CP.swayAt({ x: 2, y: 3, period: 4 }, 1);
  assert.ok(Math.abs(s.x - 2) < 1e-9 && Math.abs(s.y) < 1e-9);
  const T = [[0, 1], [1.2, 2]];
  assert.equal(CP.speakingTurn(T, 2, 0.5), 0);
  assert.equal(CP.speakingTurn(T, 2, 1.1), 0, 'between turns: the previous turn');
  assert.equal(CP.speakingTurn(T, 2, 1.5), 1);
  assert.equal(CP.speakingTurn(T, 2, null), 0);
  assert.equal(CP.speakingTurn(T, 3, 1.5), 0, 'turns that do not match the narration are not used');
  const M = [[0.1, 0.3], [1.3, 1.5]];
  assert.equal(CP.mouthOpen({ mouth: M, turns: T, n: 2, audioT: 0.2, speaking: true }), true);
  assert.equal(CP.mouthOpen({ mouth: M, turns: T, n: 2, audioT: 0.5, speaking: true }), false);
  assert.equal(CP.mouthOpen({ mouth: M, turns: T, n: 2, audioT: 0.2, speaking: false }), false, 'not while the audio is not playing');
  assert.equal(CP.mouthOpen({ turns: T, n: 2, audioT: 1.2 + 0.01, speaking: true }), true, '8 changes a second from the turn start: open');
  assert.equal(CP.mouthOpen({ turns: T, n: 2, audioT: 1.2 + 0.135, speaking: true }), false);
  assert.equal(CP.mouthOpen({ turns: T, n: 2, audioT: 1.2 + 0.26, speaking: true }), true);
  assert.equal(CP.mouthOpen({ turns: T, n: 2, audioT: 1.1, speaking: true }), false, 'not between turns');
  assert.equal(CP.mouthOpen({ n: 1, audioT: 0.01, speaking: true }), true, 'one turn without timing: the whole step is the turn');
  assert.equal(CP.mouthOpen({ n: 2, audioT: 0.01, speaking: true }), false, 'several turns without timing: the mouth does not move');
  const F = [[0, null, 'happy'], [1, 0, 'sad']];
  assert.equal(CP.faceAt(F, T, [1.6], 0.5, 0), 'happy');
  assert.equal(CP.faceAt(F, T, [1.6], 1.4, 1), 'neutral', 'before the boundary');
  assert.equal(CP.faceAt(F, T, [1.6], 1.7, 1), 'sad');
  assert.equal(CP.faceAt(F, T, [1.6], 2.1, 1), 'neutral', 'back to neutral after the turn');
  assert.equal(CP.faceAt(F, null, [], null, 0), 'happy', 'no audio playing: the turn start');
});

// ---------------------------------------------------------------- 2. 初めの様子・出し入れ・覚える
await t('initial state: face → characters on, lines off; band → both on; a file without cast has neither the layer nor the button', async () => {
  const p = await open(FACE.out);
  assert.deepEqual(await p.evaluate(() => [DECK.characters(), DECK.captions(), !!document.getElementById('deck-cast'), document.documentElement.classList.contains('cast-on'), !!document.querySelector('#dt-cb [data-b="cast"]')]), [true, false, true, true, true]);
  assert.equal(await p.evaluate(() => document.getElementById('deck-cast').getAttribute('aria-hidden')), 'true', 'hidden from assistive technology');
  const q = await open(BAND.out);
  assert.deepEqual(await q.evaluate(() => [DECK.characters(), DECK.captions()]), [true, true]);
  const z = await open(NONE.out);
  assert.deepEqual(await z.evaluate(() => [DECK.characters(), !!document.getElementById('deck-cast'), !!document.querySelector('#dt-cb [data-b="cast"]')]), [false, false, false]);
  assert.deepEqual([...p.errs, ...q.errs, ...z.errs], []);
  await p.ctx.close(); await q.ctx.close(); await z.ctx.close();
});
await t('k toggles the characters (and the toolbar button); both choices are remembered per file on this device; another file keeps its own', async () => {
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await open(FACE.out, { ctx });
  await p.keyboard.press('k');
  assert.deepEqual(await p.evaluate(() => [DECK.characters(), document.getElementById('deck-cast').hidden, document.querySelector('#dt-cb [data-b="cast"]').getAttribute('aria-pressed')]), [false, true, 'false']);
  await p.keyboard.press('s');
  await p.reload();
  await p.waitForFunction(() => window.DECK && window.DECK.ready);
  assert.deepEqual(await p.evaluate(() => [DECK.characters(), DECK.captions()]), [false, true], 'remembered after reopening');
  const q = await open(BAND.out, { ctx });
  assert.deepEqual(await q.evaluate(() => [DECK.characters(), DECK.captions()]), [true, true], 'the band file keeps its defaults');
  await q.evaluate(() => document.querySelector('#dt-cb [data-b="cast"]').click());
  assert.equal(await q.evaluate(() => DECK.characters()), false, 'the toolbar button toggles too');
  await p.keyboard.press('k');
  await p.reload();
  await p.waitForFunction(() => window.DECK && window.DECK.ready);
  assert.deepEqual(await p.evaluate(() => [DECK.characters(), DECK.captions()]), [true, true]);
  await ctx.close();
});
await t('embedding hosts read and set the preference "characters" (Player P8 prefs); the help lists k', async () => {
  const parent = path.join(path.dirname(FACE.out), 'host.html');
  fs.writeFileSync(parent, `<!DOCTYPE html><meta charset="utf-8"><iframe id="f" src="deck.html?embed=1" style="width:640px;height:360px"></iframe>
<script>window.got = []; addEventListener("message", (e) => { if (e.data && e.data.egatari) window.got.push(e.data); });
window.send = (m) => document.getElementById("f").contentWindow.postMessage(m, "*");</script>`);
  const ctx = await b.newContext({ viewport: { width: 800, height: 500 } });
  const page = await ctx.newPage();
  await page.goto(fileUrl(parent));
  await page.waitForFunction(() => window.got.some((m) => m.egatari === 'ready'), null, { timeout: 30000 });
  await page.evaluate(() => window.send({ egatari: 'prefs', id: 'p1', prefs: {} }));
  await page.waitForFunction(() => window.got.some((m) => m.egatari === 'prefs' && m.id === 'p1'));
  assert.equal(await page.evaluate(() => window.got.find((m) => m.id === 'p1').prefs.characters), true);
  await page.evaluate(() => window.send({ egatari: 'prefs', id: 'p2', prefs: { characters: false } }));
  await page.waitForFunction(() => window.got.some((m) => m.egatari === 'prefs' && m.id === 'p2'));
  assert.equal(await page.evaluate(() => window.got.find((m) => m.id === 'p2').prefs.characters), false);
  const fr = page.frames().find((f) => /embed=1/.test(f.url()));
  assert.equal(await fr.evaluate(() => DECK.characters()), false);
  await fr.evaluate(() => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true })));
  await page.waitForFunction(() => window.got.some((m) => m.egatari === 'prefs' && !m.id && m.prefs.characters === true));
  const help = await fr.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })); const h = document.getElementById('dt-help'); return h ? h.textContent : ''; });
  assert.ok(/k\s*キャラクター/.test(help), 'the help lists k: ' + help.slice(0, 200));
  await ctx.close();
});

// ---------------------------------------------------------------- 3. 話している役・口
const vt = (audioT) => LEAD + audioT;   // 段階の音声の秒 → 段階の時刻
await t('the speaking role is drawn strong and the other dimmed, following timing.turns; expressions from {face}', async () => {
  const p = await open(FACE.out, { query: '?mode=video' });
  const T = extOf(FACE.html).cast.timing['s-aaaaaa:0'].turns;
  const f1 = await frameAt(p, 0, 0, vt(T[0][0] + 0.1));
  assert.equal(f1.role, 'expert');
  assert.deepEqual([f1.chars.bob.dim, f1.chars.alice.dim], [false, true]);
  assert.equal(f1.chars.bob.expression, 'happy', '{face:happy} at the start of the first turn');
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#deck-cast .cast-char')].map((e) => [e.dataset.id, e.classList.contains('dim'), getComputedStyle(e).opacity])), [['bob', false, '1'], ['alice', true, '0.4']]);
  const f2 = await frameAt(p, 0, 0, vt(T[1][0] + 0.1));
  assert.equal(f2.role, 'novice');
  assert.deepEqual([f2.chars.bob.dim, f2.chars.alice.dim, f2.chars.alice.expression], [true, false, 'neutral']);
  const f0 = await frameAt(p, 0, 0, 0.05);
  assert.equal(f0.role, 'expert', 'before the audio: the first turn');
  const fc = await frameAt(p, 2, 0, 0.3);
  assert.equal(fc.role, 'novice', 'a step without audio: its first turn');
  await p.ctx.close();
});
await t('the mouth opens only within timing.mouth of the speaking turn; without mouth it changes 8 times a second; timing whose audio does not match is ignored', async () => {
  const p = await open(FACE.out, { query: '?mode=video' });
  const tm = extOf(FACE.html).cast.timing['s-aaaaaa:0'], T = tm.turns, M = tm.mouth;
  assert.ok(M && M.length >= 2, 'the build measured the mouth: ' + JSON.stringify(M));
  const inOpen = (M[0][0] + M[0][1]) / 2, gap = (M[0][1] + M[1][0]) / 2;
  assert.equal((await frameAt(p, 0, 0, vt(inOpen))).chars.bob.mouth, 'open');
  assert.equal((await frameAt(p, 0, 0, vt(gap))).chars.bob.mouth, 'closed', 'closed in the pause');
  assert.equal((await frameAt(p, 0, 0, vt(inOpen))).chars.alice.mouth, 'closed', 'only the speaking role moves its mouth');
  const late = await frameAt(p, 0, 0, vt(A0.dur + 0.3));
  assert.deepEqual([late.chars.bob.mouth, late.chars.alice.mouth], ['closed', 'closed'], 'closed after the audio');
  const q = await open(NOMOUTH.out, { query: '?mode=video' });
  const seq = [];
  for (const d of [0.01, 0.135, 0.26, 0.385]) seq.push((await frameAt(q, 0, 0, vt(T[1][0] + d))).chars.alice.mouth);
  assert.deepEqual(seq, ['open', 'closed', 'open', 'closed'], 'without mouth: 8 changes a second from the turn start');
  const r = await open(BADSHA.out, { query: '?mode=video' });
  const fb = await frameAt(r, 0, 0, vt(T[1][0] + 0.1));
  assert.equal(fb.role, 'expert', 'timing for other audio is ignored: without turns the first turn is highlighted');
  assert.equal(fb.chars.bob.mouth, 'closed', 'and with several turns and no timing the mouth does not move');
  const e = await open(EMB.out, { query: '?mode=video' });
  assert.equal((await frameAt(e, 0, 0, vt(T[1][0] + 0.1))).role, 'novice', 'embedded audio (data URI) whose sha256 matches: turns are used');
  for (const x of [p, q, r, e]) await x.ctx.close();
});

// ---------------------------------------------------------------- 4. 同じ (i, k, t) は同じ絵
await t('the same (i, k, t) gives the same frame: twice, in a second page, and with the video export\'s seek order (pixels of the layer too)', async () => {
  const p = await open(FACE.out, { query: '?mode=video' }), q = await open(FACE.out, { query: '?mode=video' });
  const pts = [[0, 0, 0.5], [0, 1, 0.31], [1, 0, 2.7], [2, 0, 5.2], [2, 0, 17.05], [0, 0, null]];
  for (const [i, k, tt] of pts) {
    const a = await frameAt(p, i, k, tt), a2 = await frameAt(p, i, k, tt), c = await frameAt(q, i, k, tt);
    const v = await q.evaluate(([i, k, tt]) => { if (k === 0 && i > 0) DECK.seek(i - 1, DECK.slides[i - 1]._max, Infinity); DECK.seek(i, k, tt === null ? Infinity : tt, k === 0 ? i - 1 : undefined); return DECK.castFrame(); }, [i, k, tt]);
    assert.deepEqual(a2, a, `twice (${i}, ${k}, ${tt})`);
    assert.deepEqual(c, a, `second page (${i}, ${k}, ${tt})`);
    assert.deepEqual(v, a, `video export seek order (${i}, ${k}, ${tt})`);
  }
  const shot = async (page) => { await page.evaluate(() => { DECK.seek(2, 0, 5.2); return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); }); return page.screenshot({ clip: { x: 0, y: 720 - 160, width: 1280, height: 160 } }); };
  assert.ok((await shot(p)).equals(await shot(q)), 'the same pixels in two pages');
  await p.ctx.close(); await q.ctx.close();
});
await t('blinking: the player blinks like the reference (slide time, seed per character and slide); different slides blink differently; slide time runs on across steps', async () => {
  const p = await open(FACE.out, { query: '?mode=video' });
  const tl = await p.evaluate(() => DECK.timeline());
  const d0 = tl.find((g) => g.key === 's-aaaaaa:0').dur;
  const f = await frameAt(p, 0, 1, 0);
  assert.ok(Math.abs(f.slideTime - d0) < 1e-6, `slide time at step 1 starts at the length of step 0 (${f.slideTime} vs ${d0})`);
  const before = await frameAt(p, 0, 0, d0 - 0.001);
  assert.ok(Math.abs(before.chars.bob.y - f.chars.bob.y) < 0.05, 'sway does not jump at the step change');
  const samples = async (i) => { const out = []; for (let x = 0; x < 40; x += 0.05) out.push((await frameAt(p, i, 0, x)).chars.alice.eyes); return out; };
  const ea = await samples(1), ec = await samples(2);
  const want = (slideKey) => { const out = []; for (let x = 0; x < 40; x += 0.05) out.push(CP.eyesAt(CHARS.alice.motion.blink, 'alice', slideKey, x, true)); return out; };
  assert.deepEqual(ea, want('s-bbbbbb'), 'slide 2 blinks like the reference');
  assert.deepEqual(ec, want('s-cccccc'), 'slide 3 blinks like the reference');
  assert.ok(ea.includes('closed') && ec.includes('closed'));
  assert.notDeepEqual(ea, ec, 'different slides blink differently');
  const bob = []; for (let x = 0; x < 40; x += 0.05) bob.push((await frameAt(p, 2, 0, x)).chars.bob.eyes);
  assert.notDeepEqual(bob, ec, 'characters do not blink in step');
  await p.ctx.close();
});

// ---------------------------------------------------------------- 5. 手で見ているとき・動きを減らす設定
await t('presenting: blinking keeps going after the step\'s length (slide time from the step start, t past its length)', async () => {
  const p = await open(FACE.out);
  await p.evaluate(() => DECK.go(2, 0, true));
  const len = (await p.evaluate(() => DECK.timeline())).find((g) => g.key === 's-cccccc:0').dur;
  await wait((len + 0.6) * 1000);
  const fr = await p.evaluate(async () => { const out = []; for (let j = 0; j < 30; j++){ out.push(DECK.castFrame()); await new Promise((r) => setTimeout(r, 40)); } return out; });
  assert.ok(fr[0].slideTime > len, `slide time ${fr[0].slideTime} past the step length ${len}`);
  assert.ok(fr[29].slideTime > fr[0].slideTime + 0.8, 'still running');
  assert.ok(fr.some((x) => x.chars.alice.eyes === 'closed'), 'alice (every 0.4 s) still blinks');
  for (const x of fr) assert.equal(x.chars.alice.eyes, CP.eyesAt(CHARS.alice.motion.blink, 'alice', 's-cccccc', x.slideTime, true), 'the same blink as the reference at that slide time');
  assert.ok(new Set(fr.map((x) => x.chars.bob.y)).size > 3, 'the drawn face sways');
  await p.ctx.close();
});
await t('prefers-reduced-motion: still images (eyes open, mouth closed, no sway); the speaking role is still drawn strong', async () => {
  const p = await open(FACE.out, { reduced: true });
  await p.evaluate(() => DECK.go(2, 0, true));
  const fr = await p.evaluate(async () => { const out = []; for (let j = 0; j < 30; j++){ out.push(DECK.castFrame()); await new Promise((r) => setTimeout(r, 50)); } return out; });
  for (const x of fr) for (const c of Object.values(x.chars)) assert.deepEqual([c.eyes, c.mouth, c.x, c.y], ['open', 'closed', 0, 0]);
  assert.equal(fr[0].role, 'novice');
  assert.deepEqual([fr[0].chars.alice.dim, fr[0].chars.bob.dim], [false, true]);
  await p.ctx.close();
});

// ---------------------------------------------------------------- 6. 出さない所・部品・動画
await t('not in print, not in the book face (book layout); shown again over the book with "view as slides"', async () => {
  const p = await open(FACE.out);
  await p.emulateMedia({ media: 'print' });
  assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('deck-cast')).display), 'none', 'print');
  await p.emulateMedia({ media: 'screen' });
  await p.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  assert.equal(await p.evaluate(() => getComputedStyle(document.getElementById('deck-cast')).display), 'none', 'while printing (beforeprint)');
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  assert.notEqual(await p.evaluate(() => getComputedStyle(document.getElementById('deck-cast')).display), 'none');
  const q = await open(FACE.out, { query: '?layout=flow' });
  assert.equal(await q.evaluate(() => document.documentElement.getAttribute('data-deck-layout')), 'book');
  assert.equal(await q.evaluate(() => getComputedStyle(document.getElementById('deck-cast')).display), 'none', 'book face');
  await p.ctx.close(); await q.ctx.close();
});
await t('components get ctx.cast {id: {name, colour, look}} with names in the document language and images as PNG/WebP data URIs; without cast there is no ctx.cast', async () => {
  const p = await open(LAYERS.out);
  await p.evaluate(() => DECK.go(1, 0, false));
  const c = await p.evaluate(() => { const x = window.__castCtx; return {v: JSON.parse(JSON.stringify(x)), frozen: Object.isFrozen(x) && Object.isFrozen(x.bob) && Object.isFrozen(x.carol.look)}; });
  assert.deepEqual(Object.keys(c.v).sort(), ['alice', 'bob', 'carol']);
  assert.deepEqual(c.v.bob, { name: 'ボブ', colour: 'term', look: { kind: 'face', style: 'round' } });
  assert.equal(c.v.alice.name, 'アリス');
  assert.ok(c.v.carol.look.layers.every((l) => Object.values(l.images).every((u) => /^data:image\/png;base64,/.test(u))));
  assert.ok(c.frozen, 'frozen');
  const q = await open(NONE.out);
  await q.evaluate(() => DECK.go(1, 0, false));
  assert.equal(await q.evaluate(() => window.__castCtx), 'absent');
  await p.ctx.close(); await q.ctx.close();
});
await t('video export without characters: ?mode=video&characters=0 leaves the space empty; tools/video.mjs passes --no-characters to render/render.mjs', async () => {
  const p = await open(FACE.out, { query: '?mode=video&characters=0' });
  assert.deepEqual(await p.evaluate(() => { DECK.seek(0, 0, 0.5); return [DECK.characters(), document.getElementById('deck-cast').hidden, DECK.castFrame()]; }), [false, true, null]);
  const q = await open(FACE.out, { query: '?mode=video' });
  assert.equal(await q.evaluate(() => DECK.characters()), true, 'video shows the characters by default');
  await p.ctx.close(); await q.ctx.close();
  const { videoPlan } = await import(pathToFileURL(path.join(ROOT, 'tools', 'video.mjs')).href);
  const file = path.join(work, 'x.ega.html');
  fs.writeFileSync(file, '');
  assert.deepEqual(videoPlan(file, { characters: false }).commands[0].slice(-1), ['--no-characters']);
  assert.ok(!videoPlan(file).commands[0].includes('--no-characters'));
  const src = fs.readFileSync(path.join(ROOT, 'render', 'render.mjs'), 'utf8');
  assert.ok(src.includes("'--no-characters'") && src.includes("'&characters=0'"), 'render/render.mjs reads --no-characters and opens the file with characters=0');
});
await t('band: the progress bar stays at the bottom edge of the window, over the band; the band\'s line text and heads end above it (also with a smaller window)', async () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 640, height: 360 }]) {
    const p = await open(BAND.out, { viewport });
    await p.evaluate(() => DECK.go(1, 0, false));
    const r = await p.evaluate(() => {
      const rect = (e) => { const x = e.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
      const bar = rect(document.getElementById('bar'));
      const lines = [...document.querySelectorAll('#deck-cap .cap-line')].map((e) => { const rg = document.createRange(); rg.selectNodeContents(e); const rs = [...rg.getClientRects()]; return { box: rect(e), textBottom: Math.max(...rs.map((x) => x.bottom)) }; });
      const heads = [...document.querySelectorAll('#deck-cast .cast-char')].map((e) => rect(e.querySelector('svg, .cast-layers')));
      return { bar, lines, heads, h: innerHeight, border: document.querySelector('#deck-cap .cap-line') && getComputedStyle(document.querySelector('#deck-cap .cap-line')).borderTopColor };
    });
    assert.ok(Math.abs(r.bar.b - r.h) < 0.5 && Math.abs(r.bar.b - r.bar.t - 3) < 0.5, `the bar is the 3 px line at the window's bottom edge (${JSON.stringify(r.bar)})`);
    assert.ok(r.lines.length >= 1, 'the line shows in the band');
    for (const l of r.lines) assert.ok(l.box.b <= r.bar.t + 0.01 && l.textBottom <= r.bar.t, `line above the bar (${viewport.width}: ${JSON.stringify(l)} vs ${r.bar.t})`);
    for (const h of r.heads) assert.ok(h.b <= r.bar.t + 0.01, `head above the bar (${viewport.width}: ${JSON.stringify(h)})`);
    for (const l of r.lines) for (const h of r.heads) assert.ok(l.box.r <= h.l + 0.01 || l.box.l >= h.r - 0.01, 'the line sits beside the heads, not over them');
    await p.ctx.close();
  }
});

await t('band: the line stays in the band while the toolbar is shown (no caption lift; face keeps the lift); resting on the toolbar keeps it shown; moved onto the band and still, it hides after the usual delay and uncovers the line', async () => {
  const p = await open(BAND.out);
  await p.evaluate(() => DECK.go(1, 0, false));
  const lineBox = () => p.evaluate(() => { const r = document.querySelector('#deck-cap .cap-line').getBoundingClientRect(); return { t: r.top, b: r.bottom, l: r.left, r: r.right, lift: document.documentElement.classList.contains('dt-cb-lift'), show: document.getElementById('dt-cb').classList.contains('show') }; });
  await p.mouse.move(640, 400); await p.mouse.move(640, 700);
  await wait(400);
  const a = await lineBox();
  assert.ok(a.show, 'the toolbar is shown');
  assert.ok(!a.lift && a.t >= 720 - 112 && a.b <= 720, `the line frame stays in the band (${JSON.stringify(a)})`);
  // マウスがツールバーの上で止まっている間は出たまま（ほかのファイルと同じ）。バーの上へ動かして止めると、いつもの時間で隠れて台詞が見える
  await p.mouse.move(640, 700);
  await wait(6000);   // 開いてから 5 秒と、止めてから 2.5 秒
  assert.ok((await lineBox()).show, 'pointer resting on the toolbar: the toolbar stays shown');
  await p.mouse.move(300, 660);
  await wait(3200);
  const c = await lineBox();
  assert.ok(!c.show, 'pointer moved onto the band and still: the toolbar hides after the delay');
  // 台詞は pointer-events:none なので、その点で一番上に描かれているものが帯でないこと（帯は隠れると透明で、押せない）
  const cover = await p.evaluate(([x, y]) => { const cb = document.getElementById('dt-cb'), e = document.elementFromPoint(x, y); return { onBar: !!(e && e.closest('#dt-cb')), opacity: getComputedStyle(cb).opacity }; }, [(c.l + c.r) / 2, (c.t + c.b) / 2]);
  assert.ok(!cover.onBar && cover.opacity === '0', `the line is uncovered (${JSON.stringify(cover)})`);
  await p.ctx.close();
  const q = await open(FACE.out);
  await q.keyboard.press('s');
  await q.evaluate(() => DECK.go(0, 0, false));
  await q.mouse.move(640, 400); await q.mouse.move(640, 700);
  await wait(400);
  assert.equal(await q.evaluate(() => document.documentElement.classList.contains('dt-cb-lift')), true, 'face: the captions still move up above the toolbar');
  await q.ctx.close();
});
await t('band with a left character: the small button that brings up the toolbar does not overlap the left head (1280×720 and 640×360); video keeps the head at 16 px', async () => {
  for (const viewport of [{ width: 1280, height: 720 }, { width: 640, height: 360 }]) {
    const p = await open(BAND.out, { viewport });
    const r = await p.evaluate(() => { const box = (e) => { const x = e.getBoundingClientRect(); return { l: x.left, r: x.right, t: x.top, b: x.bottom }; };
      return { h: box(document.getElementById('dt-handle')), head: box(document.querySelector('#deck-cast .cast-char[data-side="left"]')), line: box(document.getElementById('deck-cap')) }; });
    const meet = !(r.h.r <= r.head.l || r.h.l >= r.head.r || r.h.b <= r.head.t || r.h.t >= r.head.b);
    assert.ok(!meet, `${viewport.width}: handle ${JSON.stringify(r.h)} vs head ${JSON.stringify(r.head)}`);
    assert.ok(r.line.l >= r.head.r, 'the line stays right of the head');
    await p.ctx.close();
  }
  const v = await open(BAND.out, { query: '?mode=video' });
  assert.equal(await v.evaluate(() => { const s = document.getElementById('stage').getBoundingClientRect(); return Math.round(document.querySelector('#deck-cast .cast-char[data-side="left"]').getBoundingClientRect().left - s.left); }), 16);
  await v.ctx.close();
});

// ---------------------------------------------------------------- 7. 重ねた絵・クレジット・台詞
await t('layers: the visible image follows the state (eyes open/closed by the blink, mouth open within timing.mouth)', async () => {
  const p = await open(LAYERS.out, { query: '?mode=video' });
  const shown = () => p.evaluate(() => [...document.querySelectorAll('#deck-cast .cast-char[data-id="carol"] img')].filter((im) => im.style.visibility === 'visible').map((im) => im.src.slice(-24)));
  const srcOf = (f) => 'data:image/png;base64,' + fs.readFileSync(path.join(LAYERS.dir, f)).toString('base64');
  const want = (fs_) => fs_.map((f) => srcOf(f).slice(-24));
  let closedAt = null;
  for (let x = 0; x < 20 && closedAt === null; x += 0.05) if (CP.eyesAt({ every: 0.5, spread: 0.2, for: 0.2 }, 'carol', 's-cccccc', x, false) === 'closed') closedAt = x;
  await frameAt(p, 2, 0, closedAt);
  assert.deepEqual(await shown(), want(['cast/carol/base.png', 'cast/carol/eyes-closed.png', 'cast/carol/mouth-closed.png']));
  await frameAt(p, 2, 0, closedAt - 0.1);
  assert.deepEqual(await shown(), want(['cast/carol/base.png', 'cast/carol/eyes-open.png', 'cast/carol/mouth-closed.png']));
  const M = extOf(LAYERS.html).cast.timing['s-bbbbbb:0'].mouth;
  const fr = await frameAt(p, 1, 0, vt((M[0][0] + M[0][1]) / 2));
  assert.equal(fr.chars.carol.mouth, 'open');
  assert.ok((await shown()).includes(want(['cast/carol/mouth-open.png'])[0]));
  assert.deepEqual(fr.chars.carol.x + fr.chars.carol.y, 0, 'layers do not sway by default');
  await p.ctx.close();
});
await t('the file info (?) shows each character\'s credit and license; lines: band frames them in the character\'s colour, face puts the speaker\'s name first', async () => {
  const p = await open(LAYERS.out);
  const help = await p.evaluate(() => { document.dispatchEvent(new KeyboardEvent('keydown', { key: '?', bubbles: true })); return document.querySelector('#dt-help .dt-rights').textContent; });
  assert.ok(help.includes('キャラクター') && help.includes('キャロル：キャロルの絵：試験、ライセンス：CC0-1.0') && help.includes('アリス：アリスの絵：試験、ライセンス：CC-BY-4.0'), help);
  await p.ctx.close();
  const q = await open(BAND.out);
  await q.evaluate(() => DECK.go(0, 0, false));
  const band = await q.evaluate(() => { const e = document.querySelector('#deck-cap .cap-line'); return { name: !!e.querySelector('.cap-name'), border: getComputedStyle(e).borderTopColor, term: getComputedStyle(document.documentElement).getPropertyValue('--term').trim() }; });
  assert.equal(band.name, false, 'the head beside the line names the speaker');
  const probe = await q.evaluate((c) => { const d = document.createElement('div'); d.style.color = c; document.body.appendChild(d); const v = getComputedStyle(d).color; d.remove(); return v; }, band.term);
  assert.equal(band.border, probe, 'framed in the speaker\'s colour (bob: term)');
  await q.keyboard.press('k');
  assert.equal(await q.evaluate(() => document.querySelector('#deck-cap .cap-name') && document.querySelector('#deck-cap .cap-name').textContent), 'ボブ', 'characters hidden: the name comes first');
  await q.ctx.close();
  const r = await open(FACE.out);
  await r.keyboard.press('s');
  await r.evaluate(() => DECK.go(0, 0, false));
  const face = await r.evaluate(() => { const c = document.getElementById('deck-cap').getBoundingClientRect(); return { cap: DECK.caption(), l: c.left, r: c.right }; });
  assert.ok(face.cap.startsWith('ボブ'), 'face: the speaker\'s name first: ' + face.cap);
  assert.ok(face.l >= 160 && face.r <= 1280 - 160, `face: lines kept between the heads (${face.l}, ${face.r})`);
  await r.ctx.close();
  // 顔の大きさ large（§2 size）：頭は 320 px、台詞はその間に
  const L = await open(make('face-large', CAST('face', { size: 'large' }), { docId: DOC.faceLarge }).out);
  await L.keyboard.press('s');
  await L.evaluate(() => DECK.go(0, 0, false));
  const big = await L.evaluate(() => { const c = document.getElementById('deck-cap').getBoundingClientRect(), h = [...document.querySelectorAll('#deck-cast .cast-char')].map((e) => Math.round(e.getBoundingClientRect().width)); return { l: c.left, r: c.right, h }; });
  assert.deepEqual(big.h, [320, 320], 'large: the heads are 320 px');
  assert.ok(big.l >= 320 && big.r <= 1280 - 320, `large: lines kept between the heads (${big.l}, ${big.r})`);
  await L.ctx.close();
});

// ---------------------------------------------------------------- 話者ごとのキャラクター（§2 speakers、format 1.2）
await t('speakers: each declared speaker has a character; on a shared side the one that spoke last shows, before any the first that will; undeclared keys are ignored', async () => {
  const SPK = { v: 1, form: 'face', characters: { ...CHARS, chika: { name: 'チカ', colour: 'accent2', look: { kind: 'face', style: 'square' } }, dan: { name: 'ダン', colour: 'muted', look: { kind: 'face', style: 'round' } } },
    roles: { expert: 'bob', novice: 'alice' }, speakers: { okawa: 'chika', facilitator: 'dan', gone: 'dan' } };
  const narr = `@speaker okawa expert 大川\n@speaker yu novice ユウ\n\n## 一枚目 {#s-aaaaaa}\n[0] ユウ: はい。\n[1] 大川: 次です。\n## 二枚目 {#s-bbbbbb}\n[0] Facilitator: 進めます。\n## 三枚目 {#s-cccccc}\n[0] Expert: 役の人です。\n`;
  const made = make('speakers', SPK, { narr, docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e06' });
  assert.ok(/data-cast="face left right"/.test(made.html));
  const p = await open(made.out, { query: '?mode=video&captions=1' });
  const at = async (i, k) => { const f = await frameAt(p, i, k, 0.5); return Object.keys(f.chars).sort().map((id) => id + (f.chars[id].dim ? '-' : '+')).join(' '); };
  assert.equal(await at(0, 0), 'alice+ chika-', 'before anyone on the right has spoken: the first that will; yu is not listed, so the questioner role\'s character');
  assert.equal(await at(0, 1), 'alice- chika+');
  assert.equal(await at(1, 0), 'alice- dan+', 'facilitator without a declared speaker');
  assert.equal(await at(2, 0), 'alice- bob+', 'the role\'s character');
  assert.equal(await at(0, 1), 'alice- chika+', 'the same after going back');
  assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('#deck-cast .cast-char')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.dataset.id).sort()), ['alice', 'chika'], 'one head per side is drawn');
  const sig = await p.evaluate(() => DECK.castStep('s-aaaaaa:0').shown);
  assert.equal(sig.length, 1);
  assert.equal(p.errs.length, 0, p.errs.join('; '));
  await p.screenshot({ path: path.join(work, 'speakers.png') });
  await p.ctx.close();
  const r = await open(made.out);
  await r.keyboard.press('s');
  await r.evaluate(() => DECK.go(0, 1, false));
  const cap = await r.evaluate(() => DECK.caption());
  assert.ok(cap.startsWith('大川') && !cap.includes('チカ'), 'the declared name, not the character\'s: ' + cap);
  await r.ctx.close();
  // 役が expert だけでも、novice の側の話者にキャラクターがあれば左もあける
  const one = make('speakers-one', { ...SPK, roles: { expert: 'bob' }, speakers: { yu: 'alice' } }, { narr, docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e07' });
  assert.ok(/data-cast="face left right"/.test(one.html));
});

// ---------------------------------------------------------------- 8. 顔のパーツ（facePart）
// cast-face はパーツ集 2.26.0 から（2.26.1 で 1.0.1。components2.lock.json の既定のカタログ。vendor/components の写し）。
// cast-face のないカタログは 2.25.1 を固定して確かめる（componentsCatalogue: "2.25.1"）
const LOCK2 = JSON.parse(fs.readFileSync(path.join(KIT_ROOT, 'components2.lock.json'), 'utf8'));
const FACE_V = LOCK2.catalogues[LOCK2.default].parts['cast-face'];
const NO_FACE_CAT = '2.25.1';
await t('facePart: the default catalogue has cast-face and the pinned older one does not', () => {
  assert.ok(FACE_V, `cast-face in the default catalogue ${LOCK2.default}`);
  assert.ok(LOCK2.catalogues[NO_FACE_CAT] && !('cast-face' in LOCK2.catalogues[NO_FACE_CAT].parts), `no cast-face in ${NO_FACE_CAT}`);
});
const P2 = { componentsCatalogue: '2' };
const PF = make('face-part', CAST('face'), { conf: P2 });
const PN = make('face-none', CAST('face'), { conf: { componentsCatalogue: NO_FACE_CAT } });
const PL = make('face-layers-only', { v: 1, form: 'face', characters: { carol: { name: 'キャロル', colour: 'accent2', credit: 'c', license: 'CC0-1.0',
  look: { kind: 'layers', size: [4, 4], layers: [{ part: 'base', images: { default: 'cast/carol/base.png' } }] } } }, roles: { expert: 'carol' } }, { conf: P2 });
const partIds = (html) => [...html.matchAll(/<script data-egatari-part="([^"]+)">/g)].map((m) => m[1]);

await t('facePart: with cast-face in the selected catalogue, the build writes it (no element part needs it) and names it in deck-extensions only', () => {
  assert.equal(extOf(PF.html).cast.facePart, `cast-face@${FACE_V}`);
  assert.ok(partIds(PF.html).includes(`cast-face@${FACE_V}`), partIds(PF.html).join(','));
  assert.ok(/<script data-egatari-registry>/.test(PF.html), 'the registry is written');
  const r = build(path.join(PF.dir, 'deck.html'), { subset: false });
  const rec = r.stats.parts.find((p) => p.name === 'cast-face');
  assert.ok(rec && rec.version === FACE_V && rec.source === 'registry' && !rec.tag, 'recorded in stats.parts (index.components)');
  assert.equal(r.cast.facePart, undefined, 'the index\'s cast carries no facePart');
  assert.equal(r.castFacePart, `cast-face@${FACE_V}`);
  assert.equal(extOf(PN.html).cast.facePart, undefined, `a catalogue without cast-face (${NO_FACE_CAT}): no facePart`);
  assert.ok(!partIds(PN.html).some((id) => id.startsWith('cast-face@')));
  assert.ok(!partIds(PL.html).some((id) => id.startsWith('cast-face@')) && extOf(PL.html).cast.facePart === undefined, 'no drawn look: the part is not written');
  assert.ok(!partIds(FACE.html).some((id) => id.startsWith('cast-face@')) && extOf(FACE.html).cast.facePart === undefined, 'parts library 1: unchanged');
});
await t('facePart in an Egatari file: deck-extensions names the part, the index records it in components and keeps facePart out of extensions.cast', async () => {
  const { exportPortable } = await import(pathToFileURL(path.join(KIT_ROOT, 'kit', 'core', 'portable.mjs')).href);
  const { nodeEnv } = await import(pathToFileURL(path.join(KIT_ROOT, 'kit', 'build.mjs')).href);
  const r = await exportPortable(nodeEnv, path.join(PF.dir, 'deck.html'), { fromFolder: false });
  assert.equal(extOf(r.html).cast.facePart, `cast-face@${FACE_V}`);
  const ix = r.index;
  assert.ok(ix.components.some((c) => c.name === 'cast-face' && c.version === FACE_V && !c.tag), JSON.stringify(ix.components.map((c) => c.name)));
  assert.equal(ix.extensions.cast.facePart, undefined);
});
await t('facePart: the player draws drawn looks with the part (.cast-face, set reaches it); without it, its own face (.cast-temp)', async () => {
  const p = await open(PF.out, { query: '?mode=video' });
  const st = await p.evaluate((id) => { const v = egatariParts.get(id); return { make: typeof (v && v.make), frozen: Object.isFrozen(v), faces: document.querySelectorAll('#deck-cast .cast-face').length, temps: document.querySelectorAll('#deck-cast .cast-temp').length,
    keys: Object.keys(egatariParts), unknown: egatariParts.get('cast-face@9.9.9'), bad: egatariParts.get(42) }; }, `cast-face@${FACE_V}`);
  assert.deepEqual(st, { make: 'function', frozen: true, faces: 2, temps: 0, keys: ['define'], unknown: null, bad: null });
  const M = extOf(PF.html).cast.timing['s-bbbbbb:0'].mouth;
  const fr = await frameAt(p, 1, 0, vt((M[0][0] + M[0][1]) / 2));
  assert.equal(fr.chars.bob.mouth, 'open');
  assert.equal(await p.evaluate(() => document.querySelector('#deck-cast .cast-char[data-id="bob"] .cast-face').getAttribute('data-mouth')), 'open', 'set(eye, open, expr) reaches the part');
  const box = await p.evaluate(() => { const r = document.querySelector('#deck-cast .cast-char[data-id="bob"] .cast-face').getBoundingClientRect(), q = document.querySelector('#deck-cast .cast-char[data-id="bob"] .cast-sway').getBoundingClientRect(); return [Math.round(r.width), Math.round(q.width)]; });
  assert.ok(box[0] > 0 && box[0] === box[1], 'kit/cast.css sizes .cast-face like .cast-temp: ' + box);
  assert.deepEqual(p.errs, []);
  await p.ctx.close();
  const q = await open(PN.out);
  assert.deepEqual(await q.evaluate(() => [document.querySelectorAll('#deck-cast .cast-face').length, document.querySelectorAll('#deck-cast .cast-temp').length, typeof egatariParts.get]), [0, 2, 'function']);
  await q.ctx.close();
});
await t('facePart: null from get, a throwing make or set, an unknown or malformed facePart all fall back to the player\'s own face', async () => {
  const id = `cast-face@${FACE_V}`;
  const variant = (name, fn) => { const f = path.join(PF.dir, 'out', name + '.html'); fs.writeFileSync(f, fn(PF.html)); return f; };
  const extRe = /(<script type="application\/json" id="deck-extensions">)([\s\S]*?)(<\/script>)/;
  const withPart = (v) => (h) => h.replace(extRe, (_, a, m, z) => { const e = JSON.parse(m); e.cast.facePart = v; return a + JSON.stringify(e).replace(/</g, '\\u003c') + z; });
  const partCode = (fn) => (h) => h.replace(/(<script data-egatari-part="cast-face@[^"]+">)([\s\S]*?)(<\/script>)/, (_, a, c, z) => a + fn(c) + z);
  const cases = {
    unknown: withPart('cast-face@9.9.9'),
    malformed: withPart('cast face'),
    'make-throws': partCode((c) => c.replace('function make(style, opts){', 'function make(style, opts){ throw new Error("x");')),
    'no-make': partCode((c) => c.replace('return Object.freeze({make: make,', 'return Object.freeze({mk: make,')),
  };
  for (const [name, fn] of Object.entries(cases)) {
    const p = await open(variant(name, fn));
    assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('#deck-cast .cast-face').length, document.querySelectorAll('#deck-cast .cast-temp').length]), [0, 2], name);
    await p.ctx.close();
  }
  // set が投げる：最初の set（見せたとき）で自分の顔に替わる
  const p = await open(variant('set-throws', partCode((c) => c.replace('function set(eyeState, open, expr){', 'var calls = 0; function set(eyeState, open, expr){ if (calls++) throw new Error("x");'))), { query: '?mode=video' });
  await frameAt(p, 0, 0, 0.5);
  await frameAt(p, 0, 0, 0.6);
  assert.deepEqual(await p.evaluate(() => [document.querySelectorAll('#deck-cast .cast-face').length, document.querySelectorAll('#deck-cast .cast-temp').length]), [0, 2], 'set throws');
  assert.ok(id && p.errs.length === 0, p.errs.join('; '));
  await p.ctx.close();
});

await b.close();
console.log(`\n${n - fail}/${n} passed`);
process.exitCode = fail ? 1 : 0;
