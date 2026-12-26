// 強調の吹き出し {mark:ID|効果|label=字}（format spec §8.5 Labels、docs/contract.md §7）
//   node tools/test-mark-label.mjs [作業フォルダ] [--shots] [--webkit]
// 台本の読み取りと inputHash・知らせ・読める層と段 A の編集・置き場所（時刻と順によらない、字と目印に重ならない）・時刻・読み上げ・印刷・字の埋め込み
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl } from '../kit/browser.mjs';
import { parseNarration, inputCanonical, markFindings, marksMap } from '../kit/core/narration-parse.mjs';
import { message } from '../kit/check-messages.mjs';
import { readableStep } from '../kit/core/portable.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2), SHOTS = args.includes('--shots'), WK = args.includes('--webkit');
const work = path.resolve(args.find((a) => !a.startsWith('--')) || fs.mkdtempSync(path.join(os.tmpdir(), 'test-mark-label-')));
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? 'ok   ' : 'FAIL ') + msg); if (!cond) fails++; };
const J = (x) => JSON.stringify(x);

// ---------------------------------------------------------------- 1. 台本
{
  const seg = (t) => parseNarration(`## a {#s-a}\n[0] ${t}\n`)[0];
  const b = (t) => seg(t).bounds[0];
  ok(J(b('{mark:w|box|label=e(X) に関する重み}この項')) === J({ type: 'mark', id: 'w', effect: 'box', hold: null, label: 'e(X) に関する重み' }), 'label is read after the effect');
  ok(J(b('{mark:w|label=重み|hold=2}この項')) === J(b('{mark:w|hold=2| label = 重み }この項')) && b('{mark:w|label=重み}x').effect === 'underline', 'the options are read in any order and the effect may be left out');
  ok(inputCanonical(seg('分母の{mark:w|box|label=重み}この項')) === inputCanonical(seg('分母の{mark:w|box}この項')), 'a label does not change the inputHash');
  ok(seg('分母の{mark:w|box|label=重み}この項').turns[0].display === '分母のこの項', 'a label is not in the text of the turn');
  ok(!('label' in b('{mark:w|label=}この項')), 'an empty label is left out');
  const codes = (t) => markFindings(seg(t)).map((f) => f.code).join();
  ok(codes('{mark:w|label=}x') === 'markLabelEmpty' && codes('{mark:w|box|note=重み}x') === 'markOption' && codes('{mark:w|laser|label=重み}x') === 'markLabelLaser' &&
    codes('{mark:w|laser|hold=3|label=重み}x') === '' && codes(`{mark:w|label=${'あ'.repeat(21)}}x`) === 'markLabelLong' && codes(`{mark:w|label=${'a'.repeat(40)}}x`) === '' && codes('{mark:w|box|label=重み}x') === '',
    'findings: empty, another option name, laser without hold, long; none for a good label');
  for (const f of markFindings(seg(`{mark:w|label=}{mark:w|note=a}{mark:w|laser|label=${'あ'.repeat(21)}}x`))) ok(['ja', 'en'].every((l) => { const m = message(l, f.code, f.a); return m && !/undefined/.test(m); }), `message of ${f.code} in both languages`);
  ok(readableStep(seg('分母の{mark:w|box|label=a<b}この項{mark:v}と')) === '<div data-step-key="s-a:0"><p data-role="expert">分母のこの項と</p><p data-mark-label="w">a&lt;b</p></div>', 'the readable layer lists the label after the turns');
}

// ---------------------------------------------------------------- 2. 教材
const EQ = '\\hat{\\theta}=\\frac{\\sum_i \\htmlId{num}{w_i} y_i}{\\htmlId{den}{\\sum_i w_i}}+\\lambda^{\\htmlId{sup}{2}}';
const SLIDES = [
  ['s-eq', '重みの式', `<div class="big">\\[ ${EQ} \\]</div><p>重みを付けて平均します。</p>`],
  ['s-edge', '端の目印', `<p style="display:flex;justify-content:space-between"><span id="left">左の端</span><span id="right">右の端</span></p><ul><li>一つ目の説明です</li><li id="mid">二つ目の説明です</li><li data-step="1">三つ目の説明です</li></ul>`],
  ['s-move', '動く要素', `<p data-step="1" id="mv">後から出る字</p><p data-step="2" id="late">さらに後の字</p>`],
];
const NARR = `## 重みの式 {#s-eq}
[0] 式です。{mark:den|box|label=重みの合計}分母と、{mark:num|circle|label=i 番目の重み}分子と、{mark:sup|label=罰則の次数}指数です。
[concl] {mark:den|spot|label=重みの合計}まとめです。

## 端の目印 {#s-edge}
[0] {mark:left|box|label=ここから始まる長めの説明}左です。{mark:right|box|label=ここで終わる長めの説明}右です。{mark:clear}{mark:mid|label=真ん中}中です。
[1] {mark:mid|label=二秒だけ|hold=2}消えます。{mark:left|laser|hold=3|label=光の点}点です。{mark:right|circle}字なしです。
[concl] {mark:mid|box}枠と、{mark:right|label=最後}字です。

## 動く要素 {#s-move}
[0] 始めます。
[1] {mark:mv|label=動いて出る}出ます。
[2] 終わりです。
[concl] 印のない段階です。
`;
const make = (name, theme, { narr = NARR, lang = 'ja', slides = SLIDES } = {}) => {
  const dir = path.join(work, name);
  fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'deck.html'), `<!DOCTYPE html>
<html lang="${lang}" data-theme="${theme}"><head><meta charset="utf-8"><title>吹き出し</title></head><body><div id="stage">
${slides.map(([id, h, body]) => `<section class="slide" id="${id}"><h2>${h}</h2><div class="body">${body}</div><div class="concl"><span>結論の行です</span></div></section>`).join('\n')}
</div></body></html>
`);
  fs.writeFileSync(path.join(dir, 'narration.md'), narr);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(dir, 'deck.html')], { encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  return path.join(dir, 'out', 'deck.html');
};
const THEMES = fs.readdirSync(path.join(ROOT, 'themes')).filter((t) => fs.existsSync(path.join(ROOT, 'themes', t, 'theme.json')));
const main = make('main', 'default');
const browser = WK ? await (await import('playwright-core')).webkit.launch() : await launch();
const errors = [];
async function open(file, q = '') {
  const p = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage();
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await p.goto(fileUrl(file) + q);
  await p.waitForFunction(() => window.DECK && DECK.ready); await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(100);
  return p;
}
// 画面に出ている吹き出し（スライドの座標）
const LABELS = () => [...document.querySelectorAll('.slide.active .mk-label')].map((g) => { const r = g.querySelector('rect'), t = g.querySelector('text');
  return { t: t.textContent, x: +r.getAttribute('x'), y: +r.getAttribute('y'), w: +r.getAttribute('width'), h: +r.getAttribute('height'), tw: t.getComputedTextLength(), o: +g.getAttribute('opacity') }; });
const at = (p, i, k, t) => p.evaluate(([i, k, t]) => { DECK.seek(i, k, t === null ? Infinity : t); }, [i, k, t]).then(() => p.waitForTimeout(60)).then(() => p.evaluate(LABELS));
const place = (ls) => J(ls.map((l) => [l.t, l.x, l.y, l.w]));

// ---------------------------------------------------------------- 3. 置き場所：スライドの中・目印と字と互いに重ならない・時刻と順によらない
for (const theme of THEMES) {
  const f = theme === 'default' ? main : make('t-' + theme, theme), p = await open(f, '?layout=slides');
  const bad = [];
  let n = 0;
  for (let i = 0; i < SLIDES.length; i++) for (let k = 0; k <= await p.evaluate((i) => DECK.slides[i]._max, i); k++) {
    const r = await p.evaluate(([i, k]) => DECK.markLabels(i, k), [i, k]);
    n += r.length;
    for (const [j, l] of r.entries()) {
      if (l.problem) bad.push(`${SLIDES[i][0]}:${k} ${l.label} ${l.problem}`);
      if (l.x < 0 || l.y < 0 || l.x + l.w > 1280 || l.y + l.h > 720) bad.push(`${l.label} off the slide`);
      for (const m of r.slice(j + 1)) if (l.x < m.x + m.w && m.x < l.x + l.w && l.y < m.y + m.h && m.y < l.y + l.h) bad.push(`${l.label} × ${m.label}`);
    }
    if (SHOTS && r.length) { await p.evaluate(([i, k]) => DECK.go(i, k, false), [i, k]); await p.screenshot({ path: path.join(work, `${theme}-${SLIDES[i][0]}-${k}${WK ? '-wk' : ''}.png`) }); }
  }
  ok(n === 11 && !bad.length, `${theme}: ${n} labels stay on the slide and cover no target, no text and no other label${bad.length ? ': ' + bad.join(', ') : ''}`);
  await p.context().close();
}
{
  const p = await open(main, '?layout=slides');
  const end = await at(p, 0, 0, null);
  const q = await open(main, '?layout=slides');
  await at(q, 2, 1, null); await at(q, 1, 0, 1);
  const first = await at(q, 0, 0, 60);
  ok(end.length === 3 && place(end) === place(first), `the place does not depend on the order of calls (${place(end)})`);
  const m1 = await at(q, 2, 1, 0.9), q2 = await open(main, '?layout=slides');
  const plan = await q2.evaluate(() => DECK.marks(2, 1)[0]);
  const early = await at(q2, 2, 1, plan.start + 0.2), late = await at(q2, 2, 1, null);
  ok(early.length === 1 && early[0].o > 0 && early[0].o < 1 && place(early) === place(late), `nor on t: half drawn and drawn are at the same place (${J(early)}, ${J(m1.length)})`);
  const before = await at(q2, 2, 1, Math.max(0, plan.start - 0.05));
  ok(before.length === 0, 'the label is not shown before its mark');
  // 時刻：hold・clear・段階の終わり
  const ms = await p.evaluate(() => [DECK.marks(1, 0), DECK.marks(1, 1)]);
  const clr = ms[0][0].end;
  ok((await at(p, 1, 0, clr - 0.05)).length === 2 && J((await at(p, 1, 0, null)).map((l) => l.t)) === J(['真ん中']), '{mark:clear} removes the labels with their marks');
  const h = ms[1][0];
  const fade = await at(p, 1, 1, h.end + 0.15);
  ok(fade.some((l) => l.t === '二秒だけ' && l.o > 0.2 && l.o < 0.8) && !(await at(p, 1, 1, null)).length, `hold: the label fades with its mark and is gone at the end (${J(fade.map((l) => [l.t, l.o]))})`);
  ok(end.every((l) => l.tw <= l.w - 10), 'the text fits in its box');
  // 拡大した窓でも同じ座標
  await p.setViewportSize({ width: 900, height: 700 }); await p.waitForTimeout(200);
  const z = await p.evaluate(() => { DECK.seek(0, 0, Infinity); return DECK.markLabels(0, 0).map((l) => [l.label, Math.round(l.x), Math.round(l.y)]); });
  ok(z.length === end.length && z.every((l, j) => l[0] === end[j].t && Math.abs(l[1] - end[j].x) < 2 && Math.abs(l[2] - end[j].y) < 2), `resizing the window does not move the labels on the slide (${J(z)})`);
  await q.context().close(); await q2.context().close();

  // ---------------------------------------------------------------- 4. 読み上げ
  await p.evaluate(() => DECK.go(0, 0, false));
  const sr = await p.evaluate(() => { const e = document.querySelector('.slide.active > .sr-only[aria-live]'); return { t: [...e.children].map((x) => x.textContent), live: e.getAttribute('aria-live'), svg: document.querySelector('.slide.active svg.marks').getAttribute('aria-hidden') }; });
  ok(J(sr.t) === J(['重みの合計', 'i 番目の重み', '罰則の次数']) && sr.live === 'polite' && sr.svg === 'true', `assistive technology gets the labels that are shown (${J(sr)})`);
  await p.evaluate(() => DECK.go(1, 1, false));
  ok(await p.evaluate(() => document.querySelector('.slide.active > .sr-only[aria-live]').textContent) === '', 'and not those that are gone');

  // ---------------------------------------------------------------- 5. 印刷：最後の姿で吹き出しのある強調だけ
  await p.emulateMedia({ media: 'print' }); await p.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  const pr = await p.evaluate(() => DECK.slides.map((s) => { const v = (e) => !!e && getComputedStyle(e).display !== 'none' && !e.closest('.nolab'); const m = s.querySelector(':scope > svg.marks');
    return { shown: v(m), labels: m ? [...m.querySelectorAll('.mk-label text')].map((x) => x.textContent) : [], nolab: m ? [...m.querySelectorAll('.nolab')].map((x) => getComputedStyle(x).display) : [] }; }));
  ok(J(pr.map((x) => [x.shown, x.labels])) === J([[true, ['重みの合計']], [true, ['最後']], [false, []]]) && pr[0].nolab.length === 0 && J(pr[1].nolab) === J(['none']), `print: only the marks with a label at the final state (${J(pr)})`);
  await p.evaluate(() => window.dispatchEvent(new Event('afterprint'))); await p.emulateMedia({ media: 'screen' });
  await p.context().close();

  // 動画
  const v = await open(main, '?mode=video');
  ok(place(await at(v, 0, 0, 60)) === place(end) && !(await v.evaluate(() => document.querySelector('.slide > .sr-only[aria-live]'))), 'video: the same places, nothing added for screen readers');
  await v.context().close();
}

// ---------------------------------------------------------------- 6. 入らないとき
{
  const f = make('tight', 'default', { narr: `## 重みの式 {#s-eq}\n[0] {mark:den|label=${'とても長い字'.repeat(12)}}長いです。\n[concl] 終わり。\n` });
  const p = await open(f, '?layout=slides');
  const r = (await p.evaluate(() => DECK.markLabels(0, 0)))[0];
  ok(r.problem && r.x >= 0 && r.x + r.w <= 1280, `a label wider than the slide is made smaller and reported (${J(r)})`);
  await p.context().close();
}
// 式の中のすき間に置かない・つなぐ線がほかの字を通るなら知らせる
{
  const f = make('hard', 'default', { slides: [
    ['s-tight', '2 次方程式の解', String.raw`<p style="font-size:44px;margin:0">\[ x = \frac{\htmlId{qb}{-b} \pm \sqrt{\htmlId{qd}{b^2-4ac}}}{\htmlId{qa}{2a}} \]</p><p style="margin:0">判別式の符号で、解の数が決まる。</p>`],
    ['s-dense', '詰まった本文', `<p style="line-height:1.5">${[...'あいうえおかきくけ'].map((c, i) => `${i === 4 ? '<span id="dt">注目する語</span>を含む' : ''}${c}の項目は、横に長く続く説明の文で、行の端のほうまで字が入っていて空きがない。`).join('')}</p>`],
  ], narr: '## 2 次方程式の解 {#s-tight}\n[0] {mark:qb|box|label=軸の位置}b と、{mark:qd|circle|label=判別式}判別式と、{mark:qa|label=幅の割り算}2a です。\n\n## 詰まった本文 {#s-dense}\n[0] {mark:dt|label=ここが大事}ここです。\n' });
  const p = await open(f, '?layout=slides');
  const r = await p.evaluate(() => {
    const labels = DECK.markLabels(0, 0); DECK.seek(0, 0, Infinity);
    const s = DECK.slides[0], sb = s.getBoundingClientRect(), rg = document.createRange(), w = document.createTreeWalker(s.querySelector('.katex-html'), 4), k = [1e9, 1e9, 0, 0]; let n;
    while ((n = w.nextNode())) { rg.selectNodeContents(n); const q = rg.getBoundingClientRect(); if (q.width) { k[0] = Math.min(k[0], q.left - sb.left); k[1] = Math.min(k[1], q.top - sb.top); k[2] = Math.max(k[2], q.right - sb.left); k[3] = Math.max(k[3], q.bottom - sb.top); } }
    return { labels, inside: labels.filter((l) => l.x < k[2] && l.x + l.w > k[0] && l.y < k[3] && l.y + l.h > k[1]).map((l) => l.label) };
  });
  ok(r.labels.length === 3 && !r.inside.length && r.labels.every((l) => !l.problem), `no label sits in a gap of the equation (${J(r)})`);
  if (SHOTS) await p.screenshot({ path: path.join(work, `tight${WK ? '-wk' : ''}.png`) });
  const d = (await p.evaluate(() => DECK.markLabels(1, 0)))[0];
  ok(d.problem === 'line', `a line that crosses other text is reported (${J(d)})`);
  for (const l of ['ja', 'en']) ok(!/undefined/.test(message(l, 'markLabelPlace', { id: 'dt', t: 'x', why: 'line' })), `its message in ${l}`);
  if (SHOTS) { await p.evaluate(() => DECK.go(1, 0, false)); await p.screenshot({ path: path.join(work, `dense${WK ? '-wk' : ''}.png`) }); }
  await p.context().close();
}
// 字の埋め込み：台本の文にもスライドにもない字
{
  const f = make('glyph', 'default', { narr: '## 重みの式 {#s-eq}\n[0] {mark:den|label=鬱}字です。\n[concl] 終わり。\n' });
  const p = await open(f, '?layout=slides');
  await at(p, 0, 0, null);
  const g = await p.evaluate(async () => { const fam = getComputedStyle(document.querySelector('.mk-label text')).fontFamily.split(',')[0].trim();
    const faces = await document.fonts.load(`600 24px ${fam}`, '鬱'); const c = document.createElement('canvas').getContext('2d');
    const px = (ff, t) => { c.canvas.width = c.canvas.height = 80; c.font = `600 60px ${ff}`; c.fillText(t, 5, 65); return c.canvas.toDataURL(); };
    return { fam, faces: faces.length, same: px(`${fam},monospace`, '鬱') === px('monospace', '鬱') }; });
  ok(g.faces > 0 && !g.same, `the glyphs of a label are embedded (${J(g)})`);
  await p.context().close();
}
ok(!errors.length, 'no errors on the page' + (errors.length ? ': ' + [...new Set(errors)].join(' | ') : ''));
ok(J(marksMap(parseNarration(NARR))['s-eq:concl']) === J([{ type: 'mark', id: 'den', effect: 'spot', hold: null, label: '重みの合計' }]), 'deck-marks carries the label');
await browser.close();
console.log(fails ? `${fails} failed` : 'all passed');
process.exit(fails ? 1 : 0);
