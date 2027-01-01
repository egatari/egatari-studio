// 編集アプリ（インストール不要。Chrome / Edge の File System Access API でデッキのフォルダを開く。持ち運べる 1 ファイルはフォルダなしで開ける）
// 開発サーバー（server/dev.mjs）の代わりに、ブラウザの中で組み、プレビューし、原稿・口述原稿・コメントを書き戻す
// 説明は docs/editor.md。触るのは選んだフォルダか開いたファイルだけで、外へは繋がらない（アプリ自身の読み込みを除く）
// 読み書きはすべて作業場所（workspace.js：フォルダ／メモリの上のフォルダ）を通す。編集の画面（server/editor-ui.js）はこのページにあり、
// プレビュー（sandbox の iframe）は「どこを直したいか」を知らせる（server/hints.js）だけで、書き込みを頼む口を持たない
import RES from 'virtual:resources';
import SHIM_SRC from './frame-shim.js?text';
import { withLayoutScan } from '../kit/core/layout-scan.mjs';
import { createEngine, bytesToBase64 } from './engine.js';
import { previewDocument, trustedPrefix } from './preview-doc.js';
import { createDevApi } from './devapi.js';
import { createEditorUI } from '../server/editor-ui.js';
import { createAudioPanel } from './audio-panel.js';
import { createRecMode } from './rec-mode.js';
import { createAttachPanel } from './attachments-panel.js';
import { createLivePanel } from './live-panel.js';
import { createSlidesPanel } from './slides-panel.js';
import { createHistory } from './history.js';
import { createFindPanel } from './find-panel.js';
import { createThemeSwitch, themeOf, withTheme } from './theme-switch.js';
import { createImageInsert } from './image-insert.js';
import { addLive, liveRuntime } from '../kit/core/live.mjs';
import { parseNarration } from '../kit/core/narration-core.mjs';
import LIVE_POLICY_SRC from '../kit/core/live-policy.mjs?text';
import LIVE_JS from '../kit/live.js?text';
import { createTtsClient } from './tts-client.js';
import { readAloud } from './read-aloud.js';
import { loadLame } from './mp3-loader.js';
import { writeFile, cancelledError, hasPermission, askPermission, recentList, recentAdd, recentRemove } from './fsx.js';
import { folderWorkspace, memoryWorkspace } from './workspace.js';
import { joinFolders, JoinError } from '../kit/core/join.mjs';
import { readInWorker, probeWorker, workspaceFromPortable, archiveFiles, folderFiles, writeToDirectory, registryProblems, staleSteps } from './portable.js';
import { rightsOf, requiresChangeNote, addEdit } from './rights.js';
import { LICENSES, FIRST_SAVE_LICENSES, licenseChoice, fileInfoPatch, changedOnly } from './file-info.js';
import { LIMITS, newDocId, playOnly, exportedState, FORMAT_VERSION, readPortable, excludedReason, sha256Hex, sameJson } from '../kit/core/portable.mjs';
import { playerShowsEdits, playerShowsLabels, playerShowsNames, parsePlayerJson, PLAYER_JSON } from '../kit/core/player.mjs';
import { normalize as normPosix } from '../kit/core/path-posix.mjs';
import { analyzeSlideIds } from '../kit/core/build-core.mjs';
import { catalogueMessage, NOT_IN_CATALOGUE, fixableBy2 } from '../kit/core/parts2.mjs';
import { earlierFile, earlierFolder, draftLinks } from './earlier-draft.js';
import { modelCacheSection } from './model-cache-ui.js';
import { draftStore, createDraftKeeper, noteStore, createNoteKeeper } from './drafts.js';
import { tierA, FONT_FALLBACK_WARN } from '../kit/core/tier-a.mjs';
import { isLiveResults } from '../kit/core/live-results.mjs';
import { sourceChanges, pngDiff, oldShooter, LOOK_MAX } from './look-change.js';
import { createFontSubsetLoader } from './font-subset-loader.js';
import { draftLeftovers } from '../kit/core/template-text.mjs';
import { sourceFindings } from '../kit/core/check-source.mjs';
import { legacyPartsFindings } from '../kit/core/legacy-parts.mjs';
import { scriptUnclosedFindings, withoutSwallowed } from '../kit/core/script-unclosed.mjs';
import { imageSizeFindings } from '../kit/core/image-size.mjs';
import { imageMetaFindings } from '../kit/core/image-meta-check.mjs';
import { createBuildClient, BUILD_TIMEOUT_MS } from './build-client.js';
import { FORMAT, specTagKind } from '../kit/core/format.mjs';
import { colabVideoUrl } from '../kit/core/colab-core.mjs';
import { updateConfig, merge as configMerge, configObject } from '../kit/core/config-file.mjs';
import { CAST_SIZES } from '../kit/core/cast.mjs';
import { exportName, titleOf, asciiPackageName } from '../kit/core/export-name.mjs';
import { scormPackage, completionRule, SCORM_EXT, CHECKS } from '../kit/core/scorm.mjs';
import { AUDIO_LIMITS } from '../kit/core/audio-core.mjs';
import { readFileBounded, fetchBounded, READ_LIMITS } from './bounded-read.js';
import { TEMPLATES, setBookmark } from '../kit/core/slide-ops.mjs';
import { BOOKMARK_MAX, bookmarkName, bookmarkLength, bookmarkDefault } from '../kit/core/bookmark.mjs';
import { outlineOf, remaining as outlineLeft, nextBatch as outlineNext } from '../kit/core/llm-outline.mjs';
import { T, EN, LANG_KEY, applyTexts } from './i18n.js';
import { copied, copyButton, setCopiedText } from './copy-button.js';
setCopiedText(T.copiedButton);   // コピーのボタンの「✓ コピーしました」（copy-button.js は i18n.js を読まない）
import { choosableOf, themeLabel, themeNote } from '../kit/core/themes-list.mjs';
import { setupLlm } from './llm.js';
import { warnView } from './build-warnings.js';
import { slowWait, createWaitOverlay } from './wait-logo.js';
import { mountVersionUi } from './version-ui.js';
import { partsIndexHref } from './parts-gallery.js';
import { createPartRequest } from './part-request.js';
import { createExamplesGallery } from './examples-gallery.js';
import { account as accountRules, factsFromSource } from '../kit/core/check-rules.mjs';
import { EDITOR_ALIAS, BUILD_WARN } from '../kit/core/check-parity.mjs';
import { themeFolderWorkspace, themeNames, permissionOf, requestRead, loadThemeFolder, loadThemeFolderAt, saveThemeFolder, forgetThemeFolder } from './theme-folder.js';
import { readThemeZip, themeZipErrorKind, pickZipFile, THEME_ZIP_LIMITS } from './theme-zip.js';
import { createThemeWorkshop } from './theme-workshop.js';
import { mergedThemeWorkspace, themeNamesOf, themeLabelOf, loadMyThemes, putMyTheme, deleteMyTheme } from './my-themes.js';
import { createArticleLoader } from './article-loader.js';
import { fetchLazy, limiter, LAZY_PARALLEL } from './lazy-fetch.js';
import { createBook } from './book.js';
// プレビューの中の仲立ち：品質チェックの体裁の検査（kit/core/layout-scan.mjs。コマンド版と同じ関数）を渡す形に包む
const SHIM = withLayoutScan(SHIM_SRC);

const $ = (id) => document.getElementById(id);
const POLL_MS = 1500;
const SUPPORTED = typeof window.showDirectoryPicker === 'function';
// 約 1 秒を超える待ち（見本・ファイルを開く）にだけ、はじめの画面の上にロゴを描く（app/wait-logo.js）
const wait = createWaitOverlay($('wait'));

// ---------------------------------------------------------------- 状態
// 字の分割ファイル：1 ファイル版は同梱、配信版は取りに行く（一時の失敗は取り直す。app/lazy-fetch.js、handoff #68）
const lazyLimit = limiter(LAZY_PARALLEL);
const loadLazy = async (p) => {
  if (window.__FONTPACK && window.__FONTPACK[p]) return window.__FONTPACK[p];
  return bytesToBase64(await lazyLimit(() => fetchLazy(p, { fetch: (u) => fetch(u), base: document.baseURI, failed: T.fontFetchFailed })));
};
// 本（format spec §9C。app/book.js）：本のある教材を開いたときにだけ、本の道具を読み込む（app/article-loader.js）
const articleLoader = createArticleLoader(RES);
let book = null;
// 字の切り出しの道具（書き出すときにだけ読み込む。app/font-subset-loader.js）
const fontSubsetLoader = createFontSubsetLoader(RES);
const engine = createEngine(RES, loadLazy, { renderAbc: async (job) => (await import('./abcjs-renderer.js')).renderAbc(job), article: () => (book ? book.engineArticle() : null), fontSubset: () => fontSubsetLoader.subsetFont(), readable: () => askReadable() });
// 開いたデッキの組み立てと判定は Worker で（app/build-client.js。ページを固めず、期限を過ぎたら止める）。保存・書き出しの組み立ては
// このページの engine で（確かめた後のデッキ。組み立ての上限は同じ）
const builder = createBuildClient(RES, loadLazy, { steps: (links) => askSteps(links), readable: () => askReadable() });
const buildTimeout = () => (window.__APP_TEST && window.__APP_TEST.buildTimeout) || BUILD_TIMEOUT_MS;
// ws：作業場所（folderWorkspace / memoryWorkspace）。portable：持ち運べる 1 ファイルを開いているとき
//   {index, deckMeta, name, handle, warnings, readOnly（理由の文字列か null）, tierAOnly（段 A の編集だけ：理由か null）, rightsOk, extended,
//    original（開いた・前に保存した文書の文字列。段 A の編集の元）, narr0（その narration.md）, saved, lastTier（'A' | 'B'）, sourceMatches, earlier（旧形式のファイル）}
// earlier：旧形式のファイル・作業フォルダ（app/earlier-draft.js。format spec §7.1）：{kind: 'file' | 'folder', made, noId, version, studioUrl, guideUrl} か null。
//   知らせに前の版の Studio と移し替えの手引きを出す。ファイルは組み直さず、ファイルそのもの（自分のプレーヤー）をプレビューで再生し、編集・保存を断る。
//   作業フォルダは知らせるだけ（この版でも組めて、編集できる。id を付ければ知らせが消える）
const S = {
  ws: null, portable: null, deckFile: null, base: null, preview: null, slides: [], warn: [], error: null,
  sig: '', building: null, again: false, poll: 0, builds: 0, loads: 0, pos: null,
  presWin: null, checks: new Map(), lastBuildMs: 0, ranges: new Set(), codeOk: null, earlier: null,
};
// 旧形式のファイルなら、編集を断るわけ（なければ null）。旧形式の作業フォルダは知らせるだけで、編集は断らない
const earlierWhy = () => (S.earlier && S.earlier.kind === 'file' ? T.earlierNoEdit : null);
// 保存していない変更をブラウザの中に残す（app/drafts.js、backlog #55）：1 ファイルを開いている間だけ、その文書の見張り（keeper）を持つ。
// S.draftKept：今の変更をこのブラウザに残せているか（状態の帯のヒントの文を選ぶ。残せていないときに「復元できます」と言わない）
const drafts = draftStore();
let keeper = null;
const draftContent = (rel) => rel === 'audio/manifest.json' || !excludedReason(rel);   // 保存するファイルに入るもの（app/portable-ws.js の archiveFiles と同じ）
function startKeeper(ws, P) {
  S.draftKept = false;
  if (!ws || ws.kind !== 'memory' || !P || !ws.stamps) return;
  try {
    keeper = createDraftKeeper({ store: drafts, ws, content: draftContent,
      limits: (window.__APP_TEST && window.__APP_TEST.draftLimits) || undefined,
      doc: () => (S.portable === P && S.ws === ws && !P.readOnly && !P.earlier && typeof P.original === 'string'
        ? { name: P.name, original: P.original, handle: P.handle || null, neverSaved: !!P.neverSaved && !P.saved, sourceOnly: !!P.sourceOnly, rightsOk: !!P.rightsOk } : null),
      onState: (x) => {
        if (S.ws !== ws) return;
        if (x.error) { S.draftKept = false; toast(T.drafts[x.error === 'too-large' ? 'tooLarge' : x.error === 'quota' ? 'quota' : 'failed'], true); }
        else S.draftKept = !!x.kept;
        updateSaveLoc();
      } });
  } catch (e) { console.warn('[editor] cannot keep unsaved changes in this browser', e); keeper = null; }
}
// 今の文書の見張りを閉じる。discard：変更を捨てた（このブラウザに残したものも消す）
async function stopKeeper(discard = false) {
  const k = keeper; keeper = null; S.draftKept = false;
  if (k) await k.close({ discard });
}
// コメント（comments.json）：1 ファイルの教材では保存するファイルに入らないので、教材（docId）ごとにこのブラウザに残し、開き直したら戻す（handoff #100 の 1）。
// 保存しても、保存していない変更を捨てても消さない（使い方の板の「このブラウザに残したコメント」で消せる）
const notes = noteStore();
let noteKeeper = null;
function startNoteKeeper(ws, P) {
  if (!ws || ws.kind !== 'memory' || !P || !ws.stamps) return;
  try {
    noteKeeper = createNoteKeeper({ store: notes, ws,
      limits: (window.__APP_TEST && window.__APP_TEST.noteLimits) || undefined,
      doc: () => (S.portable === P && S.ws === ws && !P.readOnly && P.index && typeof P.index.docId === 'string' ? { docId: P.index.docId, name: P.name } : null),
      onError: () => { if (S.ws === ws) toast(T.notesKept.failed, true); } });
  } catch (e) { console.warn('[editor] cannot keep the comments in this browser', e); noteKeeper = null; }
}
function stopNoteKeeper() { const k = noteKeeper; noteKeeper = null; if (k) k.close(); }
const draftWhen = (t) => new Date(t).toLocaleString(EN ? 'en-US' : 'ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
const draftSize = (n) => (n >= 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1024)) + ' KB');

// ---------------------------------------------------------------- 画面の部品
let toastTimer = 0;
// 知らせ（toast）：マウスが乗っている間は消さない（長いエラーの理由を読み切れるように。handoff #140）。離れたら数え直す
let toastMs = 0;
function toast(msg, bad) {
  const t = $('toast'); t.textContent = msg; t.className = 'show' + (bad ? ' bad' : '');
  toastMs = bad ? 6000 : 2800;
  if (!t.dataset.wired) {
    t.dataset.wired = '1';
    t.addEventListener('pointerenter', () => clearTimeout(toastTimer));
    t.addEventListener('pointerleave', () => { if (t.className) { clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.className = ''; }, toastMs); } });
  }
  clearTimeout(toastTimer);
  if (!t.matches(':hover')) toastTimer = setTimeout(() => { t.className = ''; }, toastMs);
}
function status(msg) { $('st-msg').textContent = msg; }
function el(tag, props = {}, kids = []) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'text') e.textContent = v; else if (k === 'cls') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
  }
  for (const c of kids) if (c) e.append(c);
  return e;
}
const time = () => new Date().toLocaleTimeString(EN ? 'en-US' : 'ja-JP', { hour: '2-digit', minute: '2-digit', second: '2-digit' });

// ---------------------------------------------------------------- はじめの画面
async function showWelcome() {
  $('welcome').hidden = false; $('deck').hidden = true; $('tools').hidden = true; $('deckname').textContent = ''; $('notice').hidden = true; $('saveloc').hidden = true;
  $('top').classList.remove('has-deck');
  $('unsupported').hidden = SUPPORTED;
  $('w-open').disabled = !SUPPORTED;   // 「新規作成…」（チャットの AI に書いてもらう）はフォルダがなくても使える
  showExamples();
  showDrafts();
  const list = await recentList();
  // 続きを開く（backlog #204）：最近の項目がフォルダなら、最初の画面の上に 1 つのボタン。押した中で許可を求める（押さずには求めない）。断られたらこの画面のまま
  const cont = $('w-continue');
  if (cont) {
    const last = list[0];
    cont.innerHTML = '';
    cont.hidden = !(SUPPORTED && last && last.handle && last.handle.kind === 'directory');
    if (!cont.hidden) cont.append(el('button', { type: 'button', id: 'b-continue', text: T.continueFolder(last.name), onclick: async () => {
      try { if (!(await hasPermission(last.handle)) && !(await askPermission(last.handle))) { toast(T.noPermission, true); return; } }
      catch { toast(T.cannotOpen, true); return; }
      openFolder(last.handle);
    } }));
  }
  // 最近のファイル：なくても見出しは出す（「まだありません」）
  $('recent').hidden = false; $('recent-none').hidden = list.length > 0;
  // ファイルを選ぶ画面がない（Safari・iPad など）：保存はダウンロードになり、保存のたびに新しいファイルができる
  $('save-note').hidden = !!window.showSaveFilePicker;
  const ul = $('recent-list'); ul.innerHTML = '';
  for (const r of list) {
    const file = r.handle && r.handle.kind === 'file';
    ul.append(el('li', { 'data-kind': file ? 'file' : 'folder' }, [
      el('span', { cls: 'nm', text: r.name }),
      el('span', { cls: 'kind', text: file ? T.recentFile : T.recentFolder }),
      el('span', { cls: 'when', text: new Date(r.opened).toLocaleString(EN ? 'en-US' : 'ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) }),
      el('button', { type: 'button', text: T.reopen, onclick: async () => {
        // 1 ファイルは読む許可だけを求める（上書きの許可は「保存」のときに求める）
        const mode = file ? 'read' : 'readwrite';
        try { if (!(await hasPermission(r.handle, mode)) && !(await askPermission(r.handle, mode))) { toast(T.noPermission, true); return; } }
        catch { toast(file ? T.cannotOpenRecentFile : T.cannotOpen, true); return; }
        if (file) { if (!(await openPortable({ handle: r.handle })) && !$('welcome').hidden) showWelcome(); }
        else openFolder(r.handle);
      } }),
      el('button', { type: 'button', cls: 'ghost', text: '✕', title: T.forget, 'aria-label': T.forget, onclick: async () => { await recentRemove(r.id); showWelcome(); } }),
    ]));
  }
}
// はじめの画面の「保存していない変更」：ほかのタブが持っていない、このブラウザに残した変更（新しい順）。行ごとに「復元」「変更を捨てる」
let draftsWaiting = false;   // ほかのタブの印が外れるのを待っている（待ちは 1 つだけ）
async function showDrafts() {
  let list = [];
  try { await drafts.prune(); list = await drafts.free(); } catch { /* 使えない環境 */ }
  // 落ちたばかりのタブの変更は、その印が外れるまで「ほかのタブが持っている」に見える。外れたら一覧を出し直す
  if (!draftsWaiting) {
    let wait = null;
    try { wait = await drafts.released(); } catch { wait = null; }
    if (wait) { draftsWaiting = true; wait.done.then(() => { draftsWaiting = false; if (!$('welcome').hidden) showDrafts(); }); }
  }
  const ul = $('drafts-list');
  if (!ul || $('welcome').hidden) return;
  $('drafts').hidden = !list.length;
  $('drafts-title').textContent = T.drafts.title; $('drafts-lead').textContent = T.drafts.lead;
  ul.innerHTML = '';
  for (const m of list) {
    ul.append(el('li', { 'data-draft': m.id }, [
      el('span', { cls: 'nm', text: m.name }),
      el('span', { cls: 'when', text: T.drafts.rowMeta(draftWhen(m.updated), draftSize(m.bytes || 0)) }),
      el('button', { type: 'button', cls: 'draft-restore', text: T.drafts.restore, 'aria-label': `${T.drafts.restore}: ${m.name}`, onclick: () => restoreDraft(m) }),
      el('button', { type: 'button', cls: 'ghost draft-discard', text: T.drafts.discard, 'aria-label': `${T.drafts.discard}: ${m.name}`, onclick: async () => {
        const v = await ask({ title: T.drafts.discardTitle, kind: 'warn', body: [el('p', { text: T.drafts.discardBody(m.name) })], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'discard', label: T.drafts.discard, pri: true }] });
        if (v !== 'discard') return;
        try { await drafts.remove(m.id); toast(T.drafts.discarded); } catch (e) { toast(String(e.message || e), true); }
        showDrafts();
      } }),
    ]));
  }
}
// サンプルの教材（配信版の dist/examples/。tools/build-app.mjs が組んで一覧を RES.examples に入れる）：同じサイトから読む。file://（1 ファイル版）では出さない。
// 「再生」で大きく再生する窓（playExample）を開き、そこから「このサンプルを参考に作る」（新規作成に場面・見た目・パーツと構成を入れる。backlog #130）か
// 「コピーを開いて編集」（ほかのファイルと同じ道 openPortable：Worker で検査して取り出し、中身からコードを探す）
function showExamples() {
  const list = Array.isArray(RES.examples) ? RES.examples : [];
  const on = list.length > 0 && /^https?:$/.test(location.protocol);
  $('examples').hidden = !on;
  const root = $('examples-gallery'); root.innerHTML = '';
  if (!on) return;
  // 入口のカードと札（app/examples-gallery.js）。区分は組み立てが入れた RES.exampleSections（examples/index.json）
  const g = createExamplesGallery({ root, list, sections: Array.isArray(RES.exampleSections) ? RES.exampleSections : [], grouping: RES.exampleGrouping || {}, T, lang: EN ? 'en' : 'ja',
    coverHref: (f) => new URL('examples/' + encodeURIComponent(f), document.baseURI).href, partsHref: partsIndexHref(location), onView: (x) => playExample(x) });
  // パーツの一覧（/parts/）の「このパーツを使ったサンプル」：?samples-part=<タグ> で、そのパーツの絞り込みを開く（アドレスからは外す。from-sample と同じ）
  let part = null;
  try { part = new URLSearchParams(location.search).get('samples-part'); } catch { part = null; }
  if (part !== null) {
    try { const u = new URL(location.href); u.searchParams.delete('samples-part'); history.replaceState(history.state, '', u.href); } catch { /* 残っても開き直すだけ */ }
    if (/^m-[a-z0-9]+(?:-[a-z0-9]+)*$/.test(part)) { g.showPart(part); $('examples').scrollIntoView({ block: 'start' }); }
  }
}
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
// サンプルのファイルのバイト。大きさは読む前（Content-Length）と読みながら、開ける上限（LIMITS.fileBytes）と比べる（app/bounded-read.js）。
// 一覧の sha256（組み立てのときの値）と比べ、違えば使わない（このサイトが配ったサンプルそのものだけを、たずねずに再生の枠で動かす）
async function exampleBytes(x) {
  const end = wait.begin();
  try {
    const bytes = await fetchBounded(new URL('examples/' + encodeURIComponent(x.file), document.baseURI), { max: LIMITS.fileBytes, what: x.file });
    if (x.sha256 && crypto.subtle && hex(await crypto.subtle.digest('SHA-256', bytes)) !== x.sha256) throw new Error(T.exampleChanged);
    return bytes;
  } catch (e) { toast(T.exampleFailed + ': ' + (e.message || e), true); return null; }
  finally { end(); }
}
// 大きく再生する窓：ファイルそのもの（自分のプレーヤー）を sandbox の枠で再生する（プレビューと同じ決まり。origin を持たず、外へ繋がらない）。
// 下に頼み方の文と権利の表示。ボタンは「このサンプルを参考に作る」（主）・「コピーを開いて編集」（小さく）・「閉じる」
async function playExample(x) {
  const bytes = await exampleBytes(x);
  if (!bytes) return false;
  const s = x.sample || null;
  const frame = el('iframe', { id: 'sample-frame', title: x.title, sandbox: 'allow-scripts', allow: 'autoplay' });
  frame.srcdoc = previewDocument(new TextDecoder().decode(bytes));
  const info = s ? [
    el('p', { id: 'sample-request', cls: 'hint', ...(s.lang ? { lang: s.lang } : {}) }, [el('span', { cls: 'sample-label', text: T.exampleRequest }), ' ', s.request]),
    el('p', { id: 'sample-rights', cls: 'hint', text: T.exampleRights(s.rights.license, s.rights.attribution) }),
  ] : [];
  // 「このサンプルを参考に作る」の下（ボタンの列の下）の 1 行：何を引き継ぎ、何を新しく作るか（ボタンの aria-describedby）。窓を閉じたら外す
  const likeNote = s ? el('p', { id: 'sample-like-note', cls: 'hint sample-like-note', text: T.exampleLikeNote }) : null;
  const asked = ask({ title: x.title, kind: 'sample', body: [el('div', { cls: 'sample-stage' }, [frame]), ...info],
    buttons: [{ id: 'copy', label: T.exampleCopy, cls: 'ghost small' }, { id: 'cancel', label: T.close }, ...(s ? [{ id: 'like', label: T.exampleLike, pri: true, describedby: 'sample-like-note' }] : [])] });
  if (likeNote) $('dlg-buttons').after(likeNote);
  const v = await asked;
  if (likeNote) likeNote.remove();
  frame.remove();   // 閉じた窓の中でプレーヤーを動かし続けない（次の窓が本体を入れ替えるまで残っていた）
  if (v === 'copy') return openPortable({ bytes, name: x.file });
  if (v === 'like') { await llm.newWithAi({ sample: { name: x.name, title: x.title, ...s } }); return true; }
  return false;
}
// egatari.org のサンプルのページの「Studio でこのサンプルを参考に作る」：?from-sample=<名前>（examples.json の名前）で新規作成を、サンプルのカードの
// 「このサンプルを参考に作る」と同じ形で開く。一覧（RES.examples）はこの版のアプリに組み込んであるので、サイトの根でも凍結した写し（/vX.Y.Z/）でも、
// 1 ファイル版でも、その版のサンプルで開く（何も読みに行かない）。一覧にない名前は、ふつうの新規作成を開いて 1 行で知らせる。空の名前はふつうの新規作成
async function openFromSampleParam() {
  let name = null;
  try { name = new URLSearchParams(location.search).get('from-sample'); } catch { return; }
  if (name === null) return;
  try { const u = new URL(location.href); u.searchParams.delete('from-sample'); history.replaceState(history.state, '', u.href); } catch { /* 残っても開き直すだけ */ }
  const x = (Array.isArray(RES.examples) ? RES.examples : []).find((e) => e.name === name && e.sample);
  if (!x) { await llm.newWithAi(name.trim() ? { notice: T.exampleUnknown(name.length > 80 ? name.slice(0, 80) + '…' : name) } : {}); return; }
  await llm.newWithAi({ sample: { name: x.name, title: x.title, ...x.sample } });
}
async function pickFolder() {
  try { return await window.showDirectoryPicker({ id: 'motion-deck', mode: 'readwrite' }); }
  catch (e) { if (e && e.name !== 'AbortError') toast(String(e.message || e), true); return null; }
}

// ---------------------------------------------------------------- フォルダを開く
async function openFolder(handle) {
  if (!handle || handle.kind !== 'directory') { toast(T.dropFolder, true); return false; }
  if (!(await hasPermission(handle)) && !(await askPermission(handle))) { toast(T.noPermission, true); return false; }
  if (!(await leavePortable())) return false;
  stopPoll();
  // 別のフォルダ：プレビューは読み込み直さずに入れ替える（前のデッキの未保存の入力は待たない）
  const ws = folderWorkspace(handle);
  resetDeck(ws, null);
  const listing = await ws.list();
  engine.setListing(listing);
  S.deckFile = engine.deckFile();
  if (!S.deckFile) { toast(T.noDeck, true); S.ws = null; return false; }
  S.sig = signature(listing);
  recentAdd(handle);
  S.earlier = await folderEarlier(ws);
  if (S.ws !== ws) return false;
  showDeck(handle.name + ' / ' + S.deckFile, handle.name);
  // 原稿のフォルダの部品やスクリプト（そのデッキのコード）があれば、プレビューで動かす前に知らせて確かめる（§6）。
  // 確かめは組んだ文書から決めるので、組み立て（rebuild）の中で聞く。取り消したらはじめの画面に戻る
  await rebuild('open');
  if (S.ws === ws && S.codeOk === false) { S.ws = null; showWelcome(); return false; }
  startPoll();
  return true;
}
// 作業場所を替える（プレビューの状態は捨てる）
function resetDeck(ws, portable) {
  autoSeq++; clearTimeout(autoTimer); showBadge(0, 0, 0);
  if (keeper) stopKeeper(false);
  stopNoteKeeper();
  S.ws = ws; S.portable = portable; S.base = null; S.preview = null; S.error = null; S.sig = ''; S.pos = null; S.fresh = true; S.ranges = new Set(); S.yanked = []; S.yankedDone = null; S.legacyParts = null; S.castFindings = []; S.motionLoopParts = []; S.themePinned = []; S.themeDone = null; S.codeOk = null; S.allowed = false; S.codeAsking = null; S.earlier = null; S.gen = (S.gen || 0) + 1;
  closePresenter();
  slidesPanel.reset();
  // 元に戻す・やり直し（handoff #86）：開いている間の履歴は、別の文書・フォルダを開いたら消す。1 ファイルは開いたときの中身を「最後に保存した状態」にする
  hist.clear();
  if (portable) portable.savedFiles = ws.refs ? ws.refs() : null;
  if (find) find.close();
  if (book) book.reset();
  engine.setWorkspace(ws);
  rec.reset();
  audio.reset();
  ui.reset();
  if ($('attach-panel')) closePanel();
  // 前のデッキのプレビューを消す（次のデッキのコードは、確かめてから読み込む）
  blankPreview();
  // 1 ファイル：開いた直後の中身を基準にして、保存していない変更を残し始める（作業フォルダはその場で書くので残さない）
  if (portable) { startKeeper(ws, portable); startNoteKeeper(ws, portable); }
}
// プレビューを空にする：iframe を新しいもの（何も読み込まない）に取り替える。srcdoc を変えるだけでは、新しい文書が読み込まれるまで
// 前のデッキが見え、そのコードも動き続ける。取り替えれば前の文書はすぐに消え、確かめの窓の後ろには何も出ない
function blankPreview() {
  const f = $('preview'), g = document.createElement('iframe');
  for (const a of f.attributes) if (a.name !== 'srcdoc' && a.name !== 'src') g.setAttribute(a.name, a.value);
  g.addEventListener('load', onPreviewLoad);
  f.replaceWith(g);
}
function focusPreview() { try { $('preview').focus(); } catch { /* 無視 */ } }
// 読み込み終わったプレビューに focus を移す（キーがデッキに届くように）。ただし道具の列の一覧（開く・保存・書き出す ▾）にある focus は
// 奪わない：読み込みが終わるのは一覧を開いた後のことがあり（大きなデッキ・遅い端末）、奪うと ↑↓・Esc がデッキへ行き、一覧が開いたまま残る。
// 音声の板・録音モードの focus も奪わない（音声を書くと組み直して読み込み直す。録音モードを閉じて板の「● 録音」に戻した focus が飛ばないように）。
// 字を打つ欄（ファイルの情報…・台本・検索など）と、開いている窓の中の focus も奪わない：直すたびに組み直して読み込み直すので、
// 打っている途中で focus がプレビューへ移り、続きの字がデッキへ行っていた（handoff #112 の CI で見つけた。11/25 の「ファイルの情報…」で打った字が消えた揺れも同じ）
const keepsFocus = (a) => !!a && !!a.closest && (!!a.closest('.menu, #dev-audio, #rec-mode, dialog[open]')
  || a.isContentEditable || (a.tagName === 'TEXTAREA') || (a.tagName === 'SELECT')
  || (a.tagName === 'INPUT' && !/^(button|submit|reset|checkbox|radio|file|image|range|color)$/i.test(a.type)));
function onPreviewLoad(e) {
  if (e.target.hasAttribute('srcdoc')) { S.frameLoaded = S.loads; sendPreviewAudio(e.target, S.baseAudio, S.loads); scheduleAutoCheck(); if (book) book.view(); }   // 何回目の読み込みまで表示し終えたか（空の iframe の load は数えない）
  sendSoundSilence(rec.isOpen());
  if (keepsFocus(document.activeElement)) return;
  focusPreview();
}
// プレビューの音声（backlog #49）：組み立てが置いた印（refs：[{src, rel, size}]、app/engine.js の previewAudio）の音声を作業場所から読み、
// 読み込み終わったプレビューに送る（中の仲立ち app/frame-shim.js がその文書の blob: にする。親の blob: は sandbox の枠から読めない）。
// 読んだバイトは印の大きさと時刻が同じ間は覚えておく（作業場所が替われば捨てる）。1 つは音声の板と同じ上限（AUDIO_LIMITS.fileBytes）、合わせて PREVIEW_AUDIO_MAX バイトまで
const PREVIEW_AUDIO_MAX = 512 * 1048576;
const PA = { ws: null, cache: new Map() };   // rel → {sig, bytes}
const AUDIO_MIME = { wav: 'audio/wav', mp3: 'audio/mpeg', m4a: 'audio/mp4', mp4: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', opus: 'audio/ogg', webm: 'audio/webm', flac: 'audio/flac' };
async function sendPreviewAudio(frame, refs, load) {
  const ws = S.ws;
  if (PA.ws !== ws) { PA.ws = ws; PA.cache.clear(); }
  if (!ws || !refs || !refs.length) return;
  const items = [], used = new Set();
  let total = 0;
  try {
    for (const x of refs) {
      const sig = x.src.slice(x.src.indexOf('.') + 1);
      if (x.size > AUDIO_LIMITS.fileBytes) { console.warn('[editor] preview audio: ' + x.rel + ' is over the audio file limit; not played'); continue; }
      total += x.size;
      if (total > PREVIEW_AUDIO_MAX) { console.warn('[editor] preview audio: over the limit; the rest is not played'); break; }
      let c = PA.cache.get(x.rel);
      if (!c || c.sig !== sig) {
        const bytes = await ws.readBytes(x.rel, { max: x.size });
        c = { sig, bytes };
        PA.cache.set(x.rel, c);
      }
      used.add(x.rel);
      const ext = (/\.([a-z0-9]+)$/i.exec(x.rel) || [])[1];
      items.push({ src: x.src, mime: AUDIO_MIME[(ext || '').toLowerCase()] || '', bytes: c.bytes.slice().buffer });
    }
  } catch (e) { console.warn('[editor] preview audio: could not read', e); return; }
  for (const rel of [...PA.cache.keys()]) if (!used.has(rel)) PA.cache.delete(rel);
  if (S.ws !== ws || S.loads !== load || !frame.contentWindow) return;   // 読む間に別の読み込みになった（その読み込みが送る）
  frame.contentWindow.postMessage({ type: 'app-audio', items }, '*');
}
function showDeck(label, title) {
  wait.pause();
  $('welcome').hidden = true; $('deck').hidden = false; $('tools').hidden = false;
  $('top').classList.add('has-deck');
  for (const e of document.querySelectorAll('.only-folder')) e.hidden = !!S.portable;
  for (const e of document.querySelectorAll('.only-portable')) e.hidden = !S.portable;
  // 「保存」：作業フォルダはその場で書くので押せない形で残す（押すとわけを出す）。見つけられるように隠さない
  $('b-save').setAttribute('aria-disabled', S.portable ? 'false' : 'true');
  $('b-save').title = S.portable ? '' : T.saveFolderAuto;
  S.label = label;
  updateName();
  document.title = title + ' — Egatari Studio';
  showNotice();
  closePanel();
  // スライド一覧：前に開いていたら（この画面の覚え。localStorage）開く。キーボードの位置はプレビューのまま
  if (slidesPanel.wantOpen() && !slidesPanel.isOpen()) slidesPanel.toggle(true, false);
}
let afterNameChange = null;   // 音声の板の A の 1 行（1 ファイルの未保存）を描き直す（音声の板を作った後に入れる）
function updateName() {
  const dirty = S.portable && S.ws && S.ws.dirty;
  $('deckname').textContent = (dirty ? '● ' : '') + (S.label || '');
  $('deckname').title = (S.label || '') + (dirty ? ' — ' + T.unsaved : '');
  // 保存していない変更：「ファイル ▾」のボタンに印（保存は一覧の中にある）
  $('b-filemenu').classList.toggle('dirty', !!dirty);
  updateSaveLoc();
  if (afterNameChange) afterNameChange();
}
// 今どこに保存されているか（#46）：作業フォルダ（その場で書く。保存のボタンはなく、配るときは書き出す）・1 ファイル（上書き / ダウンロード）・
// 保存していない変更・まだファイルにしていない（メモリの上だけ）
function updateSaveLoc() {
  const e = $('saveloc');
  if (!S.ws || $('deck').hidden) { e.hidden = true; return; }
  const P = S.portable;
  let text, tip, cls;
  // 下の帯の左に出す（道具の列は 1280 px で 1 行に収める）。説明は title に
  const where = P ? P.name : (S.ws.name || '');
  if (!P) { text = T.locFolder(where); tip = T.locFolderTip; cls = 'ok'; }
  else if ((P.sourceOnly || P.neverSaved) && !P.handle && !P.saved) { text = T.locNever; tip = S.draftKept ? T.locNeverTipKept : T.locNeverTip; cls = 'never'; }
  else if (S.ws.dirty) { text = T.locDirty; tip = S.draftKept ? T.locDirtyTipKept : T.locDirtyTip; cls = 'dirty'; }
  else if (P.handle) { text = T.locFile(where); tip = T.locFileTip; cls = 'ok'; }
  else { text = T.locFileDl(where); tip = T.locFileDlTip; cls = ''; }
  e.textContent = text; e.title = text + ' — ' + tip; e.className = 'saveloc ' + cls; e.hidden = false;
}
// 持ち運べる 1 ファイルの知らせ（その文書のコード・読むだけ）。プレビューの外（エディタの画面）に出す
function showNotice() {
  const P = S.portable, lines = [];
  themeItem();   // 段 A だけ・読むだけが替わったとき（組み直した後など）
  if (P && P.extended) lines.push(['notice-extended', T.extendedNotice]);
  if (P && P.mislabelled) lines.push(['notice-mislabel', T.codeMislabelled]);
  if (P && P.readOnly && !P.earlier) lines.push(['notice-readonly', T.readOnlyNotice(P.readOnly)]);
  else if (P && P.tierAOnly) lines.push(['notice-tier-a', T.tierAOnlyNotice(P.tierAOnly)]);
  if (P && !P.readOnly && P.speakerLines) lines.push(['notice-speaker-lines', T.speakerLinesNotice(P.speakerLines)]);
  if (P && !P.readOnly && P.sourceMatches === false) lines.push(['notice-mismatch', T.mismatchNotice]);
  if (P && P.sourceOnly && !P.handle) lines.push(['notice-source-only', T.sourceOnlyNotice]);
  const n = $('notice'); n.innerHTML = '';
  if (S.earlier) n.append(earlierNotice(S.earlier));
  for (const [id, text] of lines) n.append(el('p', { id, text }));
  // 作業フォルダから書き出した写し（index.exportedFrom、format spec §3.1）：ここで直してもフォルダに入らないと知らせ、作業フォルダに書き出すボタン（メニューと同じ名前）を出す。
  // 編集は断らない。写しの今の sourceSha256 が書き出したときの値と違えば、書き出しの後にこの写しで直した（hash で比べる。時刻は持たない）
  const xs = P ? exportedState(P.index, null, { sourceMatches: P.sourceMatches }) : null;   // 組んだ教材と原稿が食い違う写しは、印の値が同じでも直したもの
  if (xs) n.append(el('p', { id: 'notice-exported', cls: 'info', text: T.exportedNotice + (xs.copyEdited ? (EN ? ' ' : '') + T.exportedEdited : '') + ' ' },
    [el('button', { type: 'button', id: 'b-exported-unpack', text: T.exportFolder, onclick: () => exportFolder() })]));
  // 部品庫が取り下げた版（format spec §6）：知らせて、置き換え先の版で組み直すボタンを出す。黙って置き換えない
  const yk = yankedNow();
  if (yk.length) {
    const reps = [...new Set(yk.filter((y) => y.replacementAvailable).map((y) => y.replacement))];
    n.append(el('p', { id: 'notice-yanked', text: T.yankedNotice(yk.map((y) => `${y.tag} ${y.version}`).join(' · '), reps.join(' / ') || yk[0].replacement) + ' ' },
      reps.length === 1 && S.ws && !(S.portable && S.portable.readOnly) ? [el('button', { type: 'button', id: 'b-yanked-rebuild', cls: 'pri', text: T.yankedRebuild(reps[0]), onclick: () => rebuildYanked(reps[0]) })] : []));
  }
  if (S.yankedDone) n.append(el('p', { id: 'notice-yanked-done', text: S.yankedDone }));
  const ol = S.outline && S.ws ? outlineLeft(S.outline) : 0;
  if (ol > 0) {
    const b = outlineNext(S.outline);
    n.append(el('p', { id: 'notice-outline', text: T.outlineNotice(ol, S.outline.rows.length) + ' ' },
      [el('button', { type: 'button', id: 'b-outline-next', cls: 'pri', text: T.outlineNextBtn(b.size), onclick: () => llm.nextBatch() })]));
  }
  // 教材が記録した前の版の同梱のテーマ（themes.lock.json。kit/core/themes-lock.mjs）：その版で組んでいると知らせ、変わる色（前 → 今、色見本つき）と
  // 「テーマを更新」を出す。黙って新しい色にしない（部品庫の取り下げた版と同じ）
  for (const u of S.themePinned || []) {
    const rows = u.tokens.map((x) => el('li', {}, [el('code', { text: x.token }), document.createTextNode(' '), swatch(x.from), document.createTextNode(` ${x.from} → `), swatch(x.to), document.createTextNode(` ${x.to}`)]));
    n.append(el('div', { id: 'notice-theme-pinned', 'data-theme-name': u.name }, [
      el('p', { text: T.themePinnedNotice(u.name, u.from, u.to) + (u.tokens.length ? '' : ' ' + T.themeNoColorChange) }),
      rows.length ? el('ul', { cls: 'theme-changes' }, rows) : null,
      S.ws && !(S.portable && S.portable.readOnly) ? el('p', {}, [el('button', { type: 'button', id: 'b-theme-update', cls: 'pri', text: T.themeUpdate, onclick: () => updateThemes() })]) : null,
    ]));
  }
  if (S.themeDone) n.append(el('p', { id: 'notice-theme-done', text: S.themeDone }));
  // 見つからないテーマ（組み立ての知らせ）：テーマのフォルダを選ぶ・前に選んだものを読む許可を求める
  const missing = missingThemes(S.warn);
  if (missing.length && S.ws) n.append(el('p', { id: 'notice-theme', text: T.themeMissing(missing, TF.handle ? TF.state : 'none', TF.handle ? TF.handle.name : '') + ' ' }, themeButtons()));
  n.hidden = !n.childNodes.length;
}
// 話者の印（format 1.2 の speakers-v1）のなかったファイルの台本で、今は印として読む行の数（format spec 1.2 §8.2：保存の前に知らせる）
const speakerLinesIn = (text) => text.split(/\r?\n/).filter((l) => /^\s*(?:\[(?:\d+|concl)\]\s*)?(?:Facilitator|Peer)\s*[:：]/.test(l) || /^\s*@speaker(?=\s|$)/.test(l)).length;
// 取り下げた版を記録している部品庫の部品：プレビューの組み立てと、開いた 1 ファイルの索引で組んだ（記録の版で）もの。タグで重ねる
function yankedNow() {
  const m = new Map();
  for (const y of [...((S.portable && S.portable.yankedRecorded) || []), ...(S.yanked || [])]) m.set(y.tag, y);
  return [...m.values()];
}
// 「{版} で組み直す」：egatari.json の components をその版にし（利用者が押したときだけ）、開いた 1 ファイルなら記録（carry）の部品も新しい組み立てのものに替える。
// 同一性の hash が変わる部品は、知らせに書く（format spec §6：黙って置き換えない）
async function rebuildYanked(version) {
  const ws = S.ws, P = S.portable;
  const todo = yankedNow().filter((y) => y.replacement === version && y.replacementAvailable);
  if (!ws || !todo.length) return;
  try {
    const CFG = FORMAT.CONFIG_FILE;
    // 設定のファイルの components だけを変える（ほかの項目はバイトのまま。読めないファイルは上書きせずに断る。kit/core/config-file.mjs）
    const text = updateConfig(await ws.readText(CFG, { max: READ_LIMITS.json }), { components: configMerge(Object.fromEntries(todo.map((y) => [y.name, y.replacement]))) });
    if (await ws.exists(CFG)) await ws.backup(CFG, { max: READ_LIMITS.json });
    await ws.writeText(CFG, text);
    if (P) {
      const tags = new Set(todo.map((y) => y.tag));
      const carry = { ...P.index, components: (P.index.components || []).filter((c) => !tags.has(c.tag)) };
      const dry = await builder.exportIndex(ws, S.deckFile, { carry }, { timeout: buildTimeout() });
      const fresh = (dry.index.components || []).filter((c) => tags.has(c.tag));
      P.index = { ...P.index, components: [...carry.components, ...fresh] };
      P.yankedRecorded = (P.yankedRecorded || []).filter((y) => !tags.has(y.tag));
      const probs = registryProblems(P.index, dry.index, dry.registryEquivalent);
      if (P.tierAReg) { P.tierAOnly = probs.length ? T.roRegistry(probs.join('; ')) : null; P.tierAReg = !!probs.length; }
    }
    S.yanked = []; S.yankedDone = T.yankedDone(version, todo.filter((y) => y.sha256Changes).map((y) => y.tag), todo.filter((y) => !y.sha256Changes).map((y) => y.tag));
    await rebuild('components');
  } catch (e) { toast(T.yankedFailed(String((e && e.message) || e)), true); }
}
// 色見本（値は themes.lock.json の #RRGGBB だけ。CSP の下でも効くように style は CSSOM で）
function swatch(c) {
  const e = el('span', { cls: 'swatch', 'aria-hidden': 'true' });
  if (/^#[0-9A-Fa-f]{6}$/.test(c)) e.style.backgroundColor = c;
  return e;
}
// プレビューと書き出しの組み立てに渡すテーマの版（開いた 1 ファイルが記録した版。作業フォルダは egatari.json の themes を組み立てが読む）
const themeOpts = () => (S.portable && S.portable.themePins ? { themeVersions: S.portable.themePins } : {});
// 「テーマを更新」：egatari.json の themes を今の版にし（利用者が押したときだけ）、開いた 1 ファイルなら記録（carry）のテーマも新しい組み立てのものに替える。
// 変わる色は知らせに書いたもの（format spec §7.2：記録したテーマで組み直す。黙って替えない）
async function updateThemes() {
  const ws = S.ws, P = S.portable;
  const todo = (S.themePinned || []).slice();
  if (!ws || !todo.length) return;
  try {
    const CFG = FORMAT.CONFIG_FILE;
    // 設定のファイルの themes だけを変える（ほかの項目はバイトのまま。読めないファイルは上書きせずに断る。kit/core/config-file.mjs）
    const text = updateConfig(await ws.readText(CFG, { max: READ_LIMITS.json }), { themes: configMerge(Object.fromEntries(todo.map((u) => [u.name, u.to]))) });
    if (await ws.exists(CFG)) await ws.backup(CFG, { max: READ_LIMITS.json });
    await ws.writeText(CFG, text);
    if (P) {
      const names = new Set(todo.map((u) => u.name));
      const carry = { ...P.index, themes: (P.index.themes || []).filter((t) => !names.has(t.name)) };
      const dry = await builder.exportIndex(ws, S.deckFile, { carry, updateThemes: true }, { timeout: buildTimeout() });
      const fresh = (dry.index.themes || []).filter((t) => names.has(t.name));
      P.index = { ...P.index, themes: [...carry.themes, ...fresh] };
      P.themePins = dry.themeVersions && Object.keys(dry.themeVersions).length ? dry.themeVersions : null;
      const probs = registryProblems(P.index, dry.index, dry.registryEquivalent);
      if (P.tierAReg) { P.tierAOnly = probs.length ? T.roRegistry(probs.join('; ')) : null; P.tierAReg = !!probs.length; }
    }
    S.themePinned = []; S.themeDone = T.themeUpdateDone(todo.map((u) => `${u.name} ${u.from} → ${u.to}`).join('・'));
    await rebuild('theme');
  } catch (e) { toast(T.themeUpdateFailed(String((e && e.message) || e)), true); }
}
function signature(listing) {
  return [...listing.files].filter(([rel]) => rel !== 'comments.json').map(([rel, f]) => rel + ':' + f.m + ':' + f.s).sort().join('\n');
}

// ---------------------------------------------------------------- 組み立てとプレビュー
const enc = (o) => JSON.stringify(o).replace(/</g, '\\u003c');
// プレビューの文書：信頼する先頭部分（決まり（CSP）と仲立ちのスクリプト）の後ろに、組んだデッキをそのまま続ける（app/preview-doc.js。
// デッキの文書の中を探して決まりを入れることはしない）
// プレビューでは、知らせの部品（server/hints.js）も信頼する先頭部分に入れる（デッキの文書の中の </body> を探して入れない）
function withShim(html, cfg, extra = '') { return previewDocument(html, `${SHIM}(${enc(cfg)});${extra}`); }
// theme：組み立てが返したテーマの名前と寸法の宣言（品質チェックの本文の場所の限りと themeMetricsDrift。kit/core/theme-metrics.mjs）
function previewHtml(base) {
  // 旧形式のファイル：ファイルそのもの（自分のプレーヤー）を再生するだけ。この版の仲立ちの頼み（品質チェック・位置）は受けない
  // モードはいつも ?mode= で渡す（教材の deck-meta.offer.open より強い。Player P1：プレビューはメニューで選んだモードで見せる）
  const query = '?mode=' + (S.previewMode || 'talk');
  if (S.earlier && S.earlier.kind === 'file') return withShim(base, { load: S.loads, query });
  return withShim(base, { dev: true, load: S.loads, ...(S.theme ? { theme: S.theme } : {}), query }, '\n' + RES.hints);
}
// 表示する文書（信頼する先頭部分 + 組んだデッキのバイトそのもの）から、そのデッキのコードが動くかを決める（format spec §6）。
// 先頭部分（決まりと仲立ち）と組み立てが入れた実行系の部分（r.trusted）だけを除いて読む。先頭部分は読み込むたびに数（load）だけが変わり、
// 解析の状態は同じなので、ここで読むものと表示するものは同じ。原稿のフォルダの部品（組み立てが実行系の中に入れる）は組み立てが数える
// 読むのは Worker（app/build-worker.js の rendered。ここは先頭部分の文字列を渡す）
const reasonsPrefix = () => trustedPrefix(`${SHIM}(${enc({ dev: true, load: 0 })});\n${RES.hints}`);
// 組み直す（同時に 1 つだけ。途中で頼まれたら終わってからもう一度）。戻り値：失敗したら true
async function rebuild(reason) {
  if (S.earlier && S.earlier.kind === 'file') return false;   // 旧形式のファイルは組み直さない（ファイルそのものを再生する）
  if (S.building) { S.again = true; return S.building; }
  S.building = (async () => {
    let failed = false;
    do {
      S.again = false;
      const t0 = performance.now();
      $('viewer').classList.add('busy');
      // 組み立てが約 1 秒を超えたらロゴを描く（舞台は暗いので dark）
      const stopWait = slowWait($('loading'), { tone: 'dark' });
      try {
        const ws0 = S.ws, g0 = S.gen;
        const listing = await S.ws.list();
        engine.setListing(listing); S.sig = signature(listing);
        if (!S.portable) S.deckFile = engine.deckFile() || S.deckFile;
        // 組み立てと判定は Worker で（期限を過ぎれば止めて失敗にする）。理由は Worker が組んだ文書（表示するバイト）から決める
        let r;
        if (S.portable && S.portable.requiresMissing) {
          // 依存不足の既存ファイル：段 A の場所だけを書き換え、自分の再生器と残るパーツを保つ。
          const P = S.portable, slides = S.slides, theme = S.theme;
          const a = await tierA(P.original, S.ws.snapshot(), { fonts: engine.fonts });
          if (!a.ok) throw new Error(T.tierAOnlySave(P.tierAOnly) + ` [${a.code}] ${a.reason}`);
          r = { html: a.html, reasons: P.codeReasons, slides, stats: { warn: a.warnings || [], slides: slides.length }, theme };
        } else r = await builder.build(S.ws, listing, S.deckFile, { dev: true, previewAudio: true, ...themeOpts(), ...(book.wantInPreview() ? { book: true } : {}) }, reasonsPrefix(), { timeout: buildTimeout() });
        // コードの確かめ（codeConsent）は、この組み立ての文書（表示するバイト）から決める。確かめが済むまで S.base（プレビューと
        // 発表者ビューが読むもの）を替えない（確かめている間に別の読み込みが新しい文書を読み込まないように）
        const warn0 = await swallowFree(r.stats.warn, ws0);   // 飲み込まれたスライドの「スライドが見つからない」を除く（#96）
        const reasons = [...new Set([...r.reasons, ...jsFiles(listing)])];
        S.reasons = reasons;
        const allow = await codeConsent(reasons);
        if (S.ws !== ws0 || S.gen !== g0) continue;          // 確かめている間に別の作業場所になった（その組み立ては捨てる）
        S.lastBuildMs = Math.round(performance.now() - t0);
        S.builds++;
        const wasError = !!S.error;
        S.error = null; failed = false;
        S.slides = r.slides; S.warn = warn0; S.yanked = r.stats.yanked || []; S.legacyParts = r.stats.legacyParts || null; S.castFindings = r.stats.castFindings || []; S.motionLoopParts = r.stats.motionLoopParts || []; S.themePinned = r.stats.themePinned || []; S.theme = r.theme || null;
        if (S.portable) {
          // 読み取りの知らせと、音声が古い段階（§5.4。作り直さず、消さず、知らせるだけ）
          S.warn.push(...S.portable.warnings);
          // 前の保存（段 A）の知らせ：段階ごと消した口述原稿の音声を消した・行き先のない口述原稿など
          S.warn.push(...(S.portable.saveWarnings || []));
          updateName();
        }
        // 音声の更新が必要なステップ（フォルダも。音声の板の「音声を更新」で作り直すか録り直す）
        const stale = await staleSteps(S.ws).catch(() => []);
        if (S.ws !== ws0 || S.gen !== g0) continue;
        S.stale = stale;
        // 構成案（egatari.json の studio.outline。長い教材を 6 枚ずつ作る途中）：残りがあれば知らせに「次の 6 枚を頼む」
        try { S.outline = outlineOf(await S.ws.readText(FORMAT.CONFIG_FILE, { max: READ_LIMITS.json })); } catch { S.outline = null; }
        if (S.ws !== ws0 || S.gen !== g0) continue;
        // 旧形式の作業フォルダ：移し替え（npm run ids）が済めば、知らせを消して編集できるようにする
        if (S.earlier && S.earlier.kind === 'folder') {
          const e = await folderEarlier(S.ws);
          if (S.ws !== ws0 || S.gen !== g0) continue;
          S.earlier = e;
        }
        const changed = r.html !== S.base;
        S.base = r.html; S.baseAudio = r.previewAudio || [];
        S.ranges = new Set([...r.html.matchAll(/ data-src="(\d+-\d+)" data-src-h="[0-9a-f]{8}"/g)].map((m) => m[1]));
        S.preview = true;
        showError(null);
        showWarn();
        slidesPanel.refresh();
        $('st-info').textContent = `${T.slidesN(r.stats.slides)} · ${(r.html.length / 1048576).toFixed(1)} MB · ${S.lastBuildMs} ms`;
        if (reason !== 'poll' || changed || wasError) status(T.rebuilt(time(), reason));
        // プレビューも発表者ビューも、コードの確かめ（codeConsent）を通ったときだけ読み込む
        S.allowed = allow;
        if (allow && (changed || !S.loads || S.fresh)) refreshFrame();
        if (allow && changed && S.presWin && !S.presWin.closed) loadPresenter();
        // 本（E2〜E4）：本文を組み直す（待たない。本文のステップへのリンクは読み込んだプレビューで確かめる）
        book.refresh(listing);
      } catch (e) {
        failed = true;
        // 選んだカタログにない要素（kit/core/parts2.mjs）：画面の言葉で、何をどう直すかだけを出す（コマンドの build・check と同じ言葉）
        S.error = buildErrorText(e) || String((e && (e.stack || e.message)) || e);
        // 「パーツライブラリ 2 を使う」：作業フォルダで、egatari.json に "componentsCatalogue": "2" と書けば組めるときだけ（利用者が押したときだけ書く）
        S.errorFix = !S.portable && !!e && e.code === NOT_IN_CATALOGUE && fixableBy2(e.notInCatalogue);
        showError(S.error);
        status(T.buildFailedAt(time()));
        console.warn('[editor] build failed', e);
      } finally { stopWait(); $('viewer').classList.remove('busy'); }
    } while (S.again);
    S.building = null;
    return failed;
  })();
  return S.building;
}
// プレビューを新しい中身にする。入力中の欄はこのページ（編集の画面）にあるので、待たずに読み込み直してよい（同じ位置に戻す）
function refreshFrame() { loadFrame(); }
function loadFrame() {
  if (!S.preview || !S.base || !S.allowed) return;
  const f = $('preview');
  ui.frameLoading(!S.fresh);
  S.loads++; S.fresh = false;
  f.srcdoc = previewHtml(S.base);
}
$('preview').addEventListener('load', onPreviewLoad);
// 組み立ての失敗のうち、画面の言葉で出すもの（なければ null）
function buildErrorText(e) {
  if (e && e.code === NOT_IN_CATALOGUE && Array.isArray(e.notInCatalogue)) return e.notInCatalogue.map((a) => catalogueMessage(EN ? 'en' : 'ja', a)).join('\n');
  return null;
}
function showError(err) {
  $('errbox').hidden = !err;
  $('errtext').textContent = err || '';
  let b = $('err-fix');
  if (!b) {
    b = el('button', { type: 'button', id: 'err-fix', cls: 'pri', text: T.useCatalogue2, onclick: useCatalogue2 });
    $('errtext').after(b);
  }
  b.hidden = !(err && S.errorFix);
}
// 選んだカタログにない要素（kit/core/parts2.mjs）を、作業フォルダの egatari.json の componentsCatalogue を "2" にして組み直す
// （ほかの項目はバイトのまま。読めないファイルは上書きせずに断る。kit/core/config-file.mjs）。前のファイルは .cache/edits/ に控える
async function useCatalogue2() {
  const ws = S.ws;
  if (!ws || S.portable) return;
  try {
    const CFG = FORMAT.CONFIG_FILE;
    const text = updateConfig(await ws.readText(CFG, { max: READ_LIMITS.json }), { componentsCatalogue: '2' });
    if (await ws.exists(CFG)) await ws.backup(CFG, { max: READ_LIMITS.json });
    await ws.writeText(CFG, text);
    S.errorFix = false;
    await rebuild('components');
  } catch (e) { toast(T.useCatalogue2Failed(String((e && e.message) || e)), true); }
}
// 組み立ての警告（と保存の警告）の数を、道具の列の「品質チェック」の札に出す（一覧は品質チェックの板の先頭）
// 道具の列の「品質チェック」の札：ブラウザ版の品質チェックの数（エラーと警告）。エラーがあればエラーの色。組み立てと保存の警告（build。一覧は板の先頭）も
// 警告に数える（板の「エラー · 警告」と同じ数）。品質チェックは、プレビューを読み込み終えたたびに少し待ってから、組み立てが終わっているときだけかける（autoCheck）
function showBadge(errs, checkWarns, build = S.warn.length) {
  const b = $('b-check-badge'), warns = checkWarns + build, n = errs + warns;
  b.hidden = !n;
  b.textContent = n ? T.checkBadge(errs, warns) : '';
  b.classList.toggle('bad', errs > 0);
  S.badge = { errs, warns, checked: checkWarns };
}
const AUTO_CHECK_MS = 1000;
let autoTimer = 0, autoSeq = 0;
function scheduleAutoCheck() {
  clearTimeout(autoTimer);
  autoTimer = setTimeout(autoCheck, (window.__APP_TEST && window.__APP_TEST.autoCheckMs) || AUTO_CHECK_MS);
}
async function autoCheck() {
  if (!S.base || !S.allowed || !S.ws || (S.earlier && S.earlier.kind === 'file')) return;
  if (S.building || S.again || S.frameLoaded !== S.loads) { scheduleAutoCheck(); return; }   // 組み立て・読み込みの途中：終わってから
  const seq = ++autoSeq, ws = S.ws, load = S.loads;
  const results = await checkResults();
  if (seq !== autoSeq || S.ws !== ws || S.loads !== load || !results) return;   // 途中で次の読み込みになった（その読み込みがかけ直す）
  showBadge(results.filter((r) => r.sev === 'error').length, results.filter((r) => r.sev === 'warn').length);
  S.autoChecks = (S.autoChecks || 0) + 1;
}
function showWarn() {
  if (!$('panel').hidden && $('check-panel')) $('check-buildwarn')?.replaceWith(buildWarnBox());
  if (S.badge) showBadge(S.badge.errs, S.badge.checked || 0);   // 保存の警告が増えた：札の数も
  showNotice();
}
// 組み立ての警告の一覧（見つからないテーマの知らせには「テーマを読み込む…」。前に選んだフォルダがあれば「使う」）
function buildWarnBox() {
  if (!S.warn.length) return el('div', { id: 'check-buildwarn', hidden: '' });
  return el('details', { id: 'check-buildwarn', cls: 'buildwarn', open: '' }, [el('summary', { text: T.checkBuildWarn(S.warn.length) }),
    el('ul', {}, S.warn.map((w) => {
      // 中の名前は見せず、スライドが分かればその番号と見出し。押すとその枚へ（品質チェックの指摘と同じ）
      const v = warnView(w, S.slides, T), go = v.i === null ? null : () => { const f = $('preview').contentWindow; if (f) f.postMessage({ type: 'app-go', i: v.i, k: 0 }, '*'); };
      return el('li', go ? { cls: 'go', onclick: go } : {}, [v.text, ...(go ? [el('div', { cls: 'where', text: T.slideN(v.i + 1, (S.slides[v.i] || {}).heading || '') })] : []),
        ...(THEME_MISSING.test(w) ? [el('div', { cls: 'row theme-warn' }, themeButtons())] : [])]);
    }))]);
}

// ---------------------------------------------------------------- 利用者のテーマのフォルダ（app/theme-folder.js。読むだけ）
// TF.handle：選んだフォルダ（IndexedDB に残したもの）。TF.state：'granted'（組み立てに渡している）| 'prompt'（次に使うときに許可を求める）| 'denied'。TF.at：選んだ時刻
// TZ.themes：自分のテーマ（app/my-themes.js。中身ごと IndexedDB に残す。今は ZIP ファイルから読み込んだもの）。名前 → {files, at, source, from}。フォルダと同じ名前なら、新しいほうを使う
const TF = { handle: null, state: 'none', at: 0 };
const TZ = { themes: new Map() };
const THEME_MISSING = /^theme not found: "([^"]+)"/;
const missingThemes = (warn) => [...new Set((warn || []).map((w) => (THEME_MISSING.exec(w) || [])[1]).filter(Boolean))];
// 知らせのボタン：前に選んだフォルダがあって許可がまだなら「テーマのフォルダ「名前」を使う」。どの場合も「テーマを読み込む…」（読み込みの窓）
function themeButtons() {
  const load = el('button', { type: 'button', id: 'b-theme-load', cls: TF.handle && TF.state !== 'granted' && SUPPORTED ? '' : 'pri', text: T.themeLoad, onclick: () => loadThemeDialog() });
  if (SUPPORTED && TF.handle && TF.state !== 'granted') return [
    el('button', { type: 'button', id: 'b-theme-allow', cls: 'pri', text: T.themeUse(TF.handle.name), onclick: () => allowThemeFolder() }), ' ', load];
  return [load];
}
// 「テーマを読み込む」の窓：ZIP ファイルか、テーマのフォルダ（選べるブラウザだけ）。選ぶ画面は、この窓のボタンを押したその中で開く
// （iPad の <select> の選び直しからは、ファイルを選ぶ画面を開けないことがある）。ほかの窓（新規作成）の上にも重ねて出せるよう、#dlg とは別の窓
// → 読み込んだら true
function loadThemeDialog() {
  return new Promise((resolve) => {
    let picked = null;
    const d = el('dialog', { id: 'theme-load', cls: 'app-dlg', 'aria-labelledby': 'theme-load-title' });
    const btn = (id, label, fn, pri) => el('button', { type: 'button', id, cls: pri ? 'pri' : '', text: label, onclick: () => { picked = fn ? fn() : null; d.close(); } });
    d.append(el('h2', { id: 'theme-load-title', text: T.themeLoadTitle }), el('p', { text: T.themeLoadLead }),
      el('div', { cls: 'row' }, [btn('theme-load-cancel', T.themeLoadCancel),
        ...(SUPPORTED ? [btn('theme-load-folder', T.themeLoadFolder, () => chooseThemeFolder())] : []),
        btn('theme-load-zip', T.themeLoadZip, () => chooseThemeZip(), true)]));
    d.addEventListener('close', () => { d.remove(); resolve(picked ? picked.then((x) => !!x, () => false) : false); });
    document.body.append(d);
    d.showModal();
  });
}
// 組み立てに渡す作業場所：許可のあるテーマのフォルダと自分のテーマ（どちらもなければ null）
function userThemesWs() {
  const f = TF.handle && TF.state === 'granted' ? themeFolderWorkspace(TF.handle) : null;
  return TZ.themes.size ? mergedThemeWorkspace(f, TF.at, TZ.themes) : f;
}
// 組み立てに渡す（null で使わない）。開いているデッキがあれば組み直す
async function useThemeFolder(h, again = true) {
  const w = userThemesWs();
  engine.setThemeWorkspace(w); builder.setThemes(w);
  if (h) TF.state = 'granted'; else if (!TF.handle) TF.state = 'none';
  showThemeState();
  if (again && S.ws) await rebuild('themes');
}
// 今読み込んだ名前のうち、自分のテーマかテーマのフォルダにもうあったもの（置き換えた、と知らせる）
async function themeClash(names, { folder = true, mine = true } = {}) {
  let have = [];
  if (folder && TF.handle && TF.state === 'granted') { try { have = await themeNames(TF.handle); } catch { have = []; } }
  return names.filter((n) => have.includes(n) || (mine && TZ.themes.has(n)));
}
// ZIP ファイルからテーマを読み込む（どのブラウザでも）。中身はこのブラウザに残す（自分のテーマ。source: 'zip'）
async function chooseThemeZip() {
  let file;
  try { file = await ((window.__APP_TEST && window.__APP_TEST.themeZipPicker) || pickZipFile)(); } catch { file = null; }
  if (!file) return false;
  const zn = String(file.name || 'theme.zip');
  let themes;
  try { themes = await readThemeZip(await readFileBounded(file, { max: THEME_ZIP_LIMITS.zipBytes, what: zn }), zn); }
  catch (e) {
    const k = themeZipErrorKind(e);
    toast(k === 'too-large' ? T.themeZipTooLarge(zn) : k === 'no-theme' ? T.themeZipEmpty(zn) : k === 'refused' ? T.themeZipRefused(zn, e.entry, e.why) : T.themeZipBroken(zn), true);
    return false;
  }
  const at = Date.now(), names = [...themes.keys()];
  const clash = await themeClash(names);
  for (const [n, files] of themes) TZ.themes.set(n, (await putMyTheme(n, files, { source: 'zip', from: zn, at })) || { files, at, source: 'zip', from: zn });
  toast(T.themeZipLoaded(zn, names) + (clash.length ? ' ' + T.themeReplaced(clash) : ''));
  await useThemeFolder(null);
  return true;
}
// 自分のテーマを 1 つ削除する（確かめてから。読み込んだ ZIP ファイルには触れない）
async function deleteMyThemeUi(name, label) {
  const v = await ask({ title: T.themeDeleteTitle, body: [el('p', { id: 'theme-delete-msg', text: T.themeDeleteConfirm(label) })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'delete', label: T.themeDelete, pri: true }] });
  if (v !== 'delete') return false;
  await deleteMyTheme(name);
  TZ.themes.delete(name);
  toast(T.themeDeleted(label));
  await useThemeFolder(null);
  return true;
}
async function chooseThemeFolder() {
  if (!SUPPORTED) { toast(T.unsupported, true); return false; }
  let h;
  try { h = await ((window.__APP_TEST && window.__APP_TEST.themePicker) || ((o) => window.showDirectoryPicker(o)))({ id: 'egatari-themes', mode: 'read' }); }
  catch (e) { if (e && e.name !== 'AbortError') toast(String(e.message || e), true); return false; }
  if (!h || h.kind !== 'directory') return false;
  if ((await permissionOf(h)) !== 'granted' && !(await requestRead(h))) { toast(T.themeNoPermission, true); return false; }
  let names = [];
  try { names = await themeNames(h); } catch { /* 読めない */ }
  if (!names.length) { toast(T.themeEmpty(h.name), true); return false; }
  const clash = await themeClash(names, { folder: false });
  TF.handle = h; TF.state = 'granted'; TF.at = Date.now();
  await saveThemeFolder(h, TF.at);
  toast(T.themeChosen(h.name, names.length) + (clash.length ? ' ' + T.themeFolderOverSaved(clash) : ''));
  await useThemeFolder(h);
  return true;
}
// 前に選んだフォルダ：読む許可をもう一度求める（人の操作の中で）
async function allowThemeFolder() {
  if (!TF.handle) return chooseThemeFolder();
  if (!(await requestRead(TF.handle))) { TF.state = await permissionOf(TF.handle); toast(T.themeNoPermission, true); showNotice(); return false; }
  TF.state = 'granted';
  await useThemeFolder(TF.handle);
  return true;
}
async function forgetTheme() {
  await forgetThemeFolder();
  TF.handle = null; TF.state = 'none'; TF.at = 0;
  toast(T.themeForgot);
  await useThemeFolder(null);
}
function showThemeState() {
  const st = $('w-themes-state');
  if (st) st.textContent = [TF.handle ? T.themeFolderNow(TF.handle.name, TF.state === 'granted') : '', TZ.themes.size ? T.themeMineNames([...TZ.themes.keys()].sort()) : ''].filter(Boolean).join(' ');
  if (!$('welcome').hidden || !S.ws) return;
  showNotice();
}
// 「自分のテーマ」の窓（はじめの画面）：このブラウザに保存したテーマ（見せる名前ごとに「削除」）と、テーマのフォルダ（そのテーマ、「このフォルダを忘れる」）。
// 「テーマを読み込む…」で読み込みの窓
async function themeDialog() {
  const mineWs = TZ.themes.size ? mergedThemeWorkspace(null, 0, TZ.themes) : null;
  const mine = [];
  if (mineWs) for (const n of await themeNamesOf(mineWs)) mine.push({ name: n, label: await themeLabelOf(mineWs, n) });
  let folder = null;
  if (TF.handle && TF.state === 'granted') { try { const fw = themeFolderWorkspace(TF.handle); folder = []; for (const n of await themeNames(TF.handle)) folder.push(await themeLabelOf(fw, n)); } catch { folder = null; } }
  const row = (t) => el('li', { 'data-theme': t.name }, [el('span', { text: t.label + (t.label !== t.name ? ` (${t.name})` : '') }), ' ',
    el('button', { type: 'button', cls: 'ghost theme-delete', text: T.themeDelete, onclick: () => $('dlg').close('delete:' + t.name) })]);
  const v = await ask({ title: T.themeFolderTitle, body: [
    el('h3', { text: T.themeMineHead }),
    mine.length ? el('ul', { id: 'theme-mine', cls: 'my-themes' }, mine.map(row)) : el('p', { id: 'theme-mine', cls: 'hint', text: T.themeMineNone }),
    el('p', { cls: 'hint', text: T.themeMineKeep }),
    el('h3', { text: T.themeFolderHead }),
    el('p', { cls: 'hint', text: T.themeFolderLead }),
    el('p', { id: 'theme-now', cls: 'note', text: TF.handle ? T.themeFolderNow(TF.handle.name, TF.state === 'granted') : T.themeFolderNone }),
    folder ? el('p', { id: 'theme-names', cls: 'hint', text: T.themeFolderNames(folder) }) : null,
    el('p', { cls: 'hint', text: T.themeFolderKeep })],
  buttons: [...(TF.handle ? [{ id: 'forget', label: T.themeForget }] : []),
    ...(TF.handle && TF.state !== 'granted' ? [{ id: 'allow', label: T.themeUse(TF.handle.name) }] : []),
    { id: 'load', label: T.themeLoad },
    { id: 'close', label: T.close, pri: true }] });
  if (v.startsWith('delete:')) { const t = mine.find((x) => 'delete:' + x.name === v); if (t && await deleteMyThemeUi(t.name, t.label)) await themeDialog(); }
  else if (v === 'forget') await forgetTheme();
  else if (v === 'load') await loadThemeDialog();
  else if (v === 'allow') await allowThemeFolder();
}
// テーマの一覧（新規作成の ③ と「テーマを変更…」が同じものを使う）：同梱のテーマ（見せる名前）と、組み立てに渡す自分のテーマ（読む許可のあるテーマのフォルダと
// このブラウザに保存したテーマ。userThemesWs。theme.json の title・name、なければフォルダの名前。user: true）
async function themeOptions() {
  // 同梱のテーマは選べるもの（kit/core/themes-list.mjs の CHOOSABLE）だけを、和色の名前と小さな「向き」で（#129。business は新しくは選べない）
  const L = EN ? 'en' : 'ja';
  const out = choosableOf(RES.themes).map((t) => ({ value: t, label: themeLabel(t, L), note: themeNote(t, L) }));
  const w = userThemesWs();
  if (w) {
    let names = [];
    try { names = await themeNamesOf(w); } catch { names = []; }
    for (const n of names) if (!out.some((x) => x.value === n)) out.push({ value: n, label: await themeLabelOf(w, n), user: true });
  }
  return out;
}
// テーマを作る画面（新規作成 ③ の「オリジナル」。app/theme-workshop.js）。保存したテーマは自分のテーマ（source: 'builder'）に入れ、組み立てに渡す
function themeWorkshop({ onSaved }) {
  return createThemeWorkshop({ el, lang: EN ? 'en' : 'ja', toast, download, onSaved,
    bundled: (p) => (p in RES.text ? RES.text[p] : null),
    myThemeFiles: (name) => (TZ.themes.has(name) ? TZ.themes.get(name).files : null),
    save: async (name, files) => {
      const replaced = (await themeClash([name])).length > 0, at = Date.now();
      const rec = await putMyTheme(name, files, { source: 'builder', from: '', at });
      TZ.themes.set(name, rec || { files, at, source: 'builder', from: '' });
      await useThemeFolder(null);
      return { replaced, stored: !!rec };
    } });
}
// 起動時：前に選んだフォルダを IndexedDB から。許可が残っていれば（同じページの間など）すぐ使い、なければ次に使うときに求める
async function initThemeFolder() {
  const h = await loadThemeFolder();
  TF.handle = h;
  TF.state = h ? await permissionOf(h) : 'none';
  TF.at = h ? await loadThemeFolderAt() : 0;
  TZ.themes = await loadMyThemes();
  await useThemeFolder(TF.state === 'granted' ? h : null, false);
}

// ---------------------------------------------------------------- 外での変更（Claude Code など）を見張る
function startPoll() {
  stopPoll();
  S.poll = setInterval(async () => {
    if (!S.ws || S.portable || S.building) return;
    try {
      const listing = await S.ws.list();
      const sig = signature(listing);
      if (sig !== S.sig) { S.sig = sig; await rebuild('poll'); }
    } catch (e) { console.warn('[editor] poll failed', e); }
  }, POLL_MS);
}
function stopPoll() { clearInterval(S.poll); S.poll = 0; }

// ---------------------------------------------------------------- 元に戻す・やり直し（handoff #86。app/history.js）
// スライドの操作（app/slides-panel.js）・原稿と台本の確定（devapi の onWrite）・置換・最後に保存した状態に戻すを、開いている間記録する。保存しても消さない
const hist = createHistory({ onChange: () => syncHistoryButtons() });
function syncHistoryButtons() {
  const u = $('b-undo'), r = $('b-redo');
  if (!u || !r) return;
  u.disabled = !hist.canUndo(); r.disabled = !hist.canRedo();
}
const histAt = () => (S.pos && Number.isFinite(S.pos.i) ? S.pos.i : undefined);
let find = null;

// ---------------------------------------------------------------- 編集の画面（このページ）と、デッキの iframe とのやり取り
// 書き込みの口（devapi）を呼ぶのは編集の画面だけ。プレビューからの知らせ（edit-hint・deck-pos）は欄を開くだけで、書き込みにはならない
const api = createDevApi({
  // 原稿（HTML の編集）と台本の確定を履歴に。台本の保存の後の「この台本のすべてに」の読み方は、直前の台本の記録に足す（1 回で戻る）
  onWrite: (w) => hist.record({ label: w.kind === 'source' ? T.histSource : T.histNarr, kind: 'text', at: histAt(), merge: w.kind === 'readings',
    files: [{ rel: w.file, before: w.before, after: w.after, max: w.max }] }),
  get ws() { return S.ws; },
  generation: () => S.gen,
  beforeWrite: async (kind) => {
    if (earlierWhy()) return earlierWhy();
    if (!S.portable) return null;
    if (S.portable.readOnly) return T.readOnlyNoEdit;
    // 段 A の編集だけの文書（実行系の約束の版・部品庫の hash が違う。§6・§7.2）：スライドの原稿は直せない
    if (S.portable.tierAOnly && kind === 'source') return T.tierAOnlyNoSlides;
    return (await ensureRights()) ? null : T.rightsDeclined;
  },
  deckFile: () => S.deckFile,
  slideOrder: () => S.slides || [],   // {key, id, heading}：id のあるスライドの新しい節は「## 見出し {#id}」
  editable: (range) => S.ranges.has(range),
  afterWrite: async () => { const failed = await rebuild('save'); updateName(); return failed; },
  msg: T.api,
});
const ui = createEditorUI({
  frame: () => $('preview'),
  load: () => S.loads,   // 今は何回目の読み込みか（前の文書の ready を見分ける）
  api: (method, url, body) => (S.ws ? api(method, url, body) : { _status: 404 }),
  lang: EN ? 'en' : 'ja',
  drawerHost: $('deck'),
  modeHost: $('st-mode'),   // 今のモード（編集中・発表の道具）は下の帯の端に出す（舞台に重ねない）
  enabled: () => !!(S.ws && S.base && !$('deck').hidden),
  volatileComments: () => !!S.portable,
  beforeEdit: (kind) => beforeEditing(kind),
  reload: async () => { await rebuild('reload'); loadFrame(); },
  extra: { open: () => audio.isOpen(), editing: () => audio.isBusy() || rec.isOpen() },
  // Esc で閉じる窓（#48）：音声の板と横の板（品質チェック・警告・添付・使い方）。開いた順は ui.mark で
  panels: () => [{ name: 'audio', isOpen: () => audio.isOpen() && !audio.isBusy(), close: () => audio.toggle(false) },
    { name: 'rec', isOpen: () => rec.isOpen(), close: () => rec.close() },
    { name: 'panel', isOpen: () => !$('panel').hidden, close: () => closePanel() }],
  onPos: () => audio.onPos(),
  // 編集パネルの HTML の欄への画像のドロップ：「画像を挿入」の窓をそのファイルで開く（app/image-insert.js）
  imageDrop: { label: T.imgDropHere, open: (f) => openImage(f).catch((e) => toast(String(e.message || e), true)) },
  // 読み方の欄（#101）：入れた読みでその語だけを、端末の声（#89 と同じ readAloud）か、この PC の AI 音声で試す
  pronounce: {
    readAloud: (text, lang) => readAloud(text, lang, { terms: (RES.yomi && RES.yomi.terms) || [] }),
    ai: { available: (lang) => { try { return !!tts.info(lang).ok; } catch { return false; } }, say: (text, lang) => audio.tryVoice(text, lang) },
  },
  onRecord: () => { rec.open().then((on) => { if (on) ui.mark('rec', true); }); },
});
// 音声の板（app/audio-panel.js）：信頼する横の板の中。マイク・TTS はこのページだけで動き、プレビューからは何も受け取らない
const tts = createTtsClient({
  lang: EN ? 'en' : 'ja', test: () => window.__APP_TEST && window.__APP_TEST.tts,
  device: () => window.__APP_TEST && window.__APP_TEST.ttsDevice,   // 試験：作れる端末かの差し替え（app/tts-client.js の deviceLimit）
  helperUrl: () => (window.__APP_TEST && window.__APP_TEST.ttsHelper) || 'lab/tts-helper.html',
  // 初めて TTS の窓を開く前に：何を取得するか（大きさ）と、窓に渡すもの（読む文と声の名前だけ）を見せて確かめる
  confirm: async (label) => (await ask({ title: T.ttsTitle, body: [el('p', { id: 'tts-what', text: label }), el('p', { cls: 'hint', text: T.ttsPrivacy })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'ok', label: T.ttsGo, pri: true }] })) === 'ok',
});
// 教材の識別子（docId）：1 ファイルは索引、作業フォルダは設定のファイル（まだなければ null）。Colab の往復で別の教材の zip を取り違えないために使う
async function colabDocId() {
  if (S.portable) return typeof S.portable.index.docId === 'string' ? S.portable.index.docId : null;
  try { const c = JSON.parse((await S.ws.readText(FORMAT.CONFIG_FILE, { max: READ_LIMITS.json })) || 'null'); return c && typeof c.docId === 'string' ? c.docId : null; } catch { return null; }
}
// 台本を書き出した教材の題（別の教材の音声を取り込もうとしたときの断り書きに使う）
async function colabTitle() {
  if (S.portable) return S.portable.index.metadata?.title || S.portable.index.title || (S.base ? titleOf(S.base) : '') || null;
  try { const c = JSON.parse((await S.ws.readText(FORMAT.CONFIG_FILE, { max: READ_LIMITS.json })) || 'null'); if (c && c.metadata && typeof c.metadata.title === 'string' && c.metadata.title) return c.metadata.title; } catch { /* 題はなくてもよい */ }
  return S.base ? titleOf(S.base) || null : null;
}
const audio = createAudioPanel({
  ui, lang: EN ? 'en' : 'ja', tts, yomi: RES.yomi || null,
  loadMp3: () => loadLame({ test: () => window.__APP_TEST && window.__APP_TEST.mp3 }),
  ws: () => S.ws, generation: () => S.gen,
  deckLang: () => (S.base && /<html[^>]*\slang="([^"]*)"/.exec(S.base)?.[1]) || (EN ? 'en' : 'ja'),
  beforeOpen: () => beforeEditing('audio'),
  beforeTts: (keys) => leftoverGate('tts', keys),   // 雛形の仮の行（✎）のままの段階を、TTS の前に見せる
  // 音声の板の「● 録音 (r)」「録音モードを開く (r)」：そのステップで録音モードを開く（録り方は録音モードだけ。#82。ツールバーには置かない：1 行に収まらなくなる）
  recMode: { title: T.recTip, open: (opts) => rec.open(opts).then((on) => { if (on) ui.mark('rec', true); }) },
  beforeWrite: async () => {
    if (earlierWhy()) return earlierWhy();
    if (!S.portable) return null;
    if (S.portable.readOnly) return T.readOnlyNoEdit;
    return (await ensureRights()) ? null : T.rightsDeclined;   // 音声は段 A の場所（段 A の編集だけの文書でも直せる）
  },
  afterWrite: async () => { await rebuild('save'); updateName(); },
  // TTS が約 1 秒を超えたら（モデルの取得・合成）、隅にロゴを描く（画面は止めない）
  wait: () => slowWait($('wait-badge')),
  // 1 ファイルの「保存」（A のボタン）
  save: () => savePortable('save'),
  // クラウドで作る（Google Colab）：台本の文が Google の環境で処理されるので、このブラウザで初めて書き出す前に 1 度だけ確かめる
  colab: {
    t: T.colab, version: RES.version,
    docId: colabDocId, title: colabTitle,
    confirm: async (title, body, go, cancel) => (await ask({ title, body: [el('p', { id: 'colab-privacy', text: body })], buttons: [{ id: 'cancel', label: cancel || T.cancel }, { id: 'ok', label: go, pri: true }] })) === 'ok',
  },
});
afterNameChange = () => audio.dirtyChanged();
function sendSoundSilence(on) {
  const f = $('preview');
  if (f && f.contentWindow) f.contentWindow.postMessage({ type: 'app-silence-sounds', on: !!on }, '*');
}
// 録音モード（app/rec-mode.js）：キーボードだけで段階ごとに録る。信頼する編集の画面の中の幅広い板（プレビューは横に細くして、その段階の舞台を見せる）。
// 音声の板（audio）の peek / commit / revert を通すので、書き方（audio/manifest.json・権利の確認・前に戻す）は音声の板と同じ
const rec = createRecMode({
  ui, panel: audio, T: T.rec, host: $('deck'), top: $('top'),
  ws: () => S.ws, generation: () => S.gen,
  slideIndex: (key) => { const i = (S.slides || []).findIndex((x) => x.key === key); return i < 0 ? null : i; },
  enabled: () => !!(S.ws && S.base && !$('deck').hidden),
  beforeOpen: () => beforeEditing('audio'),
  silenceSounds: sendSoundSilence,
  // 1 つのテイクの上限（既定 600 秒）。試験だけ短くできる
  maxSeconds: () => (window.__APP_TEST && window.__APP_TEST.recMaxSeconds) || null,
});
// 添付の板（app/attachments-panel.js。§3.8）：横の板（#panel）に、作業場所の attachments/ と設定のファイルの役割・題。添付は開かない
const attach = createAttachPanel({
  lang: EN ? 'en' : 'ja', el, ask, toast, ws: () => S.ws, generation: () => S.gen,
  // 「ファイル ▾」の「教材の情報…」：題・ライセンス・作成者の下に、添付の板
  // 入力の途中（値を変えた・フォーカスがある）の情報の欄は作り直さず、その下の添付の板だけを替える（handoff #151）
  openPanel: (title, body) => {
    const keep = $('info-panel');
    if (keep && !$('panel').hidden && keep.__gen === S.gen && infoEditing(keep)) {
      infoRuns.kept++;
      $('panel-title').textContent = T.infoTitle;
      const b = $('panel-body');
      for (const n of [...b.childNodes]) if (n !== keep) n.remove();
      b.append(el('h3', { cls: 'info-h', text: title }), ...[].concat(body));
      return;
    }
    openPanel(T.infoTitle, [infoSection(), el('h3', { cls: 'info-h', text: title }), ...[].concat(body)]);
  },
  isOpen: () => !$('panel').hidden && !!$('attach-panel'),
  beforeWrite: async () => {
    if (earlierWhy()) return earlierWhy();
    if (!S.portable) return null;
    if (S.portable.readOnly) return T.readOnlyNoEdit;
    return (await ensureRights()) ? null : T.rightsDeclined;   // 添付は段 A の場所（段 A の編集だけの文書でも直せる）
  },
  afterWrite: async () => { await rebuild('save'); updateName(); },
});
let liveHost = null;
// 授業の部屋を付けて配る（app/live-panel.js。拡張 live）。「参加者用（再生のみ）…」の窓の「ライブ（質問・投票）を付ける」で、その窓の中に出す：横の板に、部屋・鍵・窓・活動。この画面はつながらない。教材に残すのは鍵のない設定だけ
const livePanel = createLivePanel({
  lang: EN ? 'en' : 'ja', el, toast, ws: () => S.ws, generation: () => S.gen,
  // 「参加者用（再生のみ）…」の窓の中に出す（liveHost）
  openPanel: (title, body) => { if (liveHost) liveHost.replaceChildren(...[].concat(body).filter(Boolean)); else openPanel(title, body); },
  isOpen: () => !!$('live-panel'), embedded: () => !!liveHost,
  portable: () => !!S.portable,
  beforeWrite: async () => {
    if (earlierWhy()) return earlierWhy();
    if (!S.portable) return null;
    if (S.portable.readOnly) return T.readOnlyNoEdit;
    return (await ensureRights()) ? null : T.rightsDeclined;
  },
  afterWrite: async () => { await rebuild('save'); updateName(); },
  currentStep: () => (S.pos && typeof S.pos.key === 'string' ? S.pos.key : null),
  // ライブの結果を取り込む：添付の板を開いて、そこで確かめて live-results/ に置く（「ライブの結果」の節に要約が出る）
  importResults: async (file) => { await attach.open(); await attach.importLive(file); },
  stepKeys: async () => {
    const keys = (S.slides || []).map((x) => x.key + ':0');
    try { for (const g of parseNarration(await S.ws.readText('narration.md', { max: READ_LIMITS.json }))) keys.push(`${g.slideKey}:${g.stepKey}`); } catch { /* 口述原稿なし */ }
    return [...new Set(keys)];
  },
  slides: () => (S.slides || []).map((x) => ({ key: x.key, heading: x.heading || '' })),
  exportLive: (live, opts) => exportPlayOnlyFile(live, opts),
  problemText: T.liveProblem,
});
// スライド一覧（app/slides-panel.js。backlog #79）：左の板。足す・複製・削除・並べ替えは原稿・口述原稿・音声の記録を書き、組み直す（段 B）
// 1 ファイルの段 A の保存はスライドの原稿の変更を断る（kit/core/tier-a.mjs の source-changed）ので、次の「保存」は組み直しになる
async function slideGuard() {
  if (!S.ws || !S.base) return T.sl.notReady;
  if (earlierWhy()) return earlierWhy();
  if (S.portable && S.portable.readOnly) return T.readOnlyNoEdit;
  if (S.portable && S.portable.tierAOnly) return T.tierAOnlyNoSlides;
  if (ui.busy() || audio.isBusy() || rec.isOpen()) return T.sl.editing;
  if (S.portable && !(await ensureRights())) return T.rightsDeclined;
  return null;
}
const slidesPanel = createSlidesPanel({
  T: T.sl, el, host: $('slides'),
  lang: (src) => { const m = /<html\b[^>]*\slang\s*=\s*["']?([A-Za-z-]+)/i.exec(src || ''); return m && !/^ja\b/i.test(m[1]) ? 'en' : 'ja'; },
  ws: () => S.ws, generation: () => S.gen, deckFile: () => S.deckFile,
  slides: () => S.slides || [], pos: () => S.pos,
  go: (i) => { const f = $('preview').contentWindow; if (f && S.allowed) f.postMessage({ type: 'app-go', i, k: 0 }, '*'); },
  goAfter: (i) => ui.goIndex(i, 0),
  // 縮図の文書：プレビューと同じ決まり（CSP）の先頭部分＋縮図の仲立ち＋組んだデッキ。デッキのコードを動かしてよいとき（S.allowed）だけ
  thumbsDoc: (cfg) => (S.allowed && S.base ? previewDocument(S.base, `${SHIM}(${enc({ strip: cfg })});`) : null),
  guard: slideGuard, building: () => S.building,
  rebuild: async () => { const failed = await rebuild('save'); updateName(); return failed; },
  check: () => quickCheck(), ask, toast, audio, stale: () => S.stale || [],
  aiInsert: (after) => llm.insertWithAi(after),
  history: hist,
  onToggle: (on, byUser) => { const b = $('b-slides'); b.setAttribute('aria-expanded', on ? 'true' : 'false'); if (!on && byUser) b.focus(); },
});
// テーマを変更…（スライド ▾。app/theme-switch.js）：スライド一覧と同じ流れ（apply）で原稿の data-theme と egatari.json の themes を書き、組み直す。
// 口述原稿・音声・秒数だけのファイル（組み直せない）と読むだけのファイルでは、押せない形で残し、わけを title と知らせに出す
const themeSwitchWhy = () => (earlierWhy() || (S.portable && S.portable.readOnly ? T.readOnlyNoEdit : S.portable && S.portable.tierAOnly ? T.themeSwitchNoRebuild : null));
const themeSwitch = createThemeSwitch({
  T, el, ask, lang: EN ? 'en' : 'ja', close: (id) => $('dlg').close(id), toast, apply: (fn) => slidesPanel.apply(fn), at: () => slideAt() || 0,
  ws: () => S.ws, deckFile: () => S.deckFile, portable: () => S.portable,
  themeOptions: () => themeOptions(), loadOtherTheme: () => loadThemeDialog(), userThemes: () => userThemesWs(),
  bundled: (p) => (p in RES.text ? RES.text[p] : null), why: themeSwitchWhy,
});
// 画像を挿入…（スライド ▾。app/image-insert.js）：スライドの操作と同じ流れ（apply）で対象のスライドの本文に <img src="data:…"> を書く
const imageInsert = createImageInsert({
  T, el, ask, toast, apply: (fn) => slidesPanel.apply(fn), at: () => slideAt(), pos: () => S.pos, guard: slideGuard,
  readDeck: () => (S.ws ? S.ws.readText(S.deckFile, { max: READ_LIMITS.source }) : null),
});
const openImage = once((f) => imageInsert.open(f));   // 「画像を挿入…」と HTML の欄へのドロップで同じ 2 度押しの止め
function themeItem() {
  const b = $('b-theme-switch'), w = themeSwitchWhy();
  b.setAttribute('aria-disabled', w ? 'true' : 'false');
  b.title = w || '';
}
// 検索と置換（app/find-panel.js。handoff #86）：スライドと台本をまたぐ 1 つの窓。置換はスライドの操作と同じ流れ（slidesPanel.apply）
find = createFindPanel({
  T: T.find, el, cancel: T.cancel, ws: () => S.ws, deckFile: () => S.deckFile, apply: (fn) => slidesPanel.apply(fn), ask, toast,
  at: () => slideAt() || 0, enabled: () => !!(S.ws && S.base && !$('deck').hidden),
  goSlide: (i) => ui.goIndex(i, 9999), goStep: (key, step) => ui.goStep(key, step),
});
// 最後に保存した状態に戻す…（ファイル ▾。Egatari ファイルだけ）：開いた・保存したときの中身（P.savedFiles）と今の中身の違うファイルを書き戻す。
// 履歴に 1 つ記録するので、元に戻すで戻せる。作業フォルダは編集のたびにファイルに書くので、この項目を出さない（index.html の only-portable）
async function revertToSaved() {
  const P = S.portable;
  if (!P || !P.savedFiles || !S.ws || !S.ws.refs) return;
  if (P.readOnly) { toast(P.earlier ? T.earlierNoSave : T.readOnlyNoSave, true); return; }
  const v = await ask({ title: T.revertTitle, kind: 'warn', body: [el('p', { id: 'revert-body', text: T.revertBody })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'revert', label: T.revertGo, pri: true }] });
  if (v !== 'revert' || S.portable !== P) return;
  let none = false;
  await slidesPanel.applyFiles(async (ws) => {
    const now = ws.refs(), saved = P.savedFiles, files = [];
    const keep = (rel) => !rel.startsWith('.cache/') && (!ws.isContent || ws.isContent(rel));
    for (const rel of new Set([...now.keys(), ...saved.keys()])) {
      if (!keep(rel)) continue;
      const a = now.get(rel) || null, b = saved.get(rel) || null;
      if (a && b && a.byteLength === b.byteLength && a.every((x, i) => x === b[i])) continue;
      files.push({ rel, before: a, after: b });
    }
    if (!files.length) { none = true; return null; }
    return { files, label: T.revertUndo, done: T.revertDone, at: histAt(), kind: 'revert' };
  });
  if (none) toast(T.revertNone);
}
// ⌘Z・⇧⌘Z（Windows・Linux は Ctrl+Z・Ctrl+Shift+Z・Ctrl+Y）：入力の欄の中は欄の元に戻すに任せる。プレビューの中のキーはこのページに届かない（ブラウザに任せる）。
// ⌘F・Ctrl+F：文書を開いていて、フォーカスが編集アプリの中（原稿の欄・台本・一覧など）のときだけ検索と置換の窓を開く。
// 欄の中のキーを欄が止める（原稿の欄の stopPropagation）前に受けるため、窓で捕まえる（capture）
const IS_MAC = /mac|iphone|ipad/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '');
const histStep = (dir) => { if (S.ws && !$('deck').hidden) slidesPanel.step(dir); };
// ⌘S・Ctrl+S（handoff #100 の 2）：ブラウザの「ページを保存」の代わりに、ファイル ▾ → 保存と同じ（入力の欄の中でも。欄の中の書きかけは、メニューから保存したときと同じく欄に残る）。
// 窓が開いている間・文書を開いていないときは何もしない（ページの保存も出さない）
// プレビューの中で押したときも同じ（app/frame-shim.js が知らせる）
function saveKey() { if (!S.ws || $('deck').hidden || $('dlg').open) return; $('b-save').click(); }
// プレビューの枠から頼まれたとき：保存せず、focus を編集アプリに戻して知らせる。枠が何度送っても、知らせは 2 秒に 1 回まで
let saveAskedAt = 0;
function saveKeyFromPreview() {
  if (!S.ws || $('deck').hidden || $('dlg').open || document.activeElement !== $('preview')) return;
  $('preview').blur();
  if (Date.now() - saveAskedAt < 2000) return;
  saveAskedAt = Date.now();
  toast(T.saveKeyAgain(IS_MAC ? '⌘S' : 'Ctrl+S'));
}
window.addEventListener('keydown', (e) => {
  const mod = IS_MAC ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey;
  if (!mod || e.altKey || e.defaultPrevented) return;
  const k = (e.key || '').toLowerCase(), t = e.target;
  if (k === 's' && !e.shiftKey) {
    e.preventDefault();
    if (!e.repeat) saveKey();
    return;
  }
  if (!S.ws || !S.base || $('deck').hidden || $('dlg').open) return;
  if (k === 'f' && !e.shiftKey) { if (find.open()) e.preventDefault(); return; }
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
  if (k === 'z') { e.preventDefault(); histStep(e.shiftKey ? 'redo' : 'undo'); }
  else if (k === 'y' && !IS_MAC && !e.shiftKey) { e.preventDefault(); histStep('redo'); }
}, true);
// 信頼する編集の板（#dev-side：編集モードの札・原稿の欄・コメント・口述原稿）は、プレビューの隣、横の板（#panel）の前に置く
new MutationObserver(() => { const d = $('dev-side'), p = $('panel'); if (d && d.nextSibling !== p) $('deck').insertBefore(d, p); }).observe($('deck'), { childList: true });
{ const d = $('dev-side'), p = $('panel'); if (d && d.nextSibling !== p) $('deck').insertBefore(d, p); }
window.addEventListener('message', (e) => {
  const m = e.data || {};
  const frame = $('preview').contentWindow;
  if (book && book.message(e)) return;   // 本の枠（app/book.js）
  if (e.source === frame) {
    ui.message(e);
    // デッキの p：開いていれば閉じる（kit/deck.js と同じ入り切り。発表者ビューから抜けられないとき、本体の窓に戻って p）
    if (m.type === 'app-layout-changed' && /^(slides|split|book)$/.test(String(m.layout))) { if (book.present() && m.layout !== (S.view || 'slides')) setView(m.layout, false); }
    else if (m.type === 'app-open-presenter') { if (S.presWin && !S.presWin.closed) closePresenter(); else openPresenter(); }
    // プレビューの中の ⌘S・Ctrl+S（app/frame-shim.js）：枠の知らせは文書のスクリプトでも送れるので、保存はしない（#189 の 2）。
    // 編集アプリの側に focus を戻して「もう一度押すと保存」と知らせるだけ。次の ⌘S・Ctrl+S はこのページの keydown（信頼する操作）で保存になる
    else if (m.type === 'app-save-key') saveKeyFromPreview();
    else if ((m.type === 'app-check-result' || m.type === 'app-steps-result' || m.type === 'app-readable-result' || m.type === 'app-shot-result') && S.checks.has(m.id)) {
      const w = S.checks.get(m.id);
      if (m.load === w.load && w.load === S.loads) {
        S.checks.delete(m.id);
        if (m.type === 'app-shot-result') w.res(m.results && typeof m.results === 'object' && !Array.isArray(m.results) ? m.results : {});
        else if (m.type === 'app-steps-result') w.res(m.results && typeof m.results === 'object' && !Array.isArray(m.results) ? m.results : {});
        else if (m.type === 'app-readable-result') w.res(m.results && typeof m.results === 'object' && !Array.isArray(m.results) ? m.results : null);
        else if (!Array.isArray(m.results)) w.res(null);   // 調べられなかった（「指摘なし」にしない。handoff #211）
        else { if (m.incomplete === true) m.results.incomplete = true; w.res(m.results); }
      }
    }
    else if (typeof m.type === 'string' && /^deck-/.test(m.type)) {
      // 読み込み直した直後の最初の位置（1 枚目）は、戻す位置に動くまで見ている位置にしない（server/editor-ui.js と同じ。スライド ▾ の対象・一覧の選択が 1 枚目に跳ばない）
      if (m.type === 'deck-pos' && !ui.restoring()) { S.pos = m; slidesPanel.onPos(); }
      if (S.presWin && !S.presWin.closed) S.presWin.postMessage({ type: 'app-pres-down', m }, '*');
    }
  } else if (S.presWin && e.source === S.presWin && m.type === 'app-pres-up' && m.m && typeof m.m.type === 'string' && /^deck-/.test(m.m.type)) {
    if (frame) frame.postMessage(m.m, '*');
  }
});

// ---------------------------------------------------------------- 発表者ビュー（アプリが開く窓の中に、sandbox の iframe で）
// 本体（プレビュー）との postMessage はアプリが中継する。発表者ビューの中の 2 つの画面は frame-shim.js が srcdoc で入れる
const PRES_DOC = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Presenter</title>
<style>html,body{margin:0;height:100%;background:#1b1b1b;overflow:hidden}iframe{border:0;width:100%;height:100%;display:block}</style></head>
<body><iframe id="pf" sandbox="allow-scripts allow-modals" title="presenter"></iframe><script>
var f=document.getElementById("pf");
function closeMe(){
  if(document.fullscreenElement){ if(document.exitFullscreen) document.exitFullscreen().catch(function(){}); return; }
  try{ if(opener&&!opener.closed) opener.focus(); }catch(e){}
  window.close();
}
function into(){ try{ f.focus(); f.contentWindow&&f.contentWindow.focus(); }catch(e){} }
f.addEventListener("load",function(){ into(); setTimeout(function(){ if(!document.hasFocus()&&f.contentWindow) f.contentWindow.postMessage({type:"app-pres-tap"},"*"); },300); });
addEventListener("focus",function(){ if(document.activeElement===f||document.activeElement===document.body) into(); });
addEventListener("keydown",function(e){
  if(e.target!==f&&!e.defaultPrevented&&!e.metaKey&&!e.ctrlKey&&!e.altKey&&(e.key==="Escape"||e.key==="p")){ if(e.key==="p"||!document.fullscreenElement) e.preventDefault(); closeMe(); }
});
addEventListener("message",function(e){
  if(e.source===f.contentWindow&&e.data&&e.data.type==="app-pres-close"){ closeMe(); return; }
  if(e.source===f.contentWindow){ if(opener&&!opener.closed) opener.postMessage({type:"app-pres-up",m:e.data},"*"); }
  else if(e.source===opener&&e.data&&e.data.type==="app-pres-down"){ f.contentWindow&&f.contentWindow.postMessage(e.data.m,"*"); }
});
</script></body></html>`;
function closePresenter() { if (S.presWin && !S.presWin.closed) S.presWin.close(); S.presWin = null; }
function openPresenter() {
  if (!S.base) return;
  if (!S.allowed) { toast(T.codeDeclined, true); return; }
  const w = window.open('', 'motion-presenter', 'width=1400,height=820');
  if (!w) { toast(T.popupBlocked, true); return; }
  S.presWin = w;
  w.document.open(); w.document.write(PRES_DOC); w.document.close();
  loadPresenter();
}
function loadPresenter() {
  if (!S.allowed) return;
  const w = S.presWin;
  const f = w && !w.closed && w.document.getElementById('pf');
  if (!f) return;
  w.document.title = (EN ? 'Presenter view — ' : '発表者ビュー — ') + (S.ws ? S.ws.name : '');
  S.presLoads = (S.presLoads || 0) + 1;
  f.srcdoc = withShim(S.base, { query: '?presenter=1', opener: true, html: S.base, shim: SHIM, prefix: trustedPrefix() });
}

// ---------------------------------------------------------------- メニューの項目で開いた窓・板のフォーカス（handoff #98）
// 道具の列の一覧で項目を選んだら（クリック・ダブルクリック・Enter。picks に 1 つ）、その項目の処理（開く前の await を含む。track）が開いた
// 窓（ask）・板（openPanel）の最初の欄（なければ最初のボタンなど）にフォーカスを置く。板は、選んだ項目が開いたときだけ（後の描き直しでは動かさない）。
// 開いた（開いている途中の）ものがあれば、一覧のボタンにフォーカスを返さない（2 度目の Enter で一覧が開き直り「新規作成…」が動きえた）。
// 何も開かなかった項目をキーボードで選んだときは、前のとおりボタンに返す（処理が終わってから）。
// ダブルクリックの 2 度目のクリック（detail ≥ 2）は、選んでから PICK_MS の間は捨てる（窓の本体・プレビューにフォーカスが移っていた）。
// プレビューの iframe の中のクリックは捨てられないので、その間に iframe へ移ったら欄に戻す。開いた直後の Enter（2 度押しの 2 度目）も捨てる（板の欄で保存しない）
const PICK_MS = 700, REPEAT_MS = 500;
const picks = new Set();          // 処理の終わっていない選び：{top, kb, t, live, work: [], opened}
let lastPick = null, lastOpened = null;   // lastOpened：{at, el}（フォーカスを置いた欄）
let lastBack = null;              // 何も開かなかった選びでフォーカスを返した一覧のボタン：{at, btn}
// 選んだ項目の処理の約束を、その選びに付ける（一覧のクリックの同じ流れの中で呼ばれたときだけ。once・guarded は自分で付ける）
function track(p) {
  for (const x of picks) if (x.live) x.work.push(p);
  return p;
}
const FIELD = 'input:not([type=hidden]):not([disabled]), select:not([disabled]), textarea:not([disabled])';
const FOCUSABLE = FIELD + ', button:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])';
const TEXT_FIELD = 'input[type=text], input[type=search], input:not([type])';
const visible = (x) => x.getClientRects().length > 0;
const selectAll = (f) => { if (f.closest('dialog') && f.matches(TEXT_FIELD)) { try { f.select(); } catch { /* 無視 */ } } };
// 最初の欄（fieldsOnly でなければ、なければ最初のボタンなど）へ。窓の中の字の欄は、初めの値を全部選ぶ（打てば置き換わる）
function focusFirst(box, { fieldsOnly = false } = {}) {
  const f = [...box.querySelectorAll(FIELD)].find(visible) || (fieldsOnly ? null : [...box.querySelectorAll(FOCUSABLE)].find(visible));
  if (!f) return null;
  f.focus();
  selectAll(f);
  return f;
}
// 窓・板が開いた（描いた後）：dialog は毎回（showModal の初めのフォーカスが本文の欄でなければ最初の欄へ。欄のない窓は showModal のまま）、
// 板は選んだ項目が開いたときだけ
function uiOpened(box, dialog) {
  const pending = [...picks].some((x) => !x.opened);
  let f = null;
  if (dialog) {
    const a = document.activeElement;
    if (a && box.contains(a) && a.matches(FIELD)) { f = a; selectAll(a); } else f = focusFirst(box, { fieldsOnly: true });
  } else if (pending) f = focusFirst(box);
  if (!pending) return;
  for (const x of picks) x.opened = true;
  lastOpened = { at: Date.now(), el: f || document.activeElement };
}
const inPick = () => !!lastPick && Date.now() - lastPick.t < PICK_MS;
// ダブルクリックの 2 度目（一覧が閉じた後、その下にあるもの・開いた窓の本体へのクリック）
for (const ev of ['mousedown', 'mouseup', 'click', 'dblclick']) {
  document.addEventListener(ev, (e) => { if (e.detail >= 2 && inPick()) { e.preventDefault(); e.stopPropagation(); } }, true);
}
// 2 度目の Enter：開いた直後の欄で保存・押さない（一覧が開き直らないのは、ボタンにフォーカスを返さないから）
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && lastOpened && Date.now() - lastOpened.at < REPEAT_MS && inPick()) { e.preventDefault(); e.stopPropagation(); }
}, true);
// 2 度目の Enter：何も開かなかった項目（知らせだけ。保存していない変更があるときの参加者用…・LMS 用…など）で一覧のボタンに戻った直後は、
// その Enter で一覧を開き直さない（3 度目で「新規作成…」が動きえた。handoff #98 の 2）
document.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.isComposing && lastBack && document.activeElement === lastBack.btn && Date.now() - lastBack.at < REPEAT_MS) { e.preventDefault(); e.stopPropagation(); }
}, true);
const backTo = (btn) => { btn.focus(); lastBack = { at: Date.now(), btn }; };
// 2 度目のクリックがプレビューの iframe に入った（親の文書では捨てられない）：開いた欄に戻す
window.addEventListener('blur', () => {
  if (!inPick()) return;
  setTimeout(() => {
    const a = document.activeElement, o = lastOpened;
    if (a && a.tagName === 'IFRAME' && o && o.at >= lastPick.t && o.el && o.el.isConnected && o.el !== a) o.el.focus();
  }, 0);
});

// ---------------------------------------------------------------- 横の板（検査・警告・使い方）
function openPanel(title, body) {
  $('panel').hidden = false; $('panel-title').textContent = title;
  ui.mark('panel', true);
  const b = $('panel-body'); b.innerHTML = ''; b.append(...[].concat(body));
  uiOpened(b, false);
}
function closePanel() { $('panel').hidden = true; }
$('panel-close').onclick = closePanel;

// 今の読み込み（S.loads）のプレビューに頼む。組み直し・読み込み直しの途中（置き換えの直後など）は、その読み込みが終わるのを待ってから送る。
// 読み込み中の iframe に送った頼みは前の文書に届いて消えるので、答えの来ないうちに読み込みが替わったら、新しい文書に送り直す
// （答えは頼んだ読み込みのものだけを受け取る。期限は全体で 20 秒）
const CHECK_MS = 20000;
let askSeq = 0;
const askCheck = (rec) => askFrame('app-check', {}, rec);
// 本文のステップへのリンクの行き先（format spec §9C.8 の 1）：今のプレビューの再生器で確かめる（kit/core/article.mjs の STEP_PROBE と同じ。
// app/frame-shim.js の resolveSteps）。プレビューが答えなければ断る（本のある教材を書き出さない）
async function askSteps(links) {
  if (!links.length) return {};
  const r = await askFrame('app-steps', { links });
  if (!r) throw Object.assign(new Error(T.book.noPlayer), { code: 'article-unsupported' });
  return r;
}
// パーツの読める中身（format spec §2.1、#216）：今のプレビューの再生器の DECK.readableParts()。答えがなければ断る（書き出しは写さずに知らせる）
async function askReadable() {
  const r = await askFrame('app-readable');
  if (!r) throw new Error('the preview player did not give the parts\' readable content');
  return r;
}
// rec：頼みの記録（{sends（送った回数）, answered}）。品質チェックの板（quickCheck）は S.lastQuickCheck に残し、試験が「今の読み込みに 1 回送って
// 答えが来た」（古い文書に送って待たなかった）ことを、かかった時間に頼らずに確かめる
async function askFrame(type, extra = {}, rec = { sends: 0, answered: false }) {
  const t0 = Date.now(), tick = () => new Promise((r) => setTimeout(r, 50));
  while (Date.now() - t0 < CHECK_MS) {
    if (S.building || !S.allowed || !S.loads || S.frameLoaded !== S.loads) { await tick(); continue; }
    const f = $('preview').contentWindow, load = S.loads, id = 'q' + Date.now() + '-' + load + '-' + (++askSeq);
    if (!f) { await tick(); continue; }
    const got = new Promise((res) => S.checks.set(id, { res, load }));
    f.postMessage({ type, id, wait: Math.max(0, CHECK_MS - 2000 - (Date.now() - t0)), ...extra }, '*');   // wait：答えを待つ残りの時間（品質チェックが使う）
    rec.sends++;
    for (;;) {
      const r = await Promise.race([got, tick().then(() => undefined)]);
      if (r !== undefined) { rec.answered = true; return r; }
      if (S.loads !== load || Date.now() - t0 >= CHECK_MS) break;   // 読み込みが替わった（新しい文書に送り直す）・期限
    }
    S.checks.delete(id);
  }
  return null;
}
// 品質チェックの結果を集める（板には出さない。「修正…」の修正依頼も使う）。プレビューが答えなければ null
async function checkResults(rec) {
  if (!$('preview').contentWindow || !S.base) return null;
  const results = await askCheck(rec);
  if (!results) return null;
  results.push(...(await llm.extraChecks()));   // 読みの指定（narration.md の元の文字列から。app/llm.js）
  // 雛形のまま（スライド一覧の雛形の字・仮の口述原稿「✎ 」。kit/core/template-text.mjs。kit/check.mjs と同じ）：作業場所の原稿から
  {
    const left = await leftovers();
    const title = (i) => (i === null || !S.slides[i] ? '' : S.slides[i].heading || '');
    for (const x of left.slides) results.push({ sev: 'warn', code: 'templateText', arg: x.texts.join('」「'), i: x.index, title: title(x.index) });
    for (const p of left.steps) { const i = (S.slides || []).findIndex((x) => x.key === p.slideKey); results.push({ sev: 'warn', code: 'narrPlaceholder', arg: p.stepKey, i: i < 0 ? null : i, title: title(i < 0 ? null : i) }); }
  }
  // 原稿の文字列だけで決まる指摘（id と鍵・1.0 の語彙にない書き方・語彙の外の色・{note:}・式らしい台本など。kit/core/check-source.mjs。kit/check.mjs と同じ code と値）
  {
    const title = (i) => (i === null || !S.slides[i] ? '' : S.slides[i].heading || '');
    // ローカルの画像も埋め込まれた後の文書で数える。パーツ自身の画像は外す
    // 1.x の形のパーツ（handoff #121 の 2）：組み立ての stats.legacyParts から。コマンド版と同じ（kit/core/legacy-parts.mjs）
    // 拡張 cast のキャラクター（handoff #142 の 1）：組み立ての stats.castFindings から。コマンド版と同じ（kit/core/cast.mjs）
    // 作業フォルダのパーツの止まらない繰り返しの動き（handoff #195）：組み立ての stats.motionLoopParts から。コマンド版と同じ（kit/core/motion-loop.mjs）
    for (const f of [...await sourceChecks(), ...imageSizeFindings(S.base), ...imageMetaFindings(S.base), ...legacyPartsFindings(S.legacyParts).map((f) => ({ ...f, i: null, step: null })), ...(S.castFindings || []).map((f) => ({ ...f, i: null, step: null })), ...(S.motionLoopParts || []).map((f) => ({ ...f, i: null, step: null }))]) results.push({ sev: f.sev, code: f.code, arg: f.a, step: f.step, i: f.i, title: title(f.i) });
  }
  // 音声が古い段階（§5.4）：この画面が作業場所から決めたもの（プレビューの答えではない）
  for (const k of S.stale || []) { const sk = k.slice(0, k.lastIndexOf(':')), i = (S.slides || []).findIndex((x) => x.key === sk); results.push({ sev: 'warn', code: 'audioStale', arg: k.slice(k.lastIndexOf(':') + 1), i: i < 0 ? null : i, title: i < 0 ? '' : S.slides[i].heading || '' }); }
  // 参照音声（AI 音声が声をまねる元の録音。voice.json がパスで指すもの）が作業フォルダの中にある：教材には入れない（format spec §5 の recipe。
  // kit/core/ref-voice.mjs。エクスポートはスライドが使えば断り、ほかは外す）。コマンドの品質チェック（kit/check.mjs の refVoice）は場所ごとに分けて言う
  if (S.ws && !S.portable) {
    try {
      const text = await S.ws.readText('voice.json', { max: READ_LIMITS.json });
      const vj = text ? JSON.parse(text) : null;
      const L = vj && typeof vj === 'object' ? await S.ws.list({ audio: true }) : null;
      const seen = new Set();
      for (const [k, v] of Object.entries(L ? vj : {})) {
        if (!/^(expert|novice)$/i.test(k) || typeof v !== 'string' || !(/[\\/]/.test(v) || /\.wav$/i.test(v)) || /^(~|\/|[A-Za-z]:)/.test(v)) continue;
        const rel = normPosix(v.replace(/\\/g, '/'));
        if (rel.startsWith('..') || seen.has(rel) || !L.files.has(rel) || excludedReason(rel)) continue;
        seen.add(rel);
        results.push({ sev: 'warn', code: 'refVoice', arg: rel, i: null, title: '' });
      }
    } catch { /* voice.json がない・読めない */ }
  }
  return results;
}
// 決まりの数え上げ（backlog #202、kit/core/check-rules.mjs）：品質チェックの結果を、コマンド版と同じ決まりの一覧に。コマンド版だけの決まりは skipped/notInEditor。
// 教材の性質（excused の理由）はコマンド版と同じく原稿と台本の文字列から（factsFromSource）
async function checkRules(results) {
  let deck = '', narr = '', files = null;
  if (S.ws) {
    try { deck = (await S.ws.readText(S.deckFile, { max: READ_LIMITS.source })) || ''; } catch { deck = ''; }
    try { narr = (await S.ws.readText('narration.md', { max: READ_LIMITS.narration })) || ''; } catch { narr = ''; }
    try { files = (await S.ws.list({ audio: true })).files; } catch { files = null; }
  }
  const has = (p) => !!files && [...files.keys ? files.keys() : files].some((f) => f === p || f.startsWith(p + '/'));
  const facts = factsFromSource({ deck, narration: narr, audio: has('audio/manifest.json') || has('voice.json'), attachments: has('attachments'), book: has('article.md') || has('article') });
  const mapped = results.map((r) => ({ sev: r.sev, code: EDITOR_ALIAS[r.code] || r.code }));
  for (const w of S.warn || []) { const code = Object.keys(BUILD_WARN).find((c) => c !== 'build' && BUILD_WARN[c].test(w)) || 'build'; mapped.push({ sev: 'warn', code }); }
  return accountRules({ results: mapped, facts, inEditor: true });
}
async function quickCheck() {
  if (!$('preview').contentWindow || !S.base) return;
  if (S.earlier && S.earlier.kind === 'file') { toast(T.earlierNoCheck, true); return; }
  openPanel(T.checkTitle, [el('p', { id: 'check-panel', text: T.checking }), buildWarnBox()]);
  const rec = S.lastQuickCheck = { sends: 0, answered: false };
  const results = await checkResults(rec);
  const f = $('preview').contentWindow;
  if (!results) { openPanel(T.checkTitle, [el('p', { id: 'check-panel', text: T.checkFailed }), buildWarnBox()]); return; }
  const errs = results.filter((r) => r.sev === 'error').length, warns = results.filter((r) => r.sev === 'warn').length + S.warn.length;
  showBadge(errs, warns - S.warn.length);
  // 修正依頼に入るもの（エラー・警告）があるときだけ「AI への修正依頼をコピー」を出す（情報だけなら直すものはない。kit/core/llm-fix.mjs も情報を載せない）
  const fixable = results.some((r) => r.sev === 'error' || r.sev === 'warn');
  const items = results.map((r) => el('div', { cls: 'res ' + r.sev, onclick: () => { if (r.i !== null) f.postMessage({ type: 'app-go', i: r.i, k: 0 }, '*'); } }, [
    el('span', { cls: 'sev', text: r.sev === 'error' ? T.sevError : r.sev === 'info' ? T.sevInfo : T.sevWarn }),
    el('span', { text: T.checkMsg(r.code, r.arg) }),
    // パーツライブラリ 1.x（handoff #121 の 2）：作業フォルダなら egatari.json を書き換えて組み直す（Egatari ファイルを開いているときは文だけ）
    ...(r.code === 'partsLibrary1' && S.ws && !S.portable ? [el('button', { type: 'button', id: 'b-parts2', cls: 'pri', text: T.useCatalogue2, onclick: (e) => { e.stopPropagation(); e.currentTarget.disabled = true; useCatalogue2(); } })] : []),
    el('div', { cls: 'where', text: r.i === null ? T.wholeDeck : T.slideN(r.i + 1, r.title) }),
  ]));
  const rules = S.lastRules = await checkRules(results);
  const lookBox = el('section', { id: 'look-change', cls: 'look-change' });
  openPanel(T.checkTitle, [
    el('div', { id: 'check-panel', cls: 'sum', text: T.checkSummary(errs, warns) }),
    buildWarnBox(),
    el('p', { cls: 'hint', text: T.checkNote(llm.texts.fix, fixable) }),
    el('p', { id: 'check-rules', cls: 'hint', text: results.incomplete ? T.checkIncomplete : T.checkRules(rules.summary) }),
    // 修正…（チャットの AI に直してもらう。app/llm.js）：結果がなくても出す（① に直してほしいことを書ける）。道具の列は 1 行に収める決まりなので、ここに置く
    el('div', { cls: 'fixrow' }, [llm.reviseButton(), ...(fixable ? [llm.fixButton(results)] : [])]),
    copyButton(el('button', { type: 'button', id: 'b-copyshot', cls: 'fixreq', text: T.copyShot, 'aria-describedby': 'copyshot-hint', onclick: copyShot })),
    el('p', { id: 'copyshot-hint', cls: 'hint', text: T.copyShotHint }),
    ...items,
    lookBox,
  ]);
  lookChange(lookBox, f).catch((e) => { console.warn('[editor] cannot compare the look of the slides', e); lookBox.remove(); })
    .finally(() => { if (window.__APP_TEST) window.__APP_TEST.lookRuns = (window.__APP_TEST.lookRuns || 0) + 1; });
}
// ---------------------------------------------------------------- 保存で見え方が変わるスライド（handoff #100 の 7。app/look-change.js）
// 次の保存がスライドを組み直す（段 B）とき、開いたときのファイル（P.original）とプレビュー（このエディタの組み直し）で、各スライドの
// 最後のステップの画像を比べ、違うスライドを品質チェックの板の終わりに出す（保存は止めない）。編集したスライドは数えない。スライドの外
// （<head>・テーマなど）を直したとき・まだ保存していない文書・旧形式・依存不足（プレビューが元のファイル）・コードを確かめていないときは比べない。
// 板の後ろで少しずつ。組み直し（S.loads）・別の文書（S.gen）・板が閉じたら止める。古いプレーヤーで写せなければ何も出さない
let lookSeq = 0;
async function lookChange(box, frame) {
  const P = S.portable, ws = S.ws, gen = S.gen, load = S.loads, seq = ++lookSeq;
  if (window.__APP_TEST) window.__APP_TEST.lastLookChange = null;
  if (!P || !ws || !S.allowed || P.readOnly || P.earlier || P.requiresMissing || typeof P.original !== 'string' || ((P.sourceOnly || P.neverSaved) && !P.handle && !P.saved)) { box.remove(); return; }
  const live = () => seq === lookSeq && S.portable === P && S.ws === ws && S.gen === gen && S.loads === load && box.isConnected && $('preview').contentWindow === frame;
  const a = await tierA(P.original, ws.snapshot(), { fonts: engine.fonts });
  if (!live() || a.ok) { box.remove(); return; }
  const entry = P.index && P.index.entry;
  const oldBytes = entry ? (await readPortable(P.original)).files[entry] : null;
  const now = await ws.readText(S.deckFile, { max: READ_LIMITS.source });
  if (!live() || !oldBytes || !now) { box.remove(); return; }
  const oldSrc = new TextDecoder().decode(oldBytes);
  const ch = sourceChanges(oldSrc, now);
  if (ch.outside) { box.remove(); return; }
  const oldIndex = new Map(analyzeSlideIds(oldSrc).slides.map((x) => [x.key, x.index]));
  const todo = (S.slides || []).map((x, i) => ({ i, key: x.key, heading: x.heading || '', o: oldIndex.get(x.key) })).filter((x) => x.o !== undefined && !ch.edited.has(x.key));
  if (!todo.length) { box.remove(); return; }
  const list = todo.slice(0, LOOK_MAX);
  const status1 = el('p', { id: 'look-status', cls: 'hint', text: T.lookChecking });
  box.replaceChildren(status1);
  const old = oldShooter({ html: withShim(P.original, { dev: true, load: -1, query: '?mode=' + (S.previewMode || 'talk') }) });
  const found = [], trace = [];
  try {
    for (const x of list) {
      if (!live()) return;
      const [b, n] = [await old.shot(x.o), await askFrame('app-shot', { i: x.i })];
      if (!live()) return;
      // 古いプレーヤーで写せない（slideShot に要るものがない）：比べずに何も出さない
      if (!b) { if (x === list[0]) { box.remove(); return; } continue; }
      if (!n || !(n.png instanceof Blob) || b.key !== x.key || n.key !== x.key) { trace.push([x.key, 'skip', b.key, n && n.key]); continue; }
      const r = await pngDiff(b.png, n.png), d = r.differs;
      trace.push([x.key, d, r.n]);
      if (d) found.push(x);
    }
  } finally { old.close(); }
  if (!live()) return;
  if (window.__APP_TEST) window.__APP_TEST.lastLookChange = { compared: list.length, of: todo.length, slides: found.map((x) => x.key), trace };
  if (!found.length) { box.remove(); return; }
  box.replaceChildren(
    el('h3', { id: 'look-title', text: T.lookTitle }),
    el('p', { cls: 'hint', text: T.lookLead }),
    ...(todo.length > list.length ? [el('p', { cls: 'hint', text: T.lookCapped(list.length, todo.length) })] : []),
    ...found.map((x) => el('div', { cls: 'res info look-slide', 'data-key': x.key, onclick: () => frame.postMessage({ type: 'app-go', i: x.i, k: 0 }, '*') }, [
      el('span', { cls: 'sev', text: T.sevInfo }),
      el('span', { text: T.lookItem }),
      el('div', { cls: 'where', text: T.slideN(x.i + 1, x.heading) }),
    ])));
}
// 品質チェックの「スライドの画像と確認の依頼をコピー」（backlog #227）：今のスライドを最後のステップにした画像（PNG。プレビューの中で描く、
// app/frame-shim.js の slideShot）と、図と結論の行を確かめてもらう依頼の文を、1 回でクリップボードに書く（image/png と text/plain の 1 つの
// ClipboardItem）。先生が自分のチャットの AI に貼り付ける。Studio からはどこにも送らない。
// クリップボードへの書き込みは押した操作の中で始める（Safari は値を Promise で渡す形だけを許す）。画像を書けないブラウザ（許可がない・
// 画像のクリップボードがない）では、画像を保存するボタンと依頼の文をコピーするボタンの窓にする
const shotLabel = (r) => {
  const i = r.i, s = (S.slides || [])[i];
  return { n: i + 1, title: s && s.heading ? s.heading : '', id: r.key || (s && s.key) || '', k: r.k + 1 };
};
const shotText = (r) => T.copyShotRequest(shotLabel(r));
const canCopyImage = () => typeof ClipboardItem === 'function' && !!navigator.clipboard && typeof navigator.clipboard.write === 'function'
  && (typeof ClipboardItem.supports !== 'function' || ClipboardItem.supports('image/png'));
function copyShot(e) {
  const btn = e && e.currentTarget;   // 写せたらボタン自体にも「✓ コピーしました」（app/copy-button.js。handoff #110）
  const i = S.pos && Number.isFinite(S.pos.i) ? S.pos.i : 0;
  const shot = askFrame('app-shot', { i }).then((r) => (r && r.png instanceof Blob ? r : null));
  let wrote = Promise.resolve(false);
  if (canCopyImage()) {
    try {
      const need = (f) => { const p = shot.then((r) => { if (!r) throw new Error('no image'); return f(r); }); p.catch(() => {}); return p; };   // 書けなくても捕まらない拒否にしない
      const item = new ClipboardItem({ 'image/png': need((r) => r.png), 'text/plain': need((r) => new Blob([shotText(r)], { type: 'text/plain' })) });
      wrote = navigator.clipboard.write([item]).then(() => true, () => false);
    } catch { wrote = Promise.resolve(false); }
  }
  return Promise.all([shot, wrote]).then(([r, ok]) => {
    if (!r) { toast(T.copyShotNoImage, true); return; }
    if (window.__APP_TEST) window.__APP_TEST.lastCopy = shotText(r);
    if (ok) { toast(T.copyShotDone(r.i + 1)); copied(btn); return; }
    return copyShotFallback(r);
  });
}
// 画像をクリップボードに書けなかったとき：画像を保存（ダウンロード）と依頼の文のコピーを、それぞれのボタンで（押した操作の中で書く）
async function copyShotFallback(r) {
  const text = shotText(r), L = shotLabel(r);
  const area = el('textarea', { id: 'copyshot-text', readonly: '', rows: '8', spellcheck: 'false', 'aria-label': T.copyShotTextLabel });
  area.value = text;
  const lead = el('p', { id: 'copyshot-lead', role: 'status', text: T.copyShotFailLead });
  const save = () => download(`${deckBase()}-${L.n}.png`, r.png, 'image/png');
  const copyText = async (e) => {
    const btn = e && e.currentTarget;
    try { await navigator.clipboard.writeText(text); lead.textContent = T.copyShotTextCopied; copied(btn); return; } catch { /* 下へ */ }
    try { area.focus(); area.select(); if (document.execCommand('copy')) { lead.textContent = T.copyShotTextCopied; copied(btn); return; } } catch { /* 下へ */ }
    lead.textContent = T.copyShotTextFailed;
  };
  await ask({ title: T.copyShotFailTitle, kind: 'paste', body: [
    lead,
    el('div', { cls: 'paste-guide' }, [
      el('button', { type: 'button', id: 'copyshot-save', text: T.copyShotSave, onclick: save }),
      copyButton(el('button', { type: 'button', id: 'copyshot-copy', cls: 'pri', text: T.copyShotCopyText, onclick: copyText })),
    ]),
    area,
  ], buttons: [{ id: 'cancel', label: T.close }] });
}
// 組み立ての警告から、閉じていない <script> に飲み込まれたスライドの節の「スライドが見つからない」を除く（#96。kit/check.mjs と同じ関数）。
// 警告の箱・数・決まりの数え上げ・AI への修正依頼（app/llm.js）がこの S.warn を読む。その節があるときだけ原稿を読む
async function swallowFree(warns, ws) {
  if (!ws || !warns.some((w) => /^narration: スライドが見つからない/.test(w))) return warns.slice();
  try { return withoutSwallowed(warns, scriptUnclosedFindings((await ws.readText(S.deckFile, { max: READ_LIMITS.source })) || '')); } catch { return warns.slice(); }
}
// 原稿の文字列だけで決まる品質チェックの指摘（kit/core/check-source.mjs）：作業場所の deck.html・narration.md・voice.json の lang から。読めなければなし
async function sourceChecks() {
  if (!S.ws) return [];
  let deck = null, narr = '', voiceLang;
  try { deck = await S.ws.readText(S.deckFile, { max: READ_LIMITS.source }); } catch { deck = null; }
  if (!deck) return [];
  try { narr = (await S.ws.readText('narration.md', { max: READ_LIMITS.narration })) || ''; } catch { narr = ''; }
  try { const v = await S.ws.readText('voice.json', { max: READ_LIMITS.json }); voiceLang = v ? JSON.parse(v)?.lang : undefined; } catch { voiceLang = undefined; }
  try { return sourceFindings({ deck, narration: narr, voiceLang }); } catch { return []; }
}
// ---------------------------------------------------------------- 雛形のまま（kit/core/template-text.mjs）：品質チェック・TTS の前・書き出しの前
// 作業場所の原稿（deck.html）と口述原稿から、スライド一覧の雛形の字と仮の口述原稿の行（「✎ 」）を探す。読めなければ何もないことにする
async function leftovers() {
  if (!S.ws) return { steps: [], slides: [] };
  let deck = null, narr = null;
  try { deck = await S.ws.readText(S.deckFile, { max: READ_LIMITS.source }); } catch { deck = null; }
  try { narr = await S.ws.readText('narration.md', { max: READ_LIMITS.narration }); } catch { narr = null; }
  try { return draftLeftovers(deck, narr); } catch { return { steps: [], slides: [] }; }
}
// 見せて、続けるかを聞く（kind：'tts' | 'export'。keys：TTS で作る段階の鍵（null ならすべて））。何もなければ聞かずに true
async function leftoverGate(kind, keys = null) {
  const L = await leftovers();
  const want = keys ? new Set(keys) : null;
  const steps = L.steps.filter((p) => !want || want.has(`${p.slideKey}:${p.stepKey}`));
  const slides = kind === 'export' ? L.slides : [];
  if (!steps.length && !slides.length) return true;
  const idx = (key) => (S.slides || []).findIndex((x) => x.key === key);
  const head = (i) => (i >= 0 && S.slides[i] ? S.slides[i].heading || '' : '');
  const lines = [
    ...slides.map((x) => T.leftSlide(x.index + 1, head(x.index), x.texts)),
    ...steps.map((p) => { const i = idx(p.slideKey); return T.leftStep(i + 1, head(i), p.stepKey, p.text); }),
  ];
  const MAX = 8;
  const v = await ask({ title: kind === 'tts' ? T.leftTitleTts : T.leftTitleExport, kind: 'warn', body: [
    el('p', { id: 'left-lead', text: kind === 'tts' ? T.leftLeadTts : T.leftLeadExport }),
    el('ul', { id: 'left-list' }, [...lines.slice(0, MAX).map((t) => el('li', { text: t })), ...(lines.length > MAX ? [el('li', { text: T.leftMore(lines.length - MAX) })] : [])]),
    el('p', { cls: 'hint', text: T.leftHint })],
  buttons: [{ id: 'cancel', label: T.cancel, pri: true }, { id: 'go', label: kind === 'tts' ? T.leftGoTts : T.leftGoExport }] });
  return v === 'go';
}
function showHelp() {
  const h = T.help;
  // 作業フォルダ・1 ファイル・再生専用・組み立てた HTML の違い（最初の画面から移した）
  const kinds = el('table', { id: 'help-kinds', cls: 'kinds' }, [['kindFolder', 'kindFolderText'], ['kindFile', 'kindFileText'], ['kindPlay', 'kindPlayText'], ['kindBuilt', 'kindBuiltText']]
    .map(([k, t]) => el('tr', {}, [el('th', { scope: 'row', text: T[k] }), el('td', { text: T[t] })])));
  openPanel(T.helpTitle, [
    el('p', { cls: 'guide-link' }, [el('a', { id: 'help-guide', href: GUIDE_URL, target: '_blank', rel: 'noopener', text: T.guideLink })]),
    el('button', { type: 'button', id: 'help-download-skill', text: T.downloadAiSkill, 'aria-describedby': 'help-download-skill-hint', onclick: downloadAiSkill }),
    el('p', { id: 'help-download-skill-hint', cls: 'hint', text: T.downloadAiSkillHint }),   // 新規作成… と同じ添え書き（Studio が新しくなったら入れ直す）
    el('h3', { text: T.kindsTitle }), kinds,
    ...h.map(([title, lines]) => [el('h3', { text: title }), el('ul', {}, lines.map((l) => { const li = el('li'); li.innerHTML = l; return li; }))]).flat(),
    el('p', { id: 'help-format', cls: 'muted', text: T.helpFormat(RES.specSnapshot) }),   // 従う仕様の版（vendor/egatari-spec/SOURCE.json の snapshot。ビルド時に読む）
    modelCacheSection({ el, EN, ask, toast }),   // ブラウザの TTS のモデル：使用量と「モデルを消す」（app/model-cache-ui.js）
    draftsSection(),                              // このブラウザに残した、保存していない変更：件数と「すべて捨てる」（#29）
    notesSection(),                               // このブラウザに残したコメント：件数と「すべて削除」（#100 の 1）
    licenseAskSection(),                          // 初めての保存のライセンスの確認を「今後は表示しない」にしたときだけ：また表示する（#112）
  ]);
}

// 使い方の板の節：初めての保存のライセンスの確認（askLicenseOnly）を「今後は表示しない」にしていれば、それを知らせて「また表示する」（handoff #112）
function licenseAskSection() {
  if (!licenseAskOff()) return null;
  const box = el('section', { id: 'license-ask-help', cls: 'model-cache' });
  const btn = el('button', { type: 'button', id: 'b-license-ask-on', text: T.licAskOn, onclick: () => { setLicenseAskOff(false); box.replaceChildren(el('h3', { text: T.licAskHelpTitle }), el('p', { id: 'license-ask-info', text: T.licAskOnDone })); } });
  box.append(el('h3', { text: T.licAskHelpTitle }), el('p', { id: 'license-ask-info', text: T.licAskOffNote }), el('div', { cls: 'row' }, [btn]));
  return box;
}
// 使い方の板の節：このブラウザに残したコメント（教材ごと。今開いている教材のものは消さない）
function notesSection() {
  const L = T.notesKept;
  const box = el('section', { id: 'notes-help', cls: 'model-cache' });
  const cur = () => (S.portable && S.portable.index && noteKeeper ? S.portable.index.docId : null);
  async function render() {
    let list = [];
    try { list = (await notes.list()).filter((m) => m.docId !== cur()); } catch { /* 使えない環境 */ }
    const btn = el('button', { type: 'button', id: 'b-notes-delete', text: L.deleteAll });
    btn.disabled = !list.length;
    btn.onclick = async () => {
      const v = await ask({ title: L.deleteAllTitle, kind: 'warn', body: [el('p', { text: L.deleteAllBody(list.length) })], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'delete', label: L.deleteAll, pri: true }] });
      if (v !== 'delete') return;
      try { toast(L.deletedAll(await notes.removeAll({ except: cur() }))); } catch (e) { toast(String(e.message || e), true); }
      await render();
    };
    box.replaceChildren(el('h3', { text: L.helpTitle }), el('ul', { id: 'notes-help-info' }, [el('li', { text: L.helpCount(list.length) }), el('li', { text: L.helpNote })]), el('div', { cls: 'row' }, [btn]));
  }
  box.append(el('h3', { text: L.helpTitle }));
  render().catch(() => {});
  return box;
}
// 使い方の板の節：このブラウザに残した、保存していない変更（件数・大きさ・残し方）と「すべて捨てる」（ほかのタブで開いているもの・今の文書のものは消さない）
function draftsSection() {
  const L = T.drafts;
  const box = el('section', { id: 'drafts-help', cls: 'model-cache' });
  async function render() {
    let list = [];
    try { list = (await drafts.list()).filter((m) => !keeper || m.id !== keeper.id); } catch { /* 使えない環境 */ }
    const bytes = list.reduce((a, m) => a + (m.bytes || 0), 0);
    const btn = el('button', { type: 'button', id: 'b-drafts-delete', text: L.discardAll });
    btn.disabled = !list.length;
    btn.onclick = async () => {
      const v = await ask({ title: L.discardAllTitle, kind: 'warn', body: [el('p', { text: L.discardAllBody(list.length) })], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'delete', label: L.discardAll, pri: true }] });
      if (v !== 'delete') return;
      try { toast(L.discardedAll(await drafts.removeAll({ except: keeper ? keeper.id : null }))); } catch (e) { toast(String(e.message || e), true); }
      await render();
    };
    box.replaceChildren(el('h3', { text: L.helpTitle }), el('ul', { id: 'drafts-help-info' }, [el('li', { text: L.helpCount(list.length, draftSize(bytes)) }), el('li', { text: L.helpNote })]), el('div', { cls: 'row' }, [btn]));
  }
  box.append(el('h3', { text: L.helpTitle }));
  render().catch(() => {});
  return box;
}

// ---------------------------------------------------------------- 書き出し
// 「組み立てた HTML」（再生だけの .html）は編集アプリからは外した（コマンドの node kit/build.mjs に残す。ui-redesign）
const deckBase = () => (S.deckFile || 'deck').split('/').pop().replace(/\.html?$/i, '');

// ---------------------------------------------------------------- 保存の口（ファイルのハンドル・ダウンロード）
const writeHandle = (h, data, live) => writeFile(h, data, live);   // fsx.js：live() が false になれば入れ替えずに取り消す
function download(name, text, type = 'text/html') {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
function downloadAiSkill() {
  const lang = EN ? 'en' : 'ja', name = `egatari-make-${RES.version}-${lang}.zip`;
  // 配信版は同じサイトの相対パス。単体版は埋め込んだ ZIP（file:// でも外へ繋がない）。
  const packed = RES.makeSkillZips?.[lang];
  const href = packed ? URL.createObjectURL(new Blob([Uint8Array.from(atob(packed), (c) => c.charCodeAt(0))], { type: 'application/zip' })) : name;
  const a = el('a', { href, download: name });
  document.body.append(a); a.click(); a.remove();
  if (packed) setTimeout(() => URL.revokeObjectURL(href), 60000);
}
// 保存がダウンロードになることを言ったか（このブラウザで一度だけ。覚えられない環境では開いている間だけ）
const DL_SAVE_KEY = 'egatari-download-save-told';
let dlSaveToldNow = false;
function downloadSaveTold() { if (dlSaveToldNow) return true; try { return localStorage.getItem(DL_SAVE_KEY) === '1'; } catch { return false; } }
function downloadSaveRemember() { dlSaveToldNow = true; try { localStorage.setItem(DL_SAVE_KEY, '1'); } catch { /* 開いている間だけ */ } }
const portableTypes = () => [{ description: T.portableType, accept: { 'text/html': [FORMAT.FILE_EXT, '.html'] } }];
// 名前を付けて保存：ファイルを選ぶ画面（Chrome / Edge）か、なければダウンロード。返すもの：書いたハンドル（ダウンロードなら null）
// live()：選ぶ画面を待つ間に作業場所が替わったら書かない（書き込みの中でも確かめる）
async function saveWithPicker(name, html, startIn, live = () => true) {
  if (window.showSaveFilePicker) {
    const h = await window.showSaveFilePicker({ id: 'motion-portable', suggestedName: name, ...(startIn ? { startIn } : {}), types: portableTypes() });
    if (!live()) throw cancelledError();
    await writeHandle(h, html, live);
    return h;
  }
  if (!live()) throw cancelledError();
  download(name, html);
  return null;
}

// ---------------------------------------------------------------- 確かめの窓（エディタの画面の中。プレビューのものではない）
// buttons：[{id, label, pri, needsConfirm}]。confirmText があればチェックボックス（入れるまで needsConfirm のボタンは押せない）
// 前の確かめが開いたまま次を聞くとき（別の作業場所を開いたなど）は、前のものを「取り消し」で終える（待ったままにしない）
let askPending = null;
// 窓を開く項目の 2 度押し（ダブルクリック・遅い端末での押し直し・試験の押し直し）：前の呼び出しが終わるまで（開く前の await・開いた窓・閉じた後の書き込み）、
// 2 度目は何もしない（false）。ask は、開いている間にもう一度呼ぶと本体を作り直す（前の呼び出しは取り消し）ので、遅れて終わった 2 度目が
// 入力の途中の欄を作り直して消していた（「ファイルの情報…」と同じ。e0e14271）
function once(fn) {
  let busy = false;
  return async (...a) => {
    if (busy) return false;
    busy = true;
    // 一覧の項目から呼ばれたら、その選びに処理を付ける（開いた窓・板へのフォーカス。track）
    return track((async () => { try { return await fn(...a); } finally { busy = false; } })());
  };
}
// 道具の列の項目の onclick：once で包み、失敗は知らせに
const guarded = (fn) => { const g = once(fn); return () => g().catch((e) => toast(String(e.message || e), true)); };
// validate(id)：押したボタンで閉じてよいか（false なら開いたまま。「参加者用（再生のみ）…」のライブの直すことなど）
function ask({ title, body, buttons, confirmText = null, kind = '', validate = null }) {
  if (askPending) { const r = askPending; askPending = null; r('cancel'); }
  wait.pause();
  return new Promise((resolve) => {
    askPending = resolve;
    const d = $('dlg');
    d.className = kind;
    $('dlg-title').textContent = title;
    const b = $('dlg-body'); b.innerHTML = ''; b.append(...body.filter(Boolean));
    let cb = null;
    if (confirmText) { cb = el('input', { type: 'checkbox', id: 'dlg-confirm' }); b.append(el('label', { cls: 'confirm' }, [cb, el('span', { text: confirmText })])); }
    const row = $('dlg-buttons'); row.innerHTML = '';
    for (const x of buttons) {
      const btn = el('button', { type: 'button', id: 'dlg-' + x.id, cls: x.pri ? 'pri' : x.cls || '', text: x.label, ...(x.describedby ? { 'aria-describedby': x.describedby } : {}), onclick: async () => { if (validate && !(await validate(x.id))) return; if (askPending === resolve) d.close(x.id); } });
      if (x.needsConfirm && cb) { btn.disabled = true; cb.addEventListener('change', () => { btn.disabled = !cb.checked; }); }
      row.append(btn);
    }
    d.returnValue = '';
    // 前の窓を閉じたときの close の知らせは、後から（次の showModal の後に）届くことがある。開いている間に届いた close は前の窓のものなので無視する
    // （無視しないと、この問いが「キャンセル」で終わり、窓は開いたまま押しても閉じない。つないだ直後に別のファイルを開いたときに起きた。handoff #132）
    d.onclose = () => { if (d.open) return; if (askPending === resolve) askPending = null; resolve(d.returnValue || 'cancel'); };
    d.showModal();
    uiOpened(b, true);
  });
}

// ---------------------------------------------------------------- 権利（format spec §7.3）：最初の編集の前に、ライセンス・著作権・クレジットを見せる
async function ensureRights() {
  const P = S.portable;
  if (!P || P.rightsOk) return true;
  if (P.rightsPending) return P.rightsPending;
  P.rightsPending = (async () => {
    const R = rightsOf(P.index.metadata);
    const rows = [[T.rTitle, R.title], [T.rCreators, R.creators.join(', ')], [T.rCopyright, R.copyright], [T.rLicense, R.license || T.rNoLicense], [T.rAttribution, R.attribution]];
    const dl = el('dl', { id: 'rights-list' }, rows.filter(([, v]) => v).flatMap(([k, v]) => [el('dt', { text: k }), el('dd', { text: v })]));
    const v = await ask({
      title: T.rightsTitle, kind: R.noDerivatives ? 'warn' : '',
      body: [el('p', { text: T.rightsLead }), dl,
        R.noDerivatives ? el('p', { id: 'rights-nd', cls: 'note bad', text: R.reason === 'nd-license' ? T.rNdLicense : T.rNdCopyright }) : null,
        el('p', { cls: 'hint', text: T.rKeep }), el('p', { cls: 'hint', text: T.rClaims })],
      buttons: [{ id: 'cancel', label: T.cancel }, { id: 'ok', label: T.rContinue, pri: true, needsConfirm: R.noDerivatives }],
      confirmText: R.noDerivatives ? T.rConfirm : null,
    });
    P.rightsPending = null;
    if (v !== 'ok') { toast(T.rightsDeclined, true); return false; }
    P.rightsOk = true;
    return true;
  })();
  return P.rightsPending;
}
// そのデッキのコード（§6）：申告（index.profile）ではなく中身から決める（kit/core/code-scan.mjs：データの type のない <script>・on… の属性・
// javascript: の URL・srcdoc・取り込む SVG や HTML の中のもの・JavaScript のファイル・部品の式）。
// プレビューと発表者ビューで動かす前に知らせ、はっきり「プレビューを始める」を押してもらう（作業場所ごとに 1 回）
// 中身は、組んだ文書そのもの（Worker の rendered：取り込み・前処理の後、拡張子によらずすべての依存を含む、表示するのと同じバイト）から決める。
// 作業場所をもう一度読んで調べることはしない（読むたびに中身が変わりうるので、調べたものと表示するものが食い違う）。
// 補いとして、作業場所の JavaScript のファイル（名前だけ。組み立てが使わなくても、少しでも疑わしければ聞く）も数える
function jsFiles(listing) {
  return [...listing.files.keys()].filter((rel) => /\.(m|c)?js$/i.test(rel) && !rel.split('/').some((x) => x.startsWith('.'))).slice(0, 5).map((rel) => 'script file ' + rel);
}
// ownPlayer：ファイルに入っているプレーヤー（取り込んだ実行系）でプレビューするときは、そのことも書く（#189 の 4）
function codeDialog(lead, reasons, mislabelled, ownPlayer = false) {
  return ask({ title: T.codeTitle, kind: 'warn', body: [
    el('p', { id: 'code-lead', text: lead }),
    ownPlayer ? el('p', { id: 'own-player-lead', text: T.ownPlayerLead }) : null,
    mislabelled ? el('p', { id: 'code-mislabel', cls: 'note bad', text: T.codeMislabelled }) : null,
    reasons && reasons.length ? el('p', { id: 'code-why', cls: 'hint', text: T.codeWhy(reasons.slice(0, 5).join(', ') + (reasons.length > 5 ? ' …' : '')) }) : null,
    el('p', { cls: 'hint', text: T.codeSandbox })],
  buttons: [{ id: 'cancel', label: T.cancel }, { id: 'run', label: T.codeRun, pri: true }] });
}
// ファイルに入っているプレーヤー（取り込んだ実行系。前のバージョンのファイル・このバージョンに無いパーツを使うファイル）でプレビューする前に、
// いつも聞く（#189 の 4。format spec §7.2：編集アプリは文書の実行系を自分では走らせない。枠の中でも、走らせる前に許しを取る）
function ownPlayerDialog() {
  return ask({ title: T.ownPlayerTitle, kind: 'warn', body: [
    el('p', { id: 'own-player-lead', text: T.ownPlayerLead }),
    el('p', { cls: 'hint', text: T.codeSandbox })],
  buttons: [{ id: 'cancel', label: T.cancel }, { id: 'run', label: T.codeRun, pri: true }] });
}
// S.codeOk：null（まだ聞いていない）・true（始めてよい）・false（断った：この作業場所ではプレビューも発表者ビューも読み込まない）
// reasons：その組み立ての文書から決めた理由（Worker の rendered）。持ち運べる 1 ファイルは開く前に同じ規則で決めて聞いた（openPortable。
// 聞いて「始める」を押したなら S.codeOk は true）。コードがなかった文書を直してコードが現れたら、そのときに聞く（フォルダと同じ）
async function codeConsent(reasons) {
  if (S.codeOk !== null) return S.codeOk;
  if (!reasons || !reasons.length) return true;          // コードが現れたら（Claude Code が部品を足したなど）そのときに聞く
  // 同時に頼まれても（開く・見張りの組み直し）確かめは 1 つだけ
  if (S.codeAsking) return S.codeAsking;
  const ws = S.ws;
  const job = S.codeAsking = (async () => {
    const v = await codeDialog(S.portable ? T.codeLeadFile : T.codeLeadFolder, reasons, false);
    if (S.ws !== ws) return false;
    S.codeOk = v === 'run';
    if (!S.codeOk) {
      toast(T.codeDeclined, true);
      // 断った：今のプレビューと発表者ビューも閉じる（前の中身も、この後の組み直しも読み込まない）
      S.allowed = false; blankPreview(); closePresenter();
    }
    return S.codeOk;
  })();
  try { return await job; } finally { if (S.codeAsking === job) S.codeAsking = null; }
}

// 編集モード・口述原稿を開く前に：読むだけの文書なら断り、まだなら権利を見せる
async function beforeEditing(kind) {
  if (earlierWhy()) { toast(earlierWhy(), true); return false; }
  if (!S.portable) return true;
  if (S.portable.readOnly) { toast(T.readOnlyNoEdit, true); return false; }
  if (S.portable.tierAOnly && kind === 'edit') { toast(T.tierAOnlyNoSlides, true); return false; }
  return ensureRights();
}

// ---------------------------------------------------------------- 持ち運べる 1 ファイルを開く
// 開いたファイルはバイト列として Worker に渡すだけ（このページでは読み込まない・実行しない）
async function pickPortable() {
  if (window.showOpenFilePicker) {
    try { const [h] = await window.showOpenFilePicker({ id: 'motion-portable', types: portableTypes(), multiple: false }); return h ? { handle: h } : null; }
    catch (e) { if (e && e.name === 'AbortError') return null; if (!(e instanceof TypeError)) { toast(String(e.message || e), true); return null; } }
  }
  return new Promise((res) => {
    const i = el('input', { type: 'file', accept: `${FORMAT.FILE_EXT},.html,text/html`, hidden: '' });
    i.addEventListener('change', () => { res(i.files && i.files[0] ? { file: i.files[0] } : null); i.remove(); });
    document.body.append(i); i.click();
  });
}
// 未保存の変更があれば、捨ててよいか聞く。戻り値：先へ進んでよいか
async function leavePortable() {
  if (!S.portable || !S.ws || !S.ws.dirty) return true;
  const go = (await ask({ title: T.unsavedTitle, body: [el('p', { text: T.unsavedLead })], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'discard', label: T.discard, pri: true }] })) === 'discard';
  if (go) await stopKeeper(true);   // 変更を捨てた：このブラウザに残したものも消す
  return go;
}
// key：言葉を選ぶ鍵（既定は code。索引のない文書は、何かで分ける：'play-only'・'built-output'。sourceKind）
function refusal(code, message, key = code) {
  return [el('p', { id: 'refuse-reason', 'data-kind': key, text: T.refuse(key) }), el('pre', { cls: 'tech', text: `[${code}] ${message}` })];
}
// 索引のない文書の、知らせの言葉の鍵（kit/core/portable.mjs の sourceKind：'play-only' | 'built' | 'source' | 'other'）
// 保存・エクスポートの失敗の言葉：参照音声を断ったとき（kit/core/ref-voice.mjs。format spec §5 の recipe）は画面の言葉で、ほかは元の文
const failText = (e) => (e && e.code === 'reference-voice' ? T.refVoiceRefused((e.details && e.details.path) || '') : String((e && e.message) || e));
const noSourceKey = (e) => (e.code !== 'no-source' ? e.code : e.kind === 'play-only' ? 'play-only' : e.kind === 'built' ? 'built-output' : 'no-source');
// input：{handle?: FileSystemFileHandle, file?: File, bytes?: Uint8Array, name?, fresh?（AI の返事を貼り付けて作った文書：権利の確認を出さない）, replacing?（今の文書を置き換える）}（app/llm.js）
async function openPortable(input) {
  if (!input) return false;
  const end = wait.begin();
  try { return await openPortableNow(input); } finally { end(); }
}
async function openPortableNow(input) {
  let bytes, name;
  const handle = input.handle || null;
  try {
    const file = input.file || (handle ? await handle.getFile() : null);
    name = input.name || (file && file.name) || 'untitled' + FORMAT.FILE_EXT;
    // 大きさは読む前に（File.size。読んでから比べると、断るファイルでもまず全部を確保してしまう。§11）
    const size = input.bytes ? input.bytes.byteLength : file ? file.size : 0;
    if (!(size <= LIMITS.fileBytes)) {
      await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal('file-too-large', `file is larger than ${LIMITS.fileBytes} bytes (${size})`), buttons: [{ id: 'ok', label: T.ok, pri: true }] });
      return false;
    }
    // File は app/bounded-read.js で：File.size を読む前に、読んだ後も実際のバイト数を上限と比べる（大きさは見積もり）
    bytes = input.bytes ? new Uint8Array(input.bytes) : await readFileBounded(file, { max: LIMITS.fileBytes, what: name });
  } catch (e) { toast(T.cannotReadFile + ': ' + (e.message || e), true); return false; }
  // replacing：AI の返事で今の文書を置き換える（今の作業場所の中身から作ったので、保存していない変更も入っている。app/llm.js）
  if (!input.replacing && !(await leavePortable())) return false;
  status(T.reading(name));
  let r;
  const readerTimeout = (window.__APP_TEST && window.__APP_TEST.readerTimeout) || undefined;
  try { r = await readInWorker(bytes, { timeout: readerTimeout }); }
  catch (e) {
    status('');
    // 知らない major の版・知らない必須の機能：編集も書き出し（作り直し）もしないが、1.x の規則で索引と塊が検査を通れば原稿をフォルダに
    // 取り出せる（§7.1・§3.5・Player P7。取り出しは書き出しではない）。通らなければ取り出しも断る
    // デッキの原稿（deck.html）：断らずに、フォルダを開くか、このファイルだけを開くかを聞く
    if (e.code === 'no-source' && e.kind === 'source') return openSource(name, bytes);
    const extract = (e.code === 'unsupported-version' || e.code === 'unknown-feature') && !!window.showDirectoryPicker;
    // 組んだ発表の HTML（out/deck.html）：原稿のフォルダを開ける
    const folder = e.code === 'no-source' && e.kind === 'built' && SUPPORTED;
    const v = await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal(e.code, e.message, noSourceKey(e)),
      buttons: [...(extract ? [{ id: 'extract', label: T.exportFolder }] : []), ...(folder ? [{ id: 'folder', label: T.sourceFolder }] : []), { id: 'ok', label: T.ok, pri: true }] });
    if (v === 'folder') { const h = await pickFolder(); return h ? openFolder(h) : false; }
    if (v === 'extract') {
      try { const x = await readInWorker(bytes, { extract: true, timeout: readerTimeout }); await exportFolder(workspaceFromPortable(name, x)); }
      catch (err) { await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal(err.code, err.message), buttons: [{ id: 'ok', label: T.ok, pri: true }] }); }
    }
    return false;
  }
  // 旧形式のファイル（索引に player がない。§7.1）：組み直さずに、ファイルそのものを再生する（編集・保存は断る）
  const early = earlierFile(r);
  if (early) return openEarlierFile(name, bytes, r, early, handle);
  // 独自のコード：申告（index.profile）を信じず、取り出した原稿の中身から決める（§6）。中のコードが動く前に知らせる。
  // 申告が core なのに中身にコードがあれば、コードを含むものとして聞き、申告が食い違うことも知らせる。
  // プレビューは空にしてから聞く（前の文書も後ろに見せない）。取り消せば開かない（今開いているものはそのまま。そのプレビューを読み込み直す）
  // 中身は、取り出した原稿の全体（拡張子によらず）と、それを組んだ文書そのもの（取り込み・前処理の後。表示するのと同じ規則）の両方から。
  // 組めなければ確かめられないので、コードを含むものとして聞く
  // 判定と組み立ては Worker で（期限を過ぎれば止めて、開かずに断る）
  let reasons;
  try {
    reasons = await builder.scan(r.files, r.index.entry, { timeout: buildTimeout() });
    const pws = workspaceFromPortable(name, r);
    try {
      const pr = await builder.build(pws, await pws.list(), r.index.entry, { dev: true }, reasonsPrefix(), { timeout: buildTimeout() });
      for (const x of pr.reasons) if (!reasons.includes(x)) reasons.push(x);
    } catch (e) { if (e.code === 'build-timeout') throw e; reasons.push('cannot build the file to check it: ' + String(e && e.message || e).slice(0, 120)); }
  } catch (e) {
    status('');
    await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal(e.code || 'error', String(e.message || e)), buttons: [{ id: 'ok', label: T.ok, pri: true }] });
    return false;
  }
  const mislabelled = r.index.profile !== 'extended' && reasons.length > 0;
  const extended = r.index.profile === 'extended' || reasons.length > 0;
  if (mislabelled) r.warnings = [...r.warnings, T.codeMislabelled];
  if (extended) {
    blankPreview();
    const v = await codeDialog(T.codeLeadFile, reasons, mislabelled);
    if (v !== 'run') { status(''); toast(T.codeDeclined, true); if (S.ws && S.base && S.codeOk !== false) loadFrame(); return false; }
  }
  stopPoll();
  const ws = workspaceFromPortable(name, r);
  const narr0 = r.files.get ? r.files.get('narration.md') : r.files['narration.md'];
  const P = { index: r.index, deckMeta: r.deckMeta, name, handle, warnings: r.warnings, readOnly: null, tierAOnly: null, rightsOk: !!input.fresh, fresh: !!input.fresh, extended, mislabelled, codeReasons: reasons, codeOk: true, saved: null,
    neverSaved: !!input.fresh && !handle && !(input.replacing && S.portable && !S.portable.neverSaved),   // AI の返事を貼り付けて作った：まだどのファイルにもない
    original: new TextDecoder().decode(bytes), narr0: narr0 ? new TextDecoder().decode(narr0) : null, sourceMatches: r.sourceMatches, lastTier: null,
    speakerLines: narr0 && !(r.index.requires || []).includes('speakers-v1') ? speakerLinesIn(new TextDecoder().decode(narr0)) : 0 };
  resetDeck(ws, P);
  S.deckFile = r.index.entry;
  if (extended) S.codeOk = true;                          // 開く前に聞いて「始める」を押した
  // 作り直して保存できるか（段 B）：実行系の約束の版が同じで、部品庫・テーマ庫の部品がこのエディタのものと同じ hash であること（§6・§7.2）。
  // できなければ段 A の編集（口述原稿・音声・秒数）だけ。依存不足も段 A だけ。それ以外の組み立て失敗と、段 A も段 B もできない文書は読むだけ
  // （contracts は {source} だけ。実行系の約束の版 contracts.runtime は 1.0 の形で外した：作り直しは再生器を替える。format spec §4.1・§7.1）
  {
    try {
      // 本のある教材（§9C）：本の道具を読み込んでから試す（読み込めなければ作り直せない：段 A だけ）。ステップへのリンクは試しでは確かめない
      if (book.has(r.files)) await book.ensure(book.hasRefs(r.files));
      const dry = await builder.exportIndex(S.ws, S.deckFile, { carry: r.index, checkSteps: false }, { timeout: buildTimeout() });
      const probs = registryProblems(r.index, dry.index, dry.registryEquivalent);
      if (probs.length) { P.tierAOnly = T.roRegistry(probs.join('; ')); P.tierAReg = true; }
      P.yankedRecorded = dry.yanked || [];
      // 記録した版の同梱のテーマ（themes.lock.json）：プレビューと書き出しも、その版で組む（黙って新しい色にしない。「テーマを更新」で今の版に）
      P.themePins = dry.themeVersions && Object.keys(dry.themeVersions).length ? dry.themeVersions : null;
    } catch (e) {
      if (e.code === 'component-requires-missing') {
        P.requiresMissing = e.requiresMissing;
        P.tierAOnly = T.roRequiresMissing(P.requiresMissing);
      } else if (e.code === 'component-unresolved') { P.tierAOnly = T.roRegistry(String(e.message || e)); P.tierAReg = true; }   // 記録のバージョンが手元にない：別のバージョンで組み直さない（§3.3）
      else if (/^article-/.test(e.code || '')) P.tierAOnly = T.book.tierAOnly(String(e.message || e));   // 本の道具が読み込めない・本文に誤り：組み直さずに直せる所だけ
      else P.readOnly = T.roBuild(buildErrorText(e) || String(e.message || e));
    }
  }
  if (P.tierAOnly && !r.sourceMatches && !P.readOnly) P.readOnly = T.roNoTier(P.tierAOnly);
  if (handle) recentAdd(handle);   // ファイルのハンドルがあれば「最近開いたもの」に（Safari などで <input> から開いたものにはない）
  // このブラウザに残したこの教材のコメントを戻す（handoff #100 の 1）
  if (noteKeeper && S.portable === P) { try { const n = await noteKeeper.restore(); if (n) toast(T.notesKept.restored(n)); } catch (e) { console.warn('[editor] cannot restore the comments', e); } }
  showDeck(name, name);
  if (P.requiresMissing) {
    // 依存不足は新しく組むときだけ断る。既存のファイルは自分の再生器で、残るパーツを再生する。再生器を動かす前に聞く（#189 の 4）。
    // 断ったら、開いたまま（読むだけ・直せる所だけ）でプレビューと縮図と発表者ビューを読み込まない
    blankPreview();
    const go = (await ownPlayerDialog()) === 'run' && S.portable === P;
    if (S.portable !== P) return false;
    S.base = P.original; S.baseAudio = []; S.slides = analyzeSlideIds(P.original).slides; S.warn = [...r.warnings]; S.preview = true; S.allowed = go;
    if (!go) { S.codeOk = false; toast(T.ownPlayerDeclined, true); }
    showWarn();
    slidesPanel.refresh();
    status('');
    if (go) loadFrame();
  } else await rebuild('open');
  if (!input.noDraftOffer) await offerDraft(P, ws);
  return true;
}

// ---------------------------------------------------------------- 保存していない変更の復元（app/drafts.js、backlog #55）
// 開いたファイルに、このブラウザに残した変更（名前と元のファイルの sha256 が同じで、ほかのタブが持っていないもの）があれば、復元するかを聞く。
// 復元：今開いた中身の上に、残したファイルを書き戻す。変更を捨てる：残したものを消す。Esc：そのまま（はじめの画面の一覧に残る）
async function offerDraft(P, ws) {
  if (P.readOnly || P.earlier || S.portable !== P || !keeper) return;
  let m;
  try { m = (await drafts.matching(P.name, await sha256Hex(new TextEncoder().encode(P.original)))).filter((x) => x.id !== keeper.id)[0]; }
  catch { return; }
  if (!m || S.portable !== P) return;
  const v = await ask({ title: T.drafts.askTitle, body: [el('p', { id: 'draft-ask', text: T.drafts.askBody(P.name, draftWhen(m.updated)) }), el('p', { cls: 'hint', text: T.drafts.askHint })],
    buttons: [{ id: 'discard', label: T.drafts.discard }, { id: 'restore', label: T.drafts.restore, pri: true }] });
  if (S.portable !== P || S.ws !== ws) return;
  if (v === 'discard') { try { await drafts.remove(m.id); toast(T.drafts.discarded); } catch { /* 消せなくてもよい */ } return; }
  if (v !== 'restore') return;
  let d = null;
  try { d = await drafts.read(m.id); } catch { /* 下で */ }
  if (!d) { toast(T.drafts.cannotRestore, true); return; }
  await applyDraft(d, P, ws);
}
// はじめの画面の「復元」：残した元のファイルを、ほかのファイルと同じ道（openPortable）で開き直し、その上に書き戻す
async function restoreDraft(m) {
  let d = null;
  try { d = await drafts.read(m.id); } catch { /* 下で */ }
  if (!d) { toast(T.drafts.cannotRestore, true); showWelcome(); return false; }
  const ok = await openPortable({ bytes: new TextEncoder().encode(d.base), name: d.meta.name, fresh: !!d.meta.neverSaved && !d.meta.handle, noDraftOffer: true });
  if (!ok || !S.portable) { if (!$('welcome').hidden) showWelcome(); return false; }
  return applyDraft(d, S.portable, S.ws);
}
async function applyDraft(d, P, ws) {
  const live = () => S.portable === P && S.ws === ws;
  if (!keeper || !(await keeper.adopt(d.meta))) { toast(T.drafts.cannotRestore, true); return false; }
  try {
    for (const rel of d.meta.removed || []) if (await ws.exists(rel)) await ws.remove(rel, { live });
    for (const rel of [...d.files.keys()].sort()) await ws.writeBytes(rel, d.files.get(rel), { live });
  } catch (e) { toast(T.drafts.cannotRestore + ': ' + (e.message || e), true); return false; }
  if (!live()) return false;
  if (d.meta.sourceOnly) P.sourceOnly = true;
  if (d.meta.rightsOk) P.rightsOk = true;
  // 元のファイルのハンドル：今もこの変更の元と同じ中身だと、聞かずに確かめられたときだけ結び付ける（書き換わっていれば、上書きしないように保存の場所を聞く）
  if (!P.handle && d.meta.handle) {
    let same = false, known = false;
    try {
      if (await hasPermission(d.meta.handle, 'read')) {
        known = true;
        const f = await d.meta.handle.getFile();
        if (f.size <= LIMITS.fileBytes) same = (await sha256Hex(await readFileBounded(f, { max: LIMITS.fileBytes, what: f.name }))) === d.meta.baseSha;
      }
    } catch { /* 移動・削除された */ }
    if (same) { P.handle = d.meta.handle; P.neverSaved = false; }
    else if (known) toast(T.drafts.fileChanged(P.name), true);
  }
  updateName(); showNotice();
  await rebuild('restore');
  if (!live()) return false;
  slidesPanel.refresh();
  toast(T.drafts.restored);
  return true;
}


// ---------------------------------------------------------------- 旧形式のファイル・作業フォルダ（app/earlier-draft.js。format spec §7.1）
// ファイル：組み直さない（この版の組み立てで作り直すと、別のプレーヤーの別の教材になる）。ファイルそのもの（自分のプレーヤー）を
// プレビューで再生し、編集・保存は断る（P.readOnly）。ファイルのプレーヤーで再生してよいかを、再生の前にいつも聞く（#189 の 4。独自のコードもあれば同じ確かめに書く）。
// ファイルのプレーヤーそのものは、ほかの教材のコードと同じく sandbox の枠の中で、この版の決まり（CSP）の下で動く
async function openEarlierFile(name, bytes, r, early, handle) {
  let reasons;
  try { reasons = await builder.scan(r.files, r.index.entry, { timeout: buildTimeout() }); }
  catch (e) {
    status('');
    await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal(e.code || 'error', String(e.message || e)), buttons: [{ id: 'ok', label: T.ok, pri: true }] });
    return false;
  }
  const mislabelled = r.index.profile !== 'extended' && reasons.length > 0;
  const extended = r.index.profile === 'extended' || reasons.length > 0;
  // ファイルのプレーヤーで再生する：独自のコードがあってもなくても、始める前にいつも聞く（#189 の 4）。コードもあれば 1 つの確かめにまとめる
  blankPreview();
  const v = extended ? await codeDialog(T.codeLeadFile, reasons, mislabelled, true) : await ownPlayerDialog();
  if (v !== 'run') { status(''); toast(extended ? T.codeDeclined : T.ownPlayerDeclined, true); if (S.ws && S.base && S.codeOk !== false) loadFrame(); return false; }
  const links = await draftLinks(early.made, EN ? 'en' : 'ja');
  stopPoll();
  const original = new TextDecoder().decode(bytes);
  const P = { index: r.index, deckMeta: r.deckMeta, name, handle, warnings: r.warnings, readOnly: T.earlierNoEdit, tierAOnly: null, rightsOk: false, extended, mislabelled,
    codeReasons: reasons, codeOk: true, saved: null, neverSaved: false, original, narr0: null, sourceMatches: r.sourceMatches, lastTier: null, earlier: true };
  resetDeck(workspaceFromPortable(name, r), P);
  S.earlier = { kind: 'file', made: early.made, ...links };
  S.deckFile = r.index.entry;
  if (extended) S.codeOk = true;
  if (handle) recentAdd(handle);
  showDeck(name, name);
  S.base = original; S.baseAudio = []; S.slides = []; S.warn = r.warnings.slice(); S.preview = true; S.allowed = true;
  showWarn();
  slidesPanel.refresh();
  status('');
  loadFrame();
  return true;
}
// 作業フォルダ：設定のファイル（egatari.json）があり、どのスライドにも id がなければ旧形式の作業フォルダ（app/earlier-draft.js の earlierFolder。
// 手で足した id のないスライドだけでは前の版にしない。読めなければ前の版にしない）。知らせるだけで、編集は断らない
async function folderEarlier(ws) {
  try {
    const file = S.deckFile || '';
    const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/') + 1) : '';
    if (!(await ws.exists(dir + FORMAT.CONFIG_FILE))) return null;
    const src = await ws.readText(file, { max: READ_LIMITS.source });
    const e = src === null ? null : earlierFolder(analyzeSlideIds(src), true);
    return e ? { kind: 'folder', made: null, noId: e.noId, ...(await draftLinks(null, EN ? 'en' : 'ja')) } : null;
  } catch { return null; }
}
// 知らせ：何が起きているか → 前の版の Studio で開く・移し替えの手引きを開く → 新しいタブのこと → コマンドで移すとき
function earlierNotice(x) {
  const folder = x.kind === 'folder';
  const link = (id, href, text, pri) => el('a', { id, cls: 'btn' + (pri ? ' pri' : ''), href, target: '_blank', rel: 'noopener', text });
  const cli = folder ? T.earlierCliFolder : T.earlierCliFile(x.version);
  return el('div', { id: 'notice-earlier', 'data-kind': x.kind }, [
    el('p', { id: 'earlier-lead' }, [el('strong', { text: folder ? T.earlierFolderTitle(x.noId) : T.earlierTitle(x.made) }), document.createTextNode(' ' + (folder ? T.earlierFolderBody : T.earlierBody))]),
    el('p', { cls: 'earlier-actions' }, [
      link('b-earlier-studio', x.studioUrl, T.earlierOpenStudio, true), ' ',
      link('b-earlier-guide', x.guideUrl, T.earlierGuide, false),
    ]),
    el('p', { id: 'earlier-hint', cls: 'hint', text: T.earlierStudioHint(x.version, folder) }),
    el('p', { id: 'earlier-cli', cls: 'hint' }, [document.createTextNode(cli[0]), el('code', { text: cli[1] }), document.createTextNode(cli[2])]),
  ]);
}

// ---------------------------------------------------------------- デッキの原稿（deck.html）を 1 つだけ開く
// 「ファイルを開く」・ドロップで原稿の deck.html が来たとき：口述原稿・音声・そのデッキだけの部品は同じフォルダにあるので、
// フォルダを開くか、このファイルだけを開くかを聞く。このファイルだけ：メモリの上の作業場所（deck.html だけ）を Worker で持ち運べる
// 1 ファイルにし（AI の返事の貼り付けと同じ。app/llm.js）、ほかの開いたファイルと同じ道（openPortable：中身からコードを探して、あれば
// 動かす前に確かめる）で開く。部品庫の部品とテーマは使え、そのデッキだけの部品がなければ組み立ての知らせに出る。新しい docId で、
// どこにも保存していない（保存で、1 ファイルか空のフォルダかを選ぶ）
async function openSource(name, bytes) {
  const v = await ask({ title: T.sourceTitle(name), body: [el('p', { id: 'source-lead', text: T.sourceLead }), el('p', { cls: 'hint', text: T.sourceHint })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'only', label: T.sourceOnly }, ...(SUPPORTED ? [{ id: 'folder', label: T.sourceFolder, pri: true }] : [])] });
  if (v === 'folder') { const h = await pickFolder(); return h ? openFolder(h) : false; }
  if (v !== 'only') return false;
  status(T.building);
  let html;
  try { html = (await builder.exportHtml(memoryWorkspace('deck', { 'deck.html': bytes }), 'deck.html', {}, { timeout: buildTimeout() })).html; }
  catch (e) {
    status('');
    await ask({ title: T.cannotOpenFile(name), kind: 'warn', body: refusal(e.code || 'error', String((e && e.message) || e)), buttons: [{ id: 'ok', label: T.ok, pri: true }] });
    return false;
  }
  status('');
  // 未保存の変更は、このファイルを読む前に確かめた（openPortable）ので、ここでは聞き直さない（replacing）
  const ok = await openPortable({ bytes: new TextEncoder().encode(html), name: name.replace(/\.html?$/i, '') + FORMAT.FILE_EXT, fresh: true, replacing: true });
  if (!ok) return false;
  S.portable.sourceOnly = true;
  // 保存するまでどこにも書いていない（「保存していない変更」にする）
  try { await S.ws.writeText('deck.html', (await S.ws.readText('deck.html', { max: READ_LIMITS.source })) || ''); } catch { /* 無視 */ }
  updateName(); showNotice();
  return true;
}

// ---------------------------------------------------------------- 別の Egatari ファイルを後ろにつなぐ（handoff #132）
// 今の 1 ファイル（保存していない変更も含む）を先頭に、選んだファイルを選んだ順に後ろへ足し（kit/core/join.mjs。CLI の egatari join と同じ核）、
// 新しい docId の教材として開く（どこにも保存していない）。選んだファイルは Worker で読むだけ（このページでは動かさない）。
// コメント（AI へのメモ）は、この端末に文書ごとに残しているもので、つないだ教材には入らない
async function pickPortables() {
  if (window.__APP_TEST && window.__APP_TEST.joinPicker) return (await window.__APP_TEST.joinPicker()).map((f) => ({ file: f }));
  if (window.showOpenFilePicker) {
    try { const hs = await window.showOpenFilePicker({ id: 'motion-portable', types: portableTypes(), multiple: true }); return hs.map((h) => ({ handle: h })); }
    catch (e) { if (e && e.name === 'AbortError') return []; if (!(e instanceof TypeError)) { toast(String(e.message || e), true); return []; } }
  }
  return new Promise((res) => {
    const i = el('input', { type: 'file', accept: `${FORMAT.FILE_EXT},.html,text/html`, multiple: '', hidden: '' });
    i.addEventListener('change', () => { res([...(i.files || [])].map((f) => ({ file: f }))); i.remove(); });
    document.body.append(i); i.click();
  });
}
async function joinPortables() {
  if (!S.portable || !S.ws) return false;
  // つなぐ板：入れる場所（最後・今のスライドの後ろ・先頭。作者 2026-12-01）を選んでからファイルを選ぶ
  const n0 = (S.slides || []).length, cur = S.pos && Number.isInteger(S.pos.i) ? S.pos.i : null;
  const opt = (value, label, checked) => el('label', { cls: 'confirm' }, [el('input', { type: 'radio', name: 'join-at', value, id: 'join-at-' + value, ...(checked ? { checked: '' } : {}) }), el('span', { text: label })]);
  const where = el('fieldset', { id: 'join-at' }, [el('legend', { text: T.joinAtLabel }), opt('end', T.joinAtEnd, true),
    ...(cur !== null && cur < n0 - 1 ? [opt('after', T.joinAtAfter(cur + 1))] : []), opt('start', T.joinAtStart)]);
  const v = await ask({ title: T.joinBoardTitle, body: [el('p', { id: 'join-lead', text: T.joinBoardLead }), where], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'pick', label: T.joinPick, pri: true }] });
  if (v !== 'pick') return false;
  const choice = (where.querySelector('input[name="join-at"]:checked') || {}).value || 'end';
  const at = choice === 'start' ? 0 : choice === 'after' ? cur + 1 : null;
  const picked = await pickPortables();
  if (!picked.length) return false;
  if (!(await leavePortable())) return false;
  const refuse = async (code, details, msg) => {
    status('');
    await ask({ title: T.joinTitle, kind: 'warn', body: [el('p', { id: 'join-refuse', 'data-code': code, text: T.joinRefuse(code, details || {}) }), el('pre', { cls: 'tech', text: `[${code}] ${msg || ''}` })], buttons: [{ id: 'ok', label: T.ok, pri: true }] });
    return false;
  };
  const end = wait.begin();
  try {
    status(T.joining);
    const first = S.portable;
    const parts = [{ name: first.name, files: Object.fromEntries(archiveFiles(S.ws)), index: first.index }];
    for (const x of picked) {
      const file = x.file || await x.handle.getFile();
      let r;
      try { r = await readInWorker(await readFileBounded(file, { max: LIMITS.fileBytes, what: file.name }), { timeout: (window.__APP_TEST && window.__APP_TEST.readerTimeout) || undefined }); }
      catch (e) { return refuse(e && e.code === 'no-source' ? 'no-source' : (e && e.code) || 'error', { file: file.name }, String((e && e.message) || e)); }
      parts.push({ name: file.name, files: Object.fromEntries(archiveFiles(workspaceFromPortable(file.name, r))), index: r.index });
    }
    let j;
    const speakerNames = {};
    for (;;) {
      try { j = await joinFolders(parts, { at, speakerNames }); break; }
      catch (e) {
        if (!(e instanceof JoinError)) throw e;
        if (e.code !== 'speaker-name') return refuse(e.code, e.details, e.message);
        // 同じ名前で役の違う話者：新しい名前を聞いてやり直す（format spec §8.2 Joining documents）
        const d = e.details, input = el('input', { type: 'text', id: 'join-speaker', maxlength: '80', value: speakerNames[`${d.index}:${d.id}`] || d.name });
        status('');
        const v = await ask({ title: T.joinSpeakerTitle, body: [el('p', { id: 'join-speaker-lead', text: T.joinSpeakerLead(d) }), d.why ? el('p', { id: 'join-speaker-why', cls: 'note bad', text: T.joinSpeakerWhy(d.why) }) : null, el('label', { for: 'join-speaker', text: T.joinSpeakerLabel }), input],
          buttons: [{ id: 'cancel', label: T.cancel }, { id: 'ok', label: T.joinSpeakerGo, pri: true }],
          validate: (id) => { if (id !== 'ok' || (input.value.trim() && input.value.trim() !== d.name)) return true; input.setAttribute('aria-invalid', 'true'); input.focus(); return false; } });
        if (v !== 'ok') return false;
        speakerNames[`${d.index}:${d.id}`] = input.value.trim();
        status(T.joining);
      }
    }
    let html;
    try { html = (await builder.exportHtml(memoryWorkspace('deck', j.files), 'deck.html', { identity: j.identity }, { timeout: buildTimeout() })).html; }
    catch (e) { return refuse(e.code || 'error', { file: first.name }, String((e && e.message) || e)); }
    status('');
    const name = first.name.replace(/(\.ega)?\.html?$/i, '') + '-joined' + FORMAT.FILE_EXT;
    const ok = await openPortable({ bytes: new TextEncoder().encode(html), name, fresh: true, replacing: true, noDraftOffer: true });
    if (!ok) return false;
    S.portable.joined = { from: parts.map((p) => p.name) };
    // 保存するまでどこにも書いていない（「保存していない変更」にする。openSource と同じ）
    try { await S.ws.writeText('deck.html', (await S.ws.readText('deck.html', { max: READ_LIMITS.source })) || ''); } catch { /* 無視 */ }
    updateName(); showNotice();
    const k = (html.match(/<section\b[^>]*\bclass="[^"]*\bslide\b/g) || []).length;
    toast(T.joinDone(parts.length, k));
    if (j.notes.length) await ask({ title: T.joinNotesTitle, body: [el('ul', { id: 'join-notes' }, j.notes.map((n) => el('li', { 'data-code': n.code, text: T.joinNote(n) })))], buttons: [{ id: 'ok', label: T.ok, pri: true }] });
    return true;
  } finally { status(''); end(); }
}

// ---------------------------------------------------------------- 持ち運べる 1 ファイルを保存する
// mode：'save'（同じファイルに。docId を変えず、derivedFrom を付けも変えもしない）・'copy'（別のファイルに。docId は同じ）・
//       'new'（新しい教材として：新しい docId と derivedFrom。権利の表示と作成者はそのまま。§3.6.1・§7.3）
// 口述原稿・音声・秒数だけが変わったなら段 A（組み直さずに決まった場所だけを書き換える。kit/core/tier-a.mjs、§7.2）。
// スライドの原稿が変わった（など段 A でできない）なら段 B（このエディタの版で組み直す）で、保存の前にそのことを知らせて確かめる
// 保存は 1 つずつ。始めたときの作業場所と文書に結び付け、途中（組み直し・確かめの窓・書き込み）で別のものを開いたら、
// その後の作業場所の書き込みと状態の更新はしない（開いた先には何も書かない）
// 段 A が断ったわけ（a）が、テーマを変えただけ（スライドの原稿の違いが <html> の data-theme だけ。app/theme-switch.js）か
// 作業場所の attachments/ にライブの結果（中身で見分ける）があるか（files：snapshot の Map）
function liveResultsAttached(files) {
  for (const [p, b] of files) if (p.startsWith(FORMAT.ATTACH_DIR + '/') && /\.json$/i.test(p) && isLiveResults(b)) return true;
  return false;
}
async function themeOnlyChange(P, a, files) {
  const entry = P.index && P.index.entry;
  if (a.code !== 'source-changed' || !entry || !Array.isArray(a.details) || a.details.length !== 1 || a.details[0] !== entry || !files.get(entry)) return false;
  try {
    const old = (await readPortable(P.original)).files[entry];
    if (!old) return false;
    const before = new TextDecoder().decode(old), after = new TextDecoder().decode(files.get(entry));
    const to = themeOf(after);
    return themeOf(before) !== to && withTheme(before, to) === after;
  } catch { return false; }
}
// ---------------------------------------------------------------- 編集の記録（format spec §3.6.1・§7.3）
// エディタには、だれが編集しているかが分からないので聞く。内容を変えて初めて保存するとき、このファイルを自分で作ったか、ほかの人のファイルを直しているかを聞く。
// 自分で作ったファイルにライセンスがなければ、同じ窓でライセンス（CC BY 4.0・CC BY-NC 4.0・付けない。FIRST_SAVE_LICENSES、#112）・作成者・著作権の表示を書ける
// （handoff #88。ほかは「ファイルの情報…」で）。選んだものは設定のファイルの metadata に書く（変わった項目だけ）
// 答えはこの端末に教材（docId）ごとに覚える（ファイルには書かない）。ファイルに書くのは、使う人が入力した名前と内容だけ。
// ほかの人の教材なら metadata.edits に 1 件足す（同じ名前があれば内容だけ新しくする。app/rights.js の addEdit）。ライセンスが変更を示すよう求め
// （Creative Commons の 4.0）、名前が空なら名前なしの項目を足す。今ある項目は消さず、変えない。
// 聞かないもの：この Studio で作った（AI の返事から・deck.html だけを開いた）教材、だれの教材とも書かれていない教材（作成者・著作権・ライセンス・クレジット・編集の記録がない）。
// そのうちライセンスのないものは、作ったかを聞かずに、ライセンスの部分だけを初めての保存で一度聞く（handoff #88、規格化 11/22。作業フォルダは聞かない：
// ここは Egatari ファイルの保存だけ）。「付けない」ならファイルは変えない（license がない＝すべての権利を留保）。聞いたことは教材（docId）ごとに覚える
const EDIT_ROLE_KEY = 'egatari-edit-role:';
const LICENSE_ASKED_KEY = 'egatari-license-asked:';
function editRoleKnown(docId) { try { return localStorage.getItem(EDIT_ROLE_KEY + docId); } catch { return null; } }
function editRoleRemember(docId, v) { try { localStorage.setItem(EDIT_ROLE_KEY + docId, v); } catch { /* 使えない環境：開いている間だけ覚える */ } }
function licenseAskedKnown(docId) { try { return localStorage.getItem(LICENSE_ASKED_KEY + docId) === '1'; } catch { return false; } }
function licenseAskedRemember(docId) { try { localStorage.setItem(LICENSE_ASKED_KEY + docId, '1'); } catch { /* 使えない環境：開いている間だけ覚える */ } }
// ライセンス（CC BY 4.0・CC BY-NC 4.0・付けない）・作成者・著作権の表示の欄（黙って既定を選ばない）
function licenseFields(R) {
  const lr = (value, label) => el('label', { cls: 'confirm' }, [el('input', { type: 'radio', name: 'edit-license', value, id: 'edit-license-' + value }), el('span', { text: label })]);
  const lics = [...LICENSES.filter((x) => FIRST_SAVE_LICENSES.includes(x.id)).map((x) => lr(x.id, x.label)), lr('none', T.infoLicNone)];
  const creators = el('textarea', { id: 'edit-creators', rows: '2' });
  creators.value = R.creators.join('\n');
  const copyright = el('input', { type: 'text', id: 'edit-copyright', maxlength: '300' });
  copyright.value = R.copyright || '';
  const title = el('p', { cls: 'label', id: 'edit-license-title', text: T.editLicTitle });
  return { lics, creators, copyright, title, box: el('div', { id: 'edit-own' }, [
    title, ...lics,
    el('p', { cls: 'hint', id: 'edit-license-help', text: T.infoLicHelp }),
    el('p', { cls: 'hint', id: 'edit-license-later', text: T.editLicLater }),
    el('label', { for: 'edit-creators', text: T.infoFCreators }), creators,
    el('label', { for: 'edit-copyright', text: T.infoFCopyright }), copyright]) };
}
const pickedOf = (list) => { const x = list.map((l) => l.querySelector('input')).find((i) => i.checked); return x ? x.value : null; };
// 選んだライセンス・作成者・著作権の表示（{ license, creators, copyright }。fileInfoPatch の形）を設定のファイルの metadata に書く（変わった項目だけ。「付けない」で今もないなら何も書かない）→ true（続ける）
async function writeLicenseFields(ws, md, values, live) {
  const CFG = FORMAT.CONFIG_FILE;
  let old = null;
  try { old = await ws.readText(CFG, { max: READ_LIMITS.json }); } catch { old = null; }
  if (!live()) return false;
  try {
    const cm = configObject(old).metadata;
    const base = cm && typeof cm === 'object' ? cm : md;
    const r = fileInfoPatch(values, base);
    const patch = r.patch ? changedOnly(base, r.patch) : {};
    if (Object.keys(patch).length) {
      await ws.writeText(CFG, updateConfig(old, { metadata: configMerge(patch) }), { live });
      if (!live()) return false;
    }
  } catch (e) { toast(String((e && e.message) || e), true); return false; }
  return true;
}
// ライセンスのない、作ったかを聞かない教材：初めての保存で、2 段に分けて聞く（handoff #112。研修で「CC BY が分からない」「付けない人には手間」）
//   1 段目：専門の言葉なしに、配布したファイルをほかの人が使ったり直したりしてよいか。［いいえ、このまま保存］（主）はライセンスを書かずに保存（すべての権利を留保）
//          「今後は表示しない」：この端末では、どのファイルでも聞かない（使い方の板の「ライセンスの確認」で戻す）
//   2 段目：使ってよい範囲を言葉で選ぶ（CC BY 4.0・CC BY-NC 4.0 の 2 つ。ライセンスの名前は後ろに小さく。初めから CC BY 4.0）。表示する名前を 1 つ入れ、作成者に書き、著作権の表示「© 年 名前」を作る
//   黙って既定を選ばない：どちらの段も押すまで保存しない。聞いたことは教材（docId）ごとに覚える
const LICENSE_ASK_OFF_KEY = 'egatari-license-ask-off';
function licenseAskOff() { try { return localStorage.getItem(LICENSE_ASK_OFF_KEY) === '1'; } catch { return false; } }
function setLicenseAskOff(on) { try { if (on) localStorage.setItem(LICENSE_ASK_OFF_KEY, '1'); else localStorage.removeItem(LICENSE_ASK_OFF_KEY); } catch { /* 使えない環境 */ } }
// 2 段目の範囲（言葉と、後ろに小さく添えるライセンスの名前。CC BY 4.0 と CC BY-NC 4.0 の 2 つ）。順は FIRST_SAVE_LICENSES
const licenseTerms = () => FIRST_SAVE_LICENSES.map((id) => ({ id, text: T.licTerms[id], name: LICENSES.find((x) => x.id === id).label }));
async function askLicenseOnly(P, ws, live, md, R) {
  const docId = P.index.docId;
  if (P.licenseAsked || licenseAskedKnown(docId) || licenseAskOff()) return true;
  // 試験：自動操作のブラウザでは、ほかの保存の試験が止まらないよう既定で聞かない（window.__APP_TEST.licenseAsk = true で聞く。tools/test-app-file-info.mjs）
  const t = window.__APP_TEST && window.__APP_TEST.licenseAsk;
  if (t === false || (t == null && navigator.webdriver)) return true;
  const done = () => { P.licenseAsked = true; licenseAskedRemember(docId); return true; };
  for (;;) {
    const never = el('input', { type: 'checkbox', id: 'lic-never' });
    const v1 = await ask({ title: T.licAskTitle, body: [
      el('p', { cls: 'hint', id: 'lic-later', text: T.editLicLater }),
      el('label', { cls: 'confirm' }, [never, el('span', { text: T.licNever })])],
    buttons: [{ id: 'yes', label: T.licYes }, { id: 'no', label: T.licNo, pri: true }] });
    if (!live() || (v1 !== 'yes' && v1 !== 'no')) return false;
    if (never.checked) setLicenseAskOff(true);
    if (v1 === 'no') return done();   // ライセンスを書かない（ファイルは変えない）
    // 2 段目
    const radios = licenseTerms().map((x) => el('label', { cls: 'confirm' }, [
      el('input', { type: 'radio', name: 'lic-terms', value: x.id, id: 'lic-' + x.id, ...(x.id === 'CC-BY-4.0' ? { checked: '' } : {}) }),
      el('span', { text: x.text }), EN ? ' ' : '', el('small', { cls: 'muted', text: EN ? `(${x.name})` : `（${x.name}）` })]));
    const one = R.creators.length === 1 ? R.creators[0] : '';
    const name = el('input', { type: 'text', id: 'lic-name', maxlength: '120', placeholder: T.editByPh, autocomplete: 'organization' });
    name.value = one;
    const pending = ask({ title: T.licTermsTitle, body: [
      el('p', { id: 'lic-lead', text: T.licTermsLead }), el('div', { id: 'lic-terms' }, radios),
      el('label', { for: 'lic-name', text: T.licName }), name,
      el('p', { cls: 'hint', id: 'lic-later2', text: T.editLicLater }),
      el('p', { cls: 'hint' }, [el('a', { id: 'lic-about', href: EN ? 'https://creativecommons.org/licenses/' : 'https://creativecommons.org/licenses/?lang=ja', target: '_blank', rel: 'noopener', text: T.licAbout })])],
    buttons: [{ id: 'back', label: T.licBack }, { id: 'save', label: T.save, pri: true }] });
    // 名前を入れるまで保存できない（どの条件も、作成者の名前を表示する）
    const go = $('dlg-save');
    const sync = () => { go.disabled = !name.value.trim(); };
    sync();
    name.addEventListener('input', sync);
    const v2 = await pending;
    if (v2 === 'back') continue;
    if (v2 !== 'save' || !live()) return false;
    const who = name.value.trim();
    const license = (radios.map((l) => l.querySelector('input')).find((x) => x.checked) || {}).value || 'CC-BY-4.0';
    const values = { license, creators: who, copyright: R.copyright || `© ${new Date().getFullYear()} ${who}` };
    if (!(await writeLicenseFields(ws, md, values, live))) return false;
    return done();
  }
}
// → true（保存を続ける）・false（キャンセルした）
async function askEditRole(P, ws, live) {
  if (P.editRole) return true;
  const md = P.index && P.index.metadata && typeof P.index.metadata === 'object' ? P.index.metadata : {};
  const R = rightsOf(md);
  const unnamed = !R.creators.length && !R.copyright && !R.license && !R.attribution && !Array.isArray(md.edits);
  if (P.fresh || P.sourceOnly || P.neverSaved || unnamed) return R.license ? true : askLicenseOnly(P, ws, live, md, R);
  if (!ws.dirty) return true;
  const docId = P.index.docId;
  const known = (window.__APP_TEST && window.__APP_TEST.editRole) || editRoleKnown(docId);
  if (known === 'creator' || known === 'other') { P.editRole = known; return true; }
  const required = requiresChangeNote(R.license);
  const radio = (value, label) => el('label', { cls: 'confirm' }, [el('input', { type: 'radio', name: 'edit-role', value, id: 'edit-role-' + value }), el('span', { text: label })]);
  const mine = radio('creator', T.editRoleMine), other = radio('other', T.editRoleOther);
  // ライセンスのないファイルを自分で作った：ライセンスを選ぶ（黙って既定を選ばない）・作成者・著作権の表示
  let own = null;
  if (!R.license) {
    own = licenseFields(R);
    own.box.hidden = true;
  }
  const by = el('input', { type: 'text', id: 'edit-by', maxlength: '120', placeholder: T.editByPh, autocomplete: 'organization' });
  const note = el('input', { type: 'text', id: 'edit-note', maxlength: '300', placeholder: T.editNotePh });
  const fields = el('div', { id: 'edit-fields' }, [
    el('label', { for: 'edit-by', text: T.editBy }), by,
    el('label', { for: 'edit-note', text: T.editNote }), note,
    el('p', { cls: 'hint', text: T.editShown }),
    required ? el('p', { id: 'edit-required', cls: 'hint', text: T.editRequired(R.license) }) : null,
  ]);
  fields.hidden = true;
  const pending = ask({ title: T.editRoleTitle, body: [
    R.creators.length ? el('p', { id: 'edit-role-creators', text: T.editRoleCreators(R.creators.join(EN ? ', ' : '、')) }) : null,
    mine, own ? own.box : null, other, fields, el('p', { cls: 'hint', text: T.editRemember })],
  buttons: [{ id: 'cancel', label: T.cancel }, { id: 'save', label: T.save, pri: true }] });
  // どちらかを選ぶまで保存できない（黙って既定を選ばない）。自分で作ったファイルにライセンスがなければ、ライセンスも選ぶまで
  const go = $('dlg-save');
  const sync = () => {
    const isOther = other.querySelector('input').checked, isMine = mine.querySelector('input').checked;
    fields.hidden = !isOther;
    if (own) own.box.hidden = !isMine;
    go.disabled = !(isOther || (isMine && (!own || pickedOf(own.lics))));
  };
  sync();
  for (const r of [mine, other, ...(own ? own.lics : [])]) r.querySelector('input').addEventListener('change', sync);
  const v = await pending;
  if (v !== 'save' || !live()) return false;
  const role = other.querySelector('input').checked ? 'other' : 'creator';
  if (role === 'creator' && own && !(await writeLicenseFields(ws, md, { license: pickedOf(own.lics) || 'none', creators: own.creators.value, copyright: own.copyright.value }, live))) return false;
  if (role === 'other') {
    const CFG = FORMAT.CONFIG_FILE;
    let old = null;
    try { old = await ws.readText(CFG, { max: READ_LIMITS.json }); } catch { old = null; }
    if (!live()) return false;
    let text = null;
    try {
      const cm = configObject(old).metadata;
      const cur = cm && typeof cm === 'object' && Object.prototype.hasOwnProperty.call(cm, 'edits') ? cm.edits : md.edits;
      const next = addEdit(cur, { by: by.value, note: note.value, required });
      if (next) text = updateConfig(old, { metadata: configMerge({ edits: next }) });
    } catch (e) { toast(String((e && e.message) || e), true); return false; }
    if (text !== null) { try { await ws.writeText(CFG, text, { live }); } catch { return false; } if (!live()) return false; }
  }
  P.editRole = role;
  editRoleRemember(docId, role);
  return true;
}
// 段 A の保存で編集の記録（metadata.edits）が変わるのに、ファイルのプレーヤーがそれを表示しない（Egatari Player の
// EDITS_SHOWN_SINCE より前・ほかのプレーヤー。kit/core/player.mjs の playerShowsEdits）か。段 A はプレーヤーを替えない（§7.2）ので、
// 記録はファイルに入るが、再生するときに表示されない（format spec §7.3）。「保存」（プレーヤーはそのまま）を選んだ文書には、開いている間は聞かない
function editsNotShown(P, a) {
  const md = (x) => (x && x.metadata && typeof x.metadata === 'object' ? x.metadata : {});
  const after = md(a.index).edits;
  return !P.oldPlayerKept && Array.isArray(after) && after.length > 0 && !sameJson(md(P.index).edits ?? null, after) && !playerShowsEdits(P.index && P.index.player);
}
// 段 A の保存で強調の吹き出しが増えるか変わるのに、ファイルのプレーヤーがそれを描かない（LABELS_SHOWN_SINCE より前・ほかのプレーヤー）か。
// プレビューは今のプレーヤーなので出るが、保存したファイルの再生では出ない（format spec §8.5）。「保存」を選んだ後の扱いは編集の記録と同じ
const labelsNotShown = (P, a) => !P.labelsKept && a.changes.labels.length > 0 && !playerShowsLabels(P.index && P.index.player);
// 段 A の保存で話者（宣言か、進行する人・対等に話す人の発言）が増えるか変わるのに、ファイルのプレーヤーが名前を出さない（NAMES_SHOWN_SINCE より前）か（format spec 1.2 §7.2）
function namesNotShown(P, a) {
  const has = (x) => !!x && Array.isArray(x.requires) && x.requires.includes('speakers-v1'), list = (x) => (x && x.metadata && x.metadata.speakers) || null;
  return !P.namesKept && has(a.index) && (!has(P.index) || !sameJson(list(a.index), list(P.index))) && !playerShowsNames(P.index && P.index.player);
}
// プレーヤーを新しくするときの元と先の版（再ビルドの確かめのわけに入れる。handoff #53、規格化 11/18）。先はこのエディタが同梱する kit/player.json の版
function playerVersions(P) {
  const pl = P.index && P.index.player;
  const from = pl && typeof pl === 'object' && pl.version != null ? String(pl.version).replace(/\+.*$/, '') : '';
  let to = '';
  try { to = parsePlayerJson(RES.text['/repo/' + PLAYER_JSON]).version || ''; } catch { to = ''; }
  return from && to ? { from, to } : {};
}
const playerLabel = (x) => `${x.title || x.name}${x.version ? ' ' + x.version : ''}`;
async function savePortable(mode = 'save') {
  if (S.saving) { toast(T.api.busySave, true); return; }
  S.saving = true;
  try { await savePortableBound(mode); } finally { S.saving = false; }
}
async function savePortableBound(mode) {
  const P = S.portable, ws = S.ws, g = S.gen;
  if (!P) return;
  // 始めたときの文書・作業場所・代のままか。await（組み立て・確かめの窓・権利の確認・ファイルを選ぶ画面・書き込み）の後のたびに確かめ、
  // 書き込みにも渡す（途中で替われば入れ替えずに取り消す）。替わっていたら、その後は何も書かず状態も変えない
  const live = () => S.portable === P && S.ws === ws && S.gen === g;
  const cancelled = () => { status(''); toast(T.api.cancelled, true); };
  if (P.readOnly) { toast(P.earlier ? T.earlierNoSave : T.readOnlyNoSave, true); return; }
  // deck.html だけを開いて、まだどこにも保存していない：1 ファイルに保存するか、空のフォルダに書き出すかを選ぶ
  if (P.sourceOnly && !P.handle && mode === 'save') {
    const v = await ask({ title: T.saveWhereTitle, body: [el('p', { id: 'save-where', text: T.saveWhereLead })],
      buttons: [{ id: 'cancel', label: T.cancel }, ...(window.showDirectoryPicker ? [{ id: 'folder', label: T.saveToFolder }] : []), { id: 'file', label: T.saveAsFile, pri: true }] });
    if (!live()) { cancelled(); return; }
    if (v === 'folder') { await exportFolder(ws); return; }
    if (v !== 'file') return;
  }
  if (S.building) await S.building;
  if (!live()) { cancelled(); return; }
  // ほかの人の教材を初めて保存する：作成者か、編集しているかを聞き、編集なら設定のファイルの metadata.edits に足す（format spec §7.3）
  if (!(await askEditRole(P, ws, live))) { if (!live()) cancelled(); else status(''); return; }
  status(T.saving);
  P.lastRefusal = null; P.lastTierA = null;
  let saveWarnings = [], uncovered = '';
  const CFG = FORMAT.CONFIG_FILE;
  let identity = null, cfgText = null;
  // 保存するものの版（memfs の revision）。保存の途中で編集があれば版が変わるので、終わっても「保存した」にしない
  let rev = ws.revision;
  const files = ws.snapshot();
  if (mode === 'new') {
    identity = { docId: newDocId(), derivedFrom: { docId: P.index.docId, sourceSha256: P.index.sourceSha256 } };
    // docId と metadata.derivedFrom だけを変える（ほかの項目はバイトのまま。kit/core/config-file.mjs）
    const old = files.has(CFG) ? new TextDecoder().decode(files.get(CFG)) : null;
    try { cfgText = updateConfig(old, { docId: identity.docId, metadata: configMerge({ derivedFrom: identity.derivedFrom }) }); }
    catch (e) { status(''); toast(String((e && e.message) || e), true); return; }
    files.set(CFG, new TextEncoder().encode(cfgText));
  }
  let html, index, deckMeta, tier, narrB = null;
  try {
    let a = await tierA(P.original, files, { identity, fonts: engine.fonts, fontSubset: () => fontSubsetLoader.subsetFont() });
    if (!live()) { cancelled(); return; }
    // 本文を直した（§9C.1）：本文だけを組み直して入れる（スライドは組み直さない）。本文に誤り（§9C.8）があれば保存しない
    if (!a.ok && a.code === 'article-changed') {
      const rs = await book.renderForSave();
      if (!live()) { cancelled(); return; }
      if (ws.revision !== rev) rev = null;   // 組んでいる間に編集があった：保存したものに入っていないかもしれない
      if (rs.errors) {
        status('');
        await ask({ title: T.book.saveErrTitle, kind: 'warn', body: [el('p', { id: 'book-save-errors', text: T.book.saveErrLead }), el('ul', {}, rs.errors.slice(0, 12).map((x) => el('li', { text: x.text })))], buttons: [{ id: 'ok', label: T.ok, pri: true }] });
        return;
      }
      a = await tierA(P.original, files, { identity, fonts: engine.fonts, fontSubset: () => fontSubsetLoader.subsetFont(), article: { html: rs.html } });
      if (!live()) { cancelled(); return; }
    }
    // 添付にライブの結果（参加者の記録。前のバージョンで取り込んだもの）を持つファイル：段 A は塊をそのまま残すので使わず、組み直す保存で外す（拡張 live §3）
    if (a.ok && liveResultsAttached(files)) a = { ok: false, code: 'live-results', reason: 'live session results under attachments/ are left out by rebuilding (live extension §3)' };
    // 編集の記録・強調の吹き出し・話者の名前を足すのに、ファイルのプレーヤーがそれを表示しない：知らせて、プレーヤーを新しくする保存（段 B の組み直し）を選べるようにする。
    // 選んだら段 A の結果を使わず、下の段 B の道（「スライドを再ビルドして保存します」とプレーヤーが変わる知らせ）をそのまま通る
    let updatePlayer = false;
    const noEdits = a.ok && editsNotShown(P, a), noLabels = a.ok && labelsNotShown(P, a), noNames = a.ok && namesNotShown(P, a);
    if (noEdits || noLabels || noNames) {
      const what = [noEdits && 'edits', noLabels && 'labels', noNames && 'names'].filter(Boolean);
      status('');
      const pl = P.index && P.index.player, canRebuild = !P.tierAOnly;
      const v = await ask({ title: T.oldPlayerTitle(what), kind: 'warn', body: [el('p', { id: 'old-player', text: T.oldPlayerBody(what) }),
        el('p', { id: 'old-player-which', cls: 'hint', text: T.oldPlayerWhich(pl && typeof pl === 'object' && typeof pl.name === 'string' ? playerLabel({ ...pl, version: String(pl.version ?? '') }) : T.oldPlayerNone) }),
        canRebuild ? el('p', { id: 'old-player-update', cls: 'hint', text: T.oldPlayerUpdateHint(what) }) : null],
      buttons: [{ id: 'cancel', label: T.cancel }, { id: 'save', label: T.save, pri: !canRebuild }, ...(canRebuild ? [{ id: 'update-player', label: T.oldPlayerUpdate, pri: true }] : [])] });
      if (!live()) { cancelled(); return; }
      if (v === 'update-player') updatePlayer = true;
      else if (v === 'save') { if (noEdits) P.oldPlayerKept = true; if (noLabels) P.labelsKept = true; if (noNames) P.namesKept = true; }
      else { status(''); return; }
      status(T.saving);
    }
    if (a.ok && !updatePlayer) {
      html = a.html; index = a.index; deckMeta = a.deckMeta; tier = 'A'; P.lastTierA = a.changes; if (typeof a.config === 'string') cfgText = a.config;
      // 字の補いのない新しい字（字体のファイルを持たない版のアプリ・どの字体にもない字）：断らずに保存し、画面の言葉で名指す（決めごと 3。保存の知らせにも）
      uncovered = (a.changes && a.changes.uncovered) || '';
      saveWarnings = (a.warnings || []).filter((w) => !w.startsWith(FONT_FALLBACK_WARN)).concat(uncovered ? [T.fontFallback(uncovered)] : []);
    }
    else {
      if (!updatePlayer) P.lastRefusal = { code: a.code, reason: a.reason };
      if (P.tierAOnly) { status(''); await ask({ title: T.tierAOnlyTitle, kind: 'warn', body: [el('p', { id: 'tier-a-only', text: T.tierAOnlySave(P.tierAOnly) }), el('pre', { cls: 'tech', text: `[${a.code}] ${a.reason}` })], buttons: [{ id: 'ok', label: T.ok, pri: true }] }); return; }
      // まだどこにも保存していない文書（AI の出力から作った・deck.html だけを開いた）は、この Studio が組んだものなので、組み直しても
      // 見え方は変わらない：聞かずに組み直す。テーマを変えただけ（原稿の違いが <html> の data-theme だけ）なら、そのわけだけを言う
      if (!((P.sourceOnly || P.neverSaved) && !P.handle && !P.saved)) {
        const why = updatePlayer ? 'player-update' : (await themeOnlyChange(P, a, files)) ? 'theme-changed' : a.code;
        const body = why === 'theme-changed' ? [el('p', { id: 'tier-b-why', text: T.tierBWhy(why) })]
          : [el('p', { id: 'tier-b-warn', text: T.tierBWarn }), el('p', { id: 'tier-b-why', cls: 'hint', text: T.tierBWhy(why, why === 'player-update' ? playerVersions(P) : undefined) }), el('p', { cls: 'hint', text: T.tierBGap })];
        const v = await ask({ title: T.tierBTitle, kind: why === 'theme-changed' ? undefined : 'warn', body,
          buttons: [{ id: 'cancel', label: T.cancel }, { id: 'rebuild', label: T.tierBGo, pri: true }] });
        if (v !== 'rebuild') { status(''); return; }
        if (!live()) { cancelled(); return; }
      }
      // 段 B は今の作業場所から組む：組み始めの版を保存するものの版にし、組んでいる間に編集があれば（混ざりうるので）「保存した」にしない
      rev = ws.revision;
      narrB = await ws.readText('narration.md', { max: READ_LIMITS.narration });
      if (ws.revision !== rev || !live()) { if (!live()) { cancelled(); return; } rev = null; }
      if (P.index.article || book.present()) await book.ensure();   // 本のある教材を作り直す（本の道具がページに要る）
      const r = await engine.exportPortable(S.deckFile, { carry: P.index, identity, originalNarration: P.narr0 });
      if (ws.revision !== rev) rev = null;
      // 組み直すと、ファイルのプレーヤーがこの Studio のものに替わる（format spec §4.1：保存の前に、どのプレーヤーが入るかを言う）。
      // 替わるかは exportPortable の playerChange だけで決める（名前が違うとき。同じプレーヤーの版の違いは聞かない）
      if (r.playerChange) {
        if (!live()) { cancelled(); return; }
        status('');
        const pc = r.playerChange;
        const go = await ask({ title: T.playerChangeTitle, kind: 'warn', body: [el('p', { id: 'player-change', text: T.playerChangeBody(playerLabel(pc.from), playerLabel(pc.to)) })],
          buttons: [{ id: 'cancel', label: T.cancel }, { id: 'save', label: T.playerChangeGo, pri: true }] });
        if (go !== 'save') return;
        if (!live()) { cancelled(); return; }
        status(T.saving);
      }
      html = r.html; index = r.index; deckMeta = r.deckMeta; tier = 'B';
    }
  } catch (e) { status(''); toast(T.saveFailed + ': ' + failText(e), true); return; }
  if (!live()) { cancelled(); return; }
  try {
    let h = mode === 'save' ? P.handle : null, wrote = false;
    if (h) {
      try {
        if (!(await hasPermission(h)) && !(await askPermission(h))) throw new Error(T.noPermission);
        if (!live()) throw cancelledError();                 // 権利の確認を待つ間に替わった
        await writeFile(h, html, live); wrote = true;
      } catch (e) { if (e && (e.name === 'AbortError' || e.name === 'Cancelled')) throw e; console.warn('[editor] cannot overwrite the file, asking where to save', e); h = null; }
    }
    if (!wrote) {
      if (!live()) throw cancelledError();
      const th = window.__APP_TEST && window.__APP_TEST.saveHandle;
      const name = mode === 'new' ? T.newLessonName(P.name) : P.name;
      // 保存先を選べないブラウザ（Safari・Firefox）：最初の保存のときに一度だけ、保存のたびにダウンロードに新しいファイルができることを言う（handoff #100 の 6）
      if (!th && !window.showSaveFilePicker && !downloadSaveTold()) {
        status('');
        const v = await ask({ title: T.dlSaveTitle, body: [el('p', { id: 'dl-save-note', text: T.dlSaveBody }), el('p', { cls: 'hint', text: T.dlSaveHint })],
          buttons: [{ id: 'cancel', label: T.cancel }, { id: 'save', label: T.dlSaveGo, pri: true }] });
        if (v !== 'save') return;
        if (!live()) throw cancelledError();
        downloadSaveRemember();
      }
      h = th ? (await writeFile(th, html, live), th) : await saveWithPicker(name, html, null, live);
      if (!live()) throw cancelledError();
      if (h) { P.handle = h; P.name = h.name; S.label = h.name; document.title = h.name + ' — Egatari Studio'; recentAdd(h); }
      else P.name = name;
    }
    // ここまでで書いた。この後の作業場所の書き込みと「保存した」は、今も同じ作業場所のときだけ（最後の確かめの後）
    if (!live()) throw cancelledError();
    // 新しい教材：作業場所の設定のファイルも新しい docId に（この後の保存も新しい教材に）。段 A が添付の一覧を揃えた設定のファイル（§3.3）も同じ。
    // 保存したものに入っているので、保存の途中で編集がなかったときは、この書き込みの後の版を保存した版とする
    if (cfgText) {
      const before = ws.revision;
      const wp = ws.writeText(CFG, cfgText, { live });
      if (rev !== null && before === rev) rev = ws.revision;
      await wp;
      if (!live()) throw cancelledError();
    }
    const clean = rev !== null && ws.markClean(rev);
    // 本当に保存した：このブラウザに残した変更を消す。保存の途中で編集があった：新しい元のファイルで残し直す
    if (keeper) { if (clean) keeper.saved(); else keeper.savedDirty(); }
    P.index = index; P.deckMeta = deckMeta; P.saved = html; P.original = html; P.lastTier = tier; P.sourceMatches = true; P.speakerLines = 0;
    // 最後に保存した状態（ファイル ▾ の「最後に保存した状態に戻す…」。元に戻すの履歴は保存しても消さない。handoff #86）：
    // 途中で編集がなければ今の中身（写さない）、あれば保存し始めたときの写し
    P.savedFiles = clean && ws.refs ? ws.refs() : files;
    P.saveWarnings = saveWarnings;
    // 段 A の元の口述原稿：保存したもの（保存の途中の編集は入れない）。段 B は組み始めの作業場所から組んだので、そのときのもの
    const nb = files.get('narration.md');
    P.narr0 = tier === 'A' ? (nb ? new TextDecoder().decode(nb) : null) : narrB;
    updateName();
    const mb = (html.length / 1048576).toFixed(1);
    status(tier === 'A' ? T.savedAtA(time(), mb) : T.savedAtB(time(), mb));
    if (!clean) console.warn('[editor] edited while saving: the newer edits are not in the saved file (still unsaved)');
    // 段 A の知らせ（音声も消した段階など）は警告の一覧に入れ、保存の知らせ（toast）にも件数を出す
    if (saveWarnings.length) { for (const w of saveWarnings) console.warn('[editor] save:', w); S.warn.push(...saveWarnings); showWarn(); }
    toast((h ? T.savedToast(P.name) : T.downloadedToast(P.name)) + (mode === 'new' ? T.newLessonToast : '') + (uncovered ? T.fontFallbackToast(uncovered) : '') + (saveWarnings.length ? T.saveWarned(saveWarnings.length) : ''), saveWarnings.length > 0);
    showNotice();
  } catch (e) {
    if (e && e.name === 'Cancelled') { cancelled(); return; }
    if (e && e.name !== 'AbortError') toast(String(e.message || e), true); status('');
  }
}

// ---------------------------------------------------------------- フォルダに書き出す（空のフォルダにだけ。npm run portable -- unpack と同じ中身）
async function exportFolder(ws = S.ws) {
  if (!ws) return;
  if (!window.showDirectoryPicker) { toast(T.noFolderPicker, true); return; }
  let dir;
  try { dir = (window.__APP_TEST && window.__APP_TEST.dirHandle) || await window.showDirectoryPicker({ id: 'motion-unpack', mode: 'readwrite' }); }
  catch (e) { if (e && e.name !== 'AbortError') toast(String(e.message || e), true); return; }
  if (!(await hasPermission(dir)) && !(await askPermission(dir))) { toast(T.noPermission, true); return; }
  try {
    const n = await writeToDirectory(dir, folderFiles(ws));
    status(T.unpackedAt(time(), n, dir.name));
    toast(T.unpackedToast(n, dir.name));
  } catch (e) { toast(e.code === 'not-empty' ? T.notEmpty(dir.name) : String(e.message || e), true); }
}

// ---------------------------------------------------------------- フォルダのデッキを持ち運べる 1 ファイルに書き出す
async function exportPortableFile() {
  if (!S.ws || S.portable) return;
  if (!(await leftoverGate('export'))) return;
  const ws0 = S.ws, g0 = S.gen;
  status(T.exporting);
  let r, before = null;
  try {
    before = await ws0.list().catch(() => null);   // 書き出す前の作業フォルダ（動画の窓が、書き出しの後に変更がないかを見る。下の S.lastExport）
    if (book.present()) await book.ensure();   // 本のある作業フォルダ（本の道具がページに要る）
    r = await engine.exportPortable(S.deckFile, { fromFolder: true });   // 作業フォルダからの書き出し：書き出しの印（exportedFrom、§3.1）を書く
  }
  catch (e) { status(''); toast(T.exportFailed + ': ' + failText(e), true); return; }
  const live = () => S.ws === ws0 && S.gen === g0;
  if (!live()) { status(''); toast(T.api.cancelled, true); return; }
  // ライブの結果（参加者の記録。kit/core/live-results.mjs）は Egatari ファイルにいつも入らない（拡張 live §3）。添付にある結果（前のバージョンで
  // 取り込んだもの）を外したときは、エクスポートの知らせに添える（添付の板の「ファイルの外に移す」で live-results/ へ移せる）
  const leftOut = r.stats && Array.isArray(r.stats.liveResultsLeftOut) ? r.stats.liveResultsLeftOut.length : 0;
  try {
    const name = exportName(r.index?.metadata?.title || titleOf(r.html), deckBase(), FORMAT.FILE_EXT);   // 教材の題名（egatari.json の題 ＞ <title>）、なければデッキの名前
    if (window.__APP_TEST) window.__APP_TEST.lastSaveName = name;
    const th = window.__APP_TEST && window.__APP_TEST.saveHandle;
    const h = th ? (await writeHandle(th, r.html, live), th) : await saveWithPicker(name, r.html, ws0.handle, live);
    if (!live()) throw cancelledError();
    // docId を初めて作ったときは、原稿のフォルダの設定のファイルに残す（次の書き出しでも同じ文書）。書き出しを書いた後、今も同じ作業場所のときだけ
    for (const [rel, text] of Object.entries(r.writes)) await ws0.writeText(rel, text, { live });
    status(T.exported(time(), (r.html.length / 1048576).toFixed(1)));
    toast((h ? T.portableExportedToast : T.downloadedToast(name)) + (leftOut ? ' · ' + T.liveResultsLeftOut(leftOut) : ''));
    S.lastExport = { ws: ws0, sig: await exportedSig(ws0, before, [...Object.keys(r.writes), ...(h ? await relIn(ws0, h) : [])]), name: h ? h.name || name : name };
    return true;
  } catch (e) {
    if (e && e.name === 'Cancelled') { status(''); toast(T.api.cancelled, true); return; }
    if (e && e.name !== 'AbortError') toast(String(e.message || e), true); status('');
  }
}

// 動画（MP4）にする…の窓が、エクスポートの後に変更がないかを見る印：書き出しの後の作業フォルダの中身の印（signature）。
// 組み直した回数（S.builds）では見ない：書き出しが自分で書いたもの（作業フォルダに保存した .ega.html、初めて作った docId の egatari.json）を
// 外での変更の見張り（startPoll）が見つけて組み直すので、回数は作成者が何も変えなくても増える（込んだ macOS では窓を開く前に増えた）。
// 書き出しの前と後で、書き出しが書いたもの（own）のほかに変わったものがあれば（書き出しの間の変更）null（もう一度エクスポートを求める）
async function exportedSig(ws, before, own) {
  if (!before) return null;
  try {
    const after = await ws.list(), skip = new Set(own);
    const rest = (l) => signature({ files: new Map([...l.files].filter(([rel]) => !skip.has(rel))) });
    return rest(before) === rest(after) ? signature(after) : null;
  } catch { return null; }
}
// 保存した先（ファイルのハンドル）が作業フォルダの中なら、その中のパス（[rel]）。外・調べられないなら []
async function relIn(ws, h) {
  try { const p = ws.handle && ws.handle.resolve ? await ws.handle.resolve(h) : null; return p ? [p.join('/')] : []; } catch { return []; }
}

// ---------------------------------------------------------------- 「エクスポート ▸」→「動画（MP4）にする…」（#131）
// 動画はブラウザの中では作らない。Google Colab のノート（colab/egatari-video.ipynb）に .ega.html を上げてもらう案内の窓。
// 主のボタン：1 ファイルで保存していない変更があれば「保存して Colab を開く」、作業フォルダでこの作業場所からまだエクスポートしていない
// （またはその後に作業フォルダの中身が変わった）なら「Egatari ファイルに保存して Colab を開く」、どちらでもなければ「Colab を開く」。保存・エクスポートの後に新しいタブで開く
async function mp4Need() {
  if (S.portable) return S.ws && S.ws.dirty ? 'save' : 'open';
  const x = S.lastExport;
  if (!x || x.ws !== S.ws || !x.sig) return 'export';
  try { return signature(await S.ws.list()) === x.sig ? 'open' : 'export'; } catch { return 'export'; }
}
async function mp4Name() {
  if (S.portable && S.portable.name) return S.portable.name;
  if (!S.portable && S.lastExport && S.lastExport.ws === S.ws && S.lastExport.name) return S.lastExport.name;
  return exportName(await colabTitle(), deckBase(), FORMAT.FILE_EXT);
}
function openColabVideo() {
  const url = colabVideoUrl();
  if (window.__APP_TEST) window.__APP_TEST.lastColabOpen = url;
  const w = window.open(url, '_blank');
  if (w) { try { w.opener = null; } catch { /* 別のオリジン */ } return; }
  // ポップアップが止められた（保存・ファイルを選ぶ画面のあとは、押した操作が切れていることがある）：リンクを押してもらう
  ask({ title: T.mp4Title, body: [el('p', { id: 'mp4-blocked', text: T.mp4Blocked }), el('p', {}, [el('a', { id: 'mp4-link', href: url, target: '_blank', rel: 'noopener', text: T.mp4Link })])],
    buttons: [{ id: 'cancel', label: T.close }] });
}
async function mp4Dialog() {
  if (!S.ws) return;
  const need = await mp4Need(), stale = (S.stale || []).length;
  const v = await ask({ title: T.mp4Title,
    body: [el('p', { id: 'mp4-lead', text: T.mp4Lead(await mp4Name()) }), stale ? el('p', { id: 'mp4-stale', cls: 'note', text: T.mp4Stale(stale) }) : null],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'go', label: need === 'save' ? T.mp4SaveOpen : need === 'export' ? T.mp4ExportOpen : T.mp4Open, pri: true }] });
  if (v !== 'go') return;
  if (need === 'save') { await savePortable('save'); if (!S.portable || S.ws.dirty) return; }
  else if (need === 'export') { if (!(await exportPortableFile())) return; }
  openColabVideo();
}

// ---------------------------------------------------------------- 再生専用（学生に配る形）を書き出す（kit/core/portable.mjs の playOnly、§3.7）
// 1 ファイル：保存したもの（P.original）から。保存していない変更があれば、先に保存を求める。作業フォルダ：1 ファイルに組んでから
// room：授業の部屋（拡張 live。app/live-panel.js が作る、鍵を含む完全なもの）。あれば派生に CSP の <meta> と再生器を足す（kit/core/live.mjs）
async function exportPlayOnlyFile(room = null, opts = {}) {
  if (!S.ws) return;
  const ws0 = S.ws, g0 = S.gen, P = S.portable;
  const live = () => S.ws === ws0 && S.gen === g0;
  if (P && ws0.dirty) { toast(T.playOnlyUnsaved, true); return; }
  if (!(await leftoverGate('export'))) return;
  if (!live()) return;
  status(T.exporting);
  let html, name, writes = {}, srcSha = null;
  try {
    ({ html, name, writes, srcSha } = await playOnlyCopy());
    // 教材の版（sourceSha256）も拡張に入れる：質問を教材のその版に結び付ける（再生専用の deck-meta からは消えるため）
    if (room) html = addLive(html, { ...room, ...(typeof srcSha === 'string' ? { sourceSha256: srcSha } : {}) }, liveRuntime(LIVE_POLICY_SRC, LIVE_JS));
  } catch (e) { status(''); toast(T.exportFailed + ': ' + failText(e), true); return; }
  if (!live()) { status(''); toast(T.api.cancelled, true); return; }
  // ライブ付き：題名の側に印（「題名（ライブ 10-30）.play.ega.html」。日付はライブの開始の日、この端末の時間帯）。拡張子は変えない
  name = (name.toLowerCase().endsWith(FORMAT.FILE_EXT) ? name.slice(0, -FORMAT.FILE_EXT.length) : name.replace(/\.html?$/i, '')) + (room ? liveMark(room) : '') + FORMAT.PLAY_EXT;
  if (window.__APP_TEST) window.__APP_TEST.lastSaveName = name;
  try {
    const th = window.__APP_TEST && window.__APP_TEST.saveHandle;
    const h = th ? (await writeHandle(th, html, live), th) : await saveWithPicker(name, html, P ? null : ws0.handle, live);
    if (!live()) throw cancelledError();
    for (const [rel, text] of Object.entries(writes)) await ws0.writeText(rel, text, { live });   // 作業フォルダ：初めて作った docId を残す
    status(T.exported(time(), (html.length / 1048576).toFixed(1)));
    toast(h ? (room ? (opts.oneWay ? T.playOnlyLiveSetupToast(room.room) : T.playOnlyLiveToast(room.room)) : T.playOnlyToast) : T.downloadedToast(name));
  } catch (e) {
    if (e && e.name === 'Cancelled') { status(''); toast(T.api.cancelled, true); return; }
    if (e && e.name !== 'AbortError') toast(String(e.message || e), true); status('');
  }
}

// 再生専用の写しを作る（参加者用と LMS 用で同じ）。1 ファイル：保存したもの（P.original）から。作業フォルダ：1 ファイルに組んでから（docId を初めて作ったら writes に）
// 返すもの：{html, name（1 ファイルの書き出しと同じ名前。拡張子は FORMAT.FILE_EXT）, title, writes, srcSha}
async function playOnlyCopy() {
  const P = S.portable;
  if (P) return { html: playOnly(P.original), name: P.name, title: (P.index && P.index.metadata && P.index.metadata.title) || '', writes: {}, srcSha: P.index && P.index.sourceSha256 };
  if (book.present()) await book.ensure();
  const r = await engine.exportPortable(S.deckFile, {});
  const title = r.index?.metadata?.title || titleOf(r.html);
  return { html: playOnly(r.html), name: exportName(title, deckBase(), FORMAT.FILE_EXT), title, writes: r.writes, srcSha: r.index && r.index.sourceSha256 };
}

// ---------------------------------------------------------------- LMS 用（SCORM 1.2）にエクスポート（kit/core/scorm.mjs、spec bindings/scorm12.md）
// 再生専用の写しをそのまま index.html にし、imsmanifest.xml を足した zip をダウンロードする。保存していない変更の扱いは参加者用（再生専用）と同じ
// 完了の決まり（metadata.completion）は窓で平たい言葉にして見せる（作業フォルダは設定のファイル、1 ファイルは索引の metadata。組み立てが deck-meta に写すものと同じ）
function scormRuleText(c) {
  const r = completionRule(c);
  return T.scormRule(r.kind, r.percent, r.played, book.present());
}
async function scormExport() {
  if (!S.ws) return;
  if (S.portable && S.ws.dirty) { toast(T.scormUnsaved, true); return; }
  let meta = null;
  try { const c = JSON.parse((await S.ws.readText(FORMAT.CONFIG_FILE, { max: READ_LIMITS.json })) || 'null'); if (c && typeof c.metadata === 'object') meta = c.metadata; } catch { meta = null; }
  if (!meta && S.portable) meta = S.portable.index.metadata || null;
  // 確認問題（パーツの問い）を完了の条件にするか（metadata.completion.checks、format spec §9.2）。始めは設定のファイルの値。
  // 選んだものを LMS 用の写しの deck-meta に書く（scormPackage の checks）。作業フォルダでは設定のファイルにも残す（次も同じ選択から）
  const cur = completionRule(meta && meta.completion).checks || 'none';
  const checks = el('select', { id: 'scorm-checks' }, ['none', ...CHECKS].map((x) => el('option', { value: x, text: T.scormChecks[x] })));
  checks.value = cur;
  const v = await ask({ title: T.scormTitle,
    body: [el('p', { id: 'scorm-lead', text: T.scormLead }), el('p', { id: 'scorm-rule', text: scormRuleText(meta && meta.completion) }),
      el('p', { id: 'scorm-checks-row' }, [el('label', { for: 'scorm-checks', text: T.scormChecksLabel }), ' ', checks]),
      el('p', { cls: 'hint', id: 'scorm-hint', text: T.scormHint })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'download', label: T.scormGo, pri: true }] });
  if (v !== 'download') return;
  const pick = checks.value === 'none' ? null : checks.value;
  const ws0 = S.ws, g0 = S.gen;
  const live = () => S.ws === ws0 && S.gen === g0;
  if (!S.portable && pick !== (cur === 'none' ? null : cur)) {
    // 作業フォルダ：設定のファイルの metadata.completion.checks を書き換える（ほかの項目はバイトのまま。規則が checks だけなら completion ごと消す）
    const c = meta && meta.completion && typeof meta.completion === 'object' ? meta.completion : {};
    const rest = Object.keys(c).filter((k) => k !== 'checks');
    try {
      const CFG = FORMAT.CONFIG_FILE;
      const completion = pick ? configMerge({ checks: pick }) : rest.length ? configMerge({ checks: undefined }) : undefined;
      await ws0.writeText(CFG, updateConfig(await ws0.readText(CFG, { max: READ_LIMITS.json }), { metadata: configMerge({ completion }) }), { live });
    } catch (e) { toast(String((e && e.message) || e), true); return; }
    if (!live()) return;
  }
  if (!(await leftoverGate('export'))) return;
  if (!live()) return;
  status(T.exporting);
  let pkg, name, writes;
  try {
    const c = await playOnlyCopy();
    writes = c.writes;
    pkg = scormPackage(c.html, { checks: pick });
    const base = c.name.toLowerCase().endsWith(FORMAT.FILE_EXT) ? c.name.slice(0, -FORMAT.FILE_EXT.length) : c.name.replace(/\.html?$/i, '');
    name = asciiPackageName([base, pkg.title], pkg.docId, SCORM_EXT);   // ASCII の名前だけ（handoff #124）：ファイルの名前 → 題 → egatari-<docId の頭 8 字>
  } catch (e) { status(''); toast(T.exportFailed + ': ' + (e && T.scormRefused[e.code] ? T.scormRefused[e.code] : failText(e)), true); return; }
  if (!live()) { status(''); toast(T.api.cancelled, true); return; }
  try {
    for (const [rel, text] of Object.entries(writes)) await ws0.writeText(rel, text, { live });   // 作業フォルダ：初めて作った docId を残す
  } catch (e) { status(''); toast(String((e && e.message) || e), true); return; }
  if (window.__APP_TEST) window.__APP_TEST.lastSaveName = name;
  download(name, pkg.zip, 'application/zip');
  status(T.exported(time(), (pkg.zip.length / 1048576).toFixed(1)));
  toast(T.scormToast(name));
}

function liveMark(room) {
  const t = Date.parse((room.window && room.window.from) || '');
  if (!isFinite(t)) return '';
  const d = new Date(t), pad = (n) => String(n).padStart(2, '0');
  return T.liveMark(`${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
}
// 「ファイル ▾」→「書き出し ▸」→「参加者用（再生のみ）…」：窓に「ライブ（質問・投票）を付ける」。付けたら、ライブの設定（app/live-panel.js）を同じ窓に出す
async function participantExport() {
  if (!S.ws) return;
  if (S.portable && S.ws.dirty) { toast(T.playOnlyUnsaved, true); return; }
  const box = el('div', { id: 'play-live-box', hidden: '' });
  const cb = el('input', { type: 'checkbox', id: 'play-live' });
  let liveOpening = false;
  cb.addEventListener('change', async () => {
    box.hidden = !cb.checked;
    $('dlg').classList.toggle('wide', cb.checked);
    // 入れて・外して・また入れたとき、読み込みの途中の 2 度目の open で、入力の途中の欄を作り直さない
    if (cb.checked && !box.firstChild && !liveOpening) { liveOpening = true; liveHost = box; try { await livePanel.open(); } finally { liveOpening = false; } }
  });
  let v;
  try {
    v = await ask({ title: T.playTitle, body: [el('p', { id: 'play-lead', text: T.playLead }), el('label', { cls: 'confirm', id: 'play-live-label' }, [cb, el('span', { text: T.playLive })]), box],
      buttons: [{ id: 'cancel', label: T.cancel }, { id: 'export', label: T.playGo, pri: true }],
      validate: async (id) => id !== 'export' || !cb.checked || livePanel.ready() });
  } finally { liveHost = null; }
  if (v !== 'export') return;
  let room = null;
  if (cb.checked) { room = await livePanel.prepare(); if (!room) return; }
  await exportPlayOnlyFile(room, room ? { oneWay: livePanel.oneWay() } : {});
}

// ---------------------------------------------------------------- ファイルの情報…（タイトル・作成者・著作権・ライセンス・クレジット・添付）
// 設定のファイル（egatari.json の metadata）から読み、ここで書き換える（handoff #88。入力から値にするのは app/file-info.js）。
// 1 ファイルで設定のファイルになければ索引の metadata。書く先はどちらも作業場所の egatari.json：作業フォルダはすぐに、
// Egatari ファイルはメモリの上の作業場所に書くので「保存していない変更」になり、次の保存でファイルに入る（索引と deck-meta は組み直しで）
let INFO = null;
async function readInfo() {
  let m = null, castSize = null, castFix = false;
  try {
    const c = JSON.parse((await S.ws.readText(FORMAT.CONFIG_FILE, { max: READ_LIMITS.json })) || 'null');
    if (c && typeof c.metadata === 'object') m = c.metadata;
    // キャラクターの大きさ（拡張 cast の size、extensions/cast.md §2・§2.4）：設定のファイルの extensions.cast に form: face があるときだけ選べる
    // （band では効かない。cast のない設定には書かない：size だけの cast は誤りになる）。知らない値は小として見せる（品質チェックが castInvalid で知らせる）
    const cc = c && c.extensions && typeof c.extensions === 'object' ? c.extensions.cast : null;
    if (cc && typeof cc === 'object' && !Array.isArray(cc) && cc.form === 'face') {
      const okSize = Object.prototype.hasOwnProperty.call(CAST_SIZES, cc.size);
      castSize = okSize ? cc.size : 'small';
      castFix = !okSize && Object.prototype.hasOwnProperty.call(cc, 'size');   // 知らない値：保存で選んだ値に書き直す
    }
  } catch { m = null; }
  if (!m && S.portable) m = S.portable.index.metadata || null;
  const R = rightsOf(m || {});
  // ほかの人のファイルを直している（初めての保存の問いで「いいえ」と答えた。#31）なら、作成者の欄に 1 行を添える
  const P = S.portable, role = P ? (P.editRole || editRoleKnown(P.index.docId)) : null;
  // 形式の版（ファイルの version。作業フォルダはこの Studio が書く版）と、作った Studio（ファイルの generator.version。作業フォルダはこの Studio）
  const ix = S.portable ? S.portable.index : null;
  const v = ix && ix.version && Number.isInteger(ix.version.major) ? ix.version : FORMAT_VERSION;
  const gen = ix && ix.generator && typeof ix.generator.version === 'string' ? ix.generator.version : null;
  return { ...R, md: m && typeof m === 'object' ? m : {}, castSize, castFix, deckTitle: S.base ? titleOf(S.base) : '', other: role === 'other', format: T.infoFormat(FORMAT.DISPLAY_NAME, `${v.major}.${Number.isInteger(v.minor) ? v.minor : 0}`, snapshotText(RES.specSnapshot)),
    studio: S.portable ? (gen ? T.infoMadeWith(gen) : T.infoMadeUnknown) : T.infoThisStudio(RES.version) };
}
// 仕様の写しの版：文字列（"WD 2026-10-24"）か {status|stage, date}。なければ null（形式は「Egatari 1.0」だけ）
function snapshotText(sn) {
  if (!sn) return null;
  if (typeof sn === 'string') return specTagKind(sn.trim()) === 'release' ? null : sn.trim() || null;   // 仕様のリリース（v1.0.0）は版の数字（Egatari 1.0）で足りる。途中の版（wd-*）だけ添える
  if (typeof sn === 'object') { const st = sn.status || sn.stage || '', d = sn.date || ''; return `${st} ${d}`.trim() || null; }
  return null;
}
// ライセンスの選択（SPDX の名前で保存。「付けない」は license を書かない）と、その他の名前の欄。choices：見せる SPDX の名前（既定はすべて）
function licenseSelect(id, cur, choices = LICENSES.map((x) => x.id)) {
  const c = licenseChoice(cur);
  const sel = el('select', { id }, [
    ...LICENSES.filter((x) => choices.includes(x.id)).map((x) => el('option', { value: x.id, text: x.label })),
    el('option', { value: 'none', text: T.infoLicNone }), el('option', { value: 'other', text: T.infoLicOther })]);
  sel.value = c.choice;
  const other = el('input', { type: 'text', id: id + '-other', maxlength: '200', placeholder: T.infoLicOtherPh, 'aria-label': T.infoLicOther, autocomplete: 'off' });
  other.value = c.other;
  other.hidden = sel.value !== 'other';
  sel.addEventListener('change', () => { other.hidden = sel.value !== 'other'; if (!other.hidden) other.focus(); });
  return { sel, other };
}
function infoSection() {
  const R = INFO || {};
  const md = R.md || {};
  const field = (id, label, node) => [el('label', { for: id, text: label }), node];
  const title = el('input', { type: 'text', id: 'info-title', maxlength: '300', placeholder: R.deckTitle || '' });
  title.value = typeof md.title === 'string' ? md.title : '';
  const creators = el('textarea', { id: 'info-creators', rows: '3' });
  creators.value = (R.creators || []).join('\n');
  const copyright = el('input', { type: 'text', id: 'info-copyright', maxlength: '300' });
  copyright.value = R.copyright || '';
  const lic = licenseSelect('info-license', R.license);
  const attribution = el('input', { type: 'text', id: 'info-attribution', maxlength: '300' });
  attribution.value = R.attribution || '';
  // キャラクターの大きさ（form: face のファイルだけ）
  let castSize = null;
  if (R.castSize) {
    castSize = el('select', { id: 'info-cast-size', 'aria-describedby': 'info-cast-size-help' },
      [['small', T.infoCastSmall], ['medium', T.infoCastMedium], ['large', T.infoCastLarge]].map(([v, t]) => el('option', { value: v, text: t })));
    castSize.value = R.castSize;
  }
  const error = el('p', { id: 'info-error', cls: 'note bad', role: 'alert' });
  error.hidden = true;
  let sent = null;   // 保存で送った欄の値（replaceInfo が、保存の途中で直した欄を移すため）
  const form = el('form', { id: 'info-form', cls: 'info-form' }, [
    ...field('info-title', T.infoFTitle, title),
    ...field('info-creators', T.infoFCreators, creators),
    R.other && R.creators && R.creators.length ? el('p', { id: 'info-other-creator', cls: 'hint', text: T.infoOtherCreator(R.creators.join(EN ? ', ' : '、')) }) : null,
    ...field('info-copyright', T.infoFCopyright, copyright),
    ...field('info-license', T.infoFLicense, lic.sel), lic.other,
    el('p', { id: 'info-license-help', cls: 'hint', text: T.infoLicHelp }),
    ...field('info-attribution', T.infoFAttribution, attribution),
    ...(castSize ? [...field('info-cast-size', T.infoFCastSize, castSize), el('p', { id: 'info-cast-size-help', cls: 'hint', text: T.infoCastSizeHelp })] : []),
    error,
    el('div', { cls: 'row' }, [
      el('button', { type: 'button', id: 'info-cancel', text: T.cancel, onclick: () => { replaceInfo(); } }),
      el('button', { type: 'submit', id: 'info-save', cls: 'pri', text: T.save })]),
  ]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    sent = infoValues(panel);
    saveInfo({ title: title.value, creators: creators.value, copyright: copyright.value, license: lic.sel.value, other: lic.other.value, attribution: attribution.value, castSize: castSize ? castSize.value : null }, error, sent);
  });
  const panel = el('div', { id: 'info-panel' }, [
    el('p', { cls: 'hint', text: T.infoLead }),
    form,
    el('p', { id: 'info-format', text: R.format || '' }),
    el('p', { id: 'info-studio', text: R.studio || '' }),
    el('p', { cls: 'hint', id: 'info-player', text: T.infoPlayer }),
  ]);
  panel.__gen = S.gen;
  panel.__start = infoValues(panel);   // 作ったときの値（入力の途中かを見る）
  // 試験の手がかり：欄を作った回数と、作らせた所（呼び出しの 2 段上まで）
  infoRuns.built++; infoRuns.by.push(String(new Error().stack || '').split('\n').slice(2, 4).map((x) => x.trim().replace(/^at /, '').replace(/\(?https?:\/\/[^/]+\//, '(')).join(' < ').slice(0, 160));
  return panel;
}
// 欄の値（id → 値）
function infoValues(panel) {
  const v = {};
  for (const x of panel.querySelectorAll('#info-form input, #info-form textarea, #info-form select')) if (x.id) v[x.id] = x.value;
  return v;
}
// 入力の途中か：作ったときから値が変わったか、欄の中にフォーカスがある
function infoEditing(panel) {
  if (panel.contains(document.activeElement)) return true;
  const a = panel.__start || {}, b = infoValues(panel);
  return Object.keys(b).some((k) => a[k] !== b[k]);
}
// 情報の欄を、今の INFO で描き直す（キャンセル・保存の後）。
// carry：保存で送った値。保存の途中でさらに直した欄は、その値を新しい欄に移す（作り直しで消さない）。フォーカスのあった欄にフォーカスを戻す
function replaceInfo(carry = null) {
  const old = $('info-panel');
  if (!old) return;
  const now = infoValues(old), a = document.activeElement, focused = a && old.contains(a) ? a.id : null;
  const panel = infoSection();
  if (carry) {
    for (const [id, v] of Object.entries(now)) {
      const x = panel.querySelector('#' + CSS.escape(id));
      if (x && id in carry && carry[id] !== v) { x.value = v; if (x.tagName === 'SELECT') x.dispatchEvent(new Event('change')); }
    }
  }
  old.replaceWith(panel);
  if (focused) { const f = panel.querySelector('#' + CSS.escape(focused)); if (f) f.focus(); }
}
// 情報を読み直す。読むのが重なったら、最後に始めたものだけを INFO にする（後から終わった古い読みで戻さない）
let infoReads = 0;
async function loadInfo() {
  const seq = ++infoReads;
  const r = await readInfo();
  if (seq === infoReads) INFO = r;
}
// 保存：入力を metadata の値にし（app/file-info.js）、変わった項目だけを egatari.json に書く（ほかの項目はバイトのまま。kit/core/config-file.mjs）
async function saveInfo(form, error, sent = null) {
  if (!S.ws) return;
  if (earlierWhy()) { toast(earlierWhy(), true); return; }
  if (S.portable && S.portable.readOnly) { toast(T.readOnlyNoEdit, true); return; }
  const R = INFO || {};
  const r = fileInfoPatch(form, R.md);
  if (r.error) {
    error.textContent = r.error === 'license-empty' ? T.infoLicEmpty : T.infoLicFormat; error.hidden = false;
    const o = $('info-license-other'); if (o) o.focus();
    return;
  }
  error.hidden = true;
  const patch = changedOnly(R.md, r.patch);
  // キャラクターの大きさ：変えたときだけ extensions.cast.size を書く（小は既定なので項目を消す）。場所が変わるので組み直す（tier B の直し。§2.3 Edits）
  const castSize = R.castSize && form.castSize && (form.castSize !== R.castSize || R.castFix) && Object.prototype.hasOwnProperty.call(CAST_SIZES, form.castSize) ? form.castSize : null;
  if (Object.keys(patch).length || castSize) {
    // Egatari ファイルは、ほかの編集と同じに、最初の変更の前に権利の表示を確かめる（改変を認めないライセンスなど。format spec §7.3）
    if (S.portable && !(await ensureRights())) return;
    const ws = S.ws, g = S.gen, live = () => S.ws === ws && S.gen === g;
    const CFG = FORMAT.CONFIG_FILE;
    try {
      const text = updateConfig(await ws.readText(CFG, { max: READ_LIMITS.json }), {
        ...(Object.keys(patch).length ? { metadata: configMerge(patch) } : {}),
        ...(castSize ? { extensions: configMerge({ cast: configMerge({ size: castSize === 'small' ? undefined : castSize }) }) } : {}) });
      await ws.writeText(CFG, text, { live });
    } catch (e) { toast(String((e && e.message) || e), true); return; }
    if (!live()) return;
    await rebuild('save');
    updateName();
    if (!live()) return;
    await loadInfo();
  }
  replaceInfo(sent);
  toast(T.infoSaved);
}
// 2 度押し（ダブルクリック・遅い端末での押し直し）で開き直さない：開いている途中か、同じファイルの欄が開いていれば、そのままにする。
// 後から終わった 2 度目の描き直しが、入力の途中の欄を作り直して消していた（CI の遅いランナーで test-app-file-info が 4 度落ちた）
let infoOpening = false;
// 試験の手がかり：開いた・止めた回数と、開き直したわけ（__APP_TEST.infoRuns）
// kept：添付の板の描き直しで、入力の途中の欄をそのままにした回数
const infoRuns = { ran: 0, busy: 0, open: 0, why: [], built: 0, by: [], kept: 0 };
async function lessonInfo() {
  if (!S.ws) return;
  if (earlierWhy()) { toast(earlierWhy(), true); return; }
  if (S.portable && S.portable.readOnly) { toast(T.readOnlyNoEdit, true); return; }
  const n = infoRuns;
  if (infoOpening) { n.busy++; return; }
  const open = $('info-panel');
  if (open && !$('panel').hidden && open.__gen === S.gen) { n.open++; return; }
  n.ran++; n.why.push(open ? (($('panel').hidden ? 'hidden' : '') + (open.__gen !== S.gen ? 'gen ' + open.__gen + '→' + S.gen : '')) : 'none');
  infoOpening = true;
  try {
    await loadInfo();
    await attach.open();
  } finally { infoOpening = false; }
}

// ---------------------------------------------------------------- スライド ▾（挿入・複製・削除・修正）
// 対象のスライド：一覧を開いていれば選んだもの、閉じていればプレビューに出ている枚
function slideAt() {
  const n = (S.slides || []).length;
  if (!n) return null;
  const s = slidesPanel.selected();
  if (s !== null) return s;
  const i = S.pos && Number.isFinite(S.pos.i) ? S.pos.i : 0;
  return Math.min(Math.max(0, i), n - 1);
}
// スライドの挿入…：雛形から（kit/core/slide-ops.mjs の雛形）か、チャットの AI に書いてもらう（app/llm.js）。対象のスライドの後ろに
async function insertDialog() {
  const why = await slideGuard();
  if (why) { toast(why, true); return; }
  const at = slideAt(), s = at === null ? null : S.slides[at];
  const pick = (id) => () => $('dlg').close(id);
  const v = await ask({ title: T.insertTitle, body: [
    el('p', { id: 'insert-lead', text: T.insertLead(at === null ? 0 : at + 1, s ? s.heading || '' : '') }),
    el('div', { id: 'insert-choices', cls: 'choices-grid' }, [
      el('h3', { text: T.sl.fromTpl }),
      el('div', { cls: 'row tpl-row' }, TEMPLATES.map((k) => el('button', { type: 'button', id: 'insert-' + k, text: T.sl.tpl[k], onclick: pick('tpl:' + k) }))),
      el('h3', { text: llm.texts.method }),
      el('div', { cls: 'row' }, [el('button', { type: 'button', id: 'insert-ai', cls: 'pri', text: T.sl.byAi, onclick: pick('ai') })]),
    ])],
  buttons: [{ id: 'cancel', label: T.cancel }] });
  if (v === 'ai') llm.insertWithAi(at);
  else if (v.startsWith('tpl:')) await slidesPanel.add(v.slice(4), at);
}

// ---------------------------------------------------------------- しおり（format spec §8.0、Player P4.3）：スライド ▾ の「しおりを付ける…」・「しおりの名前を変更…」・「しおりを外す」
// 対象のスライド（slideAt）の <section> の data-bookmark を、スライドの操作と同じ流れ（slidesPanel.apply：読んだときのままか確かめて書き、元に戻せる）で書く
function bookmarkOf(i) { const s = (S.slides || [])[i]; return s ? bookmarkName(s.bookmark) : ''; }
function syncBookmarkItems() {
  const i = slideAt(), cur = i === null ? '' : bookmarkOf(i);
  $('b-bookmark').textContent = cur ? T.bmRenameCmd : T.bmAddCmd;
  $('b-bookmark-del').hidden = !cur;
}
function setBookmarkAt(i, name) {
  return slidesPanel.apply(async (b, slides) => {
    if (!slides[i]) return null;
    const deck = setBookmark(b.deck, i, name);
    if (deck === b.deck) return null;
    return { deck, narr: b.narr, man: b.man, at: i, undoAt: i, label: T.bmUndo, done: null };
  });
}
async function bookmarkDialog() {
  const i = slideAt();
  if (i === null) { toast(T.noSlide, true); return; }
  const cur = bookmarkOf(i);
  const input = el('input', { type: 'text', id: 'bookmark-name', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': 'bookmark-desc' });
  // 既定の名前：そのスライドの見出しを 20 字で切ったもの（見出しのないスライドは「スライド 3」）。ほかのスライドのしおりと同じなら後ろに番号（bookmarkDefault）
  const taken = (S.slides || []).filter((s, j) => j !== i).map((s) => bookmarkName(s.bookmark)).filter(Boolean);
  input.value = cur || bookmarkDefault((S.slides[i] && S.slides[i].heading) || T.bmDefault(i + 1), taken);
  // 名前は空でなく 20 字（code point）まで。合わなければ閉じない
  const good = () => { const n = bookmarkName(input.value); return !!n && bookmarkLength(n) <= BOOKMARK_MAX; };
  input.addEventListener('input', () => input.setAttribute('aria-invalid', good() ? 'false' : 'true'));
  const v = await ask({ title: T.bmTitle, body: [el('label', { for: 'bookmark-name', text: T.bmField }), input, el('p', { id: 'bookmark-desc', cls: 'hint', text: T.bmDesc })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'ok', label: T.bmGo, pri: true }],
    validate: (id) => { if (id !== 'ok' || good()) return true; input.setAttribute('aria-invalid', 'true'); input.focus(); return false; } });
  if (v !== 'ok') return;
  await setBookmarkAt(i, bookmarkName(input.value));
}

// ---------------------------------------------------------------- プレビュー ▾：表示のモード（スライドショー・動画）と、先のステップを薄く見せる選び。選びと動画はプレビューを ?mode= で読み込み直す
// スライドショーは全画面にもする（f と同じ）。発表は保存した .ega.html をブラウザで開いて行う
// 先のステップを薄く見せる（内部の名前は lecture。?mode=lecture）はスライドショーの入／切の選び：モードの選びはスライドショーのまま、選びに印
function setPreviewMode(mode) {
  if (mode === 'learn') mode = 'talk';   // 前の版の learn（自習）はなくなった：talk の再生（Player P1）
  const was = S.previewMode || 'talk';
  S.previewMode = mode;
  $('b-full').setAttribute('aria-checked', mode !== 'video' ? 'true' : 'false');
  $('b-videomode').setAttribute('aria-checked', mode === 'video' ? 'true' : 'false');
  $('b-lecturemode').setAttribute('aria-checked', mode === 'lecture' ? 'true' : 'false');
  $('viewer').dataset.mode = mode;
  status(mode === 'talk' ? '' : T.modeOn[mode]);
  if (was !== mode && S.base && S.allowed) loadFrame();
}
function fullScreen() { const f = $('preview'); (f.requestFullscreen ? f.requestFullscreen() : Promise.reject()).then(() => f.focus(), () => toast(T.noFullscreen, true)); }

// ---------------------------------------------------------------- 新規作成…：チャットの AI に書いてもらう（app/llm.js）。白紙とスライドの形のテンプレートは新規作成から外した
// （テンプレートはスライドの挿入に残す。作業フォルダの新しいデッキはコマンドの npm run new）
async function newChoice() { await llm.newWithAi(); }   // 引数なし：サンプルから始めない
// Claude Code・Cowork で作る人への案内の行き先（説明のページか README かは未定。ここだけを直す）
const WITH_CLAUDE_URL = 'https://github.com/egatari/egatari-studio/blob/main/docs/' + (EN ? 'with-claude.md' : 'with-claude.ja.md');
// スタート画面のプライバシーの注記のリンク（何をどこへ送信するかの一覧。handoff #113）
const PRIVACY_URL = 'https://github.com/egatari/egatari-studio/blob/main/docs/' + (EN ? 'privacy.md' : 'privacy.ja.md');

// ---------------------------------------------------------------- つなぎ
applyTexts();
document.querySelector('#top .brand').title = T.brand;
// 版の案内（凍結した写し /vX.Y.Z/ の知らせ・根の前の版の一覧。サイトの versions.json があるときだけ）
mountVersionUi({ version: RES.version, lang: EN ? 'en' : 'ja' });
$('w-open').onclick = async () => { const h = await pickFolder(); if (h) openFolder(h); };
$('b-open').onclick = async () => { const h = await pickFolder(); if (h) openFolder(h); };
$('w-new').onclick = () => newChoice().catch((e) => toast(String(e.message || e), true));
$('b-new').onclick = () => newChoice().catch((e) => toast(String(e.message || e), true));
$('w-claude').href = WITH_CLAUDE_URL;
$('w-privacy').href = PRIVACY_URL;
$('w-parts').href = partsIndexHref(location);
// ガイドブック『Studio で始める絵語り』（examples の lessons/studio-howto を egatari.org のギャラリーで再生。英語版はまだないので英語の表示でも同じ所へ。handoff #99）
const GUIDE_URL = 'https://egatari.org/gallery/play/?id=studio-howto';
$('w-guide').href = GUIDE_URL;
// 「こんなパーツが欲しい…」（app/part-request.js。handoff Issue #35）：パーツの一覧の隣
const partRequest = createPartRequest({ lang: EN ? 'en' : 'ja', el });
$('w-request').textContent = partRequest.label;
$('w-request').onclick = () => partRequest.open();
$('b-slides').onclick = () => slidesPanel.toggle();
$('b-slides').title = T.slidesTip;
$('b-edit').onclick = () => ui.toggleEdit();
$('b-undo').onclick = () => histStep('undo');
$('b-redo').onclick = () => histStep('redo');
$('b-find').onclick = () => find.open();
$('b-join').onclick = () => joinPortables().catch((e) => toast(String(e.message || e), true));
$('b-revert').onclick = () => revertToSaved().catch((e) => toast(String(e.message || e), true));
$('b-narr').onclick = () => ui.toggleNarr();
$('w-openfile').onclick = async () => openPortable(await pickPortable());
$('b-openfile').onclick = async () => openPortable(await pickPortable());
$('b-save').onclick = () => { if (!S.portable) { toast(T.saveFolderAuto); return; } savePortable('save'); };
// 名前を付けて保存…（1 ファイル）：「新しい教材として保存する」に印を付ければ新しい docId（前の「新しい教材として保存…」）
async function saveAsDialog() {
  const cb = el('input', { type: 'checkbox', id: 'saveas-new' });
  const v = await ask({ title: T.saveAsTitle, body: [el('label', { cls: 'confirm', id: 'saveas-new-label' }, [cb, el('span', { text: T.saveNew })]), el('p', { cls: 'hint', text: T.saveNewHint })],
    buttons: [{ id: 'cancel', label: T.cancel }, { id: 'save', label: T.saveAsGo, pri: true }] });
  if (v === 'save') await savePortable(cb.checked ? 'new' : 'copy');
}
$('b-saveas').onclick = guarded(saveAsDialog);
$('b-unpack').onclick = () => exportFolder();
$('b-export-portable').onclick = exportPortableFile;
$('b-export-play').onclick = guarded(participantExport);
$('b-export-mp4').onclick = guarded(mp4Dialog);
$('b-export-scorm').onclick = guarded(scormExport);
$('b-info').onclick = () => track(lessonInfo()).catch((e) => toast(String(e.message || e), true));
$('b-insert').onclick = guarded(insertDialog);
$('b-image').onclick = () => openImage().catch((e) => toast(String(e.message || e), true));
$('b-dup').onclick = () => { const i = slideAt(); if (i === null) { toast(T.noSlide, true); return; } slidesPanel.duplicateAt(i); };
$('b-del').onclick = () => { const i = slideAt(); if (i === null) { toast(T.noSlide, true); return; } slidesPanel.removeAt(i); };
$('b-bookmark').onclick = guarded(bookmarkDialog);
$('b-bookmark-del').onclick = () => { const i = slideAt(); if (i === null) { toast(T.noSlide, true); return; } setBookmarkAt(i, null).catch((e) => toast(String(e.message || e), true)); };
// スライド ▾ を開く前に（クリック・↓↑）、対象のスライドのしおりに合わせる（一覧の項目は開いたときに数える：menuItems）
for (const ev of ['click', 'keydown']) $('b-slidemenu').addEventListener(ev, syncBookmarkItems, true);
$('b-revise-cmd').onclick = () => llm.revise();
$('b-theme-switch').onclick = guarded(() => themeSwitch.open());
$('b-videomode').onclick = () => setPreviewMode(S.previewMode === 'video' ? 'talk' : 'video');
$('b-lecturemode').onclick = () => setPreviewMode(S.previewMode === 'lecture' ? 'talk' : 'lecture');
$('b-comments').onclick = () => ui.toggleComments();
$('b-audio').onclick = async () => { ui.mark('audio', await audio.toggle()); };
$('b-check').onclick = quickCheck;
$('b-print').onclick = () => { setView('slides'); const f = $('preview').contentWindow; if (f) f.postMessage({ type: 'app-print', what: 'slides' }, '*'); };
// 本（format spec §9C。app/book.js）：表示（スライド・本）、「本」の板、「本を印刷」（本のない教材は「台本を印刷」）
book = createBook({
  S, $, el, T: T.book, EN, loader: articleLoader, builder, buildTimeout, toast, status, ask, askSteps,
  openPanel: (title, body) => openPanel(title, body),
  rebuild: (reason) => rebuild(reason),
  afterWrite: () => updateName(),
  goFragment: (f) => { const w = $('preview').contentWindow; if (w) w.postMessage({ type: 'app-goto', f }, '*'); },
  setView: (v) => setView(v), viewMode: () => S.view || 'slides',
});
// 表示（再生器の並べ方。kit/panes.js）：slides・split・book。tell：プレビューに頼む（プレーヤーの中で替わったときは頼まない）
function setView(v, tell = true) {
  S.view = (v === 'book' || v === 'split') && book.present() ? v : 'slides';
  for (const [id, x] of [['b-view-slides', 'slides'], ['b-view-split', 'split'], ['b-view-book', 'book']]) $(id).setAttribute('aria-checked', S.view === x ? 'true' : 'false');
  if (tell) book.view(); else book.view(false);
  focusPreview();
}
$('b-view-slides').onclick = () => setView('slides');
$('b-view-split').onclick = () => setView('split');
$('b-view-book').onclick = () => setView('book');
$('b-book').onclick = () => book.togglePanel().catch((e) => toast(String(e.message || e), true));
$('b-print-book').onclick = () => book.print();
$('b-presenter').onclick = openPresenter;
$('b-full').onclick = () => { fullScreen(); setPreviewMode(S.previewMode === 'lecture' ? 'lecture' : 'talk'); };
// 道具の列のボタンをマウスで押したら、フォーカスを残さない（Space で同じボタンを押し直さない。矢印・b などはプレビューへ送る：server/editor-ui.js）。
// キーボードで押したとき（detail = 0）は残す。一覧を開くボタン・一覧の項目は一覧の側でフォーカスを動かすので触らない
$('top').addEventListener('click', (e) => {
  if (e.detail === 0) return;
  const b = e.target.closest && e.target.closest('button');
  if (!b || b.hasAttribute('aria-haspopup') || b.closest('[role=menu]')) return;
  if (document.activeElement === b) b.blur();
});
// 道具の列の一覧（ARIA のメニューボタン）：ファイル ▾・スライド ▾・プレビュー ▾ と、入れ子の「書き出し ▸」
// ボタン：Enter・Space・↓ で開いて最初の項目へ、↑ で最後の項目へ。一覧：↑↓（端で回る）・Home・End・字（その字で始まる項目へ）。
// 入れ子の項目は → か Enter で開き（最初の項目へ）、← か Esc で閉じて元の項目へ。Esc で一覧を閉じてボタンへ。Tab・外を押す・項目を選ぶと閉じる。
// 項目は tabindex=-1（Tab で一覧に入らない）。一覧の中のキーはプレビューにも、e・n・c・r の切り替えにも渡さない（server/editor-ui.js は既定の動きを
// 止めたキーを見ない。一覧の中は role=menu なので送りもしない）。マウスで選んだら focus を残さない（キーはプレビューへ）、キーボードで選んだらボタンに返す
const MENUS = [...document.querySelectorAll('#tools .menu > button[aria-haspopup=menu]')].map((btn) => ({ btn, list: $(btn.getAttribute('aria-controls')) }));
const SUBS = [...document.querySelectorAll('#tools .menu-list .sub > button[aria-haspopup=menu]')].map((btn) => ({ btn, list: $(btn.getAttribute('aria-controls')), sub: true }));
const menuItems = (M) => [...M.list.querySelectorAll(':scope > [role^=menuitem], :scope > .sub > [role^=menuitem], :scope > [role=group] > [role^=menuitem]')].filter((b) => !b.hidden);
for (const M of [...MENUS, ...SUBS]) for (const b of menuItems(M)) b.tabIndex = -1;
const SUB_CLOSE_MS = 300;   // 入れ子の一覧：マウスが出てから閉じるまで（handoff #140）
function closeMenu(M, focusBtn) {
  clearTimeout(M.leaveTimer);
  for (const X of SUBS) if (X !== M && M.list.contains(X.list)) closeMenu(X);
  if (M.list.hidden) return;
  M.list.hidden = true; M.btn.setAttribute('aria-expanded', 'false');
  if (focusBtn) M.btn.focus();
}
const closeMenus = () => MENUS.forEach((M) => closeMenu(M));
const openMenuOf = () => MENUS.find((M) => !M.list.hidden) || null;
function openMenu(M, where = 'first') {
  if (!M.sub) closeMenus();
  M.list.hidden = false; M.btn.setAttribute('aria-expanded', 'true');
  const items = menuItems(M), f = where === 'last' ? items[items.length - 1] : items[0];
  if (f) f.focus();
}
for (const M of [...MENUS, ...SUBS]) {
  M.btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (M.list.hidden) openMenu(M); else if (M.sub) menuItems(M)[0]?.focus(); else closeMenu(M);
  });
  if (!M.sub) M.btn.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(M, e.key === 'ArrowUp' ? 'last' : 'first'); }
    else if (e.key === 'Escape' && !M.list.hidden) { e.preventDefault(); closeMenu(M, true); }
  });
  else M.btn.parentElement.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(M.leaveTimer);   // 出てすぐ戻った：閉じない
    if (M.list.hidden) { M.list.hidden = false; M.btn.setAttribute('aria-expanded', 'true'); }
  });
  // マウスが出たら少し待って閉じる（handoff #140）：入れ子の一覧へ斜めに動くと、途中で下の項目の上を通る。待つ間に戻るか一覧に入れば閉じない
  // （王道の 300 ms 前後）。キーボードで一覧の中にいるときは閉じない
  if (M.sub) M.btn.parentElement.addEventListener('pointerleave', (e) => {
    if (e.pointerType !== 'mouse') return;
    clearTimeout(M.leaveTimer);
    M.leaveTimer = setTimeout(() => { if (!M.list.contains(document.activeElement)) closeMenu(M); }, SUB_CLOSE_MS);
  });
  M.list.addEventListener('keydown', (e) => {
    const items = menuItems(M), i = items.indexOf(e.target);
    if (i < 0) return;                                   // 入れ子の一覧の中のキー（その一覧が受ける）
    const n = items.length, go = (j) => items[(j + n) % n].focus();
    const k = e.key, cur = items[i];
    const sub = cur.getAttribute('aria-haspopup') === 'menu' ? SUBS.find((X) => X.btn === cur) : null;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (k === 'ArrowDown') { e.preventDefault(); go(i + 1); }
    else if (k === 'ArrowUp') { e.preventDefault(); go(i - 1); }
    else if (k === 'Home') { e.preventDefault(); go(0); }
    else if (k === 'End') { e.preventDefault(); go(n - 1); }
    else if (k === 'ArrowRight' && sub) { e.preventDefault(); openMenu(sub); }
    else if ((k === 'ArrowLeft' || k === 'Escape') && M.sub) { e.preventDefault(); e.stopPropagation(); closeMenu(M, true); }
    else if (k === 'Escape') { e.preventDefault(); closeMenu(M, true); }
    else if (k === 'Tab') closeMenus();
    else if (k.length === 1 && k !== ' ') {
      // 字：その字で始まる次の項目へ（見つからなくても、一覧の中では e・n・c・r などの切り替えにしない）
      e.preventDefault();
      const lc = k.toLowerCase(), order = [...items.slice(i + 1), ...items.slice(0, i + 1)];
      const hit = order.find((b) => (b.textContent || '').trim().toLowerCase().startsWith(lc));
      if (hit) hit.focus();
    }
  });
  // 選んだ項目（その一覧のもの。入れ子の項目は入れ子の一覧が受ける）
  const itemOf = (e) => {
    const b = e.target.closest('[role^=menuitem]');
    if (!b || b.getAttribute('aria-haspopup') === 'menu' || !M.list.contains(b) || (!M.sub && SUBS.some((X) => X.list.contains(b)))) return null;
    return b;
  };
  // 項目の onclick より先に：選びを始める（その onclick の処理・開いた窓と板をこの選びに付ける。handoff #98）
  M.list.addEventListener('click', (e) => {
    const b = itemOf(e);
    if (!b) return;
    const p = { top: MENUS.find((X) => X.list.contains(b)), kb: e.detail === 0, t: Date.now(), live: true, work: [], opened: false };
    picks.add(p); lastPick = p;
  }, true);
  M.list.addEventListener('click', (e) => {
    const b = itemOf(e);
    if (!b) return;
    const p = lastPick && lastPick.live ? lastPick : null;
    if (p) p.live = false;
    const top = MENUS.find((X) => X.list.contains(b));
    closeMenus();
    // キーボードで選んだ（detail = 0）：何も開かなければボタンに返す（開く前に待つ処理は、終わってから）。窓・板を開いたら、その最初の欄が受ける。
    // マウス：focus を残さない
    const back = () => {
      if (p) picks.delete(p);
      if (p && p.opened) return;
      if (e.detail === 0 && top && !document.querySelector('dialog[open]')) backTo(top.btn);
      else if (document.activeElement === b) b.blur();
    };
    if (p && p.work.length && !p.opened) {
      if (document.activeElement === b) b.blur();
      Promise.allSettled(p.work).then(() => {
        picks.delete(p);
        const a = document.activeElement;
        if (!p.opened && p.kb && top && (!a || a === document.body) && !document.querySelector('dialog[open]')) backTo(top.btn);
      });
    } else back();
  });
}
document.addEventListener('click', (e) => { if (!e.target.closest('#tools .menu')) closeMenus(); });
$('b-help').onclick = showHelp;
$('w-themes').onclick = themeDialog;
const drop = $('drop');
drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
drop.addEventListener('dragleave', () => drop.classList.remove('over'));
drop.addEventListener('drop', async (e) => {
  e.preventDefault(); drop.classList.remove('over');
  const item = [...(e.dataTransfer.items || [])].find((i) => i.kind === 'file');
  if (!item) { toast(T.dropFolder, true); return; }
  // 項目は drop の間しか読めないので、ハンドルとファイルを先に取る
  const hp = item.getAsFileSystemHandle ? item.getAsFileSystemHandle() : null;
  const file = item.getAsFile();
  const h = hp ? await hp.catch(() => null) : null;
  if (h && h.kind === 'directory') { openFolder(h); return; }
  // ファイル：持ち運べる 1 ファイルとして開く（ドロップのハンドルがあれば、保存でそのファイルに上書きできる）
  if (h && h.kind === 'file') openPortable({ handle: h });
  else if (file) openPortable({ file });
  else toast(T.dropFolder, true);
});
drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('w-open').click(); } });

// 確かめ方（tools/test-app.mjs）：OPFS などのフォルダのハンドルを渡して開く・状態を読む・書き出し先を渡す
window.__APP_TEST = {
  infoRuns: () => infoRuns,
  attachRefresh: () => attach.refresh(),   // 試験：添付の板を描き直す（添付を書いた後・結果を取り込むときと同じ。handoff #151）
  open: (h) => openFolder(h),
  saveHandle: null,
  dirHandle: null,
  editRole: window.__APP_TEST_EDIT_ROLE || null,   // 試験：保存の前の「このファイルは、あなたが作ったものですか。」に答えたことにする（'creator' | 'other'）
  licenseAsk: null,   // 試験：ライセンスの部分だけの問い（askLicenseOnly）を、true で聞く・false で聞かない。null なら自動操作のブラウザでは聞かない
  state: () => ({ building: !!S.building, earlier: S.earlier ? { ...S.earlier } : null, deckFile: S.deckFile, builds: S.builds, loads: S.loads, gen: S.gen, error: S.error, warn: S.warn.slice(), pos: S.pos, open: !!S.ws, kind: S.ws ? S.ws.kind : null,
    allowed: !!S.allowed, presenter: !!(S.presWin && !S.presWin.closed), presLoads: S.presLoads || 0, frameLoaded: S.frameLoaded || 0, lastQuickCheck: S.lastQuickCheck ? { ...S.lastQuickCheck } : null,
    portable: S.portable ? { components: (S.portable.index.components || []).map((c) => ({ tag: c.tag, version: c.version, sha256: c.sha256 })), themes: (S.portable.index.themes || []).map((t) => ({ name: t.name, version: t.version, sha256: t.sha256 })), themePins: S.portable.themePins || null, docId: S.portable.index.docId, profile: S.portable.index.profile, extended: !!S.portable.extended, mislabelled: !!S.portable.mislabelled, codeReasons: (S.portable.codeReasons || []).slice(), readOnly: S.portable.readOnly, tierAOnly: S.portable.tierAOnly, rightsOk: S.portable.rightsOk, dirty: S.ws.dirty, name: S.portable.name, stale: (S.stale || []).slice(),
      lastTier: S.portable.lastTier, lastTierA: S.portable.lastTierA || null, saveWarnings: (S.portable.saveWarnings || []).slice(), lastRefusal: S.portable.lastRefusal || null, sourceOnly: !!S.portable.sourceOnly, derivedFrom: (S.portable.index.metadata && S.portable.index.metadata.derivedFrom) || null } : null }),
  openFile: (input) => openPortable(input),
  book: () => book.state(),
  bookPanel: (on) => book.togglePanel(on),
  setView: (v) => setView(v),
  previewMode: (m) => setPreviewMode(m),   // 試験：前の版の learn は talk になる
  attachBusy: () => attach.isBusy(),
  saved: () => (S.portable ? S.portable.saved : null),
  save: (mode) => savePortable(mode || 'save'),
  api: (method, url, body) => api(method, url, body),
  files: () => (S.ws && S.ws.snapshot ? Object.fromEntries([...S.ws.snapshot()].map(([k, v]) => [k, bytesToBase64(v)])) : null),
  workerProbe: (name) => probeWorker(name),
  drafts: () => drafts.list(),
  notesKept: () => notes.list(),
  notesFlush: () => (noteKeeper ? noteKeeper.flush() : null),
  draftState: () => (keeper ? { ...keeper.state(), kept: !!S.draftKept } : null),
  draftFlush: () => (keeper ? keeper.flush() : null),
  draftLimits: null,  // 試験：保存していない変更を残す間隔など（app/drafts.js の DRAFT_LIMITS を上書き）。開く前に入れる
  copyLimits: null,   // 試験：コピーのボタンの「✓ コピーしました」を出す間と、段をたたむ前の間（{showMs, foldMs}。app/copy-button.js の COPY_LIMITS を上書き）。押す前に入れる
  welcome: () => showWelcome(),
  help: () => showHelp(),
  buildWorkerProbe: (name) => builder.probe(name),
  buildTimeout: 0,
  joinPicker: null,  // 試験：つなぐファイルを選ぶ画面の代わり（() → [File…]。handoff #132）
  themePicker: null,  // 試験：テーマのフォルダを選ぶ画面の代わり（(opts) → ハンドル）
  themeFolder: () => ({ name: TF.handle ? TF.handle.name : null, state: TF.state, inBuild: !!engine.themeWorkspace, mine: [...TZ.themes.keys()].sort() }),
  initThemeFolder: () => initThemeFolder(),
  build: async (opts) => (await engine.build(S.deckFile, opts || {})).html,
  // 持ち運べる 1 ファイルへの書き出し（字の切り出しを含む。保存も作業場所も書かない）→ {html, fontSubset}
  exportPortable: async (opts) => { const r = await engine.exportPortable(S.deckFile, opts || {}); return { html: r.html, fontSubset: !!r.fontSubset }; },
  rebuild: () => rebuild('test'),
  checkResults: () => checkResults(),   // 試験：品質チェックの結果（板に出すのと同じもの。tools/test-app-file-info.mjs の顔の大きさ）
  slides: () => slidesPanel.state(),
  history: () => hist.state(),
  find: () => find.state(),
  reloadPreview: () => loadFrame(),
  ui: () => ui.state(),
  audio: () => audio.state(),
  audioPanel: audio,
  rec: () => rec.state(),
  onRecTake: null,    // 試験：各テイクの操作時刻（ms）・カット範囲（秒）と結果を受け取る
  badge: () => ({ ...(S.badge || { errs: 0, warns: 0 }), text: $('b-check-badge').textContent, hidden: $('b-check-badge').hidden, bad: $('b-check-badge').classList.contains('bad'), autoChecks: S.autoChecks || 0 }),
  autoCheckMs: 0,
  menuOpen: () => { const M = openMenuOf(); return M ? M.list.id : null; },
  mp3: undefined,     // 試験：'off' で MP3 のエンコーダを読み込まない（1 ファイル版と同じく WAV で保存する）
  tts: null,          // 試験：ブラウザの TTS の代わり（{info(lang), synth({lang, text, role, voices, onProgress})}。モデルを取りに行かない）
  ttsDevice: undefined,   // 試験：作れる端末か（{memory, coarseOnly, small}、または 'measure' で端末を測る。app/tts-client.js）
};
window.__APP_TEST_OPEN = (h) => openFolder(h);

// ---------------------------------------------------------------- 言葉の切り替え（English / 日本語）
// ページを ?lang= 付きで読み直す。デッキを開いていたら、読み直した後に同じフォルダを開き直す
const langBtn = $('b-lang');
langBtn.textContent = EN ? '日本語' : 'English';
langBtn.setAttribute('lang', EN ? 'ja' : 'en');
langBtn.setAttribute('aria-label', EN ? '日本語に切り替える' : 'Switch to English');
langBtn.onclick = () => {
  const to = EN ? 'ja' : 'en';
  try { localStorage.setItem(LANG_KEY, to); } catch { /* 使えない環境 */ }
  // 持ち運べる 1 ファイルはメモリの上にあるので、読み直すと閉じる（未保存の変更があれば確かめる）
  if (S.portable && S.ws.dirty && !window.confirm(T.unsavedLang)) return;
  try { if (S.ws && !S.portable) sessionStorage.setItem('motion-editor-reopen', '1'); } catch { /* 使えない環境 */ }
  const u = new URL(location.href); u.searchParams.set('lang', to); location.href = u.href;
};
window.addEventListener('beforeunload', (e) => { if ((S.portable && S.ws && S.ws.dirty) || audio.unsaved() || audio.isBusy() || rec.isBusy()) { e.preventDefault(); e.returnValue = ''; } });
(async () => {
  await initThemeFolder().catch(() => {});
  let reopen = false;
  try { reopen = sessionStorage.getItem('motion-editor-reopen') === '1'; sessionStorage.removeItem('motion-editor-reopen'); } catch { /* 使えない環境 */ }
  // 再読み込み（Cmd+R など）でも、許可がもうある（Chrome の「常に許可」）ときだけ開き直す（backlog #204）。許可を求めるのは「続きを開く」を押したときだけ
  try { reopen = reopen || performance.getEntriesByType('navigation')[0]?.type === 'reload'; } catch { /* 使えない環境 */ }
  if (reopen) {
    const r = (await recentList())[0];
    if (r && r.handle.kind === 'directory' && (await hasPermission(r.handle).catch(() => false))) { openFolder(r.handle); return; }
  }
  await showWelcome();
  await openFromSampleParam();
})();

// ---------------------------------------------------------------- チャットの AI との行き来（貼り付け・修正依頼。app/llm.js）
// AI の返事の貼り付けは Worker で 1 ファイルにする：その前に、字の切り出しの道具を Worker につなげる（読めなければ分割ファイルのまま）
const fontSubsetForWorker = async () => { builder.setExtra(await fontSubsetLoader.workerPrelude(), 'fontSubset'); };
const llm = setupLlm({ S, $, el, ask, cover: (text) => wait.cover(text), toast, status, T, EN, downloadAiSkill, download, builder, buildTimeout, fontSubsetForWorker, openPortable, rebuild, quickCheck, checkResults, updateName, slides: slidesPanel, themes: RES.themes, themeThumbs: RES.themeThumbs || null, examples: RES.examples, themeOptions, loadOtherTheme: () => loadThemeDialog(), themeWorkshop });
window.__APP_TEST.paste = (text, mode) => llm.importText(text, mode || 'new');
window.__APP_TEST.insertAi = (after) => llm.insertWithAi(after);
window.__APP_TEST.fixRequest = async () => { await quickCheck(); const b = $('b-fixreq'); if (b) b.click(); };
// 試験（tools/test-check-parity.mjs）：品質チェックの結果（板と修正依頼が使うもの。プレビューの答え＋原稿の文字列からの指摘）
window.__APP_TEST.checkResults = () => checkResults();
window.__APP_TEST.checkRules = async () => { const r = await checkResults(); return r ? checkRules(r) : null; };
