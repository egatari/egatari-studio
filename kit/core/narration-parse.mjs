// 台本の解析。発表者ビューでも共有する、環境・外部モジュールに依存しない部分。
// スライドの鍵（docs/contract.md §4、format spec §8.1）：section の id、なければ見出しの正規化
// （タグを除き、&nbsp; を空白とみなし、空白をすべて除いたもの）
export function normalizeKey(s) {
  return String(s).replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, '');
}

// スライドの id：英字で始まり、英数字・_・- が続く 64 字まで。作るときは s- と base32 の小文字 6 字（乱数）
export const SLIDE_ID = /^[A-Za-z][A-Za-z0-9_-]{0,63}$/;
export const isSlideId = (s) => typeof s === 'string' && SLIDE_ID.test(s);
const B32 = 'abcdefghijklmnopqrstuvwxyz234567';
// taken：使ってはいけない id（文書の中のすべての id と、スライドの鍵）。has(x) を持つもの（Set・Map）
// rand(n)：n バイトの乱数（Uint8Array）。既定は Web Crypto（Node 22 とブラウザの globalThis.crypto）
export function newSlideId(taken = new Set(), rand = (n) => globalThis.crypto.getRandomValues(new Uint8Array(n))) {
  for (let tries = 0; tries < 1000; tries++) {
    const id = 's-' + [...rand(6)].map((b) => B32[b & 31]).join('');
    if (!taken.has(id)) return id;
  }
  throw new Error('newSlideId: no free id');
}
// 段階の番号：0〜999 の 10 進（先頭の 0 なし）か concl
export const STEP_KEY = /^(?:0|[1-9]\d{0,2}|concl)$/;
export const isStepKey = (s) => STEP_KEY.test(String(s));

// 見出しの行（## の後ろ）→ {key, id, heading}。末尾の {#id} があればその id が鍵（見出しの文字列より強い）。
// なければ見出しの正規化（id と同じ文字列の見出し「## s-k3f9q2」は、正規化してもそのまま id になる）
// id が規則に合わないときも鍵には使い、badId を立てる（品質チェックが知らせる）
const HEAD_ID = /\{#([^{}\s]+)\}$/;
export function parseHeading(text) {
  const t = String(text).trim();
  const m = t.match(HEAD_ID);
  const head = m && t.slice(0, m.index).trimEnd();
  if (m && !EOL.test(head)) return { key: m[1], id: m[1], heading: head, badId: !isSlideId(m[1]) };
  return { key: normalizeKey(t), id: null, heading: t, badId: false };
}
const EOL = /[\n\r\u2028\u2029]/;
// 見出しの行「## 見出し」→ [行, 前後の空白を除いた見出し]。見出しでなければ null。見出しの行はどこでもこれで読む
// （/^##\s+(.+?)\s*$/ と同じ答え。その式は長い空白があると長さの 2 乗の時間がかかるので使わない）
export function matchHead(ln) {
  const s = String(ln);
  if (!s.startsWith('##') || !/\s/.test(s.charAt(2))) return null;
  const t = s.slice(3).trim();
  if (t) return EOL.test(t) ? null : [s, t];
  for (let i = s.length - 1; i > 2; i--) if (!EOL.test(s[i])) return [s, s[i]];   // 空白だけ
  return null;
}
// 見出しにする文字列：1 行・タグなし・よくある文字参照をほどく（{#id} の前に置く）
export function headingText(html) {
  return String(html ?? '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\\\(|\\\)/g, '')
    .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&')
    .replace(/\{#/g, '{ #').replace(/\s+/g, ' ').trim();
}
// 新しい節の見出しの行。slide は鍵の文字列か {key, id, heading}
export function headingLine(slide) {
  if (typeof slide === 'string') return `## ${slide}`;
  const h = headingText(slide.heading ?? '');
  if (slide.id && slide.key === slide.id) return h && h !== slide.id ? `## ${h} {#${slide.id}}` : `## ${slide.id}`;
  return `## ${h && normalizeKey(h) === slide.key ? h : slide.key}`;
}

// 役（format spec §1.3）：4 つに閉じる。知らない役は expert とみなす
export const ROLES = ['expert', 'novice', 'facilitator', 'peer'];
export const ROLE_LABELS = { expert: 'Expert', novice: 'Novice', facilitator: 'Facilitator', peer: 'Peer' };
export const roleOf = (r) => (ROLES.includes(r) ? r : 'expert');
const ROLE = /^(Expert|Novice|Facilitator|Peer|E|N)\s*[:：]\s*/;
const ROLE_OF = { Expert: 'expert', E: 'expert', Novice: 'novice', N: 'novice', Facilitator: 'facilitator', Peer: 'peer' };

// 名前の付いた話者（format spec 1.2 §8.2）：最初の節（## 見出し）より前の「@speaker <id> <役> <名前>」。1 行に 1 人
export const SPEAKER_ID = /^[a-z][a-z0-9-]{0,31}$/;
const SPEAKER_LINE = /^\s*@speaker(?=\s|$)/;
export const isSpeakerLine = (ln) => SPEAKER_LINE.test(String(ln));
// 宣言の行 → {speaker: {id, name, role}} か {problem：form・id・role・name・dupId・dupName}。id に役の 4 語は使えない（recipe.speakers で役の声の鍵になる）。speakers はそれまでの宣言（id と名前の重なりを見る）
export function parseSpeakerLine(ln, speakers = []) {
  const m = String(ln).trim().match(/^@speaker\s+(\S+)\s+(\S+)\s+(\S.*)$/);
  if (!m) return { problem: 'form' };
  const [, id, role] = m, name = m[3].normalize('NFC');
  if (!SPEAKER_ID.test(id) || ROLES.includes(id)) return { problem: 'id' };
  if (!ROLES.includes(role)) return { problem: 'role' };
  if (/[:：{}]/.test(name) || Object.hasOwn(ROLE_OF, name)) return { problem: 'name' };
  if (speakers.some((s) => s.id === id)) return { problem: 'dupId' };
  if (speakers.some((s) => s.name === name)) return { problem: 'dupName' };
  return { speaker: { id, name, role } };
}
// 発言の頭の話者の印：{role, speaker?（宣言した話者の id）, length（印の字の数）}。印がなければ null。宣言した名前だけを話者として読む（「例: 」などは本文）
// 名前に「:」は入らないので、最初の「:」の前が名前と同じかだけを見る。比べるのは NFC にそろえてから
export function turnHead(s, speakers = []) {
  const r = ROLE.exec(s);
  if (r) return { role: ROLE_OF[r[1]], length: r[0].length };
  const at = speakers.length ? s.search(/[:：]/) : -1;
  if (at < 0) return null;
  const name = s.slice(0, at).trimEnd().normalize('NFC'), p = speakers.find((x) => x.name === name);
  return p ? { role: p.role, speaker: p.id, length: s.length - s.slice(at + 1).trimStart().length } : null;
}
// 台本の話者の宣言：[{id, name, role}]（宣言の順。正しいものだけ）
export function speakersOf(text) { return parseNarration(text).speakers; }
// 使わなかった宣言があれば、書き出しを止める理由の文（なければ null）。その人の発言が前の人の続きになり、名前まで読み上げられるため
export const speakerError = (segs) => (segs.speakerProblems?.length
  ? `narration.md: ${segs.speakerProblems.map((p) => `line ${p.line}: "${p.text.slice(0, 60)}" (${SPEAKER_WHY[p.why]})`).join('; ')}` : null);
const SPEAKER_WHY = {
  form: 'write @speaker <id> <role> <name>', id: 'the id is a lowercase letter, then up to 31 of a-z, 0-9 and -, and not a role', role: `the role is one of ${ROLES.join(', ')}`,
  name: 'a name has no : or { }, and is not Expert, Novice, Facilitator, Peer, E or N', dupId: 'another speaker has this id', dupName: 'another speaker has this name', place: 'declare speakers before the first ## heading',
};
// requires の speakers-v1 が要る台本か：宣言があるか、facilitator・peer の発言がある
// 声を recipe.speakers から取る発言の鍵（format spec 1.2 §5.2）：宣言した話者は id、宣言のない facilitator・peer は役の名前。expert・novice は null（recipe.voice）
export const speakerKey = (t) => t.speaker || (t.role === 'facilitator' || t.role === 'peer' ? t.role : null);
export const speakerKeys = (seg) => [...new Set(seg.turns.map(speakerKey).filter(Boolean))].sort();
export const needsSpeakers = (segs) => (segs.speakers || []).length > 0 || segs.some((s) => s.turns.some((t) => t.role === 'facilitator' || t.role === 'peer'));

// 拡張の行（format spec §8.2・§9A）：段階の中の「@x-<名前>-<欄> <値>」。名前に - は入らない。
// 発言・表示・TTS・区切り・hash のどれにも入らず、段階ごとの ext: [{name, field, value, line}] として返す。
// 書き換え（rewriteNarration）でも行はそのまま残す
export const EXT_LINE = /^\s*@x-([a-z][a-z0-9]{0,31})-([a-z][a-z0-9-]{0,31})(?:[ \t]+(.*))?$/;
export function parseExtLine(ln) {
  const m = String(ln).match(EXT_LINE);
  return m ? { name: m[1], field: m[2], value: m[3] ?? '' } : null;
}

// 段階の中の区切り：{cue}（部品の同期点）と {mark:…}（注目の演出、docs/contract.md §7）。
// どちらも TTS では区切りになり、tts/synth.py がその時刻を cues に記録する
const BOUND = /\{(cue|mark:[^{}]*)\}/g;
// 読み {x|y}。{lang:…|…}（言語の区切り）は読みではない（format spec §8.2。lang: は予約語）
const READING = /\{(?!lang:)([^{}|]+)\|([^{}]+)\}/g;
export const MARK_EFFECTS = ['underline', 'circle', 'box', 'spot', 'laser'];

// "cue" / "mark:ID|effect|hold=2|label=字" / "mark:clear" → {type:'cue'} / {type:'mark', id, effect, hold, label?} / {type:'clear'}
// label（吹き出しの字。format spec §8.5 Labels）は空なら書かない（markFindings が知らせる）。読まれず、inputHash にも入らない（boundToken）
export function parseBound(tok) {
  if (tok === 'cue') return { type: 'cue' };
  const [id, ...opts] = tok.slice(5).split('|').map((x) => x.trim());
  if (id === 'clear') return { type: 'clear' };
  const b = { type: 'mark', id, effect: 'underline', hold: null };
  for (const o of opts) {
    const h = o.match(/^hold\s*=\s*([\d.]+)$/);
    const l = o.match(/^label\s*=\s*(.*)$/s);
    if (h) b.hold = +h[1];
    else if (l) { if (l[1]) b.label = l[1]; }
    else if (o) b.effect = o;
  }
  return b;
}

// 強調の書き方の知らせ（format spec §8.5。品質チェックの 2 つの道筋 kit/check.mjs・kit/core/check-source.mjs が使う）：[{sev, code, a}]
// markEffect：5 つにない効果、markOption：hold・label のほかの「名前=」（note=・text= など）、markLabelEmpty：字のない label=、
// markLabelLong：全角 20 字を超える吹き出し（半角は 0.5 字）、markLabelLaser：hold のない laser に付けた吹き出し（1.5 秒で消えて読めない）
export const MARK_LABEL_MAX = 20;
const labelWidth = (s) => [...s].reduce((n, c) => n + (c.codePointAt(0) < 0x2000 ? 0.5 : 1), 0);
export function markFindings(seg) {
  const out = [];
  const add = (sev, code, b, more) => out.push({ sev, code, a: { id: b.id, ...more, line: seg.line } });
  for (const b of seg.bounds || []) {
    if (b.type !== 'mark') continue;
    const eq = b.effect.indexOf('='), opt = eq < 0 ? null : b.effect.slice(0, eq).trimEnd();
    if (opt !== null && opt !== 'hold') add('error', 'markOption', b, { opt: b.effect, name: opt });
    else if (!MARK_EFFECTS.includes(b.effect)) add('error', 'markEffect', b, { effect: b.effect });
    if (b.label === undefined) continue;
    if (labelWidth(b.label) > MARK_LABEL_MAX) add('warn', 'markLabelLong', b, { t: b.label, max: MARK_LABEL_MAX });
    if (b.effect === 'laser' && b.hold === null) add('warn', 'markLabelLaser', b, { t: b.label });
  }
  for (const t of seg.turns || []) for (const m of stripNotes(t.raw || '').matchAll(/\{mark:([^{}|]*)[^{}]*\|\s*label\s*=\s*(?=[|}])/g)) add('warn', 'markLabelEmpty', { id: m[1].trim() }, {});
  return out;
}

// 発表者への指示。最初の } までで、入れ子は不可。読み・区切りより先に除く。
export const NOTE = /\{note:([^{}]*)\}/g;
// 表情（format spec §8.2、拡張 cast §2.5）：{face:<表情>}。{note} と同じく表示・字幕・ttsParts・inputHash に入らず、区切りでもない。
// 知らない表情も外す（品質チェックが faceProblems で知らせる）。意味（いつ表情が変わるか）は拡張 cast（kit/core/cast.mjs の stepFaces）
export const FACE = /\{face:([^{}]*)\}/g;
export const FACE_EXPRESSIONS = ['neutral', 'happy', 'sad', 'angry', 'surprised', 'fear', 'relaxed'];
// 指示（{note:…}）と表情（{face:…}）を外す。読み・区切りより先に
export function stripNotes(raw) { return String(raw).replace(NOTE, '').replace(FACE, ''); }
// {face:…} の書き損じ（閉じ忘れ・中の { や }：kind 'form'）と、知らない表情（kind 'unknown'。expr はその名前）
export function faceProblems(raw) {
  const out = [];
  const s = String(raw);
  for (const m of s.matchAll(/\{face:([^}]*)(\}|$)/g)) {
    if (!m[2] || m[1].includes('{') || s[m.index + m[0].length] === '}') out.push({ text: m[0], offset: m.index, kind: 'form' });
    else if (!FACE_EXPRESSIONS.includes(m[1].trim())) out.push({ text: m[0], offset: m.index, kind: 'unknown', expr: m[1].trim() });
  }
  return out;
}
// 本文に紛れた { と、閉じ忘れを検査。最初の } は終端なので、その直後の余分な } も知らせる。
export function noteProblems(raw) {
  const out = [];
  for (const m of String(raw).matchAll(/\{note:([^}]*)(\}|$)/g)) {
    if (!m[2] || m[1].includes('{') || raw[m.index + m[0].length] === '}') out.push({ text: m[0], offset: m.index });
  }
  return out;
}
// 言語の区切り（format spec §8.2）：{lang:<タグ>|<文>}。台本の言語と違う言語の文を、その言語の声で読むための印。
// <文> は最初の } まで。空でなく { } を含まない。区切り（{cue}・{mark}）ではなく、文は表示にも字幕にもそのまま出て、読まれる。
// 中に { } があるもの・閉じていないものは区切りにならず、元の字のまま残る（品質チェックが langSpanProblems で知らせる）
export const LANG_SPAN = /\{lang:([^{}|]*)\|([^{}]*)\}/g;
export const hasLangSpan = (raw) => /\{lang:[^{}|]*\|[^{}]*\}/.test(String(raw));
// BCP 47（RFC 5646）の形として正しい言語タグか（大文字・小文字は問わない）。同じ variant・同じ singleton（拡張の 1 字）が 2 度出るものは断る（RFC 5646 §2.2.5・§2.2.6）。登録の有無は見ない
const ALNUM = '[a-z0-9]';
const LANGTAG = new RegExp('^(?:(?:[a-z]{2,3}(?:-[a-z]{3}){0,3}|[a-z]{4}|[a-z]{5,8})(?:-[a-z]{4})?(?:-(?:[a-z]{2}|[0-9]{3}))?'
  + `(?:-(?:${ALNUM}{5,8}|[0-9]${ALNUM}{3}))*(?:-[0-9a-wy-z](?:-${ALNUM}{2,8})+)*(?:-x(?:-${ALNUM}{1,8})+)?|x(?:-${ALNUM}{1,8})+)$`, 'i');
const GRANDFATHERED = new Set(['en-gb-oed', 'i-ami', 'i-bnn', 'i-default', 'i-enochian', 'i-hak', 'i-klingon', 'i-lux', 'i-mingo', 'i-navajo', 'i-pwn', 'i-tao', 'i-tay', 'i-tsu',
  'sgn-be-fr', 'sgn-be-nl', 'sgn-ch-de', 'art-lojban', 'cel-gaulish', 'no-bok', 'no-nyn', 'zh-guoyu', 'zh-hakka', 'zh-min', 'zh-min-nan', 'zh-xiang']);
// 私用（x- から後）より前の、variant（5〜8 字か、数字で始まる 4 字）と singleton の重なり（大文字・小文字は同じとみなす）
function repeatsSubtag(s) {
  const tags = s.toLowerCase().split('-'), seenV = new Set(), seenS = new Set();
  let inExt = false;
  for (let i = 1; i < tags.length; i++) {
    const t = tags[i];
    if (t === 'x') break;
    if (t.length === 1){ if (seenS.has(t)) return true; seenS.add(t); inExt = true; continue; }
    if (!inExt && (/^[a-z0-9]{5,8}$/.test(t) || /^[0-9][a-z0-9]{3}$/.test(t))){ if (seenV.has(t)) return true; seenV.add(t); }
  }
  return false;
}
export const isLangTag = (s) => typeof s === 'string' && (GRANDFATHERED.has(s.toLowerCase()) || (LANGTAG.test(s) && !repeatsSubtag(s)));
// 言語の区切りの書き損じ（品質チェック narrLangSpan、エラー）：kind 'tag'（言語タグが BCP 47 の形でない）・'empty'（文が空）・
//   'brace'（文に { か } がある、または閉じていない）。と、台本の言語と同じ言語の区切り（kind 'same'、情報）。docLang は台本の言語（なければ見ない）
const sameLang = (a, b) => String(a).toLowerCase().split('-')[0] === String(b).toLowerCase().split('-')[0];
export function langSpanProblems(raw, docLang = null) {
  const out = [];
  const s = stripNotes(raw);
  for (const m of s.matchAll(/\{lang:([^}]*)(\}|$)/g)) {
    const bar = m[1].indexOf('|');
    const tag = bar < 0 ? m[1] : m[1].slice(0, bar), text = bar < 0 ? '' : m[1].slice(bar + 1);
    const a = { text: m[0], offset: m.index, tag };
    if (!m[2] || bar < 0 || tag.includes('{') || text.includes('{') || s[m.index + m[0].length] === '}') out.push({ ...a, kind: 'brace' });
    else if (!isLangTag(tag)) out.push({ ...a, kind: 'tag' });
    else if (!text) out.push({ ...a, kind: 'empty' });
    else if (docLang && sameLang(tag, docLang)) out.push({ ...a, kind: 'same' });
  }
  return out;
}
// 区切りで分けた文の並び：[{lang, text}]。lang は区切りのタグ（小文字）か、台本の言語なら null
function splitSpans(s) {
  const out = [];
  let at = 0;
  for (const m of s.matchAll(LANG_SPAN)) {
    if (m.index > at) out.push({ lang: null, text: s.slice(at, m.index) });
    out.push({ lang: m[1].toLowerCase(), text: m[2] });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push({ lang: null, text: s.slice(at) });
  return out;
}
// 区切りのある片 → 読みを当てた文の並び [{lang, text}]（lang は台本の言語なら ''）。片の前後の空白を除き（つなぐと ttsParts の片になる）、空の文は除く
function spanSegments(piece) {
  const segs = splitSpans(piece).map((x) => ({ lang: x.lang ?? '', text: x.lang === null ? x.text.replace(READING, '$2') : x.text }));
  for (let i = 0; i < segs.length; i++) { segs[i].text = segs[i].text.trimStart(); if (segs[i].text) break; }
  for (let i = segs.length - 1; i >= 0; i--) { segs[i].text = segs[i].text.trimEnd(); if (segs[i].text) break; }
  return segs.filter((x) => x.text);
}

// 発表者専用：指示の位置を保った表示の部品（HTML にせず、表示時にエスケープする）。
function presenterText(raw) {
  if (!hasLangSpan(raw)) return raw.replace(FACE, '').replace(BOUND, '').replace(READING, '$1').replace(/\s{2,}/g, ' ');
  return splitSpans(raw.replace(FACE, '')).map((x) => (x.lang === null ? x.text.replace(BOUND, '').replace(READING, '$1') : x.text)).join('').replace(/\s{2,}/g, ' ');
}
export function presenterParts(raw) {
  const out = [];
  let at = 0;
  for (const m of raw.matchAll(NOTE)) {
    out.push({ text: presenterText(raw.slice(at, m.index)) }, { note: m[1] });
    at = m.index + m[0].length;
  }
  out.push({ text: presenterText(raw.slice(at)) });
  return out;
}

// 表示用（字幕・発表者ノート）と TTS 用の文字列を作る
//   {φ|ファイ} → 表示 φ / TTS ファイ、{cue} {mark:…} → 表示なし / TTS では区切り（bounds に順に記録）
//   {lang:en|…}（言語の区切り、format spec §8.2）→ 表示も TTS も中の文。区切りのある発言だけ ttsSegments（片ごとの [{lang, text}]。
//   lang は区切りのタグの小文字か、台本の言語なら ''）を足す。区切りのない発言は今までと同じ値（inputHash も変わらない）
export function renderText(raw) {
  raw = stripNotes(raw);
  if (hasLangSpan(raw)) return renderSpans(raw);
  const display = raw.replace(BOUND, '').replace(READING, '$1').replace(/\s{2,}/g, ' ').trim();
  const pieces = raw.split(/\{(cue|mark:[^{}]*)\}/);   // 奇数番目が区切りの中身
  const parts = [], bounds = [];
  pieces.forEach((p, j) => {
    if (j % 2) bounds.push(parseBound(p));
    else parts.push(p.replace(READING, '$2').trim());
  });
  return { display, tts: parts.join(''), ttsParts: parts, bounds };
}
// 言語の区切りのある発言：区切りの位置は読み・区切りを当てる前の文字列で決め、区切りの外にだけ読みと {cue}・{mark} を当てる
function renderSpans(raw) {
  const displaySegments = displaySegs(splitSpans(raw).map((x) => (x.lang === null ? { lang: '', text: x.text.replace(BOUND, '').replace(READING, '$1') } : x)));
  const display = displaySegments.map((x) => x.text).join('');
  const pieces = raw.split(/\{(cue|mark:[^{}]*)\}/);
  const parts = [], bounds = [], ttsSegments = [];
  pieces.forEach((p, j) => {
    if (j % 2) { bounds.push(parseBound(p)); return; }
    const segs = spanSegments(p);
    ttsSegments.push(segs);
    parts.push(segs.map((x) => x.text).join(''));
  });
  return { display, displaySegments, tts: parts.join(''), ttsParts: parts, bounds, ttsSegments };
}
// 表示の文の並び（読める層・本の <span lang>）：文をつないで \s{2,} を空白 1 つにし、前後を除いたもの（renderText の display と同じ字）を、元の文の言語ごとに分ける
function displaySegs(segs) {
  const chars = [];
  segs.forEach((x, i) => { for (const c of x.text) chars.push([c, i]); });
  const out = [];
  for (let j = 0; j < chars.length;) {
    if (/\s/.test(chars[j][0])) {
      let e = j; while (e < chars.length && /\s/.test(chars[e][0])) e++;
      if (e - j >= 2) out.push([' ', chars[j][1]]); else out.push(chars[j]);
      j = e;
    } else out.push(chars[j++]);
  }
  while (out.length && /\s/.test(out[0][0])) out.shift();
  while (out.length && /\s/.test(out[out.length - 1][0])) out.pop();
  const res = [];
  for (const [c, i] of out) {
    const lang = segs[i].lang || '';
    const last = res[res.length - 1];
    if (last && last.lang === lang) last.text += c; else res.push({ lang, text: c });
  }
  return res;
}
// 発言の話し手：宣言した話者は @<id>、ほかは役（名前や役だけを直しても、音声は古くならない）
const who = (t) => (t.speaker ? `@${t.speaker}` : t.role);
// inputHash（format spec §5.4）の canonical の 1 つの発言：[role か @<話者の id>, ttsParts, 区切りの token]。区切りのある発言だけ 4 つめに [[lang, text]…] を片ごとに
const boundToken = (b) => (b.type === 'cue' ? 'cue' : b.type === 'clear' ? 'mark:clear' : `mark:${b.id}|${b.effect}` + (b.hold === null || b.hold === undefined ? '' : `|hold=${b.hold}`));
export const canonicalTurn = (t) => {
  const c = [who(t), t.ttsParts, t.bounds.map(boundToken)];
  if (Array.isArray(t.ttsSegments)) c.push(t.ttsSegments.map((p) => p.map((x) => [x.lang, x.text])));
  return c;
};
export const inputCanonical = (seg) => JSON.stringify(seg.turns.map(canonicalTurn));
// 段階の言語の区切りの言語（小文字。台本の言語の '' を除く）
export const spanLangs = (seg) => [...new Set(seg.turns.flatMap((t) => (t.ttsSegments || []).flat().map((x) => x.lang).filter(Boolean)))].sort();
// TTS の音声の digest の元の文字列（kit/narration.mjs と kit/core/audio-core.mjs の segDigest、kit/core/portable.mjs が使う。tts/synth.py の digest）。
// 区切りのない段階は今までと同じ値。区切りのある発言は 3 つめに片ごとの [[lang, text]…]、voice.voices（言語 → 声）はこの段階の言語の分だけ入れる
export function segDigestInput(seg, voice = {}) {
  const turns = seg.turns.map((t) => (Array.isArray(t.ttsSegments) ? [who(t), t.ttsParts, t.ttsSegments.map((p) => p.map((x) => [x.lang, x.text]))] : [who(t), t.ttsParts]));
  let v = voice;
  if (voice && typeof voice === 'object' && Object.hasOwn(voice, 'voices')) {
    const { voices, ...rest } = voice;
    const pick = {};
    for (const l of spanLangs(seg)) if (voices && Object.hasOwn(voices, l)) pick[l] = voices[l];
    v = Object.keys(pick).length ? { ...rest, voices: pick } : rest;
  }
  // voice.speakers（speakerKey → 声）と speakerVoices（言語 → {speakerKey: 声}）も、この段階で話す人の分だけ
  if (v && typeof v === 'object' && Object.hasOwn(v, 'speakers')) {
    const { speakers, ...rest } = v;
    const pick = {};
    for (const id of speakerKeys(seg)) if (speakers && Object.hasOwn(speakers, id)) pick[id] = speakers[id];
    v = Object.keys(pick).length ? { ...rest, speakers: pick } : rest;
  }
  if (v && typeof v === 'object' && Object.hasOwn(v, 'speakerVoices')) {
    const { speakerVoices, ...rest } = v;
    const pick = {};
    for (const l of spanLangs(seg)) {
      const by = speakerVoices && Object.hasOwn(speakerVoices, l) ? speakerVoices[l] : {}, o = {};
      for (const id of speakerKeys(seg)) if (Object.hasOwn(by, id)) o[id] = by[id];
      if (Object.keys(o).length) pick[l] = o;
    }
    v = Object.keys(pick).length ? { ...rest, speakerVoices: pick } : rest;
  }
  return JSON.stringify({ turns, voice: v });
}

// 続きの行を前の行に繋ぐ。境目の両側が CJK 以外（英字・数字・記号）なら空白 1 つを挟み、
// どちらかが CJK（かな・漢字・全角の記号）なら詰める（日本語の原稿は従来どおり）
const CJK = /[\u3000-\u303f\u3040-\u30ff\u31f0-\u31ff\u3400-\u4dbf\u4e00-\u9fff\uf900-\ufaff\uff00-\uffef]/;
export function joinLines(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = a[a.length - 1], y = b[0];
  if (/\s/.test(x) || /\s/.test(y) || CJK.test(x) || CJK.test(y)) return a + b;
  return a + ' ' + b;
}

// narration.md → [{slideKey, stepKey, line, turns:[{role, speaker?, raw, display, tts, ttsParts, ttsSegments?}]}]
// 同じ段階（slideKey:stepKey）が 2 回あれば後のものを使い、返す配列の warnings に書く
// 返す配列の sections は節（## 見出し）の一覧 [{key, id, heading, line}]（段階のない節も入る）
// 返す配列の speakers は話者の宣言 [{id, name, role}]（なければ空）。speakerProblems は使わなかった宣言 [{line, why, text}]（最初の節より後のものは why 'place'）：エラーで、書き出しと音声作成は止める（speakerError）。宣言した話者の発言は speaker に id、speakerName に名前が入り、role は宣言の役
// 段階の番号は 0〜999 の 10 進（先頭の 0 なし）か concl。[01] や [1000] は使わず warnings に書く（その中身も捨てる）
export function parseNarration(text) {
  const out = [];
  const sections = [], warnings = [], speakers = [], speakerProblems = [];
  let slideKey = null, cur = null, turn = null;
  const lines = text.split(/\r?\n/);
  let inComment = false;
  lines.forEach((ln, idx) => {
    if (inComment) { if (ln.includes('-->')) inComment = false; return; }
    if (/^\s*<!--/.test(ln) && !ln.includes('-->')) { inComment = true; return; }
    if (/^\s*<!--.*-->\s*$/.test(ln)) return;
    const h = matchHead(ln);
    if (h) {
      const p = parseHeading(h[1]);
      slideKey = p.key; cur = null; turn = null;
      sections.push({ key: p.key, id: p.id, heading: p.heading, line: idx + 1 });
      if (p.badId) warnings.push(`narration.md ${idx + 1} 行目: id「${p.id}」が規則（英字で始まり英数字・_・- の 64 字まで）に合わない`);
      return;
    }
    if (/^#\s/.test(ln)) return;
    // 話者の宣言：最初の節より前だけ。後ろのものは使わず、発言にもしない
    if (isSpeakerLine(ln)) {
      const p = slideKey === null ? parseSpeakerLine(ln, speakers) : null;
      if (p && p.speaker) speakers.push(p.speaker);
      else speakerProblems.push({ line: idx + 1, why: p ? p.problem : 'place', text: ln.trim() });
      return;
    }
    const m = ln.match(/^\s*\[(\d+|concl)\]\s*(.*)$/);
    if (m && slideKey !== null && !isStepKey(m[1])) {
      warnings.push(`narration.md ${idx + 1} 行目: ステップの指定「[${m[1]}]」は使えない（使えるステップの指定は [0]・[1]…・[concl]。番号は 0〜999 で、先頭に 0 を付けない）。このステップは読まない`);
      cur = null; turn = null; return;
    }
    if (m && slideKey !== null) {
      cur = { slideKey, stepKey: m[1], line: idx + 1, end: idx + 1, turns: [], ext: [] };   // end：この段階の最後の行（空行を除く）
      out.push(cur); turn = null;
      if (m[2].trim()) addLine(m[2]);
      return;
    }
    // 拡張の行：発言には入れない（前の発言の続きにもしない）。段階の外のものは使わない
    const x = parseExtLine(ln);
    if (x) {
      if (cur) { cur.ext.push({ ...x, line: idx + 1 }); cur.end = idx + 1; }
      else if (slideKey !== null) warnings.push(`narration.md ${idx + 1} 行目: 拡張の行がステップ（[k]）の外にある（使わない）`);
      return;
    }
    if (cur && ln.trim()) { addLine(ln.trim()); cur.end = idx + 1; }  // 空行は飛ばす（同じ段階の続き）
  });
  function addLine(s) {
    const r = turnHead(s, speakers);
    if (r || !turn) {
      turn = { role: r ? r.role : 'expert', ...(r && r.speaker ? { speaker: r.speaker, speakerName: speakers.find((p) => p.id === r.speaker).name } : {}), raw: r ? s.slice(r.length) : s };
      cur.turns.push(turn);
    } else {
      turn.raw = joinLines(turn.raw, s);
    }
  }
  // 同じ段階が重なったら後のものだけ残す（字幕・音声・注目の演出がどれも同じものを使うように）
  const last = new Map();
  out.forEach((seg, j) => {
    const key = `${seg.slideKey}:${seg.stepKey}`;
    if (last.has(key)) warnings.push(`narration.md ${seg.line} 行目: ステップ「${key}」が重複（${out[last.get(key)].line} 行目を上書き）`);
    last.set(key, j);
  });
  const uniq = out.filter((seg, j) => last.get(`${seg.slideKey}:${seg.stepKey}`) === j);
  for (const seg of uniq) {
    for (const t of seg.turns) Object.assign(t, renderText(t.raw));
    // 段階の区切りの並び（ターンをまたいで順に）。synth.py の cues と 1 対 1 に対応する
    seg.bounds = seg.turns.flatMap((t) => t.bounds);
  }
  uniq.warnings = warnings;
  uniq.sections = sections;
  uniq.speakers = speakers;
  uniq.speakerProblems = speakerProblems;
  return uniq;
}


// {slideKey: {stepKey: [{role, speaker?, text, textSegments?, ttsParts, ttsSegments?}]}}（deck.js の DECK.NARRATION。format spec §4 の deck-narration）
// ttsParts：読みを当てた話す部品（renderText の ttsParts。inputHash に入るのと同じ値、§5.4）。端末の読み上げ（§5.6）が使う。
// withTts を false にすると表示の文だけ（字の絞り込みなど、見える字だけを数えるとき）
// 鍵は原稿の文字列なので、__proto__ などでも壊れないよう原型のない object を使う
export function narrationMap(segs, withLines = false, withTts = true) {
  const m = Object.create(null);
  for (const s of segs) {
    (m[s.slideKey] ||= Object.create(null))[s.stepKey] = s.turns.map((t) => {
      const o = { role: t.role, ...(t.speaker ? { speaker: t.speaker } : {}), text: t.display };
      if (withTts) {
        // 表示の文を言語ごとに分けたもの [{lang?, text}]（つなぐと text。lang は小文字）。言語の区切りのある発言だけ
        if (Array.isArray(t.displaySegments)) o.textSegments = t.displaySegments.map((x) => (x.lang ? { lang: x.lang, text: x.text } : { text: x.text }));
        o.ttsParts = t.ttsParts.slice();
        // 言語の区切りのある発言だけ（format spec §4）：片ごとの [{lang?, text}]（台本の言語の文は lang を書かない）
        if (Array.isArray(t.ttsSegments)) o.ttsSegments = t.ttsSegments.map((p) => p.map((x) => (x.lang ? { lang: x.lang, text: x.text } : { text: x.text })));
      }
      if (withLines) o.line = s.line;
      return o;
    });
  }
  return m;
}

// {"slideKey:stepKey": bounds}（deck.js の DECK.MARKS）。{mark} を含む段階だけ
export function marksMap(segs) {
  const m = Object.create(null);
  for (const s of segs) if (s.bounds.some((b) => b.type !== 'cue')) m[`${s.slideKey}:${s.stepKey}`] = s.bounds;
  return m;
}

