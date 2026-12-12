// プレーヤーは知らないものを無視する（format spec §7.1「Players ignore what they do not know」、handoff #166 の M115）
//   node tools/test-forward-compat.mjs [作業用のフォルダ]
// 後のマイナーバージョンで作ったファイルを今のプレーヤーで開く場面。examples/minimal を組んだもの（ふつうの組み立てと --portable）に、
// 知らないものを足して開き、足す前のものと同じに再生されるか：
//   - deck-meta とランタイムの塊（deck-narration・deck-timing・deck-marks・deck-audio）のどの深さにも知らない項目
//   - 知らないランタイムの塊（<script type="application/json" id="deck-future">）
//   - スライドの知らない class と data- 属性、パーツ（m-sweep）の知らない data- 属性
// 確かめること：ページのエラーがない・DECK.ready になる・パーツの失敗がない・最初から最後まで送った位置の並びが同じ・各スライドの最後の段階の画面が画素まで同じ
// 知らない役と知らない強調の効果（§1.3・§8.5、handoff #185 の 3）：deck-narration の役（expert）を知らない役に、deck-marks の underline を知らない効果に
// 替えたファイルが、替える前と同じに再生される（知らない役は expert、知らない効果は underline）。強調を描いている途中の画面も画素まで同じ
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl, stableCapture } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-forward-compat-')));
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };

// 作業フォルダの写し（--portable はスライドの id と egatari.json を作業フォルダに書き戻すので、見本そのものでは組まない）
const SRC = path.join(work, 'minimal');
fs.rmSync(SRC, { recursive: true, force: true });
fs.cpSync(path.join(ROOT, 'examples/minimal'), SRC, { recursive: true, filter: (p) => !p.includes(`${path.sep}out`) });
const build = (out, extra = []) => { execFileSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(SRC, 'deck.html'), ...extra, '-o', out], { stdio: 'pipe' }); return out; };

// どの深さのオブジェクトにも知らない項目を足す（配列の中のオブジェクトにも）
const FUTURE = { xFutureMember: { nested: [1, 'two', { three: true }] } };
function addUnknown(v) {
  if (Array.isArray(v)) return v.map(addUnknown);
  if (v && typeof v === 'object') { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = addUnknown(x); return Object.assign(o, FUTURE); }
  return v;
}
// ランタイムの塊は id ごとの形がある：鍵がスライドや段階の鍵の地図（deck-narration など）に知らない「スライド」を足すと別の意味になるので、
// 足すのはオブジェクトの値の中だけ。deck-meta は最上位にも足す
function futureHtml(html) {
  let blocks = 0;
  html = html.replace(/(<script type="application\/json" id="(deck-[a-z-]+)">)([\s\S]*?)(<\/script>)/g, (m, open, id, body, close) => {
    let j;
    try { j = JSON.parse(body); } catch { return m; }
    let k;
    if (id === 'deck-meta') k = addUnknown(j);
    else if (j && typeof j === 'object' && !Array.isArray(j)) { k = {}; for (const [key, x] of Object.entries(j)) k[key] = x && typeof x === 'object' ? addUnknown(x) : x; }
    else k = addUnknown(j);
    blocks++;
    // 塊の中の < は §2 のとおり < にする（組み立てと同じ）
    return open + JSON.stringify(k).replace(/</g, '\\u003c') + close;
  });
  const before = html;
  html = html.replace('</body>', '<script type="application/json" id="deck-future">{"later":{"minor":"feature"}}</script>\n</body>');
  const blockAdded = html !== before;
  let slides = 0;
  html = html.replace(/<section\b([^>]*)\bclass="([^"]*\bslide\b[^"]*)"/g, (m, pre, cls) => { slides++; return `<section${pre}class="${cls} x-future-layout" data-x-future="1"`; });
  let parts = 0;
  html = html.replace(/<m-sweep\b/g, () => { parts++; return '<m-sweep data-x-future="later"'; });
  return { html, blocks, blockAdded, slides, parts };
}

// 後のマイナーバージョンが足す役と効果：プレーヤーは expert と underline として扱う（§1.3・§8.5）
function futureRolesEffects(html) {
  let roles = 0, effects = 0;
  html = html.replace(/(<script type="application\/json" id="deck-narration">)([\s\S]*?)(<\/script>)/, (m, open, body, close) => {
    const j = JSON.parse(body);
    for (const steps of Object.values(j)) for (const turns of Object.values(steps)) for (const t of turns) if (t.role === 'expert') { t.role = 'x-future-role'; roles++; }
    return open + JSON.stringify(j).replace(/</g, '\\u003c') + close;
  });
  html = html.replace(/(<script type="application\/json" id="deck-marks">)([\s\S]*?)(<\/script>)/, (m, open, body, close) => {
    const j = JSON.parse(body);
    for (const list of Object.values(j)) for (const b of list) if (b.type === 'mark' && b.effect === 'underline') { b.effect = 'x-future-effect'; effects++; }
    return open + JSON.stringify(j).replace(/</g, '\\u003c') + close;
  });
  return { html, roles, effects };
}

const browser = await launch();
const errs = [];
async function walk(file, label) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${label}: ${e.message}`));
  await p.goto(fileUrl(file));
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(30000) });
  const compErr = await p.evaluate(() => (DECK.componentErrors || []).length);
  const seq = [], shots = [];
  let last = '';
  for (let n = 0; n < 400; n++) {
    const s = await p.evaluate(() => { const st = DECK.state(); return st.slide + ':' + st.step; });
    if (s === last) break;
    seq.push(s); last = s;
    await p.evaluate(() => DECK.next());
    await p.waitForTimeout(30);
  }
  // 強調のある段階を、強調を描いている途中で撮る（DECK.marks の予定の真ん中）
  const markShots = [];
  for (const s of seq) {
    const [i, k] = s.split(':').map(Number);
    // スライドの外の位置（終わりの画面など）は強調の予定がない
    const ms = await p.evaluate(([i, k]) => (i >= 0 && i < document.querySelectorAll('#stage > section.slide, #stage section.slide').length ? DECK.marks(i, k) : []), [i, k]);
    for (const m of ms) {
      await p.evaluate(([i, k, t]) => DECK.seek(i, k, t), [i, k, (m.start + m.end) / 2]);
      await p.waitForTimeout(200);
      markShots.push(await stableCapture(p, { clip: { x: 0, y: 0, width: 1280, height: 720 } }));
    }
  }
  // 各スライドの最後の段階を、動きの終わりで撮る
  const ends = new Map();
  for (const s of seq) { const [i, k] = s.split(':').map(Number); ends.set(i, Math.max(ends.get(i) ?? 0, k)); }
  for (const [i, k] of ends) {
    await p.evaluate(([i, k]) => DECK.seek(i, k, 1e9), [i, k]);   // (i, k, t) の t を段階の終わりの先に：動きの終わりの絵（§8.4）
    await p.waitForTimeout(300);
    shots.push(await stableCapture(p, { clip: { x: 0, y: 0, width: 1280, height: 720 } }));   // 操作の帯を隠し、動きを止めて撮る
  }
  await ctx.close();
  return { compErr, seq, shots, markShots };
}

try {
  for (const [label, extra] of [['plain build', []], ['--portable', ['--portable']]]) {
    console.log(label);
    const base = build(path.join(work, `base-${extra.length}.html`), extra);
    const f = futureHtml(fs.readFileSync(base, 'utf8'));
    ok(f.blocks >= 5 && f.blockAdded && f.slides >= 6 && f.parts >= 1, `${label}: unknown members in ${f.blocks} runtime blocks, one unknown block, an unknown class and data- attribute on ${f.slides} slides and ${f.parts} part(s)`);
    const fut = path.join(work, `future-${extra.length}.html`);
    fs.writeFileSync(fut, f.html);
    const a = await walk(base, `${label} base`);
    const b = await walk(fut, `${label} future`);
    ok(b.compErr === 0 && a.compErr === 0, `${label}: no part failures (${a.compErr}, ${b.compErr})`);
    ok(a.seq.length > 6 && JSON.stringify(a.seq) === JSON.stringify(b.seq), `${label}: → through the whole file visits the same positions (${a.seq.length} / ${b.seq.length})`);
    const diff = a.shots.map((s, n) => (b.shots[n] && Buffer.compare(s, b.shots[n]) === 0 ? null : n)).filter((n) => n !== null);
    ok(a.shots.length > 0 && diff.length === 0, `${label}: the last step of every slide looks the same, pixel for pixel${diff.length ? ` (differs on slide index ${diff.join(', ')})` : ''}`);
    // 知らない役と知らない効果（§1.3・§8.5）
    const r = futureRolesEffects(fs.readFileSync(base, 'utf8'));
    ok(r.roles > 0 && r.effects > 0, `${label}: ${r.roles} turn(s) given an unknown role and ${r.effects} mark(s) an unknown effect`);
    const rf = path.join(work, `future-roles-${extra.length}.html`);
    fs.writeFileSync(rf, r.html);
    const c = await walk(rf, `${label} unknown roles and effects`);
    const same = (x, y) => x.length === y.length && x.every((s, n) => Buffer.compare(s, y[n]) === 0);
    ok(c.compErr === 0 && JSON.stringify(a.seq) === JSON.stringify(c.seq), `${label}: unknown roles and effects visit the same positions with no part failures`);
    ok(a.markShots.length > 0 && same(a.markShots, c.markShots), `${label}: an unknown effect is drawn as underline and an unknown role plays as expert: ${a.markShots.length} mid-mark frame(s) the same, pixel for pixel`);
    ok(same(a.shots, c.shots), `${label}: unknown roles and effects: the last step of every slide looks the same, pixel for pixel`);
  }
} finally {
  await browser.close();
}
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
console.log(fails ? `test-forward-compat: ${fails} failed` : 'test-forward-compat: all ok');
process.exit(fails ? 1 : 0);
