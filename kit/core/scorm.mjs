// LMS 用の SCORM 1.2 の包み（spec bindings/scorm12.md §1）：再生専用の Egatari ファイルを、そのまま index.html として 1 つの SCO の zip に入れる。
// node: も fs も使わない（CLI の build --scorm と編集アプリの「エクスポート ▸ LMS 用（SCORM）…」が同じバイトを作る）
//
//   scormPackage(html, { checks }?) → { zip: Uint8Array, manifest, docId, title, steps, completion }
//     html：再生専用の Egatari ファイル（kit/core/portable.mjs の playOnly の出力）。バイトを変えずに index.html にする
//     checks：確認問題の条件（format spec §9.2 completion.checks）を、包む前に再生専用の写しの deck-meta.completion に書く。
//       "answered" | "correct" で書き、null で消す。省けば（undefined）写しのまま。書いた写しを、バイトを変えずに index.html にする
//   withChecks(html, checks) → deck-meta.completion.checks を書き換えた再生専用の写し（上の checks と同じ。ほかはバイトのまま）
//   scormManifest({ docId, title, identifier?, files? }) → imsmanifest.xml の文字列（包み方 §1 の形のまま。files は resource の file の並び、既定は index.html だけ）
//   scormPackageLanguages([html, …], opts) → いくつかの言語を 1 つの包みに（§5。下の説明）
//   SCORM_EXT：書き出す zip の拡張子（名前は kit/core/export-name.mjs の exportName(題名, 既定, SCORM_EXT)）
//
// 断るもの（ScormError、code 付き）：Egatari ファイルでない・deck-meta.tracking に scorm12 がない（§2）・
// 再開データ（cmi.suspend_data、3 つの bitset）が 4096 字を超えうる（§2.2。数えると 8064 ステップより多いとき。包み方の「about 3000」は控えめに過ぎる）・索引を持つ（編集できる Egatari ファイル。再生専用にしてから包む）
//
// 終えた判定（§3）は再生器（kit/track.js）が deck-meta.completion から決め、cmi.core.lesson_status を completed にする。
// 確認問題（パーツの問い、format spec §8.4 ctx.answer）があれば、再生器が点数（cmi.core.score.raw、正解した割合）も送る（§2.1）。
// 包みの側には何も書かない：adlcp:masteryscore は点数と比べて passed / failed を決めるためのもので、確認問題は理解の確認で
// 試験ではない（§2.1：passed / failed は使わない。答えはファイルの中にあり、学習者の端末で判定する。成績は LMS の小テストで）
import { writeZip } from './zip-write.mjs';
import { scanDocument, readDeckMeta } from './portable.mjs';
import { jsonScript } from './build-core.mjs';
import { FORMAT } from './format.mjs';

export const SCORM_EXT = '.scorm.zip';
export const SCORM_LAUNCH = 'index.html';
export const SCORM_MANIFEST = 'imsmanifest.xml';
export const SUSPEND_MAX = 4096;   // cmi.suspend_data の上限（SCORM 1.2 の CMIString4096）

export class ScormError extends Error {
  constructor(code, msg) { super(msg); this.name = 'ScormError'; this.code = code; }
}
const fail = (code, msg) => { throw new ScormError(code, msg); };

const xml = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;')
  // XML 1.0 に書けない制御文字（タブ・改行のほか）は空白に
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, ' ');

export function scormManifest({ docId, title, identifier, files }) {
  const t = xml(title);
  const id = identifier || `${FORMAT.NAME}-${docId}`;
  const fl = (files || [SCORM_LAUNCH]).map((f) => `      <file href="${xml(f)}"/>`).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<manifest identifier="${xml(id)}" version="1"
  xmlns="http://www.imsproject.org/xsd/imscp_rootv1p1p2"
  xmlns:adlcp="http://www.adlnet.org/xsd/adlcp_rootv1p2">
  <metadata>
    <schema>ADL SCORM</schema>
    <schemaversion>1.2</schemaversion>
  </metadata>
  <organizations default="org">
    <organization identifier="org">
      <title>${t}</title>
      <item identifier="item" identifierref="res">
        <title>${t}</title>
      </item>
    </organization>
  </organizations>
  <resources>
    <resource identifier="res" type="webcontent" adlcp:scormtype="sco" href="${SCORM_LAUNCH}">
${fl}
    </resource>
  </resources>
</manifest>
`;
}

// 再開データの長さの上限（kit/track.js の suspendData と同じ形で、すべてのビットを立てたとき。base64url は = なし）
export function suspendLength(n) {
  const k = Math.ceil(n / 8), b = Math.floor(k / 3) * 4 + (k % 3 ? k % 3 + 1 : 0), bits = 'A'.repeat(b);
  return JSON.stringify({ v: 1, n, h: '00000000', seen: bits, stage: bits, text: bits }).length;
}

// ステップの数：読める層（format spec §2.4）のスライドの項目の中の data-step-key（どのステップも 1 つ）と、台本（deck-narration）のステップの多い方。
// 再生器はスライドの data-step からタイムラインを作るので、台本のないステップは読める層にも台本にもないことがある（上限の確かめには足りる：上限は 3000 前後）
export function stepCount(html) {
  const keys = new Set();
  const at = html.search(new RegExp(`<section\\b[^>]*\\bid="${FORMAT.READABLE_ID}"`));
  if (at >= 0) {
    const rest = html.slice(at), stop = rest.search(/<\/section>|<article\b[^>]*\bid="[^"]*-article"/);
    for (const m of (stop >= 0 ? rest.slice(0, stop) : rest).matchAll(/\bdata-step-key="([^"]*)"/g)) keys.add(m[1]);
  }
  let narr = 0;
  const dn = html.match(/<script\b[^>]*\bid="deck-narration"[^>]*>([\s\S]*?)<\/script>/);
  if (dn) {
    try { const o = JSON.parse(dn[1]); for (const s of Object.values(o || {})) if (s && typeof s === 'object') narr += Object.keys(s).length; } catch { /* 数えない */ }
  }
  return Math.max(keys.size, narr);
}

// 包む前の確かめ（§1・§2・§2.2）。1 つの包みと、いくつかの言語の包み（§5）が使う
function inspect(html, opts = {}) {
  if (typeof html !== 'string') fail('scorm-not-egatari', 'not an Egatari file');
  if (opts.checks !== undefined) html = withChecks(html, opts.checks);
  const scan = scanDocument(html);
  const meta = readDeckMeta(scan);
  if (!meta || meta.format !== FORMAT.FORMAT_ID) fail('scorm-not-egatari', `not a ${FORMAT.DISPLAY_NAME} file (no deck-meta with format "${FORMAT.FORMAT_ID}")`);
  if (scan.byId.has(FORMAT.INDEX_ID)) fail('scorm-not-play-only', `the file still carries its editable source (${FORMAT.INDEX_ID}); package the play-only copy`);
  if (!Array.isArray(meta.tracking) || !meta.tracking.includes('scorm12')) fail('scorm-no-tracking', 'the player in this file does not report progress through SCORM 1.2 (deck-meta.tracking has no "scorm12")');
  if (typeof meta.docId !== 'string' || !UUID_RE.test(meta.docId)) fail('scorm-no-docid', 'deck-meta.docId is not a UUID');
  const title = typeof meta.title === 'string' && meta.title.trim() ? meta.title : 'Untitled';
  return { html, meta, title, steps: stepCount(html) };
}
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function scormPackage(html, opts = {}) {
  const f = inspect(html, opts);
  const { meta, title, steps } = f;
  if (suspendLength(steps) > SUSPEND_MAX) fail('scorm-too-many-steps', `${steps} steps: the resume data (cmi.suspend_data) could exceed ${SUSPEND_MAX} characters (SCORM 1.2 binding §2.2)`);
  const manifest = scormManifest({ docId: meta.docId, title });
  const zip = writeZip([[SCORM_MANIFEST, manifest], [SCORM_LAUNCH, f.html]]);
  return { zip, manifest, docId: meta.docId, title, steps, completion: meta.completion || null };
}

// ---------------------------------------------------------------- いくつかの言語を 1 つの包みに（spec bindings/scorm12.md §5）
//   scormPackageLanguages([html, …], { checks?, uuid? }) → { zip, manifest, identifier, docId（どれも同じ docId のとき。違えば null）, sameDoc,
//     title（deck-meta.title の重ならない値を " / " でつなぐ）, languages: [{tag, title, docId, steps, completion}], steps（合計）, completion（初めのファイルの）, launcher }
//     html は渡した順に lang/<tag>.html（tag は deck-meta.lang を小文字に）。バイトを変えない（checks を渡したときは withChecks の写し）。その順が言語のボタンの順
//     uuid：docId が揃わないときの manifest の identifier に使う UUID を返す関数（試験用。省けば crypto.randomUUID）
//   断るもの（ScormError）：2 つより少ない（scorm-languages-too-few。1 つなら scormPackage）・deck-meta.lang が同じ（大文字小文字を区別しない。scorm-languages-same-lang）・
//     deck-meta.lang がない（scorm-no-lang）・1 つの包みと同じもの（scorm12 がない など）・合わせた再開データが 4096 字を超えうる（scorm-too-many-steps。§5.3）
//   index.html は起動のページ（scormLauncher）：言語を選ばせ、ファイルを iframe で開き、LMS の API を取り次ぐ（§5.2）
export const SCORM_LANG_DIR = 'lang';
export function scormPackageLanguages(htmls, opts = {}) {
  if (!Array.isArray(htmls) || htmls.length < 2) fail('scorm-languages-too-few', 'several languages need at least two files (package one file on its own)');
  const files = htmls.map((h) => inspect(h, opts));
  const seen = new Map();
  const languages = files.map((f, i) => {
    const lang = typeof f.meta.lang === 'string' ? f.meta.lang : '';
    if (!LANG_RE.test(lang)) fail('scorm-no-lang', `file ${i + 1}: deck-meta.lang is not a language tag`);
    const tag = lang.toLowerCase();
    if (seen.has(tag)) fail('scorm-languages-same-lang', `files ${seen.get(tag) + 1} and ${i + 1} are both in ${lang}: each language can be in the package only once`);
    seen.set(tag, i);
    return { tag, title: f.title, docId: f.meta.docId, steps: f.steps, completion: f.meta.completion || null };
  });
  const bound = combinedSuspendLength(languages);
  if (bound > SUSPEND_MAX) fail('scorm-too-many-steps', `${languages.map((l) => `${l.tag} ${l.steps}`).join(', ')} steps: the combined resume data (cmi.suspend_data) could exceed ${SUSPEND_MAX} characters (SCORM 1.2 binding §5.3)`);
  const sameDoc = languages.every((l) => l.docId === languages[0].docId);
  const uuid = sameDoc ? null : String((opts.uuid || (() => globalThis.crypto.randomUUID()))());
  const identifier = `${FORMAT.NAME}-${sameDoc ? languages[0].docId : uuid}`;
  const title = [...new Set(languages.map((l) => l.title))].join(' / ');
  const paths = languages.map((l) => `${SCORM_LANG_DIR}/${l.tag}.html`);
  const manifest = scormManifest({ identifier, title, files: [SCORM_LAUNCH, ...paths] });
  const launcher = scormLauncher({ title, languages: languages.map((l) => l.tag) });
  const zip = writeZip([[SCORM_MANIFEST, manifest], [SCORM_LAUNCH, launcher], ...files.map((f, i) => [paths[i], f.html])]);
  return { zip, manifest, identifier, docId: sameDoc ? languages[0].docId : null, sameDoc, title, languages, steps: languages.reduce((a, l) => a + l.steps, 0), completion: languages[0].completion, launcher };
}
const LANG_RE = /^[A-Za-z0-9]{1,8}(?:-[A-Za-z0-9]{1,8})*$/;

// 合わせた再開データ（§5.3）の長さの上限：{"m":1,"l":"<いちばん長い tag>","d":{"<tag>":{"loc":"#<最後の序数>","s":<§2.2 の最大>}, …}}
export function combinedSuspendLength(languages) {
  const longest = languages.reduce((a, l) => (l.tag.length > a.length ? l.tag : a), '');
  const members = languages.map((l) => `${JSON.stringify(l.tag)}:{"loc":${JSON.stringify('#' + Math.max(0, l.steps - 1))},"s":${'x'.repeat(suspendLength(l.steps))}}`);
  return `{"m":1,"l":${JSON.stringify(longest)},"d":{${members.join(',')}}}`.length;
}

// 言語の自分の名前と「〜で見る」（§5.2）。表にない言語は、起動のページが開いたときに Intl.DisplayNames で名前を出す（出力が組んだ機械に依らない）
export const LANGUAGE_NAMES = Object.freeze({
  ja: ['日本語', '日本語で見る'],
  en: ['English', 'View in English'],
  zh: ['中文', '以中文查看'],
  'zh-hans': ['简体中文', '以简体中文查看'],
  'zh-cn': ['简体中文', '以简体中文查看'],
  'zh-hant': ['繁體中文', '以繁體中文檢視'],
  'zh-tw': ['繁體中文', '以繁體中文檢視'],
  ko: ['한국어', '한국어로 보기'],
  fr: ['Français', 'Voir en français'],
  de: ['Deutsch', 'Auf Deutsch ansehen'],
  es: ['Español', 'Ver en español'],
  pt: ['Português', 'Ver em português'],
  it: ['Italiano', 'Visualizza in italiano'],
  vi: ['Tiếng Việt', 'Xem bằng tiếng Việt'],
  id: ['Bahasa Indonesia', 'Lihat dalam Bahasa Indonesia'],
  ru: ['Русский', 'Смотреть на русском'],
});
function languageName(tag) { return LANGUAGE_NAMES[tag] || LANGUAGE_NAMES[tag.split('-')[0]] || null; }

// 起動のページ（§5.2）。外から何も読み込まない 1 つの HTML（script と style はページの中）。同じ入力から同じ文字列
export function scormLauncher({ title, languages }) {
  const L = languages.map((t) => { const n = languageName(t); return n ? { t, n: n[0], v: n[1] } : { t }; });
  const data = JSON.stringify(L).replace(/</g, '\\u003c');
  const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  return `<!DOCTYPE html>
<html lang="${esc(languages[0])}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
html,body{height:100%;margin:0}
body{display:flex;flex-direction:column;background:#fff;color:#1a1a1a;font:15px/1.5 -apple-system,BlinkMacSystemFont,"Hiragino Sans","Segoe UI",sans-serif}
#choose{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:16px}
#choose h1{font-size:20px;font-weight:600;margin:0;text-align:center}
#choose div{display:flex;flex-wrap:wrap;justify-content:center;gap:12px}
#choose button{font:inherit;font-size:18px;min-width:160px;padding:12px 24px;border:1px solid #888;border-radius:8px;background:#f4f4f4;color:inherit;cursor:pointer}
#bar{flex:none;display:flex;justify-content:flex-end;gap:8px;padding:2px 8px;background:#f4f4f4;border-bottom:1px solid #ddd}
#bar button{font:inherit;font-size:13px;padding:2px 10px;border:1px solid #bbb;border-radius:4px;background:#fff;color:inherit;cursor:pointer}
iframe{flex:1;width:100%;border:0;min-height:0}
[hidden]{display:none!important}
@media (prefers-color-scheme:dark){body{background:#151515;color:#eee}#choose button,#bar{background:#262626}#bar button{background:#1b1b1b}#bar{border-color:#333}}
</style>
</head>
<body>
<main id="choose" hidden><h1>${esc(title)}</h1><div></div></main>
<nav id="bar" hidden></nav>
<script>
${LAUNCHER_JS.replace('/*LANGS*/', () => data)}
</script>
</body>
</html>
`;
}

// 起動のページのスクリプト（§5.2・§5.3）。再生器（kit/track.js）は自分の窓から親へ API を探すので、この窓の API を先に見つける
const LAUNCHER_JS = `(function(){
"use strict";
var L = /*LANGS*/, MAX = 4096, tags = L.map(function(x){ return x.t; });
function nameOf(x){
  if (x.n) return x.n;
  try { var s = new Intl.DisplayNames([x.t], {type: "language"}).of(x.t); if (s && s.toLowerCase() !== x.t) return s.charAt(0).toLocaleUpperCase(x.t) + s.slice(1); } catch (e) {}
  return x.t;
}
function labelOf(x){ return x.v || nameOf(x); }
// LMS の API（§2 と同じ探し方。自分の窓には後で取り次ぎの API を置くので、親から）
function findAPI(w){
  for (var n = 0; w && n <= 7; n++){
    try { if (w.API && typeof w.API.LMSInitialize === "function") return w.API; } catch (e) { return null; }
    var p; try { p = w.parent; } catch (e) { return null; }
    if (!p || p === w) break;
    w = p;
  }
  return null;
}
var lms = window.parent !== window ? findAPI(window.parent) : null;
if (!lms && window.opener) try { lms = findAPI(window.opener); } catch (e) {}
var on = false, review = false, done = false, finished = false, t0 = Date.now(), cur = null, frame = null;
var st = {};   // tag → {loc, s}（s は再生器が書いた再開データの JSON の文字のまま）
function call(fn, a, b){
  var r; try { r = String(fn === "LMSSetValue" ? lms[fn](a, b) : lms[fn](a === undefined ? "" : a)); } catch (e) { r = "false"; }
  if (fn === "LMSGetValue" || r !== "true") try { lms.LMSGetLastError(); } catch (e) {}
  return r;
}
function time(){
  var cs = Math.min(Math.round((Date.now() - t0) / 10), 359999999), pad = function(x, k){ return ("000" + x).slice(-k); };
  return pad(Math.floor(cs / 360000), 4) + ":" + pad(Math.floor(cs / 6000) % 60, 2) + ":" + pad(Math.floor(cs / 100) % 60, 2) + "." + pad(cs % 100, 2);
}
function isObj(o){ return !!o && typeof o === "object" && !Array.isArray(o); }
function asJson(v){ try { if (isObj(JSON.parse(v))) return v; } catch (e) {} return JSON.stringify(v); }
// 合わせた再開データ（§5.3）。4096 字を超えれば、ほかの言語から順に答えた問い（qa・qc）を省く
function combined(){
  var make = function(){
    var d = [];
    tags.forEach(function(t){ var m = st[t]; if (m && m.s) d.push(JSON.stringify(t) + ':{"loc":' + JSON.stringify(m.loc) + ',"s":' + m.s + "}"); });
    return '{"m":1,"l":' + JSON.stringify(cur || "") + ',"d":{' + d.join(",") + "}}";
  };
  var s = make();
  tags.filter(function(t){ return t !== cur; }).concat(cur ? [cur] : []).forEach(function(t){
    if (s.length <= MAX || !st[t] || !st[t].s) return;
    try { var o = JSON.parse(st[t].s); if (isObj(o) && ("qa" in o || "qc" in o)){ delete o.qa; delete o.qc; st[t].s = JSON.stringify(o); s = make(); } } catch (e) {}
  });
  return s;
}
function write(){
  if (!on || review || finished) return "false";
  call("LMSSetValue", "cmi.core.lesson_location", cur ? cur + (st[cur] ? st[cur].loc : "") : "");
  return call("LMSSetValue", "cmi.suspend_data", combined());
}
function commit(){ if (!on || finished) return "false"; if (!review) call("LMSSetValue", "cmi.core.session_time", time()); return call("LMSCommit", ""); }
// 再生器に見せる API（§5.2 の表）。言語ごとに作る：前の言語の再生器が閉じる間に送るものは、その言語のものとして持つ
function apiFor(tag){
  // own：最後の呼び出しに入り口が自分で答えたか（§5.2：その後のエラーの問い合わせは "0" とその文。LMS の古いエラーを拾わせない）
  var own = false, mine = function(r){ own = true; return r; };
  var fwd = function(fn, a, b){ own = false; if (!on || finished) return fn === "LMSGetValue" ? "" : "false"; try { return String(fn === "LMSSetValue" ? lms[fn](a, b) : lms[fn](a === undefined ? "" : a)); } catch (e) { return "false"; } };
  return {
    LMSInitialize: function(){ return mine("true"); },
    LMSFinish: function(){ return mine("true"); },
    LMSGetValue: function(k){
      k = String(k); var m = st[tag];
      if (k === "cmi.core.lesson_location") return mine(m ? m.loc : "");
      if (k === "cmi.suspend_data") return mine(m && m.s ? m.s : "");
      if (k === "cmi.core.entry") return mine(m && m.s ? "resume" : "ab-initio");
      return fwd("LMSGetValue", k);
    },
    LMSSetValue: function(k, v){
      k = String(k); v = String(v);
      if (k === "cmi.core.lesson_location" || k === "cmi.suspend_data"){
        var m = st[tag] || (st[tag] = {loc: "", s: ""});
        if (k === "cmi.core.lesson_location") m.loc = v; else m.s = asJson(v);
        return mine(tag === cur ? write() : (write(), "true"));
      }
      if (k === "cmi.core.session_time") return mine("true");
      if (k === "cmi.core.lesson_status"){
        if (done && v === "incomplete") return mine("true");
        var r = fwd("LMSSetValue", k, v);
        if (r === "true" && (v === "completed" || v === "passed")) done = true;
        return r;
      }
      if (k === "cmi.core.exit") return fwd("LMSSetValue", k, done ? "" : v);
      return fwd("LMSSetValue", k, v);
    },
    LMSCommit: function(){ own = false; return commit(); },
    LMSGetLastError: function(){ if (own) return "0"; return fwd("LMSGetLastError"); },
    LMSGetErrorString: function(c){ return own && (c === undefined || String(c) === "" || String(c) === "0") ? "No error" : fwd("LMSGetErrorString", c); },
    LMSGetDiagnostic: function(c){ return own && (c === undefined || String(c) === "" || String(c) === "0") ? "No error" : fwd("LMSGetDiagnostic", c); }
  };
}
if (lms && call("LMSInitialize", "") === "true"){
  on = true;
  review = call("LMSGetValue", "cmi.core.lesson_mode") === "review";
  var status = call("LMSGetValue", "cmi.core.lesson_status");
  done = status === "completed" || status === "passed";
  call("LMSGetValue", "cmi.core.entry"); call("LMSGetValue", "cmi.core.lesson_location");
  var o = null; try { o = JSON.parse(call("LMSGetValue", "cmi.suspend_data")); } catch (e) {}
  // §5.3：m が 1 でない再開データ（1 つの言語の包みのものなど）は使わない
  if (isObj(o) && o.m === 1 && isObj(o.d)){
    tags.forEach(function(t){ var m = o.d[t]; if (isObj(m) && isObj(m.s)) st[t] = {loc: typeof m.loc === "string" ? m.loc : "", s: JSON.stringify(m.s)}; });
    if (tags.indexOf(o.l) >= 0) cur = o.l;
  }
}
var choose = document.getElementById("choose"), bar = document.getElementById("bar");
function open(tag){
  // 前の言語の再生器を先に閉じる（その再生器は自分の API で保存して終える）
  if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
  frame = null; cur = tag;
  if (on) window.API = apiFor(tag);
  if (on && !review && !finished){ write(); commit(); }
  choose.hidden = true;
  bar.textContent = "";
  L.forEach(function(x){
    if (x.t === tag) return;
    var b = document.createElement("button"); b.type = "button"; b.lang = x.t; b.textContent = labelOf(x);
    b.addEventListener("click", function(){ open(x.t); });
    bar.appendChild(b);
  });
  bar.hidden = false;
  document.documentElement.lang = tag;
  frame = document.createElement("iframe");
  frame.setAttribute("allow", "autoplay; fullscreen");
  frame.setAttribute("allowfullscreen", "");
  frame.title = nameOf(L[tags.indexOf(tag)]);
  frame.addEventListener("load", function(){ try { frame.contentWindow.focus(); } catch (e) {} });
  frame.src = "lang/" + tag + ".html";
  document.body.appendChild(frame);
}
if (cur) open(cur);
else {
  var box = choose.querySelector("div");
  L.forEach(function(x){
    var b = document.createElement("button"); b.type = "button"; b.lang = x.t; b.textContent = nameOf(x);
    b.addEventListener("click", function(){ open(x.t); });
    box.appendChild(b);
  });
  choose.hidden = false;
}
// 終えるのは起動のページが閉じるときに 1 度だけ（§5.2・§2.1）。先に再生器の枠を外して、その保存を通す
window.addEventListener("pagehide", function(){
  if (!on || finished) return;
  if (frame && frame.parentNode) frame.parentNode.removeChild(frame);
  frame = null;
  call("LMSSetValue", "cmi.core.session_time", time());
  call("LMSSetValue", "cmi.core.exit", done ? "" : "suspend");
  call("LMSCommit", ""); call("LMSFinish", "");
  finished = true;
});
})();`;

// 再生専用の写しの deck-meta.completion.checks を書き換える（checks："answered" | "correct" | null）。ほかの項目と、deck-meta の外はバイトのまま。
// completion がほかに何も持たなくなったら completion ごと消す（{} は規則のない completion：schema が断る）
export const CHECKS = Object.freeze(['answered', 'correct']);
export function withChecks(html, checks) {
  if (checks !== null && !CHECKS.includes(checks)) throw new TypeError(`checks: not one of ${CHECKS.join(', ')} or null`);
  const scan = scanDocument(html);
  const meta = readDeckMeta(scan), el = scan.byId.get('deck-meta');
  if (!meta || meta.format !== FORMAT.FORMAT_ID || !el || el.start == null) fail('scorm-not-egatari', `not a ${FORMAT.DISPLAY_NAME} file (no deck-meta with format "${FORMAT.FORMAT_ID}")`);
  const c = meta.completion && typeof meta.completion === 'object' && !Array.isArray(meta.completion) ? { ...meta.completion } : {};
  if ((c.checks ?? null) === checks) return html;
  if (checks) c.checks = checks; else delete c.checks;
  const nm = { ...meta };
  if (Object.keys(c).length) nm.completion = c; else delete nm.completion;
  return html.slice(0, el.start) + jsonScript('deck-meta', nm) + html.slice(el.end);
}

// 終えた判定（deck-meta.completion、format spec §9.2）を平たい言葉で。編集アプリの窓と CLI の出力が使う
//   kind：'all' | 'fraction' | 'end'、percent（fraction のとき）、played（再生したステップだけを数える）、
//   checks：確認問題の条件（null | 'answered' | 'correct'）
export function completionRule(c) {
  const r = { kind: 'all', percent: 100, played: false, checks: null };
  if (c && typeof c === 'object') {
    if (c.reachedEnd === true) r.kind = 'end';
    else if (typeof c.visitedFraction === 'number' && c.visitedFraction > 0 && c.visitedFraction < 1) { r.kind = 'fraction'; r.percent = Math.round(c.visitedFraction * 1000) / 10; }
    if (c.played === true) r.played = true;
    if (CHECKS.includes(c.checks)) r.checks = c.checks;
  }
  return r;
}
