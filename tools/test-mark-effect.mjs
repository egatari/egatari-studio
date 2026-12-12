// test-all: unit
// 強調の効果 {mark:ID|効果}（format spec §8.2・schema/deck-marks.schema.json は 5 つに閉じている。handoff #185 の 1）の品質チェックの試験
//   node tools/test-mark-effect.mjs [作業フォルダ]
// 1. 編集アプリの道筋（kit/core/check-source.mjs の sourceFindings）：5 つ（underline・circle・box・spot・laser）と省略は知らせない、ほかの効果は markEffect（エラー）
// 2. コマンド版（kit/check.mjs）も同じ判定・code・値（ブラウザの段で回るので、ここでは書き方を照らす）。組み立ての知らせ（mark: 効果…）は品質チェックに重ねない
// 3. 知らせの言葉（kit/check-messages.mjs）：日本語と英語
// ブラウザは使わない
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { sourceFindings } from '../kit/core/check-source.mjs';
import { MARK_EFFECTS } from '../kit/core/narration-parse.mjs';
import { message, ruleOf } from '../kit/check-messages.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = process.argv[2] ? path.resolve(process.argv[2]) : fs.mkdtempSync(path.join(os.tmpdir(), 'test-mark-effect-'));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let n = 0, fail = 0;
const t = async (name, fn) => { n++; try { await fn(); console.log('ok   ' + name); } catch (e) { fail++; console.log('FAIL ' + name + '\n     ' + String(e.message).split('\n').join('\n     ')); } };

const deck = `<!DOCTYPE html>
<html lang="ja" data-theme="default">
<head><meta charset="utf-8"><title>強調の効果</title></head>
<body><div id="stage">
<section class="slide" id="s-good"><h2>正しい効果</h2><div class="body"><ul><li id="a">一つ目</li><li id="b">二つ目</li></ul></div><div class="concl"><span>結論</span></div></section>
<section class="slide" id="s-bad"><h2>知らない効果</h2><div class="body"><ul><li id="c">三つ目</li><li id="d">四つ目</li></ul></div><div class="concl"><span>結論</span></div></section>
</div></body></html>
`;
const narration = `## 正しい効果 {#s-good}

[0] {mark:a}一つ目を見ます。{mark:b|circle}二つ目も見ます。{mark:a|box}{mark:b|spot}{mark:a|laser}{mark:b|underline|hold=2}
[concl] 結論です。

## 知らない効果 {#s-bad}

[0] {mark:c|wobble}三つ目を見ます。{mark:d|Circle}四つ目も見ます。
[concl] 結論です。
`;
const BAD = [['c', 'wobble'], ['d', 'Circle']];

await t('5 つの効果はプレーヤーと同じ（underline・circle・box・spot・laser）', () => {
  assert.deepEqual(MARK_EFFECTS, ['underline', 'circle', 'box', 'spot', 'laser']);
});

await t('編集アプリの道筋（sourceFindings）：知らない効果だけが markEffect（エラー）。5 つと省略・hold は知らせない', () => {
  const f = sourceFindings({ deck, narration }).filter((x) => x.code === 'markEffect');
  assert.deepEqual(f.map((x) => [x.i, x.sev, x.a.id, x.a.effect, x.step]), BAD.map(([id, e]) => [1, 'error', id, e, '0']));
  assert.ok(f.every((x) => Number.isInteger(x.a.line)));
});

await t('コマンド版（kit/check.mjs）も同じ MARK_EFFECTS・code・値の形で出し、組み立ての知らせ（mark: 効果…）は重ねない。rule は R-marks', () => {
  const cli = fs.readFileSync(path.join(ROOT, 'kit/check.mjs'), 'utf8');
  assert.ok(cli.includes("if (b.type === 'mark' && !MARK_EFFECTS.includes(b.effect)) report(i, 'error', 'markEffect', { id: b.id, effect: b.effect, line: seg.line }, seg.stepKey);"));
  assert.ok(cli.includes('if (!noBrowser && /^mark: 効果/.test(w)) continue;'));
  const llm = fs.readFileSync(path.join(ROOT, 'app/llm.js'), 'utf8');
  assert.ok(llm.includes('!/^mark: (目印|効果)/.test(w)'));
  assert.equal(ruleOf('markEffect'), 'R-marks');
});

await t('知らせの言葉：日本語と英語に効果の名前と 5 つの名前', () => {
  const a = { id: 'c', effect: 'wobble', line: 7 };
  const ja = message('ja', 'markEffect', a), en = message('en', 'markEffect', a);
  for (const s of [ja, en]) { assert.ok(s.includes('wobble') && s.includes('7')); for (const e of MARK_EFFECTS) assert.ok(s.includes(e), e); }
});

fs.rmSync(work, { recursive: true, force: true });
console.log(fail ? `${fail} of ${n} failed` : `${n} passed`);
process.exit(fail ? 1 : 0);
