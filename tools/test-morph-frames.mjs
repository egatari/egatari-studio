// モーフの切り替えのコマ（handoff #126・#127）：data-morph のスライドに入る間、先のスライドの対応しない要素と地（背景・::before）は
// 先に出し始め、元のスライドの分は下に残して遅れて消すので、途中で白く抜けず、地も最後のコマで一度に切り替わらない
// （contract §1・§8「元のスライドを最終状態で下に描く」）。モーフの後は、包んだ字・地の層を外し、書き手の値（style）を戻す。
//   node tools/test-morph-frames.mjs [作業用のフォルダ]
// sumi（濃い帯）・business・default で組み、seek(i, 0, t, i-1) を T.morph の 8 等分の 9 コマで撮る：
//   examples/minimal の 4 枚目（地が同じ。h2 は対応させていない）：h2 の帯とスライド全体が、始めと終わりの明るい方より 30 を超えて明るくならない
//   tools/fixtures/morph-frames（表紙 → 普通、普通 → 章の扉、章の扉 → 普通）：途中のコマが両端の間（±30）にあり、
//   両端の差が 30 を超えるなら、3/4 のコマ（t = 0.75 T）までに半分以上動いている（最後のコマで一度に切り替わらない）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../kit/build.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motion-morph-frames-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const fmt = (a) => a.map((v) => Math.round(v)).join(' ');

const b = await launch();
try {
  for (const theme of ['sumi', 'business', 'default']) {
    const open = async (deck, name) => {
      const f = path.join(work, `${name}-${theme}.html`);
      fs.writeFileSync(f, build(deck, { theme }).html);
      const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
      await p.goto(fileUrl(f));
      await p.waitForFunction(() => window.DECK && DECK.ready);
      return p;
    };
    const lum = (p, buf) => p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0;
      for (let k = 0; k < d.length; k += 4) s += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
      return s / (d.length / 4);
    }, buf.toString('base64'));
    const frames = async (p, i, name, clip) => {
      const out = [];
      for (let n = 0; n <= 8; n++) {
        await p.evaluate(([i, n]) => DECK.seek(i, 0, DECK.T.morph * n / 8, i - 1), [i, n]);
        out.push(await lum(p, await p.screenshot(clip ? { clip } : { path: path.join(work, `${theme}-${name}-${n}.png`) })));
      }
      return out;
    };

    // 1. 地が同じスライドの間（#126）
    let p = await open(path.join(ROOT, 'examples/minimal/deck.html'), 'minimal');
    const i = await p.evaluate(() => [...document.querySelectorAll('section.slide')].findIndex((s, j) => { const m = DECK.morph(j); return m && m.src !== null && m.ids.length > 0; }));
    ok(i > 0, `${theme}: examples/minimal has a morph slide with matched ids (slide ${i})`);
    if (i > 0) {
      const band = await p.evaluate((i) => { const r = document.querySelectorAll('section.slide')[i].querySelector('h2').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, i);
      const bandL = await frames(p, i, 'minimal', band), fullL = await frames(p, i, 'minimal');
      const worst = (a) => Math.max(...a.slice(1, -1)) - Math.max(a[0], a[a.length - 1]);
      ok(worst(bandL) <= 30, `${theme}: the h2 band does not turn white during the morph (${fmt(bandL)})`);
      ok(worst(fullL) <= 30, `${theme}: no frame of the morph is brighter than its ends (${fmt(fullL)})`);
    }
    await p.close();

    // 2. 地の違うスライドの間（#127）
    p = await open(path.join(ROOT, 'tools/fixtures/morph-frames/deck.html'), 'grounds');
    for (const [j, name] of [[1, 'cover → slide'], [2, 'slide → section'], [3, 'section → slide']]) {
      const L = await frames(p, j, name.replace(/\W+/g, '-'));
      const lo = Math.min(L[0], L[8]) - 30, hi = Math.max(L[0], L[8]) + 30;
      ok(L.every((v) => v >= lo && v <= hi), `${theme} ${name}: every frame is between the two ends (${fmt(L)})`);
      if (Math.abs(L[8] - L[0]) > 30) ok(Math.abs(L[6] - L[0]) >= Math.abs(L[8] - L[0]) / 2, `${theme} ${name}: the ground changes during the morph, not at its last frame (${fmt(L)})`);
    }
    // モーフの後：包んだ字と地の層がなく、書き手の style が戻る
    await p.evaluate(() => DECK.seek(3, 0, Infinity));
    const after = await p.evaluate(() => ({
      wrapped: document.querySelectorAll('.morph-txt').length, grounds: document.querySelectorAll('.morph-ground').length,
      marked: document.querySelectorAll('[data-morph-in]').length, filter: document.querySelector('#m-n1 [data-id="sub"]').style.filter,
    }));
    ok(after.wrapped === 0 && after.grounds === 0 && after.marked === 0, `${theme}: after the morph, no wrapped text, ground layer or marker is left (${JSON.stringify(after)})`);
    ok(after.filter === 'saturate(1.5)', `${theme}: the author's inline filter on a morphed element is kept (${after.filter})`);
    await p.close();
  }
} finally {
  await b.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
