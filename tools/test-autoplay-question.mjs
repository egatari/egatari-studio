// 問いで止まる自動再生（docs/contract.md §5）：答えを出すステップの手前で止まり、再生か → で続く。答えなくても進める
// test-all: serial（自動再生：短い段階を実時間で流して、止まる位置と予約した音を見る。ほかと重ねずに走らせる）
//   node tools/test-autoplay-question.mjs [作業フォルダ] [--shots] [--webkit]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl } from '../kit/browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2), SHOTS = args.includes('--shots');
const work = path.resolve(args.find((a) => !a.startsWith('--')) || fs.mkdtempSync(path.join(os.tmpdir(), 'test-question-')));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };
const J = (x) => JSON.stringify(x);
const TEXT = { ja: '問いで止まりました。答えたら、再生で続きへ', en: 'Paused for a question. Answer it, then press Play.' };

// ---------------------------------------------------------------- 教材
const json = (o) => `<script type="application/json">${J(o)}</script>`;
const predict = (attrs = '') => `<m-predict ${attrs} style="height:330px" aria-label="q">${json({ question: 'Which falls first?', choices: [{ label: 'Heavy' }, { label: 'Light' }, { label: 'Same' }], answer: 2, counts: [14, 3, 9] })}</m-predict>`;
const numeric = (attrs = '') => `<m-numeric ${attrs} style="height:200px" aria-label="q">${json({ question: '3 cm cube volume?', answer: 27, unit: 'cm³' })}</m-numeric>`;
const order = (attrs = '') => `<m-order ${attrs} style="height:300px" aria-label="q">${json({ question: 'Oldest first', items: ['Jomon', 'Yayoi', 'Kofun'] })}</m-order>`;
const SLIDES = [
  ['q-predict', predict()],                                                               // 0 1 | 2
  ['q-numeric', numeric() + '<m-probe sound-events style="display:block;width:300px;height:60px"></m-probe>'],   // 0 | 1（答えのステップの頭で音が鳴る）
  ['q-order', '<p data-step="1">First</p>' + order('data-from="2"')],                       // 0 1 | 2（途中から始まるパーツ）
  ['q-two', numeric() + order('data-from="2"')],                                            // 0 | 1 | 2
  ['q-steps', predict('answer-step="2" steps="3"')],                                      // 0 1 | 2 3
  ['q-shown', `<div data-step="1">${numeric()}</div>`],                                     // 0 1（パーツと答えが同時に出る：止まらない）
  ['q-static', numeric(), 'static'],                                                       // 0（最初から答えの前の姿だけ：止まらない）
  ['q-end', '<p data-step="1">End</p>'],                                                    // 0 1
];
const STOPS = ['q-predict:1', 'q-numeric:0', 'q-order:1', 'q-two:0', 'q-two:1', 'q-steps:1'];
const DUR = 0.4;
const setJson = (h, id, v) => h.replace(new RegExp(`(<script type="application/json" id="${id}">)([\\s\\S]*?)(</script>)`), (m, a, j, b) => a + J(v) + b);
function wav(sec, rate = 8000) {
  const n = Math.round(sec * rate), b = Buffer.alloc(44 + n * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(n * 2, 40);
  return b;
}
function make(lang) {
  const dir = path.join(work, lang);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'tools/fixtures/parts2'), dir, { recursive: true });
  for (const f of ['narration.md', 'timeline.json']) fs.rmSync(path.join(dir, f), { force: true });
  fs.writeFileSync(path.join(dir, 'egatari.json'), J({ componentsCatalogue: '2' }));
  fs.writeFileSync(path.join(dir, 'narration.md'), '## q-predict {#q-predict}\n[0] Which one falls first?\n[1] Count the votes, then choose one.\n[2] They fall together.\n');
  fs.writeFileSync(path.join(dir, 'deck.html'), `<!DOCTYPE html>
<html lang="${lang}" data-theme="default"><head><meta charset="utf-8"><title>Questions</title></head><body><div id="stage">
${SLIDES.map(([id, body, cls]) => `<section class="slide${cls ? ' ' + cls : ''}" id="${id}"><h2>${id}</h2><div class="body">${body}</div></section>`).join('\n')}
</div></body></html>
`);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(dir, 'deck.html')], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  const out = path.join(dir, 'out'), html = fs.readFileSync(path.join(out, 'deck.html'), 'utf8');
  const keys = SLIDES.flatMap(([id]) => [0, 1, 2, 3].map((k) => `${id}:${k}`));
  const short = setJson(html, 'deck-timing', Object.fromEntries(keys.map((k) => [k, { dur: DUR, hold: 0, lead: 0, pad_after: 0 }])));
  fs.writeFileSync(path.join(out, 'short.html'), short);
  fs.writeFileSync(path.join(out, 'voice.wav'), wav(0.8));
  // 声のある写し：最初のスライドの各ステップに 0.8 秒
  fs.writeFileSync(path.join(out, 'audio.html'), setJson(html, 'deck-audio', Object.fromEntries([0, 1, 2].map((k) => [`q-predict:${k}`, { src: 'voice.wav', dur: 0.8 }]))));
  fs.writeFileSync(path.join(out, 'host.html'), `<!doctype html><meta charset="utf-8"><body><iframe id="f" allow="autoplay" style="width:960px;height:540px"></iframe><script>
window.msgs = []; var f = document.getElementById('f');
addEventListener('message', function(e){ if (e.source === f.contentWindow) window.msgs.push(e.data); });
window.send = function(m){ f.contentWindow.postMessage(m, '*'); };
window.load = function(q){ window.msgs = []; f.src = 'short.html?embed=1' + q; };
</script></body>`);
  return out;
}
const out = { ja: make('ja'), en: make('en') };

let browser;
if (args.includes('--webkit')) browser = await (await import('playwright-core')).webkit.launch();
else browser = await launch();
const errors = [];
const SOUND = () => {
  window.__voices = [];
  class AudioContext {
    constructor() { this.state = 'suspended'; this.sampleRate = 48000; this.destination = {}; }
    get currentTime() { return performance.now() / 1000; }
    resume() { return Promise.resolve().then(() => { this.state = 'running'; }); }
    createOscillator() { const v = {}; window.__voices.push(v); return { frequency: { setValueAtTime() {} }, connect() {}, disconnect() {}, start(t) { v.start = t; }, stop() {} }; }
    createGain() { return { connect() {}, disconnect() {}, gain: { setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {}, cancelScheduledValues() {} } }; }
  }
  window.AudioContext = AudioContext; window.webkitAudioContext = AudioContext;
};
const LOG = () => {
  window.__log = [];
  document.addEventListener('deck:pos', (e) => { const k = e.detail.key; if (window.__log[window.__log.length - 1] !== k) window.__log.push(k); });
};
async function open(file, q = '', init = []) {
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await c.newPage();
  p.on('pageerror', (e) => errors.push(`${path.basename(file)}${q}: ${e.message}`));
  for (const f of init) await p.addInitScript(f);
  await p.addInitScript(LOG);
  await p.goto(fileUrl(file) + q);
  await p.waitForFunction(() => window.DECK && DECK.ready);
  return p;
}
const st = (p) => p.evaluate(() => { const w = document.getElementById('dt-wait'); return { key: DECK.state().key, playing: DECK.playing(), text: w ? w.textContent : null, seen: !!(w && w.checkVisibility() && w.getBoundingClientRect().height > 0) }; });
const paused = (p) => p.waitForFunction(() => !DECK.playing(), null, { timeout: 20000 });
const go = (p, id, k) => p.evaluate(([id, k]) => DECK.go(DECK.slides.findIndex((s) => s.id === id), k, false), [id, k]);

// ---------------------------------------------------------------- 1. 始めから終わりまで：止まる位置・札・再生で続く
for (const [name, rate] of [['1x', 1], ['2x', 2]]) {
  const p = await open(path.join(out.ja, 'short.html'), '?layout=slides');
  await p.evaluate((r) => DECK.rate(r), rate);
  await p.keyboard.press('a');
  const stops = [], labels = [];
  for (let n = 0; n < 12; n++) {
    await paused(p); await p.waitForTimeout(60);
    const s = await st(p);
    if (s.key === 'q-end:1') { ok(s.text === '' && !s.seen, `${name}: no label at the end of the file`); break; }
    stops.push(s.key); labels.push(s.seen && s.text === TEXT.ja);
    if (SHOTS && rate === 1) { await p.waitForTimeout(400); await p.screenshot({ path: path.join(work, `stop-${s.key.replace(':', '-')}.png`) }); }
    await p.keyboard.press('a'); await p.waitForTimeout(30);
    const t = await st(p);
    if (!(t.playing && t.text === '' && t.key !== s.key)) ok(false, `${name}: a goes on from ${s.key} at the answer step without the label (${J(t)})`);
  }
  ok(J(stops) === J(STOPS), `${name}: stops before each answer, and only there (${stops.join(' ')})`);
  ok(labels.length === STOPS.length && labels.every(Boolean), `${name}: the label is shown at every stop`);
  const log = await p.evaluate(() => window.__log);
  ok(new Set(log).size === log.length && log.includes('q-predict:2') && log.includes('q-shown:1'), `${name}: every step is played once, no step is replayed (${log.length} steps)`);
  await p.context().close();
}

// ---------------------------------------------------------------- 2. 手で送る・止まった後に戻る・読み上げの札・英語
{
  const p = await open(path.join(out.en, 'short.html'), '?layout=slides');
  await p.keyboard.press('a'); await paused(p); await p.waitForTimeout(60);
  let s = await st(p);
  const a = await p.evaluate(() => { const w = document.getElementById('dt-wait'); return { role: w.getAttribute('role'), live: w.getAttribute('aria-live'), bar: document.getElementById('dt-cb').classList.contains('show'), play: document.querySelector('#dt-cb [data-b="auto"]').getAttribute('aria-label'), focus: document.activeElement === document.body }; });
  ok(s.key === 'q-predict:1' && s.text === TEXT.en, `en: the label (${J(s)})`);
  ok(a.role === 'status' && a.live === 'polite' && a.bar && a.play === 'Play' && a.focus, `the label is a polite status, the toolbar shows Play and the focus does not move (${J(a)})`);
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(700);
  s = await st(p);
  ok(s.key === 'q-predict:2' && !s.playing && s.text === '', `→ shows the answer and stays paused (${J(s)})`);
  await p.keyboard.press('ArrowLeft'); await p.keyboard.press('a'); await p.waitForTimeout(100);
  s = await st(p);
  ok(s.key === 'q-predict:1' && s.playing, `after coming back by hand, play plays the question step itself (${J(s)})`);
  await paused(p); s = await st(p);
  ok(s.key === 'q-predict:1' && s.text === TEXT.en, 'and stops at its end again');
  // 答えても、自動では続かない
  await p.click('m-predict .pd-pick >> nth=2'); await p.waitForTimeout(700);
  s = await st(p);
  ok(s.key === 'q-predict:1' && !s.playing && s.text === TEXT.en, `choosing an answer does not start playback (${J(s)})`);
  // 発表者ビューのボタンも止まった表示になり、a で続く
  const pres = p.context().waitForEvent('page');
  await p.evaluate(() => document.activeElement && document.activeElement.blur());
  await p.keyboard.press('p');
  const v = await pres; await v.waitForLoadState('load');
  await v.waitForFunction(() => /^▶/.test(document.getElementById('pv-auto').textContent), null, { timeout: 5000 });
  await go(p, 'q-numeric', 0);
  await v.click('#pv-auto');
  await p.waitForFunction(() => DECK.playing(), null, { timeout: 5000 });
  await paused(p);
  await v.waitForFunction(() => /^▶/.test(document.getElementById('pv-auto').textContent), null, { timeout: 5000 });
  ok((await st(p)).key === 'q-numeric:0', 'presenter view: its autoplay stops at the question and the button shows it');
  await v.click('#pv-auto');
  await p.waitForFunction(() => DECK.state().key !== 'q-numeric:0', null, { timeout: 5000 });
  ok(true, 'presenter view: its button goes on');
  await p.context().close();
}

// ---------------------------------------------------------------- 3. 音：答えのステップの効果音は、止まっている間に鳴らず、続けたら鳴る。声は最後まで流れてから止まり、鳴らし直さない
{
  const p = await open(path.join(out.ja, 'short.html'), '?layout=slides', [SOUND]);
  await go(p, 'q-numeric', 0);
  await p.keyboard.press('a'); await paused(p); await p.waitForTimeout(500);
  ok(await p.evaluate(() => window.__voices.length) === 0, 'the sounds of the answer step are not scheduled while it waits');
  await p.keyboard.press('a'); await p.waitForTimeout(250);
  const n = await p.evaluate(() => window.__voices.length);
  ok(n > 0, `they sound when playback goes on (${n} voices)`);
  await p.context().close();

  const a = await open(path.join(out.ja, 'audio.html'), '?layout=slides', [() => {
    window.__plays = [];
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () { window.__plays.push({ key: DECK.state().key, at: performance.now() }); return play.call(this); };
    document.addEventListener('deck:wait', (e) => { if (e.detail.on) window.__waitAt = performance.now(); });
  }]);
  await go(a, 'q-predict', 1);
  await a.keyboard.press('a'); await paused(a);
  const r = await a.evaluate(() => ({ plays: window.__plays, wait: window.__waitAt }));
  ok(r.plays.length === 1 && r.wait - r.plays[0].at >= 780, `with narration: stops after the step's audio has played (${Math.round(r.wait - r.plays[0].at)} ms)`);
  await a.keyboard.press('a'); await a.waitForFunction(() => window.__plays.length > 1, null, { timeout: 5000 });
  ok(await a.evaluate(() => window.__plays[1].key) === 'q-predict:2', 'going on plays the audio of the answer step, not the finished one');
  await a.context().close();
}

// ---------------------------------------------------------------- 4. 動画では止まらない・長さも同じ
{
  const p = await open(path.join(out.ja, 'short.html'), '?mode=video');
  const total = await p.evaluate(() => DECK.timeline().reduce((n, g) => n + g.dur, 0));
  const t0 = Date.now();
  await p.evaluate(() => DECK.autoplay(true)); await paused(p);
  const dt = (Date.now() - t0) / 1000, s = await st(p);
  ok(s.key === 'q-end:1' && !s.text && dt > total - 0.3 && dt < total + 1.5, `video plays to the end without stopping (${dt.toFixed(1)} s of ${total.toFixed(1)} s)`);
  await p.context().close();
}

// ---------------------------------------------------------------- 5. 札の置き場所：字幕と重ならない・「スライドで見る」の重ねの上にも見える
{
  const p = await open(path.join(out.ja, 'short.html'), '?layout=slides&captions=1');
  await p.keyboard.press('a'); await paused(p); await p.waitForTimeout(500);
  const box = () => p.evaluate(() => { const r = (e) => { const b = e && e.getBoundingClientRect(); return b ? { top: b.top, bottom: b.bottom, left: b.left, right: b.right } : null; };
    return { wait: r(document.getElementById('dt-wait')), cap: r(document.querySelector('#deck-cap .cap-line')), bot: r(document.querySelector('#deck-ov .dx-ovbot')) }; });
  let b = await box();
  ok(b.cap && b.cap.bottom > b.cap.top && b.cap.bottom <= b.wait.top + 0.5, `captions: the caption stays above the label (${J(b)})`);
  await p.keyboard.press('ArrowLeft'); await p.evaluate(() => { DECK.captions(false); DECK.panes.layout('book'); });
  await p.waitForSelector('#deck-text .dx-tbox', { timeout: 5000 });
  await p.click('#deck-text .dx-tbox >> nth=1');
  await p.waitForSelector('#deck-ov .dx-ovplay', { timeout: 5000 });
  await p.click('#deck-ov .dx-ovplay');
  await p.waitForFunction(() => DECK.playing(), null, { timeout: 5000 });
  await paused(p); await p.waitForTimeout(100);
  if (SHOTS) await p.screenshot({ path: path.join(work, 'overlay.png') });
  b = await box(); const s = await st(p);
  const top = await p.evaluate(() => { const w = document.getElementById('dt-wait'), r = w.getBoundingClientRect(); w.style.pointerEvents = 'auto'; const e = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); w.style.pointerEvents = ''; return e === w; });
  ok(s.seen && s.text === TEXT.ja && top && b.bot && b.wait.bottom <= b.bot.top, `Watch on slides: the label is on top, above the overlay's buttons (${J({ s, top, b })})`);
  await p.click('#deck-ov .dx-ovplay'); await p.waitForTimeout(100);
  const g = await st(p);
  ok(g.playing && g.key !== s.key && g.text === '', `and its play button goes on (${J(g)})`);
  await p.context().close();
}

// ---------------------------------------------------------------- 6. 埋め込み（Player P8）
{
  const c = await browser.newContext({ viewport: { width: 1200, height: 800 } }), h = await c.newPage();
  h.on('pageerror', (e) => errors.push(`host: ${e.message}`));
  await h.goto(fileUrl(path.join(out.ja, 'host.html')));
  for (const q of ['', '&controls=0']) {
    await h.evaluate((x) => window.load(x), q);
    await h.waitForFunction(() => window.msgs.some((m) => m && m.egatari === 'position'), null, { timeout: 20000 });
    await h.evaluate(() => { window.msgs = []; window.send({ egatari: 'play' }); });
    await h.waitForFunction(() => window.msgs.some((m) => m.egatari === 'state' && m.playing === false), null, { timeout: 10000 });
    await h.waitForTimeout(60);
    const ms = await h.evaluate(() => window.msgs.filter((m) => ['stepEnded', 'state', 'ended'].includes(m.egatari)).map((m) => m.egatari + (m.egatari === 'state' ? ':' + m.playing : m.stepKey === undefined ? '' : ':' + m.stepKey)));
    ok(J(ms) === J(['state:true', 'stepEnded:0', 'stepEnded:1', 'state:false']), `embed${q}: stepEnded, then state (paused), no ended (${ms.join(' ')})`);
    const f = h.frames().find((x) => x.url().includes('embed=1'));
    const s = await f.evaluate(() => { const w = document.getElementById('dt-wait'); return w ? w.textContent : ''; });
    ok(s === (q ? '' : TEXT.ja), `embed${q}: ${q ? 'no label and nothing announced without the controls' : 'the label is shown'} (${J(s)})`);
    await h.evaluate(() => window.send({ egatari: 'play' }));
    await h.waitForFunction(() => window.msgs.some((m) => m.egatari === 'position' && m.slideKey === 'q-predict' && m.stepKey === '2'), null, { timeout: 5000 });
    ok(true, `embed${q}: the host's play goes on`);
    // 次に読み込む前に止める（古い文書が閉じるときの state が混ざらないように）
    await h.evaluate(() => window.send({ egatari: 'pause' }));
    await f.waitForFunction(() => !DECK.playing(), null, { timeout: 5000 });
  }
  await c.close();
}
ok(errors.length === 0, 'no page errors' + (errors.length ? ': ' + errors.join(' | ') : ''));
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
