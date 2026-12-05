// test-all: part of test-app
// 開いたばかりの重ね（確かめの窓・「開く ▾」の一覧）のボタンを押す。押しても効かなかったら（プレビューに行ってしまった）もう一度押す
//   await clickUntil(page, '#dlg-discard', () => page.waitForSelector('#dlg[open] #dlg-discard', { state: 'detached', timeout: scaled(2500) }));
// 重ねはプレビューの iframe（sandbox で origin を持たない → 別のプロセス）の上に出る。macOS の CI では、重ねを出した直後（品質チェックの板を
// 閉じて枠の大きさが変わった直後など）に押すと、押したものが重ねのボタンではなく下の iframe に届き、ページには何も起きないことがある
// （4 回とも iframe の mousedown・mouseup・click が数えられ、ページには何も来なかった）。Playwright が押す前に確かめるのは
// ページの中の elementFromPoint だけで、ブラウザが押したものを渡す先は見ないので、確かめは通る。重ねの描画が落ち着けば次の押しは届く。
// effect：押した効果が出るのを待つ関数（出なければ投げる）。押す前から効果が出ていれば 1 回で済む
// 2 回以上押したときは、数えられるように標準出力に書く（"click-retry: <selector> needed N clicks"）
import { scaled } from './wait-scale.mjs';

export async function clickUntil(page, selector, effect, { tries = 5 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    // 前の押しが届いていて、効果が EFFECT_MS より遅れて出た（ほかの段と同時に走る CI で、窓が閉じたあとに押し直して 30 秒待った）：もう押さずに効果を待つ
    if (i > 0 && !(await page.isVisible(selector).catch(() => false))) {
      await effect();
      console.log(`click-retry: ${selector} took effect late (${i} click(s))`);
      return i - 1;
    }
    await page.click(selector);
    try {
      await effect();
      if (i > 0) console.log(`click-retry: ${selector} needed ${i + 1} clicks`);
      return i;
    } catch (e) { last = e; }
  }
  throw last;
}

const EFFECT_MS = scaled(2500);

// 確かめの窓のボタン（#dlg-*）：押した効果は「その窓が閉じる」（ボタンが開いている窓の中から消える。次の確かめが同じ窓で開いても、ボタンは作り直される）
export async function clickDlg(page, selector) {
  const h = await page.waitForSelector(selector);
  return clickUntil(page, selector, () => page.waitForFunction((b) => !b.isConnected || !b.closest('dialog[open]'), h, { timeout: EFFECT_MS }));
}

// 「開く ▾」「保存 ▾」「書き出す ▾」を開く：効果は一覧が見えること
export function clickMenuOpen(page, selector) {
  return clickUntil(page, selector, async () => {
    const id = await page.getAttribute(selector, 'aria-controls');
    await page.waitForSelector(`#${id}:not([hidden])`, { timeout: EFFECT_MS });
  });
}

// 一覧の項目：効果は一覧が閉じること（項目を選ぶと閉じる）
export async function clickMenuItem(page, selector) {
  const h = await page.waitForSelector(selector, { state: 'attached' });
  return clickUntil(page, selector, () => page.waitForFunction((b) => { const l = b.closest('.menu-list'); return !l || l.hidden; }, h, { timeout: EFFECT_MS }));
}

// 道具の列の一覧の中の項目を押す（ui-redesign：ファイル ▾・スライド ▾・プレビュー ▾ と入れ子の「書き出し ▸」）：
// その項目を含む一覧を外側から順に開いてから押す。効果は一覧が閉じること（窓を開く項目は、その後に窓を待つ）
export async function clickCommand(page, selector) {
  const chain = await page.evaluate((sel) => {
    const b = document.querySelector(sel);
    if (!b) throw new Error('no ' + sel);
    const out = [];
    for (let l = b.closest('[role=menu]'); l; l = l.parentElement && l.parentElement.closest('[role=menu]')) {
      const opener = document.querySelector(`[aria-controls="${l.id}"]`);
      if (opener) out.unshift('#' + opener.id);
    }
    return out;
  }, selector);
  if (!chain.length) return page.click(selector);
  for (const o of chain) {
    const id = await page.getAttribute(o, 'aria-controls');
    if (await page.isHidden('#' + id)) await clickMenuOpen(page, o);
  }
  return clickMenuItem(page, selector);
}

// 押すと別のものが見えるようになるボタン（貼り付けの窓の［次へ］・［変更］・段の見出し）：効果は shows が見えること。
// 窓が開いた直後・段を開き直した直後の押しが下のプレビューに届き、次の段が開かないまま、その中のボタンの click が 30 秒で切れた（macOS の CI。test-app-llm）
export function clickShows(page, selector, shows) {
  return clickUntil(page, selector, () => page.waitForSelector(shows, { state: 'visible', timeout: EFFECT_MS }));
}

// マウスを乗せると開く入れ子の一覧（「ファイル ▸ エクスポート ▸」、handoff #140）：乗せても開かなかったら、1 px ずらしてから乗せ直す。
// 一覧を開いた直後に動かしたマウスが、上の押しと同じように下のプレビューの iframe に届き、ページに pointerenter が来ないことがある
// （CI の macOS と Linux の両方で、乗せた後 30〜90 秒待っても開かなかった。手元では起きない）。効果：shows が見えること
export async function hoverShows(page, selector, shows, { tries = 5 } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    const b = await page.locator(selector).boundingBox();
    const x = b.x + b.width / 2, y = b.y + b.height / 2;
    if (i > 0) await page.mouse.move(x - 1, y);
    await page.mouse.move(x, y);
    try {
      await page.waitForSelector(shows, { state: 'visible', timeout: EFFECT_MS });
      if (i > 0) console.log(`click-retry: hover ${selector} needed ${i + 1} moves (under the mouse: ${await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? e.tagName + (e.id ? '#' + e.id : '') : 'none'; }, [x, y])})`);
      return i;
    } catch (e) { last = e; }
  }
  const under = await page.evaluate((s) => { const b = document.querySelector(s).getBoundingClientRect(); const e = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2); return e ? e.tagName + (e.id ? '#' + e.id : '') : 'none'; }, selector);
  last.message += ` (hoverShows: under the middle of ${selector}: ${under})`;
  throw last;
}
