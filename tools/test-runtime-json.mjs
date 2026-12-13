#!/usr/bin/env node
// test-all: unit
// 実行系の JSON と音声の型と学習者向けの添付（handoff #166。format spec §2・§3.3・§5.1・§3.7・§3.8）
//   (a) M005 §2：口述原稿と metadata に </script>・<script>・<!-- を入れても、実行系の JSON のブロック（deck-narration・deck-audio・deck-meta…）に生の < がない。
//       どのブロックも JSON として読め、口述原稿の字がそのまま戻る。<script> の数は入れないときと同じ（通常の組み立て・1 ファイル・再生専用の派生）
//   (b) M029 §3.3・§5.1：audio/ の下のファイルの塊が音声でない型なら、読み手は bad-mime で断る。書き手は .mp3・.wav・.m4a に §5.1 の型を書き、
//       ほかの形式（.flac・.ogg・.opus・.webm・.aac）は入れずに知らせる（そのステップは音声なしで再生）
//   (c) M059 §3.8：Studio は学習者に添付を出さない（deck-attachments を書かない）。再生専用の派生は添付の塊を持たない
//   (d) M049・M051 §3.8：スライドの原稿か依存が参照するファイルは添付にしない（描画の資産として入れ、添付の一覧には載せずに知らせる）
//   node tools/test-runtime-json.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parse } from 'parse5';
import { makeDeck, silentWav } from './portable-fixtures.mjs';
import { build, buildPortable, nodeEnv } from '../kit/build.mjs';
import { scanDocument, replaceIndexText, readPortable, playOnly, exportPortable } from '../kit/core/portable.mjs';
import { FORMAT } from '../kit/core/format.mjs';

let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'runtime-json-'));
// 圧縮しない env（ffmpeg の有無で音声のパスと型が変わらないように）
const env = { ...nodeEnv, compressAudio: undefined };

// 文書の <script> 要素（HTML の解析器が切るとおり）：[{type, id, text}]
function scripts(html) {
  const out = [];
  const visit = (n) => {
    if (n.tagName === 'script') {
      const a = Object.fromEntries((n.attrs || []).map((x) => [x.name, x.value]));
      out.push({ type: (a.type || '').trim().toLowerCase(), id: a.id || '', text: (n.childNodes || []).map((c) => c.value || '').join('') });
    }
    for (const c of n.childNodes || []) visit(c);
    if (n.content) visit(n.content);
  };
  visit(parse(html));
  return out;
}
// JSON の中の字をすべて集める（キーも値も）
const strings = (v, acc = []) => { if (typeof v === 'string') acc.push(v); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { acc.push(k); strings(x, acc); } return acc; };

// ---------------------------------------------------------------- (a) M005
{
  const HOSTILE = '</script><script>globalThis.__m005=1</script> と <!-- も';
  const META = 'Test Author </script><!-- x';
  const mk = (name, hostile) => {
    const dir = makeDeck(path.join(work, name));
    if (hostile) {
      const n = path.join(dir, 'narration.md');
      fs.writeFileSync(n, fs.readFileSync(n, 'utf8').replace('一歩ずつ進みます。', '一歩ずつ進みます。' + HOSTILE));
      const c = path.join(dir, FORMAT.CONFIG_FILE), cfg = JSON.parse(fs.readFileSync(c, 'utf8'));
      cfg.metadata.attribution = META;
      fs.writeFileSync(c, JSON.stringify(cfg, null, 2) + '\n');
    }
    return path.join(dir, 'deck.html');
  };
  const builds = async (src) => {
    const plain = build(src).html;
    const port = (await exportPortable(env, src, { fromFolder: true })).html;
    return { plain, portable: port, 'play-only': playOnly(port) };
  };
  const clean = await builds(mk('m005-clean', false));
  const hostile = await builds(mk('m005-hostile', true));
  for (const kind of ['plain', 'portable', 'play-only']) {
    const ss = scripts(hostile[kind]), json = ss.filter((s) => s.type === 'application/json');
    ok(json.length > 0 && json.some((s) => s.id === 'deck-narration') && json.some((s) => s.id === 'deck-meta'), `M005 ${kind}: has deck-narration and deck-meta JSON blocks (${json.map((s) => s.id).join(', ')})`);
    const raw = json.filter((s) => s.text.includes('<')).map((s) => s.id);
    ok(raw.length === 0, `M005 ${kind}: no JSON block contains a raw "<" (${raw.join(', ') || 'none'})`);
    const bad = []; const parsed = new Map();
    for (const s of json) { try { parsed.set(s.id, JSON.parse(s.text)); } catch { bad.push(s.id); } }
    ok(bad.length === 0, `M005 ${kind}: every JSON block parses (${bad.join(', ') || 'all'})`);
    ok(strings(parsed.get('deck-narration')).some((t) => t.includes(HOSTILE)), `M005 ${kind}: deck-narration gives back the hostile narration text exactly`);
    ok(parsed.get('deck-meta') && parsed.get('deck-meta').attribution === META, `M005 ${kind}: deck-meta gives back the hostile attribution exactly`);
    ok(ss.length === scripts(clean[kind]).length, `M005 ${kind}: the same number of <script> elements as without the hostile text (${ss.length} / ${scripts(clean[kind]).length})`);
    ok(!ss.some((s) => /__m005/.test(s.text) && s.type !== 'application/json'), `M005 ${kind}: the hostile text is in no executable <script>`);
  }
  // 1 ファイルの索引も（§2。読み手が読めて、口述原稿が戻る）
  const r = await readPortable(hostile.portable);
  ok(new TextDecoder().decode(r.files['narration.md']).includes(HOSTILE), 'M005 portable: the index and archive give back narration.md with the hostile text');
}

// ---------------------------------------------------------------- (b) M029
{
  // 書き手：.mp3・.wav・.m4a のファイルに §5.1 の型（audio/mpeg・audio/wav・audio/mp4）
  const dir = makeDeck(path.join(work, 'm029'));
  const ad = path.join(dir, 'audio');
  const mp3 = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0x64]), Buffer.alloc(412)]);   // MPEG-1 Layer III の枠の頭だけ（中身は確かめない）
  const m4a = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypM4A '), Buffer.alloc(12)]);
  fs.writeFileSync(path.join(ad, 'seg_a.mp3'), mp3);
  fs.writeFileSync(path.join(ad, 'seg_b.m4a'), m4a);
  fs.writeFileSync(path.join(ad, 'seg_c.wav'), silentWav(0.4));
  const man = JSON.parse(fs.readFileSync(path.join(ad, 'manifest.json'), 'utf8'));
  const keys = Object.keys(man.segments);
  man.segments[keys[0]].file = 'seg_a.mp3';
  man.segments[keys[1]].file = 'seg_b.m4a';
  man.segments['s-step22:1'] = { file: 'seg_c.wav', dur: 0.4, cues: [], engine: 'dry-run' };
  fs.writeFileSync(path.join(ad, 'manifest.json'), JSON.stringify(man, null, 1));
  const r = await exportPortable(env, path.join(dir, 'deck.html'), { fromFolder: true });
  const mimeOf = (p) => r.index.blobs[r.index.files[p]] && r.index.blobs[r.index.files[p]].mime;
  const want = { 'audio/seg_a.mp3': 'audio/mpeg', 'audio/seg_b.m4a': 'audio/mp4', 'audio/seg_c.wav': 'audio/wav' };
  for (const [p, m] of Object.entries(want)) ok(mimeOf(p) === m, `M029 builder: ${p} is written as ${m} (§5.1): ${mimeOf(p)}`);
  ok(Object.keys(r.index.files).filter((p) => p.startsWith('audio/')).every((p) => ['audio/mpeg', 'audio/mp4', 'audio/wav'].includes(mimeOf(p))), 'M029 builder: every audio/ member has a §5.1 media type');

  // 読み手：audio/ の下の塊の型を音声でないものに書き換えると bad-mime で断る（索引の hash は付け直す）
  const base = r.html;
  const ix = JSON.parse(scanDocument(base).byId.get(FORMAT.INDEX_ID).text);
  ok(!!(await readPortable(base)), 'M029 reader: the unchanged file reads');
  for (const bad of ['text/plain', 'image/png', 'application/octet-stream', 'video/mp4']) {
    const x = JSON.parse(JSON.stringify(ix));
    x.blobs[x.files['audio/seg_a.mp3']].mime = bad;
    const html = await replaceIndexText(base, JSON.stringify(x, null, 1));
    let code = null;
    try { await readPortable(html); } catch (e) { code = e.code; }
    ok(code === 'bad-mime', `M029 reader: an audio/ member whose blob is ${bad} is refused with bad-mime (${code})`);
  }
}
{
  // 書き手：§5.1 にない形式は入れない。そのステップは音声なし、知らせにファイルの名前と変換のしかた。できたファイルは自分の読み手で読める（前は .webm を video/webm で書き、自分で断った）
  for (const e of ['.flac', '.ogg', '.opus', '.webm', '.aac']) {
    const dir = makeDeck(path.join(work, 'm029' + e.replace('.', '-')));
    const ad = path.join(dir, 'audio');
    const man = JSON.parse(fs.readFileSync(path.join(ad, 'manifest.json'), 'utf8'));
    const [k0, k1] = Object.keys(man.segments);
    fs.writeFileSync(path.join(ad, 'other' + e), Buffer.alloc(256, 1));
    man.segments[k0].file = 'other' + e;
    fs.writeFileSync(path.join(ad, 'manifest.json'), JSON.stringify(man, null, 1));
    const r = await exportPortable(env, path.join(dir, 'deck.html'), { fromFolder: true });
    const audioPaths = Object.keys(r.index.files).filter((p) => p.startsWith('audio/'));
    ok(audioPaths.length > 0 && audioPaths.every((p) => ['audio/mpeg', 'audio/mp4', 'audio/wav'].includes(r.index.blobs[r.index.files[p]].mime)) && !audioPaths.includes('audio/other' + e), `M029 builder ${e}: not written; every audio/ member is §5.1 (${audioPaths.join(', ')})`);
    ok(!r.index.audio[k0] && !!r.index.audio[k1], `M029 builder ${e}: that step has no audio record; the other step keeps its own`);
    ok(r.warnings.some((w) => w.includes(`"other${e}"`) && /not MP3, AAC in MP4 \(\.m4a\) or WAV/.test(w) && w.includes('other.mp3')), `M029 builder ${e}: the author is told which file, why, and how to convert it`);
    ok(!!(await readPortable(r.html)), `M029 ${e}: the file reads with its own reader`);
  }
}

// ---------------------------------------------------------------- (c) M059
{
  const dir = makeDeck(path.join(work, 'm059'));
  fs.mkdirSync(path.join(dir, 'attachments'));
  fs.writeFileSync(path.join(dir, 'attachments', 'answers.txt'), 'answers kept from learners\n');
  fs.writeFileSync(path.join(dir, 'attachments', 'manuscript.md'), '# manuscript\n');
  const c = path.join(dir, FORMAT.CONFIG_FILE), cfg = JSON.parse(fs.readFileSync(c, 'utf8'));
  cfg.attachments = [{ path: 'attachments/answers.txt', role: 'supplement', title: 'Answers' }, { path: 'attachments/manuscript.md', role: 'source', title: 'Manuscript' }];
  fs.writeFileSync(c, JSON.stringify(cfg, null, 2) + '\n');
  const r = await exportPortable(env, path.join(dir, 'deck.html'), { fromFolder: true });
  ok((r.index.attachments || []).length === 2, 'M059: the editor sees both attachments in index.attachments');
  ok(!scripts(r.html).some((s) => s.id === 'deck-attachments'), 'M059 portable: no deck-attachments block (Studio offers no attachments to learners)');
  const po = playOnly(r.html);
  ok(!scripts(po).some((s) => s.id === 'deck-attachments'), 'M059 play-only: no deck-attachments block');
  const aIds = new Set(Object.entries(r.index.files).filter(([p]) => p.startsWith('attachments/')).map(([, id]) => id));
  const left = [...aIds].filter((id) => po.includes(`egatari-b-${id}-0`));
  ok(aIds.size === 2 && left.length === 0, `M059 play-only: carries no attachment blob (${left.join(', ') || 'none'})`);
  ok(!po.includes('answers kept from learners'), 'M059 play-only: the hidden material is not in the file');
}

// ---------------------------------------------------------------- (d) M049・M051
{
  const dir = path.join(work, 'm049'); fs.mkdirSync(dir);
  makeDeck(dir);
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  fs.mkdirSync(path.join(dir, FORMAT.ATTACH_DIR));
  fs.writeFileSync(path.join(dir, FORMAT.ATTACH_DIR, 'fig.png'), png);
  fs.writeFileSync(path.join(dir, FORMAT.ATTACH_DIR, 'notes.txt'), 'plain notes\n');
  const dp = path.join(dir, 'deck.html');
  const deck = fs.readFileSync(dp, 'utf8');
  const withImg = deck.replace('<p class="sub">試験用</p>', `<p class="sub">試験用</p><img alt="fig" src="${FORMAT.ATTACH_DIR}/fig.png">`);
  ok(withImg !== deck, 'M049 fixture: the slide references a file under attachments/');
  fs.writeFileSync(dp, withImg);
  const cp = path.join(dir, FORMAT.CONFIG_FILE);
  const cfg = JSON.parse(fs.readFileSync(cp, 'utf8'));
  cfg[FORMAT.ATTACH_KEY] = [{ path: `${FORMAT.ATTACH_DIR}/fig.png`, role: 'supplement', title: 'Figure' }, { path: `${FORMAT.ATTACH_DIR}/notes.txt`, role: 'supplement', title: 'Notes' }];
  fs.writeFileSync(cp, JSON.stringify(cfg, null, 2));
  const r = await buildPortable(dp, { out: path.join(dir, 'out.html') });
  const listed = (r.index.attachments || []).map((a) => a.path);
  ok(!listed.includes(`${FORMAT.ATTACH_DIR}/fig.png`) && listed.includes(`${FORMAT.ATTACH_DIR}/notes.txt`), `M049: the referenced file is not listed as an attachment, the other one is (${JSON.stringify(listed)})`);
  ok(r.warnings.some((w) => w.includes(`attachment "${FORMAT.ATTACH_DIR}/fig.png" is used by the slides or a part`)), 'M049: the author is told why it is not an attachment');
  ok(Object.keys(r.index.files).includes(`${FORMAT.ATTACH_DIR}/fig.png`) && /<img alt="fig" src="data:image\/png/.test(r.html), 'M049: it stays in the file as a rendering asset (in the archive, drawn on the slide)');
  const rd = await readPortable(r.html);
  ok(rd.sourceMatches && !(rd.index.attachments || []).some((a) => a.path === `${FORMAT.ATTACH_DIR}/fig.png`), 'M049: the file reads, and its index lists no referenced file as an attachment');
}

fs.rmSync(work, { recursive: true, force: true });
console.log(fails ? `\n${fails} failed` : '\nall passed');
process.exit(fails ? 1 : 0);
