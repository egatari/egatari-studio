// 画像に埋め込まれた情報（EXIF・XMP・文字の塊など）を外す（format spec §3.3「Metadata embedded in images (EXIF, XMP) SHOULD be stripped
// when an image is first added to a file」、handoff #152）。編集アプリの「画像を挿入…」（app/image-insert.js）と拡張 cast（kit/core/cast.mjs）が使う。
// 書き出し直さない：塊（PNG のチャンク・JPEG のセグメント・WebP のチャンク）を選んで並べ直すだけで、画素のデータ（PNG の IDAT、JPEG のスキャン、
// WebP の VP8・VP8L・ALPH）は 1 バイトも変えない。同じ入力からはいつも同じバイト。外したものにもう一度かけても同じ（冪等）。
// Node にもブラウザにも依存しない（純粋な ESM）
//
//   stripImageMetadata(bytes, mime) → Uint8Array | null
//       mime：'image/png' | 'image/jpeg' | 'image/webp' | 'image/svg+xml'（ほかは null）。形が読めなければ null（呼ぶ側は読めない画像として断る。埋め込み情報が残るかもしれない
//       バイトをそのまま通さない）
//       PNG：絵と色に要る塊だけを残す（IHDR・PLTE・IDAT・IEND・tRNS・cHRM・gAMA・iCCP・sBIT・sRGB・cICP・mDCv・cLLI・bKGD・hIST・pHYs・sPLT・
//            APNG の acTL・fcTL・fdAT、名前が大文字で始まる必須の塊）。tEXt・iTXt・zTXt・eXIf・tIME と知らない補助の塊は外す。IEND の後ろも外す
//       JPEG：APP0（JFIF）・APP2 の ICC_PROFILE・APP14（Adobe。色に効く）と、フレーム・表・スキャンの塊を残す。APP1（Exif・XMP）・APP13（Photoshop・IPTC）・
//            ほかの APPn（APP2 の MPF・FlashPix を含む）・COM と、EOI の後ろ（Ultra HDR のゲインマップなど 2 つ目の画像）は外す
//       WebP：EXIF・XMP の塊を外し、VP8X の印（EXIF 0x08・XMP 0x04）を消して RIFF の大きさを直す。向きも外す：Chromium は WebP の EXIF の
//            Orientation を当てず、WebKit は当てる（handoff #153 で確かめた）。編集アプリ（Chrome・Edge）で作成者が見るのは回らない絵なので、
//            外せばどのブラウザの学習者にも作成者が見た向きで出る
//       SVG（'image/svg+xml'、handoff #153）：<metadata>（XMP・RDF）、描いた道具の書き込み（Inkscape の sodipodi:*・inkscape:* の要素
//            （sodipodi:namedview など。描かれない）と属性。書き出したパスや利用者名が入ることがある）、コメントを外す。Illustrator の書き込みも同じく外す
//            （作者 2026-12-11、#153）：「Illustrator の編集機能を保持」の <i:pgf>（CDATA の中に Illustrator の元のファイル。大きく、描かれない）と、i:* の要素
//            （<i:pgfRef> など）と属性（i:extraneous・i:layer など）。描き方を変えるものには触らない（CDATA・<style>・<script> の
//            中はそのまま。<i:pgf> の CDATA だけは要素ごと外す）。外した後に使われなくなった xmlns:sodipodi・xmlns:inkscape・xmlns:i の宣言も外す。
//            どの接頭辞も、その xmlns の宣言がどれも道具の名前空間の値のときだけ外す（xmlns:i が xlink の <use i:href> などは残る）。
//            <switch> の <foreignObject requiredExtensions="&ns_ai;"> は残る（ブラウザは描かずに次の <g> を描く）。UTF-8 として読めない・<svg が無ければ null
//       向き：JPEG の Exif と PNG の eXIf の Orientation（2〜8）は、ブラウザが描くときに使う（スマートフォンの写真は 6 が多い）。外すと絵が回るので、
//            Orientation だけを持つ最小の Exif（TIFF の IFD0 に 1 項目、ビッグエンディアン）を元の塊の場所に置く。GPS・端末・日時は入らない
//   exifWithOrientation(v) → Uint8Array（Orientation だけを持つ TIFF の部分。向きを残すときに置くもの。試験も使う）
//   imageMetadataFound(bytes, mime) → [種類 …] | null（品質チェックの imgMeta が使う。handoff #153 の 3。作業フォルダの画像はビルドで外さないので、
//       知らせて作成者に外してもらう）。stripImageMetadata が外すもののうち、人や場所・道具の情報が入りうるものだけを、決まった順で返す：
//       'gps'（Exif の GPS）・'exif'（向き以外の Exif の項目。日時・端末・名前など）・'xmp'・'iptc'（JPEG の APP13）・'text'（JPEG の COM、PNG の tEXt・iTXt・zTXt）・
//       'metadata'（SVG の <metadata>）・'tool'（SVG の描いた道具の書き込み：Inkscape・Illustrator）。向きだけの Exif・tIME・知らない補助の塊・ICC・
//       SVG のただのコメント、作ったソフトの名前だけのもの（PNG の tEXt Software、SVG の <metadata> の型・形式・日付・ソフトの名前。matplotlib のグラフ）は
//       数えない。何もなければ []。形が読めない・知らない mime は null

const u32 = (b, i) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
const le32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16) | (b[i + 3] << 24)) >>> 0;
const ascii = (b, i, n) => String.fromCharCode(...b.subarray(i, i + n));
const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const isPng = (b) => b.length >= 8 && PNG_SIG.every((x, i) => b[i] === x);
const isWebp = (b) => b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP';
const isJpeg = (b) => b.length >= 4 && b[0] === 0xff && b[1] === 0xd8;

function concat(parts) {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

// ---------------------------------------------------------------- 向き（TIFF の IFD0 の 0x0112）
// TIFF（"II"/"MM" で始まる部分）から Orientation を読む。2〜8 ならその値、なければ・1・読めなければ 1
function tiffOrientation(t) {
  if (t.length < 8) return 1;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return 1;
  const r16 = (i) => (le ? t[i] | (t[i + 1] << 8) : (t[i] << 8) | t[i + 1]);
  const r32 = (i) => (le ? le32(t, i) : u32(t, i));
  if (r16(2) !== 42) return 1;
  const ifd = r32(4);
  if (ifd + 2 > t.length) return 1;
  const n = r16(ifd);
  for (let k = 0; k < n; k++) {
    const e = ifd + 2 + k * 12;
    if (e + 12 > t.length) return 1;
    if (r16(e) !== 0x0112) continue;
    if (r16(e + 2) !== 3 || r32(e + 4) < 1) return 1;
    const v = r16(e + 8);
    return v >= 2 && v <= 8 ? v : 1;
  }
  return 1;
}
// Orientation だけを持つ TIFF（26 バイト）：'MM' 42、IFD0 は 8 から、項目 1 つ（0x0112・SHORT・1 個・値）、次の IFD なし
export function exifWithOrientation(v) {
  return Uint8Array.of(0x4d, 0x4d, 0x00, 0x2a, 0, 0, 0, 8, 0, 1, 0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v & 255, 0, 0, 0, 0, 0, 0);
}
const EXIF_HEAD = [0x45, 0x78, 0x69, 0x66, 0, 0];   // "Exif\0\0"

// ---------------------------------------------------------------- PNG
const PNG_KEEP = new Set(['IHDR', 'PLTE', 'IDAT', 'IEND', 'tRNS', 'cHRM', 'gAMA', 'iCCP', 'sBIT', 'sRGB', 'cICP', 'mDCv', 'cLLI', 'bKGD', 'hIST', 'pHYs', 'sPLT', 'acTL', 'fcTL', 'fdAT']);
let CRC_TABLE = null;
function crc32(bytes) {
  if (!CRC_TABLE) {
    CRC_TABLE = new Uint32Array(256);
    for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; CRC_TABLE[n] = c >>> 0; }
  }
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const out = new Uint8Array(12 + data.length);
  const n = data.length;
  out[0] = n >>> 24; out[1] = (n >>> 16) & 255; out[2] = (n >>> 8) & 255; out[3] = n & 255;
  for (let k = 0; k < 4; k++) out[4 + k] = type.charCodeAt(k);
  out.set(data, 8);
  const c = crc32(out.subarray(4, 8 + n));
  out[8 + n] = c >>> 24; out[9 + n] = (c >>> 16) & 255; out[10 + n] = (c >>> 8) & 255; out[11 + n] = c & 255;
  return out;
}
function stripPng(b) {
  if (!isPng(b)) return null;
  const keep = [b.subarray(0, 8)];
  let i = 8, end = false, oriented = false;
  while (i < b.length) {
    if (i + 12 > b.length) return null;
    const len = u32(b, i), type = ascii(b, i + 4, 4), next = i + 12 + len;
    if (next > b.length || !/^[A-Za-z]{4}$/.test(type)) return null;
    if (PNG_KEEP.has(type) || /^[A-Z]/.test(type)) keep.push(b.subarray(i, next));
    else if (type === 'eXIf' && !oriented) {
      // 最初の eXIf だけを見る（PNG では 1 つまで）。向きがあれば向きだけの eXIf にする
      oriented = true;
      const v = tiffOrientation(b.subarray(i + 8, i + 8 + len));
      if (v !== 1) keep.push(pngChunk('eXIf', exifWithOrientation(v)));
    }
    i = next;
    if (type === 'IEND') { end = true; break; }
  }
  return end ? concat(keep) : null;
}

// ---------------------------------------------------------------- JPEG
function stripJpeg(b) {
  if (!isJpeg(b)) return null;
  const out = [b.subarray(0, 2)];
  let i = 2, oriented = false;
  for (;;) {
    if (i >= b.length || b[i] !== 0xff) return null;
    // 印の前の詰め物（0xFF の続き）は 1 つにする
    let m = i + 1;
    while (m < b.length && b[m] === 0xff) m++;
    if (m >= b.length) return null;
    const mk = b[m];
    if (mk === 0xd9) { out.push(Uint8Array.of(0xff, 0xd9)); return concat(out); }    // EOI。後ろは外す
    if (mk === 0x00 || mk === 0xd8) return null;
    if ((mk >= 0xd0 && mk <= 0xd7) || mk === 0x01) { out.push(Uint8Array.of(0xff, mk)); i = m + 1; continue; }   // 長さのない印
    if (m + 3 > b.length) return null;
    const len = (b[m + 1] << 8) | b[m + 2];
    if (len < 2) return null;
    const end = m + 1 + len;
    if (end > b.length) return null;
    const seg = b.subarray(m - 1, end);              // 0xFF・印・長さ・中身
    const body = b.subarray(m + 3, end);
    const starts = (s) => body.length >= s.length && [...s].every((c, k) => body[k] === (typeof c === 'number' ? c : c.charCodeAt(0)));
    if (mk === 0xe1) {
      // APP1：Exif・XMP など。最初の Exif の向きだけを、最小の Exif として同じ場所に残す
      if (!oriented && starts(EXIF_HEAD)) {
        oriented = true;
        const v = tiffOrientation(body.subarray(6));
        if (v !== 1) {
          const t = exifWithOrientation(v), n = 2 + EXIF_HEAD.length + t.length;
          out.push(Uint8Array.of(0xff, 0xe1, n >>> 8, n & 255), Uint8Array.from(EXIF_HEAD), t);
        }
      }
    } else if (mk === 0xe0 || mk === 0xee || (mk === 0xe2 && starts('ICC_PROFILE\0'))) out.push(seg);
    else if ((mk >= 0xe2 && mk <= 0xef) || mk === 0xfe) { /* ほかの APPn・COM は外す */ }
    else out.push(seg);
    i = end;
    if (mk === 0xda) {
      // SOS：スキャンのデータは次の印（0xFF の後ろが 0x00 でも RSTn でもないもの）までをそのまま写す
      let j = end;
      for (;;) {
        if (j + 1 >= b.length) return null;
        if (b[j] === 0xff) {
          const n = b[j + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { j += 2; continue; }
          break;
        }
        j++;
      }
      out.push(b.subarray(end, j));
      i = j;
    }
  }
}

// ---------------------------------------------------------------- WebP
function stripWebp(b) {
  if (!isWebp(b)) return null;
  const total = Math.min(b.length, le32(b, 4) + 8);
  const chunks = [];
  let i = 12;
  while (i < total) {
    if (i + 8 > total) return null;
    const type = ascii(b, i, 4), len = le32(b, i + 4), next = i + 8 + len + (len & 1);
    if (i + 8 + len > total) return null;
    // 写しを取る（Node の Buffer の slice は写さないので、入力を書き換えないように new Uint8Array で）
    if (type !== 'EXIF' && type !== 'XMP ') chunks.push(new Uint8Array(b.subarray(i, Math.min(next, total))));
    i = next;
  }
  // VP8X の印（EXIF 0x08・XMP 0x04）も外す
  for (const c of chunks) if (ascii(c, 0, 4) === 'VP8X' && c.length > 8) c[8] &= ~0x0c;
  const body = concat(chunks), out = new Uint8Array(12 + body.length);
  out.set(b.subarray(0, 12));
  const n = 4 + body.length;
  out[4] = n & 255; out[5] = (n >>> 8) & 255; out[6] = (n >>> 16) & 255; out[7] = (n >>> 24) & 255;
  out.set(body, 12);
  return out;
}

// ---------------------------------------------------------------- SVG
// 開きタグ（属性の値の中の > を越える）
const SVG_TAG = /<[A-Za-z_][^"'>]*(?:(?:"[^"]*"|'[^']*')[^"'>]*)*>/g;
// 描いた道具の名前空間（作者 2026-12-11、#153）。接頭辞は名前空間の値で決まる：その接頭辞の xmlns の宣言がどれもこの値のときだけ、
// その接頭辞の要素・属性・宣言を外す（xmlns:i が xlink なら <use i:href> は描くのに要るので触らない。宣言の無い接頭辞にも触らない）
const TOOL_NS = {
  sodipodi: ['http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd'],
  inkscape: ['http://www.inkscape.org/namespaces/inkscape'],
  i: ['http://ns.adobe.com/AdobeIllustrator/10.0/', '&ns_ai;'],   // Illustrator は DOCTYPE の実体 ns_ai で書く
};
const declRe = (ns) => new RegExp('\\s+xmlns:' + ns + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', 'g');
function toolPrefixes(text) {
  return Object.keys(TOOL_NS).filter((ns) => {
    const vals = [...text.matchAll(declRe(ns))].map((m) => (m[1] ?? m[2]).trim());
    return vals.length > 0 && vals.every((v) => TOOL_NS[ns].includes(v));
  });
}
// 字の部分（CDATA・<style>・<script> の外）だけに fn をかける。<i:pgf>（Illustrator の元のファイル。中身は CDATA）は、i が Illustrator の
// 名前空間で、<style>・<script> の外にあれば要素ごと落とす
function outsideRaw(text, fn, pgf) {
  const RAW = new RegExp('<!\\[CDATA\\[[\\s\\S]*?\\]\\]>|<(style|script)\\b[^>]*(?<!\\/)>[\\s\\S]*?<\\/\\1\\s*>' + (pgf ? '|<i:pgf\\b[^>]*\\/>|<i:pgf\\b[^>]*>[\\s\\S]*?<\\/i:pgf\\s*>' : ''), 'gi');   // 自分で閉じる <style/> は中身がないので外す対象のまま
  let out = '', last = 0, m;
  while ((m = RAW.exec(text))) { out += fn(text.slice(last, m.index)) + (pgf && /^<i:pgf\b/i.test(m[0]) ? '' : m[0]); last = m.index + m[0].length; }
  return out + fn(text.slice(last));
}
function stripSvgText(t) {
  const tools = toolPrefixes(t), alt = tools.join('|');
  let s = outsideRaw(t, (x) => {
    x = x.replace(/<!--[\s\S]*?-->/g, '')
      .replace(/<((?:[\w-]+:)?metadata)\b[^>]*\/>|<((?:[\w-]+:)?metadata)\b[^>]*>[\s\S]*?<\/\2\s*>/g, '');
    if (!tools.length) return x;
    const attr = new RegExp('\\s+(?:' + alt + '):[A-Za-z_][\\w.-]*\\s*=\\s*(?:"[^"]*"|\'[^\']*\')', 'g');
    return x.replace(new RegExp('<((?:' + alt + '):[\\w.-]+)\\b[^>]*\\/>|<((?:' + alt + '):[\\w.-]+)\\b[^>]*>[\\s\\S]*?<\\/\\2\\s*>', 'g'), '')
      .replace(SVG_TAG, (tag) => tag.replace(attr, ''));
  }, tools.includes('i'));
  for (const ns of tools) {
    if (!new RegExp('<' + ns + ':|\\s' + ns + ':[\\w.-]+\\s*=').test(s.replace(declRe(ns), ''))) {
      s = s.replace(SVG_TAG, (tag) => tag.replace(declRe(ns), ''));
    }
  }
  return s;
}
function stripSvg(b) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }   // BOM も残す（バイトを変えない）
  if (!/<svg[\s>/]/.test(t)) return null;
  return new TextEncoder().encode(stripSvgText(t));
}

export function stripImageMetadata(bytes, mime) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (mime === 'image/svg+xml') return stripSvg(b);
  if (mime === 'image/png') return stripPng(b);
  if (mime === 'image/jpeg') return stripJpeg(b);
  if (mime === 'image/webp') return stripWebp(b);
  return null;
}

// ---------------------------------------------------------------- 見つけるだけ（imageMetadataFound）
const ORDER = ['gps', 'exif', 'xmp', 'iptc', 'text', 'metadata', 'tool'];
const XMP_PNG = 'XML:com.adobe.xmp';
const XMP_JPEG = 'http://ns.adobe.com/xap/1.0/\0';
// 作ったソフトの名前だけのもの（matplotlib の PNG の tEXt Software、SVG の <metadata> の dc:creator と dc:date）は知らせない：グラフの図のほとんどに付き、
// 人や場所の情報は入らない（外すときは stripImageMetadata が一緒に外す）
const PNG_TOOL_KEYS = new Set(['Software']);
const SVG_META_TOOL_ONLY = /^(?:image\/svg\+xml|http:\/\/purl\.org\/dc\/dcmitype\/StillImage|\d{4}-\d\d-\d\d(?:[T ][\d:.]+(?:Z|[+-]\d\d:?\d\d)?)?|(?:Matplotlib|Inkscape|Plotly|Graphviz|gnuplot|R|Mathematica|MATLAB)(?: v?\d[\w.+-]*)?(?:,? https?:\/\/(?:www\.)?(?:matplotlib\.org|inkscape\.org|plotly\.com|graphviz\.org|gnuplot\.info|r-project\.org)\/?)?)$/i;
// ソフトの名前の後ろは版とそのソフトの URL だけを許す（「R. Tanaka」のような人の名前を通さない）
// <metadata> の中身が、型・形式・日付・作ったソフトの名前だけか（要素の字と rdf:resource の値を 1 つずつ見る）
function svgMetaToolOnly(m) {
  const vals = [...m.matchAll(/>([^<]+)</g)].map((x) => x[1].trim()).filter(Boolean)
    .concat([...m.matchAll(/\srdf:resource\s*=\s*(?:"([^"]*)"|'([^']*)')/g)].map((x) => (x[1] ?? x[2]).trim()));
  const names = [...m.matchAll(/<([\w-]+:[\w-]+|[\w-]+)\b/g)].map((x) => x[1]);
  return names.every((n) => ['metadata', 'rdf:RDF', 'cc:Work', 'dc:type', 'dc:format', 'dc:date', 'dc:creator', 'cc:Agent', 'dc:title'].includes(n))
    && vals.every((v) => SVG_META_TOOL_ONLY.test(v));
}
// TIFF の IFD0 の項目の番号（読めなければ null）
function tiffTags(t) {
  if (t.length < 8) return null;
  const le = t[0] === 0x49 && t[1] === 0x49;
  if (!le && !(t[0] === 0x4d && t[1] === 0x4d)) return null;
  const r16 = (i) => (le ? t[i] | (t[i + 1] << 8) : (t[i] << 8) | t[i + 1]);
  const r32 = (i) => (le ? le32(t, i) : u32(t, i));
  if (r16(2) !== 42) return null;
  const ifd = r32(4);
  if (ifd + 2 > t.length) return null;
  const n = r16(ifd), tags = [];
  for (let k = 0; k < n && ifd + 2 + k * 12 + 2 <= t.length; k++) tags.push(r16(ifd + 2 + k * 12));
  // 次の IFD（IFD1 は縮小した絵。撮った絵の写しが残る）
  const nx = ifd + 2 + n * 12;
  if (nx + 4 <= t.length && r32(nx) !== 0) tags.push(-1);
  return tags;
}
// Exif の TIFF から：GPS の IFD があれば gps、向き以外の項目があれば exif（読めない TIFF も exif。中身が分からないので外してもらう）
function exifKinds(t, found) {
  const tags = tiffTags(t);
  if (!tags) { found.add('exif'); return; }
  if (tags.includes(0x8825)) found.add('gps');
  if (tags.some((x) => x !== 0x0112)) found.add('exif');
}
function foundPng(b) {
  if (!isPng(b)) return null;
  const found = new Set();
  let i = 8, end = false;
  while (i < b.length) {
    if (i + 12 > b.length) return null;
    const len = u32(b, i), type = ascii(b, i + 4, 4), next = i + 12 + len;
    if (next > b.length || !/^[A-Za-z]{4}$/.test(type)) return null;
    const data = b.subarray(i + 8, i + 8 + len);
    if (type === 'eXIf') exifKinds(data, found);
    else if (type === 'iTXt' && ascii(data, 0, Math.min(XMP_PNG.length + 1, data.length)) === XMP_PNG + '\0') found.add('xmp');
    else if ((type === 'tEXt' || type === 'iTXt' || type === 'zTXt') && !PNG_TOOL_KEYS.has(ascii(data, 0, Math.max(0, data.indexOf(0))))) found.add('text');
    i = next;
    if (type === 'IEND') { end = true; break; }
  }
  return end ? found : null;
}
function foundJpeg(b) {
  if (!isJpeg(b)) return null;
  const found = new Set();
  let i = 2;
  for (;;) {
    if (i >= b.length || b[i] !== 0xff) return null;
    let m = i + 1;
    while (m < b.length && b[m] === 0xff) m++;
    if (m >= b.length) return null;
    const mk = b[m];
    if (mk === 0xd9) return found;
    if (mk === 0x00 || mk === 0xd8) return null;
    if ((mk >= 0xd0 && mk <= 0xd7) || mk === 0x01) { i = m + 1; continue; }
    if (m + 3 > b.length) return null;
    const len = (b[m + 1] << 8) | b[m + 2];
    if (len < 2) return null;
    const end = m + 1 + len;
    if (end > b.length) return null;
    const body = b.subarray(m + 3, end);
    if (mk === 0xe1) {
      if (body.length >= 6 && EXIF_HEAD.every((x, k) => body[k] === x)) exifKinds(body.subarray(6), found);
      else if (ascii(body, 0, Math.min(body.length, XMP_JPEG.length)) === XMP_JPEG || ascii(body, 0, Math.min(body.length, 29)) === 'http://ns.adobe.com/xmp/exten') found.add('xmp');
    } else if (mk === 0xed) found.add('iptc');
    else if (mk === 0xfe) found.add('text');
    i = end;
    if (mk === 0xda) {
      let j = end;
      for (;;) {
        if (j + 1 >= b.length) return null;
        if (b[j] === 0xff) {
          const n = b[j + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) { j += 2; continue; }
          break;
        }
        j++;
      }
      i = j;
    }
  }
}
function foundWebp(b) {
  if (!isWebp(b)) return null;
  const total = Math.min(b.length, le32(b, 4) + 8), found = new Set();
  let i = 12;
  while (i < total) {
    if (i + 8 > total) return null;
    const type = ascii(b, i, 4), len = le32(b, i + 4), next = i + 8 + len + (len & 1);
    if (i + 8 + len > total) return null;
    const data = b.subarray(i + 8, i + 8 + len);
    // WebP の EXIF の塊は TIFF から始まる（"Exif\0\0" を前に付けて書く道具もある）
    if (type === 'EXIF') exifKinds(EXIF_HEAD.every((x, k) => data[k] === x) ? data.subarray(6) : data, found);
    else if (type === 'XMP ') found.add('xmp');
    i = next;
  }
  return found;
}
function foundSvg(b) {
  let t;
  try { t = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(b); } catch { return null; }
  if (!/<svg[\s>/]/.test(t)) return null;
  const found = new Set();
  // コメントは数えない：コメントだけを外したものと、全部を外したものを比べる。<metadata> は外す前の字から（CDATA・<style> の外）
  const noComments = outsideRaw(t, (x) => x.replace(/<!--[\s\S]*?-->/g, ''), false);
  let meta = false;
  outsideRaw(noComments, (x) => {
    for (const m of x.matchAll(/<((?:[\w-]+:)?metadata)\b[^>]*\/>|<((?:[\w-]+:)?metadata)\b[^>]*>[\s\S]*?<\/\2\s*>/g)) if (!svgMetaToolOnly(m[0])) meta = true;
    return x;
  }, false);
  if (meta) found.add('metadata');
  const noMeta = outsideRaw(noComments, (x) => x.replace(/<((?:[\w-]+:)?metadata)\b[^>]*\/>|<((?:[\w-]+:)?metadata)\b[^>]*>[\s\S]*?<\/\2\s*>/g, ''), false);
  if (stripSvgText(noMeta) !== noMeta) found.add('tool');
  return found;
}
export function imageMetadataFound(bytes, mime) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  const f = mime === 'image/svg+xml' ? foundSvg(b) : mime === 'image/png' ? foundPng(b) : mime === 'image/jpeg' ? foundJpeg(b) : mime === 'image/webp' ? foundWebp(b) : null;
  return f ? ORDER.filter((k) => f.has(k)) : null;
}
