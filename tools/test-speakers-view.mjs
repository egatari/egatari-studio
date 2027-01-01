// 名前の付いた話者の表示（format spec §8.2、Player P3）：字幕・動画の字幕・発表者ビュー・「台本で読む」。言語の区切りは <span lang>
//   node tools/test-speakers-view.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildPortable } from '../kit/build.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'test-speakers-view-'));
process.on('exit', () => fs.rmSync(work, { recursive: true, force: true }));
let n = 0;
const ok = async (name, f) => { await f(); n++; console.log(`  ok ${name}`); };
const errors = [];
async function make(name, lang, narration, patch = (h) => h) {
  const d = path.join(work, name); fs.mkdirSync(d);
  const slide = (id, t) => `<section class="slide static noconcl" id="${id}"><h2>${t}</h2></section>`;
  fs.writeFileSync(path.join(d, 'deck.html'), `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><title>T</title></head><body><div id="stage">${slide('s-aaaaaa', 'A')}${slide('s-bbbbbb', 'B')}</div></body></html>`);
  fs.writeFileSync(path.join(d, 'narration.md'), narration);
  const f = path.join(d, 't.html');
  fs.writeFileSync(f, patch((await buildPortable(path.join(d, 'deck.html'), { subset: false })).html));
  return fileUrl(f);
}
const JA = await make('ja', 'ja', '@speaker okawa expert 大川\n@speaker yu novice ユウ & <b>\n\n## A {#s-aaaaaa}\n[0] 大川: {note:ゆっくり}これは {lang:en|Informed consent} です。\n    ユウ & <b>: はい。\n    Facilitator: まとめます。\n\n## B {#s-bbbbbb}\n[0] ユウ & <b>: 一人です。\n');
const EN = await make('en', 'en', '@speaker yu novice Yu\n\n## A {#s-aaaaaa}\n[0] Hello.\n    Yu: Hi.\n    Peer: Me too.\n');
const PLAIN = await make('plain', 'ja', '## A {#s-aaaaaa}\n[0] Expert: 説明。\n    Novice: 質問。\n');
// 一覧にない speaker は役で示す（§8.2）
const UNKNOWN = await make('unknown', 'ja', '@speaker okawa expert 大川\n@speaker yu novice ユウ\n\n## A {#s-aaaaaa}\n[0] 大川: 一。\n    ユウ: 二。\n', (h) => h.replaceAll('"speaker":"yu"', '"speaker":"zz"'));

const browser = await launch();
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const open = async (url) => { const p = await ctx.newPage(); p.on('pageerror', (e) => errors.push(e.message)); await p.goto(url); await p.waitForFunction(() => window.DECK && DECK.state && DECK.state().key); return p; };
  const caps = (p) => p.evaluate(() => [...document.querySelectorAll('#deck-cap .cap-line')].map((e) => [e.querySelector('.cap-name')?.textContent ?? null, e.textContent]));
  const video = async (u) => { const p = await open(u + '?mode=video&captions=1'); await p.waitForSelector('#deck-cap .cap-line'); return p; };

  await ok('字幕：発言の頭に名前。宣言のない話者は役の言葉。外国語は <span lang>', async () => {
    const p = await video(JA);
    assert.deepEqual(await caps(p), [['大川', '大川　これは Informed consent です。'], ['ユウ & <b>', 'ユウ & <b>　はい。'], ['進行する人', '進行する人　まとめます。']]);
    assert.equal(await p.evaluate(() => document.querySelector('#deck-cap span[lang="en"]').textContent), 'Informed consent');
    await p.close();
  });
  await ok('字幕（英語）：名前と役の言葉は教材の言語', async () => { const p = await video(EN); assert.deepEqual(await caps(p), [['Explainer', 'Explainer Hello.'], ['Yu', 'Yu Hi.'], ['Peer', 'Peer Me too.']]); await p.close(); });
  await ok('字幕：宣言した話者のいない段階・1 人だけの段階には名前を出さない', async () => {
    const a = await video(PLAIN); assert.deepEqual((await caps(a)).map((x) => x[0]), [null, null]); await a.close();
    const b = await open(JA + '?captions=1'); await b.evaluate(() => DECK.go(1, 0, false)); assert.deepEqual(await caps(b), [[null, '一人です。']]); await b.close();
  });
  await ok('字幕：一覧にない speaker は役で示す', async () => { const p = await video(UNKNOWN); assert.deepEqual((await caps(p)).map((x) => x[0]), ['大川', '質問する人']); await p.close(); });
  await ok('字幕：1 つずつ出すとき、長い発言の続きにも名前が付く', async () => {
    const long = await make('long', 'ja', `@speaker okawa expert 大川\n\n## A {#s-aaaaaa}\n[0] 大川: ${'とても長い説明の文がここに続いていきます。'.repeat(5)}\n    Novice: はい。\n`);
    const p = await open(long + '?captions=1');
    const first = await caps(p);
    await p.waitForFunction((t) => document.querySelector('#deck-cap .cap-line').textContent !== t, first[0][1], { timeout: 30000 });
    assert.deepEqual([first[0][0], (await caps(p))[0][0]], ['大川', '大川']);
    await p.close();
  });
  await ok('発表者ビュー：名前・役の言葉・演出の指示・外国語', async () => {
    const p = await open(JA);
    const [v] = await Promise.all([p.waitForEvent('popup'), p.keyboard.press('p')]);
    v.on('pageerror', (e) => errors.push(e.message));
    await v.waitForFunction(() => document.querySelector('#pv-text .note'));
    const t = await v.evaluate(() => ({ roles: [...document.querySelectorAll('#pv-text .role')].map((e) => e.textContent), first: document.querySelector('#pv-text p').innerHTML }));
    assert.deepEqual(t.roles, ['大川', 'ユウ & <b>', '進行する人', 'ユウ & <b>']);
    assert.equal(t.first, '<span class="role">大川</span><span class="note">[ゆっくり]</span>これは <span lang="en">Informed consent</span> です。');
    await v.close(); await p.close();
  });
  await ok('台本で読む：名前・役の言葉・外国語', async () => {
    const p = await open(JA + '?layout=book');
    await p.waitForSelector('#deck-text .dx-step');
    assert.deepEqual(await p.$$eval('#deck-text .dx-role', (e) => e.map((x) => x.textContent)), ['大川', 'ユウ & <b>', '進行する人', 'ユウ & <b>']);
    assert.equal(await p.$eval('#deck-text .dx-step span[lang="en"]', (e) => e.textContent), 'Informed consent');
    await p.close();
    const q = await open(PLAIN + '?layout=book'); await q.waitForSelector('#deck-text .dx-step');
    assert.deepEqual(await q.$$eval('#deck-text .dx-role', (e) => e.map((x) => x.textContent)), ['説明する人', '質問する人']); await q.close();
  });
  assert.deepEqual(errors, []);
} finally { await browser.close(); }
console.log(`speakers in the player: ${n} checks ok`);
