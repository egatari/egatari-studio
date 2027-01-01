// 読み上げで聞く（端末の声。format spec §5.6、backlog #89）の純ロジック：読む文を作り、端末の中の声を選び、読む・止める
// - 音声ファイルにはならない：何も書かず、タイムラインにも (i, k, t) の描画にも動画のモードにも入らない（呼ぶ側も書かない）
// - 声は端末の中の声（Web Speech API の localService === true）だけ。ネットワークの声は文を端末の外へ送るので、どんなときも選ばない
// - 読む文は TTS と同じ：読み {x|y} は y を読み、{cue}・{mark:…} と @x- の行は読まない。日本語は読み辞書（kit/core/yomi.mjs の applyYomi。
//   呼ぶ側が渡す）を当て、最後に TTS と同じ前処理（kit/core/tts-normalize.mjs の normalizeTtsText、join-num-counter）
// - import なし・DOM と node: に触れない：再生器では build（kit/core/build-core.mjs の classicNamespace）が DECK.ReadAloud にし、
//   編集アプリ（app/read-aloud.js）は ES モジュールとして読む。実際の speechSynthesis と SpeechSynthesisUtterance は呼ぶ側が渡す
//
//   spokenTurns(turns, {lang, terms, applyYomi, normalize}) → [{role, speaker?, text, segs?}]（読む文のある発言だけ）
//     turns：parseNarration の発言（ttsParts）、書いたままの発言（{role, raw}）、deck-narration の発言（{role, text, ttsParts?, ttsSegments?}。ttsParts があればそれを、なければ表示の文を読む）、または文字列
//     言語の区切り（format spec §8.2。ttsSegments か書いたままの {lang:…|…}）のある発言だけ segs：[{lang, text}]（lang は区切りのタグ、台本の言語なら ''）。
//     読み辞書と前処理は台本の言語の文にだけ当てる。text は segs の文をつないだもの
//   spokenText(raw, opts) → 文字列（1 つの語や選んだ文。上と同じ処理）
//   localVoices(voices, lang) → 端末の中の声のうち、言語の合うもの（地域まで合う声・既定の声・自然な声が先、機械らしい声・遊びの声は後）
//   pickVoices(voices, lang) → {expert, novice}（声がなければ null。2 つあれば話す人ごとに別の声、1 つなら同じ声。機械らしい声は Novice にも選ばない）
//   createReader({synth, Utterance}) → {speak(turns, lang, {onend}) → {ok, reason?, voices}, cancel(), speaking()}
//     segs のある発言は、区切りの言語の端末の中の声があればその声で、なければ台本の言語の声で読む（§5.6）
//   whenVoices(synth, ms) → Promise<voices>（Chrome は声の一覧を後から読み込む。voiceschanged か ms ミリ秒まで待つ）

// 段階の中の区切りと読み（kit/core/narration-core.mjs の BOUND・READING と同じ式）、拡張の行（同 EXT_LINE）
const NOTE_RE = /\{note:[^{}]*\}/g;
const FACE_RE = /\{face:[^{}]*\}/g;   // 表情（format spec §8.2）：読まない
const BOUND_RE = /\{(cue|mark:[^{}]*)\}/g;
const READING_RE = /\{(?!lang:)([^{}|]+)\|([^{}]+)\}/g;
// 言語の区切り {lang:<タグ>|<文>}（format spec §8.2。narration-parse.mjs の LANG_SPAN と同じ式）：中の文をその言語の端末の声で読む
const LANG_RE = /\{lang:([^{}|]*)\|([^{}]*)\}/g;
const HAS_LANG_RE = /\{lang:[^{}|]*\|[^{}]*\}/;
const EXT_RE = /^\s*@x-[a-z][a-z0-9]{0,31}-[a-z][a-z0-9-]{0,31}(?:[ \t].*)?$/;
// 役の印（narration-parse.mjs の ROLE と同じ式）。文字列で渡された発言だけに使う。宣言した話者は、発言の speaker で受け取る
const ROLE_RE = /^(Expert|Novice|Facilitator|Peer|E|N)\s*[:：]\s*/;
const ROLES = ['expert', 'novice', 'facilitator', 'peer'];
// 境目の両側が CJK 以外なら空白 1 つで、どちらかが CJK なら詰めてつなぐ（narration-core.mjs の joinLines と同じ字の範囲）
const CJK_RE = /[　-〿぀-ヿㇰ-ㇿ㐀-䶿一-鿿豈-﫿＀-￯]/;
function join(a, b) {
  if (!a) return b;
  if (!b) return a;
  const x = a[a.length - 1], y = b[0];
  if (/\s/.test(x) || /\s/.test(y) || CJK_RE.test(x) || CJK_RE.test(y)) return a + b;
  return a + ' ' + b;
}

const isJa = (lang) => /^ja\b/i.test(String(lang || ''));

// 書いたままの文 → 読む文の部品（区切りで分けて、読みを当てる）。@x- の行は捨てる
function rawParts(raw) {
  const lines = String(raw).split(/\r?\n/).filter((ln) => !EXT_RE.test(ln));
  const text = lines.map((ln) => ln.trim()).filter(Boolean).reduce((a, b) => join(a, b), '');
  return text.replace(NOTE_RE, '').replace(FACE_RE, '').split(BOUND_RE).filter((_, j) => j % 2 === 0).map((p) => p.replace(READING_RE, '$2').trim());
}

// 書いたままの文 → 片ごとの [{lang, text}]（区切りのない文は lang ''。読みは区切りの外にだけ当てる）
function rawSegParts(raw) {
  const lines = String(raw).split(/\r?\n/).filter((ln) => !EXT_RE.test(ln));
  const text = lines.map((ln) => ln.trim()).filter(Boolean).reduce((a, b) => join(a, b), '');
  return text.replace(NOTE_RE, '').replace(FACE_RE, '').split(BOUND_RE).filter((_, j) => j % 2 === 0).map((p) => {
    const out = [];
    let at = 0;
    for (const m of p.matchAll(LANG_RE)) {
      if (m.index > at) out.push({ lang: '', text: p.slice(at, m.index).replace(READING_RE, '$2') });
      out.push({ lang: m[1].toLowerCase(), text: m[2] });
      at = m.index + m[0].length;
    }
    if (at < p.length) out.push({ lang: '', text: p.slice(at).replace(READING_RE, '$2') });
    return out;
  });
}
// 片ごとの文の並び → 発言の文の並び（片は finish と同じくつなぐ）。読み辞書と前処理は台本の言語の文にだけ。隣り合う同じ言語の文はまとめる
function finishSegs(pieces, o) {
  const segs = [];
  for (const piece of pieces) {
    const ps = (Array.isArray(piece) ? piece : []).map((x) => ({ lang: x && typeof x.lang === 'string' ? x.lang.toLowerCase() : '', text: String((x && x.text) || '') }));
    const whole = ps.map((x) => x.text).join('').trim();
    if (!whole) continue;
    while (ps.length && !ps[0].text.trim()) ps.shift();
    while (ps.length && !ps[ps.length - 1].text.trim()) ps.pop();
    ps[0].text = ps[0].text.trimStart(); ps[ps.length - 1].text = ps[ps.length - 1].text.trimEnd();
    if (segs.length) { const last = segs[segs.length - 1]; if (join(last.text, ps[0].text) !== last.text + ps[0].text) last.text += ' '; }
    for (const x of ps) {
      const last = segs[segs.length - 1];
      if (last && last.lang === x.lang) last.text += x.text; else segs.push({ lang: x.lang, text: x.text });
    }
  }
  const out = [];
  for (const x of segs) {
    let text = x.text;
    if (!x.lang) {
      if (isJa(o.lang) && typeof o.applyYomi === 'function') text = o.applyYomi(text, o.terms || []).text;
      if (typeof o.normalize === 'function') text = o.normalize(text);
    }
    text = text.replace(/\s{2,}/g, ' ');
    if (text.trim()) out.push({ lang: x.lang, text });
  }
  if (out.length) { out[0].text = out[0].text.trimStart(); out[out.length - 1].text = out[out.length - 1].text.trimEnd(); }
  return out;
}

function finish(parts, o) {
  let text = parts.map((p) => String(p).trim()).filter(Boolean).reduce((a, b) => join(a, b), '');
  if (isJa(o.lang) && typeof o.applyYomi === 'function') text = o.applyYomi(text, o.terms || []).text;
  if (typeof o.normalize === 'function') text = o.normalize(text);
  return text.replace(/\s{2,}/g, ' ').trim();
}

export function spokenText(raw, o = {}) {
  return finish(rawParts(raw), o);
}

export function spokenTurns(turns, o = {}) {
  const list = typeof turns === 'string' ? [turns] : Array.isArray(turns) ? turns : [];
  const out = [];
  for (const t of list) {
    let role = 'expert', parts, who = {};
    if (typeof t === 'string') {
      const m = t.match(ROLE_RE);
      if (m) role = ROLES.find((r) => r[0].toUpperCase() === m[1][0]);
      const body = m ? t.slice(m[0].length) : t;
      parts = HAS_LANG_RE.test(body) ? { segs: rawSegParts(body) } : rawParts(body);
    } else if (t && typeof t === 'object') {
      role = ROLES.indexOf(t.role) >= 0 ? t.role : 'expert';
      if (typeof t.speaker === 'string' && t.speaker) who = { speaker: t.speaker };
      if (Array.isArray(t.ttsParts) && Array.isArray(t.ttsSegments) && t.ttsSegments.length === t.ttsParts.length) parts = { segs: t.ttsSegments };
      else if (Array.isArray(t.ttsParts)) parts = t.ttsParts;
      else if (typeof t.raw === 'string') parts = HAS_LANG_RE.test(t.raw) ? { segs: rawSegParts(t.raw) } : rawParts(t.raw);
      else if (typeof t.text === 'string') parts = rawParts(t.text);
      else continue;
    } else continue;
    if (parts.segs) {
      const segs = finishSegs(parts.segs, o);
      const text = segs.map((x) => x.text).join('');
      if (text) out.push(segs.some((x) => x.lang) ? { role, ...who, text, segs } : { role, ...who, text });
      continue;
    }
    const text = finish(parts, o);
    if (text) out.push({ role, ...who, text });
  }
  return out;
}

// 言語の札：小文字・_ を - に。主の部分（ja・en）が合えば使える
function tag(s) { return String(s || '').replace(/_/g, '-').toLowerCase(); }
// 声の並べ方：地域（ja-JP）まで合う声 → 既定の声 → 高品質（Premium・Enhanced）→ よく知られた自然な声（この順）→ そのほか →
// 機械らしい声（macOS の Eloquence：Eddy・Flo…）→ 遊びの声（Bad News・Zarvox… Chrome は en-US として並べる）。名前は最初の語で見る
const NATURAL = ['kyoko', 'otoya', 'o-ren', 'hattori', 'haruka', 'ayumi', 'ichiro', 'sayaka', 'nanami', 'keita',
  'samantha', 'alex', 'ava', 'allison', 'tom', 'susan', 'zoe', 'evan', 'nathan', 'joelle', 'noelle', 'daniel', 'serena', 'kate', 'oliver', 'karen', 'lee', 'moira', 'tessa', 'rishi', 'fiona', 'veena',
  'zira', 'david', 'mark', 'aria', 'jenny', 'guy'];
const ROBOTIC = ['eddy', 'flo', 'grandma', 'grandpa', 'reed', 'rocko', 'sandy', 'shelley'];
const NOVELTY = ['albert', 'bad', 'bahh', 'bells', 'boing', 'bubbles', 'cellos', 'deranged', 'good', 'hysterical', 'jester', 'junior', 'organ', 'pipe', 'superstar', 'trinoids', 'whisper', 'wobble', 'zarvox', 'fred', 'ralph', 'kathy',
  'ささやき声', 'オルガン', 'スーパースター', 'トリノイド', 'ベル', '道化', '震え', 'ボイン', 'バブル', 'チェロ'];
function tier(v) {
  const n = String(v.name || '').toLowerCase(), first = n.split(/[\s(（]/)[0];
  if (v.default) return 0;
  if (/premium|enhanced|プレミアム|拡張|neural|natural/.test(n)) return 1;
  const i = NATURAL.indexOf(first);
  if (i >= 0) return 2 + i / 100;
  if (NOVELTY.indexOf(first) >= 0) return 5;
  if (ROBOTIC.indexOf(first) >= 0) return 4;
  return 3;
}
export function localVoices(voices, lang) {
  const want = tag(lang || 'ja'), main = want.split('-')[0];
  const list = [];
  for (const v of (voices && typeof voices.length === 'number' ? Array.prototype.slice.call(voices) : [])) {
    // 端末の中の声だけ（localService が true と決まっているもの。undefined やほかの値は外す）
    if (!v || v.localService !== true) continue;
    const l = tag(v.lang);
    if (l.split('-')[0] !== main) continue;
    list.push({ v, region: l === want ? 0 : 1, tier: tier(v), at: list.length });
  }
  return list.sort((a, b) => a.region - b.region || a.tier - b.tier || a.at - b.at).map((x) => x.v);
}

export function pickVoices(voices, lang) {
  const list = localVoices(voices, lang);
  if (!list.length) return { expert: null, novice: null };
  const expert = list[0];
  // Novice の声：Expert と別の声。ただし Expert より機械らしい声・遊びの声にはしない（なければ同じ声で読む）
  const lim = Math.max(Math.floor(tier(expert)), 3);
  const novice = list.find((v) => v !== expert && v.name !== expert.name && tier(v) < lim + 1) || expert;
  return { expert, novice };
}

// 宣言した話者ごとの声 Map(id → 声)：役の側（facilitator は expert、peer は novice）の最初の人がその側の声を使い、
// 2 人目からは、まだ使っていない声を順に割り当てる（機械らしい声・遊びの声は使わない。足りなければ側の声）。
// speakers：[{id, role}]（宣言の順。deck-meta の speakers）。どのステップでも同じ人は同じ声になる
export function speakerVoices(voices, lang, speakers) {
  const vs = pickVoices(voices, lang), out = new Map();
  if (!vs.expert) return out;
  const lim = Math.max(Math.floor(tier(vs.expert)), 3);
  const names = new Set([vs.expert.name, vs.novice.name]);
  const rest = localVoices(voices, lang).filter((v) => tier(v) < lim + 1 && !names.has(v.name) && names.add(v.name));
  const taken = new Set();
  for (const s of Array.isArray(speakers) ? speakers : []) {
    if (!s || typeof s.id !== 'string' || out.has(s.id)) continue;
    const side = s.role === 'novice' || s.role === 'peer' ? 'novice' : 'expert';
    if (!taken.has(side)) { taken.add(side); out.set(s.id, vs[side]); } else out.set(s.id, rest.shift() || vs[side]);
  }
  return out;
}

export function whenVoices(synth, ms = 1500) {
  return new Promise((resolve) => {
    let done = false;
    const get = () => { try { return synth.getVoices() || []; } catch (e) { return []; } };
    const now = get();
    if (now.length) { resolve(now); return; }
    const fin = () => { if (done) return; done = true; try { synth.removeEventListener('voiceschanged', fin); } catch (e) { /* 古いブラウザ */ } resolve(get()); };
    try { synth.addEventListener('voiceschanged', fin); } catch (e) { /* 古いブラウザ */ }
    setTimeout(fin, ms);
  });
}

export function createReader(env) {
  const synth = env && env.synth, Utterance = env && env.Utterance;
  let gen = 0, active = false;
  function cancel() {
    gen++;
    const was = active;
    active = false;
    if (synth) { try { synth.cancel(); } catch (e) { /* 止められなくても先へ */ } }
    return was;
  }
  // turns は spokenTurns の結果（[{role, speaker?, text}]）。cb.speakers：宣言した話者（話者ごとに別の声）。声がなければ読まずに {ok: false, reason: 'no-voice'}
  function speak(turns, lang, cb = {}) {
    cancel();
    if (!synth || typeof Utterance !== 'function') return { ok: false, reason: 'no-synth' };
    const list = (turns || []).filter((t) => t && t.text);
    if (!list.length) return { ok: false, reason: 'no-text' };
    let all = [];
    try { all = synth.getVoices() || []; } catch (e) { all = []; }
    const vs = pickVoices(all, lang);
    if (!vs.expert) return { ok: false, reason: 'no-voice' };
    const byWho = speakerVoices(all, lang, cb.speakers);
    const my = gen;
    active = true;
    // 言語の区切り（segs）：その言語の端末の中の声があればそれで、なければ台本の言語の声で。同じ声の続きは 1 つの発話にまとめる
    const main = tag(lang || 'ja').split('-')[0];
    const spanVoice = new Map();
    const voiceFor = (l, v) => {
      if (!l || tag(l).split('-')[0] === main) return v;
      if (!spanVoice.has(l)) spanVoice.set(l, localVoices(all, l)[0] || null);
      return spanVoice.get(l) || v;
    };
    const runs = [];
    list.forEach((t) => {
      const v = (t.speaker && byWho.get(t.speaker)) || (t.role === 'novice' || t.role === 'peer' ? vs.novice : vs.expert);
      const segs = Array.isArray(t.segs) && t.segs.length ? t.segs : [{ lang: '', text: t.text }];
      const start = runs.length;
      for (const x of segs) {
        const voice = voiceFor(x.lang, v);
        const last = runs.length > start ? runs[runs.length - 1] : null;
        if (last && last.voice === voice) last.text += x.text;
        else runs.push({ voice, text: x.text, lang: voice === v ? (v.lang || lang) : (voice.lang || x.lang) });
      }
    });
    runs.forEach((r, j) => {
      const u = new Utterance(r.text);
      u.voice = r.voice;
      u.lang = r.lang;
      if (j === runs.length - 1) {
        const end = (ev) => { if (my !== gen) return; active = false; if (cb.onend) cb.onend(ev && ev.type === 'error' ? 'error' : 'end'); };
        u.onend = end; u.onerror = end;
      }
      synth.speak(u);
    });
    return { ok: true, voices: vs };
  }
  return { speak, cancel, speaking: () => active };
}
