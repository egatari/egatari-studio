// 画像の埋め込み情報（Exif・XMP など）を外した写しを作る（egatari strip-meta。handoff #153 の 3）
//   egatari strip-meta <image> [-o out] [--replace]
//   node tools/strip-meta.mjs <同上>
// 品質チェックの imgMeta（kit/core/image-meta-check.mjs）の直し方。編集アプリの「画像を挿入…」と同じ kit/core/image-meta.mjs の stripImageMetadata を使う：
// 塊を選んで並べ直すだけで、画素のデータは 1 バイトも変えない（ブラウザは要らない）。向き（Orientation）は残す。PNG・JPEG・WebP・SVG。
// 既定の出力は入力の横の <名前>-stripped.<拡張子>。元の画像は --replace のときだけ置き換える。外すものがなければ何も書かない
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRegular, READ_LIMITS } from '../kit/bounded-read.mjs';
import { imageType } from '../kit/core/image-insert.mjs';
import { stripImageMetadata, imageMetadataFound } from '../kit/core/image-meta.mjs';

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/svg+xml': 'svg' };
export const USAGE = 'usage: egatari strip-meta <image> [-o out] [--replace]';

// 外す：{out, kinds, replaced}。外すものがなければ out は null（何も書かない）
export function stripMeta(file, o = {}) {
  const buf = readRegular(file, { max: READ_LIMITS.default });
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const mime = imageType(bytes);
  if (!EXT[mime]) throw Object.assign(new Error(`${file}: not a PNG, JPEG, WebP or SVG image`), { code: 'bad-type' });
  const kinds = imageMetadataFound(bytes, mime);
  const stripped = stripImageMetadata(bytes, mime);
  if (!kinds || !stripped) throw Object.assign(new Error(`${file}: the image could not be read as ${mime}; nothing was written`), { code: 'unreadable' });
  if (!kinds.length) return { out: null, kinds, replaced: false };
  let out;
  if (o.replace) out = path.resolve(file);
  else {
    out = path.resolve(o.out || path.join(path.dirname(file), path.basename(file).replace(/\.[^.]+$/, '') + '-stripped.' + EXT[mime]));
    if (out === path.resolve(file)) throw Object.assign(new Error(`${file}: the output is the original; use --replace to overwrite it`), { code: 'bad-args' });
  }
  // 書きかけのファイルを残さない：横に書いてから名前を変える
  const tmp = out + '.strip-tmp';
  fs.writeFileSync(tmp, stripped);
  fs.renameSync(tmp, out);
  return { out, kinds, replaced: !!o.replace };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(USAGE + '\n'
      + '  remove embedded information (Exif other than orientation, GPS, XMP, IPTC, text notes, SVG metadata and drawing-tool data) from a PNG, JPEG, WebP or SVG image\n'
      + '  画素は変えない（埋め込み情報の塊だけを外す）/ the pixels are not changed; only the blocks of embedded information are dropped\n'
      + '  default output: <name>-stripped.<ext> next to the image; the original is overwritten only with --replace');
    process.exit(args.length ? 0 : 1);
  }
  let file = null, out = null, replace = false;
  try {
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '-o' || a === '--out') out = args[++i];
      else if (a === '--replace') replace = true;
      else if (a.startsWith('-')) throw Object.assign(new Error(`unknown option: ${a}\n${USAGE}`), { code: 'bad-args' });
      else if (!file) file = a;
      else throw Object.assign(new Error(`one image at a time (${file}, ${a})\n${USAGE}`), { code: 'bad-args' });
    }
    if (!file) throw Object.assign(new Error(USAGE), { code: 'bad-args' });
    if (replace && out) throw Object.assign(new Error('--replace and -o cannot be used together'), { code: 'bad-args' });
    const r = stripMeta(path.resolve(file), { out: out && path.resolve(out), replace });
    if (!r.out) console.log(`外す埋め込み情報はない（何も書かなかった）/ no embedded information to remove (nothing was written): ${path.resolve(file)}`);
    else if (r.replaced) console.log(`元の画像から外した / removed from the original: ${r.out}（${r.kinds.join(', ')}）`);
    else {
      console.log(`外した写し / copy without it: ${r.out}（${r.kinds.join(', ')}）`);
      console.log(`元の画像はフォルダに残っている / the original is still in the folder: ${path.resolve(file)}`);
      console.log('  deck.html が元の画像を使っていれば、写しに書き換えるか --replace で置き換える / if deck.html uses the original, point it to the copy or run again with --replace.');
    }
  } catch (e) {
    console.error(e && e.message ? e.message : String(e));
    process.exit(1);
  }
}
