// 「AI への修正依頼」の文章を作る（編集アプリの品質チェックの板。app/llm.js）。Node にもブラウザにも依存しない（純粋な ESM）
// 規格の文章は、AI への指示の共通の本体（kit/core/llm-pack.mjs の commonBody。docs/authoring-with-llms.md と同じ）の「- **R-名前** …」の行から、
// パーツの説明は、教材で使っているパーツのもの（componentNotes。指示に入っているものと同じ文章）を載せる。
// 依頼の形は指示の §5（修正依頼）に合わせる：指摘（規格の名前付き）、その規格の文章、今のファイル。返事は 2 つの囲み
//
//   guideRules(guide) → Map(R-名前 → 文章)
//   rulesFor(problem) → ['R-…']           問題（{code} か {msg}）に効く規格
//   amountOf(problem, lang)  はみ出し・小さい字の量の目安（「本文を 18 px（およそ 1 行）減らす」）
//   cutOffRequest(err, lang)  返事が切れたときの依頼（閉じていない囲みだけを送り直す／短くして送り直す）
//   buildFixRequest({problems, deck, narration, lang, limit}) → {text, partial, slides: [id…], rules: [R-…], components: [m-…]}
//     （前の guide の引数は使わない。渡されても console に知らせて無視する）
//     problems：[{sev: 'error'|'warn'（'info' は載せずに捨てる）, i: スライドの番号か null, title, text（人に見せる言葉）, code?, rule?, data?, msg?}]（rule・data は kit/check.mjs --json のもの。data は品質チェックの arg でもよい）
//     deck・narration が合わせて limit（既定 40,000 字）を超えれば、問題のあるスライドだけ（id で）を載せ、そのスライドだけを返してもらう
import { sectionsOf, narrSections } from './llm-import.mjs';
import { cleanErrorText } from './error-text.mjs';
import { quoteJa } from './quote-ja.mjs';
import { plural } from './plural.mjs';
import { normPart, entryStrokes } from './comment-core.mjs';
import { commonBody, componentsIn, componentNotes } from './llm-pack.mjs';
import { DEFAULT_METRICS, limitsOf } from './theme-metrics.mjs';

// 「修正…」に足すコメント 1 件。パーツはマーカーだけ。点の近くの字はこれまでどおり残す。
export function commentNoteLine(c, lang = 'en') {
  const ja = lang === 'ja', part = entryStrokes(c) ? normPart(c.part) : null;
  const line = ja ? `- ${c.where}${c.quote ? `「${c.quote}」` : ''}：${c.text}`
    : `- ${c.where}${c.quote ? ` “${c.quote}”` : ''}: ${c.text}`;
  if (!part) return line;
  return line + '\n  ' + (ja ? `パーツ：${part.name}${part.id ? `（data-id: ${part.id}）` : ''}`
    : `Part: ${part.name}${part.id ? ` (data-id: ${part.id})` : ''}`);
}

export function guideRules(guide) {
  const out = new Map();
  const lines = String(guide).replace(/\r\n?/g, '\n').split('\n');
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/^- \*\*(R-[a-z-]+)\*\*\s+(.*)$/);
    if (!m) continue;
    let t = m[2];
    for (let j = i + 1; j < lines.length && /^\s{2,}\S/.test(lines[j]); j++) t += ' ' + lines[j].trim();
    if (!out.has(m[1])) out.set(m[1], t);
  }
  return out;
}

// ブラウザ版の品質チェックの code（app/frame-shim.js・app/llm.js）と、組み立ての知らせ・コマンド版の指摘の言葉から
const BY_CODE = {
  titleLong: ['R-title'], titleLongEn: ['R-title'], conclLong: ['R-concl'], conclLongEn: ['R-concl'], conclOverflow: ['R-concl', 'R-fit'],
  overflowBottom: ['R-fit'], overflowRight: ['R-fit'], smallText: ['R-fit'], katexError: ['R-math'],
  noNarration: ['R-narr-steps'], orphanNarration: ['R-narr-steps'], readingExpr: ['R-reading', 'R-formula'], readingSeveral: ['R-reading'], readingGap: ['R-reading'],
compData: ['R-components'], partDataAttr: ['R-components'], scriptUnclosed: ['R-components'], consoleError: ['R-components'],
    contrast: ['R-colors'], formula: ['R-formula'], missingSection: ['R-headings'], narrHeadingDiffers: ['R-headings'], markTarget: ['R-marks'],
  // 体裁の検査（kit/core/layout-scan.mjs）がブラウザ版にも出すコマンド版の code
  titleColon: ['R-title'], tateTitle: ['R-title'], tateBodyHead: ['R-fit'], bodyConclCol: ['R-fit'], bodyLeft: ['R-fit'], smallSvgText: ['R-fit'],
  textClipped: ['R-fit'], svgTextOut: ['R-fit'], svgTextBox: ['R-fit'], outsideBody: ['R-fit'], partSvgOut: ['R-fit'], colOverflow: ['R-fit'],
  textOffSlide: ['R-fit'], textOverlap: ['R-fit'], cellWordBreak: ['R-fit'], bodyLong: ['R-fit'], bodyAreaMoved: ['R-fit'], motionLoop: ['R-motion'], themeBodyStyle: ['R-fit'],
};
const BY_TEXT = [
  [/スライドが見つからない|slide not found|no slide/i, ['R-headings']],
  [/ステップの指定|段階の番号|口述原稿の段階|step key|step label/i, ['R-narr-steps']],
  [/^mark: |目印/, ['R-marks']],
  [/式は読まず|reads? an equation/i, ['R-formula']],
  [/読みの指定/, ['R-reading']],
  [/slide key: |鍵.*重なる/, ['R-headings']],
  [/です・ます/, ['R-style']],
  [/句読点/, ['R-style']],
];
export function rulesFor(p) {
  if (p.rule) return [p.rule];   // 品質チェックの JSON（kit/check.mjs --json）の rule
  if (p.code && BY_CODE[p.code]) return BY_CODE[p.code];
  const s = p.msg || p.text || '';
  for (const [re, r] of BY_TEXT) if (re.test(s)) return r;
  return [];
}

const L = {
  en: {
    head: 'Fix request for Egatari slides and script (deck.html + narration.md). The instructions you followed are the Egatari authoring guide; the standards are quoted below.',
    ask: 'Fix only the findings listed. Keep everything else as it is, and keep every id="…" and {#…} exactly (R-noids). Do not use Canvas, slide-making or file features: reply in the body of your chat message with exactly two fenced code blocks, ```deck.html and ```narration.md (R-output).',
    askPartial: (n) => `The file is long, so only the ${n} ${plural(n, 'slide')} with problems ${n === 1 ? 'is' : 'are'} included below. Reply with the same two blocks, but put only those <section> elements in the deck.html block (no <html>, keep their ids) and only their sections in the narration.md block (keep the {#id} headings) (R-output).`,
    problems: 'Findings', rules: 'Standards', components: 'Parts used in this file (from the instructions)', files: 'Current files', partialFiles: 'Current slides with problems',
    where: (p) => (p.i === null || p.i === undefined ? 'Whole file' : `Slide ${p.i + 1}${p.id ? ` (id ${p.id})` : ''}${p.title ? ` “${p.title}”` : ''}`),
    sev: { error: 'error', warn: 'warning' },
  },
  ja: {
    head: 'Egatari のスライドと台本（deck.html と narration.md）の修正依頼です。書くときに従った指示は Egatari の書き方の指示（authoring guide）で、規格の文章は下に引いています。',
    ask: '挙げた指摘だけを修正してください。ほかは変えず、id="…" と {#…} はすべて変えないでください（R-noids）。Canvas・スライド作成・ファイルの機能は使わず、チャットの本文に、ちょうど 2 つの灰色の枠（コードブロック） ```deck.html と ```narration.md を書いてください（R-output）。',
    askPartial: (n) => `ファイルが長いので、問題のあるスライド ${n} 枚だけを下に載せています。出力は同じ 2 つのコードブロックで、deck.html のコードブロックにはそのスライドの <section> だけを（<html> なしで、id はそのまま）、narration.md のコードブロックにはその節だけを（{#id} の見出しのまま）書いてください（R-output）。`,
    problems: '指摘', rules: '規格', components: 'このファイルで使っているパーツ（指示の説明）', files: '今のファイル', partialFiles: '問題のあるスライド（今のもの）',
    where: (p) => (p.i === null || p.i === undefined ? 'ファイル全体' : `スライド ${p.i + 1}${p.id ? `（id ${p.id}）` : ''}${p.title ? quoteJa(p.title) : ''}`),
    sev: { error: 'エラー', warn: '警告' },
  },
};
// 量の目安（はみ出した px と行の数・字の大きさ）。p.data は品質チェックのコマンド版の JSON の data（{px, lim}）か、ブラウザ版の arg（"583 > 565"・"1240 > 1188"・"23.2px「…」"）
// 限り（lim）と 1 行の高さ（line）はテーマの寸法（theme.json の metrics）から。値になければ既定（kit/core/theme-metrics.mjs の DEFAULT_METRICS）
const DM = DEFAULT_METRICS;
const LINE = DM.body.line;   // 本文の 1 行（32px × 1.45。kit/layouts.css の .body）
const num = (x) => { const m = String(x ?? '').match(/-?\d+(?:\.\d+)?/g); return m ? m.map(Number) : []; };
export function amountOf(p, lang = 'en') {
  const d = p.data, ja = lang === 'ja';
  const pick = (k, i) => (d && typeof d === 'object' && Number.isFinite(+d[k]) ? +d[k] : num(d)[i]);
  if (p.code === 'bodyBottom' || p.code === 'overflowBottom') {
    const px = pick('px', 0), lim = pick('lim', 1) || limitsOf(DM).conclBottom;
    const line = d && typeof d === 'object' && Number.isFinite(+d.line) && +d.line > 0 ? +d.line : LINE;
    if (!Number.isFinite(px)) return '';
    const over = Math.ceil(px - lim), lines = Math.max(1, Math.ceil(over / line));
    return ja ? `本文を ${over} px（${line} px の行でおよそ ${lines} 行）減らす（行を削るか、パーツを ${over} px 低くするか、次のスライドに移す）`
      : `cut ${over} px from the body (about ${lines} line${lines > 1 ? 's' : ''} of ${line} px): drop lines, make the part ${over} px lower, or move content to a new slide`;
  }
  if (p.code === 'bodyRight' || p.code === 'overflowRight') {
    const px = pick('px', 0), lim = pick('lim', 1) || limitsOf(DM).right;
    if (!Number.isFinite(px)) return '';
    const over = Math.ceil(px - lim);
    return ja ? `右へ ${over} px はみ出している：幅を ${over} px 減らす` : `${over} px too wide: make it ${over} px narrower`;
  }
  if (p.code === 'smallSvgText' || p.code === 'smallText') {
    const px = pick('px', 0);
    if (!Number.isFinite(px)) return '';
    const svg = p.code === 'smallSvgText', min = svg ? 24 : 27;
    return ja ? `字を ${px}px から ${min}px 以上に上げる${svg ? '（その場の <svg> なら viewBox の幅を表示の幅と同じにするか、font-size を 24 × viewBox の幅 ÷ 表示の幅 以上に）' : '（font-size を書かない。表と図の中は 24px 以上）'}`
      : `raise the text from ${px}px to at least ${min}px${svg ? ' (for an inline <svg>, make the viewBox width equal to the displayed width, or font-size ≥ 24 × viewBox width ÷ displayed width)' : ' (remove the font-size; 24px is enough in tables and figures)'}`;
  }
  return '';
}

// 本文が下にはみ出し、はみ出した箱がパーツ（品質チェックの data.part = {tag, index?}、#196）で、そのパーツに style="height:…px" があるとき：
// その属性を名指しし、はみ出した分を引いて 10 px に切り下げた値を添える（#224。1 px のはみ出しが直しの往復で残った：gemini-4-argon × m-tree、11/15）
export function partHeightHint(p, deck, secs, lang = 'en') {
  if (!p || (p.code !== 'bodyBottom' && p.code !== 'overflowBottom')) return '';
  const d = p.data && typeof p.data === 'object' ? p.data : {};
  const part = d.part || p.part;
  if (!part || !/^m-[a-z0-9-]+$/.test(part.tag || '')) return '';
  const nums = typeof p.data === 'object' ? [d.px, d.lim] : num(p.data);
  const px = +nums[0], lim = +nums[1];
  if (!Number.isFinite(px) || !Number.isFinite(lim)) return '';
  const over = Math.ceil(px - lim);
  const sec = (secs || []).find((x) => x.id && x.id === p.id);
  const html = sec ? String(deck).slice(sec.start, sec.end) : '';
  const tags = [...html.matchAll(new RegExp(`<${part.tag}(?=[\\s>/])[^>]*>`, 'g'))].map((m) => m[0]);
  const tag = tags[Number.isInteger(part.index) ? part.index : 0];
  const m = tag && tag.match(/\sstyle\s*=\s*(["'])([^"']*?)\bheight\s*:\s*(\d+(?:\.\d+)?)px/i);
  if (!m) return '';
  const h = +m[3], to = Math.floor((h - over - 4) / 10) * 10;
  if (!(to > 0) || to >= h) return '';
  return lang === 'ja' ? `${part.tag} の style の height:${m[3]}px を height:${to}px にする` : `in ${part.tag}, change style height:${m[3]}px to height:${to}px`;
}

// 返事が途中で切れて取り込めなかったとき（kit/core/llm-import.mjs の unclosed）の依頼
// コードブロックがなかったとき（no-blocks：ファイル・キャンバス・添付で返したなど）も、この関数で送り直しを頼む（err.code === 'no-blocks'）
export function cutOffRequest(err, lang = 'en') {
  if (err && err.code === 'no-blocks') {
    return lang === 'ja'
      ? '前の出力には灰色の枠（コードブロック）がありませんでした。ファイル・キャンバス・添付では出さず、チャットの本文に、2 つのコードブロック ```deck.html と ```narration.md を書いて送信し直してください。どちらも最後まで書いて閉じてください（R-output）。\n'
      : 'Your previous reply had no code blocks. Do not output files, a canvas or attachments: write both code blocks, ```deck.html and ```narration.md, in the body of your chat message, complete and closed (R-output).\n';
  }
  const file = err.kind === 'deck' ? 'deck.html' : err.kind === 'narration' ? 'narration.md' : null;
  return lang === 'ja'
    ? `前の出力は途中で切れていました${file ? `（${file} の灰色の枠（コードブロック）が閉じていません）` : ''}。${file === 'narration.md' ? 'narration.md のコードブロックだけを、最初から最後まで書いて閉じた形で送信し直してください（deck.html は受け取りました）。' : `同じスライドと台本を、枚数を減らした短い形で、2 つの${file ? 'コードブロック' : '灰色の枠（コードブロック）'} \`\`\`deck.html と \`\`\`narration.md をどちらも閉じて送信し直してください。`}コードブロックの途中で終わらないでください（R-output）。
`
    : `Your previous reply was cut off${file ? ` (the ${file} block is not closed)` : ''}. ${file === 'narration.md' ? 'Send only the narration.md block again, complete and closed (the deck.html block arrived).' : 'Send the slides and script again in a shorter form (fewer slides), as two closed blocks, ```deck.html and ```narration.md.'} Never stop in the middle of a block (R-output).
`;
}

const fence = (name, body) => '````' + name + '\n' + String(body).replace(/\s+$/, '') + '\n````';

let warnedGuide = false;
export function buildFixRequest({ problems, deck, narration = '', lang = 'en', limit = 40000, ...rest }) {
  if ('guide' in rest && !warnedGuide) { warnedGuide = true; console.warn('buildFixRequest: the guide argument is no longer used (the rules come from kit/core/llm-pack.mjs); it is ignored'); }
  const M = L[lang] || L.en;
  const rules = guideRules(commonBody(lang === 'ja' ? 'ja' : 'en'));
  const secs = sectionsOf(deck);
  // 言葉からスタックの行とファイルの場所（一時フォルダ・file://・手元のサーバー）を除く（kit/core/error-text.mjs）
  // 情報（sev: 'info'。本文の釣り合い balance・語彙の外の色 colorOutside・カードの提案 cardsHint など）は直すものではないので載せない（エラー・警告だけ）
  const list = problems.filter((p) => p && p.sev !== 'info' && p.code !== 'balance' && p.code !== 'colorOutside' && p.code !== 'cardsHint').map((p) => ({ ...p, text: cleanErrorText(p.text), msg: p.msg === undefined ? undefined : cleanErrorText(p.msg), id: p.i !== null && p.i !== undefined && secs[p.i] ? secs[p.i].id : null, rules: rulesFor(p) }));
  const used = [...new Set(list.flatMap((p) => p.rules))].filter((r) => rules.has(r));
  const out = [M.head, '', M.ask, ''];
  const partial = deck.length + narration.length > limit && list.some((p) => p.id);
  const slideIds = partial ? [...new Set(list.map((p) => p.id).filter(Boolean))] : [];
  if (partial) out.push(M.askPartial(slideIds.length), '');
  out.push(`## ${M.problems}`, '');
  list.forEach((p, n) => { const a = [amountOf(p, lang), partHeightHint(p, deck, secs, lang)].filter(Boolean).join(lang === 'ja' ? '。' : '; '); out.push(`${n + 1}. [${M.sev[p.sev] || p.sev}] ${M.where(p)}: ${p.text}${a ? ' → ' + a : ''}${p.rules.length ? ' — ' + p.rules.join(', ') : ''}`); });
  if (used.length) {
    out.push('', `## ${M.rules}`, '');
    for (const r of used) out.push(`- **${r}** ${rules.get(r)}`);
  }
  const want = new Set(slideIds);
  const deckPart = partial ? secs.filter((s) => want.has(s.id)).map((s) => deck.slice(s.start, s.end)).join('\n\n') : '';
  // 載せる教材（長ければ問題のスライドだけ）で使っているパーツの説明
  const comps = componentsIn(partial ? deckPart : deck);
  if (comps.length) out.push('', `## ${M.components}`, '', componentNotes(comps, lang === 'ja' ? 'ja' : 'en'));
  if (partial) {
    const N = narrSections(String(narration).replace(/\r\n?/g, '\n'));
    const narrPart = N.out.filter((s) => want.has(s.id)).map((s) => N.lines.slice(s.start, s.end).join('\n').replace(/\s+$/, '')).join('\n\n');
    out.push('', `## ${M.partialFiles}`, '', fence('deck.html', deckPart), '', fence('narration.md', narrPart));
  } else {
    out.push('', `## ${M.files}`, '', fence('deck.html', deck), '', fence('narration.md', narration));
  }
  return { text: out.join('\n') + '\n', partial, slides: slideIds, rules: used, components: comps };
}
