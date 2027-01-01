// 試験の見張り：ページが応えなくなったとき、どこで止まったかを出して落とす（test-app-file-info・test-audio）
// 見張り：場面が ms を過ぎても終わらなければ、ページの JavaScript を CDP で止めて、そのときの呼び出しの並びを出し、すぐ落とす。
// lic-only-bare で Esc を押したところでページが応えなくなり、900 秒の打ち切りまで止まったことが Linux の CI で 3 回（45886650827・45908107887・45915635439）。
// Playwright の keyboard.press と page.evaluate には時間切れがないので、時間切れは外から見る
// cdp は場面の始めに開いて Debugger を有効にしておく（ページが止まってから開く・有効にするのでは届かない。手元で確かめた）
export function watchdog(cdp, page, what, ms, { consoleTail = () => [], lastStep = () => '', state } = {}) {
  const timer = setTimeout(async () => {
    // ブラウザごと応えないときは CDP も返らない。調べるのは 60 秒までにして、必ず落とす
    setTimeout(() => { console.log('       (gave up after 60 s: the browser does not answer) last step: ' + (lastStep() || '(none)')); process.exit(1); }, 60000);
    console.log(`  FAIL ${what}: still running after ${ms / 1000} s; the page's JavaScript at that moment:`);
    try {
      const paused = new Promise((resolve) => cdp.once('Debugger.paused', resolve));
      await cdp.send('Debugger.pause');
      const ev = await Promise.race([paused, new Promise((r) => setTimeout(() => r(null), 10000))]);
      if (!ev) console.log('       (no JavaScript ran within 10 s: the page is not stuck in a script)');
      else {
        for (const f of ev.callFrames.slice(0, 15)) {
          const { scriptId, lineNumber, columnNumber } = f.location;
          let line = '';
          try { const src = (await cdp.send('Debugger.getScriptSource', { scriptId })).scriptSource.split('\n')[lineNumber] || ''; line = src.slice(Math.max(0, columnNumber - 80), columnNumber + 80); } catch { /* 読めない */ }
          console.log(`       at ${f.functionName || '(anonymous)'} ${(f.url || '').split('/').pop()}:${lineNumber + 1}:${columnNumber + 1}  ${line.replace(/\s+/g, ' ')}`);
        }
      }
    } catch (e) { console.log('       (CDP failed: ' + e.message + ')'); }
    console.log('       last step: ' + (lastStep() || '(none)'));
    // 止めた JavaScript を戻して、本体の様子（CDP から直接。Playwright の evaluate は止まることがある）と、どの frame が応えるかを見る
    try {
      await cdp.send('Debugger.resume').catch(() => {});
      const r = await Promise.race([cdp.send('Runtime.evaluate', { returnByValue: true, expression: state }),
        new Promise((r) => setTimeout(() => r(null), 5000))]);
      console.log('       page (CDP): ' + (r ? JSON.stringify(r.result.value) : 'no answer in 5 s'));
    } catch (e) { console.log('       (page state failed: ' + e.message + ')'); }
    for (const f of page.frames()) {
      const t0 = Date.now();
      const a = await Promise.race([f.evaluate(() => 1).then(() => 'answers', (e) => 'error: ' + e.message.split('\n')[0]), new Promise((r) => setTimeout(() => r('no answer in 5 s'), 5000))]);
      console.log(`       frame ${f === page.mainFrame() ? '(main)' : (f.name() || '') + ' ' + f.url().slice(0, 80)}: ${a} (${Date.now() - t0} ms)`);
    }
    console.log('       console:\n         ' + (consoleTail().join('\n         ') || '(none)'));
    process.exit(1);
  }, ms);
  return () => clearTimeout(timer);
}
