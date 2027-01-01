// 口述原稿（narration.md）の解析と書き換え。Node にもブラウザにも依存しない（fs・crypto を使わない）
// kit/narration.mjs（build・TTS）、server/dev.mjs（開発サーバー）、app/（編集アプリ）が共有する
// 書式は docs/contract.md §4
import { short } from './sha1.mjs';
import { findBare, applyReading, readingIn } from './readings.mjs';

export * from './narration-parse.mjs';
import { parseNarration, parseHeading, normalizeKey, headingLine, isStepKey, joinLines, parseExtLine, turnHead, roleOf, ROLE_LABELS, speakersOf, isSpeakerLine, parseSpeakerLine } from './narration-parse.mjs';
const HEAD = /^##\s+(.+?)\s*$/;

// ---------------------------------------------------------------- 書き換え（開発サーバーと編集アプリの口述原稿の引き出し。その段階の行だけを置き換える）
const stepOrder = (s) => (s === 'concl' ? Infinity : +s);

// parseNarration と同じ規則で、節（## 見出し）と段階（[k]）の行の範囲を求める
function scanNarration(lines) {
  const sections = [];
  let sec = null, blk = null, inComment = false;
  lines.forEach((ln, idx) => {
    if (inComment) { if (ln.includes('-->')) inComment = false; return; }
    if (/^\s*<!--/.test(ln) && !ln.includes('-->')) { inComment = true; return; }
    if (/^\s*<!--.*-->\s*$/.test(ln)) return;
    const h = ln.match(HEAD);
    if (h) {
      if (sec) sec.end = idx;
      sec = { key: parseHeading(h[1]).key, head: idx, end: lines.length, blocks: [], lastContent: idx };
      sections.push(sec); blk = null; return;
    }
    if (/^#\s/.test(ln)) return;
    const m = ln.match(/^\s*\[(\d+|concl)\]\s*(.*)$/);
    // 使えない番号（[01] など）は段階ではないが、前の段階の続きにもしない（parseNarration と同じ）
    if (m && sec && !isStepKey(m[1])) { blk = null; sec.lastContent = idx; return; }
    if (m && sec) {
      blk = { step: m[1], start: idx, end: idx + 1 };
      sec.blocks.push(blk); sec.lastContent = idx; return;
    }
    if (ln.trim() && sec) { sec.lastContent = idx; if (blk) blk.end = idx + 1; }
  });
  return sections;
}
function oneLine(s) { return String(s).split(/\r?\n/).map((x) => x.trim()).filter(Boolean).join(''); }
// speakers：台本の話者の宣言。宣言した話者の発言は「<名前>: 」、ほかは役の名前で書く
function formatBlock(step, turns, speakers) {
  // 話者の表記：全員が Expert で 1 発言なら書かない。Expert が複数の発言のときは、書かないと 1 発言に
  // 繋がってしまう（parseNarration は話者のない行を前の発言の続きとして読む）ので Expert: を書く
  const bare = turns.length === 1 && turns[0].role === 'expert' && !turns[0].speaker && !turnHead(turns[0].text, speakers);
  const label = (t) => (t.speaker ? speakers.find((p) => p.id === t.speaker).name : ROLE_LABELS[t.role]);
  return turns.map((t, j) => (j ? '    ' : `[${step}] `) +
    (bare ? '' : `${label(t)}: `) + t.text);
}
// slideOrder：原稿のスライドの順。鍵の文字列か {key, id, heading}（build の slides）の配列。
// 新しい節の見出しは、id のあるスライドなら「## 見出し {#id}」にする
export function rewriteNarration(text, slideKey, stepKey, turns, slideOrder = []) {
  if (!isStepKey(stepKey)) throw new Error(`bad step key: ${stepKey}`);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  // 行ごとの改行（CRLF / LF）を覚えておき、触らない行はそのまま書き戻す。新しい行は文書の改行で
  const parts = String(text).split(/(\r?\n)/);
  const lines = [], eols = [];
  for (let j = 0; j < parts.length; j += 2) { lines.push(parts[j]); eols.push(parts[j + 1] ?? null); }
  const splice = (at, del, add) => { lines.splice(at, del, ...add); eols.splice(at, del, ...add.map(() => null)); };
  // 宣言にない話者の id は捨てて、役で書く
  const speakers = speakersOf(text);
  turns = turns.map((t) => {
    const p = t.speaker ? speakers.find((x) => x.id === t.speaker) : null;
    return { role: p ? p.role : roleOf(t.role), ...(p ? { speaker: p.id } : {}), text: oneLine(t.text) };
  }).filter((t) => t.text);
  const block = turns.length ? formatBlock(stepKey, turns, speakers) : [];
  const sections = scanNarration(lines);
  const sec = [...sections].reverse().find((s) => s.key === slideKey);
  if (sec) {
    const same = sec.blocks.filter((b) => b.step === stepKey);
    if (same.length) {
      // 同じ段階が複数あれば、効いている最後のものを置き換え、前のものは消す
      const last = same[same.length - 1];
      const keep = extLinesOf(lines, last, speakers);
      const add = withExt(stepKey, block, keep);
      // 拡張の行は文字も改行もそのまま
      // 新しい行は、置き換える行の同じ位置の改行を使う（改行の混ざった原稿でも、ほかの行と同じ書き方に）
      const was = eols.slice(last.start, last.end);
      const addEols = add.map((l, j) => { const k = keep.find((x) => x.text === l && !x.used); if (k) { k.used = true; return eols[k.idx]; } return was[Math.min(j, was.length - 1)] ?? null; });
      lines.splice(last.start, last.end - last.start, ...add);
      eols.splice(last.start, last.end - last.start, ...addEols);
      for (const b of same.slice(0, -1).reverse()) splice(b.start, b.end - b.start, []);
    } else if (block.length) {
      const later = sec.blocks.find((b) => stepOrder(b.step) > stepOrder(stepKey));
      const at = later ? later.start : sec.lastContent + 1;
      splice(at, 0, block);
    }
  } else if (block.length) {
    // 新しい節：原稿のスライドの順で、次のスライドの節の前に入れる
    const order = slideOrder.map((s) => (typeof s === 'string' ? { key: s } : s));
    const idx = order.findIndex((s) => s.key === slideKey);
    const nextSec = idx >= 0 ? order.slice(idx + 1).map((o) => sections.find((s) => s.key === o.key)).find(Boolean) : null;
    const add = [idx >= 0 && typeof slideOrder[idx] !== 'string' ? headingLine(order[idx]) : `## ${slideKey}`, ...block, ''];
    if (nextSec) splice(nextSec.head, 0, add);
    else {
      while (lines.length && lines[lines.length - 1] === '') { lines.pop(); eols.pop(); }
      splice(lines.length, 0, ['', ...add]);
    }
  }
  return lines.map((l, j) => l + (j < lines.length - 1 ? (eols[j] ?? eol) : '')).join('');
}
// 段階の行の範囲の中の拡張の行と、その前にある発言の数（書き換えた後も同じ発言の後ろに置く）
function extLinesOf(lines, blk, speakers) {
  const out = [];
  let n = 0;
  for (let j = blk.start; j < blk.end; j++) {
    const ln = lines[j];
    if (j === blk.start) { const m = ln.match(/^\s*\[(\d+|concl)\]\s*(.*)$/); if (m && m[2].trim()) n = 1; continue; }
    if (parseExtLine(ln)) { out.push({ idx: j, text: ln, after: n }); continue; }
    if (!ln.trim() || /^\s*<!--/.test(ln)) continue;
    if (turnHead(ln.trim(), speakers) || n === 0) n++;
  }
  return out;
}
// 新しい段階の行に拡張の行を差し込む。最初の発言の前のもの（と、発言が空になったとき）は「[k]」だけの行の後ろに
function withExt(step, block, ext) {
  if (!ext.length) return block;
  const n = block.length;
  const lead = ext.filter((x) => x.after === 0 || n === 0);
  const out = [];
  let body = block;
  if (lead.length) {
    out.push(`[${step}]`, ...lead.map((x) => x.text));
    body = block.map((l, j) => (j ? l : '    ' + l.replace(/^\[[^\]]*\]\s?/, '')));
  }
  body.forEach((l, j) => {
    out.push(l);
    for (const x of ext) if (x.after > 0 && Math.min(x.after, n) === j + 1) out.push(x.text);
  });
  return out;
}
// その段階の行（同じ段階が複数あればすべて）の短い hash。口述原稿の保存の衝突を見分けるのに使う
export function narrationRev(text, slideKey, stepKey) {
  const lines = String(text).split(/\r?\n/);
  const sec = [...scanNarration(lines)].reverse().find((s) => s.key === slideKey);
  const blocks = sec ? sec.blocks.filter((b) => b.step === stepKey).map((b) => lines.slice(b.start, b.end).join('\n')) : [];
  return short(JSON.stringify(blocks));
}
// その段階の発言（書いたままの文字列）。同じ段階が複数あれば効いている最後のもの
export function rawTurns(text, slideKey, stepKey) {
  if (text == null) return { turns: [], exists: false };
  const segs = parseNarration(text).filter((s) => s.slideKey === slideKey && s.stepKey === stepKey);
  const seg = segs[segs.length - 1];
  return seg ? { turns: seg.turns.map((t) => ({ role: t.role, ...(t.speaker ? { speaker: t.speaker } : {}), text: t.raw })), exists: true, line: seg.line } : { turns: [], exists: false };
}
// "鍵:段階" → [スライドの鍵, 段階]（スライドの鍵に : があってもよい）
export function splitKey(key) { const p = String(key).lastIndexOf(':'); return p < 0 ? [String(key), '0'] : [key.slice(0, p), key.slice(p + 1)]; }

// ---------------------------------------------------------------- 読み方（backlog #101）：台本のすべての発言の、読みの付いていない語
// exceptKey（"鍵:段階"）の段階は数えない・書かない（台本の欄で直している段階。欄の中で当て、その段階の保存で書く）
// 発言の行だけを見る：見出し・@x- の行・注（<!-- -->）・[k] と話者の印は触らない
function eachTurnLine(lines, exceptKey, fn) {
  const speakers = speakersOf(lines.join('\n'));
  const sections = scanNarration(lines);
  for (const sec of sections) {
    for (const b of sec.blocks) {
      if (exceptKey && `${sec.key}:${b.step}` === exceptKey) continue;
      let inComment = false;
      for (let j = b.start; j < b.end; j++) {
        const ln = lines[j];
        if (inComment) { if (ln.includes('-->')) inComment = false; continue; }
        if (/^\s*<!--/.test(ln)) { if (!ln.includes('-->')) inComment = true; continue; }
        if (parseExtLine(ln)) continue;
        const at = ln.match(/^\s*(?:\[(?:\d+|concl)\]\s*)?/)[0].length;
        const from = at + (turnHead(ln.slice(at), speakers)?.length ?? 0);
        const r = fn(ln.slice(from), `${sec.key}:${b.step}`);
        if (typeof r === 'string') lines[j] = ln.slice(0, from) + r;
      }
    }
  }
}
// ---------------------------------------------------------------- 話者の名前を変える（format spec 1.2 §8.2：宣言とその人のすべての発言を 1 度に）
// → {text} か {problem}：'unknown'（その id の宣言がない）・'name'（使えない名前）・'dupName'（ほかの話者の名前）・
//   'text'（新しい名前と同じ字で始まる行があり、その人の発言に変わってしまう。元の名前と同じ字で始まる本文が残るときも）
export function renameSpeaker(text, id, name) {
  const before = parseNarration(text), old = before.speakers.find((s) => s.id === id);
  if (!old) return { problem: 'unknown' };
  const p = parseSpeakerLine(`@speaker ${id} ${old.role} ${name}`, before.speakers.filter((s) => s.id !== id));
  if (!p.speaker) return { problem: p.problem === 'dupName' ? 'dupName' : 'name' };
  const parts = String(text).split(/(\r?\n)/), lines = parts.filter((_, j) => j % 2 === 0);
  const sections = scanNarration(lines), top = sections.length ? sections[0].head : lines.length;
  const decl = lines.findIndex((l, j) => j < top && isSpeakerLine(l) && parseSpeakerLine(l).speaker?.id === id);
  lines[decl] = lines[decl].replace(/^(\s*@speaker\s+\S+\s+\S+\s+).*$/, (_, a) => a + p.speaker.name);
  for (const b of sections.flatMap((s) => s.blocks)) for (let j = b.start; j < b.end; j++) {
    const at = lines[j].match(/^\s*(?:\[(?:\d+|concl)\]\s*)?/)[0].length, h = turnHead(lines[j].slice(at), before.speakers);
    if (!h || h.speaker !== id) continue;
    const head = lines[j].slice(at, at + h.length);
    lines[j] = lines[j].slice(0, at) + p.speaker.name + head.slice(head.search(/\s*[:：]/)) + lines[j].slice(at + h.length);
  }
  const out = lines.map((l, j) => l + (parts[2 * j + 1] ?? '')).join('');
  return turnsShape(parseNarration(out)) === turnsShape(before) ? { text: out } : { problem: 'text' };
}
// 話者の宣言を足す：最後の宣言の次に（なければ台本の初めに。空行を 1 つはさむ）。list：[{id, role, name}]（確かめたもの）
export function insertSpeakers(text, list) {
  if (!list.length) return String(text);
  const eol = String(text).includes('\r\n') ? '\r\n' : '\n', lines = String(text).split(/\r?\n/), ids = speakersOf(text).map((s) => s.id);
  const add = list.map((s) => `@speaker ${s.id} ${s.role} ${s.name}`).join(eol) + eol;
  const at = ids.length ? lines.findIndex((l) => isSpeakerLine(l) && parseSpeakerLine(l).speaker?.id === ids[ids.length - 1]) + 1 : 0;
  const parts = String(text).split(/(\r?\n)/);
  const head = parts.slice(0, 2 * at).join(''), rest = parts.slice(2 * at).join('');
  return head + add + (at || !rest.trim() ? '' : eol) + rest;
}
// 編集画面の話者の欄（台本の欄の「話者…」）：op は
//   {op: 'add', name, role} → {text, id, n}（n：「<名前>:」で始まっていて、その人の発言になったステップの数）
//   {op: 'rename', id, name} → {text}、{op: 'remove', id} → {text}（発言がある人は 'used' で断る）
// できないときは {problem}（renameSpeaker と同じ語か 'role'・'used'）
export function editSpeakers(text, op) {
  const segs = parseNarration(text), list = segs.speakers;
  if (op.op === 'rename') return renameSpeaker(text, String(op.id), String(op.name ?? '').trim());
  if (op.op === 'remove') {
    if (!list.some((s) => s.id === op.id)) return { problem: 'unknown' };
    if (segs.some((s) => s.turns.some((t) => t.speaker === op.id))) return { problem: 'used' };
    const parts = String(text).split(/(\r?\n)/);
    const j = parts.findIndex((l, x) => x % 2 === 0 && isSpeakerLine(l) && parseSpeakerLine(l).speaker?.id === op.id);
    parts.splice(j, 2);
    return { text: parts.join('') };
  }
  if (op.op !== 'add') return { problem: 'unknown' };
  let id = 'speaker-1';
  for (let k = 2; list.some((s) => s.id === id); k++) id = `speaker-${k}`;
  const p = parseSpeakerLine(`@speaker ${id} ${String(op.role ?? '').trim() || '-'} ${String(op.name ?? '').trim()}`, list);
  if (!p.speaker) return { problem: p.problem === 'form' ? 'name' : p.problem };
  const out = insertSpeakers(text, [p.speaker]);
  return { text: out, id, n: parseNarration(out).filter((s) => s.turns.some((t) => t.speaker === id)).length };
}
// 発言の区切りと話者と本文（名前は入れない）。書き換えの前後で、だれの発言かが変わっていないかを比べる
const turnsShape = (segs) => JSON.stringify(segs.map((s) => [s.slideKey, s.stepKey, s.turns.map((t) => [t.role, t.speaker ?? null, t.raw])]));

export function narrationWord(text, word, exceptKey = null) {
  const lines = String(text ?? '').split(/\r?\n/);
  let count = 0, reading = null;
  eachTurnLine(lines, exceptKey, (s) => { count += findBare(s, word).length; if (reading === null) reading = readingIn(s, word); });
  return { count, reading };
}
export function applyNarrationReading(text, word, reading, exceptKey = null) {
  const parts = String(text ?? '').split(/(\r?\n)/);
  const lines = [], eols = [];
  for (let j = 0; j < parts.length; j += 2) { lines.push(parts[j]); eols.push(parts[j + 1] ?? ''); }
  let n = 0;
  eachTurnLine(lines, exceptKey, (s) => { const r = applyReading(s, word, reading); if (!r.n) return null; n += r.n; return r.text; });
  return { text: lines.map((l, j) => l + eols[j]).join(''), n };
}
