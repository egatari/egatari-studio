// 名前の付いた話者（台本の @speaker の宣言）の解析・書き戻し・hash・検索・読み上げの文の検査
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
//   node tools/test-speakers.mjs
import assert from 'node:assert/strict';
import { parseNarration, matchHead, renameSpeaker, narrationMap, inputCanonical, segDigestInput, needsSpeakers, speakerError, rewriteNarration, rawTurns, narrationWord, applyNarrationReading } from '../kit/core/narration-core.mjs';
import { narrRuns } from '../kit/core/find-replace.mjs';
import { spokenTurns } from '../kit/core/read-aloud.mjs';

let n = 0;
const ok = (name, f) => { f(); n++; console.log(`  ok ${name}`); };
const HEAD = '@speaker okawa expert 大川\n@speaker yu novice ユウ\n@speaker min novice ミン\n\n';
const SRC = `${HEAD}## 研究倫理とは {#s-k3f9q2}\n[0] 大川: 今日は研究倫理の話です。\n    ユウ： 規則を守ればよいのですか。\n    例: これは本文です。\n    ミン: 私もそう思っていました。\n[1] Facilitator: まとめましょう。\n`;
const turns = (t) => parseNarration(t)[0].turns.map((x) => [x.role, x.speaker ?? null, x.raw]);

ok('宣言した名前だけを話者として読み、ほかの「〜:」は本文に残す', () => {
  const segs = parseNarration(SRC);
  assert.deepEqual(segs.speakers, [{ id: 'okawa', name: '大川', role: 'expert' }, { id: 'yu', name: 'ユウ', role: 'novice' }, { id: 'min', name: 'ミン', role: 'novice' }]);
  assert.deepEqual(turns(SRC), [['expert', 'okawa', '今日は研究倫理の話です。'], ['novice', 'yu', '規則を守ればよいのですか。例: これは本文です。'], ['novice', 'min', '私もそう思っていました。']]);
  assert.equal(segs[1].turns[0].role, 'facilitator');
  assert.deepEqual(segs.warnings, []);
});
ok('宣言のない台本は今までと同じ（名前は本文、speaker の欄もない）', () => {
  const t = '## A\n[0] ユウ: 質問です。\n    Novice: はい\n';
  assert.deepEqual(turns(t), [['expert', null, 'ユウ: 質問です。'], ['novice', null, 'はい']]);
  const segs = parseNarration(t);
  assert.equal(needsSpeakers(segs), false);
  assert.equal(JSON.stringify(narrationMap(segs)).includes('speaker'), false);
  assert.equal(inputCanonical(segs[0]), '[["expert",["ユウ: 質問です。"],[]],["novice",["はい"],[]]]');
});
ok('Facilitator・Peer だけでも speakers-v1 が要る', () => {
  assert.equal(needsSpeakers(parseNarration('## A\n[0] Peer: はい\n')), true);
  assert.equal(needsSpeakers(parseNarration(HEAD + '## A\n[0] はい\n')), true);
});
ok('正しくない宣言は使わず、行の番号と理由を返す', () => {
  const bad = ['@speaker', '@speaker Yu novice ユウ', '@speaker yu student ユウ', '@speaker yu novice ユ:ウ', '@speaker yu novice Expert', '@speaker okawa peer 別の人', '@speaker b peer 大川', '@speaker peer peer ピア'];
  const why = ['form', 'id', 'role', 'name', 'name', 'dupId', 'dupName', 'id', 'place'];
  const segs = parseNarration('@speaker okawa expert 大川\n' + bad.join('\n') + '\n## A\n[0] 話\n@speaker z peer ゼット\n    続き\n');
  assert.deepEqual(segs.speakers.map((s) => s.id), ['okawa']);
  assert.deepEqual(segs.speakerProblems.map((p) => p.why), why);
  bad.forEach((_, j) => assert.equal(segs.speakerProblems[j].line, j + 2));
  assert.match(speakerError(segs), /line 2: .*line 12: /);
  assert.equal(speakerError(parseNarration(SRC)), null);
  assert.equal(segs[0].turns[0].raw, '話続き');   // 節の中の宣言は発言に混ざらない
});
ok('空白のある名前、前が同じ名前、注釈の中の宣言', () => {
  const t = '<!--\n@speaker x peer 消\n-->\n@speaker a expert Dr. Smith\n@speaker b novice Dr. Smith Jr.\n## A\n[0] Dr. Smith Jr.: Hi\n    Dr. Smith : Yes\n';
  assert.deepEqual(turns(t), [['novice', 'b', 'Hi'], ['expert', 'a', 'Yes']]);
  assert.equal(parseNarration(t).speakers.length, 2);
});
ok('名前は NFC にそろえて比べる', () => {
  const nfd = 'ガク'.normalize('NFD');
  assert.deepEqual(turns(`@speaker g peer ${nfd}\n## A\n[0] ガク: a\n    ${nfd}: b\n`), [['peer', 'g', 'a'], ['peer', 'g', 'b']]);
  assert.deepEqual(parseNarration(`@speaker g peer ガク\n@speaker h peer ${nfd}\n`).speakerProblems.map((p) => p.why), ['dupName']);
});
ok('inputHash：話者を替えると変わり、名前や役を直しても変わらない', () => {
  const h = (t) => inputCanonical(parseNarration(t)[0]);
  assert.equal(JSON.parse(h(SRC))[1][0], '@yu');
  assert.equal(h(SRC.replaceAll('ユウ', 'ゆう').replace('yu novice', 'yu peer')), h(SRC));
  assert.notEqual(h(SRC.replace('    ミン:', '    ユウ:')), h(SRC));
});
ok('音声の digest：その段階で話す人の声だけが入る', () => {
  const [a, b] = parseNarration(SRC);
  const v = (x) => ({ expert: 'bob', speakers: { okawa: 'bob', yu: 'alice', min: 'carol', ...x } });
  assert.notEqual(segDigestInput(a, v({ yu: 'dave' })), segDigestInput(a, v()));
  assert.equal(segDigestInput(b, v({ yu: 'dave' })), segDigestInput(b, { expert: 'bob' }));
});
ok('書き戻し：読んで書くと同じ台本になり、宣言も残る', () => {
  const src = SRC.replace('ユウ： ', 'ユウ: ').replace('\n    例: これ', '例: これ');
  assert.equal(rewriteNarration(src, 's-k3f9q2', '0', rawTurns(src, 's-k3f9q2', '0').turns), src);
  assert.equal(rewriteNarration(src, 's-k3f9q2', '1', rawTurns(src, 's-k3f9q2', '1').turns), src);
});
ok('書き戻し：宣言にない id は役で書き、話者の印に見える本文には Expert: を付ける', () => {
  const t = HEAD + '## A\n[0] x\n';
  assert.match(rewriteNarration(t, 'A', '0', [{ role: 'peer', speaker: 'gone', text: 'はい' }]), /\[0\] Peer: はい/);
  const w = rewriteNarration(t, 'A', '0', [{ role: 'expert', text: 'ユウ: と書いた本文' }]);
  assert.match(w, /\[0\] Expert: ユウ: と書いた本文/);
  assert.deepEqual(turns(w), [['expert', null, 'ユウ: と書いた本文']]);
});
ok('検索と読み方は、宣言と話者の名前に触らない', () => {
  assert.equal(narrRuns(SRC).some((r) => /@speaker|大川|ユウ|ミン/.test(r.raw)), false);
  const t = HEAD + '## A\n[0] ユウ: ユウと読む\n';
  assert.equal(narrationWord(t, 'ユウ').count, 1);
  assert.equal(applyNarrationReading(t, 'ユウ', 'ゆー').text, HEAD + '## A\n[0] ユウ: {ユウ|ゆー}と読む\n');
});
ok('読み上げの文は、話者の名前を読まず、役と話者を渡す', () => {
  assert.deepEqual(spokenTurns(parseNarration(SRC)[0].turns, { lang: 'ja' }).map((t) => [t.role, t.speaker, t.text.slice(0, 2)]), [['expert', 'okawa', '今日'], ['novice', 'yu', '規則'], ['novice', 'min', '私も']]);
  assert.deepEqual(['E: a', 'Novice: a', 'Facilitator: a', 'Peer: a', 'a'].map((s) => spokenTurns(s)[0].role), ['expert', 'novice', 'facilitator', 'peer', 'expert']);
});
ok('見出しは /^##\\s+(.+?)\\s*$/ と同じに読む', () => {
  for (const ln of ['## A', '##  A b \t', '##A', '##', '## ', '##  ', '##\u3000見出し\u3000', '### A', ' ## A', '## A\r', '## {#s-abcdef}', '## a\u2028b']) assert.equal(matchHead(ln)?.[1], ln.match(/^##\s+(.+?)\s*$/)?.[1], JSON.stringify(ln));
});
// 長さの 2 乗の時間がかかる式だと、20 万字の空白で 10 秒を超える。1 つずつ、遅い機械でも 2 秒に収まること
ok('長い空白のある行でも、長さに比例する時間で読む', () => {
  const W = ' '.repeat(200000), D = HEAD + '## A\n[0] 大川: 一。\n';
  const cases = { 発言: D + `あ${W}い: う\n`, 発言の頭: D + `大川${W}: う\n`, コロンの後: D + `大川:${W}x\n`, 宣言: `@speaker${W}\n` + D, 宣言の名前: `@speaker a expert あ${W}い\n` + D, 見出し: `${D}## あ${W}い\n[0] う\n`, 見出しの後: `${D}## あ${W}\n[0] う\n`, 見出しの鍵: `${D}## あ${W}い {#s-abcdef\n[0] う\n`, 強調: D + `{mark:a|b${W}c}\n`, 番号の後: `${D}[1]${W}x\n` };
  for (const [name, t] of Object.entries(cases)) for (const [what, f] of Object.entries({ 解析: () => parseNarration(t), 検索: () => narrRuns(t), 名前の変更: () => renameSpeaker(t, 'okawa', '小川') })) {
    const t0 = performance.now(); f(); const ms = performance.now() - t0;
    assert.ok(ms < 2000, `${name}・${what}: ${Math.round(ms)} ms`);
  }
});
console.log(`speakers: ${n} ok`);
