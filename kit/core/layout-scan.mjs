// スライドの体裁の検査（はみ出し・切れ・文字の大きさ・字数）。品質チェックのコマンド版（kit/check.mjs）とブラウザ版
// （編集アプリのプレビューの中の app/frame-shim.js）が同じこの関数を使う（backlog #51・#52）
//
//   layoutScan(s, o) → [{code, sev, a}]   s：最終段階まで出したスライドの <section>。o = {JA, refRe, clip, annot, overlap, metrics}
//     JA     日本語の規則（字数を全角 1・半角 0.5 で数える）か
//     refRe  文献のスライドの見出し（正規表現の文字列）。そのスライドは字の大きさを見ない
//     clip   わざと切る印の属性の名前（CLIP_ATTR）
//     annot  小さい注記の印の属性の名前（ANNOT_ATTR）。字の大きさの最小（smallText・smallSvgText）を見ない
//     overlap 意図した重ね字の印の属性の名前（OVERLAP_ATTR）。値が "ok" のとき SVG の textOverlap だけを見ない
//     metrics テーマの寸法の宣言（kit/core/theme-metrics.mjs の解決したもの。build の戻り値の theme.metrics）。本文の場所の限りをここから導く。
//            拡張 cast の場所（<html data-cast>、kit/cast.css）があれば、band は下の限りを cast.band だけ上げ、face は顔の四角（cast.head。
//            data-cast の語 medium・large ではその 1.5・2 倍：顔の大きさ。kit/core/cast.mjs の CAST_SIZES）の中身を castHeadBody で知らせる。
//            渡さなければ既定（今の kit/layouts.css。中に書いた既定は DEFAULT_METRICS と同じ：tools/test-theme-metrics.mjs が縛る）。
//            余裕（結論の行の上 6px・横の 4px）・字の大きさの最小・字数は metrics で変わらない
//   code と a は kit/check-messages.mjs の知らせ。sev は 'error' | 'warn'
//
//   metricsFonts(doc) → Promise<{ok, missing}>   測る前に、見本の字の字体が同梱の字体で読み込まれたか（代わりの字体では測らない）
//   metricsProbe(doc, M) → {measured, theme, items}   テーマの寸法の宣言（M）と、描いた箱を比べる（themeMetricsDrift。contract §12）。
//     見えない見本のスライド 4 枚（無印・noconcl・layout-tate・layout-tate noconcl）を #stage に足して測り、すぐに外す。
//     measured はデッキの CSS も通した箱、theme はデッキの <style> を外した（#deck-base だけの）箱。items は宣言と合わない項目
//     [{field, declared, measured, by}]（by：'theme' テーマの CSS が違う／'deck' デッキの CSS が動かした。body.floor・tate.floor の measured は [下, 上]、
//     --bar-h の declared はその上限 720 − body.floor）。cast.head・cast.band は拡張 cast の変数 --cast-head・--cast-band（kit/cast.css）の値と比べる。
//     拡張 cast の場所（<html data-cast>）は測る間だけ外す（テーマの箱を測る）
//
// この関数は文字列にしてページに入れる（check.mjs は page.evaluate、編集アプリは仲立ちの文字列に埋める）。
// だから外の名前を使わない（中だけで閉じる）。仲立ちはデッキの script の要素の中にそのまま入るので、閉じるタグと HTML の注釈の始まりを書かない（tools/build-app.mjs が確かめる）

import { findRawMath } from './raw-math.mjs';
import { geometryScan, geometrySteps, geometryTate, WITHIN_ATTRS, WITHIN_NAME } from './geometry-check.mjs';
import { TEXT_BANDS, DEFAULT_BAND } from './text-band.mjs';

// わざと切る印（CLIP_ATTR。docs/contract.md §10）：その要素の中（子孫も、SVG の字も）は、箱で切れる・スライドの外に出る・
// 図の箱からはみ出す、の 4 つ（textClipped・svgTextOut・svgTextBox・outsideBody）を見ない。縦横どちらにも効く。前からの検査（bodyBottom など）には効かない
export const CLIP_ATTR = 'data-clip';

// 小さい注記の印（ANNOT_ATTR。docs/contract.md §10）：部品が返り点・読む順の番号のような「字の脇に添える注記」にわざと付ける。その要素の中（子孫も、SVG の字も）は、
// 字の大きさの最小（smallText・smallSvgText）を見ない。ほかの検査と表示は変えない
export const ANNOT_ATTR = 'data-annot';

// 意図した重ね字の印（OVERLAP_ATTR。docs/contract.md §10）：部品が重ねて描く SVG の <text> か、その祖先の <g> に data-overlap="ok" を付ける。
// その SVG の字は textOverlap だけを見ない。値は "ok" だけ（空の属性やほかの値は効かない）。部品全体でなく、重ねる字だけに付ける。
export const OVERLAP_ATTR = 'data-overlap';

// 描いた図の形の点検（kit/core/geometry-check.mjs）に渡す値：字の範囲の表（kit/core/text-band.mjs）・わざと重ねる印の名前（OVERLAP_ATTR。R-geometry も見る、handoff #45）・
// 枠の中の印の名前（WITHIN_ATTRS）と値の形（WITHIN_NAME。handoff #46）・わざと切る印の名前（CLIP_ATTR。その中は図の端で欠ける線 geoClippedStroke を見ない、handoff #52）。
// コマンド版（kit/check.mjs）・編集アプリ（withLayoutScan）・試験が同じこれを使う
export const GEO_OPTS = Object.freeze({ bands: TEXT_BANDS, dflt: DEFAULT_BAND, overlap: OVERLAP_ATTR, within: WITHIN_ATTRS.within, frame: WITHIN_ATTRS.frame, name: WITHIN_NAME, clip: CLIP_ATTR });

export function layoutScan(s, o) {
  const JA = !!o.JA, CLIP = o.clip, ANNOT = o.annot, OVERLAP = o.overlap, refRe = new RegExp(o.refRe);
  // テーマの寸法（1280×720 の px）。既定は kit/core/theme-metrics.mjs の DEFAULT_METRICS と同じ値
  const DM = { body: { left: 48, right: 48, top: 122, floor: 680, line: 46 }, concl: { top: 571, height: 72 }, tate: { rule: 1166, conclRight: 120, left: 48, floor: 680 }, cast: { head: 160, band: 112 } };
  const om = o.metrics || {};
  const M = { body: Object.assign({}, DM.body, om.body), concl: Object.assign({}, DM.concl, om.concl), tate: Object.assign({}, DM.tate, om.tate), cast: Object.assign({}, DM.cast, om.cast) };
  const out = [];
  const add = (sev, code, a) => out.push({ code, sev, a: a || {} });
  const units = (t) => [...t].reduce((n, ch) => n + (/[\u0000-ÿ]/.test(ch) ? 0.5 : 1), 0);
  // 見える文字だけ（KaTeX の読み上げ用の MathML は数えない）
  const vis = (el) => { if (!el) return ''; const c = el.cloneNode(true); c.querySelectorAll('.katex-mathml').forEach((x) => x.remove()); return c.textContent; };
  const sr = s.getBoundingClientRect();
  const k = sr.width / 1280 || 1;
  // スライドの座標（1280×720）の箱
  const box = (r) => ({ l: (r.left - sr.left) / k, t: (r.top - sr.top) / k, r: (r.right - sr.left) / k, b: (r.bottom - sr.top) / k });
  const h2 = s.querySelector('h2'), c = s.querySelector('.concl'), body = s.querySelector('.body');
  const tate = s.classList.contains('layout-tate');
  let bodyOver = false;
  // 拡張 cast の場所（extensions/cast.md §2.4、kit/cast.css）：組み立てが <html data-cast> に書く（"face right"・"face left right"・"band"）。
  // band は本文の場所の下の限りを帯の高さ（M.cast.band）だけ上げる。face は顔の四角（M.cast.head）の中の本文を castHeadBody で知らせる（下の「顔の四角」）
  const castOn = String((s.ownerDocument.documentElement.getAttribute('data-cast')) || '').split(/\s+/);
  const castBand = castOn.includes('band') ? M.cast.band : 0;

  // ---------------------------------------------------------------- 属性に書かれたパーツのデータ（partDataAttr）
  // パーツは宣言した属性（static props）だけを読む。データの項目を属性に書くと（<m-bars line='{…}'>）、その項目は知らせもなく消える。
  // 宣言にない属性で、名前がデータのいちばん外の項目と同じか、値が JSON の object・配列のものを知らせる。どの要素にもある属性と data-*・aria-* は見ない。
  // 値が空か true か名前と同じ（<m-bars line>）で、同じ項目が子の JSON にあれば、内容は描かれているので知らせない
  const GLOBAL = ['id', 'class', 'style', 'title', 'lang', 'dir', 'role', 'hidden', 'tabindex', 'slot', 'part', 'steps', 'step', 'at'];
  const dataOf = (el) => { const j = [...el.children].find((x) => x.localName === 'script' && x.type === 'application/json'); try { return Object(j && JSON.parse(j.textContent)); } catch { return {}; } };
  for (const el of s.querySelectorAll('*')) {
    if (!el.localName.includes('-')) continue;
    const C = el.constructor, props = C && C.props, sh = (C && C.shape) || {};
    if (!props || typeof props !== 'object') continue;
    const known = Object.keys(props).map((x) => x.toLowerCase()), fields = Object.keys((sh.schema && sh.schema.properties) || {});
    const hit = [];
    for (const at of [...el.attributes]) {
      const n = at.name.toLowerCase();
      if (known.includes(n) || GLOBAL.includes(n) || /^(data-|aria-|on)/.test(n)) continue;
      const field = fields.find((x) => x.toLowerCase() === n);
      if (field && ['', 'true', n].includes(at.value.trim().toLowerCase()) && dataOf(el)[field] !== undefined) continue;
      let json = false;
      if (/^\s*[[{]/.test(at.value)) { try { json = typeof JSON.parse(at.value) === 'object'; } catch { /* JSON ではない */ } }
      if (field || json) hit.push({ name: at.name, field: field || null });
    }
    if (hit.length) {
      const same = [...s.querySelectorAll(el.localName)];
      add('warn', 'partDataAttr', { tag: el.localName, label: el.getAttribute('aria-label') || '', index: same.indexOf(el), attrs: hit.map((x) => x.name), fields: hit.filter((x) => x.field).map((x) => x.field) });
    }
  }

  // ---------------------------------------------------------------- 祖先で切られて見えない箱
  // seen(b, from, own, stop) → {v, gone}：箱 b（スライドの座標）のうち、from から stop の手前までの祖先が切ったあとに見える部分 v。
  //   own：from がその箱の要素そのもの（自分の overflow は自分の箱を切らない。clip・clip-path は自分も切る）。字の Range の箱なら false（字の要素の overflow も効く）
  //   gone：null（見える）| 'hidden'（読み上げ用の隠し方で見えない：clip-path の inset・clip の rect で何も残らないか、
  //         overflow が visible でない 2px 以下の箱（1×1 の .sr-only）の中）| 'cut'（見える大きさの overflow の箱で切られて何も残らない）
  //   overflow は包む箱（containing block）の鎖の上だけで効く（絶対位置の子は、位置を決める祖先までの間の overflow で切られない）。clip・clip-path は子孫をみな切る
  const clipCache = new Map();
  const clipOf = (a) => {
    let c = clipCache.get(a);
    if (c) return c;
    const st = getComputedStyle(a), r = a.getBoundingClientRect();
    const bb = box(r);
    c = { pos: st.position, cb: st.position !== 'static' || st.transform !== 'none', tf: st.transform !== 'none', ox: st.overflowX !== 'visible', oy: st.overflowY !== 'visible', inner: null, tiny: false, rect: null };
    if (c.ox || c.oy) {
      // 枠線の内側（clientLeft・clientTop と clientWidth・clientHeight）
      c.inner = a instanceof HTMLElement ? box({ left: r.left + a.clientLeft * k, top: r.top + a.clientTop * k, right: r.left + (a.clientLeft + a.clientWidth) * k, bottom: r.top + (a.clientTop + a.clientHeight) * k }) : bb;
      c.tiny = r.width <= 2 || r.height <= 2;
    }
    const w = bb.r - bb.l, h = bb.b - bb.t;
    // clip-path: inset(上 右 下 左 [round …])（px と %。ほかの形は見ない）。箱は枠線の箱
    const cp = st.clipPath || '';
    const m = /^inset\(([^)]*)\)/.exec(cp.trim());
    if (m) {
      const vs = m[1].split(/\s+round\s+/)[0].trim().split(/\s+/);
      const val = (x, len) => /%$/.test(x) ? parseFloat(x) / 100 * len : parseFloat(x) / k;
      if (vs.length >= 1 && vs.length <= 4 && vs.every((x) => /^-?[\d.]+(px|%)?$/.test(x))) {
        const [t0, r0 = t0, b0 = t0, l0 = r0] = vs;
        c.rect = { l: bb.l + val(l0, w), t: bb.t + val(t0, h), r: bb.r - val(r0, w), b: bb.b - val(b0, h) };
      }
    }
    // clip: rect(上, 右, 下, 左)（絶対位置の要素だけ。枠線の箱の左上から。auto はその辺のまま）
    if (/^(absolute|fixed)$/.test(st.position) && /^rect\(/.test(st.clip || '')) {
      const vs = st.clip.slice(5, -1).split(/[\s,]+/).filter(Boolean);
      if (vs.length === 4) {
        const px = (x, d) => (x === 'auto' ? d : parseFloat(x) / k);
        const q = { l: bb.l + px(vs[3], 0), t: bb.t + px(vs[0], 0), r: bb.l + px(vs[1], w), b: bb.t + px(vs[2], h) };
        c.rect = c.rect ? { l: Math.max(c.rect.l, q.l), t: Math.max(c.rect.t, q.t), r: Math.min(c.rect.r, q.r), b: Math.min(c.rect.b, q.b) } : q;
      }
    }
    clipCache.set(a, c);
    return c;
  };
  const cutBy = (v, q, x, y) => ({ l: x ? Math.max(v.l, q.l) : v.l, t: y ? Math.max(v.t, q.t) : v.t, r: x ? Math.min(v.r, q.r) : v.r, b: y ? Math.min(v.b, q.b) : v.b });
  const empty = (v) => v.r - v.l <= 0 || v.b - v.t <= 0;
  const seen = (b, from, own, stop) => {
    let v = b, esc = null;   // esc：'abs' | 'fixed'。包む箱に着くまで祖先の overflow は切らない
    for (let a = from; a && a !== stop && a !== s; a = a.parentElement) {
      const c = clipOf(a);
      if (!(own && a === from)) {
        const isCb = esc === 'abs' ? c.cb : esc === 'fixed' ? c.tf : true;
        if (isCb) {
          esc = null;
          if ((c.ox || c.oy) && c.inner) {
            if (c.tiny) return { v: null, gone: 'hidden' };
            v = cutBy(v, c.inner, c.ox, c.oy);
            if (empty(v)) return { v: null, gone: 'cut' };
          }
        }
      }
      if (c.rect) { v = cutBy(v, c.rect, true, true); if (empty(v)) return { v: null, gone: 'hidden' }; }
      if (!esc) esc = c.pos === 'absolute' ? 'abs' : c.pos === 'fixed' ? 'fixed' : null;
    }
    return { v, gone: null };
  };
  // 読み上げ用の隠し方の中か（要素の中の字ごと見えない）
  const hiddenEl = (el) => seen(box(el.getBoundingClientRect()), el, false, s).gone === 'hidden';   // 本文が下にはみ出す（bodyBottom）。そのスライドでは、本文の中の字がスライドの外に出ることを別に数えない

  // ---------------------------------------------------------------- 見出しと結論の行
  if (h2) {
    const t = vis(h2).trim();
    if (JA && units(t) > 26) add('error', 'titleLong', { n: units(t), t });
    if (!JA && t.length > 60) add('warn', 'titleLongEn', { n: t.length, t });
    if (/[：:]$/.test(t)) add('error', 'titleColon', { t });
    // 縦組み（layout-tate）の見出しは 1 列（天 48px から地 664px まで、43px の字でおよそ 14 字）。折り返さないので、収まらなければ切れる
    if (tate && h2.scrollHeight > h2.clientHeight + 1) add('error', 'tateTitle', { h: Math.round(h2.scrollHeight), max: h2.clientHeight });
  }
  if (c) {
    const t = vis(c).trim();
    if (JA && units(t) > 35) add('error', 'conclLong', { n: units(t), t });
    if (!JA && t.length > 70) add('warn', 'conclLongEn', { n: t.length, t });
    // 縦組み（layout-tate）の結論は縦の列なので、高さではみ出す
    if (c.scrollWidth > c.clientWidth + 1 || c.scrollHeight > c.clientHeight + 1) add('error', 'conclOverflow', {});
  }

  // ---------------------------------------------------------------- 本文の場所
  if (body) {
    // 限りはテーマの寸法（M）から導く。既定では：結論の行があるときは上端 571px の手前（元キットの余裕を見た値 565px）、ないときは 680px。
    // 横の右は本文の右端（1232px）の外 1236px。縦組み（layout-tate）は、地 680px・右は見出しの罫（1166px）の手前 1162px・
    // 左は結論の列（右端 120px）の外 124px（結論がなければ本文の左 48px の外 44px）
    const noconcl = s.classList.contains('noconcl');
    const lim = (tate ? M.tate.floor : noconcl ? M.body.floor : M.concl.top - 6) - castBand;
    const limR = tate ? M.tate.rule - 4 : 1280 - M.body.right + 4, limL = tate ? (c ? M.tate.conclRight + 4 : M.tate.left - 4) : -Infinity;
    let maxB = 0, maxR = 0, minL = Infinity, elB = null, elR = null, elL = null;
    body.querySelectorAll('*').forEach((el) => {
      if (el.closest('svg') && el.tagName !== 'svg') return;
      if (el.closest('.katex') && !el.classList.contains('katex')) return;
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) return;
      // 祖先が切った後に見える部分だけ（読み上げ用の隠し方の中・切られて何も残らない箱は数えない。本文の箱より上の祖先は見ない）
      const { v } = seen(box(r), el, true, body);
      if (!v) return;
      if (v.b > maxB) { maxB = v.b; elB = el; }
      if (v.r > maxR) { maxR = v.r; elR = el; }
      if (v.l < minL) { minL = v.l; elL = el; }
    });
    // はみ出しの大きさは整数の px に丸めてから比べる（知らせと同じ丸め）：丸めて 0 px（1 px に満たない）なら知らせない。知らせる px は限り ± 丸めた量なので、
    // 「0 px はみ出す」は出ない（結論の行の上の余裕と同じ考え。下・右・左・縦組みの見出しの列と結論の列で同じ決まり）
    const overB = Math.round(maxB - lim), overR = Math.round(maxR - limR), overL = Math.round(limL - minL);
    // はみ出した箱がパーツ（m-*）かその中なら、知らせにパーツのタグと名前を入れる（compLayout と同じ形。backlog #196）
    const partOf = (el) => {
      for (let e = el; e && e !== body; e = e.parentElement) {
        if (/^m-/.test(e.localName)) {
          const same = [...s.querySelectorAll(e.localName)];
          const label = (e.getAttribute('aria-label') || '').trim();
          return { tag: e.localName, ...(same.length > 1 ? { index: same.indexOf(e) } : {}), ...(label ? { label: label.slice(0, 40) } : {}) };
        }
      }
      return null;
    };
    const withPart = (a, el) => { const p = partOf(el); return p ? { ...a, part: p } : a; };
    // 知らせの値：結論の行の上端（conclTop）・1 行の高さ（line）・右の限り（bodyRight の lim）は、既定と違うときだけ添える（既定のテーマの結果は前と同じ）
    if (overB >= 1) {
      bodyOver = true;
      const a = { px: lim + overB, lim, concl: !tate && !noconcl };
      if (a.concl && (M.concl.top !== DM.concl.top || castBand)) a.conclTop = M.concl.top - castBand;
      if (M.body.line !== DM.body.line) a.line = M.body.line;
      add('error', 'bodyBottom', withPart(a, elB));
    }
    if (overR >= 1) add('error', tate ? 'tateBodyHead' : 'bodyRight', withPart(tate ? { px: limR + overR, lim: limR } : limR !== 1280 - DM.body.right + 4 ? { px: limR + overR, lim: limR } : { px: limR + overR }, elR));
    if (overL >= 1) add('error', c ? 'bodyConclCol' : 'bodyLeft', withPart({ px: limL - overL, lim: limL }, elL));
    // 本文の箱そのものが、テーマの宣言（M.body の top・left・right）より広い（bodyAreaMoved、警告）：デッキの CSS（スライドごとの独自のクラスなど）で
    // 本文の表示領域を上や横へ広げた。上の bodyBottom は中身の下端を見るので、上端を上げた分は捕まえない。下へ伸ばした分は中身が来れば bodyBottom が捕まえる。
    // 横組みだけ（縦組みは本文の箱の位置が別：kit/layouts.css の layout-tate）。狭める・下げるのは知らせない。1 px 未満は丸めて見ない
    if (!tate) {
      const br = body.getBoundingClientRect();
      if (br.width && br.height) {
        const top = Math.round((br.top - sr.top) / k), left = Math.round((br.left - sr.left) / k), right = Math.round(1280 - (br.right - sr.left) / k);
        if (top < M.body.top || left < M.body.left || right < M.body.right) add('warn', 'bodyAreaMoved', { top, left, right, dTop: M.body.top, dLeft: M.body.left, dRight: M.body.right });
      }
    }
    // 文字の大きさ：本文 27px（20pt）以上，図・表 24px（18pt）以上。出典・ページ番号・図キャプションは除く
    if (!refRe.test(h2 ? h2.textContent : '')) {
      const tw = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        if (!n.textContent.trim()) continue;
        const e = n.parentElement;
        // ルビ（rt）の振り仮名は本文の半分の大きさが決まり（docs/reference.md「Japanese language arts」）
        if (e.closest('svg') || e.closest('.katex') || e.closest('[' + ANNOT + ']') || e.closest('.cite') || e.closest('.source') || e.closest('.pn') || e.closest('.figcap') || e.closest('rt')) continue;
        if (hiddenEl(e)) continue;   // 読み上げ用の隠し方の中の字（.sr-only の形の 1×1 の箱・clip-path: inset(50%) など）は見えない
        const f = parseFloat(getComputedStyle(e).fontSize);
        const lim2 = e.closest('table,.plot') ? 23.9 : 26.6;
        if (f < lim2) { add('error', 'smallText', { px: f, t: n.textContent.trim().slice(0, 12) }); break; }
      }
      // 本文の字数（bodyLong、R-fit の「100 字・英語 60 語」）：最後の段階で見えている本文の字。見出し・結論の行は本文の外なので入らない。
      // 数えないもの：SVG の字（図のラベル）・コードの塊（pre・.code）・出典・ページ番号・図のキャプション・ルビ・読み上げ用の隠し方の中。
      // 式（.katex）は中の字数でなく 1 つを日本語 2 字・英語 1 語と数える。日本語は全角 1・半角 0.5（titleLong と同じ）、英語は語数。
      // 警告だけ（エラーにしない）：入りきらない説明は台本へ、証明や細かい表は付録の章か本へ、の行き先を知らせる。
      // しきい値は目安の 2 倍（200 字・120 語）：見本と毎晩の評価の 710 枚では、日本語の 99% 点が 156〜166 字、最大は古典の本文を見せる枚の 181 字、
      // 英語の最大は 57 語。目安を大きく超えて文字で埋めた枚（1 枚 240 字以上）を捕まえ、本文そのものを見せる枚は捕まえない
      {
        const LONG_JA = 200, LONG_EN = 120, MATH_JA = 2, MATH_EN = 1;
        const tw2 = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        let t2, text = '';
        while ((t2 = tw2.nextNode())) {
          if (!t2.textContent.trim()) continue;
          const e = t2.parentElement;
          if (e.closest('svg') || e.closest('.katex') || e.closest('pre, .code') || e.closest('.cite') || e.closest('.source') || e.closest('.pn') || e.closest('.figcap') || e.closest('rt')) continue;
          if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden' || hiddenEl(e)) continue;
          text += t2.textContent + ' ';
        }
        const maths = [...body.querySelectorAll('.katex')].filter((m) => !m.parentElement.closest('.katex') && !m.closest('svg') && m.getClientRects().length).length;
        const flat = text.replace(/\s+/g, ' ').trim();
        if (JA) {
          const n = Math.round(units(flat.replace(/ /g, '')) + MATH_JA * maths);
          if (n > LONG_JA) add('warn', 'bodyLong', { n, lim: 100 });
        } else {
          const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter('en', { granularity: 'word' }) : null;
          const words = (seg ? [...seg.segment(flat)].filter((x) => x.isWordLike).length : (flat.match(/[\p{L}\p{N}]+/gu) || []).length) + MATH_EN * maths;
          if (words > LONG_EN) add('warn', 'bodyLong', { n: words, lim: 60, en: true });
        }
      }
      // 図中の文字（SVG）
      body.querySelectorAll('svg').forEach((g) => {
        const vb = g.viewBox && g.viewBox.baseVal;
        if (!vb || !vb.width) return;
        if (hiddenEl(g)) return;
        const sc = g.getBoundingClientRect().width / k / vb.width;
        const fs = [...g.querySelectorAll('text')].filter((t) => !t.closest('[' + ANNOT + ']')).map((t) => parseFloat(t.getAttribute('font-size') || getComputedStyle(t).fontSize) || 24);
        if (fs.length && Math.min(...fs) * sc < 23.9) add('error', 'smallSvgText', { px: (Math.min(...fs) * sc).toFixed(1) });
      });
    }
  }

  // ---------------------------------------------------------------- 顔の四角（拡張 cast の face。extensions/cast.md §2.4）
  // キャラクターのいる側の下の隅の、1 辺 H（M.cast.head に顔の大きさの倍を掛けたもの）の四角に、スライドの中身（見出し・本文・結論の行・表紙のロゴなど。ページ番号は除く）が入れば
  // castHeadBody（側ごとに 1 つ）。数えるのは見えるもの：字（Range の箱）・SVG の図形・画像などの置き換えの要素・背景か枠線の見える箱（本文の箱 .body と
  // スライドそのものは除く。空の場所は数えない）。祖先で切られた分は除き（seen）、重なりが縦横どちらも 1px を超えるときだけ
  if (castOn.includes('face')) {
    // 顔の大きさ（extensions/cast.md §2 size）：small（語なし）は cast.head、medium は 1.5 倍、large は 2 倍（kit/core/cast.mjs の CAST_SIZES、kit/cast.css の --cast-scale）
    const H = Math.round(M.cast.head * (castOn.includes('large') ? 2 : castOn.includes('medium') ? 1.5 : 1) * 100) / 100;
    const sides = ['left', 'right'].filter((x) => castOn.includes(x));
    const sq = { left: { l: 0, t: 720 - H, r: H, b: 720 }, right: { l: 1280 - H, t: 720 - H, r: 1280, b: 720 } };
    const hit = {};
    const test = (v, label) => {
      for (const side of sides) {
        const q = sq[side];
        if (!hit[side] && Math.min(v.r, q.r) - Math.max(v.l, q.l) > 1 && Math.min(v.b, q.b) - Math.max(v.t, q.t) > 1) hit[side] = label;
      }
    };
    const SVGNS = 'http://www.w3.org/2000/svg';
    const SHAPE = /^(rect|circle|ellipse|line|polyline|polygon|path|text|image|use)$/;
    const REPLACED = /^(img|canvas|video|iframe|object|embed|input|button|select|textarea)$/;
    const SKIP = 'script,style,template,.pn,.katex-mathml,defs,clipPath,mask,marker,pattern,symbol,linearGradient,radialGradient,filter';
    const alpha = (c) => { const m = /rgba?\(([^)]*)\)/.exec(c || ''); if (!m) return c && c !== 'transparent' ? 1 : 0; const p = m[1].split(/[\s,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
    const hidden = new Map();
    const gone = (el) => {
      if (!el || el === s) return false;
      if (hidden.has(el)) return hidden.get(el);
      const st = getComputedStyle(el);
      const g = st.display === 'none' || parseFloat(st.opacity) === 0 || gone(el.parentElement);
      hidden.set(el, g);
      return g;
    };
    const label = (el) => (el.getAttribute('alt') || el.getAttribute('aria-label') || '').trim().slice(0, 24) || '<' + el.localName + '>';
    for (const el of s.querySelectorAll('*')) {
      if (sides.every((x) => hit[x])) break;
      if (el.closest(SKIP) || gone(el)) continue;
      const st = getComputedStyle(el);
      if (st.visibility !== 'visible') continue;
      const own = (e2, lab) => { const r = e2.getBoundingClientRect(); if (!r.width && !r.height) return; const { v } = seen(box(r), e2, true, s); if (v) test(v, lab); };
      if (el.namespaceURI === SVGNS) {
        if (SHAPE.test(el.localName)) own(el, el.localName === 'text' ? (el.textContent || '').trim().slice(0, 24) || '<text>' : '<' + el.localName + '>');
        continue;
      }
      if (REPLACED.test(el.localName)) { own(el, label(el)); continue; }
      // 背景か枠線の見える箱（本文の箱とスライドの箱そのものは除く）
      if (el !== body) {
        const bw = ['Top', 'Right', 'Bottom', 'Left'].some((x) => parseFloat(st['border' + x + 'Width']) > 0 && st['border' + x + 'Style'] !== 'none' && alpha(st['border' + x + 'Color']) > 0);
        if (bw || alpha(st.backgroundColor) > 0 || (st.backgroundImage && st.backgroundImage !== 'none')) own(el, label(el));
      }
      // 字：この要素の直下の字（SVG の字は上の text で数える）
      for (const n of el.childNodes) {
        if (n.nodeType !== 3 || !n.textContent.trim()) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const r of rg.getClientRects()) {
          if (!r.width || !r.height) continue;
          const { v } = seen(box(r), el, false, s);
          if (v) test(v, n.textContent.trim().slice(0, 24));
        }
      }
    }
    for (const side of sides) if (hit[side]) add('error', 'castHeadBody', { side, head: H, t: hit[side] });
  }

  // ---------------------------------------------------------------- 切れる字・外に出る字（#52。警告）
  // 字の塊：HTML の文字のノード（の範囲）と SVG の <text>。見えないもの（display:none・visibility:hidden・opacity 0）、KaTeX の読み上げ用、
  // 読み上げだけの .sr-only（と、同じ形の隠し方：overflow の 1×1 の箱・clip-path: inset(50%)・clip: rect(0 0 0 0)。hiddenEl）、注目の演出の SVG、わざと切る印（CLIP）の中は数えない
  const TOL = 2;
  const sample = (t) => t.replace(/\s+/g, ' ').trim().slice(0, 24);
  const shown = (el) => {
    for (let a = el; a && a !== s; a = a.parentElement) {
      const st = getComputedStyle(a);
      if (st.display === 'none' || st.visibility === 'hidden' || st.visibility === 'collapse' || parseFloat(st.opacity) === 0) return false;
    }
    return true;
  };
  const skip = (el) => !!el.closest('.katex-mathml, .sr-only, svg.marks, script, style, [' + CLIP + ']');
  const pieces = [];
  {
    const tw = document.createTreeWalker(s, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) {
      if (!n.textContent.trim()) continue;
      const e = n.parentElement;
      if (!e || e.closest('svg') || skip(e) || !shown(e) || hiddenEl(e)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      const r = rg.getBoundingClientRect();
      if (!r.width && !r.height) continue;
      pieces.push({ el: e, svg: false, b: box(r), t: sample(n.textContent), n });
    }
    s.querySelectorAll('text').forEach((t) => {
      if (!t.closest('svg') || t.closest('.katex') || skip(t) || !t.textContent.trim() || !shown(t) || hiddenEl(t)) return;
      const r = t.getBoundingClientRect();
      if (!r.width && !r.height) return;
      pieces.push({ el: t, svg: true, b: box(r), t: sample(t.textContent) });
    });
  }
  // 箱が字を切るか（縦・横）。HTML の箱は内側（padding の箱）、SVG はその表示の枠（viewBox を写した場所）
  const over = (p, q, x, y) => Math.max(x ? q.l - p.l : 0, x ? p.r - q.r : 0, y ? q.t - p.t : 0, y ? p.b - q.b : 0);
  const found = { textClipped: null, svgTextOut: null, svgTextBox: null, outsideBody: null, partSvgOut: null, colOverflow: null, textOffSlide: null, textOverlap: null, cellWordBreak: null };
  const note = (code, a) => { const f = found[code]; if (f) f.n++; else found[code] = Object.assign({ n: 1 }, a); };
  const done = new Set();   // 上の 4 つ（textClipped・svgTextOut・svgTextBox・outsideBody）か、スライドの外（textOffSlide）で知らせた字。重なり（textOverlap）では見ない
  // 表紙・章の扉（.body のないスライド）の知らせには、置ける子要素を添える
  const kind = s.classList.contains('cover') ? 'cover' : s.classList.contains('sec') ? 'sec' : '';
  const frame = [h2, s.querySelector('h1'), c, s.querySelector(':scope > .pn')].filter(Boolean);
  for (const p of pieces) {
    // 1. 切れる：字から上へ（HTML の字はその字の要素から）、overflow が visible でない箱（見出し・結論の行・本文の箱は前からの検査が見る。
    //    1〜2px の箱は読み上げ用の隠し方）
    let cut = null;
    for (let a = p.svg ? p.el.parentElement : p.el; a && a !== s; a = a.parentElement) {
      if (a === h2 || a === c || a === body || a.tagName === 'H1' || a.closest('.katex')) continue;
      const st = getComputedStyle(a), isSvg = a.tagName.toLowerCase() === 'svg';
      const x = st.overflowX !== 'visible', y = st.overflowY !== 'visible';
      if (!x && !y) continue;
      const r = a.getBoundingClientRect();
      if (r.width <= 2 || r.height <= 2) continue;
      // HTML の箱は枠線の内側（clientLeft・clientTop と clientWidth・clientHeight：スクロールバーを除く）
      const q = isSvg ? box(r) : box({ left: r.left + a.clientLeft * k, top: r.top + a.clientTop * k, right: r.left + (a.clientLeft + a.clientWidth) * k, bottom: r.top + (a.clientTop + a.clientHeight) * k });
      const d = over(p.b, q, x, y);
      if (d > TOL) { cut = { svg: isSvg, px: Math.round(d) }; break; }
    }
    if (cut) {
      done.add(p);
      if (cut.svg) note('svgTextOut', { t: p.t, px: cut.px, edge: 'viewBox' });
      else note('textClipped', { t: p.t, px: cut.px });
      continue;
    }
    const inBody = !!(body && body.contains(p.el));
    // 2. SVG の字がスライドの外に出る（部品の SVG は overflow:visible なので、枠では切れずにスライドの端で切れる）
    //    本文が下にはみ出すスライド（bodyBottom のエラー）では、本文の中の字がスライドの外に出るのは同じ原因なので数えない（本文を減らせばどちらも消える）
    const d = over(p.b, { l: 0, t: 0, r: 1280, b: 720 }, true, true);
    if (d > TOL && inBody && bodyOver) continue;
    if (p.svg && d > TOL) { done.add(p); note('svgTextOut', { t: p.t, px: Math.round(d), edge: 'slide' }); continue; }
    // 3. 本文の外（見出し・結論の行・ページ番号のほか）に置いた字：スライドの外に出る・見出し・結論の行・ページ番号に重なる
    //    .body のないスライド（表紙・章の扉・自分で位置を決めた配置）には「本文の中に置く」は当たらないので、スライドの外に出る字は
    //    どの字も textOffSlide（#64）、重なりは下の textOverlap で見る
    if (!body && d > TOL) { done.add(p); note('textOffSlide', { t: p.t, px: Math.round(d), kind }); continue; }
    if (body && !inBody && !frame.some((f) => f.contains(p.el))) {
      if (d > TOL) { done.add(p); note('outsideBody', { t: p.t, px: Math.round(d), why: 'slide' }); continue; }
      const hit = frame.find((f) => { const q = box(f.getBoundingClientRect()); return Math.min(p.b.r, q.r) - Math.max(p.b.l, q.l) > TOL && Math.min(p.b.b, q.b) - Math.max(p.b.t, q.t) > TOL; });
      if (hit) { done.add(p); note('outsideBody', { t: p.t, why: hit === c ? 'concl' : hit.classList.contains('pn') ? 'pn' : 'title' }); continue; }
    }
    // 4. SVG の字が、それを囲む箱（同じ親か、svg までの祖先の <g> の子の <rect> で、字の中心を含むもののうち一番小さいもの）からはみ出す。
    //    祖先まで探すのは、字を拡大などのために入れ子の <g> に入れるパーツ（m-kpi の数字と単位）でも、カードの箱を見つけるため（handoff #137）
    //    パーツが箱の字の印（data-part="label" data-part-of="box"）を付けた字は、描いた図の形の点検（kit/core/geometry-check.mjs の geoLabelOutsideBox）が見る。
    //    ただし図の形の点検が測らない縦書きのスライドでは、ここで見る（d5 11/12：形の点検が見ない所で欠陥を消さない）
    if (p.svg && (tate || !p.el.closest('[data-part="label"][data-part-of="box"]'))) {
      const cx = (p.b.l + p.b.r) / 2, cy = (p.b.t + p.b.b) / 2;
      let best = null, area = Infinity;
      for (let g = p.el.parentElement; g; g = g.parentElement) {
        for (const r of g.children) {
          if (r.tagName.toLowerCase() !== 'rect' || !shown(r)) continue;
          const st = getComputedStyle(r);
          if (st.fill === 'none' && st.stroke === 'none') continue;
          const q = box(r.getBoundingClientRect()), ar = (q.r - q.l) * (q.b - q.t);
          if (cx >= q.l && cx <= q.r && cy >= q.t && cy <= q.b && ar > 0 && ar < area) { best = q; area = ar; }
        }
        if (g.tagName.toLowerCase() === 'svg') break;   // その svg の外（スライドの HTML）の箱は見ない
      }
      if (best) {
        const e = over(p.b, best, true, true);
        if (e > TOL) {
          // 字を描いたパーツ（名前に - のある一番近い要素。影の木の中ならその持ち主）：知らせの直し方をパーツに合わせる
          let part = null;
          for (let n = p.el; n && !part; n = n.parentElement || (n.getRootNode && n.getRootNode().host) || null) if (n.localName && n.localName.indexOf('-') > 0) part = n.localName;
          done.add(p); note('svgTextBox', { t: p.t, px: Math.round(e), ...(part ? { part } : {}) });
        }
      }
    }
  }

  // ---------------------------------------------------------------- 字の箱が重なる（#64。警告）
  // どのスライドでも（表紙・章の扉・縦組み・絶対位置の配置も）、HTML の字の箱どうし、SVG の字どうし、HTML の字とスライドの帯（飾り）が重なれば知らせる。
  // 字の箱：字の塊を、それを流し込む箱（display が inline・ruby などでない一番近い祖先。KaTeX の式は式全体）ごとにまとめ、
  // 行ごとの矩形（Range の getClientRects）を持つ。同じ箱の中の字は流し込みなので重ならない。親と子（一方が他方を含む）の組は見ない。
  // 前の知らせと重ねない：上で知らせた字（切れる・外に出る・本文の外）は数えない。本文の場所のエラー（bodyBottom など）のあるスライドでは、
  // 本文の字と本文の外の字（見出し・結論の行）の組を見ない（本文を減らせば両方消える）。
  // SVG は <text> ごとに、空白を除く字のインクの箱を持つ。複数行や離れた tspan の間の空所は字ではない。箱からはみ出すと知らせた字（svgTextBox）も数えない。
  // 同じ部品の SVG の字も比べる（#139：デッキの座標・辺の shift で直せる）。HTML の同じ部品内の配置は引き続き部品庫の試験が見る。
  // data-clip は pieces の時点で除き、data-overlap="ok"（<text> 自身か祖先の <g>）は SVG のこの検査だけで除く。線・点との重なりは見ない。
  const INLINE = /^(inline|contents|ruby|ruby-base|ruby-text|ruby-base-container|ruby-text-container)$/;
  const blockOf = (el) => {
    for (let e = el.closest('.katex') || el; e && e !== s; e = e.parentElement) if (!INLINE.test(getComputedStyle(e).display)) return e;
    return s;
  };
  const meet = (a, b) => Math.min(a.r, b.r) - Math.max(a.l, b.l) > TOL && Math.min(a.b, b.b) - Math.max(a.t, b.t) > TOL;
  const blocks = new Map(), mathSeen = new Set();
  let ink = null;   // SVG の字のインクを測る canvas（要るときに作る）
  for (const p of pieces) {
    if (done.has(p)) continue;
    if (p.svg) {
      if (p.el.closest('text[' + OVERLAP + '="ok"], g[' + OVERLAP + '="ok"]')) continue;
      const rs = [], tw = document.createTreeWalker(p.el, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        const e = n.parentElement;
        if (skip(e) || !shown(e) || hiddenEl(e)) continue;
        const st = getComputedStyle(e);
        if ((st.fill === 'none' || parseFloat(st.fillOpacity) === 0) && (st.stroke === 'none' || parseFloat(st.strokeOpacity) === 0)) continue;
        // 字の Range の矩形は字の送り幅 × フォントの高さ（ascent＋descent）で、インクより上下に広い（目盛りの数字と軸の名前のように
        // 近く並べた字が、インクは離れていても重なって見える）。回転・傾きのない字は、canvas の measureText で測ったインクの箱に縮める
        const m = e.getScreenCTM && e.getScreenCTM(), upright = !m || (Math.abs(m.b) < 1e-6 && Math.abs(m.c) < 1e-6);
        if (upright) { if (!ink) ink = document.createElement('canvas').getContext('2d'); ink.font = `${st.fontStyle} ${st.fontWeight} ${st.fontSize} ${st.fontFamily}`; }
        const rg = document.createRange();
        let i = 0;
        for (const ch of n.textContent) {
          if (!/\s/.test(ch)) {
            rg.setStart(n, i); rg.setEnd(n, i + ch.length);
            const g = upright ? ink.measureText(ch) : null, fh = g ? g.fontBoundingBoxAscent + g.fontBoundingBoxDescent : 0;
            for (let r of rg.getClientRects()) if (r.width > 0 && r.height > 0) {
              if (fh > 0) {
                const q = r.height / fh, base = r.top + g.fontBoundingBoxAscent * q;
                r = { left: r.left - g.actualBoundingBoxLeft * q, right: r.left + g.actualBoundingBoxRight * q, top: base - g.actualBoundingBoxAscent * q, bottom: base + g.actualBoundingBoxDescent * q };
                if (!(r.right > r.left && r.bottom > r.top)) continue;
              }
              const { v } = seen(box(r), e, false, s);
              if (v) rs.push(v);
            }
          }
          i += ch.length;
        }
      }
      blocks.set(p.el, { el: p.el, rs, t: p.t, inBody: !!(body && body.contains(p.el)), svg: true });
      continue;
    }
    const bl = blockOf(p.el);
    let g = blocks.get(bl);
    if (!g) {
      let comp = null;
      for (let e = bl; e && e !== s; e = e.parentElement) if (e.tagName.includes('-')) comp = e;
      blocks.set(bl, (g = { el: bl, rs: [], t: '', inBody: !!(body && body.contains(bl)), comp }));
    }
    g.t = g.t ? g.t : p.t;
    // KaTeX の式は字ごとの行の矩形を使わない（KaTeX の字の矩形は字体の高さで広く、vlist・strut は負の余白で上下に重ねるので、
    // 縦に並べた式どうしが重なって見える）。式の見た目の箱（.katex-html の .base を合わせた箱を、.katex-display か .katex の箱で切ったもの）を 1 つ使う
    const kx = p.el.closest('.katex');
    if (kx) {
      const F = p.el.closest('.katex-display') || kx;
      if (mathSeen.has(F)) continue;
      mathSeen.add(F);
      const fr = box(F.getBoundingClientRect());
      const html = F.querySelector('.katex-html');
      let u = null;
      if (html) for (const e of html.children) {
        const r = e.getBoundingClientRect();
        if (!r.width || !r.height) continue;
        const q = box(r);
        u = u ? { l: Math.min(u.l, q.l), t: Math.min(u.t, q.t), r: Math.max(u.r, q.r), b: Math.max(u.b, q.b) } : q;
      }
      if (!u && html) u = box(html.getBoundingClientRect());
      if (!u) u = fr;
      const q = { l: Math.max(u.l, fr.l), t: Math.max(u.t, fr.t), r: Math.min(u.r, fr.r), b: Math.min(u.b, fr.b) };
      if (q.r > q.l && q.b > q.t) g.rs.push(q);
      continue;
    }
    const rg = document.createRange(); rg.selectNodeContents(p.n);
    for (const r of rg.getClientRects()) if (r.width > 0 && r.height > 0) g.rs.push(box(r));
  }
  const bodyErr = out.some((f) => /^(bodyBottom|bodyRight|tateBodyHead|bodyConclCol|bodyLeft)$/.test(f.code));
  // 見出し・結論の行に字数・はみ出しの知らせがあれば、その字の重なりは重ねて知らせない（見出し・結論を短くすれば消える）
  const longT = out.some((f) => /^(titleLong|titleLongEn|tateTitle)$/.test(f.code)), longC = out.some((f) => /^(conclLong|conclLongEn|conclOverflow)$/.test(f.code));
  const G = [...blocks.values()].filter((g) => g.rs.length && !(longT && h2 && h2.contains(g.el)) && !(longC && c && c.contains(g.el)));
  // スライドの帯：スライドの ::before・::after で、字がなく、見える背景を持つ絶対位置の箱（kit/layouts.css の表紙の上の帯）
  const bands = [];
  for (const pe of ['::before', '::after']) {
    const st = getComputedStyle(s, pe);
    if (!st || st.content === 'none' || st.content === 'normal' || st.display === 'none' || st.visibility !== 'visible' || parseFloat(st.opacity) === 0) continue;
    if (!/^(absolute|fixed)$/.test(st.position) || st.content.replace(/^["']|["']$/g, '').trim()) continue;
    if (st.backgroundImage === 'none' && /^(transparent|rgba\(.*,\s*0\))$/.test(st.backgroundColor)) continue;
    const l = parseFloat(st.left), t = parseFloat(st.top), w = parseFloat(st.width), h = parseFloat(st.height);
    if ([l, t, w, h].every((x) => isFinite(x)) && w > 0 && h > 0) bands.push({ l, t, r: l + w, b: t + h });
  }
  for (const g of G) if (!g.svg && bands.some((q) => g.rs.some((r) => meet(r, q)))) note('textOverlap', { t: g.t, with: 'band', kind });
  for (let i = 0; i < G.length; i++) for (let j = i + 1; j < G.length; j++) {
    const A = G[i], B = G[j];
    if (!!A.svg !== !!B.svg) continue;
    // パーツが字の印（data-part="label"）を付けた SVG の字どうしは、描いた図の形の点検（kit/core/geometry-check.mjs の geoLabelOverlap）が見る（縦書きのスライドは測らないので、ここで見る）
    if (!tate && A.svg && A.el.closest('[data-part="label"]') && B.el.closest('[data-part="label"]')) continue;
    if (A.el.contains(B.el) || B.el.contains(A.el)) continue;
    if (bodyErr && A.inBody !== B.inBody) continue;
    if (!A.svg && A.comp && A.comp === B.comp) continue;
    // 同じ字を同じ場所に重ねて描いたもの（m-collect の行き先ごとの札の写しなど）は 1 つに読めるので見ない
    if (A.svg && A.el.textContent === B.el.textContent && A.rs.length === B.rs.length && A.rs.every((r, i) => { const q = B.rs[i]; return Math.abs(r.l - q.l) <= TOL && Math.abs(r.t - q.t) <= TOL && Math.abs(r.r - q.r) <= TOL && Math.abs(r.b - q.b) <= TOL; })) continue;
    if (A.rs.some((r) => B.rs.some((q) => meet(r, q)))) {
      let component = null;
      if (A.svg) for (let e = A.el; e && e !== s; e = e.parentElement) {
        if (e.localName.includes('-')) { component = e.localName; break; }
      }
      note('textOverlap', { t: A.t, u: B.t, with: 'text', kind, ...(A.svg ? { svg: true, component } : {}) });
    }
  }

  // ---------------------------------------------------------------- 表の短いセルの語が割れる（#65。警告）
  // セル（td・th）の字を 1 字ずつ Range の矩形で行に分け、2 行以上になるとき：
  //   日本語・中国語の字を含み、空白を除いて 6 字まで → 知らせる（短い区分の語は 1 行に収める）
  //   日本語の字のない語（Intl.Segmenter の語。英字・数字）の途中で行が変わる → 知らせる（ブラウザは英語の語を空白やハイフンでしか折らないので、
  //   途中で割れるのは overflow-wrap・word-break のせい）
  // 長い日本語のセルがふつうに折り返すのは知らせない。見えないセル・わざと切る印（CLIP）の中・KaTeX・ルビの振り仮名の字は数えない
  const CJK = /[\u3040-\u30ff\u3400-\u9fff\uf900-\ufaff\uff66-\uff9f]/;
  const SHORT = 6;
  const seg = typeof Intl !== 'undefined' && Intl.Segmenter ? new Intl.Segmenter(JA ? 'ja' : 'en', { granularity: 'word' }) : null;
  s.querySelectorAll('td, th').forEach((cell) => {
    if (skip(cell) || !shown(cell) || hiddenEl(cell)) return;
    const vert = /^vertical/.test(getComputedStyle(cell).writingMode);
    let full = '';
    const at = [];   // full の位置 → 行の番号（空白は null）
    let line = -1, cur = null;
    const tw = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    let n;
    while ((n = tw.nextNode())) {
      const e = n.parentElement;
      if (!e || e.closest('.katex, rt, svg') || skip(e)) continue;
      const tx = n.textContent;
      for (let i = 0; i < tx.length; i++) {
        const cp = tx.codePointAt(i), w = cp > 0xffff ? 2 : 1, ch = tx.slice(i, i + w);
        let li = null;
        if (!/\s/.test(ch)) {
          const rg = document.createRange(); rg.setStart(n, i); rg.setEnd(n, i + w);
          const r = rg.getBoundingClientRect();
          if (r.width || r.height) {
            const a0 = vert ? r.left : r.top, a1 = vert ? r.right : r.bottom;
            const same = cur && Math.min(a1, cur[1]) - Math.max(a0, cur[0]) > 0.5 * Math.min(a1 - a0, cur[1] - cur[0]);
            if (!same) { line++; cur = [a0, a1]; } else cur = [Math.min(cur[0], a0), Math.max(cur[1], a1)];
            li = line;
          }
        }
        for (let k2 = 0; k2 < w; k2++) at.push(li);
        full += ch;
        i += w - 1;
      }
    }
    if (line < 1) return;
    const tv = full.replace(/\s+/g, ' ').trim();
    let hit = CJK.test(tv) && [...tv.replace(/\s/g, '')].length <= SHORT;
    if (!hit) {
      const words = seg ? [...seg.segment(full)].filter((x) => x.isWordLike).map((x) => [x.index, x.segment]) : [...full.matchAll(/[\p{L}\p{N}]+/gu)].map((m) => [m.index, m[0]]);
      hit = words.some(([i0, w]) => {
        if (CJK.test(w)) return false;
        const ls = at.slice(i0, i0 + w.length).filter((x) => x !== null);
        return ls.length > 1 && ls[0] !== ls[ls.length - 1];
      });
    }
    if (!hit) return;
    let split = '', prev = null;
    for (let i = 0; i < full.length; i++) { if (at[i] !== null && prev !== null && at[i] !== prev) split += '/'; if (at[i] !== null) prev = at[i]; split += full[i]; }
    note('cellWordBreak', { t: sample(tv), lines: line + 1, split: sample(split.replace(/\s+/g, ' ')) });
  });
  // ---------------------------------------------------------------- パーツの箱から出る図（backlog #208。警告）
  // パーツの要素（m-*）の直下の <svg>（パーツのいちばん外側の図）が、要素の箱から TOL より外に出る。width・height のない <svg> は
  // 幅が親いっぱいになり、高さが viewBox の縦横比で決まるので、大きさを決めた要素からはみ出す（作業フォルダのパーツで起きた）。
  // 箱のない inline の要素（display:inline・contents）、見えない要素、わざと切る印（CLIP）の中は見ない。知らせはスライドの最初の 1 つと数
  s.querySelectorAll('*').forEach((e) => {
    if (!/^m-/.test(e.localName) || skip(e) || !shown(e) || hiddenEl(e)) return;
    const disp = getComputedStyle(e).display;
    if (disp === 'inline' || disp === 'contents' || disp === 'none') return;
    const er = e.getBoundingClientRect();
    if (!er.width && !er.height) return;
    const pb = box(er);
    let px = 0;
    for (const g of e.children) {
      if (g.localName !== 'svg' || !shown(g)) continue;
      const gr = g.getBoundingClientRect();
      if (!gr.width && !gr.height) continue;
      px = Math.max(px, over(box(gr), pb, true, true));
    }
    if (px <= TOL) return;
    const same = [...s.querySelectorAll(e.localName)], label = (e.getAttribute('aria-label') || '').trim();
    note('partSvgOut', { tag: e.localName, ...(same.length > 1 ? { index: same.indexOf(e) } : {}), ...(label ? { label: label.slice(0, 40) } : {}), px: Math.round(px) });
  });
  // ---------------------------------------------------------------- 横並び（.cols）の列からはみ出す中身（handoff Issue #40。警告）
  // .cols の子（列）ごとに、中の字（Range の行の矩形）・KaTeX の式の見た目の箱（.katex-html の .base を合わせた箱。式の箱 .katex-display では切らない）・
  // 画像と図（img・svg・video・canvas・table）の箱が、列の箱から列の並ぶ向き（ふつうは左右、縦組みの .cols は上下）に TOL より外に出る。
  // 列は min-width:0 なので、折り返せない式や語は列の幅を超えて隣の列の上に描かれる（textOverlap は式の箱を .katex-display で切って見るので見えない）。
  // 隣の列の箱に入れば into にその列の番号を添える。overflow が visible でない列（中で切れる：textClipped が見る）、見えない列、わざと切る印（CLIP）の中は見ない。
  // パーツ（m-*）の中はパーツの描き方（partSvgOut・compLayout）が見るので数えない。知らせはスライドの最初の 1 つと数
  s.querySelectorAll('.cols').forEach((cs) => {
    if (skip(cs) || !shown(cs) || hiddenEl(cs)) return;
    const cols = [...cs.children].filter((e) => !/^(script|style|template)$/i.test(e.localName) && shown(e) && !skip(e));
    if (cols.length < 2) return;
    const cbs = cols.map((e) => box(e.getBoundingClientRect()));
    // 列の並ぶ向き：2 列目が 1 列目の横にあれば左右、でなければ上下
    const horiz = cbs[1].l >= cbs[0].r - TOL || cbs[1].r <= cbs[0].l + TOL;
    const lo = horiz ? 'l' : 't', hi = horiz ? 'r' : 'b';
    const order = cbs.map((q, i) => i).sort((i, j) => cbs[i][lo] - cbs[j][lo]);
    order.forEach((ci, pos) => {
      const col = cols[ci], q = cbs[ci];
      if (!(q.r > q.l && q.b > q.t)) return;
      const st = getComputedStyle(col);
      if (st.overflowX !== 'visible' || st.overflowY !== 'visible') return;
      let worst = null;
      // own：el がその箱の要素そのものか（字の Range の箱なら false：字の要素の overflow も切る）
      const take = (b, t, el, own) => {
        const { v } = seen(b, el, own, col);
        if (!v) return;
        const d = Math.max(q[lo] - v[lo], v[hi] - q[hi]);
        if (d > TOL && (!worst || d > worst.d)) worst = { d, v, t };
      };
      const inPart = (el) => { for (let e = el; e && e !== col; e = e.parentElement) if (/^m-/.test(e.localName)) return true; return false; };
      const tw = document.createTreeWalker(col, NodeFilter.SHOW_TEXT);
      let n;
      while ((n = tw.nextNode())) {
        if (!n.textContent.trim()) continue;
        const e = n.parentElement;
        if (!e || e.closest('svg, .katex') || skip(e) || inPart(e) || !shown(e) || hiddenEl(e)) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const r of rg.getClientRects()) if (r.width > 0 && r.height > 0) take(box(r), sample(n.textContent), e, false);
      }
      col.querySelectorAll('.katex').forEach((kx) => {
        if (kx.parentElement.closest('.katex') || skip(kx) || inPart(kx) || !shown(kx) || hiddenEl(kx)) return;
        const html = kx.querySelector('.katex-html');
        if (!html) return;
        let u = null;
        for (const e of html.children) {
          const r = e.getBoundingClientRect();
          if (!r.width || !r.height) continue;
          const b = box(r);
          u = u ? { l: Math.min(u.l, b.l), t: Math.min(u.t, b.t), r: Math.max(u.r, b.r), b: Math.max(u.b, b.b) } : b;
        }
        // 知らせの字は書いた式（TeX）のほうが原稿で探しやすい。なければ見えている字
        const tex = kx.querySelector('annotation[encoding="application/x-tex"]');
        if (u) take(u, sample((tex ? tex.textContent : html.textContent).replace(/\u200b/g, '')), kx, true);
      });
      col.querySelectorAll('img, svg, video, canvas, table').forEach((e) => {
        if ((e.localName === 'svg' && e.parentElement.closest('svg')) || e.closest('.katex') || skip(e) || inPart(e) || !shown(e) || hiddenEl(e)) return;
        const r = e.getBoundingClientRect();
        if (r.width || r.height) take(box(r), e.localName === 'img' ? (e.getAttribute('alt') || '<img>').slice(0, 24) : '<' + e.localName + '>', e, true);
      });
      if (!worst) return;
      // 隣の列に入るか：はみ出した側の隣の列の箱に TOL より深く入る
      const side = worst.v[hi] - q[hi] >= q[lo] - worst.v[lo] ? 1 : -1, nb = order[pos + side];
      const into = nb !== undefined && (side > 0 ? worst.v[hi] - cbs[nb][lo] : cbs[nb][hi] - worst.v[lo]) > TOL ? pos + side + 1 : null;
      note('colOverflow', { t: worst.t, px: Math.round(worst.d), col: pos + 1, cols: cols.length, ...(into ? { into } : {}), ...(horiz ? {} : { v: true }) });
    });
  });
  for (const code of ['textClipped', 'svgTextOut', 'svgTextBox', 'outsideBody', 'partSvgOut', 'colOverflow', 'textOffSlide', 'textOverlap', 'cellWordBreak']) if (found[code]) add('warn', code, found[code]);

  // 章の扉（.sec）の題は h1。h2 だけで書いた扉を知らせる（#128。CSS は h2 も読めるようにしたが、書き方は h1 にそろえる）
  if (s.classList.contains('sec') && s.querySelector('h2') && !s.querySelector('h1')) add('warn', 'secHeading', { t: sample((s.querySelector('h2').textContent || '').replace(/\s+/g, ' ').trim()) });

  // 同じ重さの短い要点だけの本文はカード（m-cards）が見やすいことがある（backlog #189、R-purpose。情報だけ。直すかは作成者が決める）
  // 字だけ：本文の直下が 1 つの ul（li が 3〜4 つ）と、あっても短い導入の p 1 つだけ。入れ子の ul・ol、ol、パーツ（m-…）・svg・img・table・数式の別行は対象にしない。
  // 1 つ 30 字まで（日本語は字数の数え方 units：全角 1・半角 0.5、英語など日本語でないデッキは文字数）、長さは最長 ÷ 最短 が 2 以下（教材ごとに cap 個まで、そろい方のよいもの＝ratio の小さい順。呼ぶ側が絞る）。数式を含む項目・順を表す項目（まず・次に・そこで・最後に、first・next・then・finally で始まる、または → を含む）があれば見ない。表紙・章の扉・static・縦組みは見ない
  {
    const CH = { min: 3, max: 4, len: 30, ratio: 2, lead: 60, cap: 2 };   // cap：1 つの教材で知らせる数の上限（呼ぶ側が、長さのそろい方 ratio の小さい順に残す）
    const bchildren = body ? [...body.children] : [];
    const uls = bchildren.filter((e) => e.tagName === 'UL'), ps = bchildren.filter((e) => e.tagName === 'P');
    if (body && !tate && !['cover', 'sec', 'static'].some((x) => s.classList.contains(x)) && uls.length === 1 && ps.length <= 1 && bchildren.length === uls.length + ps.length
      && !body.querySelector('ol, table, svg, img, canvas, video, .katex-display, ul ul') && ![...body.querySelectorAll('*')].some((e) => e.tagName.includes('-'))) {
      const lis = [...uls[0].children];
      const len = (t) => (JA ? units(t) : [...t].length);
      const ts = lis.map((li) => vis(li).replace(/\s+/g, ' ').trim());
      const lead = ps.length ? vis(ps[0]).replace(/\s+/g, ' ').trim() : '';
      // 数式を含む項目（組まれた KaTeX の .katex、または組まれずに残った \( \) \[ \] と $…$）と、順を表す項目（まず・次に・そこで・最後に / first・next・then・finally で始まる、または → を含む）は、カードにしない
      const math = lis.some((li) => li.querySelector('.katex')) || ts.some((t) => /\\[(\[]|\$[^$]+\$/.test(t));
      const seq = ts.some((t) => /^[\s\p{P}\p{S}]*(まず|次に|そこで|最後に|(first|next|then|finally)\b)/iu.test(t) || t.includes('→'));
      if (!math && !seq && lis.length >= CH.min && lis.length <= CH.max && lis.every((li) => li.tagName === 'LI') && ts.every((t) => t) && len(lead) <= CH.lead) {
        const ls = ts.map(len), mx = Math.max.apply(null, ls), mn = Math.min.apply(null, ls);
        if (mx <= CH.len && mx / mn <= CH.ratio) add('info', 'cardsHint', { n: lis.length, max: mx, min: mn, ratio: Math.round(mx / mn * 1000) / 1000, cap: CH.cap });
      }
    }
  }

  // 字と地のコントラスト（見出しと本文。計算した色で。WCAG 4.5:1 より低ければ警告。#128）：地は字の要素から上へ、色のある最初の background-color
  // （背景の画像・グラデーションのある所、半透明の重ね、薄く見せている要素は測らない）。いちばん低いものを 1 つ知らせる
  {
    const cv = document.createElement('canvas'); cv.width = 1; cv.height = 1;
    const cx = cv.getContext('2d', { willReadFrequently: true });
    const rgbOf = (css) => { cx.clearRect(0, 0, 1, 1); cx.fillStyle = '#000'; cx.fillStyle = css; cx.fillRect(0, 0, 1, 1); const d = cx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
    const alphaOf = (css) => { const m = /rgba?\(([^)]*)\)/.exec(css); if (!m) return 1; const p = m[1].split(/[ ,/]+/).filter(Boolean); return p.length > 3 ? parseFloat(p[3]) : 1; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
    const ratioOf = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
    const own = (e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    let worst = null;
    for (const e of s.querySelectorAll('h1, h2, h3, .lead, .concl, .body p, .body li, .body td, .body th, .body dt, .body dd, .body span, .body div')) {
      if (!own(e) || e.closest('svg, .katex, [aria-hidden="true"]')) continue;
      let custom = false, faint = false, bg = null, skip = false, op = 1;
      for (let a = e; a; a = a.parentElement) {
        if (a.tagName.includes('-')) { custom = true; break; }
        const cs = getComputedStyle(a);
        op *= parseFloat(cs.opacity);
        if (cs.display === 'none' || cs.visibility === 'hidden') { skip = true; break; }
        if (cs.backgroundImage && cs.backgroundImage !== 'none') { skip = true; break; }
        if (!bg && cs.backgroundColor) { const al = alphaOf(cs.backgroundColor); if (al >= 0.99) bg = cs.backgroundColor; else if (al > 0.01) { skip = true; break; } }
      }
      if (custom || skip || op < 0.99) faint = true;
      if (faint) continue;
      const ccs = getComputedStyle(e).color;
      if (alphaOf(ccs) < 0.99) continue;
      const fg = rgbOf(ccs), back = rgbOf(bg || '#fff');
      const r = ratioOf(fg, back);
      if (r < 4.5 && (!worst || r < worst.r)) worst = { r, tag: e.tagName.toLowerCase(), t: sample((e.textContent || '').replace(/\s+/g, ' ').trim()) };
    }
    if (worst) add('warn', 'textContrast', { ratio: worst.r.toFixed(2), min: 4.5, tag: worst.tag, t: worst.t });
  }
  return out;
}

// テーマの寸法の宣言と描いた箱を比べる（themeMetricsDrift。docs/contract.md §12、backlog #76）。layoutScan と同じく文字列にしてページに入れるので、外の名前を使わない。
// M：解決した metrics（なければ既定）。見本のスライドは見えない（.slide は .active でなければ visibility:hidden）。足して測ってすぐ外す
// 比べ方：本文・結論の行・縦組みの列の位置は ±1px で等しい。body.floor は noconcl の本文の下端から .pn の上端の間、tate.floor は縦組みの本文の下端から 720 の間。
// 進み具合の帯の高さ（--bar-h）は 720 − body.floor 以下
export function metricsProbe(doc, M0) {
  const DM = { body: { left: 48, right: 48, top: 122, floor: 680, line: 46 }, concl: { top: 571, height: 72 }, tate: { rule: 1166, conclRight: 120, left: 48, floor: 680 }, cast: { head: 160, band: 112 } };
  const om = M0 || {};
  const M = { body: Object.assign({}, DM.body, om.body), concl: Object.assign({}, DM.concl, om.concl), tate: Object.assign({}, DM.tate, om.tate), cast: Object.assign({}, DM.cast, om.cast) };
  const stage = doc.getElementById('stage') || doc.body;
  const r2 = (x) => Math.round(x * 100) / 100;
  const mk = (cls, concl) => {
    const s = doc.createElement('section');
    s.className = cls;
    s.setAttribute('aria-hidden', 'true');
    s.setAttribute('data-metrics-probe', '');
    const h = doc.createElement('h2'); h.textContent = '1'; s.appendChild(h);
    s.appendChild(Object.assign(doc.createElement('div'), { className: 'body' }));
    if (concl) { const c = doc.createElement('div'); c.className = 'concl'; c.textContent = '1'; s.appendChild(c); }
    const pn = doc.createElement('div'); pn.className = 'pn'; pn.textContent = '1'; s.appendChild(pn);
    return s;
  };
  const S = [mk('slide', true), mk('slide noconcl', false), mk('slide layout-tate', true), mk('slide layout-tate noconcl', false)];
  S.forEach((s) => stage.appendChild(s));
  const measure = () => {
    const box = (s, sel) => {
      const sr = s.getBoundingClientRect(), k = sr.width / 1280 || 1, e = s.querySelector(sel);
      const r = e.getBoundingClientRect();
      return { l: (r.left - sr.left) / k, t: (r.top - sr.top) / k, r: (r.right - sr.left) / k, b: (r.bottom - sr.top) / k };
    };
    const [h, n, t, tn] = S;
    const b = box(h, '.body'), c = box(h, '.concl'), nb = box(n, '.body'), pn = box(n, '.pn'), th = box(t, 'h2'), tc = box(t, '.concl'), tb = box(t, '.body'), tnb = box(tn, '.body');
    const lh = parseFloat(getComputedStyle(h.querySelector('.body')).lineHeight);
    // 拡張 cast の寸法（kit/cast.css の変数。cast.css のない組み立てでは既定の値＝cast.css が入ったときの値）
    const cv = (name, d) => { const x = getComputedStyle(h).getPropertyValue(name).trim(); return /^-?[\d.]+px$/.test(x) ? parseFloat(x) : d; };
    const bar = doc.createElement('div');
    bar.style.cssText = 'position:fixed;left:0;top:0;width:1px;visibility:hidden;height:var(--bar-h,3px)';
    doc.body.appendChild(bar);
    const barH = bar.getBoundingClientRect().height;
    bar.remove();
    return {
      body: { left: r2(b.l), right: r2(1280 - b.r), top: r2(b.t), bottom: r2(b.b), line: isFinite(lh) ? r2(lh) : null, noconclBottom: r2(nb.b), pnTop: r2(pn.t) },
      concl: { top: r2(c.t), height: r2(c.b - c.t) },
      tate: { rule: r2(th.l), conclRight: r2(tc.r), left: r2(tnb.l), bottom: r2(Math.max(tb.b, tnb.b)) },
      cast: { head: r2(cv('--cast-head', DM.cast.head)), band: r2(cv('--cast-band', DM.cast.band)) },
      barH: r2(barH),
    };
  };
  let measured, theme;
  // 拡張 cast の場所（<html data-cast>）は、測る間だけ外す（テーマの箱を測る。場所をあけた箱は宣言の値から導く）
  const root = doc.documentElement, castAttr = root.getAttribute('data-cast');
  if (castAttr !== null) root.removeAttribute('data-cast');
  try {
    measured = measure();
    // デッキの CSS（#deck-base のほかの <style>・<link>）を外して、もう一度（テーマと体裁の CSS だけの箱）
    const off = [];
    for (const sh of [...doc.styleSheets]) { const nd = sh.ownerNode; if (nd && nd.id !== 'deck-base' && !sh.disabled) { sh.disabled = true; off.push(sh); } }
    try { theme = measure(); } finally { off.forEach((sh) => { sh.disabled = false; }); }
  } finally { S.forEach((s) => s.remove()); if (castAttr !== null) root.setAttribute('data-cast', castAttr); }
  const T = 1;
  const items = [];
  const cmp = (field, decl, get) => {
    const m = get(measured), th = get(theme);
    if (Math.abs(m - decl) > T) items.push({ field, declared: decl, measured: m, by: Math.abs(th - decl) > T ? 'theme' : 'deck' });
  };
  cmp('body.left', M.body.left, (x) => x.body.left);
  cmp('body.right', M.body.right, (x) => x.body.right);
  cmp('body.top', M.body.top, (x) => x.body.top);
  cmp('concl.top', M.concl.top, (x) => x.concl.top);
  cmp('concl.height', M.concl.height, (x) => x.concl.height);
  cmp('tate.rule', M.tate.rule, (x) => x.tate.rule);
  cmp('tate.conclRight', M.tate.conclRight, (x) => x.tate.conclRight);
  cmp('tate.left', M.tate.left, (x) => x.tate.left);
  cmp('cast.head', M.cast.head, (x) => x.cast.head);
  cmp('cast.band', M.cast.band, (x) => x.cast.band);
  // 範囲の項目：measured は [下, 上]
  const rng = (field, decl, get) => {
    const m = get(measured), th = get(theme);
    const out = (q) => decl < q[0] - T || decl > q[1] + T;
    if (out(m)) items.push({ field, declared: decl, measured: m, by: out(th) ? 'theme' : 'deck' });
  };
  rng('body.floor', M.body.floor, (x) => [x.body.noconclBottom, x.body.pnTop]);
  rng('tate.floor', M.tate.floor, (x) => [x.tate.bottom, 720]);
  // 進み具合の帯（舞台の下端に重なる）は、本文の地より下に収まる
  if (measured.barH > 720 - M.body.floor + T) items.push({ field: '--bar-h', declared: 720 - M.body.floor, measured: measured.barH, by: theme.barH > 720 - M.body.floor + T ? 'theme' : 'deck' });
  return { measured, theme, items };
}

// 寸法を測る前に、見本の字（見出しとページ番号の「1」。どの組み立てでも埋め込む字）の字体が同梱の字体で読み込まれていることを確かめる。
// 代わりの字体（機械の字体）では測らない：読み込めなければ ok: false と、読み込めなかった字体の名前（missing）を返し、呼び手は測らずに
// metricsFontLoad を知らせる。document.fonts.ready を待ってから、見出し（太字 43px）とページ番号（16px）の字体を document.fonts.load で読み、
// 同梱の字体（document.fonts の FontFace）がその字を受け持ち（load の結果が空でない）、document.fonts.check が true のときだけ ok。layoutScan と同じく文字列でページに入れる
export async function metricsFonts(doc, timeoutMs) {
  const F = doc.fonts;
  if (!F || typeof F.load !== 'function') return { ok: false, missing: ['document.fonts'] };
  const T = '1';
  const wait = (p) => Promise.race([p, new Promise((r) => setTimeout(() => r(undefined), timeoutMs || 10000))]);
  await wait(F.ready);
  const stage = doc.getElementById('stage') || doc.body;
  const s = doc.createElement('section');
  s.className = 'slide';
  s.setAttribute('aria-hidden', 'true');
  s.setAttribute('data-metrics-probe', '');
  const h = doc.createElement('h2'); h.textContent = T; s.appendChild(h);
  const pn = doc.createElement('div'); pn.className = 'pn'; pn.textContent = T; s.appendChild(pn);
  stage.appendChild(s);
  const want = [h, pn].map((e) => { const st = getComputedStyle(e); return { font: st.fontStyle + ' ' + st.fontWeight + ' ' + st.fontSize + ' ' + st.fontFamily, family: st.fontFamily }; });
  s.remove();
  const unq = (x) => x.trim().replace(/^["']|["']$/g, '');
  const bundled = new Set();
  F.forEach((f) => bundled.add(unq(f.family)));
  const missing = [];
  for (const w of want) {
    const fams = w.family.split(',').map(unq).filter(Boolean);
    const own = fams.find((x) => bundled.has(x));
    if (!own) { missing.push(fams[0] || w.family); continue; }
    let faces = null;
    try { faces = await wait(F.load(w.font, T)); } catch (e) { faces = null; }
    if (!faces || !faces.length || !F.check(w.font, T) || faces.some((f) => f.status !== 'loaded')) missing.push(own);
  }
  // ファイルに入っていない字体（fontNotEmbedded）：スライドの字の要素の font-family の最初の名前が、埋め込んだ字体（document.fonts）でも
  // 総称（sans-serif など）でもないもの。開く端末にあればその字体で出るので、端末によって見え方が変わる（#133）
  const GENERIC = /^(serif|sans-serif|monospace|cursive|fantasy|system-ui|ui-serif|ui-sans-serif|ui-monospace|ui-rounded|math|emoji|fangsong|inherit|initial|unset|-apple-system)$/i;
  const foreign = new Set();
  for (const e of doc.querySelectorAll('#stage .slide, #stage .slide *')) {
    if (e.closest('[data-metrics-probe]') || ![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
    const first = unq(String(getComputedStyle(e).fontFamily).split(',')[0] || '');
    if (first && !GENERIC.test(first) && !bundled.has(first)) foreign.add(first);
  }
  return { ok: !missing.length, missing: [...new Set(missing)], foreign: [...foreign].sort() };
}

// 編集アプリの仲立ち（app/frame-shim.js の文字列。「(function frameShim(cfg){…})」）に、この関数・寸法の比べ方（metricsProbe・metricsFonts）・残った数式の検出（findRawMath）と印の名前を渡す形にする。
// 戻り値も「(…)(cfg)」で呼べる 1 つの式（仲立ちの中では layoutScan・metricsProbe・metricsFonts・findRawMath・LAYOUT_CLIP・LAYOUT_ANNOT・LAYOUT_OVERLAP という名前で使える）
// 描いた図の形の点検（kit/core/geometry-check.mjs の geometryScan・geometrySteps・geometryTate）とその値（上の GEO_OPTS）も同じ名前で渡す
export function withLayoutScan(shimSrc) {
  // 仲立ちの文字列は注釈の行から始まるので、return の後ろで改行して括弧で囲む（return の直後の改行で式が切れないように）
  // findRawMath（kit/core/raw-math.mjs）：組まれずに残った数式（rawMath）。コマンド版（kit/check.mjs）と同じ関数を仲立ちにも渡す
  return `(function(layoutScan, LAYOUT_CLIP, LAYOUT_ANNOT, LAYOUT_OVERLAP, metricsProbe, metricsFonts, findRawMath, geometryScan, geometrySteps, geometryTate, GEO_OPTS){return (\n${String(shimSrc).trim()}\n);})(${layoutScan}, ${JSON.stringify(CLIP_ATTR)}, ${JSON.stringify(ANNOT_ATTR)}, ${JSON.stringify(OVERLAP_ATTR)}, ${metricsProbe}, ${metricsFonts}, ${findRawMath}, ${geometryScan}, ${geometrySteps}, ${geometryTate}, ${JSON.stringify(GEO_OPTS)})`;
}
