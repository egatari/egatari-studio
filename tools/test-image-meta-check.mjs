#!/usr/bin/env node
// test-all: unit
// 埋め込んだ画像の Exif・XMP などの知らせ（kit/core/image-meta-check.mjs の imageMetaFindings、品質チェックの imgMeta）と、
// その直し方の egatari strip-meta（tools/strip-meta.mjs）。ブラウザは要らない
//   (a) data: の JPEG（GPS つきの Exif）と SVG（Inkscape の書き込み）はスライドの番号・画像の番号・種類つきの warn。番号は imgTooLarge と同じ数え方
//   (b) 外した画像・向きだけの Exif・コメントだけの SVG・パーツの中・<template> の中・ファイルの参照は知らせない
//   (c) 言葉（日本語・英語）・決まり C-images・編集アプリにも出る（IN_EDITOR）・コマンド版と編集アプリが同じ関数を呼ぶ
//   (d) egatari strip-meta：既定は横に -stripped の写し（元はバイトまで同じ）。--replace は元を置き換える。外した後は知らせが消える。
//       外すものがなければ何も書かない。画像でないものと -o と --replace の組は断る。egatari --help に strip-meta がある
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { imageMetaFindings } from '../kit/core/image-meta-check.mjs';
import { imageSizeFindings } from '../kit/core/image-size.mjs';
import { stripImageMetadata } from '../kit/core/image-meta.mjs';
import { message } from '../kit/check-messages.mjs';
import { ruleOfCode } from '../kit/core/check-rules.mjs';
import { IN_EDITOR } from '../kit/core/check-parity.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
let fail = 0, count = 0;
const ok = (c, m) => { count++; console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const B = (...xs) => Buffer.concat(xs.map((x) => (Buffer.isBuffer(x) ? x : typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));

// JPEG（構造だけ）：Exif の IFD0 に Make と GPSInfo（GPS の IFD は空）
const seg = (m, body) => { const b = B(body); return B([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255], b); };
const tiffGps = B('MM\0*', [0, 0, 0, 8], [0, 2], [0x01, 0x0f, 0, 2, 0, 0, 0, 4], 'Fake', [0x88, 0x25, 0, 4, 0, 0, 0, 1, 0, 0, 0, 38], [0, 0, 0, 0], [0, 0], [0, 0, 0, 0]);
const SCAN = B(seg(0xdb, B([0], Buffer.alloc(64, 1))), seg(0xc0, [8, 0, 16, 0, 32, 1, 1, 0x11, 0]), seg(0xda, [1, 1, 0, 0, 63, 0]), [0x12, 0x34, 0xff, 0x00, 0x56], [0xff, 0xd9]);
const JPEG_GPS = B([0xff, 0xd8], seg(0xe0, B('JFIF\0', [1, 2, 0, 0, 72, 0, 72, 0, 0])), seg(0xe1, B('Exif\0\0', tiffGps)), SCAN);
const JPEG_ORIENT = B([0xff, 0xd8], seg(0xe1, B('Exif\0\0', 'MM\0*', [0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, 6, 0, 0, 0, 0, 0, 0])), SCAN);
const SVG_INK = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:export-filename="exports/fakename.png"><rect width="4" height="4"/></svg>');
const SVG_COMMENT = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><!-- by hand --><rect width="4" height="4"/></svg>');
const uri = (mime, b) => `data:${mime};base64,${Buffer.from(b).toString('base64')}`;
const img = (mime, b) => `<img alt="x" src="${uri(mime, b)}">`;
const slide = (body) => `<section class="slide"><h2>S</h2>${body}</section>`;

// ---------------------------------------------------------------- (a)(b)
{
  const html = slide('<p>no image</p>') + slide(img('image/jpeg', JPEG_ORIENT) + img('image/jpeg', JPEG_GPS))
    + slide(`<m-figure>${img('image/jpeg', JPEG_GPS)}</m-figure><template>${img('image/jpeg', JPEG_GPS)}</template><img alt="f" src="figs/a.jpg">`
      + img('image/svg+xml', SVG_COMMENT) + `<img alt="u" src="data:image/svg+xml,${encodeURIComponent(SVG_INK.toString())}">`);
  const r = imageMetaFindings(html);
  ok(JSON.stringify(r) === JSON.stringify([{ i: 1, sev: 'warn', code: 'imgMeta', a: { image: 2, kinds: ['gps', 'exif'] } }, { i: 2, sev: 'warn', code: 'imgMeta', a: { image: 4, kinds: ['tool'] } }]),
    '(a) JPEG with GPS (slide 2, image 2) and a URL-encoded Inkscape SVG (slide 3, image 4); orientation-only Exif, a comment-only SVG, parts, <template> and file references are not reported ' + JSON.stringify(r));
  ok(imageSizeFindings(html).find((f) => f.code === 'imgTotal')?.a.count === 4, '(a) the image numbers count the same images as imgTooLarge/imgTotal (4)');
  ok(imageMetaFindings(slide(img('image/jpeg', stripImageMetadata(JPEG_GPS, 'image/jpeg')))).length === 0, '(b) a stripped image is not reported');
  ok(imageMetaFindings(slide('<img alt="x" src="data:image/jpeg;base64,@@@">')).length === 0, '(b) an unreadable data: URI is not reported (nothing to read)');
}

// ---------------------------------------------------------------- (c)
{
  const a = { image: 2, kinds: ['gps', 'exif', 'xmp'] };
  ok(message('ja', 'imgMeta', a) === 'ファイルに埋め込む画像 2 に埋め込み情報（GPS の位置・Exif・XMP）が残っている：元の画像を egatari strip-meta <画像> --replace で外すか、編集アプリの「画像を挿入…」で入れ直す（どちらも画素は変えない）',
    '(c) ja: ' + message('ja', 'imgMeta', a));
  ok(message('en', 'imgMeta', a) === 'the file’s embedded image 2 still carries embedded information (GPS location, Exif, XMP): remove it from the original with egatari strip-meta <image> --replace, or insert the image again with Insert image… in the editor (neither changes the pixels)',
    '(c) en: ' + message('en', 'imgMeta', a));
  ok(ruleOfCode('imgMeta') === 'C-images' && IN_EDITOR.includes('imgMeta'), '(c) imgMeta belongs to C-images and is shown in the editor too');
  const check = fs.readFileSync(path.join(ROOT, 'kit', 'check.mjs'), 'utf8'), app = fs.readFileSync(path.join(ROOT, 'app', 'main.js'), 'utf8');
  ok(/imageMetaFindings\(built\.html\)/.test(check) && /imageMetaFindings\(S\.base\)/.test(app), '(c) kit/check.mjs and app/main.js call the same imageMetaFindings on the built document');
}

// ---------------------------------------------------------------- (d) egatari strip-meta
{
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-strip-meta-'));
  const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'egatari.mjs'), 'strip-meta', ...args], { encoding: 'utf8', cwd: work });
  try {
    fs.writeFileSync(path.join(work, 'photo.jpg'), JPEG_GPS);
    let r = cli('photo.jpg');
    const copy = path.join(work, 'photo-stripped.jpg');
    ok(r.status === 0 && fs.existsSync(copy) && Buffer.compare(fs.readFileSync(path.join(work, 'photo.jpg')), JPEG_GPS) === 0, '(d) default: a -stripped copy next to it; the original is byte for byte the same');
    ok(Buffer.compare(fs.readFileSync(copy), Buffer.from(stripImageMetadata(JPEG_GPS, 'image/jpeg'))) === 0 && /gps, exif/.test(r.stdout) && /the original is still in the folder/.test(r.stdout),
      '(d) the copy is what Insert image… would insert; the output names what went and that the original is still there');
    ok(imageMetaFindings(slide(img('image/jpeg', fs.readFileSync(copy)))).length === 0, '(d) the copy is no longer reported');
    r = cli('photo.jpg', '--replace');
    ok(r.status === 0 && Buffer.compare(fs.readFileSync(path.join(work, 'photo.jpg')), fs.readFileSync(copy)) === 0 && /removed from the original/.test(r.stdout), '(d) --replace overwrites the original');
    r = cli('photo.jpg');
    ok(r.status === 0 && /nothing was written/.test(r.stdout) && !fs.existsSync(path.join(work, 'photo-stripped.jpg.strip-tmp')), '(d) nothing to remove: says so and writes nothing');
    fs.writeFileSync(path.join(work, 'logo.svg'), SVG_INK);
    r = cli('logo.svg', '-o', 'clean.svg');
    ok(r.status === 0 && !/inkscape/.test(fs.readFileSync(path.join(work, 'clean.svg'), 'utf8')), '(d) SVG with -o: the Inkscape data goes');
    fs.writeFileSync(path.join(work, 'note.txt'), 'not an image');
    r = cli('note.txt');
    ok(r.status === 1 && /not a PNG, JPEG, WebP or SVG/.test(r.stderr), '(d) refuses a file that is not an image');
    r = cli('photo.jpg', '--replace', '-o', 'x.jpg');
    ok(r.status === 1 && /cannot be used together/.test(r.stderr), '(d) refuses --replace with -o');
    const h = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'egatari.mjs'), '--help'], { encoding: 'utf8' });
    ok(/strip-meta/.test(h.stdout), '(d) egatari --help lists strip-meta');
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
}

console.log(fail ? `\n${fail} of ${count} failed` : `\nall ${count} passed`);
process.exit(fail ? 1 : 0);
