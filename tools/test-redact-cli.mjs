// egatari redact（tools/redact.mjs。handoff #141）の試験：node tools/test-redact-cli.mjs [作業用のフォルダ]
// ブラウザが要る（画素の書き換えはページの中の kit/core/redact.mjs）。作業フォルダ（deck.html が figs/shot.png を使う）の写しで：
// 1. 既定：横に shot-redacted.png。元の画像はバイトまで同じ。出力は範囲の中だけが違う（塗りつぶしは黒、ぼかしは元の一意の色が 1 つもない）。
//    元の画像がまだフォルダにあること・deck.html がまだ元の画像を使っていることを知らせる
// 2. attachments/ の下の画像は、使っていなくても Egatari ファイルに入ることを知らせる。どこからも使っていない画像はスライドが使う画像だけが入ると知らせる
// 3. --replace：元の画像を置き換える（-redacted の写しは作らない）
//    元の画像の埋め込み情報（tEXt・zTXt・iTXt・tIME・eXIf）は出力に残らない（IHDR・PLTE・tRNS・IDAT・IEND だけ）
// 4. 断る：SVG・画像の外の範囲（何も書かない）・範囲なし・範囲の形。egatari --help に redact がある
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const work = path.resolve(process.argv[2] || fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-redact-')));
fs.rmSync(work, { recursive: true, force: true });
fs.mkdirSync(work, { recursive: true });
let fails = 0;
const ok = (cond, msg) => { console.log((cond ? '  ok   ' : '  FAIL ') + msg); if (!cond) fails++; };
const sha = (f) => crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');
const cli = (...args) => spawnSync(process.execPath, [path.join(ROOT, 'bin', 'egatari.mjs'), 'redact', ...args], { encoding: 'utf8', cwd: work });

// ---------------------------------------------------------------- PNG（書く：RGB 8 bit。読む：RGB・RGBA 8 bit、フィルタ 0〜4、インターレースなし）
const W = 160, H = 90;
const orig = (x, y) => [(x * 3) & 255, (y * 5) & 255, 64 + ((x + y) & 63)];   // 位置ごとに違う色（不透明）
function crc(b) { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1)); } return ~c >>> 0; }
function chunk(type, data) { const t = Buffer.from(type), len = Buffer.alloc(4), c = Buffer.alloc(4); len.writeUInt32BE(data.length); c.writeUInt32BE(crc(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, c]); }
function writePng() {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4); ihdr[8] = 8; ihdr[9] = 2;
  const raw = Buffer.alloc((W * 3 + 1) * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) raw.set(orig(x, y), y * (W * 3 + 1) + 1 + x * 3);
  // 埋め込み情報の塊（名前・番号の入った字、EXIF、時刻）：書き出し直した画像に 1 つも残らないこと
  const exif = Buffer.concat([Buffer.from('MM\0*\0\0\0\x08', 'latin1'), Buffer.from('Owner: Taro Yamada 1234-5678')]);
  const meta = [chunk('tEXt', Buffer.from('Author\0Taro Yamada', 'latin1')), chunk('zTXt', Buffer.concat([Buffer.from('Comment\0\0', 'latin1'), zlib.deflateSync(Buffer.from('ID 1234-5678'))])),
    chunk('iTXt', Buffer.from('Title\0\0\0\0\0山田太郎', 'utf8')), chunk('tIME', Buffer.from([0x07, 0xea, 12, 6, 10, 0, 0])), chunk('eXIf', exif)];
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), ...meta, chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
// 塊の名前の並び
function pngChunks(buf) {
  const out = [];
  for (let p = 8; p + 8 <= buf.length;) { const len = buf.readUInt32BE(p); out.push(buf.toString('latin1', p + 4, p + 8)); p += 12 + len; }
  return out;
}
const ALLOWED_CHUNKS = new Set(['IHDR', 'PLTE', 'tRNS', 'IDAT', 'IEND']);
function readPng(buf) {
  let p = 8, w, h, ct, idat = [];
  while (p < buf.length) {
    const len = buf.readUInt32BE(p), type = buf.toString('latin1', p + 4, p + 8), data = buf.subarray(p + 8, p + 8 + len);
    if (type === 'IHDR') { w = data.readUInt32BE(0); h = data.readUInt32BE(4); ct = data[9]; if (data[8] !== 8 || data[12] !== 0 || ![2, 6].includes(ct)) throw new Error('unsupported PNG'); }
    if (type === 'IDAT') idat.push(data);
    p += 12 + len;
  }
  const bpp = ct === 6 ? 4 : 3, stride = w * bpp, raw = zlib.inflateSync(Buffer.concat(idat)), out = Buffer.alloc(w * h * 4);
  let prev = Buffer.alloc(stride);
  for (let y = 0; y < h; y++) {
    const f = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let i = 0; i < stride; i++) {
      const a = i >= bpp ? line[i - bpp] : 0, b = prev[i], c = i >= bpp ? prev[i - bpp] : 0;
      const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c);
      line[i] = (line[i] + [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][f]) & 255;
    }
    for (let x = 0; x < w; x++) out.set(bpp === 4 ? line.subarray(x * 4, x * 4 + 4) : [...line.subarray(x * 3, x * 3 + 3), 255], (y * w + x) * 4);
    prev = line;
  }
  return { w, h, at: (x, y) => [...out.subarray((y * w + x) * 4, (y * w + x) * 4 + 4)] };
}

// ---------------------------------------------------------------- 作業フォルダ
const dir = path.join(work, 'deck');
fs.mkdirSync(path.join(dir, 'figs'), { recursive: true });
fs.mkdirSync(path.join(dir, 'attachments'), { recursive: true });
fs.writeFileSync(path.join(dir, 'deck.html'), '<section class="slide"><h2>画面</h2><div class="body"><img src="figs/shot.png" alt="画面"></div></section>\n');
const PNG = writePng();
const shot = path.join(dir, 'figs', 'shot.png');
fs.writeFileSync(shot, PNG);
const F = { x: 10, y: 8, w: 50, h: 20 }, B = { x: 70, y: 40, w: 80, h: 30 };
const inside = (b, x, y) => x >= b.x && x < b.x + b.w && y >= b.y && y < b.y + b.h;
const same = (a, b) => a.every((v, i) => v === b[i]);
function compare(file) {
  const img = readPng(fs.readFileSync(file));
  const r = { w: img.w, h: img.h, fillNotBlack: 0, blurKept: 0, outsideChanged: 0, opaque: true };
  for (let y = 0; y < img.h; y++) for (let x = 0; x < img.w; x++) {
    const p = img.at(x, y), o = orig(x, y);
    if (p[3] !== 255) r.opaque = false;
    if (inside(F, x, y)) { if (!same(p, [0, 0, 0, 255])) r.fillNotBlack++; }
    else if (inside(B, x, y)) { if (same(p.slice(0, 3), o)) r.blurKept++; }
    else if (!same(p.slice(0, 3), o)) r.outsideChanged++;
  }
  return r;
}
const good = (r) => r.w === W && r.h === H && r.opaque && r.fillNotBlack === 0 && r.blurKept === 0 && r.outsideChanged === 0;
const box = (b) => `${b.x},${b.y},${b.w},${b.h}`;

// ---------------------------------------------------------------- 1. 既定
const before = sha(shot);
let r = cli(shot, '--fill', box(F), '--blur', box(B));
const out = path.join(dir, 'figs', 'shot-redacted.png');
ok(r.status === 0 && fs.existsSync(out), 'default: writes figs/shot-redacted.png ' + (r.stderr || ''));
ok(sha(shot) === before, 'default: the original is untouched (same bytes)');
let c = fs.existsSync(out) ? compare(out) : null;
const ch = fs.existsSync(out) ? pngChunks(fs.readFileSync(out)) : [];
ok(pngChunks(PNG).includes('eXIf') && ch.length && ch.every((x) => ALLOWED_CHUNKS.has(x)) && !fs.readFileSync(out).includes(Buffer.from('Yamada')),
  'default: no tEXt/zTXt/iTXt/tIME/eXIf chunk survives (only IHDR, PLTE, tRNS, IDAT, IEND) ' + JSON.stringify(ch));
ok(c && good(c), 'default: only the areas differ (fill is black, no original colour left in the blur) ' + JSON.stringify(c));
ok(/the original is still in the folder: .*shot\.png/.test(r.stdout) && /delete it or move it out of the working folder/.test(r.stdout) && /元の画像はフォルダに残っている/.test(r.stdout),
  'default: says the original is still in the folder and to delete or move it');
ok(/deck\.html still uses the original \(figs\/shot\.png\); until it points to the redacted image, the original goes into the Egatari file/.test(r.stdout), 'default: says deck.html still uses the original');
ok(/（塗りつぶし 1・ぼかし 1 \/ 1 filled, 1 blurred）/.test(r.stdout), 'default: counts the areas');
// -o
r = cli(shot, '--blur', box(B), '-o', path.join(work, 'elsewhere.png'));
ok(r.status === 0 && fs.existsSync(path.join(work, 'elsewhere.png')), '-o writes where it is told');

// ---------------------------------------------------------------- 2. attachments/ と使っていない画像
const att = path.join(dir, 'attachments', 'form.png');
fs.writeFileSync(att, PNG);
r = cli(att, '--fill', box(F));
ok(r.status === 0 && /files under attachments\/ go into the Egatari file even when no slide uses them/.test(r.stdout) && !/deck\.html still uses/.test(r.stdout), 'attachments/: says it goes into the Egatari file even when unused ' + r.stdout);
const loose = path.join(dir, 'figs', 'unused.png');
fs.writeFileSync(loose, PNG);
r = cli(loose, '--fill', box(F));
ok(r.status === 0 && /only images the slides use go into the Egatari file \(except files under attachments\/\)/.test(r.stdout), 'unused image: says only images the slides use go in');

// ---------------------------------------------------------------- 3. --replace
fs.rmSync(out);
r = cli(shot, '--fill', box(F), '--blur', box(B), '--replace');
ok(r.status === 0 && /replaced the original: .*shot\.png/.test(r.stdout) && !fs.existsSync(out), '--replace: replaces the original, no -redacted copy ' + (r.stderr || ''));
c = compare(shot);
ok(sha(shot) !== before && good(c), '--replace: the original now has the areas baked in ' + JSON.stringify(c));

// ---------------------------------------------------------------- 4. 断る
const svg = path.join(dir, 'figs', 'logo.svg');
fs.writeFileSync(svg, '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>');
r = cli(svg, '--fill', '0,0,5,5');
ok(r.status === 1 && /SVG image is not pixels.*convert it to PNG first/.test(r.stderr), 'SVG is refused: ' + r.stderr.trim());
fs.writeFileSync(loose, PNG);
fs.rmSync(path.join(dir, 'figs', 'unused-redacted.png'), { force: true });
const n0 = fs.readdirSync(path.join(dir, 'figs')).length;
r = cli(loose, '--fill', '500,500,10,10');
ok(r.status === 1 && /outside the image \(160×90 pixels\); nothing was written/.test(r.stderr) && fs.readdirSync(path.join(dir, 'figs')).length === n0 && !fs.existsSync(path.join(dir, 'figs', 'unused-redacted.png')),
  'an area outside the image is refused and nothing is written: ' + r.stderr.trim());
r = cli(loose);
ok(r.status === 1 && /give at least one area/.test(r.stderr), 'no area is refused');
r = cli(loose, '--fill', '1,2,3');
ok(r.status === 1 && /write the area as x,y,w,h/.test(r.stderr), 'a bad area is refused');
const help = spawnSync(process.execPath, [path.join(ROOT, 'bin', 'egatari.mjs'), '--help'], { encoding: 'utf8' });
const rh = cli('--help');
ok(rh.status === 0 && rh.stdout.includes('名前や番号は --fill で隠してください') && rh.stdout.includes('hide names and numbers with --fill'), 'egatari redact --help says to hide names and numbers with --fill');
ok(/egatari redact <image> --fill x,y,w,h \[--fill …\] \[--blur x,y,w,h …\] \[-o out\] \[--replace\]/.test(help.stdout), 'egatari --help lists redact');

console.log(fails ? `\n${fails} FAILED` : '\nOK');
process.exit(fails ? 1 : 0);
