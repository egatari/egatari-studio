// Egatari ファイルを順につなぐ（handoff #132、最小の版）。Node にもブラウザにも依存しない（純粋な ESM）。読み書きはしない
//   await joinFolders(parts, {rand, at, speakerNames}) → {files: {rel: Uint8Array}, identity: {docId, derivedFrom}, warnings: [英語の文], notes: [{code, file, …}]}
//     notes の code：'theme'（from・to）・'mode'（from・to）・'setting'（key：offer・primary・completion）・'voice'・'style'・'part-version'（lib・from・to）・'cast'（キャラクターが先頭のファイルと違う）
//     parts：[{name, files: {rel: Uint8Array}, index}]。files は 1 ファイルを展開した作業フォルダ（tools/portable.mjs の unpack と同じ中身。
//       deck.html・narration.md・egatari.json・audio/manifest.json・timeline.json・図や画像・添付…）、index はその索引（readPortable の index）。
//     先頭が土台（今の教材）。2 つ目からを、選んだ順に、at（土台のスライドのうち前に残す枚数。0 は先頭、既定は最後）の場所へまとめて入れる。返す files を作業フォルダとして exportPortable で組むと、つないだ 1 ファイルになる
//   断るときは JoinError（code・message・details）を投げる：
//     'no-source'（原稿がない。呼ぶ側が readPortable の no-source をこれにする）・'article'（本文を持つ）・'lang'（html lang が違う）・
//     'license'（license が違う。ないものは「なし」として比べる）・'same-doc'（同じ docId が 2 回）・'catalogue'（パーツ集の世代が違う）・
//     'macro'（同じ名前の数式のマクロの定義が違う）・'attachment'（同じ名前で中身の違う添付）・'local-part'（同じ名前で中身の違う手元のパーツ・テーマ）・
//     'speakers'（話者の宣言の誤り）・'speaker-name'（同じ名前の話者が前のファイルにいて、役が違う。details：file・index・id・name・role・have・why。
//       speakerNames {"<index>:<id>": 新しい名前} を渡してやり直す）・
//     'too-few'（2 つ未満）・'bad-deck'（スライドを読めない）
//   決まり（handoff #132、規格化）：
//     - 結果は新しい docId。derivedFrom は元のファイルの {docId, sourceSha256} を順に並べた配列（§3.6.1）。元のファイル自身の derivedFrom は持ち込まない
//     - テーマ（data-theme）・表示（data-mode）・metadata の title・offer・primary・completion・voice.json は先頭のもの。違えば知らせる
//     - 足す側のスライドの id が重なれば付け直し、台本の見出し・音声の記録・timeline・comments・data-morph・href="#id"・Live の activities・
//       metadata.authorship も一緒に直す。スライドの中の要素の id（id 属性・\htmlId）が重なれば <id>-<n> にし、そのファイルの
//       href="#ID"（use の href・xlink:href も）・url(#ID)・for・aria-*・足した <style> の #ID も直す。台本の {mark:ID} は変えない（音声の inputHash に入る）：
//       付け直した要素に data-mark="ID" を足し、式の \htmlId{ID} は \htmlData{mark=ID} にする。href="#N"（スライドの番号）は、前に足したスライドの数だけずらす
//     - 同じパスで中身の違うファイル（図・画像など）は、足す側を joined-<n>/ の下に移し、そのファイルのスライドの src・href・poster・data・
//       srcset・xlink:href・style の url()、{{FIG:…}}・{{JSON:…}}・INCLUDE と、足した <style> の url() を書き換える。同じ中身なら 1 つにする
//     - 足す側の <style> と <script type="text/x-tex-macros"> は <head> の終わりに足す（<style> は知らせる：ほかのスライドにも効く）。macros.tex も同じく
//       <script type="text/x-tex-macros"> にして足す。同じ名前のマクロの定義が違えば断る
//     - 名前の付いた話者（format spec 1.2 §8.2）：名前と役が同じなら 1 人にまとめ、先にある id にする。id だけが重なる別の人には新しい id を付ける。
//       発言は名前で書かれているので台本の字は変わらないが、id は inputHash に入る：つなぐ前に古くなかった音声は inputHash と recipe の id を新しくする。
//       古かった音声は古いままにする。足した話者の声（voice.json の speakers）は持ち込む
//     - 権利：license は同じであること。copyright・attribution は違うものを元の順に「; 」でつなぐ。creators は和（元の順、重なりを除く）。edits は元の順に並べる
//     - パーツの固定（egatari.json の components）：同じライブラリの版が違えば、2.0 は両方を（配列）、1.x は新しい版にそろえて知らせる
import { parse } from 'parse5';
import { analyzeSlideIds, readMacros } from './build-core.mjs';
import { slideChunks } from './slide-ops.mjs';
import { newSlideId, matchHead, parseHeading, parseNarration, speakerError, speakerKeys } from './narration-parse.mjs';
import { splitKey, renameSpeaker, insertSpeakers } from './narration-core.mjs';
import { newDocId, parseJsonStrict, sameJson, inputHash } from './portable.mjs';
import { FORMAT } from './format.mjs';

export class JoinError extends Error {
  constructor(code, message, details = {}) { super(message); this.code = code; this.details = details; }
}

const TE = new TextEncoder(), TD = new TextDecoder();
const text = (b) => (b === undefined ? null : TD.decode(b));
const sameBytes = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const CFG = FORMAT.CONFIG_FILE;
// 作業フォルダの決まったファイル（つなぎ方を個別に決めるもの）。ほかは図・画像など（パスの衝突を移す）
const SPECIAL = new Set(['deck.html', 'narration.md', CFG, 'audio/manifest.json', 'timeline.json', 'voice.json', 'macros.tex', 'comments.json']);
const isAsset = (rel) => !SPECIAL.has(rel) && !rel.startsWith('.cache/') && !rel.startsWith('out/') && !rel.startsWith('attachments/') &&
  !rel.startsWith('components/') && !rel.startsWith('themes/') && !rel.startsWith('audio/');

function walk(n, fn) {
  fn(n);
  for (const c of n.childNodes || []) walk(c, fn);
  if (n.content) walk(n.content, fn);
}
const attrOf = (n, name) => { const a = (n.attrs || []).find((x) => x.name === name); return a ? a.value : null; };
const escAttr = (v) => String(v).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
// 文字列に [start, end, 置き換え] を後ろから当てる
function applyEdits(s, edits) {
  let out = s;
  for (const [a, b, r] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + r + out.slice(b);
  return out;
}

// ---------------------------------------------------------------- 原稿（deck.html）の部分
// <head> の <style> と数式のマクロ、<html> の属性、スライドの塊
function deckParts(src, name) {
  const doc = parse(src, { sourceCodeLocationInfo: true });
  let html = null;
  const styles = [], macros = [];
  walk(doc, (n) => {
    if (n.tagName === 'html') html = n;
    if (n.tagName === 'style' && n.sourceCodeLocation) styles.push(src.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset));
    if (n.tagName === 'script' && (attrOf(n, 'type') || '').trim() === 'text/x-tex-macros' && n.sourceCodeLocation) macros.push(src.slice(n.sourceCodeLocation.startOffset, n.sourceCodeLocation.endOffset));
  });
  const c = slideChunks(src);
  if (c.problem) throw new JoinError('bad-deck', `${name}: the slides cannot be read (${c.problem})`, { file: name });
  if (!c.slides.length) throw new JoinError('bad-deck', `${name}: no slides`, { file: name });
  return {
    lang: html ? (attrOf(html, 'lang') || '').trim().toLowerCase() : '',
    theme: html ? attrOf(html, 'data-theme') : null,
    mode: html ? attrOf(html, 'data-mode') : null,
    styles, macros,
    slides: c.slides.map((s) => ({ id: s.id, key: s.key, html: src.slice(s.cStart, s.cEnd) })),
    ids: analyzeSlideIds(src),
  };
}

// 相対のパス（その作業フォルダの中のファイル）か
const relPath = (v) => {
  const s = String(v).trim();
  if (!s || s.startsWith('#') || s.startsWith('/') || s.startsWith('\\') || /^[a-z][a-z0-9+.-]*:/i.test(s)) return null;
  const m = s.match(/^([^?#]*)(.*)$/);
  const p = m[1].replace(/^\.\//, '');
  return p ? { path: p, rest: m[2] } : null;
};

// スライドの塊を書き換える。ren：{slide: Map, el: Map, path: Map, num: (n) → n（href="#N" のスライドの番号）}
function rewriteSlideHtml(chunk, ren) {
  const doc = parse(chunk, { sourceCodeLocationInfo: true });
  const edits = [];
  const mapPath = (v) => { const r = relPath(v); return r && ren.path.has(r.path) ? ren.path.get(r.path) + r.rest : null; };
  const mapHash = (v) => {
    const m = String(v).match(/^#(.+)$/);
    if (!m) return null;
    if (/^\d+(:(\d+|concl))?$/.test(m[1])) { if (!ren.num) return null; const [n, st] = m[1].split(':'), to = ren.num(+n); return to === +n ? null : '#' + to + (st !== undefined ? ':' + st : ''); }
    const [k, st] = m[1].includes(':') ? splitKey(m[1]) : [m[1], null];
    const to = ren.slide.get(k) || ren.el.get(k);
    return to ? '#' + to + (st !== null ? ':' + st : '') : null;
  };
  const mapUrls = (v) => String(v).replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, q, u) => {
    if (u.startsWith('#')) { const to = ren.el.get(u.slice(1)); return to ? `url(${q}#${to}${q})` : all; }
    const p = mapPath(u);
    return p ? `url(${q}${p}${q})` : all;
  });
  const mapIdList = (v) => String(v).split(/(\s+)/).map((x) => (ren.el.has(x) ? ren.el.get(x) : x)).join('');
  walk(doc, (n) => {
    if (!n.tagName || !n.sourceCodeLocation || !n.sourceCodeLocation.attrs) return;
    const isSlide = n.tagName === 'section' && /(^|\s)slide(\s|$)/.test(attrOf(n, 'class') || '');
    for (const a of n.attrs || []) {
      const loc = n.sourceCodeLocation.attrs[a.name];
      if (!loc) continue;
      let to = null;
      if (a.name === 'id') to = isSlide ? ren.slide.get(a.value) || null : ren.el.get(a.value) || null;
      else if (a.name === 'data-morph') to = a.value && ren.slide.has(a.value) ? ren.slide.get(a.value) : null;
      else if (a.name === 'href' || a.name === 'xlink:href') to = a.value.startsWith('#') ? mapHash(a.value) : mapPath(a.value);
      else if (a.name === 'src' || a.name === 'poster' || a.name === 'data') to = mapPath(a.value);
      else if (a.name === 'srcset') { const v = a.value.split(',').map((part) => { const m = part.match(/^(\s*)(\S+)(.*)$/); if (!m) return part; const p = mapPath(m[2]); return p ? m[1] + p + m[3] : part; }).join(','); to = v !== a.value ? v : null; }
      else if (a.name === 'for' || a.name === 'headers' || /^aria-(labelledby|describedby|controls|owns|activedescendant)$/.test(a.name)) { const v = mapIdList(a.value); to = v !== a.value ? v : null; }
      else if (a.value.includes('url(')) { const v = mapUrls(a.value); to = v !== a.value ? v : null; }
      // 付け直した要素の id：元の名前を data-mark に残す（台本の {mark:ID} は音声の inputHash に入るので書き換えない。規格化 #132）
      const keep = a.name === 'id' && !isSlide && to !== null && attrOf(n, 'data-mark') === null ? ` data-mark="${escAttr(a.value)}"` : '';
      if (to !== null && to !== a.value) edits.push([loc.startOffset, loc.endOffset, `${a.name}="${escAttr(to)}"${keep}`]);
    }
  });
  let out = applyEdits(chunk, edits);
  // 数式の目印（\htmlId{ID}）と、組み立ての差し込み（{{FIG:…}}・{{JSON:…}}・/*INCLUDE:…*/）
  // 式の \htmlId{ID} が重なれば \htmlData{mark=ID} にする（印の名前はそのまま、文書の id から外す）
  out = out.replace(/\\htmlId\{([^}]+)\}/g, (all, id) => (ren.el.has(id) ? `\\htmlData{mark=${id}}` : all));
  out = out.replace(/\{\{(FIG|JSON):([^}]+)\}\}/g, (all, kind, ref) => {
    const rel = kind === 'FIG' ? `figs/${ref.trim()}.svg` : ref.trim();
    if (!ren.path.has(rel)) return all;
    const to = ren.path.get(rel);
    return kind === 'FIG' ? all : `{{JSON:${to}}}`;
  });
  out = out.replace(/\/\*INCLUDE:([^*]+)\*\//g, (all, ref) => { const p = mapPath(ref.trim()); return p ? `/*INCLUDE:${p}*/` : all; });
  return out;
}

// ---------------------------------------------------------------- 台本（narration.md）
// 節（## で始まる）だけを取り出し、見出しの {#id} を付け替える（{mark:ID} は変えない：要素に data-mark で元の名前を残す）。前置き（最初の ## より前）は先頭のファイルのものだけを残す
function narrationSections(src, ren) {
  const lines = String(src).split(/\r?\n/);
  const out = [];
  let started = false, inComment = false;
  for (const ln of lines) {
    let l = ln;
    if (!inComment && /^\s*<!--/.test(l) && !l.includes('-->')) inComment = true;
    else if (inComment && l.includes('-->')) inComment = false;
    const h = !inComment && matchHead(l);
    if (h) {
      started = true;
      const p = parseHeading(h[1]);
      const to = ren.slide.get(p.key);
      if (to) l = p.heading && p.heading !== p.key ? `## ${p.heading} {#${to}}` : `## {#${to}}`;
    }
    if (!started) continue;
    out.push(l);
  }
  while (out.length && !out[out.length - 1].trim()) out.pop();
  return out;
}
const renameStepKey = (k, slide) => { const [s, st] = splitKey(k); return slide.has(s) ? `${slide.get(s)}:${st}` : k; };
const renameKeys = (o, slide) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [k.includes(':') ? renameStepKey(k, slide) : (slide.get(k) || k), v]));

// ---------------------------------------------------------------- 本体
export async function joinFolders(parts, { rand, at = null, speakerNames = {} } = {}) {
  if (!Array.isArray(parts) || parts.length < 2) throw new JoinError('too-few', 'choose two or more Egatari files to join');
  const warnings = [], notes = [];
  // 知らせ：warnings は英語の文（CLI）、notes は {code, file, ...}（編集アプリが自分の言葉にする）
  const note = (code, file, data, msg) => { notes.push({ code, file, ...data }); warnings.push(`${file}: ${msg}`); };
  const cfgOf = (p) => { const t = text(p.files[CFG]); return t === null ? {} : parseJsonStrict(t); };
  const decks = parts.map((p) => {
    const src = text(p.files['deck.html']);
    if (src === null) throw new JoinError('no-source', `${p.name}: no slide source (deck.html)`, { file: p.name });
    return deckParts(src, p.name);
  });
  const cfgs = parts.map(cfgOf);
  // 断るもの
  const seen = new Map();
  parts.forEach((p, i) => {
    const ix = p.index || {};
    if (ix.article || cfgs[i].article || Object.keys(p.files).some((r) => r === 'article.md' || r.startsWith('article/')))
      throw new JoinError('article', `${p.name}: it has a book (article); joining books is not supported yet`, { file: p.name });
    if (typeof ix.docId === 'string') {
      if (seen.has(ix.docId)) throw new JoinError('same-doc', `${p.name} and ${seen.get(ix.docId)} are the same document (docId ${ix.docId})`, { file: p.name, docId: ix.docId });
      seen.set(ix.docId, p.name);
    }
  });
  const lang0 = decks[0].lang;
  decks.forEach((d, i) => { if (d.lang !== lang0) throw new JoinError('lang', `${parts[i].name}: its language (${d.lang || 'none'}) differs from ${parts[0].name} (${lang0 || 'none'})`, { file: parts[i].name, lang: d.lang, want: lang0 }); });
  const lic = (c, p) => (c.metadata && typeof c.metadata.license === 'string' ? c.metadata.license : p.index && p.index.metadata && typeof p.index.metadata.license === 'string' ? p.index.metadata.license : null);
  const lic0 = lic(cfgs[0], parts[0]);
  parts.forEach((p, i) => { const l = lic(cfgs[i], p); if (l !== lic0) throw new JoinError('license', `${p.name}: its license (${l || 'none'}) differs from ${parts[0].name} (${lic0 || 'none'}); files under different licenses cannot be joined`, { file: p.name, license: l, want: lic0 }); });
  const cat0 = cfgs[0].componentsCatalogue || null;
  cfgs.forEach((c, i) => { if ((c.componentsCatalogue || null) !== cat0) throw new JoinError('catalogue', `${parts[i].name}: it uses parts catalogue ${c.componentsCatalogue || '1.x'}, ${parts[0].name} uses ${cat0 || '1.x'}`, { file: parts[i].name }); });
  // 数式のマクロ：名前ごとの定義を合わせる
  const macroText = (p, d) => [text(p.files['macros.tex']) || '', ...d.macros].join('\n');
  const macros = { ...readMacros(macroText(parts[0], decks[0])) };
  // 名前の付いた話者：ファイルごとの台本と、足す話者。people は先頭のファイルの宣言から始める
  const narrs = parts.map((p) => text(p.files['narration.md']) || '');
  const people = [], newPeople = [], idOf = parts.map(() => new Map());
  narrs.forEach((t, i) => {
    const err = speakerError(parseNarration(t));
    if (err) throw new JoinError('speakers', `${parts[i].name}: ${err}`, { file: parts[i].name });
    for (const s of parseNarration(t).speakers) {
      const key = `${i}:${s.id}`;
      let name = s.name, clash = people.find((x) => x.name === name);
      if (i > 0 && Object.hasOwn(speakerNames, key)) {
        const refuse = (why) => { throw new JoinError('speaker-name', `${parts[i].name}: the speaker "${s.name}" cannot be renamed to "${speakerNames[key]}" (${why})`, { file: parts[i].name, index: i, id: s.id, name: s.name, role: s.role, have: clash ? clash.role : s.role, why }); };
        const r = renameSpeaker(narrs[i], s.id, String(speakerNames[key]));
        if (r.problem) refuse(r.problem);
        narrs[i] = r.text;
        name = parseNarration(r.text).speakers.find((x) => x.id === s.id).name;
        clash = people.find((x) => x.name === name);
        if (clash && clash.role !== s.role) refuse('dupName');
      }
      if (clash && clash.role !== s.role) throw new JoinError('speaker-name', `${parts[i].name}: the speaker "${name}" (${s.role}) has the same name as a speaker of an earlier file with another role (${clash.role}); rename one of them first`, { file: parts[i].name, index: i, id: s.id, name, role: s.role, have: clash.role, why: null });
      if (clash) { idOf[i].set(s.id, clash.id); continue; }
      const used = new Set([...people.map((x) => x.id), ...parseNarration(narrs[i]).speakers.filter((x) => x.id !== s.id).map((x) => x.id)]);
      let id = s.id;
      for (let k = 2; used.has(id); k++) id = `${s.id.slice(0, 31 - String(k).length)}-${k}`;
      idOf[i].set(s.id, id);
      people.push({ id, name, role: s.role, file: i, was: s.id });
      if (i > 0) newPeople.push(people[people.length - 1]);
    }
  });
  const slideRen = [];
  const audioFix = [];   // 足したファイルの音声の記録（つないだ後の台本ができてから、古さを保って直す）
  // 名前空間：スライドの id・要素の id（文書で 1 つ）
  const taken = new Set([...decks[0].ids.docIds.keys(), ...decks[0].slides.map((s) => s.key)]);
  const files = {};
  for (const [rel, b] of Object.entries(parts[0].files)) if (!rel.startsWith('.cache/') && rel !== 'comments.json') files[rel] = b;
  let deck = text(parts[0].files['deck.html']);
  const narr = text(parts[0].files['narration.md']);
  const narrOut = narr === null ? [] : String(narr).split(/\r?\n/);
  while (narrOut.length && !narrOut[narrOut.length - 1].trim()) narrOut.pop();
  const manifest = parseJsonStrict(text(parts[0].files['audio/manifest.json']) || '{"segments":{}}');
  manifest.segments = manifest.segments || {};
  const timeline = parseJsonStrict(text(parts[0].files['timeline.json']) || '{}');
  const comments = parseJsonStrict(text(parts[0].files['comments.json']) || '[]');
  const cfg = JSON.parse(JSON.stringify(cfgs[0]));
  const meta = cfg.metadata = cfg.metadata || {};
  const rights = { copyright: [], attribution: [], creators: [], edits: [] };
  const addRights = (c, p) => {
    const m = { ...(p.index && p.index.metadata ? p.index.metadata : {}), ...(c.metadata || {}) };
    for (const k of ['copyright', 'attribution']) if (typeof m[k] === 'string' && m[k].trim() && !rights[k].includes(m[k].trim())) rights[k].push(m[k].trim());
    for (const x of Array.isArray(m.creators) ? m.creators : []) if (!rights.creators.some((y) => JSON.stringify(y) === JSON.stringify(x))) rights.creators.push(x);
    for (const x of Array.isArray(m.edits) ? m.edits : []) rights.edits.push(x);
  };
  const pins = { ...(cfg.components || {}) };
  // どのファイルがどの版を固定したか（1.x で版をそろえたとき、動かした側を知らせる）
  const pinFrom = {};
  const notePins = (c, name) => { for (const [lib, v] of Object.entries(c.components || {})) for (const x of [].concat(v)) ((pinFrom[lib] = pinFrom[lib] || {})[x] = pinFrom[lib][x] || []).push(name); };
  notePins(cfgs[0], parts[0].name);
  // 入れる場所（handoff #132、作者 2026-12-01）：at は先頭のファイルのスライドのうち、入れる場所より前にある枚数（0 は先頭、既定は最後）。
  // どこに入れても、テーマ・設定・title は先頭のファイル（今の教材）のもの。derivedFrom と権利の並びは、中身が最初に現れる順
  const base = decks[0].slides.length;
  const pos = at === null || at === undefined ? base : at;
  if (!Number.isInteger(pos) || pos < 0 || pos > base) throw new JoinError('bad-position', `the position ${at} is outside 0…${base}`);
  let slidesBefore = pos;
  const addedHtml = [], addedNarr = [];
  const tail = [];   // <head> の終わりに足すもの

  for (let i = 1; i < parts.length; i++) {
    const p = parts[i], d = decks[i], c = cfgs[i], n = i + 1;
    // 表示の設定：先頭に合わせて知らせる
    if ((d.theme || 'default') !== (decks[0].theme || 'default')) note('theme', p.name, { from: d.theme || 'default', to: decks[0].theme || 'default' }, `its theme ${d.theme || 'default'} was changed to ${decks[0].theme || 'default'} (the first file's)`);
    if ((d.mode || null) !== (decks[0].mode || null)) note('mode', p.name, { from: d.mode || null, to: decks[0].mode || null }, `its display mode (${d.mode || 'none'}) was changed to the first file's (${decks[0].mode || 'none'})`);
    for (const k of ['offer', 'primary', 'completion']) if (c.metadata && c.metadata[k] !== undefined && JSON.stringify(c.metadata[k]) !== JSON.stringify(meta[k])) note('setting', p.name, { key: k }, `its ${k} setting was not kept (the first file's is used)`);
    if (p.files['voice.json'] && files['voice.json'] && !sameBytes(p.files['voice.json'], files['voice.json'])) note('voice', p.name, {}, 'its voice settings (voice.json) differ; the first file\'s are kept (its recorded and synthesized audio is kept)');
    // マクロ
    const mm = readMacros(macroText(p, d));
    for (const [k, v] of Object.entries(mm)) {
      if (Object.prototype.hasOwnProperty.call(macros, k) && macros[k] !== v) throw new JoinError('macro', `${p.name}: the math macro ${k} is defined differently from an earlier file`, { file: p.name, macro: k });
      macros[k] = v;
    }
    // id の付け直し
    const slide = new Map(), el = new Map();
    for (const s of d.slides) {
      if (taken.has(s.key)) { const id = rand ? newSlideId(taken, rand) : newSlideId(taken); slide.set(s.key, id); taken.add(id); } else taken.add(s.key);
    }
    for (const id of d.ids.docIds.keys()) {
      if (!taken.has(id)) { taken.add(id); continue; }
      let k = 2, to;
      do to = `${id}-${k++}`; while (taken.has(to) || d.ids.docIds.has(to));
      el.set(id, to); taken.add(to);
    }
    // ファイル：同じパスで中身が違えば joined-<n>/ へ
    const path = new Map();
    for (const [rel, b] of Object.entries(p.files)) {
      if (rel.startsWith('.cache/') || rel === 'comments.json' || SPECIAL.has(rel)) continue;
      if (rel.startsWith('attachments/')) {
        if (files[rel] && !sameBytes(files[rel], b)) throw new JoinError('attachment', `${p.name}: the attachment ${rel.slice(12)} has the same name as an earlier file's but different contents`, { file: p.name, path: rel });
        files[rel] = b; continue;
      }
      if (rel.startsWith('components/') || rel.startsWith('themes/')) {
        if (files[rel] && !sameBytes(files[rel], b)) throw new JoinError('local-part', `${p.name}: its own part or theme file ${rel} differs from an earlier file's`, { file: p.name, path: rel });
        files[rel] = b; continue;
      }
      if (!files[rel] || sameBytes(files[rel], b)) { files[rel] = b; continue; }
      // 音声は audio/ の下に置く（記録の file は audio/ からの相対）。ほかは joined-<つなぐ順の番号>/ の下
      const at = (k) => (rel.startsWith('audio/') ? `audio/joined-${n}${k}/${rel.slice(6)}` : `joined-${n}${k}/${rel}`);
      let to = at('');
      for (let k = 2; files[to] && !sameBytes(files[to], b); k++) to = at('-' + k);
      files[to] = b;
      if (isAsset(rel)) path.set(rel, to);
      else if (rel.startsWith('audio/')) path.set(rel, to);
    }
    slideRen[i] = slide;
    const off = slidesBefore;
    const ren = { slide, el, path, num: (k) => k + off };
    // スライド：入れる場所にまとめて入れる（ループの後）
    addedHtml.push(`<!-- ${p.name.replace(/--/g, '- -')} からつないだスライド / slides joined from ${p.name.replace(/--/g, '- -')} -->\n` + d.slides.map((s) => rewriteSlideHtml(s.html, ren)).join(''));
    // <head> に足すもの
    for (const st of d.styles) {
      if (decks[0].styles.includes(st) || tail.includes(st)) continue;   // 同じ中身の <style> は 1 つに
      if (!st.replace(/^<style[^>]*>|<\/style\s*>$/gi, '').replace(/\/\*[\s\S]*?\*\//g, '').trim()) continue;   // 注釈だけの <style> は足さない
      tail.push(st.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (all, q, u) => { const r = relPath(u); return r && path.has(r.path) ? `url(${q}${path.get(r.path)}${r.rest}${q})` : all; })
        .replace(/#([A-Za-z][\w-]*)/g, (all, id) => (el.has(id) ? '#' + el.get(id) : all)));
      note('style', p.name, {}, 'its <style> rules were added and also apply to the other slides');
    }
    const mtex = text(p.files['macros.tex']);
    if (mtex && mtex.trim()) tail.push(`<script type="text/x-tex-macros">\n${mtex.replace(/<\/script/gi, '<\\/script')}\n</script>`);
    for (const m of d.macros) tail.push(m);
    // 台本
    const ns = narrationSections(narrs[i], ren);
    if (ns.length) addedNarr.push(ns);
    // 音声の記録・timeline・comments
    const mf = parseJsonStrict(text(p.files['audio/manifest.json']) || '{"segments":{}}');
    for (const [k, v] of Object.entries(mf.segments || {})) {
      const rec = { ...v };
      if (typeof rec.file === 'string' && path.has('audio/' + rec.file)) rec.file = path.get('audio/' + rec.file).slice(6);
      manifest.segments[renameStepKey(k, slide)] = rec;
      audioFix.push({ i, key: k, to: renameStepKey(k, slide), rec });
    }
    Object.assign(timeline, renameKeys(parseJsonStrict(text(p.files['timeline.json']) || '{}'), slide));
    for (const x of parseJsonStrict(text(p.files['comments.json']) || '[]')) comments.push(typeof x.key === 'string' ? { ...x, key: renameStepKey(x.key, slide) } : x);
    // 設定のファイル
    const ext = c.extensions && c.extensions.live && c.extensions.live.activities;
    if (ext) {
      cfg.extensions = cfg.extensions || {};
      cfg.extensions.live = cfg.extensions.live || { ...c.extensions.live, activities: {} };
      cfg.extensions.live.activities = { ...(cfg.extensions.live.activities || {}), ...renameKeys(ext, slide) };
    }
    // キャラクター（拡張 cast、egatari.json の extensions.cast）：先頭のファイルのものだけを使う。違うものを持つファイルは知らせる（そのキャラクターと表情の絵は使われない）
    // 話者への割り当て（speakers）だけが違うときは合わせる（付け直した id で。同じ鍵に違うキャラクターがあれば知らせる）
    const mine = c.extensions && c.extensions.cast, first = cfg.extensions && cfg.extensions.cast, bare = (x) => { const { speakers: _, ...rest } = x; return rest; };
    let castSame = mine === undefined || sameJson(mine, first);
    if (mine && first && typeof mine === 'object' && typeof first === 'object' && sameJson(bare(mine), bare(first))) {
      const to = { ...(first.speakers || {}) };
      castSame = true;
      for (const [k, v] of Object.entries(mine.speakers || {})) {
        const id = k === 'facilitator' || k === 'peer' ? k : idOf[i].get(k);
        if (!id) continue;
        if (!Object.hasOwn(to, id)) to[id] = v; else if (to[id] !== v) castSame = false;
      }
      if (Object.keys(to).length) cfg.extensions = { ...cfg.extensions, cast: { ...first, speakers: to } };
    }
    if (!castSame) note('cast', p.name, {}, 'its characters (extensions.cast) differ from the first file\'s; the first file\'s characters are used, and its own characters are not shown');
    if (c.metadata && c.metadata.authorship) meta.authorship = { ...(meta.authorship || {}), ...renameKeys(c.metadata.authorship, slide) };
    if (Array.isArray(c.attachments)) cfg.attachments = [...(cfg.attachments || []), ...c.attachments.filter((a) => !(cfg.attachments || []).some((b) => JSON.stringify(b) === JSON.stringify(a)))];
    notePins(c, p.name);
    for (const [lib, v] of Object.entries(c.components || {})) {
      const have = pins[lib];
      if (have === undefined) { pins[lib] = v; continue; }
      const a = [].concat(have), b = [].concat(v), all = [...new Set([...a, ...b])].sort(cmpVer);
      if (all.length === a.length) continue;
      if (cat0 === '2') pins[lib] = all.length === 1 ? all[0] : all;
      else pins[lib] = all[all.length - 1];
    }
    slidesBefore += d.slides.length;
  }
  // 1.x で版をそろえたライブラリ：動かした版とそのファイルを知らせる
  if (cat0 !== '2') for (const [lib, v] of Object.entries(pins)) {
    for (const [ver, names] of Object.entries(pinFrom[lib] || {})) if (ver !== v) note('part-version', names.join(', '), { lib, from: ver, to: v }, `part ${lib} ${ver} was moved to ${v} (one version per part in the 1.x catalogue)`);
  }
  // 入れる場所：先頭のファイルの #N のリンクのうち、入れた場所より後ろを指すものをずらし、足したスライドを入れる
  const total = slidesBefore - pos;
  {
    const cur = slideChunks(deck);
    if (pos < base && total) {
      const num = (k) => (k > pos ? k + total : k), none = new Map();
      for (const c of [...cur.slides].reverse()) deck = deck.slice(0, c.cStart) + rewriteSlideHtml(deck.slice(c.cStart, c.cEnd), { slide: none, el: none, path: none, num }) + deck.slice(c.cEnd);
    }
    const again = slideChunks(deck);
    const at0 = pos === 0 ? again.slides[0].cStart : again.slides[pos - 1].cEnd;
    const block = addedHtml.join('\n');
    deck = pos === 0 ? deck.slice(0, at0) + block + '\n' + deck.slice(at0)
      : deck.slice(0, at0) + (/\n$/.test(deck.slice(0, at0)) ? '' : '\n') + '\n' + block + deck.slice(at0);
    // 台本：入れた場所の次のスライドの節の前に（なければ最後に）
    const nextKey = pos < base ? decks[0].slides[pos].key : null;
    let ins = narrOut.length;
    if (nextKey !== null) {
      const i = narrOut.findIndex((l) => { const h = matchHead(l); return h && parseHeading(h[1]).key === nextKey; });
      if (i >= 0) ins = i;
    }
    const lines = addedNarr.flatMap((ns) => [...ns, '']);
    if (ins === narrOut.length) { while (lines.length && !lines[lines.length - 1].trim()) lines.pop(); narrOut.push(...(narrOut.length ? [''] : []), ...lines); }
    else narrOut.splice(ins, 0, ...lines);
  }
  // 足した話者の宣言：先頭のファイルの最後の宣言の次（なければ台本の初め）に
  if (newPeople.length) narrOut.splice(0, narrOut.length, ...insertSpeakers(narrOut.join('\n'), newPeople).split('\n'));
  // 音声の古さを保つ（§5.4・§8.2 Joining documents）：話者の id だけが変わったステップ
  const stepMap = (segs) => new Map(segs.map((s) => [`${s.slideKey}:${s.stepKey}`, s]));
  const joined = stepMap(parseNarration(narrOut.join('\n'))), own0 = narrs.map((t) => stepMap(parseNarration(t)));
  const said = (seg, ids) => JSON.stringify(seg.turns.map((t) => [t.role, t.speaker ? (ids && ids.get(t.speaker)) || t.speaker : null, t.raw]));
  const moved = (o, ids) => Object.fromEntries(Object.entries(o).map(([k, v]) => [ids.get(k) || k, v]));
  for (const { i, key, to, rec } of audioFix) {
    const was = own0[i].get(key), now = joined.get(to), ids = idOf[i];
    if (!was || !now || said(was, ids) !== said(now) || !speakerKeys(was).some((k) => ids.has(k) && ids.get(k) !== k)) continue;
    const h0 = await inputHash(was), h1 = await inputHash(now);
    if (rec.inputHash === h0) {
      rec.inputHash = h1;
      if (rec.recipe && (rec.recipe.speakers || rec.recipe.speakerVoices)) rec.recipe = { ...rec.recipe,
        ...(rec.recipe.speakers ? { speakers: moved(rec.recipe.speakers, ids) } : {}),
        ...(rec.recipe.speakerVoices ? { speakerVoices: Object.fromEntries(Object.entries(rec.recipe.speakerVoices).map(([l, o]) => [l, moved(o, ids)])) } : {}) };
    } else if (rec.inputHash === h1) rec.inputHash = h0;   // 古かった音声が、付け直した id でたまたま今の台本に合う：古いままにする
  }
  // ほかのファイルの話者の名前と同じ字で始まる行は、その人の発言になる：知らせる
  parts.forEach((p, i) => {
    const steps = [...own0[i]].filter(([k, s]) => { const now = joined.get(slideRen[i] ? renameStepKey(k, slideRen[i]) : k); return now && said(s, idOf[i]) !== said(now); }).map(([k]) => k);
    if (steps.length) note('speaker-text', p.name, { n: steps.length, steps }, `${steps.length} step(s) have a line that starts with the name of a speaker of another file and now count as that speaker's words: ${steps.join(', ')}`);
  });
  // 足した話者の声
  const voiceOf = (p) => { try { const v = JSON.parse(text(p.files['voice.json']) || 'null'); return v && typeof v === 'object' && !Array.isArray(v) ? v : null; } catch { return null; } };
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const addVoice = newPeople.map((s) => [s.id, obj(obj(voiceOf(parts[s.file])).speakers)[s.was]]).filter(([, v]) => typeof v === 'string');
  const addLang = newPeople.flatMap((s) => Object.entries(obj(obj(voiceOf(parts[s.file])).voices)).map(([l, o]) => [l, s.id, obj(o)[s.was]])).filter(([, , v]) => typeof v === 'string');   // 言語ごとの声（voices.<言語>.<id>）
  if ((addVoice.length || addLang.length) && (!files['voice.json'] || voiceOf(parts[0]))) {
    const v = voiceOf(parts[0]) || {}, langs = { ...obj(v.voices) };
    // 先頭のファイルがその言語の声を 1 つの名前で書いていれば（全員の声）、それを残す
    for (const [l, id, name] of addLang) if (langs[l] === undefined || (langs[l] && typeof langs[l] === 'object' && !Array.isArray(langs[l]))) langs[l] = { ...langs[l], [id]: name };
    files['voice.json'] = TE.encode(JSON.stringify({ ...v, ...(addVoice.length ? { speakers: { ...obj(v.speakers), ...Object.fromEntries(addVoice) } } : {}), ...(Object.keys(langs).length ? { voices: langs } : {}) }, null, 2) + '\n');
  }
  // 中身が最初に現れる順（先頭に入れたなら、足したファイルが先）
  const order = pos === 0 ? [...parts.keys()].slice(1).concat([0]) : [...parts.keys()];
  for (const i of order) addRights(cfgs[i], parts[i]);
  // <head> の終わりに足す
  if (tail.length) {
    const m = deck.match(/<\/head\s*>/i);
    if (!m) throw new JoinError('bad-deck', `${parts[0].name}: no </head>`);
    deck = deck.slice(0, m.index) + tail.join('\n') + '\n' + deck.slice(m.index);
  }
  files['deck.html'] = TE.encode(deck);
  if (narrOut.length) files['narration.md'] = TE.encode(narrOut.join('\n') + '\n');
  if (Object.keys(manifest.segments).length) files['audio/manifest.json'] = TE.encode(JSON.stringify(manifest, null, 1) + '\n');
  if (Object.keys(timeline).length) files['timeline.json'] = TE.encode(JSON.stringify(timeline, null, 1) + '\n');
  if (comments.length) files['comments.json'] = TE.encode(JSON.stringify(comments, null, 1) + '\n');
  // 識別と権利
  const identity = { docId: newDocId(rand), derivedFrom: order.map((i) => ({ docId: parts[i].index.docId, sourceSha256: parts[i].index.sourceSha256 })) };
  for (const k of ['copyright', 'attribution']) { if (rights[k].length) meta[k] = rights[k].join('; '); else delete meta[k]; }
  if (rights.creators.length) meta.creators = rights.creators; else delete meta.creators;
  if (rights.edits.length) meta.edits = rights.edits; else delete meta.edits;
  if (lic0 !== null) meta.license = lic0;
  meta.derivedFrom = identity.derivedFrom;
  cfg.docId = identity.docId;
  if (Object.keys(pins).length) cfg.components = pins;
  files[CFG] = TE.encode(JSON.stringify(cfg, null, 2) + '\n');
  return { files, identity, warnings, notes };
}

function cmpVer(a, b) {
  const pa = String(a).split(/[.-]/).map((x) => (/^\d+$/.test(x) ? +x : x)), pb = String(b).split(/[.-]/).map((x) => (/^\d+$/.test(x) ? +x : x));
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const x = pa[i], y = pb[i];
    if (x === undefined) return -1; if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    return String(x) < String(y) ? -1 : 1;
  }
  return 0;
}
