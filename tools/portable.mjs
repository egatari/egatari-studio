// 持ち運べる 1 ファイル（format spec。拡張子は kit/core/format.mjs の FORMAT.FILE_EXT）とフォルダの相互変換（npm run portable -- …）
//
//   npm run portable -- unpack <file> <dir> [--force]          原稿と音声をフォルダに出す（スクリプトは実行しない）
//   npm run portable -- pack <dir> [-o out] [--play-only]      フォルダを 1 ファイルにする（= node kit/build.mjs <dir>/deck.html --portable）。
//                                                              ライブの結果はいつも入らない（--without-live-results は受け付けるだけ）
//   npm run portable -- attach <dir> <results.json>            ライブの結果（ライブのサービスからダウンロードした JSON）を作業フォルダの live-results/ に置く
//                                                              （添付にはしない。Egatari ファイルにも入らない。拡張 live §3）
//   npm run portable -- compare <file> <dir>                   作業フォルダから書き出した写しとそのフォルダの、書き出しの後に直した側（写し・フォルダ・両方）を言う
//
// unpack は <dir> の外に書かない。<dir> が空でなければ断る（--force で上書き。シンボリックリンクを通る書き込みは断る）。
// 音声の記録（index.audio）から audio/manifest.json を作り、設定のファイル（FORMAT.CONFIG_FILE）に docId・権利の表示・添付の一覧（index.attachments）を
// 書くので、展開したフォルダはそのまま build・pack できる（pack は添付の一覧を設定のファイルから読む）。
// 前のバージョンが添付にしたライブの結果（参加者の記録）は、attachments/ でなく live-results/ に書き、添付の一覧から落とす（拡張 live §3）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { readPortable, manifestFromAudio, FormatError, RE, LIMITS, vcsPathProblem, folderConfig, parseJsonStrict, exportPortable, exportedState, UNPACKED_RECORD, unpackedRecordText } from '../kit/core/portable.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { updateConfig } from '../kit/core/config-file.mjs';
import { LOCK_FILE, VENDOR_COMPONENTS, VERSION_RE, resolveComponent, parseLock, versionForSha } from '../kit/core/components-lock.mjs';
import { normalizeEol } from '../kit/core/identity-hash.mjs';
import { THEMES_LOCK_FILE, parseThemesLock, themeVersionForSha, themeUpdate, themePinnedWarning } from '../kit/core/themes-lock.mjs';
import { readRegular, READ_LIMITS } from '../kit/bounded-read.mjs';
import { CITEPROC_CREDIT } from '../kit/core/citeproc-credit.mjs';
import { buildPortable, defaultPortableOut, writeOutput, nodeEnv } from '../kit/build.mjs';
import { titleOf } from '../kit/core/export-name.mjs';
import { safeWriteFile, checkWritable, readContained } from '../kit/safe-fs.mjs';
import { parseResults, skippedNotice, resultsPath, roomMatch, summarizeResults, relocateResults, gitignoreCovers, gitignoreNotice, RESULTS_MAX_BYTES } from '../kit/core/live-results.mjs';
import { cliUsage } from '../kit/cli-hint.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 読む前に開いた fd の大きさを形式の上限（LIMITS.fileBytes）と比べ、超えるなら読まずに断る。通常のファイルだけ（FIFO で止まらない）、
// 写さずに（Buffer の上の Uint8Array のまま）読み取りに渡す（kit/bounded-read.mjs）
async function readSingleFile(file) {
  let buf;
  try { buf = readRegular(file, { max: LIMITS.fileBytes }); } catch (e) {
    if (e && e.code === 'read-over') throw new FormatError('file-too-large', `file is larger than ${LIMITS.fileBytes} bytes (${e.n})`);
    if (e && e.code === 'build-not-a-file') throw new FormatError('not-a-file', `${file} is not a regular file`);
    throw e;
  }
  return readPortable(new Uint8Array(buf.buffer, buf.byteOffset, buf.length));
}

// 展開する。返すもの：{written: [rel…], warnings}。展開したフォルダが原本になる：設定のファイルに書き出しの印（index.exportedFrom、§3.1）は
// 入れない（folderConfig は写さない）ので、次の書き出しが新しい印を書く
export async function unpack(file, dir, { force = false } = {}) {
  const r = await readSingleFile(file);
  const out = path.resolve(dir);
  if (fs.existsSync(out)) {
    if (!fs.lstatSync(out).isDirectory()) throw new FormatError('bad-target', `${dir} is not a directory`);
    if (fs.readdirSync(out).length && !force) throw new FormatError('not-empty', `${dir} is not empty (use --force to overwrite)`);
  }
  fs.mkdirSync(out, { recursive: true });
  const real = fs.realpathSync(out);
  const files = { ...r.files };
  if (Object.keys(r.audio).length) {
    if (files['audio/manifest.json']) throw new FormatError('bad-path', 'audio/manifest.json is reserved');
    files['audio/manifest.json'] = new TextEncoder().encode(manifestFromAudio(r.audio, { index: r.index }));
  }
  // 設定のファイル（§3.3・§3.8）：docId・索引の権利の表示・添付の一覧（index.attachments）を残す（展開したフォルダを組み直しても同じ文書と一覧。
  // 編集アプリの作業場所と同じ。kit/core/portable.mjs の folderConfig）
  const CFG = FORMAT.CONFIG_FILE;
  const cfgText = folderConfig(r.index, files[CFG] ? new TextDecoder().decode(files[CFG]) : null);
  if (cfgText !== null) files[CFG] = new TextEncoder().encode(cfgText);
  // 部品庫の部品の版を、設定のファイルの components に固定する（format spec §3.3：展開したフォルダを組み直しても版が黙って変わらないように。
  // 版は index.js の hash が合う手元の版、なければ記録の版。設定のファイルに components がもうあれば変えない。kit/core/components-lock.mjs）
  const pinned = unpackPins(r.index);
  if (Object.keys(pinned).length) {
    const text = files[CFG] ? new TextDecoder().decode(files[CFG]) : null;
    const conf = text !== null ? parseJsonStrict(text) : {};
    if (!Object.prototype.hasOwnProperty.call(conf, 'components')) files[CFG] = new TextEncoder().encode(updateConfig(text, text !== null ? { components: pinned } : { docId: r.index.docId, components: pinned }));
  }
  // ファイルが記録した部品庫のパーツ（名前・バージョン・sha256）を控える（format spec §3.3、handoff #121）。設定のファイルの components はバージョンだけなので、
  // 組み直すときに、手元の同じバージョンの写しの hash が記録と違うことに気づけない。書き出し（kit/core/portable.mjs）がこれと照らし、違えば断る。
  // .cache/ は書き出しに入らない（作業フォルダの控え）
  const recText = unpackedRecordText(r.index);
  if (recText !== null) files[UNPACKED_RECORD] = new TextEncoder().encode(recText);
  // 同梱のテーマの版も、設定のファイルの themes に固定する（themes.lock.json。記録の sha256 が合う版。kit/core/themes-lock.mjs）。
  // 書き出した 1 ファイルはもう themes を持つ（そのまま）。持たない前の 1 ファイルだけここで足す。前の版なら知らせる
  const tPinned = unpackThemePins(r.index);
  const tWarn = [];
  if (Object.keys(tPinned).length) {
    const text = files[CFG] ? new TextDecoder().decode(files[CFG]) : null;
    const conf = text !== null ? parseJsonStrict(text) : {};
    if (!Object.prototype.hasOwnProperty.call(conf, 'themes')) {
      files[CFG] = new TextEncoder().encode(updateConfig(text, text !== null ? { themes: tPinned } : { docId: r.index.docId, themes: tPinned }));
      const tl = themesLockAt(ROOT);
      for (const [name, v] of Object.entries(tPinned)) if (v !== tl.themes[name].current) tWarn.push(themePinnedWarning(themeUpdate(tl, name, v)));
    }
  }
  // ライブの結果（前のバージョンが添付にしたもの）：live-results/ に移し、設定のファイルの添付の一覧から落とす
  const lr = new Map(Object.entries(files));
  const rel = relocateResults(lr, files[CFG] ? new TextDecoder().decode(files[CFG]) : null);
  const relWarn = [];
  if (rel.moved.length) {
    for (const k of Object.keys(files)) delete files[k];
    Object.assign(files, Object.fromEntries(lr));
    if (rel.cfgText !== null) files[CFG] = new TextEncoder().encode(rel.cfgText);
    for (const m of rel.moved) relWarn.push(`"${m.from}" is live session results (participants' questions and answers): written to ${m.to} instead, and left out of the attachments (live extension §3)`);
  }
  const written = [];
  // 書く先は <dir> の中だけで、途中のフォルダも書く先もシンボリックリンクでないこと（壊れたリンクも。kit/safe-fs.mjs）。
  // どれか 1 つでも断るなら、何も書かないうちに断る
  // 版管理の制御のフォルダ（.git など）は書かない（handoff #189 の 1）。1 つでもあれば何も書かない
  const vcs = Object.keys(files).sort().filter((rel) => vcsPathProblem(rel));
  if (vcs.length) throw new FormatError('bad-path', `refusing to unpack: ${vcs.length} path${vcs.length === 1 ? '' : 's'} inside a version control folder (${vcs.slice(0, 3).join(', ')}): ${vcsPathProblem(vcs[0])}`);
  const targets = Object.keys(files).sort().map((rel) => {
    const target = path.resolve(real, ...rel.split('/'));
    if (!target.startsWith(real + path.sep)) throw new FormatError('bad-path', `refusing to write outside ${dir}: ${rel}`);
    return [rel, target];
  });
  const safe = (fn) => { try { return fn(); } catch (e) { if (e.code === 'unsafe-path') throw new FormatError('bad-path', e.message); throw e; } };
  for (const [, target] of targets) safe(() => checkWritable(real, target));
  for (const [rel, target] of targets) {
    safe(() => safeWriteFile(real, target, files[rel]));
    written.push(rel);
  }
  const warnings = [...r.warnings];
  warnings.push(...registryWarnings(r.index));
  warnings.push(...tWarn);
  warnings.push(...relWarn);
  return { written, warnings, index: r.index };
}

// 書き出した写し（1 ファイル）と、同じ docId の作業フォルダを、書き出しの印（index.exportedFrom、§3.1）で比べる。何も書かない。
// フォルダの今の sourceSha256 は、書き出しと同じ数え方で求める（組み立てる。設定のファイルは書かない）。
// 返すもの：{state: 'same' | 'copy' | 'folder' | 'both', docId, exportedSha256, copySha256, folderSha256}
export async function compare(file, dir) {
  const r = await readSingleFile(file);
  const st = exportedState(r.index, null, { sourceMatches: r.sourceMatches });
  if (!st) throw new FormatError('not-exported', `${file} has no exportedFrom: it was not exported from a working folder`);
  const src = entryOf(dir);
  const CFG = FORMAT.CONFIG_FILE, cp = path.join(path.dirname(src), CFG);
  let conf = null;
  try { conf = parseJsonStrict(readRegular(cp, { max: READ_LIMITS.json }).toString('utf8')); } catch { conf = null; }
  if (!conf || conf.docId !== r.index.docId) throw new FormatError('other-lesson', `${dir}: ${CFG} does not have the docId ${r.index.docId}: not the folder this copy was exported from`);
  const f = await exportPortable(nodeEnv, src, {});
  const s = exportedState(r.index, f.index.sourceSha256, { sourceMatches: r.sourceMatches });
  const state = s.both ? 'both' : s.copyEdited ? 'copy' : s.folderEdited ? 'folder' : 'same';
  return { state, docId: r.index.docId, exportedSha256: s.exportedSha256, copySha256: r.index.sourceSha256, folderSha256: f.index.sourceSha256 };
}
const COMPARE_TEXT = {
  same: 'neither was edited since the export',
  copy: 'the copy was edited since the export; the folder was not (unpack the copy to bring the edits back)',
  folder: 'the folder was edited since the export; the copy was not (export again to replace the copy)',
  both: 'both the copy and the folder were edited since the export: choose which to keep (they are not merged)',
};

// 部品庫の固定（components.lock.json）。読めなければ null
function lockAt(root) {
  try { return parseLock(fs.readFileSync(path.join(root, LOCK_FILE), 'utf8')); } catch { return null; }
}
// 展開で設定のファイルに書く版：{名前: 版}。文書の部品庫の部品ごとに、記録の hash が合う手元の版（components.lock.json）、なければ記録の版
export function unpackPins(index, root = ROOT) {
  const lock = lockAt(root);
  const out = {};
  for (const c of Array.isArray(index.components) ? index.components : []) {
    if (!c || c.source !== 'registry' || typeof c.name !== 'string' || !RE.registryName.test(c.name)) continue;
    const v = lock ? versionForSha(lock, c.name, c.sha256, c.version) : null;
    if (v) out[c.name] = v; else if (typeof c.version === 'string' && VERSION_RE.test(c.version)) out[c.name] = c.version;
  }
  return out;
}

// 同梱のテーマの版の固定（themes.lock.json）。読めなければ null
function themesLockAt(root) {
  try { return parseThemesLock(fs.readFileSync(path.join(root, THEMES_LOCK_FILE), 'utf8')); } catch { return null; }
}
// 展開で設定のファイルに書くテーマの版：{名前: 版}。文書の同梱のテーマごとに、記録の sha256 が合う版（今の版も）。合わないもの・固定のファイルにないものは書かない
export function unpackThemePins(index, root = ROOT) {
  const lock = themesLockAt(root);
  const out = {};
  if (!lock) return out;
  for (const t of Array.isArray(index.themes) ? index.themes : []) {
    if (!t || t.source !== 'registry' || typeof t.name !== 'string' || !RE.registryName.test(t.name)) continue;
    const v = themeVersionForSha(lock, t.name, t.sha256, t.version);
    if (v) out[t.name] = v;
  }
  return Object.fromEntries(Object.keys(out).sort().map((k) => [k, out[k]]));
}

// 部品庫・テーマ庫の部品が、このリポジトリの写しにあるか（なければ段 B・C の編集はできない）。返すもの：知らせの配列。
// 部品は index.js の sha256 で版を探し（components.lock.json。改行をそろえる前の CRLF の hash も）、その版の写し vendor/components/<名前>/<版>/index.js の
// 同一性の hash（改行をそろえる。kit/core/identity-hash.mjs）が固定のものかでも確かめる。
// 名前は文書が書いたもの（信頼しない）：1 つの識別子（RE.registryName。readPortable の検査器も断るが、ここでも確かめる）だけを
// 写しのフォルダに結び、実体が vendor/components/ の中にある普通のファイルだけを読む（readContained。外を指すリンクは読まない）
export function registryWarnings(index, root = ROOT) {
  const warnings = [];
  const regDir = path.join(root, ...VENDOR_COMPONENTS);
  const lock = lockAt(root);
  for (const c of index.components || []) {
    if (c.source !== 'registry') continue;
    if (typeof c.name !== 'string' || !RE.registryName.test(c.name)) { warnings.push(`component ${c.tag || '(library)'}: "${String(c.name).slice(0, 80)}" is not a registry name; not checked`); continue; }
    const known = !!lock && Object.prototype.hasOwnProperty.call(lock.components, c.name);
    const v = known ? versionForSha(lock, c.name, c.sha256, c.version) : null;
    let bytes = null;
    if (v) { try { bytes = readContained(regDir, path.join(resolveComponent(path, root, lock, c.name, v), 'index.js'), null, { max: READ_LIMITS.component }); } catch { bytes = null; } }
    // 組み直しには、記録の hash に合う写しが要る（format spec §3.3）。ファイルはこのままで再生できる
    const what = c.tag || `${c.name}@${c.version}`;
    if (!known) warnings.push(`component ${what} (${c.name} ${c.version}) is not in this registry; the file still plays as it is, but rebuilding it needs that version`);
    else if (!v) warnings.push(`component ${what}: this registry has a different version (hash differs from ${c.version}); the file still plays as it is, but rebuilding it needs a copy whose hash matches`);
    else if (bytes === null) warnings.push(`component ${what} (${c.name} ${v}) is in ${LOCK_FILE} but not in vendor/components`);
    else if (crypto.createHash('sha256').update(normalizeEol(bytes)).digest('hex') !== lock.components[c.name].sha256[v]) warnings.push(`component ${what}: vendor/components/${c.name}/${v}/index.js does not match ${LOCK_FILE}`);
  }
  for (const t of index.themes || []) {
    if (t.source === 'registry' && !(typeof t.name === 'string' && RE.registryName.test(t.name))) warnings.push(`theme "${String(t.name).slice(0, 80)}" is not a registry name`);
  }
  return warnings;
}

// フォルダの原稿（deck.html。なければ最上位の .html が 1 つだけのとき）
export function entryOf(dir) {
  if (fs.existsSync(path.join(dir, 'deck.html'))) return path.join(dir, 'deck.html');
  const html = fs.readdirSync(dir).filter((f) => /\.html?$/i.test(f));
  if (html.length === 1) return path.join(dir, html[0]);
  throw new Error(`no deck.html in ${dir}`);
}

// ライブの結果を作業フォルダの live-results/ に置く（拡張 live §3：参加者の記録なので、添付にせず Egatari ファイルにも入れない）：写しの Schema の形か・10 MiB まで。
// ファイルのライブ（FORMAT.CONFIG_FILE の extensions.live.room）と違えば知らせるが置く（ホストがライブを作り直したことがある）。
// 作業フォルダに .gitignore があって live-results/ を外していなければ知らせる（.gitignore は書き換えない）。
// 返すもの：{path, summary, warnings}。lang：知らせの言葉（'ja' | 'en'）
export async function importLiveResults(dir, file, { lang = 'ja' } = {}) {
  const deckDir = fs.realpathSync(path.resolve(dir));
  if (!fs.statSync(deckDir).isDirectory()) throw new FormatError('bad-target', `${dir} is not a working folder`);
  let buf;
  try { buf = readRegular(file, { max: RESULTS_MAX_BYTES }); } catch (e) {
    if (e && e.code === 'read-over') throw new FormatError('live-results-too-large', `${file} is larger than ${RESULTS_MAX_BYTES} bytes`);
    throw e;
  }
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const r = parseResults(bytes);
  if (!r.ok) throw new FormatError('not-live-results', `${file} is not live session results from the live service (${r.errors.slice(0, 3).join('; ')})`);
  const CFG = FORMAT.CONFIG_FILE;
  const cfgPath = path.join(deckDir, CFG);
  let conf = {};
  if (fs.existsSync(cfgPath)) conf = parseJsonStrict(readContained(deckDir, cfgPath, 'utf8', { max: READ_LIMITS.json }));
  const warnings = [];
  const skipNote = skippedNotice(r.skipped, lang);
  if (skipNote) warnings.push(skipNote);
  const live = conf.extensions && conf.extensions.live;
  const m = roomMatch(r.results, live);
  if (m === 'mismatch') warnings.push(`the results are for room ${r.results.room}, but this file's live settings name room ${live.room}; added anyway (the room may have been recreated)`);
  else if (m === 'none') warnings.push(`this file has no live session in ${CFG}; added anyway`);
  // 同じ中身をもう置いてあれば断る
  const abs = (p) => path.join(deckDir, ...p.split('/'));
  const rdir = path.join(deckDir, FORMAT.LIVE_RESULTS_DIR);
  if (fs.existsSync(rdir) && fs.lstatSync(rdir).isDirectory()) {
    for (const f of fs.readdirSync(rdir).sort()) {
      const p = path.join(rdir, f);
      const st = fs.lstatSync(p);
      if (st.isFile() && st.size === bytes.length && Buffer.from(bytes).equals(Buffer.from(readContained(deckDir, p, null, { max: RESULTS_MAX_BYTES })))) throw new FormatError('already-imported', `these results are already in ${FORMAT.LIVE_RESULTS_DIR}/${f}`);
    }
  }
  const rel = resultsPath(r.results, (p) => fs.existsSync(abs(p)));
  const target = abs(rel);
  checkWritable(deckDir, target);
  safeWriteFile(deckDir, target, bytes);
  // .gitignore（作業フォルダのルート）があって live-results/ を外していなければ知らせる
  const gi = path.join(deckDir, '.gitignore');
  if (fs.existsSync(gi) && fs.lstatSync(gi).isFile()) {
    let text = null;
    try { text = readContained(deckDir, gi, 'utf8', { max: READ_LIMITS.json }); } catch { text = null; }
    if (text !== null && !gitignoreCovers(text)) warnings.push(gitignoreNotice(lang));
  }
  return { path: rel, summary: summarizeResults(r.results), warnings };
}
// 前の名前（試験・呼び手のため）
export const attachLiveResults = importLiveResults;

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, ...rest] = process.argv.slice(2);
  const flags = new Set(rest.filter((a) => a.startsWith('--')));
  const oi = rest.indexOf('-o');
  const pos = rest.filter((a, i) => !a.startsWith('-') && !(oi >= 0 && i === oi + 1));
  try {
    if (cmd === 'unpack' && pos.length === 2) {
      const r = await unpack(pos[0], pos[1], { force: flags.has('--force') });
      console.log(`unpacked ${r.written.length} files (docId ${r.index.docId}) -> ${pos[1]}`);
      for (const w of r.warnings) console.warn('  ⚠ ' + w);
    } else if (cmd === 'compare' && pos.length === 2) {
      const r = await compare(pos[0], pos[1]);
      console.log(`${r.state}: ${COMPARE_TEXT[r.state]} (docId ${r.docId}; exported ${r.exportedSha256.slice(0, 12)}…, copy ${r.copySha256.slice(0, 12)}…, folder ${r.folderSha256.slice(0, 12)}…)`);
    } else if (cmd === 'pack' && pos.length === 1) {
      const src = entryOf(pos[0]);
      const playOnly = flags.has('--play-only');
      const r = await buildPortable(src, { playOnly });   // --without-live-results は受け付けるだけ（結果はいつも入らない）
      const out = path.resolve(oi >= 0 ? rest[oi + 1] : defaultPortableOut(src, playOnly, r.index?.metadata?.title || titleOf(r.html)));
      writeOutput(src, out, r.html);
      console.log(`packed ${r.stats.files} source files, ${r.stats.audio} audio (docId ${r.index.docId}, sourceSha256 ${r.index.sourceSha256.slice(0, 12)}…) -> ${out}`);
      for (const w of r.warnings) console.warn('  ⚠ ' + w);
      if (r.stats.citeproc) console.log(CITEPROC_CREDIT);   // citeproc-js の帰属の表示（CPAL-1.0 の Exhibit B。NOTICE）
    } else if (cmd === 'attach' && pos.length === 2) {
      const r = await importLiveResults(pos[0], pos[1], { lang: flags.has('--en') ? 'en' : 'ja' });
      console.log(`put live session results in ${r.path} (${r.summary.questions} questions, ${r.summary.polls.length} polls); not an attachment, never put in an Egatari file`);
      console.warn('  ⚠ the results contain what participants typed (questions, names if they gave one); they stay in this working folder and are sent nowhere');
      for (const w of r.warnings) console.warn('  ⚠ ' + w);
    } else {
      console.error(cliUsage('portable', 'usage: npm run portable -- unpack <file> <dir> [--force]\n       npm run portable -- pack <dir> [-o out] [--play-only]   (live session results are never put in the file)\n       npm run portable -- attach <dir> <results.json> [--en]   (puts the results in <dir>/live-results/)\n       npm run portable -- compare <file> <dir>'));
      process.exit(2);
    }
  } catch (e) {
    console.error(`portable ${cmd}: ${e.code ? `[${e.code}] ` : ''}${e.message}`);
    process.exit(1);
  }
}
