// PDF にする（ブラウザの印刷と同じ。各スライドの最終状態が 1 ページずつ、1280×720）。handoff #125
//   egatari pdf <デッキのフォルダ | deck.html | 組んだ.html | .ega.html> [out.pdf] [--out out.pdf]
//   node tools/pdf.mjs <同上>（前からの形 node tools/pdf.mjs <built.html> <out.pdf> もそのまま）
// ブラウザは kit/browser.mjs の順（CHROME_PATH → Chrome → Edge → Playwright の Chromium）。自前のスクリプトや別の Playwright は要らない。
// 既定の出力：フォルダ・deck.html なら <デッキ>/out/deck.pdf、ほかは <入力の拡張子を除いた名前>.pdf
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build, resolveDeckArg } from '../kit/build.mjs';
import { readRegular, READ_LIMITS } from '../kit/bounded-read.mjs';
import { launch, fileUrl } from '../kit/browser.mjs';

export async function pdf(arg, o = {}) {
  const st = (() => { try { return fs.statSync(arg); } catch { return null; } })();
  if (!st) throw new Error(`${arg}: no such file or folder`);
  // 組んだ HTML（実行部分を含む）と .ega.html はそのまま開く。デッキの原稿（deck.html）は組んでから開く（tools/sheet.mjs と同じ）
  const source = st.isDirectory() || (!/\.ega\.html$/i.test(arg) && !/DECK\.ready/.test(readRegular(arg, { max: READ_LIMITS.source }).toString('utf8')));
  const base = source ? path.join(st.isDirectory() ? arg : path.dirname(arg), 'out', 'deck.pdf')
    : path.join(path.dirname(arg), path.basename(arg).replace(/(\.ega)?\.html?$/i, '') + '.pdf');
  let target = arg, tmp = null;
  if (source) {
    const r = build(resolveDeckArg(arg), {});
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-pdf-'));
    target = path.join(tmp, 'deck.html');
    fs.writeFileSync(target, r.html);
  }
  const out = path.resolve(o.out || base);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const b = await launch();
  try {
    const p = await b.newPage({ viewport: { width: 1280, height: 720 } });
    await p.goto(fileUrl(target));
    await p.waitForFunction(() => window.DECK && DECK.ready);
    await p.evaluate(() => document.fonts.ready);
    const slides = await p.evaluate(() => DECK.slides.length);
    await p.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
    await p.pdf({ path: out, width: '1280px', height: '720px', printBackground: true, preferCSSPageSize: true });
    return { out, slides };
  } finally {
    await b.close();
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length || args.includes('--help') || args.includes('-h')) {
    console.log('usage: egatari pdf <folder | deck.html | built.html | file.ega.html> [out.pdf] [--out out.pdf]\n'
      + '  each slide in its final state, one 1280×720 page per slide (as the browser prints it)\n'
      + '  default: <folder>/out/deck.pdf, or <name>.pdf next to a built .html / .ega.html');
    process.exit(args.length ? 0 : 1);
  }
  const i = args.indexOf('--out');
  const outOpt = i >= 0 ? args.splice(i, 2)[1] : null;
  const [arg, outPos] = args;
  try {
    const r = await pdf(path.resolve(arg), { out: outOpt || outPos ? path.resolve(outOpt || outPos) : null });
    console.log(`PDF: ${r.out}（${r.slides} ページ / ${r.slides} pages）`);
  } catch (e) {
    console.error(e && e.message ? e.message : String(e));
    process.exit(1);
  }
}
