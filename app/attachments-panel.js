// 添付の板（編集アプリの横の板 #panel。format spec §3.8）：作業フォルダ・1 ファイル（.ega.html）の attachments/ の一覧、足す・消す・名前を替える、
// 役割（source・pdf・code・data・supplement）・題・説明。役割・題・説明は設定のファイル（FORMAT.CONFIG_FILE）の FORMAT.ATTACH_KEY に書く（kit/core/attachments.mjs）。
// 添付はこの画面では開かない・プレビューにも渡さない（読むのは大きさを確かめて作業場所に書くときだけ）。
// 1 ファイルでは作業場所はメモリの上なので、「保存」で段 A（kit/core/tier-a.mjs：添付の場所と索引だけ）の保存になる
//
//   const panel = createAttachPanel({ws(), generation(), lang, el, openPanel, isOpen(), toast, ask, beforeWrite() → null | 断る理由, afterWrite()})
//   足す・名前を替える・役割を替えるときは、§3.8 の役割ごとの型と中身の条件（kit/core/attach-content.mjs）で確かめ、合わなければ理由を言って断る
//   知らせの言葉は品質チェックと同じ（kit/check-messages.mjs の attach…）
//   panel.open() / panel.refresh() / panel.importLive(file?)
//   ライブの結果（拡張 live §3。kit/core/live-results.mjs）：「ライブの結果を取り込む…」で、ライブのサービスからダウンロードした JSON を
//   写しの Schema で確かめ、作業フォルダの live-results/ に置く（添付にしない。参加者の記録なので Egatari ファイルにも派生にも入れない）。
//   1 ファイル（メモリの作業場所）では、この画面を開いている間だけ板に出す（ファイルには保存しない）。ファイルのライブ（extensions.live.room）と
//   違えば知らせて、それでも取り込める。はじめて取り込むときは、参加者が打った字が入ること・作業フォルダにだけ置き Egatari ファイルに含めず
//   どこにもアップロードしないことを知らせる（一度だけ）。作業フォルダに .gitignore があって live-results/ がなければ知らせる（書き換えない）。
//   板では「ライブの結果」の節に、質問の数・投票ごとの数を出す（字はすべて textContent。参加者の入力は信用しない）。
//   attachments/ にある結果（前のバージョンで取り込んだもの）は、書き出しが入れない（kit/core/portable.mjs）。板はその印と、作業フォルダなら
//   「ファイルの外に移す」（live-results/ へ移し、添付の一覧から外す）を出す
import { FORMAT } from '../kit/core/format.mjs';
import { updateConfig } from '../kit/core/config-file.mjs';
import { planAttachments, configEntries, attachPathProblem, attachMediaProblem, ATTACH_LIMITS, ATTACH_ROLES, ATTACH_PREFIX, isAttachPath,
  inspectAttachment, nameProblem, roleProblem, blocking, kindOfName, roleAllows, descriptionProblem, titleProblem, clipChars } from '../kit/core/attachments.mjs';
import { READ_LIMITS } from '../kit/core/bounded-read-core.mjs';
import { readFileBounded } from './bounded-read.js';
import { message } from '../kit/check-messages.mjs';
import { parseResults, skippedNotice, summarizeResults, summaryLines, roomMatch, resultsPath, isResultsPath, gitignoreCovers, gitignoreNotice, RESULTS_MAX_BYTES } from '../kit/core/live-results.mjs';
import { plural } from '../kit/core/plural.mjs';

// はじめての取り込みの知らせを見せたか（この端末のこのブラウザ。使えなければ毎回見せる）
const NOTICE_KEY = 'egatari-studio-live-results-notice';
const noticeSeen = () => { try { return localStorage.getItem(NOTICE_KEY) === '1'; } catch { return false; } };
const noticeDone = () => { try { localStorage.setItem(NOTICE_KEY, '1'); } catch { /* 使えない環境 */ } };

const CFG = FORMAT.CONFIG_FILE, KEY = FORMAT.ATTACH_KEY, RDIR = FORMAT.LIVE_RESULTS_DIR;
const MB = (n) => (n < 1024 ? n + ' B' : n < 1048576 ? (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB' : (n / 1048576).toFixed(1) + ' MB');
const STR = {
  ja: {
    title: '添付（下書き・試行）', lead: `下書き・試行（形式の §3.8 の案）。読み手のためのファイル：PDF は PDF、データは CSV・TSV・JSON・テキスト・xlsx、コードはプログラムの原稿・ipynb・環境の定義、元の原稿は TeX・Markdown・テキスト・docx、補足は PNG・JPEG・WebP・PDF・テキスト。追加するときに中身を確認し、JavaScript や文書の外へ出る動作のある PDF・マクロや外への参照のある Office・実行できるもの・OS がスクリプトとして開く拡張子（.js・.bat など。JavaScript の原稿は .mjs・.cjs・.ts）・HTML・SVG・ZIP・音声と動画は断ります。${ATTACH_PREFIX} に置き、役割・題・説明は ${CFG} に書きます。Egatari ファイル（${FORMAT.FILE_EXT}）の再生ではダウンロードだけで（開かない・実行しない）、再生専用には含まれません`,
    limits: `1 つ ${MB(ATTACH_LIMITS.fileBytes)}・合わせて ${MB(ATTACH_LIMITS.totalBytes)}・${ATTACH_LIMITS.count} 個まで`,
    none: 'まだありません', add: 'ファイルを追加…', role: '役割', noRole: '（役割なし：一覧に出ない）', titleL: 'タイトル', rename: '名前を変更…', remove: '削除',
    roles: { source: '元の原稿', pdf: 'PDF', code: 'コード', data: 'データ', supplement: '補足資料' },
    renameAsk: '新しい名前（attachments/ の下）', removeAsk: (p) => `「${p}」を削除しますか？（作業フォルダでは .cache/edits/ にバックアップを保存します）`,
    exists: (p) => `「${p}」はもうあります。先に削除するか、名前を変更してください`, bad: (p, w) => `「${p}」は使えない名前です（${w}）`,
    tooLarge: (p, n) => `「${p}」は大きすぎます（${MB(n)}。1 つ ${MB(ATTACH_LIMITS.fileBytes)} まで）`, total: `添付を合わせると ${MB(ATTACH_LIMITS.totalBytes)} を超えます`,
    count: `添付は ${ATTACH_LIMITS.count} 個までです`, added: (n) => `${n} 個追加しました`, removed: (p) => `削除しました：${p}`, renamed: (a, b) => `名前を変更しました：${a} → ${b}`,
    saved: '役割とタイトルを保存しました', portableNote: 'Egatari ファイルに含めるには「保存」を押してください（添付の場所だけを書き換えます）', fail: 'できませんでした：', cancel: 'キャンセル', ok: 'OK',
    problems: '気をつけること',
    media: (p, k) => `「${p}」は${k === 'video' ? '動画' : '音声'}です。音声と動画は添付にできません`, titles: 'タイトル（ダウンロードの一覧に表示する短い名前。必須）', needTitle: 'タイトルは必須です', add1: '追加',
    descL: '説明', descPh: '説明（1〜2 文）', refused: '断りました：', checking: '中身を確認しています…',
    live: 'ライブの結果を取り込む…', liveTitle: 'ライブの結果を取り込む', liveGo: '取り込む', liveMark: '参加者の回答',
    liveTooLarge: (n) => `大きすぎて取り込めません（${MB(n)}。${MB(RESULTS_MAX_BYTES)} まで）`,
    liveBad: (why) => `ライブの結果の JSON ではないので取り込めません（ライブのサービスのホストのページからダウンロードしたファイルを選んでください）：${why}`,
    livePrivacy: `結果には参加者が打った字（質問。名前を書いた人はその名前も）が入っています。結果は作業フォルダの ${RDIR}/ にだけ置き、Egatari ファイルには含めません。どこにもアップロードしません`,
    liveSessionOnly: 'Egatari ファイルを開いているので、結果はこのファイルを閉じるまで表示するだけで、ファイルには保存しません。ライブを残している間は、ホストのページからもう一度ダウンロードできます',
    liveMismatch: (a, b) => `この結果のライブ（${a}）は、このファイルのライブの設定（${b}）と違います。ライブを作り直したのでなければ、別の回のライブの結果かもしれません`,
    liveNoRoom: 'このファイルにはライブの設定がありません。別のファイルの結果かもしれません',
    liveAdded: (p) => `ライブの結果を取り込みました：${p}`, liveAddedSession: 'ライブの結果を取り込みました（このファイルを閉じるまで表示します）',
    liveDup: (p) => `同じ結果はもう取り込んであります：${p}`,
    liveWhat: (n, q) => `回答 ${n} 件（質問 ${q} 件）`,
    liveSection: 'ライブの結果', liveSectionNote: `作業フォルダの ${RDIR}/ にあります。Egatari ファイルには含まれません`,
    liveSectionSession: 'このファイルを閉じるまで表示するだけです。Egatari ファイルには含まれません', liveNone: 'まだありません',
    liveRemoveAsk: (p) => `「${p}」を削除しますか？（作業フォルダの .cache/edits/ にバックアップを保存します）`, liveRemoved: (p) => `削除しました：${p}`,
    liveUnreadable: 'ライブの結果として読めません',
    liveInAttach: 'ライブの結果です（前のバージョンで取り込んだもの）。参加者の記録なので、Egatari ファイルをエクスポートするときは含めません',
    liveInAttachFile: 'ライブの結果です（前のバージョンで取り込んだもの）。参加者の記録です。ファイルを配布するときは削除してください',
    moveOut: 'ファイルの外に移す', movedOut: (a, b) => `ファイルの外に移しました：${a} → ${b}`,
  },
  en: {
    title: 'Attachments (draft, experimental)', lead: `Draft, experimental (spec §3.8 draft). Files for readers: pdf takes PDF; data takes CSV, TSV, JSON, text and xlsx; code takes program source, ipynb and environment definitions; source takes TeX, Markdown, text and docx; supplement takes PNG, JPEG, WebP, PDF and text. Files are checked when added: PDFs with JavaScript or actions that leave the document, Office files with macros or external references, executables, extensions that operating systems run as scripts (.js, .bat, …; attach JavaScript source as .mjs, .cjs or .ts), HTML, SVG, ZIP, audio and video are refused. They live in ${ATTACH_PREFIX}; roles, titles and descriptions are written to ${CFG}. In an Egatari file (${FORMAT.FILE_EXT}) the player only offers them for download (never opened or run); play-only files do not carry them`,
    limits: `up to ${MB(ATTACH_LIMITS.fileBytes)} each, ${MB(ATTACH_LIMITS.totalBytes)} together, ${ATTACH_LIMITS.count} files`,
    none: 'None yet', add: 'Add files…', role: 'Role', noRole: '(no role: not listed)', titleL: 'Title', rename: 'Rename…', remove: 'Remove',
    roles: { source: 'Source', pdf: 'PDF', code: 'Code', data: 'Data', supplement: 'Supplement' },
    renameAsk: 'New name (under attachments/)', removeAsk: (p) => `Remove “${p}”? (In a working folder a backup is saved in .cache/edits/.)`,
    exists: (p) => `“${p}” already exists: remove or rename it first`, bad: (p, w) => `“${p}” is not an allowed name (${w})`,
    tooLarge: (p, n) => `“${p}” is too large (${MB(n)}; at most ${MB(ATTACH_LIMITS.fileBytes)} each)`, total: `The attachments would be over ${MB(ATTACH_LIMITS.totalBytes)} together`,
    count: `At most ${ATTACH_LIMITS.count} attachments`, added: (n) => `Added ${n}`, removed: (p) => `Removed ${p}`, renamed: (a, b) => `Renamed ${a} → ${b}`,
    saved: 'Role and title saved', portableNote: 'Press Save to keep it in the Egatari file (only the attachment regions are rewritten)', fail: 'Failed: ', cancel: 'Cancel', ok: 'OK',
    problems: 'Notes',
    media: (p, k) => `“${p}” is ${k === 'video' ? 'a video' : 'audio'}: audio and video cannot be attached`, titles: 'Titles (short names for the download list; required)', needTitle: 'A title is required', add1: 'Add',
    descL: 'Description', descPh: 'Description (one or two sentences)', refused: 'Refused: ', checking: 'Checking the contents…',
    live: 'Import Live results…', liveTitle: 'Import Live results', liveGo: 'Import', liveMark: 'Participants’ responses',
    liveTooLarge: (n) => `Too large to import (${MB(n)}; at most ${MB(RESULTS_MAX_BYTES)})`,
    liveBad: (why) => `Not Live results, so not imported (choose the file downloaded from the Live service's host page): ${why}`,
    livePrivacy: `The results contain what participants typed (questions, and names if they gave one). They are kept only in the working folder's ${RDIR}/ and are not put in the Egatari file. They are not uploaded anywhere`,
    liveSessionOnly: 'An Egatari file is open, so the results are only shown until you close this file and are not saved in the file. While the Live is kept, you can download them again from the host page',
    liveMismatch: (a, b) => `These results are for Live ${a}, but this file's Live settings name Live ${b}. Unless you recreated the Live, they may be from another session`,
    liveNoRoom: 'This file has no Live settings. The results may be from another file',
    liveAdded: (p) => `Imported the Live results: ${p}`, liveAddedSession: 'Imported the Live results (shown until you close this file)',
    liveDup: (p) => `The same results are already imported: ${p}`,
    liveWhat: (n, q) => `${n} ${plural(n, 'response')} (${q} ${plural(q, 'question')})`,
    liveSection: 'Live results', liveSectionNote: `In the working folder's ${RDIR}/. Not part of the Egatari file`,
    liveSectionSession: 'Only shown until you close this file. Not part of the Egatari file', liveNone: 'None yet',
    liveRemoveAsk: (p) => `Delete “${p}”? (A backup is saved in the working folder's .cache/edits/.)`, liveRemoved: (p) => `Deleted ${p}`,
    liveUnreadable: 'Cannot be read as Live results',
    liveInAttach: 'Live results (imported by an earlier version). They are participants’ records, so exporting an Egatari file leaves them out',
    liveInAttachFile: 'Live results (imported by an earlier version). They are participants’ records: delete them before handing out the file',
    moveOut: 'Move out of the file', movedOut: (a, b) => `Moved out of the file: ${a} → ${b}`,
  },
};
// 足したファイルの役割の案（名前の型から、その型を受ける役割。書くのは選んだ役割）。どの役割にもない型は null（足せない）
export function guessRole(name) {
  const k = kindOfName(ATTACH_PREFIX + String(name));
  if (!k || !k.kind) return null;
  if (/\.bib$/i.test(String(name))) return 'source';
  const order = { pdf: 'pdf', png: 'supplement', jpeg: 'supplement', webp: 'supplement', text: 'supplement', csv: 'data', tsv: 'data', json: 'data', xlsx: 'data',
    code: 'code', env: 'code', ipynb: 'code', tex: 'source', markdown: 'source', docx: 'source' };
  return order[k.kind] || ATTACH_ROLES.find((r) => roleAllows(r, k.kind)) || null;
}
// ファイル名を添付のパスに（危ない字は _ に。名前の規則は kit/core/attachments.mjs）
export const attachPathOf = (name) => ATTACH_PREFIX + String(name).normalize('NFC').replace(/[\u0000-\u001f\u007f-\u009f\\/:*?"<>|]/g, '_').replace(/[. ]+$/, '_').trim();

export function createAttachPanel(o) {
  const X = STR[o.lang === 'en' ? 'en' : 'ja'];
  const el = o.el;
  let busy = false;
  const msgOf = (x) => message(o.lang === 'en' ? 'en' : 'ja', x.code, x);
  // 中身の検査（§3.8）の結果：パスと大きさごとに覚える（板を描き直すたびに読み直さない。書き込みで消す）
  const content = new Map();
  // 授業の部屋の結果（中身で見分ける）なら、その要約（summarizeResults）も覚える
  async function contentOf(ws, f) {
    const c = content.get(f.path);
    if (c && c.size === f.size) return c;
    let problems = [], live = null;
    if (f.size <= ATTACH_LIMITS.fileBytes) {
      try {
        const b = await ws.readBytes(f.path, { max: ATTACH_LIMITS.fileBytes });
        problems = (await inspectAttachment(f.path, b)).problems;
        if (/\.json$/i.test(f.path)) { const r = parseResults(b); if (r.ok) live = summarizeResults(r.results); }
      } catch { problems = []; }
    }
    const v = { size: f.size, problems, live };
    content.set(f.path, v);
    return v;
  }

  async function readConfig(ws) {
    let text = null;
    try { text = await ws.readText(CFG, { max: READ_LIMITS.json }); } catch { text = null; }
    if (text == null) return { conf: {}, text: null };
    try { const c = JSON.parse(text); return { conf: c && typeof c === 'object' && !Array.isArray(c) ? c : {}, text }; } catch { return { conf: {}, text, bad: true }; }
  }
  // ライブの結果（live-results/）。作業フォルダ：フォルダのファイル。1 ファイル：この画面の中だけ（session。作業場所が替われば空にする）
  const session = { ws: null, items: new Map() };   // path → {size, live}
  const sessionOf = (ws) => { if (session.ws !== ws) { session.ws = ws; session.items = new Map(); } return session.items; };
  const resultsContent = new Map();
  async function resultsOf(ws, f) {
    const c = resultsContent.get(f.path);
    if (c && c.size === f.size) return c;
    let live = null;
    if (f.size <= RESULTS_MAX_BYTES) {
      try { const r = parseResults(await ws.readBytes(f.path, { max: RESULTS_MAX_BYTES })); if (r.ok) live = summarizeResults(r.results); } catch { live = null; }
    }
    const v = { size: f.size, live };
    resultsContent.set(f.path, v);
    return v;
  }
  async function state() {
    const ws = o.ws();
    const L = await ws.list();
    const files = [...L.files].filter(([rel]) => isAttachPath(rel)).map(([rel, f]) => ({ path: rel, size: f.s }));
    for (const f of files) { const c = await contentOf(ws, f); f.problems = c.problems; f.live = c.live; }
    let results;
    if (ws.kind === 'memory') results = [...sessionOf(ws)].map(([path, v]) => ({ path, size: v.size, live: v.live }));
    else {
      results = [...L.files].filter(([rel]) => isResultsPath(rel) && /\.json$/i.test(rel)).map(([rel, f]) => ({ path: rel, size: f.s }));
      for (const f of results) f.live = (await resultsOf(ws, f)).live;
    }
    results.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const { conf, bad } = await readConfig(ws);
    const plan = planAttachments(files, conf);
    const { entries } = configEntries(conf);
    return { ws, files, results, conf, bad, plan, entries };
  }
  // 設定のファイルの添付の一覧を書き直す（ほかの項目と、各項目の知らない項目はそのまま。消えたファイルの項目は消す）
  // attachments だけを変える（ほかの項目はバイトのまま。読めないファイルは上書きせずに断る。kit/core/config-file.mjs）
  async function writeConfig(ws, conf, list) {
    const text = updateConfig(await ws.readText(CFG, { max: READ_LIMITS.json }), { [KEY]: list.length ? list : undefined });
    if (await ws.exists(CFG)) await ws.backup(CFG, { max: READ_LIMITS.json });
    await ws.writeText(CFG, text);
  }
  const listOf = (st) => [...st.entries.values()].map((e) => ({ ...e }));
  // 書き込み：作業場所と代が始めたときのままのときだけ。権利の確認（1 ファイル）は beforeWrite。
  // 書き込みは 1 つずつ順に（前の書き込みと組み直しが終わる前の操作も捨てない。どれも始めるときの状態を読み直す）
  let queue = Promise.resolve(), pending = 0;
  const hold = () => { pending++; busy = true; return () => { if (--pending === 0) busy = false; }; };
  // 確かめる窓（名前を替える・消す）を開いているあいだも busy（窓を閉じてから書き始めるまでのすきまを作らない）
  const held = (f) => async (...a) => { const release = hold(); try { return await f(...a); } finally { release(); } };
  // opts.rebuild：false なら書いた後にプレビューを作り直さない（ライブの結果はビルドが読まない）
  function write(fn, done, opts = {}) {
    const release = hold();
    const run = queue.then(() => writeNow(fn, done, opts));
    queue = run.catch((e) => o.toast(X.fail + ((e && e.message) || e), true)).finally(release);
    return queue;
  }
  async function writeNow(fn, done, opts = {}) {
    content.clear(); resultsContent.clear();
    const why = await o.beforeWrite();
    if (why) { o.toast(why, true); return; }
    const ws = o.ws(), g = o.generation();
    if (!ws) return;
    try {
      const st = await state();
      if (o.ws() !== ws || o.generation() !== g) return;
      const msg = await fn(st);
      if (msg === null) return;
      if (opts.rebuild !== false) await o.afterWrite();
      if (msg) o.toast(msg + (ws.kind === 'memory' ? ' · ' + X.portableNote : ''));
      if (done) done();
    } catch (e) { o.toast(X.fail + (e.message || e), true); }
    finally { if (o.isOpen()) await render(); }
  }

  // 題の案：ファイル名から拡張子を除いたもの（なければファイル名）
  const titleOf = (name) => { const n = String(name).normalize('NFC').trim(); const t = n.replace(/\.[^.]+$/, '').trim(); return clipChars(t || n, ATTACH_LIMITS.titleChars); };
  const addFiles = held(async (list) => {
    // 読む前に断れるもの：名前・音声と動画（拡張子）・1 つの大きさ
    for (const f of list) {
      const p = attachPathOf(f.name);
      const why = attachPathProblem(p);
      if (why) { o.toast(X.bad(p, why), true); return; }
      const media = attachMediaProblem(p);
      if (media) { o.toast(X.media(p, media.kind), true); return; }
      // 形式（§3.8）：名前から許されない型・どの役割にもない型は、題を尋ねる前に断る
      const np = nameProblem(p);
      if (np) { o.toast(X.refused + msgOf(np), true); return; }
      if (f.size > ATTACH_LIMITS.fileBytes) { o.toast(X.tooLarge(p, f.size), true); return; }
    }
    // 題（要る）：ファイル名から埋めておき、直せる
    const inputs = list.map((f, i) => el('input', { type: 'text', id: 'attach-new-title-' + i, value: titleOf(f.name), maxlength: String(ATTACH_LIMITS.titleChars), 'aria-label': X.titleL + ' ' + f.name }));
    const v = await o.ask({ title: X.title, body: [el('p', { id: 'attach-titles', text: X.titles }), ...list.map((f, i) => el('label', {}, [el('span', { text: f.name }), inputs[i]]))], buttons: [{ id: 'cancel', label: X.cancel }, { id: 'ok', label: X.add1, pri: true }] });
    if (v !== 'ok') return;
    const titles = inputs.map((x) => clipChars(x.value.trim(), ATTACH_LIMITS.titleChars));
    if (titles.some((t) => !t)) { o.toast(X.needTitle, true); return; }
    await write(async (st) => {
      const have = new Map(st.files.map((f) => [f.path.toLowerCase(), f]));
      let total = st.plan.total, n = st.plan.include.length;
      const entries = listOf(st);
      const adds = [];
      for (const f of list) {
        const p = attachPathOf(f.name);
        const why = attachPathProblem(p);
        if (why) { o.toast(X.bad(p, why), true); return null; }
        if (have.has(p.toLowerCase()) || adds.some((a) => a.p.toLowerCase() === p.toLowerCase())) { o.toast(X.exists(p), true); return null; }
        if (f.size > ATTACH_LIMITS.fileBytes) { o.toast(X.tooLarge(p, f.size), true); return null; }
        if (total + f.size > ATTACH_LIMITS.totalBytes) { o.toast(X.total, true); return null; }
        if (++n > ATTACH_LIMITS.count) { o.toast(X.count, true); return null; }
        total += f.size;
        adds.push({ p, f });
      }
      // 中身で音声・動画を見分け、§3.8 の役割ごとの型と条件で確かめる（全部読んでから、どれも書く前に。断る理由は品質チェックと同じ言葉）
      const read = [], notes = [];
      for (const { p, f } of adds) {
        const bytes = await readFileBounded(f, { max: ATTACH_LIMITS.fileBytes, what: f.name });
        const media = attachMediaProblem(p, bytes.subarray(0, 64));
        if (media) { o.toast(X.media(p, media.kind), true); return null; }
        const role = guessRole(f.name);
        const probs = [...(await inspectAttachment(p, bytes)).problems, roleProblem(p, role)].filter(Boolean);
        const bad = probs.find(blocking);
        if (bad) { o.toast(X.refused + msgOf(bad), true); return null; }
        for (const x of probs) notes.push(msgOf(x));
        read.push({ p, f, bytes, role, title: titles[list.indexOf(f)] });
      }
      for (const { p, bytes, role, title } of read) {
        await st.ws.writeBytes(p, bytes);
        entries.push({ path: p, role, title });
      }
      await writeConfig(st.ws, st.conf, entries);
      return X.added(adds.length) + (notes.length ? ' · ' + notes.join(' · ') : '');
    });
  });
  const remove = held(async (p) => {
    const v = await o.ask({ title: X.title, body: [el('p', { id: 'attach-remove-ask', text: X.removeAsk(p) })], buttons: [{ id: 'cancel', label: X.cancel }, { id: 'ok', label: X.remove, pri: true }] });
    if (v !== 'ok') return;
    await write(async (st) => {
      if (st.files.some((f) => f.path === p)) await st.ws.remove(p, { max: ATTACH_LIMITS.fileBytes });
      await writeConfig(st.ws, st.conf, listOf(st).filter((e) => e.path !== p));
      return X.removed(p);
    });
  });
  const rename = held(async (p) => {
    const input = el('input', { type: 'text', id: 'attach-rename-input', value: p.slice(ATTACH_PREFIX.length) });
    const v = await o.ask({ title: X.rename, body: [el('label', {}, [el('span', { text: X.renameAsk }), input])], buttons: [{ id: 'cancel', label: X.cancel }, { id: 'ok', label: X.ok, pri: true }] });
    if (v !== 'ok') return;
    const q = ATTACH_PREFIX + input.value.trim().normalize('NFC');
    if (q === p) return;
    const why = attachPathProblem(q);
    if (why) { o.toast(X.bad(q, why), true); return; }
    const media = attachMediaProblem(q);
    if (media) { o.toast(X.media(q, media.kind), true); return; }
    const np = nameProblem(q);
    if (np) { o.toast(X.refused + msgOf(np), true); return; }
    await write(async (st) => {
      if (st.files.some((f) => f.path.toLowerCase() === q.toLowerCase())) { o.toast(X.exists(q), true); return null; }
      const bytes = await st.ws.readBytes(p, { max: ATTACH_LIMITS.fileBytes });
      // 新しい名前の型で、中身と役割を確かめ直す（拡張子を替えると型が変わる）
      const cur = st.entries.get(p);
      const probs = [...(await inspectAttachment(q, bytes)).problems, roleProblem(q, cur && ATTACH_ROLES.includes(cur.role) ? cur.role : guessRole(q))].filter(Boolean);
      const bad = probs.find(blocking);
      if (bad) { o.toast(X.refused + msgOf(bad), true); return null; }
      await st.ws.writeBytes(q, bytes);
      await st.ws.remove(p, { max: ATTACH_LIMITS.fileBytes });
      const entries = listOf(st);
      const e = entries.find((x) => x.path === p);
      if (e) e.path = q; else entries.push({ path: q, role: guessRole(q), title: titleOf(q.split('/').pop()) });
      await writeConfig(st.ws, st.conf, entries);
      return X.renamed(p, q);
    });
  });
  async function setMeta(p, role, title, description) {
    // 役割と型の組（§3.8）・題と説明の形（120 字・300 字まで、1 行）：書く前に断る
    const rp = role ? roleProblem(p, role) : null;
    if (rp) { o.toast(X.refused + msgOf(rp), true); if (o.isOpen()) await render(); return; }
    const tp = title ? titleProblem(title) : null;
    if (tp) { o.toast(X.refused + msgOf({ code: 'attachBadTitle', path: p, why: tp, max: ATTACH_LIMITS.titleChars }), true); if (o.isOpen()) await render(); return; }
    const dp = description ? descriptionProblem(description) : null;
    if (dp) { o.toast(X.refused + msgOf({ code: 'attachBadDescription', path: p, why: dp, max: ATTACH_LIMITS.descriptionChars }), true); if (o.isOpen()) await render(); return; }
    await write(async (st) => {
      const entries = listOf(st);
      let e = entries.find((x) => x.path === p);
      if (!e) { e = { path: p }; entries.push(e); }
      if (role) e.role = role; else delete e.role;
      if (title) e.title = title; else delete e.title;
      if (description) e.description = description; else delete e.description;
      await writeConfig(st.ws, st.conf, entries);
      return X.saved;
    });
  }

  // ライブの結果を取り込む（file：選んだ File。なければファイルを選ぶ窓）。作業フォルダは live-results/ に書く。1 ファイルはこの画面の中だけ
  const importLive = held(async (file) => {
    if (!file) { const inp = document.getElementById('attach-live-file'); if (inp) inp.click(); return; }
    if (file.size > RESULTS_MAX_BYTES) { o.toast(X.liveTooLarge(file.size), true); return; }
    let bytes;
    try { bytes = await readFileBounded(file, { max: RESULTS_MAX_BYTES, what: file.name }); } catch (e) { o.toast(X.liveTooLarge(file.size), true); return; }
    const r = parseResults(bytes);
    if (!r.ok) { o.toast(X.liveBad(r.errors[0] || r.code), true); return; }
    const ws = o.ws();
    if (!ws) return;
    const memory = ws.kind === 'memory';
    const { conf } = await readConfig(ws);
    const live = conf && conf.extensions && typeof conf.extensions === 'object' ? conf.extensions.live : null;
    const m = roomMatch(r.results, live);
    const s = summarizeResults(r.results);
    const skipNote = skippedNotice(r.skipped, o.lang);   // このバージョンが知らない項目（読まない。元のファイルはそのまま置く）
    const showNotice = !noticeSeen();
    if (showNotice || m !== 'match' || memory) {
      const v = await o.ask({ title: X.liveTitle, kind: m === 'match' ? '' : 'warn', body: [
        m === 'mismatch' ? el('p', { id: 'live-results-mismatch', cls: 'note bad', text: X.liveMismatch(r.results.room, live.room) }) : null,
        m === 'none' ? el('p', { id: 'live-results-mismatch', cls: 'note bad', text: X.liveNoRoom }) : null,
        skipNote ? el('p', { id: 'live-results-skipped', cls: 'note', text: skipNote }) : null,
        memory ? el('p', { id: 'live-results-session', cls: 'note', text: X.liveSessionOnly }) : null,
        showNotice || memory ? el('p', { id: 'live-results-privacy', text: X.livePrivacy }) : null,
        el('p', { cls: 'hint', id: 'live-results-what', text: `${r.results.room} · ${r.results.window.from.slice(0, 10)} · ${X.liveWhat(s.responses, s.questions)}` }),
      ], buttons: [{ id: 'cancel', label: X.cancel }, { id: 'ok', label: X.liveGo, pri: true }] });
      if (v !== 'ok') return;
      noticeDone();
    }
    // 1 ファイル：作業場所に書かない（保存しても Egatari ファイルに入らないように、この画面の中だけに持つ）
    if (memory) {
      if (o.ws() !== ws) return;
      const items = sessionOf(ws);
      const dup = [...items].find(([, v]) => v.bytes.length === bytes.length && v.bytes.every((x, i) => x === bytes[i]));
      if (dup) { o.toast(X.liveDup(dup[0]), true); return; }
      const p = resultsPath(r.results, (q) => items.has(q));
      items.set(p, { size: bytes.length, live: s, bytes });
      o.toast(X.liveAddedSession + (skipNote ? ' · ' + skipNote : ''));
      if (o.isOpen()) await render();
      return;
    }
    await write(async (st) => {
      // 同じ中身をもう置いてあれば置かない
      for (const f of st.results) {
        if (f.size !== bytes.length) continue;
        const b = await st.ws.readBytes(f.path, { max: RESULTS_MAX_BYTES });
        if (b.length === bytes.length && b.every((x, i) => x === bytes[i])) { o.toast(X.liveDup(f.path), true); return null; }
      }
      const have = new Set(st.results.map((f) => f.path.toLowerCase()));
      const p = resultsPath(r.results, (q) => have.has(q.toLowerCase()));
      await st.ws.writeBytes(p, bytes);
      // .gitignore があって live-results/ を外していなければ知らせる（書き換えない）
      let gi = null;
      try { gi = await st.ws.readText('.gitignore', { max: READ_LIMITS.json }); } catch { gi = null; }
      const giNote = gi !== null && !gitignoreCovers(gi) ? gitignoreNotice(o.lang) : null;
      return X.liveAdded(p) + (skipNote ? ' · ' + skipNote : '') + (giNote ? ' · ' + giNote : '');
    }, null, { rebuild: false });
  });
  // live-results/ の結果を削除する（作業フォルダ：.cache/edits/ にバックアップ。1 ファイル：この画面の中から外す）
  const removeResults = held(async (p) => {
    const ws = o.ws();
    if (!ws) return;
    if (ws.kind === 'memory') { sessionOf(ws).delete(p); o.toast(X.liveRemoved(p)); if (o.isOpen()) await render(); return; }
    const v = await o.ask({ title: X.liveSection, body: [el('p', { id: 'live-results-remove-ask', text: X.liveRemoveAsk(p) })], buttons: [{ id: 'cancel', label: X.cancel }, { id: 'ok', label: X.remove, pri: true }] });
    if (v !== 'ok') return;
    await write(async (st) => {
      if (st.results.some((f) => f.path === p)) await st.ws.remove(p, { max: RESULTS_MAX_BYTES });
      return X.liveRemoved(p);
    }, null, { rebuild: false });
  });
  // 添付にある結果（前のバージョンで取り込んだもの）を live-results/ へ移し、添付の一覧から外す（作業フォルダだけ）
  const moveOut = held(async (p) => {
    await write(async (st) => {
      if (st.ws.kind === 'memory' || !st.files.some((f) => f.path === p)) return null;
      const bytes = await st.ws.readBytes(p, { max: ATTACH_LIMITS.fileBytes });
      const r = parseResults(bytes);
      if (!r.ok) return null;
      const have = new Set(st.results.map((f) => f.path.toLowerCase()));
      const stem = p.split('/').pop().replace(/\.json$/i, '');
      let q = `${RDIR}/${stem}.json`;
      for (let n = 2; have.has(q.toLowerCase()); n++) q = `${RDIR}/${stem}-${n}.json`;
      await st.ws.writeBytes(q, bytes);
      await st.ws.remove(p, { max: ATTACH_LIMITS.fileBytes });
      await writeConfig(st.ws, st.conf, listOf(st).filter((e) => e.path !== p));
      return X.movedOut(p, q);
    });
  });

  // 描き直しの番号：読み込みの途中で次の描き直しが始まったら、古いほうは描かない（後から終わった古い描き直しが、新しい板を戻さない。handoff #151）
  let renders = 0;
  async function render() {
    const ws = o.ws();
    if (!ws) return;
    const seq = ++renders;
    let st;
    try { st = await state(); } catch (e) { if (seq === renders) o.openPanel(X.title, [el('p', { text: X.fail + (e.message || e) })]); return; }
    if (seq !== renders || o.ws() !== ws) return;
    const fileInput = el('input', { type: 'file', id: 'attach-file', multiple: 'multiple', hidden: 'hidden' });
    fileInput.addEventListener('change', () => { const fs = [...(fileInput.files || [])]; fileInput.value = ''; if (fs.length) addFiles(fs); });
    const liveInput = el('input', { type: 'file', id: 'attach-live-file', accept: '.json,application/json', hidden: 'hidden' });
    liveInput.addEventListener('change', () => { const f = (liveInput.files || [])[0]; liveInput.value = ''; if (f) importLive(f); });
    const rows = st.files.length ? st.files.map((f) => {
      const e = st.entries.get(f.path) || {};
      const sel = el('select', { 'data-attach-role': f.path, 'aria-label': X.role + ' ' + f.path }, [el('option', { value: '', text: X.noRole }), ...ATTACH_ROLES.map((r) => el('option', { value: r, text: X.roles[r] }))]);
      sel.value = ATTACH_ROLES.includes(e.role) ? e.role : '';
      const title = el('input', { type: 'text', 'data-attach-title': f.path, 'aria-label': X.titleL + ' ' + f.path, placeholder: X.titleL, maxlength: String(ATTACH_LIMITS.titleChars) });
      title.value = typeof e.title === 'string' ? e.title : '';
      // 説明（description。1〜2 文。ダウンロードの一覧の題の下に出る）
      const desc = el('input', { type: 'text', 'data-attach-desc': f.path, 'aria-label': X.descL + ' ' + f.path, placeholder: X.descPh, maxlength: String(ATTACH_LIMITS.descriptionChars) });
      desc.value = typeof e.description === 'string' ? e.description : '';
      const commit = () => {
        const t = title.value.trim(), d = desc.value.trim();
        if (!t && typeof e.title === 'string' && e.title.trim()) { o.toast(X.needTitle, true); title.value = e.title; return; }
        if (sel.value !== (ATTACH_ROLES.includes(e.role) ? e.role : '') || t !== (typeof e.title === 'string' ? e.title : '') || d !== (typeof e.description === 'string' ? e.description : '')) setMeta(f.path, sel.value, t, d);
      };
      sel.addEventListener('change', commit); title.addEventListener('change', commit); desc.addEventListener('change', commit);
      // 添付にあるライブの結果（前のバージョン）：印と、書き出しに入らない知らせ。作業フォルダなら「ファイルの外に移す」
      const liveBox = f.live ? el('div', { cls: 'attach-live', 'data-attach-live': f.path }, [
        el('p', { cls: 'note bad', 'data-attach-live-note': f.path, text: st.ws.kind === 'memory' ? X.liveInAttachFile : X.liveInAttach }),
        st.ws.kind === 'memory' ? null : el('button', { type: 'button', 'data-attach-move-out': f.path, text: X.moveOut, onclick: () => moveOut(f.path) }),
      ]) : null;
      return el('li', { cls: 'attach-row' + (f.live ? ' attach-learners' : ''), 'data-attach': f.path }, [
        el('div', { cls: 'attach-name' }, [el('b', { text: f.path.slice(ATTACH_PREFIX.length) }), el('span', { cls: 'hint', text: ' · ' + MB(f.size) }), f.live ? el('span', { cls: 'attach-badge', text: X.liveMark }) : null]),
        liveBox,
        el('div', { cls: 'attach-meta' }, [sel, title]),
        el('div', { cls: 'attach-desc' }, [desc]),
        el('div', { cls: 'row' }, [el('button', { type: 'button', 'data-attach-rename': f.path, text: X.rename, onclick: () => rename(f.path) }), el('button', { type: 'button', 'data-attach-remove': f.path, text: X.remove, onclick: () => remove(f.path) })]),
      ]);
    }) : [el('li', { cls: 'hint', text: X.none })];
    const probs = st.plan.problems.filter((x) => x.code !== 'attachNoRole');
    // ライブの結果の節（live-results/。Egatari ファイルには含まれない）：要約（質問の数・投票ごとの数）。字は参加者の入力なので textContent だけ
    const resultRows = st.results.length ? st.results.map((f) => el('li', { cls: 'attach-row attach-learners', 'data-live-result': f.path }, [
      el('div', { cls: 'attach-name' }, [el('b', { text: f.path.slice(RDIR.length + 1) }), el('span', { cls: 'hint', text: ' · ' + MB(f.size) }), el('span', { cls: 'attach-badge', text: X.liveMark })]),
      f.live ? el('div', { cls: 'attach-live' }, summaryLines(f.live, o.lang).map((t) => el('div', { text: t }))) : el('p', { cls: 'hint', text: X.liveUnreadable }),
      el('div', { cls: 'row' }, [el('button', { type: 'button', 'data-live-result-remove': f.path, text: X.remove, onclick: () => removeResults(f.path) })]),
    ])) : [el('li', { cls: 'hint', text: X.liveNone })];
    const resultsBox = el('div', { id: 'live-results-section' }, [
      el('h4', { text: X.liveSection }),
      el('p', { cls: 'hint', text: st.ws.kind === 'memory' ? X.liveSectionSession : X.liveSectionNote }),
      el('ul', { id: 'live-results-list', cls: 'attach-list' }, resultRows),
    ]);
    o.openPanel(X.title, [el('div', { id: 'attach-panel' }, [
      el('p', { cls: 'hint', text: X.lead }),
      el('div', { cls: 'row' }, [el('button', { type: 'button', id: 'attach-add', cls: 'pri', text: X.add, onclick: () => fileInput.click() }), el('button', { type: 'button', id: 'attach-live', text: X.live, onclick: () => liveInput.click() }), el('span', { cls: 'hint', text: X.limits })]),
      fileInput, liveInput,
      el('ul', { id: 'attach-list', cls: 'attach-list' }, rows),
      probs.length ? el('div', { id: 'attach-problems' }, [el('b', { text: X.problems }), el('ul', {}, probs.map((x) => el('li', { text: message(o.lang === 'en' ? 'en' : 'ja', x.code, x) })))]) : null,
      resultsBox,
    ])]);
  }
  return { open: render, refresh: () => (o.isOpen() ? render() : null), isBusy: () => busy, guessRole, importLive };
}
