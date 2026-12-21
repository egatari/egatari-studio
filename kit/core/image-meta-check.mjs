// 埋め込んだ画像に残る埋め込み情報（Exif・XMP など）を知らせる（handoff #153 の 3、format spec §3.3）。組み立てた HTML をコマンド版と編集アプリで同じように調べる。
// 編集アプリの「画像を挿入…」と拡張 cast は入れるときに外す（kit/core/image-meta.mjs）。作業フォルダの画像（figs/ など）はビルドで外さない
// （既存のファイルのバイトを変えない）ので、ここで知らせ、作成者が egatari strip-meta で外す。見るのは kit/core/image-size.mjs と同じ <img> の data: の画像
// （パーツの画像・<script> などの中は数えない）。Node にもブラウザにも依存しない
//   imageMetaFindings(html) → [{i, sev: 'warn', code: 'imgMeta', a: {image, kinds: [種類 …]}}]
//       i：スライドの番号（スライドの外なら null）。image：埋め込んだ画像の何番目か（imgTooLarge と同じ数え方）。kinds：imageMetadataFound の種類
import { parse } from 'parse5';
import { imageMetadataFound } from './image-meta.mjs';

const attr = (n, name) => (n.attrs || []).find((a) => a.name === name)?.value || '';
// data: URI → {mime, bytes} | null（読めなければ null。数えるのは image-size.mjs と同じ data: の画像）
function dataImage(src) {
  const m = /^data:([^,]*),([\s\S]*)$/i.exec(src.trim());
  if (!m) return null;
  const mime = m[1].split(';')[0].trim().toLowerCase();
  if (!/;base64$/i.test(m[1])) {
    try { return { mime, bytes: new TextEncoder().encode(decodeURIComponent(m[2])) }; } catch { return null; }
  }
  let data;
  try { data = decodeURIComponent(m[2]).replace(/\s/g, ''); } catch { return null; }
  if (!/^[a-z\d+/]*={0,2}$/i.test(data) || data.length % 4 === 1) return null;
  try {
    const bin = atob(data), u = new Uint8Array(bin.length);
    for (let k = 0; k < bin.length; k++) u[k] = bin.charCodeAt(k);
    return { mime, bytes: u };
  } catch { return null; }
}

export function imageMetaFindings(html) {
  const out = [];
  let index = 0, count = 0;
  const walk = (n, i = null) => {
    if (/^m-/.test(n.tagName || '') || ['script', 'style', 'template', 'textarea'].includes(n.tagName)) return;
    if (n.tagName === 'section' && attr(n, 'class').split(/\s+/).includes('slide')) i = index++;
    if (n.tagName === 'img') {
      const src = attr(n, 'src');
      if (/^\s*data:/i.test(src)) {
        count++;
        const d = dataImage(src);
        const kinds = d ? imageMetadataFound(d.bytes, d.mime) : null;
        if (kinds && kinds.length) out.push({ i, sev: 'warn', code: 'imgMeta', a: { image: count, kinds } });
      }
    }
    for (const c of n.childNodes || []) walk(c, i);
  };
  walk(parse(String(html)));
  return out;
}
