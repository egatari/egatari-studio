// 画像の一部を隠す（塗りつぶす・ぼかす）を画素に焼き込んだ写しを作る（egatari redact。handoff #141）
//   egatari redact <image> --fill x,y,w,h [--fill …] [--blur x,y,w,h …] [-o out] [--replace]
//   node tools/redact.mjs <同上>
// 範囲は画像の画素（左上が 0,0。EXIF の向きを当てた後の向き）。画素の書き換えは編集アプリの「画像を挿入…」と同じ kit/core/redact.mjs を、
// ブラウザのページの中で動かす（kit/browser.mjs の順でブラウザを探す。tools/pdf.mjs と同じく、ないときはそのわけと入れ方を出す）。
// PNG → PNG、JPEG → JPEG、WebP → WebP（書き出し直すので EXIF などの埋め込み情報も落ちる）。SVG は画素でないので断る。
// 既定の出力は入力の横の <名前>-redacted.<拡張子>。元の画像は --replace のときだけ置き換える。置き換えないときは、元の画像がまだ
// フォルダにあること（個人の情報が写っていれば消すか移す）を知らせる。Egatari ファイルにはスライドが使うファイルだけが入るが、
// 作業フォルダの attachments/ の下のファイルは使っていなくても入る（kit/core/portable.mjs の添付、format §3.8）ので、そこにあればそう知らせる
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRegular, readRegularText, READ_LIMITS } from '../kit/bounded-read.mjs';
import { imageType } from '../kit/core/image-insert.mjs';
import { normBox } from '../kit/core/redact.mjs';
import { launch } from '../kit/browser.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp' };
export const USAGE = 'usage: egatari redact <image> --fill x,y,w,h [--fill …] [--blur x,y,w,h …] [-o out] [--replace]';

export function parseBox(s, mode) {
  const m = /^\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*$/.exec(String(s || ''));
  if (!m || !(Number(m[3]) > 0 && Number(m[4]) > 0)) throw Object.assign(new Error(`--${mode} ${s ?? ''}: write the area as x,y,w,h in image pixels (w and h above 0)`), { code: 'bad-args' });
  return { mode, x: Number(m[1]), y: Number(m[2]), w: Number(m[3]), h: Number(m[4]) };
}

// 作業フォルダの attachments/ の下か（上へたどって attachments というフォルダがあり、その親に deck.html か egatari.json がある）
export function underAttachments(file) {
  let d = path.dirname(path.resolve(file));
  for (;;) {
    const up = path.dirname(d);
    if (path.basename(d) === 'attachments' && ['deck.html', 'egatari.json'].some((f) => fs.existsSync(path.join(up, f)))) return true;
    if (up === d) return false;
    d = up;
  }
}

// 元の画像を、その作業フォルダ（上へたどって最初に deck.html のあるフォルダ）の deck.html が名前で使っているか → 作業フォルダからのパス | null
export function usedByDeck(file) {
  const abs = path.resolve(file);
  for (let d = path.dirname(abs); ; d = path.dirname(d)) {
    const deck = path.join(d, 'deck.html');
    if (fs.existsSync(deck)) {
      const rel = path.relative(d, abs).split(path.sep).join('/');
      let text = '';
      try { text = readRegularText(deck, { max: READ_LIMITS.source }).text; } catch { return null; }
      return text.includes(rel) ? rel : null;
    }
    if (path.dirname(d) === d) return null;
  }
}

// 画素に焼き込む：{out, mime, width, height, replaced}
export async function redact(file, boxes, o = {}) {
  if (!boxes.length) throw Object.assign(new Error('give at least one area: --fill x,y,w,h or --blur x,y,w,h'), { code: 'bad-args' });
  const buf = readRegular(file, { max: READ_LIMITS.default });
  const bytes = new Uint8Array(buf.buffer, buf.byteOffset, buf.length);
  const mime = imageType(bytes);
  if (mime === 'image/svg+xml') throw Object.assign(new Error(`${file}: an SVG image is not pixels, so parts of it cannot be hidden this way; convert it to PNG first`), { code: 'not-raster' });
  if (!EXT[mime]) throw Object.assign(new Error(`${file}: not a PNG, JPEG or WebP image`), { code: 'not-raster' });
  // ページには kit/core/redact.mjs の字をそのまま入れる（読み込みのない ESM。export を外せば普通のスクリプト）
  const code = fs.readFileSync(path.join(ROOT, 'kit', 'core', 'redact.mjs'), 'utf8').replace(/^export /gm, '');
  const b = await launch();
  let r;
  try {
    const p = await b.newPage();
    await p.setContent('<!doctype html><meta charset="utf-8"><title>redact</title>');
    await p.addScriptTag({ content: code });
    r = await p.evaluate(async ([b64, mime, boxes]) => {
      const bin = atob(b64), u = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
      const out = await bakeImage(u, mime, boxes);
      let s = '';
      for (let i = 0; i < out.bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, out.bytes.subarray(i, i + 0x8000));
      return { b64: btoa(s), mime: out.mime, width: out.width, height: out.height };
    }, [Buffer.from(bytes).toString('base64'), mime, boxes]);
  } finally { await b.close(); }
  const off = boxes.filter((x) => !normBox(x, r.width, r.height));
  if (off.length) throw Object.assign(new Error(`--${off[0].mode} ${off[0].x},${off[0].y},${off[0].w},${off[0].h} is outside the image (${r.width}×${r.height} pixels); nothing was written`), { code: 'bad-args' });
  const outBytes = Buffer.from(r.b64, 'base64');
  let out;
  if (o.replace) {
    if (r.mime !== mime) throw Object.assign(new Error(`${file}: this browser cannot write ${mime}; run without --replace to write a ${r.mime} copy`), { code: 'encode' });
    out = path.resolve(file);
  } else {
    const ext = EXT[r.mime];
    out = path.resolve(o.out || path.join(path.dirname(file), path.basename(file).replace(/\.[^.]+$/, '') + '-redacted.' + ext));
    if (out === path.resolve(file)) throw Object.assign(new Error(`${file}: the output is the original; use --replace to overwrite it`), { code: 'bad-args' });
  }
  // 書きかけの絵を残さない：横に書いてから名前を変える
  const tmp = out + '.redact-tmp';
  fs.writeFileSync(tmp, outBytes);
  fs.renameSync(tmp, out);
  return { out, mime: r.mime, width: r.width, height: r.height, replaced: !!o.replace };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log(USAGE + '\n'
      + '  bake filled (opaque black) or blurred areas into the pixels of a PNG, JPEG or WebP image; areas are x,y,w,h in image pixels\n'
      + '  名前や番号は --fill で隠してください。--blur は、字が少ないと元の字を推し量れることがあります\n'
      + '  hide names and numbers with --fill; with only a few characters, blurred text can sometimes be guessed\n'
      + '  default output: <name>-redacted.<ext> next to the image; the original is overwritten only with --replace');
    process.exit(args.length ? 0 : 1);
  }
  const boxes = [];
  let file = null, out = null, replace = false;
  try {
    for (let i = 0; i < args.length; i++) {
      const a = args[i];
      if (a === '--fill' || a === '--blur') boxes.push(parseBox(args[++i], a.slice(2)));
      else if (a === '-o' || a === '--out') out = args[++i];
      else if (a === '--replace') replace = true;
      else if (a.startsWith('-')) throw Object.assign(new Error(`unknown option: ${a}\n${USAGE}`), { code: 'bad-args' });
      else if (!file) file = a;
      else throw Object.assign(new Error(`one image at a time (${file}, ${a})\n${USAGE}`), { code: 'bad-args' });
    }
    if (!file) throw Object.assign(new Error(USAGE), { code: 'bad-args' });
    if (replace && out) throw Object.assign(new Error('--replace and -o cannot be used together'), { code: 'bad-args' });
    const r = await redact(path.resolve(file), boxes, { out: out && path.resolve(out), replace });
    const nf = boxes.filter((b) => b.mode === 'fill').length, nb = boxes.length - nf;
    const what = `（塗りつぶし ${nf}・ぼかし ${nb} / ${nf} filled, ${nb} blurred）`;
    if (r.replaced) {
      console.log(`元の画像を置き換えた / replaced the original: ${r.out}${what}`);
    } else {
      console.log(`隠した画像 / redacted image: ${r.out}${what}`);
      console.log(`元の画像はフォルダに残っている / the original is still in the folder: ${path.resolve(file)}`);
      console.log('  個人の情報が写っていれば、消すか、作業フォルダの外へ移す / if it shows personal information, delete it or move it out of the working folder.');
      const used = usedByDeck(file);
      if (used) console.log(`  deck.html はまだ元の画像（${used}）を使っている。隠した画像に書き換えるまで、Egatari ファイルには元の画像が入る / deck.html still uses the original (${used}); until it points to the redacted image, the original goes into the Egatari file.`);
      if (underAttachments(file)) console.log('  attachments/ の下のファイルは、スライドが使っていなくても Egatari ファイルに入る / files under attachments/ go into the Egatari file even when no slide uses them.');
      else if (!used) console.log('  Egatari ファイルに入るのはスライドが使う画像だけ（attachments/ の下を除く）/ only images the slides use go into the Egatari file (except files under attachments/).');
    }
  } catch (e) {
    console.error(e && e.message ? e.message : String(e));
    process.exit(1);
  }
}
