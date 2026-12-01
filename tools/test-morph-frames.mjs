// モーフの切り替えのコマ（handoff #126）：data-morph のスライドに入る間、対応しない要素は先の分が先に出て元の分が遅れて消えるので、
// 両方にある見出しの帯や地は途中で白く抜けない（contract §1・§8「元のスライドを最終状態で下に描く」）。
//   node tools/test-morph-frames.mjs [作業用のフォルダ]
// examples/minimal（4 枚目が data-morph、h2 は対応させていない）を sumi（濃い帯）・business・default で組み、
// seek(i, 0, t, i-1) を T.morph の 8 等分の 9 コマで撮る。h2 の帯とスライド全体の明るさの平均が、始めと終わりの明るい方より 30 を超えて明るくならないこと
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

const b = await launch();
try {
  for (const theme of ['sumi', 'business', 'default']) {
    const f = path.join(work, `minimal-${theme}.html`);
    fs.writeFileSync(f, build(path.join(ROOT, 'examples/minimal/deck.html'), { theme }).html);
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    await p.goto(fileUrl(f));
    await p.waitForFunction(() => window.DECK && DECK.ready);
    const i = await p.evaluate(() => [...document.querySelectorAll('section.slide')].findIndex((s, j) => { const m = DECK.morph(j); return m && m.src !== null && m.ids.length > 0; }));
    ok(i > 0, `${theme}: examples/minimal has a morph slide with matched ids (slide ${i})`);
    if (i <= 0) { await p.close(); continue; }
    const band = await p.evaluate((i) => { const r = document.querySelectorAll('section.slide')[i].querySelector('h2').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; }, i);
    const lum = (buf) => p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0;
      for (let k = 0; k < d.length; k += 4) s += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
      return s / (d.length / 4);
    }, buf.toString('base64'));
    const bandL = [], fullL = [];
    for (let n = 0; n <= 8; n++) {
      await p.evaluate(([i, n]) => DECK.seek(i, 0, DECK.T.morph * n / 8, i - 1), [i, n]);
      bandL.push(await lum(await p.screenshot({ clip: band })));
      fullL.push(await lum(await p.screenshot({ path: path.join(work, `${theme}-${n}.png`) })));
    }
    const fmt = (a) => a.map((v) => Math.round(v)).join(' ');
    const worst = (a) => Math.max(...a.slice(1, -1)) - Math.max(a[0], a[a.length - 1]);
    ok(worst(bandL) <= 30, `${theme}: the h2 band does not turn white during the morph (${fmt(bandL)})`);
    ok(worst(fullL) <= 30, `${theme}: no frame of the morph is brighter than its ends (${fmt(fullL)})`);
    await p.close();
  }
} finally {
  await b.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
