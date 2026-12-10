// 区切りと cue が合わないとき・sync が none のときの決まった時刻（format spec §5.3、handoff #166 の M079）
//   node tools/test-sync-fallback.mjs [作業用のフォルダ]
// 組んだファイルの deck-audio に、段階の音声の記録を書き足して開き、DECK.marks と DECK.timeline で確かめる：
//   印（examples/minimal「更新の式」の段階 2 に、印を 2 つにして）：cue の数が区切りと合えば cue + lead。数が合わない・sync が none なら、
//     段階の動きの終わりから 0.9 秒おき（MK.gap）
//   部品の伸縮（examples/tmlr2026-calibration「overconfidence」の段階 2。m-relcurve の cues(2) は 1 つ）：cue の数が合えば部品の時間を伸ばす。
//     数が合わない・sync が none なら伸ばさない（音声のないときと同じ動きの長さ）
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { launch, fileUrl } from '../kit/browser.mjs';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'test-sync-fallback-')));
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const near = (a, b) => Math.abs(a - b) < 1e-6;

// 見本の写しを組む（見本のフォルダには何も書かない）
function built(name) {
  const dir = path.join(work, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.cpSync(path.join(ROOT, 'examples', name), dir, { recursive: true, filter: (p) => !p.includes(`${path.sep}out`) });
  const out = path.join(work, name + '.html');
  execFileSync(process.execPath, [path.join(ROOT, 'kit/build.mjs'), path.join(dir, 'deck.html'), '-o', out], { stdio: 'pipe' });
  return fs.readFileSync(out, 'utf8');
}
// JSON の塊の中身を書き換える
const editBlock = (html, id, fn) => {
  const re = new RegExp(`(<script type="application/json" id="${id}">)([^<]*)`);
  if (!re.test(html)) throw new Error('no block ' + id);
  return html.replace(re, (m, open, body) => open + JSON.stringify(fn(JSON.parse(body))).replace(/</g, '\\u003c'));
};

const browser = await launch();
const errs = [];
async function open(html, label, fn) {
  const f = path.join(work, label + '.html');
  fs.writeFileSync(f, html);
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(`${label}: ${e.message}`));
  await p.goto(fileUrl(f));
  await p.waitForFunction(() => window.DECK && DECK.ready, null, { timeout: scaled(30000) });
  const r = await p.evaluate(fn);
  await ctx.close();
  return r;
}

try {
  // ---------------------------------------------------------------- 印
  const MKEY = '更新の式:2';
  let mini = built('minimal');
  // 印を 2 つに（2 つ目の時刻で 0.9 秒おきを確かめる）
  mini = editBlock(mini, 'deck-marks', (m) => { if (!m[MKEY]) throw new Error('no marks at ' + MKEY); m[MKEY] = [{ type: 'mark', id: 'eta', effect: 'circle', hold: null }, { type: 'mark', id: 'eta', effect: 'underline', hold: null }]; return m; });
  const marksAt = (audio, label) => open(editBlock(mini, 'deck-audio', (a) => (audio ? { ...a, [MKEY]: audio } : a)), label, () => {
    const e = DECK.timeline().find((x) => x.key === '更新の式:2');
    return { starts: DECK.marks(e.i, e.k).map((m) => m.start), anim: e.anim, lead: e.lead, gap: DECK.MK.gap };
  });
  const m0 = await marksAt(null, 'marks-none');
  const mA = await marksAt({ src: 'x.mp3', dur: 5, cues: [1.5, 3], sync: 'auto' }, 'marks-match');
  const mC = await marksAt({ src: 'x.mp3', dur: 5, cues: [1.5], sync: 'auto' }, 'marks-count');
  const mN = await marksAt({ src: 'x.mp3', dur: 5, cues: [1.5, 3], sync: 'none' }, 'marks-sync-none');
  ok(near(m0.gap, 0.9) && m0.starts.length === 2 && near(m0.starts[0], m0.anim) && near(m0.starts[1], m0.anim + 0.9), `marks: without audio, every 0.9 s after the step's motion ends ${JSON.stringify(m0)}`);
  ok(mA.lead > 0 && near(mA.starts[0], 1.5 + mA.lead) && near(mA.starts[1], 3 + mA.lead), `marks: cues that match the boundaries in number start them at cue + lead ${JSON.stringify(mA)}`);
  ok(near(mC.starts[0], mC.anim) && near(mC.starts[1], mC.anim + 0.9), `marks: a different number of cues falls back to every 0.9 s after the motion ${JSON.stringify(mC)}`);
  ok(near(mN.starts[0], mN.anim) && near(mN.starts[1], mN.anim + 0.9), `marks: sync none falls back to every 0.9 s after the motion, though the cues match ${JSON.stringify(mN)}`);

  // ---------------------------------------------------------------- 部品の伸縮
  const CKEY = 'overconfidence:2';
  const cal = built('tmlr2026-calibration');
  const motionAt = (audio, label) => open(editBlock(cal, 'deck-audio', (a) => (audio ? { ...a, [CKEY]: audio } : a)), label, () => {
    const e = DECK.timeline().find((x) => x.key === 'overconfidence:2');
    const s = document.querySelectorAll('.slide')[e.i];
    const c = (s._comps || []).find((x) => x.localName === 'm-relcurve');
    return { anim: e.anim, cues: c && c.cues ? c.cues(2) : null };
  });
  const c0 = await motionAt(null, 'parts-none');
  const cA = await motionAt({ src: 'x.mp3', dur: 6, cues: [2], sync: 'auto' }, 'parts-match');
  const cC = await motionAt({ src: 'x.mp3', dur: 6, cues: [2, 3], sync: 'auto' }, 'parts-count');
  const cN = await motionAt({ src: 'x.mp3', dur: 6, cues: [2], sync: 'none' }, 'parts-sync-none');
  ok(Array.isArray(c0.cues) && c0.cues.length === 1, `parts: m-relcurve declares one cue at its step 2 (${JSON.stringify(c0.cues)})`);
  ok(cA.anim > c0.anim + 0.5, `parts: one audio cue for its one cue stretches the part's step (${c0.anim} → ${cA.anim} s)`);
  ok(near(cC.anim, c0.anim), `parts: a different number of cues does not stretch it (${cC.anim} s, as without audio)`);
  ok(near(cN.anim, c0.anim), `parts: sync none does not stretch it (${cN.anim} s, as without audio)`);
} finally {
  await browser.close();
}
ok(errs.length === 0, 'no page errors' + (errs.length ? ': ' + errs.slice(0, 5).join(' | ') : ''));
console.log(fails ? `test-sync-fallback: ${fails} failed` : 'test-sync-fallback: all ok');
process.exit(fails ? 1 : 0);
