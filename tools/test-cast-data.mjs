#!/usr/bin/env node
// test-all: unit
// 拡張 cast のデータと台本の {face:…}（handoff #142 の 1。format spec の extensions/cast.md §2・§2.5・§3・§9、本体 §8.2）
//   (a) egatari.json の extensions.cast の形：正しいもの・誤ったもの（castInvalid の why）・layers に credit がなければ castNoCredit
//   (b) {face:…} は表示・ttsParts・inputHash・読み上げ・検索に入らない（足しても inputHash が変わらない）。区切りでもない
//   (c) faces の位置：発言の初め（bound が null）と、直前の区切り（段階の bounds の番号）
//   (d) 知らない表情は知らせて外す（narrFaceUnknown）、書き損じは narrFace
//   (e) 組み立て：画像はメタデータを外した data URI（deck-extensions）。1 ファイル：索引の extensions.cast と実行系、展開しても egatari.json の extensions はそのまま
//   (f) 大きさ：1 つ 200 KB、合わせて 8 MB（2 MB で警告）、look.size と違う画像
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { build, buildPortable } from '../kit/build.mjs';
import { unpack } from './portable.mjs';
import { validateCast, buildCast, stepFaces, stripImageMetadata, imageInfo, CAST_MESSAGES, CAST_LIMITS } from '../kit/core/cast.mjs';
import { parseNarration, faceProblems, presenterParts } from '../kit/core/narration-parse.mjs';
import { inputHash } from '../kit/core/portable.mjs';
import { sourceFindings } from '../kit/core/check-source.mjs';
import { spokenText } from '../kit/core/read-aloud.mjs';
import { findMatches } from '../kit/core/find-replace.mjs';
import { MESSAGES } from '../kit/check-messages.mjs';
import { IN_EDITOR } from '../kit/core/check-parity.mjs';
import { ruleOfCode } from '../kit/core/check-rules.mjs';
import { FORMAT } from '../kit/core/format.mjs';

let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cast-data-'));
const codes = (fs) => fs.map((f) => `${f.sev}:${f.code}`).sort();
const whys = (fs) => fs.filter((f) => f.code === 'castInvalid').map((f) => f.a.why);

// ---------------------------------------------------------------- PNG・WebP を作る
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type, 'latin1'), d = Buffer.from(data), out = Buffer.alloc(12 + d.length); out.writeUInt32BE(d.length, 0); t.copy(out, 4); d.copy(out, 8); out.writeUInt32BE(crc32(Buffer.concat([t, d])), 8 + d.length); return out; };
function png(w, h, { text = null, pad = 0 } = {}) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr),
    ...(text ? [chunk('tEXt', Buffer.from('Author\0' + text, 'latin1')), chunk('eXIf', Buffer.from('MM\0*' + text, 'latin1')), chunk('tIME', Buffer.from([7, 234, 12, 4, 1, 2, 3]))] : []),
    ...(pad ? [chunk('PADD', Buffer.alloc(pad))] : []),
    chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function webp(w, h, exif = null) {
  const vp8x = Buffer.alloc(10); vp8x[0] = exif ? 0x08 | 0x10 : 0x10; vp8x.writeUIntLE(w - 1, 4, 3); vp8x.writeUIntLE(h - 1, 7, 3);
  const vp8l = Buffer.alloc(6); vp8l[0] = 0x2f; vp8l.writeUInt32LE(((w - 1) & 0x3fff) | (((h - 1) & 0x3fff) << 14), 1);
  const rc = (type, d) => { const b = Buffer.alloc(8 + d.length + (d.length & 1)); b.write(type, 0, 'latin1'); b.writeUInt32LE(d.length, 4); d.copy(b, 8); return b; };
  const body = Buffer.concat([rc('VP8X', vp8x), rc('VP8L', vp8l), ...(exif ? [rc('EXIF', Buffer.from(exif, 'latin1'))] : [])]);
  const head = Buffer.alloc(12); head.write('RIFF', 0, 'latin1'); head.writeUInt32LE(4 + body.length, 4); head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}
const fromUri = (u) => Buffer.from(String(u).replace(/^data:[^,]*;base64,/, ''), 'base64');

const DRAWN = { v: 1, form: 'face', characters: { bob: { name: { ja: 'ボブ', en: 'Bob' }, colour: 'term', look: { kind: 'face', style: 'round' } }, alice: { name: 'アリス', colour: 'emph', look: { kind: 'face', style: 'drop' }, motion: { blink: { every: 4, spread: 0.5, for: 0.15 }, sway: { x: 2, y: 3, period: 3.5 } } } }, roles: { expert: 'bob', novice: 'alice' }, side: { expert: 'right', novice: 'left' } };
const LAYERS = { v: 1, form: 'band', characters: { bob: { name: 'Bob', colour: 'term', credit: 'Drawn by the authors', license: 'CC-BY-4.0', look: { kind: 'layers', size: [4, 4], layers: [
  { part: 'base', images: { default: 'cast/bob/base.png' } },
  { part: 'eyes', images: { open: 'cast/bob/eyes-open.png', closed: 'cast/bob/eyes-closed.webp', 'open@happy': 'cast/bob/eyes-open.png' } },
  { part: 'mouth', images: { closed: 'cast/bob/mouth-closed.png', open: 'cast/bob/mouth-open.png' } },
] } } }, roles: { expert: 'bob' } };

try {
  // ---------------------------------------------------------------- (a)
  ok(validateCast(DRAWN).findings.length === 0, '(a) drawn characters with roles, side, names per language and motion: valid');
  const vl = validateCast(LAYERS);
  ok(vl.findings.length === 0 && vl.images.length === 6, `(a) layered character: valid, 6 images to read (${codes(vl.findings)})`);
  ok(validateCast({ v: 1, characters: { bob: DRAWN.characters.bob } }).findings.length === 0, '(a) without form: characters for parts only, roles not required');
  const nine = Object.fromEntries('abcdefghi'.split('').map((c) => ['c' + c, DRAWN.characters.bob]));
  const bad = validateCast({ v: 2, form: 'side', characters: nine });
  ok(['v', 'form', 'tooMany', 'expert'].every((w) => whys(bad.findings).includes(w)), `(a) v 2, form "side", 9 characters, form without roles.expert (${whys(bad.findings)})`);
  const bad2 = validateCast({ v: 1, form: 'face', characters: { Bob: DRAWN.characters.bob, al: { name: '', colour: 'red', look: { kind: 'face', style: 'star' }, motion: { blink: { every: -1 } } } }, roles: { expert: 'bob', novice: 'carol' }, side: { expert: 'up' } });
  ok(['id', 'roleUnknown', 'name', 'colour', 'style', 'motion', 'side'].every((w) => whys(bad2.findings).includes(w)), `(a) bad id, unknown role character, empty name, colour not a role, unknown style, negative blink, bad side (${whys(bad2.findings)})`);
  ok(bad2.findings.every((f) => f.sev === 'error' && f.a.at.startsWith('extensions.cast')), '(a) each finding is an error that says where in extensions.cast');
  const bad3 = validateCast({ v: 1, characters: { bob: { name: 'Bob', colour: 'term', look: { kind: 'layers', size: [2000, 4], layers: [
    { part: 'eyes', images: { closed: 'a.png', 'open@smile': 'a.png', wink: 'a.png' } }, { part: 'mouth', images: { open: '../x.png' } }, { part: 'hat', images: { default: 'h.png' } }] } } } });
  ok(['size', 'expression', 'state', 'required', 'path', 'part'].every((w) => whys(bad3.findings).includes(w)), `(a) size over 1024, unknown expression variant, unknown state, eyes without open and mouth without closed, path outside the folder, unknown part (${whys(bad3.findings)})`);
  ok(bad3.findings.filter((f) => f.a.why === 'required').map((f) => f.a.state).sort().join() === 'closed,open', '(a) the required states are eyes.open and mouth.closed');
  ok(codes(bad3.findings).includes('warn:castNoCredit'), '(a) a layered character without credit: warning castNoCredit');
  ok(whys(validateCast(null).findings).join() === 'notObject' && whys(validateCast({ v: 1 }).findings).join() === 'characters', '(a) not an object; no characters');

  // ---------------------------------------------------------------- (b)
  const plain = parseNarration('## s\n[0] Expert: はじめ{cue}次{mark:x|box}終わり\nNovice: はい\n');
  const faced = parseNarration('## s\n[0] Expert: {face:happy}はじめ{cue}次{face:surprised}{mark:x|box}終わり{face:sad}\nNovice: {face:relaxed}はい\n');
  ok(await inputHash(plain[0]) === await inputHash(faced[0]), '(b) adding {face} leaves inputHash unchanged');
  ok(JSON.stringify(faced[0].turns.map((t) => [t.display, t.ttsParts])) === JSON.stringify(plain[0].turns.map((t) => [t.display, t.ttsParts])), '(b) display text and ttsParts are the same as without {face}');
  ok(faced[0].bounds.length === 2, '(b) {face} is not a boundary');
  ok(!/face/.test(spokenText('{face:happy}こんにちは{cue}{face:sad}さようなら', { lang: 'ja' })), '(b) read aloud does not read {face}');
  ok(!presenterParts('{face:happy}こんにちは{note:手を挙げてもらう}').some((p) => /face/.test(p.text || '')), '(b) the presenter\'s script does not show {face}');
  const fm = findMatches({ deck: '<html><body><section class="slide" id="s"><h2>x</h2></section></body></html>', narr: '## s\n[0] {face:happy}happy\n', query: 'happy' });
  ok(fm.matches.length === 1 && fm.matches[0].start === '## s\n[0] {face:happy}'.length, '(b) find and replace does not look inside {face:…}');

  // ---------------------------------------------------------------- (c)
  ok(JSON.stringify(stepFaces(faced[0].turns)) === JSON.stringify([[0, null, 'happy'], [0, 0, 'surprised'], [0, 1, 'sad'], [1, null, 'relaxed']]), `(c) faces: turn start (null), after the cue (0), after the mark (1), and the next turn's start is null (${JSON.stringify(stepFaces(faced[0].turns))})`);
  const two = parseNarration('## s\n[1] Expert: a{cue}b\nNovice: c{face:fear}d{cue}e{face:angry}\n');
  ok(JSON.stringify(stepFaces(two[0].turns)) === JSON.stringify([[1, null, 'fear'], [1, 1, 'angry']]), '(c) the bound index counts the boundaries of earlier turns of the step; a face before the turn\'s first boundary is null');

  // ---------------------------------------------------------------- (d)
  const unk = parseNarration('## s\n[0] {face:smile}こんにちは{face:happy\n');
  ok(!/smile/.test(unk[0].turns[0].display), '(d) an unknown expression is removed from the display text');
  ok(JSON.stringify(faceProblems('{face:smile}a{face: happy }b{face:sad')) === JSON.stringify([{ text: '{face:smile}', offset: 0, kind: 'unknown', expr: 'smile' }, { text: '{face:sad', offset: 28, kind: 'form' }]), '(d) faceProblems: unknown expression and unclosed {face:');
  ok(stepFaces(unk[0].turns).length === 0, '(d) an unknown expression is not written into faces');
  const sf = sourceFindings({ deck: '<!DOCTYPE html><html lang="ja"><body><section class="slide" id="s-aaaaaa"><h2>見出し</h2></section></body></html>', narration: '## 見出し {#s-aaaaaa}\n[0] {face:smile}こんにちは{face:x{y}\n' });
  ok(sf.some((f) => f.code === 'narrFaceUnknown' && f.sev === 'warn' && f.a.expr === 'smile') && sf.some((f) => f.code === 'narrFace' && f.sev === 'error'), `(d) the quality check (shared with the editor): narrFaceUnknown (warning) and narrFace (error) (${codes(sf.filter((f) => /Face/.test(f.code)))})`);

  // ---------------------------------------------------------------- (e)
  const D = path.join(tmp, 'deck');
  const put = (rel, b) => { fs.mkdirSync(path.dirname(path.join(D, rel)), { recursive: true }); fs.writeFileSync(path.join(D, rel), b); };
  put('deck.html', '<!DOCTYPE html>\n<html lang="ja" data-theme="default">\n<head>\n<meta charset="utf-8">\n<title>確かめ</title>\n</head>\n<body>\n<section class="slide" id="s-aaaaaa"><h2>見出し</h2>\n<p>本文</p>\n</section>\n</body>\n</html>\n');
  put('narration.md', '## 見出し {#s-aaaaaa}\n[0] Expert: {face:happy}こんにちは{cue}{face:surprised}ほら\n');
  put('cast/bob/base.png', png(4, 4, { text: 'Secret Person' }));
  put('cast/bob/eyes-open.png', png(4, 4, { text: 'Secret Person' }));
  put('cast/bob/eyes-closed.webp', webp(4, 4, 'Secret Person'));
  put('cast/bob/mouth-closed.png', png(4, 4));
  put('cast/bob/mouth-open.png', png(4, 4));
  const cfgText = JSON.stringify({ docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e5f', extensions: { cast: LAYERS, other: { v: 3, keep: [1, 2] } } }, null, 2) + '\n';
  put(FORMAT.CONFIG_FILE, cfgText);
  const b = build(path.join(D, 'deck.html'), { out: path.join(tmp, 'b.html') });
  ok(!b.stats.castFindings, `(e) build: no findings for valid data (${codes(b.stats.castFindings || [])})`);
  const ext = JSON.parse(b.html.match(/<script type="application\/json" id="deck-extensions">([\s\S]*?)<\/script>/)?.[1] || 'null');
  const img = ext && ext.cast.characters.bob.look.layers[1].images;
  ok(img && /^data:image\/png;base64,/.test(img.open) && /^data:image\/webp;base64,/.test(img.closed), '(e) build: deck-extensions holds cast with images as data URIs');
  ok(img && !fromUri(img.open).includes('Secret') && !fromUri(img.closed).includes('Secret') && !fromUri(ext.cast.characters.bob.look.layers[0].images.default).includes('Secret'), '(e) metadata stripped (PNG tEXt, eXIf, tIME; WebP EXIF)');
  ok(img && imageInfo(fromUri(img.open)).w === 4 && fromUri(img.closed).readUInt32LE(4) + 8 === fromUri(img.closed).length && !(fromUri(img.closed)[20] & 0x08), '(e) stripped images stay readable (PNG size, RIFF length, VP8X flag cleared)');
  ok(ext && JSON.stringify(ext.cast.faces) === JSON.stringify({ 's-aaaaaa:0': [[0, null, 'happy'], [0, 0, 'surprised']] }), `(e) faces written from the narration (${JSON.stringify(ext && ext.cast.faces)})`);
  ok(!/face:/.test(b.html.match(/id="deck-narration">([\s\S]*?)<\/script>/)[1]), '(e) deck-narration has no {face}');
  const noCast = build(path.join(D, 'deck.html'), { out: path.join(tmp, 'n.html') });
  fs.writeFileSync(path.join(D, FORMAT.CONFIG_FILE), JSON.stringify({ docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e5f' }));
  const nc = build(path.join(D, 'deck.html'), { out: path.join(tmp, 'n.html') });
  ok(!/id="deck-extensions"/.test(nc.html) && !nc.stats.castFindings && noCast.html.includes('deck-extensions'), '(e) without extensions.cast: no cast written, {face} only stripped');
  fs.writeFileSync(path.join(D, FORMAT.CONFIG_FILE), cfgText);
  const p = await buildPortable(path.join(D, 'deck.html'), { out: path.join(tmp, 'p' + FORMAT.FILE_EXT) });
  const ic = p.index.extensions && p.index.extensions.cast;
  ok(ic && JSON.stringify(ic.faces) === JSON.stringify(ext.cast.faces) && /^data:image\/png;base64,/.test(ic.characters.bob.look.layers[1].images.open), '(e) single file: index.extensions.cast with data URIs and faces');
  const rt = JSON.parse(p.html.match(/<script type="application\/json" id="deck-extensions">([\s\S]*?)<\/script>/)?.[1] || 'null');
  ok(rt && JSON.stringify(rt.cast) === JSON.stringify(ic), '(e) single file: the same cast in deck-extensions (§4)');
  ok(p.files && !Buffer.from(p.files['cast/bob/eyes-open.png']).includes('Secret') && imageInfo(p.files['cast/bob/eyes-open.png']), '(e) single file: the archived copy of the image is stripped too');
  const inCfg = JSON.parse(new TextDecoder().decode(p.files[FORMAT.CONFIG_FILE]));
  ok(JSON.stringify(inCfg.extensions) === JSON.stringify({ cast: LAYERS, other: { v: 3, keep: [1, 2] } }), '(e) single file: egatari.json keeps extensions (cast with paths, an unknown extension) unchanged');
  fs.writeFileSync(path.join(tmp, 'p' + FORMAT.FILE_EXT), p.html);
  const U = path.join(tmp, 'unpacked');
  await unpack(path.join(tmp, 'p' + FORMAT.FILE_EXT), U);
  ok(JSON.stringify(JSON.parse(fs.readFileSync(path.join(U, FORMAT.CONFIG_FILE), 'utf8')).extensions) === JSON.stringify({ cast: LAYERS, other: { v: 3, keep: [1, 2] } }), '(e) unpacked: egatari.json extensions unchanged');
  const again = await buildPortable(path.join(U, 'deck.html'), { out: path.join(U, 'out', 'p' + FORMAT.FILE_EXT) });
  ok(again.html === p.html, '(e) pack(unpack(x)) === x with characters');
  // 誤ったデータ：入れずに知らせる
  const broken = JSON.parse(cfgText); broken.extensions.cast.characters.bob.look.layers[2].images.closed = 'cast/bob/none.png';
  fs.writeFileSync(path.join(D, FORMAT.CONFIG_FILE), JSON.stringify(broken));
  const bb = build(path.join(D, 'deck.html'), { out: path.join(tmp, 'bb.html') });
  ok(codes(bb.stats.castFindings || []).join() === 'error:castImageMissing' && !/id="deck-extensions"/.test(bb.html), '(e) a missing image: castImageMissing, and no cast in the file');
  const pb = await buildPortable(path.join(D, 'deck.html'), { out: path.join(tmp, 'pb' + FORMAT.FILE_EXT) });
  ok(!(pb.index.extensions && pb.index.extensions.cast) && pb.warnings.some((w) => /extensions\.cast has errors/.test(w)), '(e) single file with errors: cast left out, with a warning');
  fs.writeFileSync(path.join(D, FORMAT.CONFIG_FILE), cfgText);

  // ---------------------------------------------------------------- (f)
  const one = (bytes, size = [4, 4]) => buildCast({ v: 1, characters: { bob: { name: 'B', colour: 'term', credit: 'c', look: { kind: 'layers', size, layers: [{ part: 'eyes', images: { open: 'a.png' } }] } } } }, { read: () => bytes, segs: [] });
  ok(one(png(4, 4, { pad: CAST_LIMITS.imageBytes })).findings.some((f) => f.code === 'castImageTooLarge' && f.sev === 'error'), '(f) an image over 200 KB: castImageTooLarge');
  ok(!one(png(4, 4, { pad: CAST_LIMITS.imageBytes - 200 })).findings.length, '(f) an image just under 200 KB: fine');
  ok(one(png(8, 4)).findings.some((f) => f.code === 'castImageSize' && f.a.w === 8), '(f) an image not of look.size: castImageSize');
  ok(one(Buffer.from('GIF89a......')).findings.some((f) => f.code === 'castImageType'), '(f) not PNG or WebP: castImageType');
  const many = (n, pad) => {
    const chars = {};
    for (let c = 0; c < 8; c++) chars['c' + c] = { name: 'C', colour: 'term', credit: 'c', look: { kind: 'layers', size: [4, 4], layers: [{ part: 'eyes', images: Object.fromEntries(Array.from({ length: n }, (_, k) => [k ? `open@${['neutral', 'happy', 'sad', 'angry', 'surprised', 'fear', 'relaxed'][k - 1]}` : 'open', `c${c}/${k}.png`])) }] } };
    const big = png(4, 4, { pad });
    return buildCast({ v: 1, characters: chars }, { read: () => big, segs: [] });
  };
  const m1 = many(6, 190000);   // 48 × 190 KB ≈ 9.1 MB
  ok(codes(m1.findings).join() === 'error:castTotal' && m1.data === null, `(f) over 8 MB in all: castTotal, no data (${codes(m1.findings)})`);
  const m2 = many(2, 190000);   // 16 × 190 KB ≈ 3 MB
  ok(codes(m2.findings).join() === 'warn:castLarge' && m2.data, `(f) over 2 MB in all: warning castLarge, data kept (${codes(m2.findings)})`);
  ok(stripImageMetadata(Buffer.from('not a png'), 'image/png') === null, '(f) stripping a broken image gives null');

  // ---------------------------------------------------------------- 言葉
  const arg = { at: 'extensions.cast.characters.bob', why: 'state', part: 'eyes', states: ['open', 'closed'], path: 'cast/bob/a.png', n: 250000, max: 200000, w: 8, h: 4, want: [4, 4], warn: 2000000, id: 'bob', t: '{face:smile}', expr: 'smile', line: 3 };
  for (const code of Object.keys(CAST_MESSAGES)) {
    const ja = CAST_MESSAGES[code].ja(arg), en = CAST_MESSAGES[code].en(arg);
    ok(MESSAGES[code] === CAST_MESSAGES[code] && IN_EDITOR.includes(code) && ruleOfCode(code), `${code}: the quality check and the editor use the same message, in a rule (${ruleOfCode(code)})`);
    ok(ja && en && !/undefined|NaN/.test(ja + en) && !/教材|原稿|デッキ|段階|lesson/i.test(ja + en), `${code}: ja and en, no words outside the glossary`);
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
console.log(fail ? `\n${fail} failed` : '\nall passed');
process.exit(fail ? 1 : 0);
