// ライブの結果（拡張 live の §3 Results。形は egatari/live の PROTOCOL.md の results、写しは FORMAT.LIVE_VENDOR_DIR の schema.json の $defs/results）。
// ホストがライブのサービスからダウンロードした JSON を読み、作業フォルダの FORMAT.LIVE_RESULTS_DIR に置いて、ファイルに重ねて見せるための純ロジック。
// Node にもブラウザにも依存しない（DOM・fs・時計に触れない）
//
//   parseResults(bytes)          → {ok: true, results, skipped} | {ok: false, code, errors}。code：'too-large' | 'not-utf8' | 'not-json' | 'not-results'
//                                  （写しの Schema と同じ形か。tools/test-live-results.mjs が ajv と比べる）
//                                  読み手は知らない項目と種類を無視する（拡張 live §3：Results readers MUST ignore unknown members and unknown kinds）。
//                                  results からは落とし、skipped に {members: [名前…], kinds: {種類: 件数}} で数える（読んだ字そのまま。表示は skippedNotice）。
//                                  知っている項目の形が壊れていれば今までどおり断る。取り込むときの JSON の bytes はそのまま残す（呼ぶ側が bytes を書く）
//   isLiveResults(bytes)         結果のファイルか（中身で見分ける。名前を替えても分かる）
//   summarizeResults(results)    {questions, responses, polls: [{id, step, prompt, choices, counts, total}]}（投票は活動の並び、その後に活動にない投票）
//   resultsDate(results)         開いた日（window.from の日付。その時刻の時間帯のまま）
//   roomMatch(results, live)     'match' | 'mismatch' | 'none'（ファイルの extensions.live にライブがない）
//   resultsPath(results, taken)  置く場所（live-results/live-<room>-<date>.json。同じ名前があれば -2・-3 …）
//   isResultsPath(p)             live-results/ の下か
//   relocateResults(files, cfg)  添付にある結果（前のバージョンで取り込んだもの）を live-results/ へ移す（展開・フォルダに書き出す）
//   gitignoreCovers(text)        .gitignore が live-results/ を外しているか（gitignoreNotice：外していないときの知らせ）
//
// 結果には参加者が打った字（質問・名前）が入る：参加者の記録（format spec §3.8 は添付に入れない）。拡張 live §3：エディタは読んでファイルに重ねて
// 見せてよいが、ファイルにも派生にも書かない。だから作業フォルダの live-results/ にだけ置く（ビルドは読まない。kit/core/build-core.mjs）。表示は必ず文字として（textContent）
import { FORMAT } from './format.mjs';
import { configObject, updateConfig } from './config-file.mjs';

export const RESULTS_MAX_BYTES = 10 * 1024 * 1024;   // 読む上限（添付 1 つの上限と同じ大きさ。kit/core/attachments.mjs の ATTACH_LIMITS.fileBytes）

// 写しの Schema の $defs と同じ形（room・pid・activityId・stepKey・itemId・datetime）と上限
const RE = {
  room: /^r-[a-z2-7]{8}$/,
  pid: /^[A-Za-z0-9_-]{16,43}$/,
  activity: /^[A-Za-z0-9_-]{1,32}$/,
  step: /^(\*|[^\u0000-\u001f\u007f:]{1,80}:[^\u0000-\u001f\u007f:]{1,16})$/,
  item: /^q-[a-z2-7]{10}$/,
  group: /^g-[a-z2-7]{10}$/,
  sha256: /^[0-9a-f]{64}$/,
  datetime: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/,
};
const MAX = { prompt: 300, choice: 100, choices: 12, name: 40, text: 500, choiceIndex: 11, label: 80, reply: 200, strokes: 20, strokePoints: 500 };
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const str = (v) => typeof v === 'string';
// JSON Schema の maxLength は Unicode の符号位置で数える
const cps = (s) => { let n = 0; for (const _ of s) n++; return n; };
const short = (s, n) => str(s) && cps(s) <= n;
const onlyKeys = (o, keys, at, e) => { for (const k of Object.keys(o)) if (!keys.includes(k)) e.push(`${at}: unknown member "${k.slice(0, 40)}"`); };
const need = (o, keys, at, e) => { for (const k of keys) if (!own(o, k)) e.push(`${at}: "${k}" is missing`); };

// 知らない項目・種類を落とす（読み手は無視する。拡張 live §3）。知っている形が壊れているかは resultsErrors が見る。
// 返すもの：{value, skipped: {members: [名前…], kinds: {種類: 件数}}}。入れ物の形が違うところ（オブジェクトでない等）は触らず検査に任せる
const SKIP_MAX = 50;
const KEYS = {
  results: ['v', 'room', 'window', 'activities', 'responses', 'exportedAt'], window: ['from', 'to'],
  qa: ['id', 'kind', 'label'], confused: ['id', 'kind', 'label'], poll: ['id', 'kind', 'prompt', 'choices', 'label'],
  rqa: ['kind', 'activity', 'step', 'pid', 'at', 'id', 'text', 'read', 'answered', 'shown', 'hidden', 'name', 'strokes', 'sourceSha256', 'group', 'reply'],
  rconfused: ['kind', 'activity', 'step', 'pid', 'at'], rpoll: ['kind', 'activity', 'step', 'pid', 'at', 'choice', 'name'],
};
const KINDS = ['qa', 'confused', 'poll'];
export function tolerate(v) {
  const skipped = { members: [], kinds: {} };
  const member = (k) => { if (skipped.members.length < SKIP_MAX && !skipped.members.includes(k)) skipped.members.push(k); };
  const kind = (k) => { if (own(skipped.kinds, k) || Object.keys(skipped.kinds).length < SKIP_MAX) skipped.kinds[k] = (skipped.kinds[k] || 0) + 1; };
  const strip = (o, keys) => { const out = {}; for (const k of Object.keys(o)) { if (keys.includes(k)) out[k] = o[k]; else member(k); } return out; };
  // 種類が文字なのに知らないものは落として数える（種類がない・文字でないものは壊れているので残して検査で断る）
  const known = (x, kinds) => !(isObj(x) && str(x.kind) && x.kind !== '' && !kinds.includes(x.kind) && (kind(x.kind), true));
  if (!isObj(v)) return { value: v, skipped };
  const out = strip(v, KEYS.results);
  if (isObj(out.window)) out.window = strip(out.window, KEYS.window);
  if (isObj(out.activities)) {
    const acts = {};
    for (const [step, list] of Object.entries(out.activities)) {
      acts[step] = Array.isArray(list) ? list.filter((a) => known(a, KINDS)).map((a) => (isObj(a) && KINDS.includes(a.kind) ? strip(a, KEYS[a.kind]) : a)) : list;
    }
    out.activities = acts;
  }
  if (Array.isArray(out.responses)) out.responses = out.responses.filter((r) => known(r, KINDS)).map((r) => (isObj(r) && KINDS.includes(r.kind) ? strip(r, KEYS['r' + r.kind]) : r));
  return { value: out, skipped };
}
export const hasSkipped = (s) => !!s && (s.members.length > 0 || Object.keys(s.kinds).length > 0);
const clip = (x) => { const t = String(x).replace(/[\u0000-\u001f\u007f]/g, ' '); return cps(t) > 40 ? [...t].slice(0, 40).join('') + '…' : t; };
// 知らなかった項目の知らせ（1 行。名前は読んだ字をそのまま出すので、呼ぶ側は必ず textContent / 文字として出す）。なければ null
export function skippedNotice(s, lang) {
  if (!hasSkipped(s)) return null;
  const names = [...s.members.map(clip), ...Object.entries(s.kinds).map(([k, n]) => `${clip(k)} ×${n}`)];
  const shown = names.slice(0, 10), more = names.length - shown.length;
  const list = shown.join(lang === 'en' ? ', ' : '・') + (more > 0 ? (lang === 'en' ? `, and ${more} more` : `・ほか ${more} 件`) : '');
  return lang === 'en'
    ? `Items this Studio version doesn't know (${list}) were not imported. The file itself is kept as it is.`
    : `このバージョンの Studio が知らない項目（${list}）は取り込みませんでした。ファイルそのものはそのまま残します`;
}

function checkActivity(a, at, e) {
  if (!isObj(a)) { e.push(`${at}: not an object`); return; }
  // label：ステップの表示名（任意）。confused：「わからない」の一押し（文なし）
  if (a.kind === 'qa' || a.kind === 'confused') { onlyKeys(a, ['id', 'kind', 'label'], at, e); need(a, ['id', 'kind'], at, e); }
  else if (a.kind === 'poll') {
    onlyKeys(a, ['id', 'kind', 'prompt', 'choices', 'label'], at, e); need(a, ['id', 'kind'], at, e);
    if (own(a, 'prompt') && !short(a.prompt, MAX.prompt)) e.push(`${at}.prompt: not a string of at most ${MAX.prompt} characters`);
    if (own(a, 'choices') && !(Array.isArray(a.choices) && a.choices.length <= MAX.choices && a.choices.every((c) => short(c, MAX.choice)))) e.push(`${at}.choices: not a list of at most ${MAX.choices} strings of at most ${MAX.choice} characters`);
  } else { e.push(`${at}.kind: not "qa", "confused" or "poll"`); return; }
  if (own(a, 'label') && !short(a.label, MAX.label)) e.push(`${at}.label: not a string of at most ${MAX.label} characters`);
  if (own(a, 'id') && !(str(a.id) && RE.activity.test(a.id))) e.push(`${at}.id: not an activity id`);
}
// 囲んだところ（写しの $defs/strokes）：1〜20 本、1 本 2〜500 点、点は舞台の座標 [x (0–1280), y (0–720)]
const isPoint = (p) => Array.isArray(p) && p.length === 2 && typeof p[0] === 'number' && typeof p[1] === 'number' && p[0] >= 0 && p[0] <= 1280 && p[1] >= 0 && p[1] <= 720;
const isStrokes = (v) => Array.isArray(v) && v.length >= 1 && v.length <= MAX.strokes && v.every((s) => Array.isArray(s) && s.length >= 2 && s.length <= MAX.strokePoints && s.every(isPoint));
function checkResponse(r, at, e) {
  if (!isObj(r)) { e.push(`${at}: not an object`); return; }
  const common = ['kind', 'activity', 'step', 'pid', 'at'];
  if (r.kind === 'qa') {
    const req = [...common, 'id', 'text', 'read', 'answered', 'shown', 'hidden'];
    onlyKeys(r, [...req, 'name', 'strokes', 'sourceSha256', 'group', 'reply'], at, e); need(r, req, at, e);
    if (own(r, 'id') && !(str(r.id) && RE.item.test(r.id))) e.push(`${at}.id: not a question id`);
    if (own(r, 'strokes') && !isStrokes(r.strokes)) e.push(`${at}.strokes: not a circled region (strokes in stage coordinates)`);
    if (own(r, 'sourceSha256') && !(str(r.sourceSha256) && RE.sha256.test(r.sourceSha256))) e.push(`${at}.sourceSha256: not a sha256`);
    if (own(r, 'group') && !(str(r.group) && RE.group.test(r.group))) e.push(`${at}.group: not a group id`);
    if (own(r, 'reply')) {
      const y = r.reply;
      if (!isObj(y) || Object.keys(y).some((k) => !['text', 'at', 'public'].includes(k)) || !(str(y.text) && cps(y.text) >= 1 && cps(y.text) <= MAX.reply) || !(str(y.at) && RE.datetime.test(y.at)) || typeof y.public !== 'boolean') e.push(`${at}.reply: not a reply {text, at, public}`);
    }
    if (own(r, 'text') && !short(r.text, MAX.text)) e.push(`${at}.text: not a string of at most ${MAX.text} characters`);
    for (const k of ['read', 'answered', 'shown', 'hidden']) if (own(r, k) && typeof r[k] !== 'boolean') e.push(`${at}.${k}: not true or false`);
  } else if (r.kind === 'poll') {
    const req = [...common, 'choice'];
    onlyKeys(r, [...req, 'name'], at, e); need(r, req, at, e);
    if (own(r, 'choice') && !(Number.isInteger(r.choice) && r.choice >= 0 && r.choice <= MAX.choiceIndex)) e.push(`${at}.choice: not an integer from 0 to ${MAX.choiceIndex}`);
  } else if (r.kind === 'confused') {
    onlyKeys(r, common, at, e); need(r, common, at, e);
  } else { e.push(`${at}.kind: not "qa", "confused" or "poll"`); return; }
  if (own(r, 'activity') && !(str(r.activity) && RE.activity.test(r.activity))) e.push(`${at}.activity: not an activity id`);
  if (own(r, 'step') && !(str(r.step) && RE.step.test(r.step))) e.push(`${at}.step: not a step key`);
  if (own(r, 'pid') && !(str(r.pid) && RE.pid.test(r.pid))) e.push(`${at}.pid: not a participant id`);
  if (own(r, 'at') && !(str(r.at) && RE.datetime.test(r.at))) e.push(`${at}.at: not an RFC 3339 time`);
  if (own(r, 'name') && !short(r.name, MAX.name)) e.push(`${at}.name: not a string of at most ${MAX.name} characters`);
}
// 写しの Schema の $defs/results と同じ判定。返すもの：エラーの配列（[] なら正しい。多すぎるときは始めの 20）
export function resultsErrors(v) {
  const e = [];
  if (!isObj(v)) return ['not an object'];
  const keys = ['v', 'room', 'window', 'activities', 'responses', 'exportedAt'];
  onlyKeys(v, keys, 'results', e); need(v, keys, 'results', e);
  if (own(v, 'v') && v.v !== 1) e.push('v: not 1');
  if (own(v, 'room') && !(str(v.room) && RE.room.test(v.room))) e.push('room: not a room id (r- and 8 characters)');
  if (own(v, 'window')) {
    const w = v.window;
    if (!isObj(w)) e.push('window: not an object');
    else { onlyKeys(w, ['from', 'to'], 'window', e); need(w, ['from', 'to'], 'window', e); for (const k of ['from', 'to']) if (own(w, k) && !(str(w[k]) && RE.datetime.test(w[k]))) e.push(`window.${k}: not an RFC 3339 time`); }
  }
  if (own(v, 'exportedAt') && !(str(v.exportedAt) && RE.datetime.test(v.exportedAt))) e.push('exportedAt: not an RFC 3339 time');
  if (own(v, 'activities')) {
    if (!isObj(v.activities)) e.push('activities: not an object');
    else for (const [k, list] of Object.entries(v.activities)) {
      if (!RE.step.test(k)) e.push(`activities: "${k.slice(0, 40)}" is not a step key`);
      if (!Array.isArray(list)) { e.push(`activities["${k.slice(0, 40)}"]: not a list`); continue; }
      list.forEach((a, i) => checkActivity(a, `activities["${k.slice(0, 40)}"][${i}]`, e));
      if (e.length > 20) break;
    }
  }
  if (own(v, 'responses')) {
    if (!Array.isArray(v.responses)) e.push('responses: not a list');
    else for (let i = 0; i < v.responses.length && e.length <= 20; i++) checkResponse(v.responses[i], `responses[${i}]`, e);
  }
  return e.slice(0, 20);
}

// bytes（Uint8Array）を読む：上限・UTF-8（BOM は除く）・JSON・Schema の形
export function parseResults(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (b.length > RESULTS_MAX_BYTES) return { ok: false, code: 'too-large', errors: [`${b.length} bytes, over the limit of ${RESULTS_MAX_BYTES}`], n: b.length };
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(b); } catch { return { ok: false, code: 'not-utf8', errors: ['not UTF-8 text'] }; }
  let v;
  try { v = JSON.parse(text.replace(/^﻿/, '')); } catch (err) { return { ok: false, code: 'not-json', errors: [String((err && err.message) || err).slice(0, 200)] }; }
  const { value, skipped } = tolerate(v);
  const errors = resultsErrors(value);
  if (errors.length) return { ok: false, code: 'not-results', errors };
  return { ok: true, results: value, skipped };
}
// 中身で見分ける（JSON で、結果の形のもの）。大きなものは JSON にする前に、先頭の印で外す
export function isLiveResults(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!b.length || b.length > RESULTS_MAX_BYTES) return false;
  const head = new TextDecoder('utf-8').decode(b.subarray(0, 64)).replace(/^﻿/, '').trimStart();
  if (head[0] !== '{') return false;
  return parseResults(b).ok;
}

// 投票ごとの数と、質問の数。投票の並びは活動（その段階の順、"*" が先）、その後に活動にない投票（結果から推した部屋は choices がない）
export function summarizeResults(r) {
  const polls = new Map();
  const acts = isObj(r.activities) ? r.activities : {};
  const keys = Object.keys(acts).sort((a, b) => (a === '*' ? -1 : b === '*' ? 1 : 0));
  for (const step of keys) for (const a of acts[step] || []) if (a.kind === 'poll' && !polls.has(a.id)) polls.set(a.id, { id: a.id, step, prompt: str(a.prompt) ? a.prompt : '', choices: Array.isArray(a.choices) ? a.choices.slice() : [], counts: [], total: 0 });
  let questions = 0;
  for (const x of r.responses || []) {
    if (x.kind === 'qa') { questions++; continue; }
    if (x.kind !== 'poll') continue;
    if (!polls.has(x.activity)) polls.set(x.activity, { id: x.activity, step: x.step, prompt: '', choices: [], counts: [], total: 0 });
    const p = polls.get(x.activity);
    p.counts[x.choice] = (p.counts[x.choice] || 0) + 1;
    p.total++;
  }
  for (const p of polls.values()) { const n = Math.max(p.choices.length, p.counts.length); p.counts = Array.from({ length: n }, (_, i) => p.counts[i] || 0); }
  return { questions, responses: (r.responses || []).length, polls: [...polls.values()] };
}
// 1 行の短い要約（添付の一覧に出す。字は呼ぶ側が textContent で出す）
export function summaryLines(s, lang) {
  const en = lang === 'en';
  const lines = [en ? `Questions: ${s.questions}` : `質問 ${s.questions} 件`];
  for (const p of s.polls) {
    const parts = p.counts.map((n, i) => `${p.choices[i] !== undefined && p.choices[i] !== '' ? p.choices[i] : '#' + (i + 1)}: ${n}`);
    const head = (en ? 'Poll ' : '投票 ') + p.id + (p.prompt ? (en ? ` “${p.prompt}”` : `「${p.prompt}」`) : '');
    lines.push(`${head} — ${parts.length ? parts.join(' · ') : (en ? 'no votes' : '投票なし')}`);
  }
  return lines;
}

export const resultsDate = (r) => r.window.from.slice(0, 10);
// ファイルの設定（FORMAT.CONFIG_FILE の extensions.live。鍵なし）のライブと比べる
export function roomMatch(r, live) {
  if (isObj(live) && Number.isInteger(live.v) && live.v > 1) return 'none';
  const room = isObj(live) && str(live.room) ? live.room : null;
  if (!room) return 'none';
  return room === r.room ? 'match' : 'mismatch';
}
const DIR = FORMAT.LIVE_RESULTS_DIR;
export const isResultsPath = (p) => typeof p === 'string' && (p === DIR || p.startsWith(DIR + '/'));
// 置く場所。taken(path) → bool：もうある名前（同じライブと日付を 2 度取り込むときは -2・-3 …）
export function resultsPath(r, taken = () => false) {
  const base = `${DIR}/live-${r.room}-${resultsDate(r)}`;
  let path = base + '.json';
  for (let n = 2; taken(path); n++) path = `${base}-${n}.json`;
  return path;
}

// 添付（attachments/）にある結果を live-results/ へ移す（前のバージョンの Studio が取り込んだもの。展開・フォルダに書き出すとき）。
// files：Map(path → Uint8Array)（書き換える）。cfgText：設定のファイルの字（null 可）。添付の一覧から移したものの項目を落とす（ほかはバイトのまま）。
// 返すもの：{moved: [{from, to}], cfgText}
export function relocateResults(files, cfgText) {
  const moved = [];
  const lower = new Set([...files.keys()].map((p) => p.toLowerCase()));
  for (const p of [...files.keys()].sort()) {
    if (!p.startsWith(FORMAT.ATTACH_DIR + '/') || !isLiveResults(files.get(p))) continue;
    const name = p.split('/').pop();
    const stem = name.replace(/\.json$/i, '');
    let to = `${DIR}/${stem}.json`;
    for (let n = 2; lower.has(to.toLowerCase()); n++) to = `${DIR}/${stem}-${n}.json`;
    files.set(to, files.get(p)); files.delete(p);
    lower.add(to.toLowerCase());
    moved.push({ from: p, to });
  }
  if (moved.length && cfgText) {
    const conf = configObject(cfgText);
    const KEY = FORMAT.ATTACH_KEY;
    if (Array.isArray(conf[KEY])) {
      const gone = new Set(moved.map((m) => m.from));
      const list = conf[KEY].filter((e) => !(isObj(e) && gone.has(e.path)));
      if (list.length !== conf[KEY].length) cfgText = updateConfig(cfgText, { [KEY]: list.length ? list : undefined });
    }
  }
  return { moved, cfgText };
}

// .gitignore（作業フォルダのルートのもの）が live-results/ を外しているか。よくある書き方だけを見る（否定の ! があれば外していないとみなす）
export function gitignoreCovers(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
  if (lines.some((l) => l.startsWith('!') && l.includes(DIR))) return false;
  const ok = new Set([DIR, DIR + '/', '/' + DIR, '/' + DIR + '/', '**/' + DIR, '**/' + DIR + '/', DIR + '/*', DIR + '/**', '/' + DIR + '/*', '/' + DIR + '/**', '*', '/*', '**']);
  return lines.some((l) => ok.has(l));
}
export function gitignoreNotice(lang) {
  return lang === 'en'
    ? `This working folder's .gitignore does not list ${DIR}/. If you put the folder in git, add a line “${DIR}/” so the results are not pushed`
    : `この作業フォルダの .gitignore に ${DIR}/ がありません。フォルダを git で管理しているなら、結果を push しないように「${DIR}/」の行を追加してください`;
}
