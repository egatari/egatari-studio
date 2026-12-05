// 拡張 cast の場所（handoff #142 の 3、format spec の extensions/cast.md §2.4・§2.7・§9。kit/cast.css・kit/core/cast.mjs の castLayout・kit/core/layout-scan.mjs）の試験
// test-all: platform（--platform でも走らせる：字体の寸法と箱の位置）
//   node tools/test-cast-layout.mjs [作業フォルダ]
// 1. face：<html data-cast> と、cast のないファイルと比べた箱。expert だけ（右）：結論の行の右端が 132 px 左、ページ番号も 132 px 左、
//    縦組みの見出しの列の下端が 132 px 上。両方の役（右と左）：結論の行が両側で 132 px 短い、縦組みの結論の列も 132 px 上。side で左右を替えられる。
//    表紙・章の扉・noconcl と、本文はどれも動かない
// 2. band：本文・結論の行・出典の行・ページ番号・縦組みの列が帯（112 px）の上。表紙のロゴも帯の上
// 3. form がないか cast がないとき：場所を変えない（data-cast も kit/cast.css も入れず、deck-extensions のほかは cast のないファイルと同じ出力）
// 4. 品質チェック（kit/check.mjs --json）：face の顔の四角に本文が入れば castHeadBody（エラー、側ごと）、入らなければ出ない。キャラクターのいない側は見ない。
//    band では本文の下の限りが帯の高さだけ上がる（bodyBottom）。場所をあけても themeMetricsDrift は出ない
// 5. テーマの寸法：--cast-head をテーマが替え、theme.json の metrics の cast.head で宣言すれば、その大きさで場所をあけ、ずれなし。宣言しなければ themeMetricsDrift（cast.head）
// 6. 印刷：場所はそのまま空き、顔の四角には何も描かれない（キャラクターも台詞も描かない。§2.7）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { shareBrowser, launch, fileUrl } from '../kit/browser.mjs';
import { build } from '../kit/build.mjs';
import { castLayout, CAST_MESSAGES } from '../kit/core/cast.mjs';
import { parseCheck } from '../kit/core/check-result.mjs';
import { message } from '../kit/check-messages.mjs';
import { IN_EDITOR } from '../kit/core/check-parity.mjs';
import { ruleOfCode } from '../kit/core/check-rules.mjs';
await shareBrowser();

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'test-cast-layout-'));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });

let n = 0, fail = 0;
const t = async (name, fn) => {
  n++;
  try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.stack || e.message).split('\n').slice(0, 6).join('\n     ')); }
};

const CHARS = { bob: { name: 'Bob', colour: 'term', look: { kind: 'face', style: 'round' } }, alice: { name: 'Alice', colour: 'emph', look: { kind: 'face', style: 'drop' } } };
const cast = (form, roles = { expert: 'bob', novice: 'alice' }, extra = {}) => ({ v: 1, ...(form ? { form } : {}), characters: CHARS, roles, ...extra });
// 1×1 の PNG（表紙のロゴ）
const PNG1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==', 'base64');
const SLIDES = `
<section class="slide cover noconcl static" id="cover"><h1>キャラクターの場所</h1><div class="au">作成者</div><div class="logos"><img src="logo.png" alt="ロゴ" style="width:96px"></div></section>
<section class="slide sec noconcl static" id="sec"><h2>章の扉</h2></section>
<section class="slide" id="plain"><h2>ふつうのスライド</h2><div class="body"><p>本文の行</p></div><div class="concl"><span>結論の行</span></div></section>
<section class="slide noconcl" id="nc"><h2>結論のないスライド</h2><div class="body"><p>本文</p></div></section>
<section class="slide layout-tate" id="tate"><h2>縦組みの見出し</h2><div class="body"><p>縦の本文</p></div><div class="concl"><span>縦の結論</span></div></section>
<section class="slide" id="src"><h2>出典のあるスライド</h2><div class="body"><p>本文</p></div><p class="source">出典：試験</p><div class="concl"><span>結論</span></div></section>`;
const deckHtml = (slides = SLIDES, theme = '') => `<!DOCTYPE html>
<html lang="ja"${theme ? ` data-theme="${theme}"` : ''}>
<head><meta charset="utf-8"><title>キャラクターの場所</title></head>
<body>
<div id="stage">
${slides}
</div>
</body>
</html>
`;
// 作業フォルダを作って組む。c：extensions.cast（undefined なら egatari.json なし）。themes：{名前: {json, css}}
function make(name, c, { slides = SLIDES, theme = '', themes = {} } = {}) {
  const dir = path.join(work, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'deck.html'), deckHtml(slides, theme));
  fs.writeFileSync(path.join(dir, 'logo.png'), PNG1);
  if (c !== undefined) fs.writeFileSync(path.join(dir, 'egatari.json'), JSON.stringify({ extensions: { cast: c } }));
  for (const [tn, th] of Object.entries(themes)) {
    fs.mkdirSync(path.join(dir, 'themes', tn), { recursive: true });
    fs.writeFileSync(path.join(dir, 'themes', tn, 'theme.json'), JSON.stringify(th.json));
    fs.writeFileSync(path.join(dir, 'themes', tn, 'tokens.css'), th.css);
  }
  const src = path.join(dir, 'deck.html');
  const r = build(src, { subset: false });
  const out = path.join(dir, 'out.html');
  fs.writeFileSync(out, r.html);
  return { dir, src, out, html: r.html, r };
}

const b = await launch();
const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
// 組んだファイルの、スライドごとの箱（スライドの座標 1280×720）
async function boxes(out) {
  await page.emulateMedia({ media: 'screen' });
  await page.goto(fileUrl(out));
  await page.waitForFunction(() => window.DECK && window.DECK.ready, null, { timeout: 30000 });
  await page.evaluate(() => document.fonts.ready);
  return page.evaluate(() => {
    const res = { attr: document.documentElement.getAttribute('data-cast'), slides: {} };
    DECK.slides.forEach((s, i) => {
      DECK.seek(i, s._max, Infinity);
      const sr = s.getBoundingClientRect(), k = sr.width / 1280;
      const bx = (sel) => { const e = s.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: Math.round((r.left - sr.left) / k), t: Math.round((r.top - sr.top) / k), r: Math.round((r.right - sr.left) / k), b: Math.round((r.bottom - sr.top) / k) }; };
      res.slides[s.id] = { h2: bx('h2'), h1: bx('h1'), body: bx('.body'), concl: bx('.concl'), pn: bx('.pn'), source: bx(':scope > .source'), logos: bx('.logos'), au: bx('.au') };
    });
    return res;
  });
}
const shift = (a, d) => (a ? { l: a.l + (d.l || 0), t: a.t + (d.t || 0), r: a.r + (d.r || 0), b: a.b + (d.b || 0) } : a);
const check = (src) => {
  const r = spawnSync(process.execPath, [path.join(ROOT, 'kit', 'check.mjs'), src, '--json'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  return parseCheck(r.stdout);
};

const NONE = make('none', undefined);
const B0 = await boxes(NONE.out);

// ---------------------------------------------------------------- 1. face
await t('castLayout: sides from roles and side (defaults expert right, novice left); no form → null', () => {
  assert.deepEqual(castLayout(cast('face', { expert: 'bob' })), { form: 'face', sides: ['right'], attr: 'face right' });
  assert.deepEqual(castLayout(cast('face')), { form: 'face', sides: ['left', 'right'], attr: 'face left right' });
  assert.deepEqual(castLayout(cast('face', { expert: 'bob' }, { side: { expert: 'left' } })), { form: 'face', sides: ['left'], attr: 'face left' });
  assert.deepEqual(castLayout(cast('face', undefined, { side: { expert: 'left', novice: 'left' } })).sides, ['left']);
  assert.equal(castLayout(cast('band')).attr, 'band');
  assert.equal(castLayout(cast(null)), null);
  assert.equal(castLayout(null), null);
});
await t('face, expert only: the conclusion line ends 132 px short on the right, the page number moves left by 132 px, the vertical heading column ends 132 px higher; nothing else moves', async () => {
  const F = make('face-expert', cast('face', { expert: 'bob' }));
  const B = await boxes(F.out);
  assert.equal(B.attr, 'face right');
  const p0 = B0.slides.plain, p = B.slides.plain;
  assert.deepEqual(p.concl, shift(p0.concl, { r: -132 }));
  assert.deepEqual(p.pn, shift(p0.pn, { l: -132, r: -132 }));
  assert.deepEqual(p.body, p0.body);
  assert.deepEqual(p.h2, p0.h2);
  assert.deepEqual(B.slides.tate.h2, shift(B0.slides.tate.h2, { b: -132 }));
  assert.deepEqual(B.slides.tate.concl, B0.slides.tate.concl, 'no character on the left: the vertical conclusion column is unchanged');
  assert.deepEqual(B.slides.tate.body, B0.slides.tate.body);
  // 結論の行のない表紙・章の扉・noconcl は、ページ番号のほか動かない（顔は同じ隅）
  for (const id of ['cover', 'sec', 'nc']) for (const k of ['h1', 'h2', 'body', 'logos', 'au']) assert.deepEqual(B.slides[id][k], B0.slides[id][k], `${id} ${k}`);
});
await t('face, both roles: the conclusion line ends 132 px short on both sides; the vertical conclusion column also ends 132 px higher', async () => {
  const F = make('face-both', cast('face'));
  const B = await boxes(F.out);
  assert.equal(B.attr, 'face left right');
  assert.deepEqual(B.slides.plain.concl, shift(B0.slides.plain.concl, { l: 132, r: -132 }));
  assert.deepEqual(B.slides.src.concl, shift(B0.slides.src.concl, { l: 132, r: -132 }));
  assert.deepEqual(B.slides.tate.h2, shift(B0.slides.tate.h2, { b: -132 }));
  assert.deepEqual(B.slides.tate.concl, shift(B0.slides.tate.concl, { b: -132 }));
  for (const id of ['plain', 'nc', 'tate', 'src']) assert.deepEqual(B.slides[id].body, B0.slides[id].body, `${id}: the body is unchanged`);
  for (const id of ['cover', 'sec']) for (const k of ['h1', 'h2', 'logos', 'au']) assert.deepEqual(B.slides[id][k], B0.slides[id][k], `${id} ${k}`);
});
await t('face, expert on the left (side): only the left end of the conclusion line moves; the page number stays', async () => {
  const B = await boxes(make('face-left', cast('face', { expert: 'bob' }, { side: { expert: 'left' } })).out);
  assert.equal(B.attr, 'face left');
  assert.deepEqual(B.slides.plain.concl, shift(B0.slides.plain.concl, { l: 132 }));
  assert.deepEqual(B.slides.plain.pn, B0.slides.plain.pn);
  assert.deepEqual(B.slides.tate.h2, B0.slides.tate.h2);
});

// ---------------------------------------------------------------- 2. band
await t('band: body, conclusion line, source line, page number, vertical columns and cover logos sit above the 112 px band', async () => {
  const B = await boxes(make('band', cast('band')).out);
  assert.equal(B.attr, 'band');
  const up = { t: -112, b: -112 };
  for (const id of ['plain', 'nc', 'src']) assert.deepEqual(B.slides[id].body, shift(B0.slides[id].body, { b: -112 }), `${id} body`);
  for (const id of ['plain', 'src']) assert.deepEqual(B.slides[id].concl, shift(B0.slides[id].concl, up), `${id} concl`);
  assert.deepEqual(B.slides.src.source, shift(B0.slides.src.source, up));
  for (const id of ['plain', 'nc', 'tate']) {
    assert.deepEqual(B.slides[id].pn, shift(B0.slides[id].pn, up), `${id} page number`);
    assert.ok(B.slides[id].pn.b <= 720 - 112, `${id}: the page number is above the band`);
  }
  for (const k of ['h2', 'body', 'concl']) assert.deepEqual(B.slides.tate[k], shift(B0.slides.tate[k], { b: -112 }), `tate ${k}`);
  assert.deepEqual(B.slides.cover.logos, shift(B0.slides.cover.logos, up));
  for (const id of ['plain', 'src', 'tate']) assert.ok(B.slides[id].concl.b <= 720 - 112);
  assert.deepEqual(B.slides.plain.h2, B0.slides.plain.h2);
});

// ---------------------------------------------------------------- 3. form なし・cast なし
const strip = (h) => h.replace(/<script type="application\/json" id="deck-extensions">[\s\S]*?<\/script>\n?/, '');
await t('no form, or no cast: no data-cast and no cast CSS; apart from deck-extensions the output equals the file without cast', () => {
  const N = make('noform', cast(null));
  assert.ok(/id="deck-extensions"/.test(N.html), 'the characters are still in the file (for parts)');
  assert.ok(!/data-cast=/.test(N.html) && !/--cast-head/.test(N.html));
  assert.ok(!/data-cast=/.test(NONE.html) && !/--cast-head/.test(NONE.html));
  assert.equal(strip(N.html), NONE.html);
  const F = make('face-css', cast('face'));
  assert.ok(/<html data-cast="face left right" lang="ja">/.test(F.html) && /--cast-head:132px/.test(F.html));
});

// ---------------------------------------------------------------- 4. 品質チェック
const corner = (side) => `<section class="slide noconcl" id="corner"><h2>隅まで届く本文</h2><div class="body"><p style="position:absolute;${side}:0;bottom:0;margin:0">${side === 'right' ? '右の隅の字' : '左の隅の字'}</p></div></section>`;
const results = (J, code) => J.results.filter((x) => x.code === code);
await t('check: body content inside the head square is castHeadBody (error, per side); none on the side without a character, none with the body clear of the corners', () => {
  const R = check(make('chk-right', cast('face'), { slides: SLIDES + corner('right') }).src);
  const f = results(R, 'castHeadBody').filter((x) => x.slide === 7);
  assert.deepEqual(results(R, 'castHeadBody').map((x) => [x.slide, x.data.side]), [[1, 'left'], [7, 'right']], 'the cover logos (bottom left) and the body');
  assert.equal(f[0].sev, 'error');
  assert.deepEqual([f[0].data.side, f[0].data.head, f[0].data.t], ['right', 132, '右の隅の字']);
  assert.match(f[0].msg, /右下のキャラクターの顔の場所（132 px 四方）に本文「右の隅の字」が入っている/);
  assert.equal(ruleOfCode('castHeadBody'), 'R-fit');
  // 字でないもの（図形・画像・枠のある箱）は名前で言う（「本文「<rect>」」にしない）
  const M = CAST_MESSAGES.castHeadBody;
  assert.match(M.ja({ side: 'right', head: 132, t: '<rect>' }), /本文の図形（rect）が入っている/);
  assert.match(M.ja({ side: 'left', head: 132, t: '<img>' }), /本文の画像（img）が入っている/);
  assert.match(M.en({ side: 'left', head: 132, t: '<div>' }), /: an element \(div\)\./);
  // 左の隅の字：両方の役なら左に出る。expert だけ（右）なら出ない
  const L2 = check(make('chk-left-both', cast('face'), { slides: SLIDES + corner('left') }).src);
  assert.deepEqual(results(L2, 'castHeadBody').map((x) => [x.slide, x.data.side]), [[1, 'left'], [7, 'left']], 'the cover logos (bottom left) and the body');
  const L1 = check(make('chk-left-expert', cast('face', { expert: 'bob' }), { slides: SLIDES + corner('left') }).src);
  assert.deepEqual(results(L1, 'castHeadBody'), []);
  // 場所をあけても、テーマの寸法のずれにはならない（測る間は data-cast を外す）
  for (const J of [R, L2, L1]) assert.deepEqual(results(J, 'themeMetricsDrift'), []);
  // cast がなければ同じ本文でも出ない
  assert.deepEqual(results(check(make('chk-none', undefined, { slides: SLIDES + corner('right') }).src), 'castHeadBody'), []);
});
await t('check: the cover logos (bottom left) are reported in the left head square, and only when a character is on the left; the other slides keep their corners clear', () => {
  const J = check(make('chk-logo', cast('face')).src);
  assert.deepEqual(results(J, 'castHeadBody').map((x) => [x.slide, x.data.side, x.data.t]), [[1, 'left', 'ロゴ']]);
  assert.deepEqual(results(check(make('chk-logo-right', cast('face', { expert: 'bob' })).src), 'castHeadBody'), []);
});
const TALL = (h) => `<section class="slide" id="tall"><h2>高い本文</h2><div class="body"><div style="height:${h}px;background:var(--base-wash)"></div></div><div class="concl"><span>結論</span></div></section>`;
await t('check: band moves the body limit up by the band (bodyBottom at 565 − 112 = 453); a body that fits above the band is fine', () => {
  const J = check(make('chk-band', cast('band'), { slides: SLIDES + TALL(360) }).src);
  const f = results(J, 'bodyBottom');
  assert.equal(f.length, 1, JSON.stringify(J.results.filter((x) => x.sev === 'error')));
  assert.equal(f[0].data.lim, 453);
  assert.equal(f[0].data.conclTop, 459);
  assert.deepEqual(results(J, 'themeMetricsDrift'), []);
  // 帯がなければ同じ本文は収まる。帯でも、帯の上に収まる本文はエラーなし
  assert.deepEqual(results(check(make('chk-noband', undefined, { slides: SLIDES + TALL(360) }).src), 'bodyBottom'), []);
  const ok = check(make('chk-band-ok', cast('band'), { slides: SLIDES + TALL(300) }).src);
  assert.equal(ok.counts.error, 0, JSON.stringify(ok.results.filter((x) => x.sev === 'error')));
});
await t('messages: castHeadBody has both languages, a rule, and the editor reports it (IN_EDITOR)', () => {
  const a = { side: 'left', head: 132, t: '字' };
  assert.match(message('ja', 'castHeadBody', a), /^左下のキャラクターの顔の場所（132 px 四方）に本文「字」が入っている。プレーヤーではキャラクターに隠れる/);
  assert.match(message('en', 'castHeadBody', a), /head square at the bottom left \(132 px\): “字”\. Players draw the character over it/);
  assert.ok(CAST_MESSAGES.castHeadBody && IN_EDITOR.includes('castHeadBody'));
});

// ---------------------------------------------------------------- 5. テーマの寸法
const BIG_CSS = ':root{--cast-head:150px}';
await t('theme metrics: a theme that sets --cast-head and declares cast.head moves the space by its size without drift; undeclared, it is themeMetricsDrift (cast.head)', async () => {
  const D = make('theme-big', cast('face'), { theme: 'bighead', themes: { bighead: { json: { extends: 'default', metrics: { v: 1, cast: { head: 150 } } }, css: BIG_CSS } }, slides: SLIDES + corner('right') });
  assert.equal(D.r.theme.metrics.cast.head, 150);
  const B = await boxes(D.out);
  assert.deepEqual(B.slides.plain.concl, shift(B0.slides.plain.concl, { l: 150, r: -150 }));
  const J = check(D.src);
  assert.deepEqual(results(J, 'themeMetricsDrift'), []);
  assert.deepEqual(results(J, 'castHeadBody').map((x) => [x.slide, x.data.head]), [[1, 150], [7, 150]]);
  const U = check(make('theme-big-undeclared', cast('face'), { theme: 'bighead', themes: { bighead: { json: { extends: 'default' }, css: BIG_CSS } } }).src);
  const d = results(U, 'themeMetricsDrift');
  assert.equal(d.length, 1);
  assert.deepEqual(d[0].data.items.map((x) => [x.field, x.declared, x.measured]), [['cast.head', 132, 150]]);
});

// ---------------------------------------------------------------- 6. 印刷
// 印刷の媒体で、スライド i の左下・右下の四角（1 辺 H）に描かれた画素の数（地の色と違う画素）
async function drawnInSquares(out, i, H = 132) {
  await boxes(out);
  await page.emulateMedia({ media: 'print' });
  try {
    const sq = await page.evaluate(([i, H]) => {
      DECK.seek(i, DECK.slides[i]._max, Infinity);
      const s = DECK.slides[i], sr = s.getBoundingClientRect(), k = sr.width / 1280, y = sr.top + window.scrollY + (720 - H) * k;
      return [{ x: sr.left, y, width: H * k, height: H * k }, { x: sr.left + (1280 - H) * k, y, width: H * k, height: H * k }];
    }, [i, H]);
    const res = [];
    for (const clip of sq) {
      const png = await page.screenshot({ clip, fullPage: true });
      res.push(await page.evaluate(async (b64) => {
        const img = new Image(); img.src = 'data:image/png;base64,' + b64; await img.decode();
        const c = document.createElement('canvas'); c.width = img.width; c.height = img.height;
        const g = c.getContext('2d'); g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, c.width, c.height).data;
        let diff = 0; for (let j = 0; j < d.length; j += 4) if (Math.abs(d[j] - d[0]) + Math.abs(d[j + 1] - d[1]) + Math.abs(d[j + 2] - d[2]) > 24) diff++;
        return diff;
      }, png.toString('base64')));
    }
    return res;
  } finally { await page.emulateMedia({ media: 'screen' }); }
}
await t('print: the space stays blank: nothing is drawn in the head squares (no characters, no lines; the page number is out of the square)', async () => {
  // 見張り：cast のないファイルでは、右下の四角にページ番号が描かれる（数え方が描いたものを拾うこと）
  const [, r0] = await drawnInSquares(NONE.out, 2);
  assert.ok(r0 > 0, 'without cast, the page number is drawn in the bottom right square');
  const F = make('print', cast('face'));
  for (const i of [2, 3, 4]) assert.deepEqual(await drawnInSquares(F.out, i), [0, 0], `slide ${i + 1}`);
});

await b.close();
console.log(`\n${n - fail}/${n} passed`);
process.exit(fail ? 1 : 0);
