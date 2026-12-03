// スポット（{mark:…|spot}）が沈めるのは本文（.body）だけ（handoff #128）：見出しの帯と結論の行は、スポットの前と同じ明るさ（±10）。
// 本文のうち対象のまわりの外は沈む（対象から離れた本文の段落が、スポットの前より 5 以上明るくなる。地は明るいテーマ）。
//   node tools/test-spot-body.mjs [作業用のフォルダ]
// examples/minimal を写し、3 枚目の段階 3 の {mark:grad} を {mark:grad|spot} にして sumi・default で組み、段階 2 と段階 3 の最終状態を撮る
// あわせて（handoff #128 の 2）：SVG の中の data-step の要素の transform 属性を、プレーヤー（画面・印刷）が消さない。
//   2 枚目の本文の後に <svg><g data-step="1" transform="translate(50,20)"> を足し、段階 0 の途中・段階 1・印刷で g の位置が svg から (50, 20)
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from '../kit/build.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'motion-spot-body-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

const deck = path.join(work, 'deck');
fs.cpSync(path.join(ROOT, 'examples/minimal'), deck, { recursive: true, filter: (f) => !/[\\/]out$/.test(f) });
const narr = fs.readFileSync(path.join(deck, 'narration.md'), 'utf8');
const spotted = narr.replace('{mark:grad}', '{mark:grad|spot}');
ok(spotted !== narr, 'the test turns {mark:grad} into a spot');
fs.writeFileSync(path.join(deck, 'narration.md'), spotted);
const html = fs.readFileSync(path.join(deck, 'deck.html'), 'utf8');
const withSvg = html.replace('<div class="concl"><span>⇒ 傾きの逆向きに進めば，損失は下がる</span></div>',
  '<svg class="tsvg" width="300" height="80" style="position:absolute;right:60px;bottom:170px"><g id="tg" data-step="1" transform="translate(50,20)"><rect width="20" height="20" fill="currentColor"/></g></svg>\n  <div class="concl"><span>⇒ 傾きの逆向きに進めば，損失は下がる</span></div>');
ok(withSvg !== html, 'the test adds an SVG group with a transform attribute and a data-step');
fs.writeFileSync(path.join(deck, 'deck.html'), withSvg);

const b = await launch();
try {
  for (const theme of ['sumi', 'default']) {
    const f = path.join(work, `spot-${theme}.html`);
    fs.writeFileSync(f, build(path.join(deck, 'deck.html'), { theme }).html);
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    await p.goto(fileUrl(f));
    await p.waitForFunction(() => window.DECK && DECK.ready);
    const i = 2;
    const boxes = await p.evaluate((i) => {
      const s = document.querySelectorAll('section.slide')[i], r = (e) => { const b = e.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height }; };
      // 対象（式の中の grad）から離れた本文の段落：「今の点 … を決める」
      return { h2: r(s.querySelector('h2')), concl: r(s.querySelector('.concl')), far: r(s.querySelector('.body > p:not(.sub)')) };
    }, i);
    const lum = async (clip) => p.evaluate(async (b64) => {
      const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
      const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data; let s = 0;
      for (let k = 0; k < d.length; k += 4) s += 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2];
      return s / (d.length / 4);
    }, (await p.screenshot({ clip })).toString('base64'));
    const at = async (k) => { await p.evaluate(([i, k]) => DECK.seek(i, k, Infinity), [i, k]); return { h2: await lum(boxes.h2), concl: await lum(boxes.concl), far: await lum(boxes.far) }; };
    const before = await at(2), during = await at(3);
    await p.screenshot({ path: path.join(work, `spot-${theme}.png`) });
    const spot = await p.evaluate((i) => !!document.querySelectorAll('section.slide')[i].querySelector('svg.marks path[fill-rule="evenodd"]'), i);
    ok(spot, `${theme}: step 3 draws the spot's veil`);
    const r = (o) => JSON.stringify(Object.fromEntries(Object.entries(o).map(([k, v]) => [k, Math.round(v)])));
    ok(Math.abs(during.h2 - before.h2) <= 10, `${theme}: the spot does not veil the h2 band (${r(before)} → ${r(during)})`);
    ok(Math.abs(during.concl - before.concl) <= 10, `${theme}: the spot does not veil the conclusion line`);
    // SVG の transform 属性（画面：段階 0 の途中と段階 1。印刷）
    const gAt = () => p.evaluate(() => { const g = document.getElementById('tg'), sv = g.ownerSVGElement.getBoundingClientRect(), b = g.getBoundingClientRect(), z = sv.width / 300; return [Math.round((b.x - sv.x) / z), Math.round((b.y - sv.y) / z)]; });
    await p.evaluate(() => DECK.seek(1, 1, 0.1)); const mid = await gAt();
    await p.evaluate(() => DECK.seek(1, 1, Infinity)); const end = await gAt();
    await p.emulateMedia({ media: 'print' }); const prn = await gAt(); await p.emulateMedia({ media: 'screen' });
    ok([mid, end, prn].every((v) => v[0] === 50 && v[1] === 20), `${theme}: an SVG group with data-step keeps its transform attribute (appearing ${mid}, shown ${end}, print ${prn})`);
    ok(during.far - before.far >= 5, `${theme}: the body away from the target is veiled (${Math.round(before.far)} → ${Math.round(during.far)})`);
    await p.close();
  }
} finally {
  await b.close();
}
console.log(fails ? `${fails} FAILED` : 'all passed');
process.exit(fails ? 1 : 0);
