#!/usr/bin/env node
// test-all: unit
// 画像の埋め込み情報を外す（kit/core/image-meta.mjs の stripImageMetadata。format spec §3.3、handoff #152）
//   (a) PNG：tEXt・iTXt・zTXt・eXIf・tIME と知らない補助の塊・IEND の後ろが外れ、描くのに要る塊（IHDR・PLTE・tRNS・iCCP・sRGB・gAMA・cHRM・pHYs・IDAT・IEND）は
//       バイトまで同じで同じ順。名前・GPS の字が残らない
//   (b) JPEG：APP1（Exif の GPS の IFD・XMP）・APP13・APP2 の MPF・COM・EOI の後ろが外れ、APP0・APP2 の ICC_PROFILE・APP14・DQT・SOF・DHT・SOS とスキャン
//       （0xFF00・RSTn を含む）はバイトまで同じ。Exif・GPS・名前・XMP の字が残らない
//   (c) WebP：EXIF・XMP の塊が外れ、VP8X の印が消え、RIFF の大きさが合う。ICCP・VP8 はバイトまで同じ
//   (d) 向き：JPEG（リトルエンディアンの Exif）と PNG の eXIf の Orientation 6 は、Orientation だけの最小の Exif になって同じ場所に残る（GPS などは消える）。
//       Orientation 1・範囲外の値・読めない TIFF なら Exif ごと外す
//   (e) 同じ入力から同じバイト・入力を書き換えない・2 回かけても同じ（冪等）
//   (f) 読めない形（切れた・長さの壊れた・違う種類・知らない mime）は null
//   (g) 拡張 cast の stripImageMetadata は同じ関数
//   (i) imageMetadataFound：外すもののうち人・場所・道具の情報が入りうるものの種類（向きだけの Exif・ICC・tIME・MPF・SVG のただのコメント・作ったソフトの名前だけのものは数えない）。外した後は []
import { stripImageMetadata, exifWithOrientation, imageMetadataFound } from '../kit/core/image-meta.mjs';
import { stripImageMetadata as castStrip } from '../kit/core/cast.mjs';

let fail = 0, count = 0;
const ok = (c, m) => { count++; console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const B = (...xs) => Buffer.concat(xs.map((x) => (Buffer.isBuffer(x) ? x : typeof x === 'string' ? Buffer.from(x, 'latin1') : Buffer.from(x))));
const eq = (a, b) => a instanceof Uint8Array && Buffer.from(a).equals(Buffer.from(b));
const has = (a, s) => Buffer.from(a).includes(Buffer.from(s, 'latin1'));
const SECRETS = ['GPS', 'Fakename', 'FakeCam', 'ns.adobe.com', 'xmpmeta', 'Photoshop', '8BIM', 'MPF', 'secret'];
const clean = (a) => SECRETS.filter((s) => has(a, s));

// ---------------------------------------------------------------- TIFF（Exif の中身）：IFD0 に Make・Artist・Orientation・GPSInfo、GPS の IFD
function tiff({ le = true, orientation = null, gps = true } = {}) {
  const w16 = (v) => { const b = Buffer.alloc(2); le ? b.writeUInt16LE(v) : b.writeUInt16BE(v); return b; };
  const w32 = (v) => { const b = Buffer.alloc(4); le ? b.writeUInt32LE(v) : b.writeUInt32BE(v); return b; };
  // entries: [tag, type, count, value(Buffer, ≤4 なら中に、> 4 なら後ろへ)]
  const ifd = (entries, at, extra) => {
    const head = 2 + entries.length * 12 + 4;
    let dataAt = at + head;
    const parts = [w16(entries.length)], data = [];
    for (const [tag, type, n, v] of entries) {
      parts.push(w16(tag), w16(type), w32(n));
      if (v.length <= 4) parts.push(Buffer.concat([v, Buffer.alloc(4 - v.length)]));
      else { parts.push(w32(dataAt)); data.push(v, Buffer.alloc(v.length & 1)); dataAt += v.length + (v.length & 1); }
    }
    parts.push(w32(extra || 0));
    return { bytes: Buffer.concat([...parts, ...data]), end: dataAt };
  };
  const rat = (...xs) => Buffer.concat(xs.flatMap(([a, b]) => [w32(a), w32(b)]));
  const gpsEntries = [[1, 2, 2, B('N\0')], [2, 5, 3, rat([37, 1], [26, 1], [1234, 100])], [3, 2, 2, B('E\0')], [4, 5, 3, rat([138, 1], [51, 1], [5678, 100])], [0x1b, 7, 12, B('ASCII\0\0\0GPS!')]];
  const build = (gpsAt) => ifd([[0x010f, 2, 17, B('FakeCam GPS-9000\0')], ...(orientation == null ? [] : [[0x0112, 3, 1, w16(orientation)]]), [0x013b, 2, 14, B('Taro Fakename\0')],
    ...(gps ? [[0x8825, 4, 1, w32(gpsAt)]] : [])], 8);
  const first = build(0), g = gps ? ifd(gpsEntries, first.end) : null;
  const ifd0 = build(first.end).bytes;
  return B(le ? 'II' : 'MM', w16(42), w32(8), ifd0, g ? g.bytes : Buffer.alloc(0));
}

// ---------------------------------------------------------------- JPEG（構造だけの合成。スキャンは 0xFF00・RST0 を含む決まったバイト）
const seg = (m, body) => { const b = B(body), h = Buffer.from([0xff, m, (b.length + 2) >> 8, (b.length + 2) & 255]); return Buffer.concat([h, b]); };
const SOI = Buffer.from([0xff, 0xd8]), EOI = Buffer.from([0xff, 0xd9]);
const APP0 = seg(0xe0, B('JFIF\0', [1, 2, 0, 0, 72, 0, 72, 0, 0]));
const ICC = seg(0xe2, B('ICC_PROFILE\0', [1, 1], 'fake icc profile bytes'));
const MPF = seg(0xe2, B('MPF\0', 'MM\0*\0\0\0\x08 secret multi-picture'));
const APP13 = seg(0xed, B('Photoshop 3.0\0', '8BIM\x04\x04\0\0\0\0\0\x10IPTC Fakename!!'));
const APP14 = seg(0xee, B('Adobe', [0, 100, 0, 0, 0, 0, 1]));
const XMP = seg(0xe1, B('http://ns.adobe.com/xap/1.0/\0', '<x:xmpmeta><exif:GPSLatitude>37,26N</exif:GPSLatitude><dc:creator>Taro Fakename</dc:creator></x:xmpmeta>'));
const COM = seg(0xfe, 'Taken by Taro Fakename at home');
const DQT = seg(0xdb, B([0], Buffer.alloc(64, 1)));
const SOF = seg(0xc0, B([8, 0, 16, 0, 32, 1, 1, 0x11, 0]));
const DHT = seg(0xc4, B([0], Buffer.alloc(16, 0), []));
const SOS = seg(0xda, B([1, 1, 0, 0, 63, 0]));
const SCAN = Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd0, 0x78, 0x9a, 0xff, 0x00, 0xbc, 0xff, 0xd7, 0xde]);
const exifSeg = (t) => seg(0xe1, B('Exif\0\0', t));
const jpeg = (exif) => B(SOI, APP0, ...(exif ? [exifSeg(exif)] : []), XMP, ICC, MPF, APP13, APP14, COM, DQT, SOF, DHT, SOS, SCAN, EOI, 'trailing Fakename data');

// ---------------------------------------------------------------- PNG
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
const chunk = (type, data) => { const t = Buffer.from(type, 'latin1'), d = B(data), out = Buffer.alloc(12 + d.length); out.writeUInt32BE(d.length, 0); t.copy(out, 4); d.copy(out, 8); out.writeUInt32BE(crc32(Buffer.concat([t, d])), 8 + d.length); return out; };
const SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(4, 0); ihdr.writeUInt32BE(2, 4); ihdr[8] = 8; ihdr[9] = 3;
const P = {
  IHDR: chunk('IHDR', ihdr), iCCP: chunk('iCCP', B('icc\0\0', [0x78, 0x9c, 1, 2, 3])), sRGB: chunk('sRGB', [0]), gAMA: chunk('gAMA', [0, 0, 0xb1, 0x8f]),
  cHRM: chunk('cHRM', Buffer.alloc(32, 7)), PLTE: chunk('PLTE', [255, 0, 0, 0, 0, 255]), tRNS: chunk('tRNS', [255, 128]), pHYs: chunk('pHYs', [0, 0, 0x0b, 0x13, 0, 0, 0x0b, 0x13, 1]),
  IDAT1: chunk('IDAT', [0x78, 0x9c, 0x63, 0x60]), IDAT2: chunk('IDAT', [0x60, 0x00, 0x00, 0x00, 0x05, 0x00, 0x01]), IEND: chunk('IEND', []),
  tEXt: chunk('tEXt', 'Author\0Taro Fakename'), iTXt: chunk('iTXt', B('Comment\0\0\0\0\0', Buffer.from('撮影者 Fakename', 'utf8'))), zTXt: chunk('zTXt', 'Software\0\0\x78\x9csecret'),
  tIME: chunk('tIME', [0x07, 0xea, 12, 6, 10, 0, 0]), priv: chunk('prVt', 'secret private ancillary'),
};
const pngWith = (exif) => B(SIG, P.IHDR, P.tEXt, P.iCCP, P.sRGB, P.gAMA, P.cHRM, ...(exif ? [chunk('eXIf', exif)] : []), P.iTXt, P.PLTE, P.tRNS, P.pHYs, P.tIME, P.zTXt, P.priv, P.IDAT1, P.IDAT2, P.IEND, 'after IEND secret');
const PNG_KEPT = [SIG, P.IHDR, P.iCCP, P.sRGB, P.gAMA, P.cHRM, P.PLTE, P.tRNS, P.pHYs, P.IDAT1, P.IDAT2, P.IEND];

// ---------------------------------------------------------------- WebP
const rc = (type, d) => { d = B(d); const b = Buffer.alloc(8 + d.length + (d.length & 1)); b.write(type, 0, 'latin1'); b.writeUInt32LE(d.length, 4); d.copy(b, 8); return b; };
const vp8x = (flags) => { const v = Buffer.alloc(10); v[0] = flags; v.writeUIntLE(3, 4, 3); v.writeUIntLE(1, 7, 3); return rc('VP8X', v); };
const W = { ICCP: rc('ICCP', 'fake icc'), VP8: rc('VP8 ', Buffer.from([0x30, 0x01, 0x00, 0x9d, 0x01, 0x2a, 4, 0, 2, 0, 0xff, 0x00, 0x11])), EXIF: rc('EXIF', B('Exif\0\0', tiff({ orientation: 6 }))), XMP: rc('XMP ', '<x:xmpmeta>Taro Fakename</x:xmpmeta>') };
const riff = (...chunks) => { const body = Buffer.concat(chunks), h = Buffer.alloc(12); h.write('RIFF', 0, 'latin1'); h.writeUInt32LE(4 + body.length, 4); h.write('WEBP', 8, 'latin1'); return Buffer.concat([h, body]); };

// ---------------------------------------------------------------- (a) PNG
{
  const src = pngWith(tiff({ orientation: 1 }));
  ok(clean(src).length >= 4, '(a) the PNG fixture carries the secrets ' + JSON.stringify(clean(src)));
  const out = stripImageMetadata(src, 'image/png');
  ok(eq(out, Buffer.concat(PNG_KEPT)), '(a) PNG: exactly the render chunks, byte for byte, in order (tEXt/iTXt/zTXt/eXIf/tIME/private/after-IEND gone)');
  ok(out && clean(out).length === 0 && !has(out, 'Exif') && !has(out, 'eXIf') && !has(out, 'tIME'), '(a) PNG: no name, GPS, eXIf or tIME left ' + JSON.stringify(out && clean(out)));
  const bare = B(SIG, P.IHDR, P.IDAT1, P.IDAT2, P.IEND);
  ok(eq(stripImageMetadata(bare, 'image/png'), bare), '(a) PNG without metadata: unchanged');
}

// ---------------------------------------------------------------- (b) JPEG
{
  const src = jpeg(tiff({ orientation: 1 }));
  ok(clean(src).length >= 6 && has(src, 'Exif'), '(b) the JPEG fixture carries Exif (GPS IFD), XMP, IPTC, MPF and a comment ' + JSON.stringify(clean(src)));
  const out = stripImageMetadata(src, 'image/jpeg');
  ok(eq(out, B(SOI, APP0, ICC, APP14, DQT, SOF, DHT, SOS, SCAN, EOI)), '(b) JPEG: APP0, APP2 ICC, APP14, tables, SOS and the scan bytes kept byte for byte; nothing else');
  ok(out && clean(out).length === 0 && !has(out, 'Exif'), '(b) JPEG: no Exif, GPS, name, XMP, Photoshop or MPF bytes left ' + JSON.stringify(out && clean(out)));
  ok(out && Buffer.from(out).includes(B(SOS, SCAN, EOI)), '(b) JPEG: the scan (with 0xFF00 and RSTn) is untouched');
  // 印の前の詰め物（0xFF 0xFF）
  const filled = B(SOI, [0xff], APP0, [0xff, 0xff], COM, DQT, SOF, SOS, SCAN, EOI);
  ok(eq(stripImageMetadata(filled, 'image/jpeg'), B(SOI, APP0, DQT, SOF, SOS, SCAN, EOI)), '(b) JPEG: fill bytes before markers are tolerated');
  // プログレッシブ：スキャンが 2 つ、間に DHT
  const prog = B(SOI, APP0, exifSeg(tiff({})), DQT, SOF, DHT, SOS, SCAN, DHT, COM, SOS, SCAN, EOI);
  ok(eq(stripImageMetadata(prog, 'image/jpeg'), B(SOI, APP0, DQT, SOF, DHT, SOS, SCAN, DHT, SOS, SCAN, EOI)), '(b) JPEG: several scans (progressive) with tables and a comment in between');
}

// ---------------------------------------------------------------- (c) WebP
{
  const src = riff(vp8x(0x20 | 0x08 | 0x04), W.ICCP, W.VP8, W.EXIF, W.XMP);
  const out = stripImageMetadata(src, 'image/webp');
  const want = riff(vp8x(0x20), W.ICCP, W.VP8);
  ok(eq(out, want), '(c) WebP: EXIF and XMP chunks gone, VP8X flags cleared (ICC kept), RIFF size fixed, ICCP and VP8 byte for byte');
  ok(out && clean(out).length === 0 && !has(out, 'Exif'), '(c) WebP: no Exif, GPS or name left');
  ok(out && Buffer.from(out).readUInt32LE(4) === out.length - 8, '(c) WebP: RIFF size = file length − 8');
}

// ---------------------------------------------------------------- (d) 向き
{
  const minimal = (v) => B('Exif\0\0', exifWithOrientation(v));
  ok(exifWithOrientation(6).length === 26 && has(exifWithOrientation(6), 'MM\0*'), '(d) the orientation-only TIFF is 26 bytes, big-endian');
  for (const le of [true, false]) {
    const src = jpeg(tiff({ le, orientation: 6 }));
    const out = stripImageMetadata(src, 'image/jpeg');
    ok(eq(out, B(SOI, APP0, seg(0xe1, minimal(6)), ICC, APP14, DQT, SOF, DHT, SOS, SCAN, EOI)), `(d) JPEG Orientation 6 (${le ? 'II' : 'MM'}): an orientation-only Exif APP1 in the place of the original, rest as before`);
    ok(out && clean(out).length === 0, `(d) JPEG Orientation 6 (${le ? 'II' : 'MM'}): no GPS, camera or name left ` + JSON.stringify(out && clean(out)));
  }
  for (const v of [2, 3, 4, 5, 7, 8]) ok(has(stripImageMetadata(jpeg(tiff({ orientation: v })), 'image/jpeg'), B([0x01, 0x12, 0, 3, 0, 0, 0, 1, 0, v]).toString('latin1')), `(d) JPEG Orientation ${v} is kept`);
  for (const [why, t] of [['1', tiff({ orientation: 1 })], ['missing', tiff({})], ['out of range (9)', tiff({ orientation: 9 })], ['an unreadable TIFF', B('MM\0*garbage')]]) {
    const out = stripImageMetadata(jpeg(t), 'image/jpeg');
    ok(out && !has(out, 'Exif') && out[2] === 0xff && out[3] === 0xe0, `(d) JPEG Orientation ${why}: no Exif at all`);
  }
  // 2 つ目の Exif は向きに使わない（ブラウザも最初のものを読む）
  const two = B(SOI, exifSeg(tiff({ orientation: 1 })), exifSeg(tiff({ orientation: 6 })), DQT, SOF, SOS, SCAN, EOI);
  ok(eq(stripImageMetadata(two, 'image/jpeg'), B(SOI, DQT, SOF, SOS, SCAN, EOI)), '(d) JPEG: only the first Exif APP1 decides the orientation');
  const p6 = stripImageMetadata(pngWith(tiff({ orientation: 6 })), 'image/png');
  const pk = [...PNG_KEPT]; pk.splice(6, 0, chunk('eXIf', exifWithOrientation(6)));
  ok(eq(p6, Buffer.concat(pk)), '(d) PNG eXIf Orientation 6: an orientation-only eXIf (valid CRC) in the same place');
  ok(p6 && clean(p6).length === 0, '(d) PNG eXIf Orientation 6: no GPS or name left');
}

// ---------------------------------------------------------------- (e) 決まったバイト・冪等
{
  const cases = [['image/png', pngWith(tiff({ orientation: 6 }))], ['image/png', pngWith(null)], ['image/jpeg', jpeg(tiff({ orientation: 6 }))], ['image/jpeg', jpeg(null)],
    ['image/webp', riff(vp8x(0x2c), W.ICCP, W.VP8, W.EXIF, W.XMP)]];
  for (const [mime, src] of cases) {
    const copy = Buffer.from(src);
    const a = stripImageMetadata(src, mime), b = stripImageMetadata(new Uint8Array(src), mime);
    ok(a && eq(a, b) && src.equals(copy), `(e) ${mime}: same bytes every time, input not changed`);
    ok(a && eq(stripImageMetadata(a, mime), a), `(e) ${mime}: stripping twice gives the same bytes`);
  }
}

// ---------------------------------------------------------------- (f) 読めない形
{
  const full = jpeg(tiff({ orientation: 6 }));
  const bad = [
    ['JPEG cut before EOI', full.subarray(0, full.indexOf(EOI)), 'image/jpeg'],
    ['JPEG cut inside a segment', full.subarray(0, 30), 'image/jpeg'],
    ['JPEG with a bad segment length', B(SOI, [0xff, 0xe1, 0xff, 0xf0], 'Exif\0\0', DQT, EOI), 'image/jpeg'],
    ['JPEG with a length below 2', B(SOI, [0xff, 0xfe, 0, 1], EOI), 'image/jpeg'],
    ['JPEG with junk between segments', B(SOI, APP0, 'junk', DQT, EOI), 'image/jpeg'],
    ['PNG without IEND', B(SIG, P.IHDR, P.tEXt, P.IDAT1), 'image/png'],
    ['PNG with a bad chunk length', B(SIG, P.IHDR, [0, 0, 0xff, 0xff], 'tEXt', 'x'), 'image/png'],
    ['WebP with a cut chunk', riff(vp8x(0), rc('VP8 ', Buffer.alloc(20))).subarray(0, 40), 'image/webp'],
    ['PNG bytes called JPEG', pngWith(null), 'image/jpeg'],
    ['JPEG bytes called PNG', full, 'image/png'],
    ['plain text', Buffer.from('not an image'), 'image/webp'],
    ['an unknown type', full, 'image/gif'],
    ['SVG that is not UTF-8', Buffer.from([0x3c, 0x73, 0x76, 0x67, 0x20, 0xff, 0xfe, 0x2f, 0x3e]), 'image/svg+xml'],
    ['text called SVG with no <svg', Buffer.from('<html></html>'), 'image/svg+xml'],
    ['nothing', Buffer.alloc(0), 'image/jpeg'],
  ];
  for (const [why, b, mime] of bad) ok(stripImageMetadata(b, mime) === null, `(f) ${why}: null`);
}

// ---------------------------------------------------------------- (h) SVG（handoff #153）
{
  const svgOf = (t) => { const r = stripImageMetadata(Buffer.from(t), 'image/svg+xml'); return r && new TextDecoder().decode(r); };
  const IN = '<?xml version="1.0" encoding="UTF-8"?>\n<!-- Created with Inkscape (http://www.inkscape.org/) -->\n'
    + '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd"'
    + ' xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" width="10" height="10" sodipodi:docname="logo.svg" inkscape:export-filename="D:\\Fakename\\logo.png">'
    + '<sodipodi:namedview id="nv" pagecolor="#ffffff"><inkscape:grid type="xygrid"/></sodipodi:namedview>'
    + '<metadata><rdf:RDF><dc:creator>Fakename</dc:creator></rdf:RDF></metadata><svg:metadata xmlns:svg="http://www.w3.org/2000/svg"/>'
    + '<title>Logo</title><desc>A square</desc>'
    + '<style><![CDATA[/* <!-- kept --> */ .a{fill:red}]]></style><script><!-- kept --></script>'
    + '<g inkscape:label="Layer 1" inkscape:groupmode="layer"><path class="a" d="M0 0h10v10z" data-note="1 > 0"/></g></svg>';
  const out = svgOf(IN);
  ok(out && !/akename|Inkscape \(|sodipodi|inkscape|<metadata|svg:metadata|rdf:RDF/.test(out), `(h) SVG: comments, <metadata>, sodipodi:namedview, sodipodi:*/inkscape:* attributes and their xmlns go (${out})`);
  ok(out && out.includes('<title>Logo</title><desc>A square</desc>') && out.includes('<path class="a" d="M0 0h10v10z" data-note="1 > 0"/>') && out.includes('<g>')
    && out.includes('xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"') && out.startsWith('<?xml version="1.0" encoding="UTF-8"?>'), '(h) SVG: the drawing, title, desc, other namespaces and the XML declaration stay');
  ok(out && out.includes('<style><![CDATA[/* <!-- kept --> */ .a{fill:red}]]></style>') && out.includes('<script><!-- kept --></script>'), '(h) SVG: text inside CDATA, <style> and <script> is not touched');
  ok(out && svgOf(out) === out, '(h) SVG: stripping twice gives the same bytes');
  ok(svgOf('<svg><style/><!-- c --><metadata>m</metadata><rect/><style>.a{}</style></svg>') === '<svg><style/><rect/><style>.a{}</style></svg>',
    '(h) SVG: a self-closed <style/> does not make what follows it raw (comment and <metadata> after it go)');
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('<svg><rect/></svg>')]);
  ok(Buffer.compare(Buffer.from(stripImageMetadata(bom, 'image/svg+xml')), bom) === 0, '(h) SVG: a UTF-8 BOM stays');
  const plain = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#08c"/></svg>';
  ok(svgOf(plain) === plain, '(h) SVG: an SVG with nothing to strip comes back byte for byte');
  ok(svgOf('<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><inkscape:clipboard style="x"/><inkscape:page>p</inkscape:page><rect/></svg>')
    === '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', '(h) SVG: other inkscape:* elements (not drawn) go too');
  ok(svgOf('<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><text>inkscape:label="x" is text</text></svg>')
    === '<svg xmlns="http://www.w3.org/2000/svg"><text>inkscape:label="x" is text</text></svg>', '(h) SVG: words in text that look like an attribute stay (only the unused xmlns goes)');
  // Illustrator（作者 2026-12-11、#153）：「Illustrator の編集機能を保持」で書き出した形
  const AI = '<?xml version="1.0" encoding="utf-8"?>\n<!-- Generator: Adobe Illustrator 28.0.0, SVG Export Plug-In . SVG Version: 6.00 Build 0)  -->\n'
    + '<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [\n\t<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">\n]>\n'
    + '<svg version="1.1" xmlns:i="&ns_ai;" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="10" height="10" i:viewOrigin="0 10" i:rulerOrigin="0 0" i:pageBounds="0 10 10 0">'
    + '<switch><foreignObject requiredExtensions="&ns_ai;" x="0" y="0" width="1" height="1"><i:pgfRef xlink:href="#adobe_illustrator_pgf"></i:pgfRef></foreignObject>'
    + '<g i:extraneous="self"><g id="Layer_1" i:layer="yes" i:dimmedPercent="50" i:rgbTrio="#4F008000FFFF"><path fill="#08c" d="M0 0h10v10z"/></g></g></switch>'
    + '<i:pgf id="adobe_illustrator_pgf"><![CDATA[eJzs vQ1rIlmXKPpXhDNzX/sJKt+KVY 1;Fakename;C:\\Users\\Fakename\\logo.ai]]><![CDATA[ more ]]></i:pgf>'
    + '<style><![CDATA[ .k{fill:red} ]]></style></svg>';
  const aiOut = svgOf(AI);
  ok(aiOut && !/akename|eJzs|i:pgf|i:pgfRef|i:extraneous|i:layer|i:dimmed|i:rgbTrio|i:viewOrigin|xmlns:i=|Adobe Illustrator 28/.test(aiOut),
    `(h) SVG (Illustrator): <i:pgf> with its CDATA, <i:pgfRef>, i:* attributes, the unused xmlns:i and the generator comment go (${aiOut})`);
  ok(aiOut && aiOut.includes('<switch><foreignObject requiredExtensions="&ns_ai;" x="0" y="0" width="1" height="1"></foreignObject><g><g id="Layer_1"><path fill="#08c" d="M0 0h10v10z"/></g></g></switch>')
    && aiOut.includes('<!ENTITY ns_ai "http://ns.adobe.com/AdobeIllustrator/10.0/">') && aiOut.includes('<style><![CDATA[ .k{fill:red} ]]></style>') && aiOut.includes('xmlns:xlink='),
    '(h) SVG (Illustrator): the drawing, <switch>/<foreignObject>, the DOCTYPE entity, other namespaces and CDATA in <style> stay');
  ok(aiOut && svgOf(aiOut) === aiOut, '(h) SVG (Illustrator): stripping twice gives the same bytes');
  ok(svgOf('<svg xmlns="http://www.w3.org/2000/svg" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/"><script>var s = "<i:pgf>x</i:pgf>";</script><text>i:layer="yes"</text><i:pgf/></svg>')
    === '<svg xmlns="http://www.w3.org/2000/svg" xmlns:i="http://ns.adobe.com/AdobeIllustrator/10.0/"><script>var s = "<i:pgf>x</i:pgf>";</script><text>i:layer="yes"</text></svg>',
    '(h) SVG (Illustrator): <i:pgf> inside <script> and words in text stay (so xmlns:i stays); a self-closed <i:pgf/> goes');
  // 接頭辞は名前空間の値で決める（規格化の評価、#153）：道具の名前空間でない i・inkscape、宣言の無い i には触らない
  const xi = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:i="http://www.w3.org/1999/xlink"><defs><path id="a" d="M0 0h10v10z"/></defs><use i:href="#a" x="10"/></svg>';
  ok(svgOf(xi) === xi, `(h) SVG: an i prefix bound to xlink is not Illustrator's: <use i:href> and xmlns:i stay (${svgOf(xi)})`);
  const xk = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="https://example.org/not-inkscape" inkscape:keep="1"><inkscape:thing>t</inkscape:thing><rect/></svg>';
  ok(svgOf(xk) === xk, '(h) SVG: an inkscape prefix bound to another namespace stays, with its elements, attributes and declaration');
  const mixed = '<svg xmlns="http://www.w3.org/2000/svg" xmlns:i="&ns_ai;"><g xmlns:i="http://www.w3.org/1999/xlink"><use i:href="#a"/></g></svg>';
  ok(svgOf(mixed) === mixed, '(h) SVG: a prefix declared once as Illustrator and once as something else is left alone');
  ok(svgOf('<svg xmlns="http://www.w3.org/2000/svg"><i:pgf>x</i:pgf><rect i:layer="yes"/></svg>') === '<svg xmlns="http://www.w3.org/2000/svg"><i:pgf>x</i:pgf><rect i:layer="yes"/></svg>',
    '(h) SVG: an undeclared i prefix is not touched');
}

// ---------------------------------------------------------------- (i) 見つけるだけ（imageMetadataFound。品質チェックの imgMeta、handoff #153 の 3）
{
  const F = (b, mime) => JSON.stringify(imageMetadataFound(b, mime));
  ok(F(jpeg(tiff({ orientation: 1 })), 'image/jpeg') === '["gps","exif","xmp","iptc","text"]', '(i) JPEG: GPS, Exif, XMP, IPTC and the comment, in a fixed order (' + F(jpeg(tiff({ orientation: 1 })), 'image/jpeg') + ')');
  ok(F(B(SOI, APP0, exifSeg(exifWithOrientation(6)), ICC, APP14, DQT, SOF, DHT, SOS, SCAN, EOI), 'image/jpeg') === '[]', '(i) JPEG: an orientation-only Exif, ICC, APP14 and MPF-free tables are not reported');
  ok(F(B(SOI, APP0, MPF, DQT, SOF, SOS, SCAN, EOI, 'tail'), 'image/jpeg') === '[]', '(i) JPEG: MPF and data after EOI are not reported (no person or place in them by themselves)');
  ok(F(jpeg(tiff({ orientation: 6, gps: false })), 'image/jpeg') === '["exif","xmp","iptc","text"]', '(i) JPEG: Exif with camera and name but no GPS is exif, not gps');
  ok(F(stripImageMetadata(jpeg(tiff({ orientation: 6 })), 'image/jpeg'), 'image/jpeg') === '[]', '(i) JPEG: nothing is found after stripping');
  ok(F(pngWith(tiff({ orientation: 1 })), 'image/png') === '["gps","exif","text"]', '(i) PNG: eXIf with GPS, and tEXt/iTXt/zTXt as text (tIME and private chunks not reported)');
  ok(F(B(SIG, P.IHDR, chunk('iTXt', B('XML:com.adobe.xmp\0\0\0\0\0', '<x:xmpmeta/>')), P.IDAT1, P.IEND), 'image/png') === '["xmp"]', '(i) PNG: an iTXt with the XMP keyword is xmp');
  ok(F(B(SIG, P.IHDR, P.iCCP, P.tIME, P.priv, P.IDAT1, P.IEND), 'image/png') === '[]', '(i) PNG: iCCP, tIME and private chunks alone: nothing');
  ok(F(riff(vp8x(0x20 | 0x08 | 0x04), W.ICCP, W.VP8, W.EXIF, W.XMP), 'image/webp') === '["gps","exif","xmp"]', '(i) WebP: EXIF (with the Exif header) and XMP');
  ok(F(riff(vp8x(0x08), W.VP8, rc('EXIF', exifWithOrientation(3))), 'image/webp') === '[]', '(i) WebP: an orientation-only EXIF chunk without the header: nothing');
  const svg = (x) => Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"' + x + '</svg>');
  ok(F(svg('><!-- drawn by hand --><rect/>'), 'image/svg+xml') === '[]', '(i) SVG: a plain comment is not reported');
  ok(F(svg('><metadata><rdf:RDF>Fakename</rdf:RDF></metadata><rect/>'), 'image/svg+xml') === '["metadata"]', '(i) SVG: <metadata>');
  ok(F(svg(' xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" inkscape:export-filename="exports/fakename.png"><rect/>'), 'image/svg+xml') === '["tool"]', '(i) SVG: Inkscape attributes are tool data');
  ok(F(svg('><style><![CDATA[ metadata{} ]]></style><rect/>'), 'image/svg+xml') === '[]', '(i) SVG: the word metadata inside <style> is not reported');
  // 作ったソフトの名前だけ（matplotlib の既定）は知らせない。名前の入ったものは知らせる
  ok(F(B(SIG, P.IHDR, chunk('tEXt', 'Software\0Matplotlib version3.11.2, https://matplotlib.org/'), P.IDAT1, P.IEND), 'image/png') === '[]', '(i) PNG: a tEXt Software chunk alone is not reported');
  ok(F(B(SIG, P.IHDR, chunk('tEXt', 'Software\0Matplotlib'), chunk('tEXt', 'Author\0Taro Fakename'), P.IDAT1, P.IEND), 'image/png') === '["text"]', '(i) PNG: Software and Author: text');
  const mplMeta = (creator) => '><metadata><rdf:RDF xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:cc="http://creativecommons.org/ns#" xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><cc:Work>'
    + '<dc:type rdf:resource="http://purl.org/dc/dcmitype/StillImage"/><dc:date>2026-12-21T20:35:00.551609</dc:date><dc:format>image/svg+xml</dc:format>'
    + `<dc:creator><cc:Agent><dc:title>${creator}</dc:title></cc:Agent></dc:creator></cc:Work></rdf:RDF></metadata><rect/>`;
  ok(F(svg(mplMeta('Matplotlib v3.11.2, https://matplotlib.org/')), 'image/svg+xml') === '[]', '(i) SVG: matplotlib\'s default <metadata> (type, date, format, generator) is not reported');
  ok(F(svg(mplMeta('Taro Fakename')), 'image/svg+xml') === '["metadata"]', '(i) SVG: <metadata> naming a person is reported');
  for (const who of ['R. Fakename', 'Matplotlib user Taro Fakename', 'Inkscape (Taro Fakename)', 'Matplotlib v3.11.2, https://example.com/fakename'])
    ok(F(svg(mplMeta(who)), 'image/svg+xml') === '["metadata"]', `(i) SVG: a creator that only starts with a tool name is reported (${who})`);
  for (const tool of ['Matplotlib', 'Matplotlib v3.11.2', 'Matplotlib v3.10.0.dev12+g1a2b3c, https://matplotlib.org', 'Inkscape 1.4', 'R'])
    ok(F(svg(mplMeta(tool)), 'image/svg+xml') === '[]', `(i) SVG: a tool name with only a version and its URL is not reported (${tool})`);
  ok(F(svg(mplMeta('Matplotlib').replace('<dc:format>', '<dc:rights>Fakename Lab</dc:rights><dc:format>')), 'image/svg+xml') === '["metadata"]', '(i) SVG: <metadata> with other elements (dc:rights) is reported');
  for (const [b, m, why] of [[B(SOI, APP0), 'image/jpeg', 'a cut JPEG'], [B('GIF89a'), 'image/png', 'not a PNG'], [Buffer.from('x'), 'image/gif', 'an unknown mime']]) ok(imageMetadataFound(b, m) === null, `(i) ${why}: null`);
}

// ---------------------------------------------------------------- (g) 拡張 cast
ok(castStrip === stripImageMetadata, '(g) kit/core/cast.mjs uses the same stripImageMetadata');

console.log(fail ? `\n${fail} of ${count} failed` : `\nall ${count} passed`);
process.exit(fail ? 1 : 0);
