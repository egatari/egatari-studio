// Egatari ファイルを順につなぐ（handoff #132）。先頭のファイルの後ろに、2 つ目からのスライドを順に足し、新しい docId の 1 ファイルにする
//   egatari join a.ega.html b.ega.html … [-o out.ega.html]
//   node tools/join.mjs <同上>
// 既定の出力：先頭のファイルと同じフォルダの <先頭の名前>-joined.ega.html。決まりと断るものは kit/core/join.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { unpack } from './portable.mjs';
import { joinFolders, JoinError } from '../kit/core/join.mjs';
import { buildPortable } from '../kit/build.mjs';
import { safeWriteFile } from '../kit/safe-fs.mjs';
import { FORMAT } from '../kit/core/format.mjs';
import { readRegular } from '../kit/bounded-read.mjs';
import { LIMITS } from '../kit/core/portable.mjs';

const readDir = (dir) => {
  const out = {};
  (function rec(rel) {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) rec(r);
      else if (e.isFile()) { const b = readRegular(path.join(dir, r), { max: LIMITS.fileBytes }); out[r] = new Uint8Array(b.buffer, b.byteOffset, b.length); }   // unpack が書いたばかりのファイル（上限は 1 ファイルの大きさ）
    }
  })('');
  return out;
};

// o.at：先頭のファイルのスライドのうち、入れる場所より前に残す枚数（編集アプリの「入れる場所」と同じ。CLI は使わず、並べた順に最後へ）
export async function join(inputs, o = {}) {
  if (inputs.length < 2) throw new JoinError('too-few', 'choose two or more Egatari files to join');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-join-'));
  try {
    const parts = [];
    for (const [i, f] of inputs.entries()) {
      const dir = path.join(tmp, `in-${i + 1}`);
      let u;
      try { u = await unpack(f, dir); } catch (e) {
        if (e && e.code === 'no-source') throw new JoinError('no-source', `${path.basename(f)}: it has no slide source (a play-only file or a built page) and cannot be joined`, { file: path.basename(f) });
        throw e;
      }
      parts.push({ name: path.basename(f), files: readDir(dir), index: u.index });
    }
    const r = await joinFolders(parts, { ...(o.rand ? { rand: o.rand } : {}), ...(o.at !== undefined ? { at: o.at } : {}) });
    const outDir = path.join(tmp, 'joined');
    fs.mkdirSync(outDir);
    const real = fs.realpathSync(outDir);
    for (const [rel, b] of Object.entries(r.files)) { fs.mkdirSync(path.dirname(path.join(real, rel)), { recursive: true }); safeWriteFile(real, path.join(real, rel), b); }
    const b = await buildPortable(path.join(outDir, 'deck.html'), { identity: r.identity });
    const first = path.resolve(inputs[0]);
    const out = path.resolve(o.out || path.join(path.dirname(first), path.basename(first).replace(/(\.ega)?\.html?$/i, '') + '-joined' + FORMAT.FILE_EXT));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, b.html);
    return { out, docId: r.identity.docId, derivedFrom: r.identity.derivedFrom, warnings: [...r.warnings, ...b.warnings], slides: (b.html.match(/<section\b[^>]*\bclass="[^"]*\bslide\b/g) || []).length };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log('usage: egatari join <a.ega.html> <b.ega.html> … [-o out.ega.html]\n'
      + '  adds the slides, script, audio, comments and attachments of each file after the first, in order, as a new document\n'
      + '  the theme and display settings are the first file\'s; files with a different language or license, play-only files and files with a book are refused\n'
      + '  default: <first>-joined.ega.html next to the first file');
    process.exit(args.length ? 0 : 1);
  }
  const i = args.findIndex((a) => a === '-o' || a === '--out');
  const out = i >= 0 ? args.splice(i, 2)[1] : null;
  try {
    const r = await join(args.map((a) => path.resolve(a)), { out });
    for (const w of r.warnings) console.warn('  note: ' + w);
    console.log(`joined: ${r.out}（${args.length} ファイル、${r.slides} 枚 / ${args.length} files, ${r.slides} slides）`);
  } catch (e) {
    console.error((e && e.message) || String(e));
    process.exit(1);
  }
}
