// 画像を挿入…（スライド ▾。handoff #85）：対象のスライドの本文に画像を 1 つ足す窓
// 入れ方：「画像を選ぶ…」・窓への貼り付け・窓へのドロップ（編集パネルの HTML の欄へのドロップもこの窓をそのファイルで開く：server/editor-ui.js の imageDrop）。
// 置き方（自由な配置はしない）・代替テキスト（必須。飾りなら alt=""）・出すステップを選び、原稿に <img src="data:…"> を書く（kit/core/image-insert.mjs）。
// 作業フォルダでも 1 ファイルでも同じ data: で埋め込む（figs/ には書かない。どちらでも同じ原稿になり、そのまま Egatari ファイルに入る）。
// 背景（#226 の data-background）は、プレーヤーと仕様にまだないので選択肢に出さない。
// 画像の一部を隠す（handoff #141）：PNG・JPEG・WebP なら、プレビューの上のドラッグ（または「範囲を追加」と矢印キー）で範囲を選び、範囲ごとに
// 塗りつぶす（既定）・ぼかすを選ぶ。挿入のときに画素に焼き込み（kit/core/redact.mjs の bakeImage）、その画像だけを data: にする。元の画像は原稿に入らない。
// 範囲がなければ、読んだバイトから埋め込み情報（EXIF・XMP など。向きは残す）だけを外して入れる（kit/core/image-meta.mjs、handoff #152）。
// SVG は画素でないので隠せない（その旨だけ出す）。SVG もコメント・<metadata>・描いた道具（Inkscape・Illustrator）の書き込みを外して入れる（handoff #153）
// 書き込みはスライドの操作と同じ流れ（app/slides-panel.js の apply）：読んだときのままか確かめて書き、組み直し、「元に戻す」で戻る
//
//   createImageInsert(ctx)   ctx = {T, el, ask, toast, apply(fn), at()（対象のスライド | null）, pos()（プレビューの位置 {i, max}）, guard() → 断る理由 | null,
//                                   readDeck() → 原稿の文字列 | null}
//                            → {open(file?)}
import { READ_LIMITS, ReadOverError, readFileBounded } from './bounded-read.js';
import { IMAGE_TYPES, PLACEMENTS, imageType, dataUrl, sizeNotice, slideSteps, insertImage } from '../kit/core/image-insert.mjs';
import { REDACT_MODES, bakeImage } from '../kit/core/redact.mjs';
import { stripImageMetadata } from '../kit/core/image-meta.mjs';

const MiB = 1048576;
// 原稿の上限（READ_LIMITS.source）に base64（4/3 倍）が収まる大きさまで読む
const FILE_MAX = Math.floor(READ_LIMITS.source * 3 / 4);
const MAX_STEPS = 30;
const utf8Length = (s) => new TextEncoder().encode(s).length;
const mb = (n) => (Math.round((n / MiB) * 10) / 10).toFixed(1);
const RASTER = ['image/png', 'image/jpeg', 'image/webp'];
const MIN_DRAG = 4;      // これより小さいドラッグ（画面の px）は範囲にしない（クリック）
const KEY_STEP = 0.01;   // 矢印キー 1 回で動かす・大きさを変える量（画像の幅・高さに対する割合）
const clamp01 = (v) => Math.min(1, Math.max(0, v));

export function createImageInsert(ctx) {
  const { T, el } = ctx;

  async function open(file) {
    const why = await ctx.guard();
    if (why) { ctx.toast(why, true); return false; }
    const i = ctx.at();
    if (i === null) { ctx.toast(T.noSlide, true); return false; }
    let steps = { max: 0, isStatic: false, concl: false };
    try { const d = await ctx.readDeck(); if (d) steps = slideSteps(d, i); } catch { /* 数えられない：最初からと 1 だけ */ }
    // パーツのステップは原稿からは数えられない：プレビューがその枚にいれば、その数（結論の行を除く）も見る
    const p = ctx.pos();
    if (!steps.isStatic && p && p.i === i && Number.isFinite(p.max)) steps.max = Math.max(steps.max, p.max - (steps.concl ? 1 : 0));

    // rects：隠す範囲 [{mode, x, y, w, h}]（画像の幅・高さに対する割合）
    const S = { bytes: null, mime: null, url: null, rects: [] };
    // ---------------------------------------------------------------- ファイル
    const input = el('input', { type: 'file', id: 'img-file', accept: IMAGE_TYPES.join(','), hidden: '', 'aria-label': T.imgPick });
    const pick = el('button', { type: 'button', id: 'img-pick', text: T.imgPick, onclick: () => input.click() });
    const name = el('span', { id: 'img-name', cls: 'hint' });
    const preview = el('img', { id: 'img-preview', alt: '', hidden: '', draggable: 'false' });
    const boxes = el('div', { id: 'img-boxes', cls: 'img-boxes' });
    const stage = el('div', { id: 'img-stage', cls: 'img-stage', hidden: '' }, [preview, boxes]);
    const big = el('p', { id: 'img-big', cls: 'note warn', role: 'status', hidden: '' });
    const err = el('p', { id: 'img-err', cls: 'note bad', role: 'alert', hidden: '' });
    async function setFile(f) {
      err.hidden = true;
      let bytes;
      try { bytes = await readFileBounded(f, { max: FILE_MAX, what: f.name }); }
      catch (e) { err.textContent = e instanceof ReadOverError || (e && e.code === 'read-over') ? T.imgTooLarge(mb(f.size)) : String((e && e.message) || e); err.hidden = false; return; }
      const mime = imageType(bytes);
      if (!mime) { err.textContent = T.imgBadType; err.hidden = false; return; }
      // 埋め込み情報（EXIF の撮った場所・端末・日時、XMP など）を、書き出し直さずに外す（format §3.3、handoff #152）。向き（Orientation）だけは残す。
      // プレビューも隠す範囲の焼き込みも、外したバイトから。形が読めなければ（情報が残るかもしれないので）読めない画像として断る
      if (RASTER.includes(mime) || mime === 'image/svg+xml') {
        const clean = stripImageMetadata(bytes, mime);
        if (!clean) { err.textContent = T.imgBadType; err.hidden = false; return; }
        bytes = clean;
      }
      S.bytes = bytes; S.mime = mime; S.url = dataUrl(bytes, mime); S.rects = [];
      name.textContent = f.name || '';
      preview.src = S.url; preview.hidden = false; stage.hidden = false;
      const raster = RASTER.includes(mime);
      hide.hidden = !raster; svgNote.hidden = raster;
      stage.classList.toggle('can-hide', raster);
      drawRects();
      const n = sizeNotice(bytes.length);
      big.textContent = n ? T.imgBig(n) : ''; big.hidden = !n;
      sync();
    }
    input.addEventListener('change', () => { const f = input.files && input.files[0]; input.value = ''; if (f) setFile(f); });

    // ---------------------------------------------------------------- 画像の一部を隠す
    const keysNote = el('span', { id: 'img-area-keys', hidden: '', text: T.imgAreaKeys });
    const addBtn = el('button', { type: 'button', id: 'img-hide-add', text: T.imgHideAdd, onclick: () => { addRect({ mode: 'fill', x: 0.3, y: 0.4, w: 0.4, h: 0.2 }); focusBox(S.rects.length - 1); } });
    const list = el('ul', { id: 'img-hide-list', cls: 'img-hide-list' });
    const hide = el('fieldset', { id: 'img-hide', cls: 'img-hide', hidden: '' }, [el('legend', { text: T.imgHide }), el('p', { cls: 'hint', id: 'img-hide-hint', text: T.imgHideHint }), list, el('p', { cls: 'hint', id: 'img-hide-blur-note', text: T.imgHideBlurNote }), el('div', {}, [addBtn]), keysNote]);
    const svgNote = el('p', { id: 'img-svg-note', cls: 'hint', hidden: '', text: T.imgSvgNoHide });
    function addRect(r) { S.rects.push(r); drawRects(); }
    function removeRect(k) { S.rects.splice(k, 1); drawRects(); (S.rects.length ? boxes.children[Math.min(k, S.rects.length - 1)] : addBtn).focus(); }
    const focusBox = (k) => { const b = boxes.children[k]; if (b) b.focus(); };
    function placeBox(b, r) { Object.assign(b.style, { left: r.x * 100 + '%', top: r.y * 100 + '%', width: r.w * 100 + '%', height: r.h * 100 + '%' }); }
    // プレビューの上の枠と、一覧の行を作り直す（範囲の番号は並びの順）
    function drawRects() {
      boxes.replaceChildren(...S.rects.map((r, k) => {
        const b = el('div', { cls: 'img-box', tabindex: '0', role: 'group', 'data-mode': r.mode, 'aria-label': T.imgAreaOf(k + 1, T.imgModes[r.mode]), 'aria-describedby': 'img-area-keys' }, [el('span', { text: String(k + 1) })]);
        placeBox(b, r);
        b.addEventListener('keydown', (e) => onBoxKey(e, k));
        return b;
      }));
      list.replaceChildren(...S.rects.map((r, k) => {
        const sel = el('select', { id: 'img-area-mode-' + (k + 1), 'aria-label': T.imgArea(k + 1) }, REDACT_MODES.map((m) => el('option', { value: m, text: T.imgModes[m], ...(m === r.mode ? { selected: '' } : {}) })));
        sel.addEventListener('change', () => { r.mode = sel.value; const b = boxes.children[k]; if (b) { b.setAttribute('data-mode', r.mode); b.setAttribute('aria-label', T.imgAreaOf(k + 1, T.imgModes[r.mode])); } });
        return el('li', {}, [el('label', { for: sel.id, text: T.imgArea(k + 1) }), sel,
          el('button', { type: 'button', cls: 'img-area-remove', text: T.imgAreaRemove, 'aria-label': T.imgAreaRemoveOf(k + 1), onclick: () => removeRect(k) })]);
      }));
      list.hidden = !S.rects.length;
    }
    function onBoxKey(e, k) {
      const r = S.rects[k];
      if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); removeRect(k); return; }
      const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
      if (!d) return;
      e.preventDefault();
      const [dx, dy] = d.map((v) => v * KEY_STEP);
      if (e.shiftKey) { r.w = Math.max(KEY_STEP, Math.min(1 - r.x, r.w + dx)); r.h = Math.max(KEY_STEP, Math.min(1 - r.y, r.h + dy)); }
      else { r.x = clamp01(Math.min(1 - r.w, r.x + dx)); r.y = clamp01(Math.min(1 - r.h, r.y + dy)); }
      placeBox(boxes.children[k], r);
    }
    // プレビューの上のドラッグで範囲を足す（枠の上で押したときは、その枠を選ぶだけ）
    let drag = null;
    stage.addEventListener('pointerdown', (e) => {
      if (!RASTER.includes(S.mime) || e.button !== 0 || e.target.closest('.img-box')) return;
      e.preventDefault();
      const R = preview.getBoundingClientRect();
      if (!R.width || !R.height) return;
      const at = (ev) => [clamp01((ev.clientX - R.left) / R.width), clamp01((ev.clientY - R.top) / R.height)];
      const [x0, y0] = at(e);
      const ghost = el('div', { cls: 'img-box drawing', 'data-mode': 'fill' });
      boxes.append(ghost);
      drag = { id: e.pointerId, R, at, x0, y0, ghost, r: { mode: 'fill', x: x0, y: y0, w: 0, h: 0 } };
      try { stage.setPointerCapture(e.pointerId); } catch { /* 捕まえられなくても動く */ }
    });
    stage.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const [x1, y1] = drag.at(e);
      Object.assign(drag.r, { x: Math.min(drag.x0, x1), y: Math.min(drag.y0, y1), w: Math.abs(x1 - drag.x0), h: Math.abs(y1 - drag.y0) });
      placeBox(drag.ghost, drag.r);
    });
    const endDrag = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const g = drag; drag = null;
      g.ghost.remove();
      if (e.type === 'pointerup' && g.r.w * g.R.width >= MIN_DRAG && g.r.h * g.R.height >= MIN_DRAG) { addRect(g.r); focusBox(S.rects.length - 1); }
    };
    stage.addEventListener('pointerup', endDrag);
    stage.addEventListener('pointercancel', endDrag);

    // ---------------------------------------------------------------- 置き方
    const radio = (k) => el('label', {}, [el('input', { type: 'radio', name: 'img-place', value: k, id: 'img-place-' + k, ...(k === 'half' ? { checked: '' } : {}) }), el('span', { text: T.imgPlaces[k] })]);
    const place = el('fieldset', { id: 'img-place', cls: 'paste-kind img-place' }, [el('legend', { text: T.imgPlace }), ...PLACEMENTS.map(radio)]);

    // ---------------------------------------------------------------- 代替テキスト
    const alt = el('input', { type: 'text', id: 'img-alt', autocomplete: 'off', 'aria-required': 'true' });
    const deco = el('input', { type: 'checkbox', id: 'img-deco' });
    alt.addEventListener('input', () => sync());
    deco.addEventListener('change', () => { alt.disabled = deco.checked; sync(); });

    // ---------------------------------------------------------------- ステップ
    const step = el('select', { id: 'img-step' }, [el('option', { value: '0', text: T.imgStepStart }),
      ...(steps.isStatic ? [] : Array.from({ length: Math.min(MAX_STEPS, steps.max + 1) }, (_, k) => el('option', { value: String(k + 1), text: T.imgStepN(k + 1) })))]);
    if (steps.isStatic) step.disabled = true;

    // ---------------------------------------------------------------- 押せるか
    const goNote = el('span', { id: 'img-go-note', cls: 'hint paste-go-note', role: 'status' });
    const missing = () => (!S.url ? T.imgWhyFile : !deco.checked && !alt.value.trim() ? T.imgWhyAlt : '');
    function sync() {
      const b = document.getElementById('dlg-insert');
      if (!b || !wrap.isConnected) return;
      const m = missing();
      b.disabled = !!m;
      goNote.textContent = m; goNote.hidden = !m;
      if (b.previousSibling !== goNote) b.before(goNote);
      b.setAttribute('aria-describedby', 'img-go-note');
    }

    const wrap = el('div', { id: 'img-dialog', cls: 'img-dialog' }, [
      el('div', { cls: 'row img-file-row' }, [pick, name, input]), stage, big, err, hide, svgNote,
      place,
      el('label', { for: 'img-alt', id: 'img-alt-label', text: T.imgAlt }), alt,
      el('label', { cls: 'confirm', id: 'img-deco-label' }, [deco, el('span', { text: T.imgDeco })]),
      el('div', { cls: 'img-step-row' }, [el('label', { for: 'img-step', text: T.imgStep }), step]),
    ]);
    const asked = ctx.ask({ title: T.imgTitle, body: [wrap], buttons: [{ id: 'cancel', label: T.cancel }, { id: 'insert', label: T.imgGo, pri: true }],
      validate: (id) => id !== 'insert' || !missing() });
    // 窓（#dlg）への貼り付けとドロップ：画像のファイルだけを受ける（字の貼り付けはそのまま欄へ）
    const dlg = wrap.closest('dialog');
    const fileOf = (list) => [...(list || [])].find((f) => f && (IMAGE_TYPES.includes(f.type) || /^image\//.test(f.type || '') || /\.(png|jpe?g|webp|svg)$/i.test(f.name || '')));
    const onPaste = (e) => {
      if (!wrap.isConnected) return;
      const items = e.clipboardData ? [...e.clipboardData.items || []].filter((x) => x.kind === 'file').map((x) => x.getAsFile()) : [];
      const f = fileOf(items.length ? items : e.clipboardData && e.clipboardData.files);
      if (f) { e.preventDefault(); setFile(f); }
    };
    const onOver = (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; } };
    const onDrop = (e) => { const f = e.dataTransfer && fileOf(e.dataTransfer.files); if (f || (e.dataTransfer && e.dataTransfer.files.length)) e.preventDefault(); if (f) setFile(f); else if (e.dataTransfer && e.dataTransfer.files.length) { err.textContent = T.imgBadType; err.hidden = false; } };
    if (dlg) { dlg.addEventListener('paste', onPaste); dlg.addEventListener('dragover', onOver); dlg.addEventListener('drop', onDrop); }
    sync();
    if (file) setFile(file); else pick.focus();
    let v;
    try { v = await asked; } finally { if (dlg) { dlg.removeEventListener('paste', onPaste); dlg.removeEventListener('dragover', onOver); dlg.removeEventListener('drop', onDrop); } }
    if (v !== 'insert' || !S.url) return false;
    // 隠す範囲があれば、画素に焼き込んだ画像だけを入れる（元の画像のバイトは原稿に書かない）
    let bytes = S.bytes, src = S.url;
    if (S.rects.length && RASTER.includes(S.mime)) {
      try { const b = await bakeImage(S.bytes, S.mime, S.rects, { fractions: true }); bytes = b.bytes; src = dataUrl(b.bytes, b.mime); }
      catch (e) { ctx.toast(T.imgHideFailed + ' (' + String((e && e.message) || e) + ')', true); return false; }
    }
    const opts = { src, alt: deco.checked ? '' : alt.value, placement: (place.querySelector('input:checked') || {}).value || 'half', step: Number(step.value) || 0 };
    return ctx.apply(async (b, slides) => {
      if (!slides[i]) return null;
      const deck = insertImage(b.deck, i, opts);
      if (utf8Length(deck) > READ_LIMITS.source) { ctx.toast(T.imgTooLarge(mb(bytes.length)), true); return null; }
      return { deck, narr: b.narr, man: b.man, at: i, undoAt: i, label: T.imgUndo, done: T.imgDone };
    });
  }
  return { open };
}
