// すべてのテストを順に走らせ、一覧で結果を出す（npm test）
//   node tools/test-all.mjs [--only 名前,名前] [--platform] [--skip-os-independent] [--all-parts] [--full] [--shard K/N] [--jobs N] [--verbose] [--list] [--help]
//   --help：使い方を出して終わる
//   --list：走らせる段の名前と引数を出して終わる（一時フォルダは <tmp>）
// 1. examples/minimal・examples/tmlr2026-calibration・examples/pitch-fictional（部品庫のビジネス向けの部品と business テーマ）を組む（部品の見本は test-components が組む）
// 2. 単体の検査：tools/test-*.mjs のうち、先頭の 40 行に「// test-all: unit」の行があるもの（名前の順。引数なし。ブラウザのいらないもの）・i18n pairs（組が古くなっていないかの知らせ。知らせだけで失敗にしない）・components（部品庫の写しと固定）・themes-lock（同梱のテーマの版の固定）・catalog・katex ranges・part thumbs（作ったファイルの --check）・theme thumbs（新規作成 ③ のテーマの見本の絵。テーマが変わったら知らせるだけ）・changelog（断片の書き方）・check（3 つとも、エラー 0）・smoke・test-components・test-tools・test-controls・test-preview（先のステップを薄く見せる・部品の ctx・? のファイルの版）・test-message-sources（postMessage の送り手）・test-touch（タッチ画面の操作の帯。WebKit があれば WebKit でも）・test-bar-hint（開いたときの帯・出し方の 1 行・取っ手）・test-page-number（帯のスライドの番号。押すとスライド一覧）・test-line-break（日本語の行頭禁則）・test-autoplay・test-blackout（暗転）・test-links（スライドへのリンク）・test-dev-server・test-edit-modes（発表の道具と編集モード）・test-comment-shots（コメントの画像）・test-ink-comments（マーカー）・test-sheet（コンタクトシート）・test-security（守り）・test-a11y・test-mount-hidden（隠れた iframe で起動して後で出す）・test-forward-compat（知らない項目・塊・class・data- 属性を足したファイルが同じに再生される。§7.1）・test-sync-fallback（cue の数が合わない・sync が none のときの決まった時刻。§5.3）・test-parts-host（部品庫 2.0 の受け口）・test-particles-zero（m-particles を 0 × 0・幅 0・30 px にしても固まらない）・test-pack-catalogue（指示が出すパーツが新しい教材のカタログ 2 で組めて動く）・test-step-reset（手で変えた部品の状態を段階に入るたびに戻す）・test-capture（画面を撮る道具）・test-portable（持ち運べる 1 ファイル）・test-tier-a（段 A の編集）・test-attachments（添付）・test-ref-voice（参照音声を教材に入れない）・test-app（編集アプリ）・test-app-audio（編集アプリのプレビューの音声）・test-app-theme-thumbs（新規作成 ③ のテーマの見本の絵）・test-pronounce（台本の欄の読み方のボタン）・test-app-theme-workshop（新規作成 ③ のテーマを作る画面）・test-app-earlier（旧形式のファイル）・test-app-player-change（保存でプレーヤーが変わる知らせ）・test-app-exported-marker（手で書き換えた書き出しの印）・test-app-save-rebuild（組み直す保存の確かめとわけ）・test-app-mp4（動画（MP4）にする…の窓）・test-app-part-request（こんなパーツが欲しい…の窓と中継）・test-app-copyshot（品質チェックのスライドの画像と確認の依頼のコピー）・test-app-drafts（保存していない変更をブラウザに残して復元する）・test-app-notes-kept（コメントをブラウザに残して戻す）・test-app-shortcut-save（⌘S で保存）・test-app-look-change（保存で見え方が変わるスライド）・test-input-focus（キーがスライドに届くこと）・test-presenter-exit（発表者ビューから抜けること）・test-embed（埋め込みの命令と知らせ。Player P8）・test-presenter-next（発表者ビューの「次のスライド」と、先のステップを薄く見せる「今の画面」）・test-presenter-overview（発表者ビューだけのスライド一覧と番号＋Enter。本体だけが飛び、戻るで帰る）・test-presenter-screen（発表者ビューと 2 つ目の画面）
// 3. npm run new の雛形（ja・en）を作って組み、check でエラー 0。npm の包み（test-npm-pack）
// どれか 1 つでも失敗すれば終了コード 1。各テストの出力は失敗したものだけ全部見せる
// tools/test-*.mjs はどれも、単体の印（test-all: unit）があるか、下の段の引数に出てくるか、「// test-all: part of <段>」（ほかの試験が読み込む）の
// どれかでなければならない（どれでもなければ、走らせずに終了コード 1。新しい試験を忘れないように）
// 同時に走らせる（backlog #156）：--jobs N（既定は CPU の数 − 1、上限 JOBS_MAX）。--jobs 1 は今までどおり表の順に 1 つずつ。
//   N > 1 では、長い段から先に（下の HINT_S）N 本まで同時に走らせ、出力は段が終わったときにまとめて出す（CI でも混ざらない）。
//   先頭の 40 行に「// test-all: serial」の行がある試験（時間に敏感なもの：音声・録音・自動再生・部品の時計・帯や知らせが消える時計を待つもの・時間の上限を確かめるもの）は、
//   ほかの段がすべて終わったあと、何も同時に走らせずに表の順に 1 つずつ走らせる。
//   同じものを書き換える段（examples/*/out・同じ作業フォルダ）は、下の after（先に終わっている段）と lock（重ならない組）で並びを決める
//   メモリの少ない機械（MEM_HEAVY_GIB 未満。GitHub の macOS の runner は 7 GB）では、メモリを多く使う段（HEAVY）どうしを重ねない（TEST_HEAVY_ALONE=1/0 で変えられる）
// --platform：OS に左右されるところだけを走らせる（CI の macOS の既定。.github/workflows/test.yml）：ブラウザの試験でない段（組み立て・品質チェック・
//   作ったファイルの --check・単体の検査）と、先頭の 40 行に「// test-all: platform」の行がある試験（パス・file:// の URL・字体と字の組み方・
//   WebKit・npm の包み）。ほかの試験はブラウザの中の振る舞いを見るので、Linux と Windows の全部の試験で足りる
// --skip-os-independent：先頭の 40 行に「// test-all: os-independent」の行がある試験（ファイルの中身や作ったものだけを確かめ、OS で結果が変わらない重い段）を外す。
//   CI の macOS で、タグ（v*）の push でない実行が付ける（.github/workflows/test.yml）。Linux と Windows は毎回走らせ、macOS ではタグの実行だけで走らせる
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const args = process.argv.slice(2);
// 同時に走らせる段の数。ブラウザの試験は 1 本で Chromium の process をいくつも使うので、CPU が多くても JOBS_MAX まで
const JOBS_MAX = 6;
// これより少ないメモリ（GiB）の機械では、メモリを多く使う段どうしを重ねない（下の HEAVY）
const MEM_HEAVY_GIB = 12;
if (args.includes('--help') || args.includes('-h')) {
  console.log(`usage: node tools/test-all.mjs [--only name,name] [--platform] [--skip-os-independent] [--all-parts] [--full] [--shard K/N] [--jobs N] [--verbose] [--list]
  --only name,name  run only these steps (and the builds they need); "test-components" and "test-app" select all their shards
  --platform        run only the platform-sensitive steps: every step that is not a browser test (builds, checks,
                    generated-file checks, unit tests) and the tests marked "// test-all: platform" (paths, fonts, WebKit, npm pack)
  --skip-os-independent
                    leave out the tests marked "// test-all: os-independent": heavy steps whose result depends only on file
                    contents and generated output, not on the OS (CI's macOS job sets it except for a v* tag push;
                    Linux and Windows run them every time)
  --shard K/N       split the selected steps into N groups of about equal estimated time (HINT_S, longest first)
                    and run group K and the steps it waits for (CI splits the Linux job this way)
  --jobs N          run up to N steps at once, longest first (default: CPUs - 1, at most ${JOBS_MAX}); steps marked
                    "// test-all: serial" run last, one at a time. --jobs 1 runs the steps in table order
  --full            on macOS in GitHub Actions, run every step on a push too (without it a push that is not a tag runs the --platform set)
  --all-parts       run every part's demo (test-components in 2 shards, test-step-reset, test-pack-catalogue's demos);
                    without it only the representative parts run, except on Linux in a tag run (GITHUB_REF_TYPE=tag)
  --verbose         stream every step's output (also when CI is set)
  --list            print every step and its arguments, and exit
  --help            print this and exit
env: TEST_STEP_TIMEOUT_S (per-step cap, default 600 × TEST_TIMEOUT_SCALE), TEST_TIMEOUT_SCALE (factor for every wait's cap, default 1;
     tools/wait-scale.mjs), TEST_HEAVY_ALONE (1: memory-heavy steps never overlap; default: when the machine has under ${MEM_HEAVY_GIB} GiB),
     MOTION_TEST_ARTIFACTS (folder for screenshots and work dirs)`);
  process.exit(0);
}
const oi = args.indexOf('--only');
if (oi >= 0 && !(args[oi + 1] && !args[oi + 1].startsWith('--'))) { console.error('test-all: --only needs step names (name,name); --list prints them'); process.exit(2); }
const only = oi >= 0 ? new Set(args[oi + 1].split(',')) : null;
// macOS の CI（handoff #123 P2、作者 2026-11-30）：main への push では OS に左右される組だけ（--platform と同じ）。全部はタグ（rc・リリース）と full=true の手動の実行。
// 全部の試験は、main に入れる前にこの Mac で回して #123 に書く。--full はこの切り替えを止める（ほかの実行では何もしない）。理由はログの頭と GITHUB_STEP_SUMMARY に
const autoPlatform = !args.includes('--full') && !args.includes('--platform') && process.env.GITHUB_ACTIONS === 'true' && process.platform === 'darwin'
  && process.env.GITHUB_EVENT_NAME === 'push' && process.env.GITHUB_REF_TYPE !== 'tag';
const platformOnly = args.includes('--platform') || autoPlatform;
const setLine = `test-all: set: ${platformOnly ? 'platform-sensitive steps' : 'every step'} (${autoPlatform ? `macOS on a push to ${process.env.GITHUB_REF_NAME || '?'} that is not a tag; the full macOS run happens locally before the merge and at tags` : args.includes('--platform') ? '--platform' : `${process.platform}${process.env.GITHUB_EVENT_NAME ? ', ' + process.env.GITHUB_EVENT_NAME : ', local'}${process.env.GITHUB_REF_TYPE ? ' ' + process.env.GITHUB_REF_TYPE : ''}`})`;
console.log(setLine);
const skipOsIndependent = args.includes('--skip-os-independent');
// パーツの見本の受け持ち（handoff #123、ci-inventory-2026-11-30 P1）：ふだんは代表のパーツ（REPRESENTATIVE_PARTS）で約束（format spec §6.1・§8.4）を確かめ、
// 全部のパーツの見本（test-components 2 組・test-step-reset・test-pack-catalogue の見本）は、タグの実行の Linux（GitHub Actions の GITHUB_REF_TYPE=tag）か
// --all-parts のときだけ。全部のパーツはパーツの CI（固定した Studio、3 OS）が毎回回している。どちらで回したかと理由は、ログの頭と GITHUB_STEP_SUMMARY に出す
const tagRun = process.env.GITHUB_REF_TYPE === 'tag';
const allParts = args.includes('--all-parts') || (tagRun && process.platform === 'linux');
const partsWhy = args.includes('--all-parts') ? '--all-parts' : tagRun ? `tag run on ${process.platform}${allParts ? '' : ' (all parts run on Linux only)'}` : `not a tag run (GITHUB_REF_TYPE=${process.env.GITHUB_REF_TYPE || 'unset'}); --all-parts runs them all`;
// 代表のパーツ（部品庫 1.x の見本。test-components・test-step-reset）。選び方：
//   kobun・menu：見ている人が手で変える状態を持つ（段階に入るたびに戻る。§8.4。test-step-reset が押して確かめる 2 つ）
//   bars：軸と箱のある図（base の上のグラフ。軸を横切る字・箱に近い字の確かめ）
//   kanbun・gendai：test-components にこのパーツだけの確かめがある（振り仮名・送り仮名の重なり、線が札に入らない）
//   map-japan：大きな SVG と多い段階（決定性：飛んで戻った描画が画素まで同じ）
// 2 つのバージョン・再生専用・2.x の受け口は、見本でなく決まったファイルで test-portable・test-parts-host が毎回確かめる
// TODO（handoff #117・#123）：物の色（§8.4 の分野の決まった色）を使う最初のパーツ m-molecule（extra）を取り込んだら、ここか test-parts-host の決まったファイルに足す
// 代表でないパーツの「段階に入るたびに戻る」は、パーツの CI が全部のパーツについて持つまで、タグの実行の Linux だけで確かめる（#123 はそれまで開けておく）
const REPRESENTATIVE_PARTS = ['bars', 'gendai', 'kanbun', 'kobun', 'map-japan', 'menu'];
const partsLine = allParts ? `test-all: parts: every part's demo (${partsWhy})` : `test-all: parts: representative parts ${REPRESENTATIVE_PARTS.join(' ')} (${partsWhy})`;
console.log(partsLine);
const verbose = args.includes('--verbose') || !!process.env.CI;
const ji = args.indexOf('--jobs');
const jobs = ji >= 0 ? Number(args[ji + 1]) : Math.max(1, Math.min(JOBS_MAX, (os.availableParallelism ? os.availableParallelism() : os.cpus().length) - 1));
if (!Number.isInteger(jobs) || jobs < 1) { console.error('test-all: --jobs must be a whole number of 1 or more'); process.exit(2); }
// 環境変数 MOTION_TEST_ARTIFACTS があれば、一時フォルダの代わりにそのフォルダを使う（CI が失敗時の画面を決まった場所から拾うため）。なければ従来どおり
const tmp = process.env.MOTION_TEST_ARTIFACTS
  ? (fs.mkdirSync(process.env.MOTION_TEST_ARTIFACTS, { recursive: true }), path.resolve(process.env.MOTION_TEST_ARTIFACTS))
  : fs.mkdtempSync(path.join(os.tmpdir(), 'motion-test-'));
// 組んだサンプルの置き場を、この回の段で分け合う（tools/examples-portable.mjs の buildExamples。鍵は入力の中身。1 つの試験だけを回すときは変数がなく、いつも組む）
if (!process.env.EGATARI_EXAMPLES_CACHE) process.env.EGATARI_EXAMPLES_CACHE = path.join(tmp, 'examples-cache');
const rel = (...p) => path.join(ROOT, ...p);
const MIN = rel('examples/minimal/out/deck.html');
const TMLR = rel('examples/tmlr2026-calibration/out/deck.html');

// test-plugin もここで実行（配布物の環境依存の文字列・名前・生成した参照ファイル）。
// 単体の検査（ブラウザのいらないもの）：先頭に「// test-all: unit」の行がある tools/test-*.mjs を見つける
const MARK = /^\/\/ test-all: (unit|part of [\w-]+)/m;
const head40 = (f) => fs.readFileSync(rel('tools', f), 'utf8').split('\n').slice(0, 40).join('\n');
const markOf = (f) => { const m = head40(f).match(MARK); return m ? m[1] : null; };
// 時間に敏感な試験の印（--jobs が 2 以上のとき、最後に 1 つずつ走らせる）。登録の印（unit・part of）とは別の行
const SERIAL = /^\/\/ test-all: serial\b/m;
// OS に左右される試験の印（--platform で走らせる）
const PLATFORM = /^\/\/ test-all: platform\b/m;
// OS で結果の変わらない重い試験の印（--skip-os-independent で外す。CI の macOS のタグでない実行）
const OS_INDEPENDENT = /^\/\/ test-all: os-independent\b/m;
const testFiles = fs.readdirSync(rel('tools')).filter((f) => /^test-.+\.mjs$/.test(f) && f !== 'test-all.mjs').sort();
const unit = testFiles.filter((f) => markOf(f) === 'unit').map((f) => [f.replace(/\.mjs$/, ''), ['tools/' + f]]);
const steps = [
  ...unit,
  // 部品の音（#114）：純粋な音源・通過・延長・ミュートと、動画へ続く余韻。Node だけ
  ['test-sounds', ['tools/test-sounds.mjs']],
  ['test-sounds-player', ['tools/test-sounds-player.mjs']],
  // 音の時刻（m-score の小節ごとの自動再生）：AudioContext の予定の時刻が計画と 2 ms 以内
  ['test-music-timing', ['tools/test-music-timing.mjs']],
  // 英語と日本語の文書の組（X.md と X.ja.md）：古い訳を知らせるだけ（--strict を付けないので終了コードは 0）。CI の注記は test.yml の専用の段で出す
  // 写した仕様が日付の付いた版（wd-* のタグ）か：違っても知らせるだけ（終了コードは 0。ブランチでは普通）
  ['spec snapshot', ['tools/spec-snapshot.mjs', '--check']],
  ['i18n pairs', ['tools/i18n-pairs.mjs', '--check', '--plain']],
  // 画面の言葉（docs/terms.json の avoid の言葉が、画面の文字列・使い方の文書・skills に残っていないか）：残っていれば失敗（直すか、正当な使い方なら docs/terms-allow.json に理由と書く）
  ['lint terms', ['tools/lint-terms.mjs']],
  // 作ったファイル（リポジトリに入れておくもの）が材料と同じか：違えば失敗（直すのは npm run gen）。AI への指示（llm guide）は後ろの段
  // 部品庫の写し（vendor/components）が components.lock.json と合っているか（ネットワークなし）
  ['components', ['tools/components-update.mjs', '--check']],
  // 同梱のテーマの版の固定（themes.lock.json）が themes/・vendor/themes/ と合っているか
  ['themes-lock', ['tools/themes-lock.mjs', '--check']],
  ['catalog', ['tools/catalog.mjs', '--check']],
  ['katex ranges', ['tools/katex-ranges.mjs', '--check']],
  ['part thumbs', ['tools/part-thumbs.mjs', '--check']],
  // 新規作成 ③ のテーマの見本の絵（app/theme-thumbs/）：絵が記録のとおりか（違えば失敗）。テーマが絵を作った後に変わっていれば知らせるだけ（終了コードは 0）
  ['theme thumbs', ['tools/theme-thumbs.mjs', '--check']],
  // CHANGELOG の断片（changes/*.md）の書き方
  ['changelog', ['tools/changelog.mjs', '--check']],
  ['build minimal', ['kit/build.mjs', 'examples/minimal/deck.html']],
  ['build tmlr2026', ['kit/build.mjs', 'examples/tmlr2026-calibration/deck.html']],
  ['check minimal', ['kit/check.mjs', 'examples/minimal/deck.html']],
  ['check tmlr2026', ['kit/check.mjs', 'examples/tmlr2026-calibration/deck.html']],
  ['build pitch', ['kit/build.mjs', 'examples/pitch-fictional/deck.html']],
  ['check pitch', ['kit/check.mjs', 'examples/pitch-fictional/deck.html']],
  // 本文（article/ の章・付録・前書き、format spec §9C）のある教材：読むための頁 out/deck.article.html を書き、check の本文の点検（M）がエラー 0
  ['build article-book', ['kit/build.mjs', 'tools/fixtures/article-book/deck.html']],
  ['check article-book', ['kit/check.mjs', 'tools/fixtures/article-book/deck.html']],
  ['test-article-steps', ['tools/test-article-steps.mjs', path.join(tmp, 'article-steps')]],
  ['smoke', ['tools/smoke.mjs', MIN, path.join(tmp, 'smoke')]],
  // 部品の見本（部品庫の部品が増えるたびに長くなる。遅い macOS の CI で 1 段の上限 1200 秒に届いた）は、名前の順に 2 組に分けて別々の段にする（--only test-components で両方）
  // ふだんは代表のパーツだけを 1 段で（上の REPRESENTATIVE_PARTS）
  ...(allParts
    ? [1, 2].map((i) => [`test-components ${i}/2`, ['tools/test-components.mjs', '--shard', `${i}/2`, '--shots', path.join(tmp, 'components')]])
    : [['test-components', ['tools/test-components.mjs', ...REPRESENTATIVE_PARTS, '--shots', path.join(tmp, 'components')]]]),
  ['test-tools', ['tools/test-tools.mjs', MIN, path.join(tmp, 'tools')]],
  ['test-controls', ['tools/test-controls.mjs', MIN, path.join(tmp, 'controls')]],
  ['test-preview', ['tools/test-preview.mjs', path.join(tmp, 'preview')]],
  ['test-message-sources', ['tools/test-message-sources.mjs', MIN, path.join(tmp, 'message-sources')]],
  ['test-touch', ['tools/test-touch.mjs', MIN, path.join(tmp, 'touch')]],
  ['test-bar-hint', ['tools/test-bar-hint.mjs', MIN, path.join(tmp, 'bar-hint')]],
  ['test-page-number', ['tools/test-page-number.mjs', MIN, path.join(tmp, 'page-number')]],
  ['test-line-break', ['tools/test-line-break.mjs', MIN]],
  ['test-mark-label', ['tools/test-mark-label.mjs', path.join(tmp, 'mark-label')]],   // 強調の吹き出し（{mark:ID|label=字}。format spec §8.5 Labels）：書き方・置き場所・時刻・読み上げ・印刷・字の埋め込み
  ['test-autoplay', ['tools/test-autoplay.mjs', MIN]],
  ['test-autoplay-question', ['tools/test-autoplay-question.mjs', path.join(tmp, 'autoplay-question')]],   // 自動再生が問いの答えの前で止まる：位置・続け方・札・音・動画・埋め込み
  // 暗転（b）：窓全体が #000・戻すと同じ画面・クリックと Esc・キーの一覧より上・発表者ビューの札・印刷と動画は変わらない
  ['test-blackout', ['tools/test-blackout.mjs', MIN]],
  // スライドへのリンク（format spec §9.1A）と m-menu：開いたときの #・クリック・戻る・自動再生・埋め込み・発表者ビュー・品質チェック
  ['test-links', ['tools/test-links.mjs', path.join(tmp, 'links')]],
  ['test-panes', ['tools/test-panes.mjs', path.join(tmp, 'panes')]],   // 窓の並べ方と同期（kit/panes.js。Player P2・§9C.5）：横書き・縦書きの本・台本で読む
  ['test-reading', ['tools/test-reading.mjs', path.join(tmp, 'reading')]],   // 本の窓の読むための道具（kit/panes.js。Player P2 Reading aids）：目次・検索・戻る・前の続きから・文字と背景・図の拡大
  ['test-book-css', ['tools/test-book-css.mjs', path.join(tmp, 'book-css')]],   // 本の窓をスライドのテーマの要素の規則から隔てる・縦書きの本の表（§9C.6）：book・split・縦書き・印刷・WebKit（入っていなければ skip）
  ['test-tracking', ['tools/test-tracking.mjs', path.join(tmp, 'tracking')]],   // talk の再生（自習。learn はなくなった）と進み具合の記録（kit/track.js。Player P1・P6・§9.2・SCORM 1.2）：再生速度・舞台と本で読む・終えた判定・postMessage・SCORM の模型
  ['test-offer', ['tools/test-offer.mjs', path.join(tmp, 'offer')]],   // 見せるモードと見え方（metadata.offer → deck-meta.offer。§1.2・Player P1・P2・P8）：learn は talk・offer.open・優先の順・見せる見え方だけ
  ['test-embed', ['tools/test-embed.mjs', path.join(tmp, 'embed')]],   // 埋め込みの命令と知らせ（Player P8）：seek・preview・controls・stepEnded・ended・snapshot と知らない命令の error
  ['test-scorm', ['tools/test-scorm.mjs', path.join(tmp, 'scorm')]],   // LMS 用の SCORM 1.2 の包み（kit/core/scorm.mjs・zip-write.mjs・build --scorm、spec bindings/scorm12.md）：zip の形・決まったバイト・imsmanifest.xml・親の窓の API で終えた判定
  // 授業の外へ出るリンク（format spec §11）：決まり（kit/core/link-policy.mjs）の単体と、確認の箱・開かない scheme・動画・sandbox の枠
  ['test-extlinks', ['tools/test-extlinks.mjs', path.join(tmp, 'extlinks')]],
  ['test-dev-server', ['tools/test-dev-server.mjs', path.join(tmp, 'dev')]],
  // 発表の道具と編集モード（#69）：どの状態（ペン・自動再生・暗転・一覧・発表者ビューなど）から編集に入っても編集が勝つことを表で確かめる
  ['test-edit-modes', ['tools/test-edit-modes.mjs', path.join(tmp, 'edit-modes')]],
  ['test-comment-shots', ['tools/test-comment-shots.mjs', path.join(tmp, 'comment-shots')]],
  // マーカー（#70）：編集モードのコメントのペン → comments.json の stroke → 重ね → comment-shots、書き出しにコメントが入らないこと
  ['test-ink-comments', ['tools/test-ink-comments.mjs', path.join(tmp, 'ink-comments')]],
  ['test-stroke-part', ['tools/test-stroke-part.mjs']],
  ['test-sheet', ['tools/test-sheet.mjs', path.join(tmp, 'sheet')]],
  // egatari redact（handoff #141）：画像の一部を塗りつぶす・ぼかすを画素に焼き込む CLI（ブラウザの中の kit/core/redact.mjs）。元の画像は --replace のときだけ置き換える
  ['test-redact-cli', ['tools/test-redact-cli.mjs', path.join(tmp, 'redact-cli')]],
  // 守り：プレビューの決まり（CSP）が、デッキの文書のどの細工よりも先に効くこと（編集アプリと同じ決まりのページで）
  ['test-security', ['tools/test-security.mjs']],
  // 部品庫が取り下げた版（format spec §6）：警告（CLI）・編集アプリのページに eval の許可がないこと・取り下げた版を記録した文書の知らせと「組み直す」・sandbox の枠
  ['test-yanked', ['tools/test-yanked.mjs', path.join(tmp, 'yanked')]],
  ['test-theme-version', ['tools/test-theme-version.mjs', path.join(tmp, 'theme-version')]],
  // テーマを変更…（スライド ▾）：data-theme だけを替え（ほかの属性・スライドは変えない）、egatari.json の themes の固定（ほかの項目はバイトのまま）、プレビューの色、元に戻す、段 B の保存、作業フォルダ、組み直せないファイル
  ['test-theme-switch', ['tools/test-theme-switch.mjs', path.join(tmp, 'theme-switch')]],
  // Egatari ファイルを順につなぐ（handoff #132）：id・要素の id・パスの付け直し、台本・音声・リンクがついてくる、音声が古くならない、断るもの
  ['test-join', ['tools/test-join.mjs', path.join(tmp, 'join')]],
  // スポットが沈めるのは本文だけ・SVG の中の data-step の transform 属性を消さない（handoff #128）
  ['test-spot-body', ['tools/test-spot-body.mjs', path.join(tmp, 'spot-body')]],
  // モーフの切り替え（handoff #126）：対応しない要素の帯・地が途中で白く抜けない（sumi・business・default の 9 コマ）
  ['test-morph-frames', ['tools/test-morph-frames.mjs', path.join(tmp, 'morph-frames')]],
  ['test-a11y', ['tools/test-a11y.mjs', MIN, path.join(tmp, 'a11y')]],
  // 止まらない繰り返しの動き（motionLoop）と、動きを減らす設定で作成者の CSS の動きを終わりの形へ飛ばす（kit/base.css）
  ['test-motion-loop', ['tools/test-motion-loop.mjs', path.join(tmp, 'motion-loop')]],
  // 並んでいないうちに起動したデッキ（display:none の iframe）を後で出しても、ふつうの起動と画素まで同じ（contract §3：mount は舞台が並んでから）
  ['test-mount-hidden', ['tools/test-mount-hidden.mjs', path.join(tmp, 'mount-hidden')]],
  ['test-forward-compat', ['tools/test-forward-compat.mjs', path.join(tmp, 'forward-compat')]],
  ['test-sync-fallback', ['tools/test-sync-fallback.mjs', path.join(tmp, 'sync-fallback')]],
  // 部品庫 2.0 の受け口（format spec §6.1・§6.2・§8.4、backlog #123）：登録簿・ctx・2 段の守り・layout・印刷と縮図の entered・組み立てのときの描画と絞り込み・1.x は変わらない
  ['test-abcjs-browser', ['tools/test-abcjs-browser.mjs']],
  ['test-parts-host', ['tools/test-parts-host.mjs', path.join(tmp, 'parts-host')]],
  ['test-particles-zero', ['tools/test-particles-zero.mjs', path.join(tmp, 'particles-zero')]],
  // 指示が出すパーツ（標準とどの束も）が、新しい教材の既定のカタログ（パーツライブラリ 2）で組めて動く（見本ごとに組み立て・品質チェック・最後のステップまで）
  // ふだんは指示とカタログの中身が合うことだけ（--no-demos）。見本を組んでブラウザで回すのは全部のパーツのとき
  ['test-pack-catalogue', ['tools/test-pack-catalogue.mjs', path.join(tmp, 'pack-catalogue'), ...(allParts ? [] : ['--no-demos'])]],
  // 見ている人が手で変えた部品の状態（m-kobun の札など）は段階に入るたびに消え、宣言どおりの画面に戻る（format spec §8.4、contract §3）。発表者ビュー・印刷も
  ['test-step-reset', ['tools/test-step-reset.mjs', path.join(tmp, 'step-reset'), ...(allParts ? [] : ['--only', REPRESENTATIVE_PARTS.join(',')])]],
  // 画面を撮る共通の道具（stableCapture）：talk の操作の帯が写り込まず、読み込みの 0.5 秒後と 3 秒後で同じ絵
  ['test-capture', ['tools/test-capture.mjs', path.join(tmp, 'capture')]],
  // 持ち運べる 1 ファイル（format spec）：Schema・往復・文書の試験用ファイル・file:// での再生
  ['test-portable', ['tools/test-portable.mjs', path.join(tmp, 'portable')]],
  // パーツの読める中身（format spec §2.1、backlog #216）：印の pre・table が 1 ファイルの読める層に写る（作り直し・ないときの知らせ・印のない教材でブラウザを起動しない）
  ['test-readable-parts', ['tools/test-readable-parts.mjs']],
  // 段 A の編集（組み直さずに決まった場所だけを書き換える）：場所を見分ける差分・再生・展開とまとめ直し・ほかの書き手の文書・知らない項目
  ['test-tier-a', ['tools/test-tier-a.mjs', path.join(tmp, 'tier-a')]],
  // 1.0 のファイルの形（書く側）：player と generator・版の決め方と player:check・段 A は player を残す・ファイルの決まり（CSP）・旧来の鍵を書かない・記事だけの教材・プレビュー
  ['test-file-shape', ['tools/test-file-shape.mjs', path.join(tmp, 'file-shape')]],
  // 参照音声（AI 音声が声をまねる元の録音）を教材に入れない（format spec §5 の recipe）：エクスポートの外す・断る、品質チェックの refVoice
  ['test-ref-voice', ['tools/test-ref-voice.mjs', path.join(tmp, 'ref-voice')]],
  ['test-attachments', ['tools/test-attachments.mjs', path.join(tmp, 'attachments'), '--shots', path.join(tmp, 'attachments-shots')]],
  // 授業の部屋（拡張 live）：決まりごと・部屋を付けた派生だけの CSP・通信なしの場面・file:// から試験の部屋へ・つなぎ直し・舞台の描画が変わらない
  ['test-live', ['tools/test-live.mjs', path.join(tmp, 'live')]],
  // ライブの結果（拡張 live §3）：形・置く場所（live-results/）・コマンドの attach・Egatari ファイルにも再生専用にも入らない・編集アプリの取り込みと「ライブの結果」の節
  ['test-live-results', ['tools/test-live-results.mjs', path.join(tmp, 'live-results')]],
  // Egatari Viewer（play/、tools/build-play.mjs）：再生専用と編集可の Egatari ファイル・sandbox の隔て・枠の中を断る・service worker のキャッシュと版・
  // 最近のファイル（OPFS と IndexedDB）・share_target・リンクの箱・ライブのない教材は通信 0・ライブの参加（試験の部屋）・電話の幅
  ['test-play', ['tools/test-play.mjs', path.join(tmp, 'play')]],
  // Egatari Viewer を Playwright の WebKit で iPad の大きさに（WebKit が入っていなければ skip で通る：npx playwright-core install webkit）
  ['test-viewer-webkit', ['tools/test-viewer-webkit.mjs', path.join(tmp, 'viewer-webkit')]],
  // Viewer のマークアップ（本の書き込み・暗記）：枠の中の層、ページの側の検査（形・上限・docId）、共有の端末、鍵盤、試験の形の偽の頼み
  ['test-viewer-markup', ['tools/test-viewer-markup.mjs', path.join(tmp, 'viewer-markup')]],
  // Viewer の作成と編集の行（spec §3.6.1 edits）：古いプレーヤー＋段 A で足した edits・新しいプレーヤー・edits なし。一覧のダイアログ、英語、390px
  ['test-viewer-credits', ['tools/test-viewer-credits.mjs', path.join(tmp, 'viewer-credits')]],
  // 同じ確かめを WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-credits-webkit', ['tools/test-viewer-credits.mjs', path.join(tmp, 'viewer-credits-webkit'), '--webkit']],
  // Viewer の手書き（スライドとメモ欄、play/ink.mjs）：枠の高さ・道具の名前・メモ欄の地・3 色・消しゴムと取り消し・スライドごとの保存・指・共有の端末
  ['test-viewer-ink', ['tools/test-viewer-ink.mjs', path.join(tmp, 'viewer-ink')]],
  // 同じ確かめを WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-ink-webkit', ['tools/test-viewer-ink.mjs', path.join(tmp, 'viewer-ink-webkit'), '--webkit']],
  // Viewer のメモ（スライドごと・本の節ごと、play/notes.mjs、handoff #107）：メモ欄・保存・手書きとの重ね・m・スマートフォン・本の節のメモ・引用（本とスライドの字）・暗記・一覧・PDF の枠・Markdown・バックアップと読み込み
  ['test-viewer-notes', ['tools/test-viewer-notes.mjs', path.join(tmp, 'viewer-notes')]],
  // 同じ確かめを WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-notes-webkit', ['tools/test-viewer-notes.mjs', path.join(tmp, 'viewer-notes-webkit'), '--webkit']],
  // Viewer のほかの言語の版（handoff #134）：最近のファイルに同じ docId・別の言語があればボタン、同じ id のスライドの頭へ、なければ先頭、メモと位置は言語ごと、狭いと「ほかの言語」の一覧
  ['test-viewer-pair', ['tools/test-viewer-pair.mjs', path.join(tmp, 'viewer-pair')]],
  // 同じ確かめを WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-pair-webkit', ['tools/test-viewer-pair.mjs', path.join(tmp, 'viewer-pair-webkit'), '--webkit']],
  // Viewer の前に見ていた所から開く（play/resume.mjs、handoff #94）：ready に seek、知らせと「最初から」、最初の段階で忘れる、共有の端末、壊れた値
  ['test-viewer-resume', ['tools/test-viewer-resume.mjs', path.join(tmp, 'viewer-resume')]],
  // 同じ確かめを WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-resume-webkit', ['tools/test-viewer-resume.mjs', path.join(tmp, 'viewer-resume-webkit'), '--webkit']],
  // サイトのプレーヤー（play/site-player.mjs、tools/build-site-player.mjs）：見出しなしの置き場所で、lock との照合・opaque な枠・リンクの箱・枠の中を断る
  ['test-site-player', ['tools/test-site-player.mjs', path.join(tmp, 'site-player')]],
  // Viewer のページの WCAG 2.2 AA の自動の検査（axe-core）：最初の画面・教材・本・マークアップ・ダイアログ・ライブの参加の画面・作成と編集。教材の枠の中は一覧にするだけ
  ['test-viewer-a11y', ['tools/test-viewer-a11y.mjs', path.join(tmp, 'viewer-a11y')]],
  // 同じ検査を WebKit で（WebKit が入っていなければ skip で通る）
  ['test-viewer-a11y-webkit', ['tools/test-viewer-a11y.mjs', path.join(tmp, 'viewer-a11y-webkit'), '--webkit']],
  // 全画面（f・帯の「全画面」）：Viewer のページが枠そのものを全画面にし状態を教材に戻す・教材だけでは全画面にできない・要素の全画面がない所（iPhone）で
  // ボタンを出さない・1 ファイルの接頭辞付きの API と断られたときの知らせ。Chromium と WebKit（なければ WebKit の分は skip）
  ['test-fullscreen', ['tools/test-fullscreen.mjs', path.join(tmp, 'fullscreen')]],
  // 編集アプリ（app/）：dist/ を組んで配り、OPFS のフォルダと持ち運べる 1 ファイルで編集・保存・書き出しなどを確かめる
  // 編集アプリ（サンプルが 6 つになって、ubuntu の CI で 1 段の上限 900 秒の際の 870〜900 秒になった）は 3 段に分ける：2〜10d と 11、10c・12・13・13b、12b・12c
  // （2 段のときは後半が ubuntu で 519〜900 秒、macOS で 878 秒。handoff Issue #10）。--only test-app ですべて。tools/test-app.mjs の --part
  ...[1, 2, 3].map((i) => [`test-app ${i}/3`, ['tools/test-app.mjs', '--part', `${i}/3`, path.join(tmp, `app-${i}`)]]),
  // 編集アプリのプレビューで音声が鳴ること（1 ファイル・発表者ビュー・展開したフォルダ）：時間に敏感なので test-app から分けた（serial。backlog #156）
  ['test-app-audio', ['tools/test-app-audio.mjs', path.join(tmp, 'app-audio')]],
  // 新規作成 ③ のテーマの見本の絵（表紙と本文）：テーマごとの 2 枚と alt（ja・en）、大きく出す窓（Esc・×）、幅 390 px、1 ファイル版の data: URL
  ['test-app-theme-thumbs', ['tools/test-app-theme-thumbs.mjs', path.join(tmp, 'app-theme-thumbs')]],
  // 読み方のボタン（台本の欄。#101）：ルビの欄・元に戻す・すべてに・辞書・聞く（声は差し替え）・英語
  ['test-pronounce', ['tools/test-pronounce.mjs', path.join(tmp, 'pronounce')]],
  // 新規作成 ③ のテーマを作る画面（「オリジナル」。#58 の表示の試作）：基調色からのプレビュー、通らない色の知らせと直す色、ロゴの色、表紙の背景画像、保存・ZIP ファイル、英語、幅 390
  ['test-app-theme-workshop', ['tools/test-app-theme-workshop.mjs', path.join(tmp, 'app-theme-workshop')]],
  // 旧形式のファイル・作業フォルダ（format spec §7.1）：知らせと 2 つのボタン（前の版の Studio の URL・移し替えの手引き）、ファイルそのものの再生、編集・保存を断る、1.0 のファイルは知らせなし
  ['test-app-earlier', ['tools/test-app-earlier.mjs', path.join(tmp, 'earlier')]],
  // 保存の前にプレーヤーが変わることを知らせる（format spec §4.1。exportPortable の playerChange）
  ['test-app-player-change', ['tools/test-app-player-change.mjs', path.join(tmp, 'player-change')]],
  // 編集の記録 metadata.edits（format spec §3.6.1・§7.3）：組み立てが索引と deck-meta に写す・段 A の保存・プレーヤーのファイルの情報の「編集」・保存の前の「このファイルは、あなたが作ったものですか。」
  ['test-metadata-edits', ['tools/test-metadata-edits.mjs', path.join(tmp, 'metadata-edits')]],
  // 「ファイルの情報…」でタイトル・作成者・著作権・ライセンス・クレジットを書く（handoff #88）と、初めての保存の問いでライセンスを選ぶ
  ['test-app-file-info', ['tools/test-app-file-info.mjs', path.join(tmp, 'app-file-info')]],
  // 窓・欄を開く項目の 2 度押し（しおり・画像・テーマを変更・SCORM・参加者用・名前を付けて保存・修正…・本の板）：入力の途中の欄を作り直さない
  ['test-app-double-open', ['tools/test-app-double-open.mjs', path.join(tmp, 'app-double-open')]],
  // メニューの項目で開いた窓・板のフォーカス（handoff #98）：ファイルの情報…・しおり・テーマを変更・SCORM・名前を付けて保存を、クリック・ダブルクリック・Enter・Enter 2 回で開き、すぐ打った字が最初の欄に入る
  ['test-app-focus', ['tools/test-app-focus.mjs', path.join(tmp, 'app-focus')]],
  // 古いプレーヤー（1.9.0 より前）のファイルに段 A で編集の記録を足すときの知らせと「プレーヤーを新しくして保存」（段 B。handoff #53）
  ['test-app-old-player', ['tools/test-app-old-player.mjs', path.join(tmp, 'old-player')]],
  // 編集アプリの本（format spec §9C。v0.6.5 E2〜E5）：あとで読み込む本の道具・本の表示・本文の欄・合っていないかもしれない組・本だけを組み直す保存・印刷
  ['test-app-book', ['tools/test-app-book.mjs', path.join(tmp, 'app-book')]],
  // 「このサンプルを参考に作る」（backlog #130）：サンプルを大きく再生する窓・新規作成に場面・見た目・パーツと構成・?from-sample=・コピーを開いて編集
  ['test-app-from-sample', ['tools/test-app-from-sample.mjs', path.join(tmp, 'from-sample')]],
  // AI の返事を取り込む間の待ちの表示（v0.6.9）：作成・サンプルから・置き換えで、窓が閉じたこまから教材が見えるまで覆う。組めない返事は窓に戻る
  ['test-app-paste-wait', ['tools/test-app-paste-wait.mjs', path.join(tmp, 'paste-wait')]],
  // 手で書き換えた・崩れた書き出しの印（format spec §3.1）：断る窓か開くか（どちらもページは答える）、食い違う写しは「書き出したあと直した」
  ['test-app-exported-marker', ['tools/test-app-exported-marker.mjs', path.join(tmp, 'exported-marker')]],
  ['test-app-scorm', ['tools/test-app-scorm.mjs', path.join(tmp, 'app-scorm')]],   // エクスポート ▸ LMS 用（SCORM）…：窓の言葉（完了の決まり）・キャンセル・ダウンロードした zip の中身・保存していない変更
  ['test-app-drafts', ['tools/test-app-drafts.mjs', path.join(tmp, 'drafts')]],
  // コメントを教材ごとにブラウザに残し、開き直したら戻す（handoff #100 の 1）：保存していない変更にならない・保存で消えない・使い方の板の「すべて削除」
  ['test-app-notes-kept', ['tools/test-app-notes-kept.mjs', path.join(tmp, 'notes-kept')]],
  // ⌘S・Ctrl+S はファイル ▾ → 保存と同じ（handoff #100 の 2）：開く前はページの保存を止めるだけ・欄の中でも・窓が開いている間は保存しない
  ['test-app-shortcut-save', ['tools/test-app-shortcut-save.mjs', path.join(tmp, 'shortcut-save')]],
  // 品質チェックの「保存で見え方が変わるスライド」（handoff #100 の 7）：組み直さない保存では比べない・編集したスライドは出さない・違わなければ何も出さない
  ['test-app-look-change', ['tools/test-app-look-change.mjs', path.join(tmp, 'look-change')]],
  // 組み直す保存の確かめ：まだ保存していない文書は聞かない・テーマを変えただけならそのわけだけ（日本語と英語）
  ['test-app-save-rebuild', ['tools/test-app-save-rebuild.mjs', path.join(tmp, 'save-rebuild')]],
  // 「エクスポート ▸」→「動画（MP4）にする…」（#131）：Colab の動画のノートを開く窓（ファイルの名前・音声の更新が必要な数・保存して／エクスポートして開く・止められたときのリンク。日本語と英語）
  ['test-app-mp4', ['tools/test-app-mp4.mjs', path.join(tmp, 'app-mp4')]],
  // 品質チェックの「スライドの画像と確認の依頼をコピー」（backlog #227）：1 回の書き込みに PNG と依頼の文・押す前の位置のまま・画像を書けないブラウザと断られたときの保存とコピーの窓
  ['test-app-copyshot', ['tools/test-app-copyshot.mjs', path.join(tmp, 'app-copyshot')]],
  // 「こんなパーツが欲しい…」の窓（handoff Issue #35）：中継がないときの知らせ・手元の中継（relay/src/index.js）で送って Issue のリンク・誤り・新規作成の窓からも（日本語と英語）
  ['test-app-part-request', ['tools/test-app-part-request.mjs', path.join(tmp, 'part-request')]],
  // キーがスライドに届くこと（入力のフォーカス）：暗転・ペンとレーザー・外へのリンクの箱・編集アプリの枠からのキー・未保存の口述原稿・発表者ビューの「次」（組んだデッキと編集アプリ）
  ['test-viewer-input-browser', ['tools/test-viewer-input-browser.mjs']],
  ['test-input-focus', ['tools/test-input-focus.mjs', path.join(tmp, 'input-focus')]],
  // 発表者ビューから抜けること：本体の p・発表者ビューの Esc と p・閉じるのボタン・全画面のときは全画面をやめるだけ・「今の画面」からの Esc と p・フォーカスがないときの覆い（組んだデッキと編集アプリ）
  ['test-notes-browser', ['tools/test-notes.mjs', '--browser']],
  ['test-presenter-exit', ['tools/test-presenter-exit.mjs', path.join(tmp, 'presenter-exit')]],
  // 発表者ビューの「次のスライド」（すべてのステップを出した次のスライド・最後は「終わり」）と「今の画面」（いつも先のステップを薄く見せる。本体は変えない）。日本語と英語
  ['test-presenter-next', ['tools/test-presenter-next.mjs', path.join(tmp, 'presenter-next')]],
  ['test-presenter-overview', ['tools/test-presenter-overview.mjs', path.join(tmp, 'presenter-overview')]],
  // 発表者ビューと 2 つ目の画面（handoff #143）：p で本体を別の画面で全画面にし、発表者ビューを今の画面に開く・画面 1 つ／断られた／API がないときは今までどおり・発表者ビューの「スライドを 2 つ目の画面に出す」（http と file://、Viewer）
  ['test-presenter-screen', ['tools/test-presenter-screen.mjs', path.join(tmp, 'presenter-screen')]],
  // npm run new の雛形（日本語・英語）を一時フォルダに作り、組んで検査する（エラー 0）
  ...['ja', 'en'].flatMap((l) => [
    [`new ${l}`, ['tools/new.mjs', path.join(tmp, 'new-' + l), '--lang', l]],
    [`build new ${l}`, ['kit/build.mjs', path.join(tmp, 'new-' + l, 'deck.html')]],
    [`check new ${l}`, ['kit/check.mjs', path.join(tmp, 'new-' + l, 'deck.html')]],
  ]),
  // npm の包み egatari（#157）：npm pack を一時フォルダに入れ、npx egatari の --version・doctor・new・check・build と、再生器の版に外の commit が付かないこと
  ['test-npm-pack', ['tools/test-npm-pack.mjs', path.join(tmp, 'npm-pack')]],
];
// 組めなかったデッキに依るテストは飛ばす
const needs = { 'check minimal': 'build minimal', smoke: 'build minimal', 'test-tools': 'build minimal', 'test-controls': 'build minimal', 'test-autoplay': 'build minimal', 'test-blackout': 'build minimal', 'test-a11y': 'build minimal', 'check tmlr2026': 'build tmlr2026', 'check pitch': 'build pitch',
  'build new ja': 'new ja', 'check new ja': 'build new ja', 'build new en': 'new en', 'check new en': 'build new en' };
// 国語の部品（m-kanbun・m-kobun・m-gendai）の見本のデッキ（examples/kokugo-kanbun）を普通と持ち運べる 1 ファイルに組み、検査でエラー 0。
// 部品の読み取りの試験は egatari/components、漢文が知らせなしに読めることは test-kokugo-example（単体）、部品の描画と決定性は test-components（各部品の demo.html）
steps.push(
  ['build kokugo', ['kit/build.mjs', 'examples/kokugo-kanbun/deck.html']],
  ['build kokugo portable', ['kit/build.mjs', 'examples/kokugo-kanbun/deck.html', '--portable', '-o', path.join(tmp, 'kokugo.html')]],
  ['check kokugo', ['kit/check.mjs', 'examples/kokugo-kanbun/deck.html']],
  // 縦組みのスライド（layout-tate）：見出しの列・本文・結論の列・ページ番号の位置と重なり、決定性、品質チェック、鍵と読める層
  ['test-layout-tate', ['tools/test-layout-tate.mjs', path.join(tmp, 'layout-tate')]],
  ['test-caution', ['tools/test-caution.mjs', path.join(tmp, 'caution')]],
  // しおり（format spec §8.0、Player P4.3）：帯と発表者ビューのボタン・q・元の位置に戻る・一覧の名前・動画と印刷には出ない／品質チェック（コマンド版と編集アプリ）／スライド ▾ の編集
  ['test-bookmarks', ['tools/test-bookmarks.mjs', path.join(tmp, 'bookmarks')]],
  // しおりが多いとき（handoff #90）：入りきらない名前のボタンを「しおり ▾」にまとめる（幅 768・390 px でツールバーがはみ出さない・一覧で飛ぶ・キーボード）
  ['test-bookmark-menu', ['tools/test-bookmark-menu.mjs', path.join(tmp, 'bookmark-menu')]],
  ['test-bookmark-check', ['tools/test-bookmark-check.mjs', path.join(tmp, 'bookmark-check')]],
  // 閉じていない <script>（handoff #96）：指摘・言葉、飲み込まれたスライドの「スライドが見つからない」を出さない（コマンド版・編集アプリ・修正依頼）
  ['test-script-unclosed', ['tools/test-script-unclosed.mjs', path.join(tmp, 'script-unclosed')]],
  ['test-app-script-unclosed', ['tools/test-app-script-unclosed.mjs', path.join(tmp, 'app-script-unclosed')]],
  ['test-app-bookmark', ['tools/test-app-bookmark.mjs', path.join(tmp, 'app-bookmark')]],
  // 画像を挿入…（handoff #85）：窓の言葉・押せないわけ・大きさの知らせ・貼り付けとドロップ・原稿とプレビュー・元に戻す・編集パネルの HTML の欄へのドロップ
  ['test-app-image-insert', ['tools/test-app-image-insert.mjs', path.join(tmp, 'app-image-insert')]],
  ['test-app-undo', ['tools/test-app-undo.mjs', path.join(tmp, 'app-undo')]],
  // テーマの CSS を体裁（layouts.css）の後に読む（backlog #75）：組み立ての口ごとの順と、html を付けないテーマの規則が体裁に勝つこと・--marker・--bar・--bar-h
  ['test-theme-order', ['tools/test-theme-order.mjs', path.join(tmp, 'theme-order')]],
  // テーマの寸法の宣言（theme.json の metrics、backlog #76）：検証と継承、同一性の hash、同梱のテーマの描いた箱が宣言どおり（厳しく）、
  // 宣言した限りで本文の場所を見ること、themeMetricsDrift・themeMetricsInvalid（コマンド版とブラウザ版）、tools/theme-metrics.mjs measure
  ['test-theme-metrics', ['tools/test-theme-metrics.mjs', path.join(tmp, 'theme-metrics')]],
  // 拡張 cast の場所（handoff #142 の 3）：face の顔の隅・結論の行と縦組みの列を短く、band の帯の上へ、form がなければ変えない、顔の四角の中の本文（castHeadBody）、印刷で空く
  ['test-cast-layout', ['tools/test-cast-layout.mjs', path.join(tmp, 'cast-layout')]],
  // 拡張 cast のプレーヤー（handoff #142 の 4）：初めの様子と k、ファイルごとに覚える、話している役と口、同じ (i, k, t) は同じ絵、瞬きと動きを減らす設定、印刷・本の形、ctx.cast、動画のキャラクターなし、帯と進み具合の線
  ['test-speakers-edit', ['tools/test-speakers-edit.mjs']],   // 編集アプリの台本の欄の話者（選ぶ・足す・名前を変える）
  ['test-speakers-view', ['tools/test-speakers-view.mjs']],   // 話者の名前（字幕・発表者ビュー・台本で読む。format spec §8.2、Player P3）
  ['test-cast-player', ['tools/test-cast-player.mjs', path.join(tmp, 'cast-player')]],
  // 印刷でも章の扉（sec）の背景が落ちない（backlog #57）：print の媒体の print-color-adjust・背景色、背景のグラフィックなしの pdf の画素
  ['test-print-backgrounds', ['tools/test-print-backgrounds.mjs', path.join(tmp, 'print-backgrounds')]],
  // 印刷の pdf のページ数がスライド数ちょうど（backlog #162：#deck-live などの sr-only が最後のページの後ろに空白ページを作っていた）
  ['test-print-pages', ['tools/test-print-pages.mjs', path.join(tmp, 'print-pages')]],
  // 切れる字・外に出る字（backlog #52）と、ブラウザ版の品質チェックがコマンド版と同じ体裁の検査を使うこと（#51）
  ['test-check-overflow', ['tools/test-check-overflow.mjs', path.join(tmp, 'check-overflow')]],
  // 本文の字数（bodyLong）と本文の箱の広さ（bodyAreaMoved）の境目：式・コード・縦組み・英語の語数・ファイルの CSS で広げた本文の箱
  ['test-check-body-length', ['tools/test-check-body-length.mjs']],
  ['test-check-svg-overlap', ['tools/test-check-svg-overlap.mjs', path.join(tmp, 'check-svg-overlap')]],
  // 描いた図の形の点検（backlog #201、R-geometry）：パーツの印（data-part）を測る 4 つの警告・余裕・縁取り・ひし形・2 本の線・@ の端・縦書き
  ['test-geometry-check', ['tools/test-geometry-check.mjs']],
  // パーツの直下の <svg> が要素の箱から出る（partSvgOut、backlog #208）：作業フォルダのパーツの大きさのない <svg> は警告、大きさを付けた <svg> は出ない
  ['test-part-svg-out', ['tools/test-part-svg-out.mjs']],
  // 試用の教材で品質チェックが見逃したもの（handoff Issue #40）：横並び（.cols）の列からはみ出す式（colOverflow）と、パーツが ctx.report("range", …) で知らせた範囲の外の値（compReport）
  ['test-check-gaps', ['tools/test-check-gaps.mjs']],
  // 品質チェックのコマンド版と編集アプリが同じ指摘を出すこと（v0.6.9：英語の教材に残った $…$ の rawMath が編集アプリに出なかった）。
  // コマンド版だけのものは kit/core/check-parity.mjs の CLI_ONLY（わけを 1 行）。編集アプリを組んで配り、修正依頼に rawMath が入ることも
  ['test-check-parity', ['tools/test-check-parity.mjs', path.join(tmp, 'check-parity')]],
  // 章の扉の h2（#128）と、字と地のコントラストの警告
  ['test-check-contrast', ['tools/test-check-contrast.mjs', path.join(tmp, 'check-contrast')]],
  // テーマの色の語彙の外の色（format spec §8.4、R-colors）：じかに書いた色と、相対色の構文で色相を変えた色の colorOutside。var(--lit)・color-mix() の役割は許す
  ['test-check-colors', ['tools/test-check-colors.mjs', path.join(tmp, 'check-colors')]],
  // 同梱のテーマ（#129）とペンの色（#132）：テーマごとに見本を組み、品質チェック・役割の色のコントラストと色覚の模擬・ペンの 3 色の地の上の比と差・形の断片
  ['test-themes', ['tools/test-themes.mjs', path.join(tmp, 'themes'), '--shots', path.join(tmp, 'themes-shots')]],
  // 選べる字体（#133）：選んだ字体だけが入る・英語の斜体・fontNotEmbedded
  ['test-fonts', ['tools/test-fonts.mjs', path.join(tmp, 'fonts')]],
  // 字の絞り込み（wasm、#178 (4)）：同じ字なら同じバイト・縦書きの機能・unicode-range は使う字だけ・RFN の字体は絞らない・字の範囲の点検
  ['test-font-subset', ['tools/test-font-subset.mjs', path.join(tmp, 'font-subset')]],
  ['test-check-status', ['tools/test-check-status.mjs', path.join(tmp, 'check-status')]],
  // 品質チェックの決まりの台帳（#202）：どの code もちょうど 1 つの決まりに入る・checked／excused／skipped／failed・incomplete（ブラウザなし）
  ['test-check-rules', ['tools/test-check-rules.mjs']],
  ['test-browser-errors', ['tools/test-browser-errors.mjs']],
  ['test-examples-cache', ['tools/test-examples-cache.mjs']],
  // 種をまいた教材（#202）：決まりの 1 つずつに入れた誤りを、品質チェックが本当に見つけるか（ヘッドレス Chrome）
  ['test-seeded-defects', ['tools/test-seeded-defects.mjs']],
  // 本文の釣り合い（R-balance の段 1、balance。情報だけで、修正依頼に入らない）
  ['test-check-fill', ['tools/test-check-fill.mjs', path.join(tmp, 'check-fill')]],
  // 同じ重さの短い要点だけの本文の提案（backlog #189、cardsHint。情報だけで、修正依頼に入らない）
  ['test-check-cards-hint', ['tools/test-check-cards-hint.mjs', path.join(tmp, 'check-cards-hint')]],
  // 予想（m-predict）の答えが数の棒と同時に開く（predictAnswerWithCount）・steps が小さく答えが出ない（predictAnswerNeverShown）。R-steps の警告。コマンド版と編集アプリで同じ関数、修正依頼に入る
  ['test-check-predict', ['tools/test-check-predict.mjs', path.join(tmp, 'check-predict')]],
  // 同じ状態を 2 回描いた画面の比べ方（kit/render-compare.mjs）：部品の DOM が同じなら縁の少しの揺れは許し、DOM の違い・大きな違いは失敗。品質チェックの D も
  ['test-render-compare', ['tools/test-render-compare.mjs', path.join(tmp, 'render-compare')]],
  // 動画の音声（render.mjs）：5 段階のチャープを --full で書き出し、継ぎ目の誤差 1 標本以内・跳びなし・積み上げた時間と 1 ms 以内・章とクリップの区間・背景の音楽。ffmpeg がなければ書き出しの部分を飛ばす（CI では tier2 が必ず走らせる）
  ['test-render-audio', ['tools/test-render-audio.mjs', path.join(tmp, 'render-audio')]],
);
Object.assign(needs, { 'check kokugo': 'build kokugo' });
// チャットの AI との行き来：指示（docs/authoring-with-llms*.md・docs/llm-parts/・kit/core/llm-pack-data.mjs）が材料と同じか・大きさ、取り出し・id・修正依頼・読みの検査・見本の取り込みと品質チェックの穴
// （編集アプリの貼り付けと修正依頼は test-app の中の tools/test-app-llm.mjs）
steps.push(
  ['llm guide', ['tools/make-llm-guide.mjs', '--check']],
  ['test-llm', ['tools/test-llm.mjs', path.join(tmp, 'llm')]],
  // 外から使われる口の形（check --json・buildFixRequest・buildPack・llm-import）を写し（tools/fixtures/api-shapes.json）と比べる
  ['test-api-shapes', ['tools/test-api-shapes.mjs', path.join(tmp, 'api-shapes')]],
  ['test-shape', ['tools/test-shape.mjs', path.join(tmp, 'shape')]],
);
// 段階の音声（編集アプリの音声の板）：後処理を tts/core.py と比べる・MP3・読み辞書・記録と古さ・段 A（ブラウザなし）と、
// 偽のマイクと差し替えの TTS で音声の板（録音・使う・古い・作り直し・段 A の保存・TTS の窓）
steps.push(
  ['test-audio-core', ['tools/test-audio-core.mjs', path.join(tmp, 'audio-core')]],
  ['test-audio', ['tools/test-audio.mjs', path.join(tmp, 'audio')]],
  // Colab 往復 TTS（WebGPU のない PC）：tts-job.json の書き出し・zip の取り込み（一致・印付き・別の教材・敵対の zip）・段 A の保存（単体の検査は test-colab）
  ['test-colab-app', ['tools/test-colab-app.mjs', path.join(tmp, 'colab-app')]],
  // 録音モード（app/rec-mode.js）：偽のマイクで、キーボードだけの録音・C の cue・取り直し・読み上げの知らせ（cue の計算は単体の test-rec-core）
  ['test-recording', ['tools/test-recording.mjs', path.join(tmp, 'recording')]],
  // 読み上げで聞く（端末の声。format spec §5.6）：読む文（読み・読み辞書・join-num-counter）・端末の中の声だけ・再生器の帯と札・進むと止める・
  // 動画のモードとタイムラインと (i, k, t) が変わらない・ファイルに何も書かない（再生器と編集アプリの音声の板。speechSynthesis は差し替え）
  ['test-read-aloud', ['tools/test-read-aloud.mjs', path.join(tmp, 'read-aloud')]],
  // egatari.json のほかの作り手の項目（format spec §3.3）：Studio のどの書き込み（書き出し・展開・段 A の保存・新しい教材・添付と授業の部屋の板・
  // テーマを更新・--update-themes・portable attach）でもバイトのまま残る（kit/core/config-file.mjs の updateConfig）
  ['test-config-preserve', ['tools/test-config-preserve.mjs', path.join(tmp, 'config-preserve')]],
);

// 印もなく、どの段の引数にも出てこない試験のファイルがあれば、走らせずに失敗する
const listed = new Set(steps.flatMap(([, argv]) => argv).filter((a) => /^tools\/test-.+\.mjs$/.test(a)).map((a) => a.slice('tools/'.length)));
const orphans = testFiles.filter((f) => !markOf(f) && !listed.has(f));
if (orphans.length) {
  console.error(`test-all: these tests are not run: ${orphans.join(', ')}\n  add "// test-all: unit" near the top (no arguments, no browser), a step in tools/test-all.mjs, or "// test-all: part of <step>" when another test imports it`);
  fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}

// ---- 同時に走らせるときの決まり（--jobs 1 では使わない）
// 時間の目安（秒）：長い段から先に始め、最後に長い段が 1 つだけ残らないように。windows-latest の main の CI（run 41300438072）の値。
// 載っていない段は HINT_DEFAULT_S。目安が外れても結果は変わらない（終わる時刻が変わるだけ）
const HINT_DEFAULT_S = 8;
// test-app は 3 段に分けたとき（v0.6.15、handoff Issue #10）に、2 段の 222 秒ずつを手元で測った割合（1/3：139 秒・2/3：165 秒のうちサンプルを組むのが約 74 秒・3/3：113 秒。サンプルは同じ回のほかの段と分け合うので、組み済みとして）で分けた
const HINT_S = {
  'test-app 1/3': 175, 'test-app 2/3': 130, 'test-app 3/3': 140, 'test-pack-catalogue': allParts ? 300 : 5, 'test-components 1/2': 198, 'test-components 2/2': 189, 'test-components': 40, 'test-step-reset': allParts ? 137 : 40, 'test-play': 129, 'test-recording': 113, 'test-theme-switch': 107,
  'test-presenter-exit': 99, 'test-audio': 95, 'test-live': 73, 'test-attachments': 70, 'test-input-focus': 68, 'test-npm-pack': 66, 'test-tier-a': 63,
  'test-theme-metrics': 59, 'test-themes': 58, 'test-portable': 58, 'test-security': 56, 'test-check-svg-overlap': 47, 'test-layout-tate': 45, 'test-edit-modes': 44,
  'test-touch': 42, 'test-colab-app': 41, 'test-app-exported-marker': 39, 'test-app-drafts': 60, 'test-theme-version': 37, 'test-abcjs-browser': 37, 'test-app-save-rebuild': 35, 'test-app-mp4': 30, 'test-app-copyshot': 30, 'test-app-part-request': 25, 'test-render-audio': 35,
  'test-check-overflow': 33, 'test-check-parity': 30, 'test-dev-server': 33, 'test-a11y': 30, 'check kokugo': 30, 'test-parts-host': 30, 'test-links': 29, 'test-config-preserve': 28,
  'test-app-player-change': 27, 'test-app-file-info': 60, 'test-app-double-open': 45, 'test-app-focus': 60, 'test-bar-hint': 26, 'test-page-number': 23, 'test-yanked': 26, 'test-llm': 26, 'test-live-results': 25, 'test-app-earlier': 24, 'test-exported-from': 24,
  'test-controls': 24, 'test-read-aloud': 24, 'test-file-shape': 23, 'test-viewer-input-browser': 21, 'test-extlinks': 21, 'test-shape': 20, 'test-ref-voice': 20,
  'test-colab': 17, 'test-blackout': 17, 'test-ink-comments': 16, 'check tmlr2026': 16, 'test-tools': 16, 'test-preview': 15, 'test-embed': 15, 'check pitch': 15, 'test-favicon': 12,
  'test-sheet': 12, 'test-redact-cli': 60, 'test-presenter-screen': 25, 'test-extension-versions': 10, 'test-mount-hidden': 10, 'test-forward-compat': 45, 'test-sync-fallback': 30,
};
// 先に終わっていなければならない段（needs のほかに）。引数に組んだデッキ（examples/*/out/deck.html）があれば、それを組む段も自動で足す
const after = {
  // examples/minimal を out/ ごと写す（build minimal が書いている途中の out/deck.html を写さないように）
  'test-live': ['build minimal'], 'test-play': ['build minimal'],
};
// 重ならないように走らせる組（同じ名前の組の段は同時に走らない）：同じファイルを書き換える段
const lock = {
  // 国語の見本：--portable は原稿のフォルダの egatari.json に docId を書くことがあり、組む・検査する段がそれを読む
  'build kokugo': 'examples/kokugo-kanbun', 'build kokugo portable': 'examples/kokugo-kanbun', 'check kokugo': 'examples/kokugo-kanbun',
};
const builtBy = new Map([[MIN, 'build minimal'], [TMLR, 'build tmlr2026']]);
const depsOf = (name, argv) => [...new Set([needs[name], ...(after[name] || []), ...argv.map((a) => builtBy.get(a))].filter(Boolean))];
// メモリを多く使う段（ブラウザのページをいくつも開く・子のプロセスで品質チェックを並べる）。macOS の CI（3 vCPU・7 GB）で 2 つが重なると、
// どちらも 3 倍近く遅くなり（test-app 340 → 1300 s、test-pack-catalogue 200 → 830 s。14 GB の runner では重なっても 390〜450 s）、
// 段の上限で止められ、runner が応答をなくして job ごと落ちたこともある（run 41795793989 の 2 回目）。少ないメモリの機械ではこれらを重ねない
// 代表のパーツだけのとき（handoff #123）は、test-pack-catalogue（ブラウザを使わない）・test-step-reset・test-components（1 段）は重くない
const HEAVY = new Set(['test-app 1/3', 'test-app 2/3', 'test-app 3/3', ...(allParts ? ['test-pack-catalogue', 'test-components 1/2', 'test-components 2/2', 'test-step-reset'] : [])]);
const heavyAlone = process.env.TEST_HEAVY_ALONE ? process.env.TEST_HEAVY_ALONE === '1' : os.totalmem() < MEM_HEAVY_GIB * 2 ** 30;
const lockOf = (name) => lock[name] || (heavyAlone && HEAVY.has(name) ? 'memory' : null);
const isSerial = (name, argv) => argv.some((a) => /^tools\/test-.+\.mjs$/.test(a) && SERIAL.test(head40(a.slice('tools/'.length))));
// 始める順の重み：自分の目安に、自分を待つ段の重みの一番大きいものを足す（短い組み立ての段が、それを待つ長い段より後回しにならないように）
const weight = new Map();
const hintOf = (name) => {
  if (weight.has(name)) return weight.get(name);
  weight.set(name, 0);   // 循環しても止まるように
  const waiting = steps.filter(([n, argv]) => n !== name && depsOf(n, argv).includes(name)).map(([n]) => hintOf(n));
  const w = (HINT_S[name] ?? HINT_DEFAULT_S) + Math.max(0, ...waiting);
  weight.set(name, w);
  return w;
};

const STEP_TIMEOUT_S = Number(process.env.TEST_STEP_TIMEOUT_S) > 0 ? Number(process.env.TEST_STEP_TIMEOUT_S) : scaled(600000) / 1000;
// stream：出力をそのまま流す（--verbose・CI で、--jobs 1 のとき）。同時に走らせるときは流さず、終わってからまとめて出す
// メモリの見張り（CI で同時に走らせる段の数を決める材料）：5 秒ごとに使っている swap（macOS は sysctl vm.swapusage、Linux は /proc/meminfo）を読み、
// 一番多かったときに走っていた段を最後の一覧の後に出す。読めない OS（Windows）では空きのメモリ（os.freemem）だけ
const active = new Set();
const mem = { swap0: null, swapMax: -1, swapAt: '', freeMin: Infinity, freeAt: '' };
async function swapUsedMiB() {
  try {
    if (process.platform === 'darwin') {
      const { execFile } = await import('node:child_process');
      const out = await new Promise((res) => execFile('sysctl', ['-n', 'vm.swapusage'], (e, o) => res(e ? '' : o)));
      const m = /used = ([\d.]+)M/.exec(out);
      return m ? +m[1] : -1;
    }
    if (process.platform === 'linux') {
      const t = fs.readFileSync('/proc/meminfo', 'utf8'), kb = (k) => +((new RegExp('^' + k + ':\\s+(\\d+)', 'm').exec(t) || [])[1] || 0);
      return (kb('SwapTotal') - kb('SwapFree')) / 1024;
    }
  } catch { /* 読めない */ }
  return -1;
}
const memTimer = setInterval(async () => {
  const names = [...active].join(', ');
  const free = os.freemem() / 2 ** 20;
  if (free < mem.freeMin) { mem.freeMin = free; mem.freeAt = names; }
  const sw = await swapUsedMiB();
  if (mem.swap0 === null) mem.swap0 = sw;
  if (sw > mem.swapMax) { mem.swapMax = sw; mem.swapAt = names; }
}, 5000);
memTimer.unref();
// メモリを多く使う段の V8 の上限（MB）。GitHub の macOS の runner（7 GB）では既定の上限が約 2 GB で、test-llm-guide-en は
// パーツ集のバージョンごとに指示を組んで比べるので、2.14 を足して上限に当たった（CI 44155905265、ローカルの最大は約 3.7 GB の RSS）
const HEAP_MB = { 'test-llm-guide-en': 3072 };
// Node 24 の process.exit() がまれに終わらない件を避ける（tools/node-exit-preload.mjs）。環境変数なので、試験が動かす node にも届く
const STEP_ENV = { ...process.env, NODE_OPTIONS: [process.env.NODE_OPTIONS, `--import=${pathToFileURL(path.join(ROOT, 'tools', 'node-exit-preload.mjs')).href}`].filter(Boolean).join(' ') };
function run(name, argv, stream = verbose) {
  return new Promise((resolve) => {
    const t0 = Date.now();
    active.add(name);
    if (HEAP_MB[name]) argv = [`--max-old-space-size=${HEAP_MB[name]}`, ...argv];
    const ch = spawn(process.execPath, argv, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], env: STEP_ENV });
    let out = '';
    ch.stdout.on('data', (d) => { out += d; if (stream) process.stdout.write(d); });
    ch.stderr.on('data', (d) => { out += d; if (stream) process.stderr.write(d); });
    // 1 つのテストが 10 分（遅い macOS の CI では TEST_STEP_TIMEOUT_S で延ばす）を超えたら止める（ブラウザが固まったとき）
    const timer = setTimeout(() => { out += `\n[test-all] timeout: killed after ${STEP_TIMEOUT_S} s\n`; ch.kill('SIGKILL'); }, STEP_TIMEOUT_S * 1000);
    ch.on('close', (code, sig) => { clearTimeout(timer); active.delete(name); resolve({ name, code: code ?? (sig ? 128 : 1), out, sec: (Date.now() - t0) / 1000 }); });
  });
}
// 選んだ段（--only・--platform・--skip-os-independent）と、それが待つ段（組み立て。needs・after・引数の組んだデッキ）
const testOf = (argv) => argv.find((a) => /^tools\/test-.+\.mjs$/.test(a));
const isPlatform = (argv) => { const t = testOf(argv); return !t || (argv.length === 1 && markOf(t.slice('tools/'.length)) === 'unit') || PLATFORM.test(head40(t.slice('tools/'.length))); };
const isOsIndependent = (argv) => { const t = testOf(argv); return !!t && OS_INDEPENDENT.test(head40(t.slice('tools/'.length))); };
const picked = (name, argv) => (!only || only.has(name) || only.has(name.replace(/ \d+\/\d+$/, ''))) && (!platformOnly || isPlatform(argv)) && !(skipOsIndependent && isOsIndependent(argv));
const chosen = new Set();
const choose = (name, argv) => {
  if (chosen.has(name)) return;
  chosen.add(name);
  for (const d of depsOf(name, argv)) { const st = steps.find(([n]) => n === d); if (st) choose(...st); }
};
// --shard K/N：選んだ段を目安の時間（HINT_S）で N 組に分け、K 組目とそれが待つ段だけを走らせる（CI の Linux の job を分けるため。handoff #80）。
// 長い順に、いま一番軽い組へ入れる。組み立ての段は、それを待つ段のある組のどれでも走る（同じ組み立てを 2 つの組で作ることがある）
const si = args.indexOf('--shard');
const shard = si >= 0 ? /^(\d+)\/(\d+)$/.exec(args[si + 1] || '') : null;
if (si >= 0 && !(shard && +shard[1] >= 1 && +shard[1] <= +shard[2])) { console.error('test-all: --shard needs K/N with 1 <= K <= N (e.g. --shard 1/2)'); process.exit(2); }
const pickedSteps = steps.filter(([name, argv]) => picked(name, argv));
let mine = pickedSteps;
if (shard) {
  const n = +shard[2], load = Array(n).fill(0), bin = new Map();
  const cost = (name) => HINT_S[name] ?? HINT_DEFAULT_S;
  for (const [name] of [...pickedSteps].sort((x, y) => cost(y[0]) - cost(x[0]) || steps.indexOf(x) - steps.indexOf(y))) {
    const k = load.indexOf(Math.min(...load));
    bin.set(name, k); load[k] += cost(name);
  }
  mine = pickedSteps.filter(([name]) => bin.get(name) === +shard[1] - 1);
  console.log(`test-all: shard ${shard[1]}/${n}: ${mine.length} of ${pickedSteps.length} selected steps (estimated ${load.map((l) => Math.round(l)).join(' / ')} s of step time)`);
}
for (const [name, argv] of mine) choose(name, argv);
const selected = (name) => chosen.has(name);
// --list（--only・--platform・--skip-os-independent があれば、選んだ段だけ）
if (args.includes('--list')) {
  for (const [name, argv] of steps) if (selected(name)) console.log(`${name}\tnode ${argv.map((a) => a.split(tmp).join('<tmp>')).join(' ')}`);
  if (!process.env.MOTION_TEST_ARTIFACTS) fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(0);
}
// 失敗したテストの出力を見せる（check は長いので、エラーの行と最後の行だけ）
function showFailure(name, r) {
  const lines = r.out.trimEnd().split('\n');
  const shown = name.startsWith('check ') ? lines.filter((l) => /\[エラー\]|^■|^エラー|Error|error/.test(l)) : lines;
  console.log(shown.slice(-80).map((l) => '    | ' + l).join('\n'));
}

const results = [];
const byName = new Map();
const wall0 = Date.now();
if (jobs === 1) {
  // 今までどおり：表の順に 1 つずつ
  for (const [name, argv] of steps) {
    if (!selected(name)) continue;
    const dep = needs[name];
    if (dep && byName.has(dep) && byName.get(dep).code !== 0) {
      const r = { name, code: -1, out: `skipped: ${dep} failed`, sec: 0 };
      results.push(r); byName.set(name, r); console.log(`SKIP ${name} (${dep} failed)`);
      continue;
    }
    const tty = !verbose && process.stdout.isTTY;
    if (tty) process.stdout.write(`.... ${name}`);
    else console.log(`\n==== ${name}: node ${argv.join(' ')}`);
    const r = await run(name, argv);
    results.push(r); byName.set(name, r);
    const tag = r.code === 0 ? 'PASS' : 'FAIL';
    if (tty) process.stdout.write(`\r${tag} ${name} (${r.sec.toFixed(1)} s)\n`);
    else if (!verbose) console.log(`${tag} ${name} (${r.sec.toFixed(1)} s)`);
    else console.log(`==== ${tag} ${name} (${r.sec.toFixed(1)} s)`);
    if (r.code !== 0 && !verbose) showFailure(name, r);
  }
} else {
  // 同時に走らせる：まず時間に敏感でない段を長い順に jobs 本まで（after の段が終わり、同じ lock の段が走っていないもの）、
  // そのあと時間に敏感な段（serial）を、何も同時に走らせずに表の順に 1 つずつ
  const order = new Map(steps.map(([name], i) => [name, i]));
  const todo = steps.filter(([name]) => selected(name)).map(([name, argv]) => ({ name, argv, serial: isSerial(name, argv), deps: depsOf(name, argv).filter((d) => d !== name && selected(d)) }));
  // 時間に敏感な段を待つ段も、最後の 1 つずつの組に入れる
  for (let more = true; more;) { more = false; for (const s of todo) if (!s.serial && s.deps.some((d) => todo.find((x) => x.name === d)?.serial)) { s.serial = true; more = true; } }
  const parallel = todo.filter((s) => !s.serial).sort((a, b) => hintOf(b.name) - hintOf(a.name) || order.get(a.name) - order.get(b.name));
  const serialSteps = todo.filter((s) => s.serial);
  console.log(`test-all: ${parallel.length} steps with --jobs ${jobs} (longest first), then ${serialSteps.length} timing-sensitive steps one at a time (${os.availableParallelism ? os.availableParallelism() : os.cpus().length} CPUs, ${Math.round(os.totalmem() / 2 ** 30)} GiB)`);
  const report = (s, r) => {
    const tag = r.code === 0 ? 'PASS' : 'FAIL';
    if (verbose) {
      // 終わってから、その段の出力をまとめて（ほかの段の出力と混ざらないように）
      console.log(`\n==== ${s.name}: node ${s.argv.join(' ')}`);
      if (r.out) process.stdout.write(r.out.endsWith('\n') ? r.out : r.out + '\n');
      console.log(`==== ${tag} ${s.name} (${r.sec.toFixed(1)} s)`);
    } else {
      console.log(`${tag} ${s.name} (${r.sec.toFixed(1)} s)`);
      if (r.code !== 0) showFailure(s.name, r);
    }
  };
  const skipIfDepFailed = (s) => {
    const dep = needs[s.name];
    if (!(dep && byName.has(dep) && byName.get(dep).code !== 0)) return false;
    const r = { name: s.name, code: -1, out: `skipped: ${dep} failed`, sec: 0 };
    results.push(r); byName.set(s.name, r); console.log(`SKIP ${s.name} (${dep} failed)`);
    return true;
  };
  const running = new Map();   // 名前 → Promise
  const held = new Set();      // 走っている段の lock
  const pending = [...parallel];
  while (pending.length || running.size) {
    let started = false;
    while (running.size < jobs) {
      const i = pending.findIndex((s) => s.deps.every((d) => byName.has(d)) && !(lockOf(s.name) && held.has(lockOf(s.name))));
      if (i < 0) break;
      const [s] = pending.splice(i, 1);
      if (skipIfDepFailed(s)) { started = true; continue; }
      const lk = lockOf(s.name); if (lk) held.add(lk);
      // CI では始めたことも 1 行（job ごと止められたとき、どの段が走っていたか分かるように）
      if (verbose) console.log(`.... start ${s.name}`);
      running.set(s.name, run(s.name, s.argv, false).then((r) => {
        running.delete(s.name); if (lk) held.delete(lk);
        results.push(r); byName.set(s.name, r); report(s, r);
      }));
      started = true;
    }
    if (running.size) await Promise.race(running.values());
    else if (!started && pending.length) {
      // 先に終わるべき段が表にない（--only で外した）など、走らせられない段が残った
      for (const s of pending.splice(0)) { const r = { name: s.name, code: 1, out: `not run: waits for ${s.deps.filter((d) => !byName.has(d)).join(', ')}`, sec: 0 }; results.push(r); byName.set(s.name, r); report(s, r); }
    }
  }
  for (const s of serialSteps) {
    if (skipIfDepFailed(s)) continue;
    // ほかに何も走っていないので、--verbose・CI では出力をそのまま流す（固まったときに途中まで見えるように）
    if (verbose) console.log(`\n==== ${s.name}: node ${s.argv.join(' ')}`);
    const r = await run(s.name, s.argv, verbose);
    results.push(r); byName.set(s.name, r);
    if (verbose) console.log(`==== ${r.code === 0 ? 'PASS' : 'FAIL'} ${s.name} (${r.sec.toFixed(1)} s)`);
    else report(s, r);
  }
  // 一覧は表の順に
  results.sort((a, b) => order.get(a.name) - order.get(b.name));
}
const wall = (Date.now() - wall0) / 1000;
// --only の名前がどの段にも当たらなかった
if (!results.length) {
  console.log(`test-all: no steps matched --only ${[...only || []].join(',')} (node tools/test-all.mjs --list prints the step names)`);
  if (!process.env.MOTION_TEST_ARTIFACTS) fs.rmSync(tmp, { recursive: true, force: true });
  process.exit(1);
}

const w = Math.max(...results.map((r) => r.name.length));
console.log('\n' + 'test'.padEnd(w) + '  result  time');
console.log('-'.repeat(w) + '  ------  ------');
for (const r of results) console.log(r.name.padEnd(w) + '  ' + (r.code === 0 ? 'PASS  ' : r.code === -1 ? 'SKIP  ' : 'FAIL  ') + '  ' + (r.sec.toFixed(1) + ' s').padStart(6));
const bad = results.filter((r) => r.code !== 0);
// 時間の一覧（遅い順と合計）。失敗していても出す。GITHUB_STEP_SUMMARY があれば markdown の表も足す
const timed = results.filter((r) => r.code !== -1).sort((a, b) => b.sec - a.sec);
const total = results.reduce((s, r) => s + r.sec, 0);
console.log('\nduration summary (slowest first)');
const tw = Math.max(5, ...timed.map((r) => r.name.length));
for (const r of timed) console.log(`  ${r.name.padEnd(tw)}  ${(r.sec.toFixed(1) + ' s').padStart(8)}${r.code === 0 ? '' : '  FAIL'}`);
console.log(`  ${'total'.padEnd(tw)}  ${(total.toFixed(1) + ' s').padStart(8)}  (${(total / 60).toFixed(1)} min)`);
// 同時に走らせたときは、かかった時間（壁の時計）も
if (jobs > 1) console.log(`  ${'wall'.padEnd(tw)}  ${(wall.toFixed(1) + ' s').padStart(8)}  (${(wall / 60).toFixed(1)} min, --jobs ${jobs}${heavyAlone ? ', memory-heavy steps one at a time' : ''})`);
const memLine = `memory: ${Math.round(os.totalmem() / 2 ** 20)} MiB in all; lowest free ${Number.isFinite(mem.freeMin) ? Math.round(mem.freeMin) + ' MiB' : '?'} (while ${mem.freeAt || '-'})`
  + (mem.swapMax >= 0 ? `; swap used at most ${Math.round(mem.swapMax)} MiB, ${Math.round(mem.swapMax - mem.swap0)} MiB more than at the start (while ${mem.swapAt || '-'})` : '');
console.log('  ' + memLine);
if (process.env.GITHUB_STEP_SUMMARY) {
  try {
    const md = [`### test-all durations (${process.platform}, node ${process.versions.node})`, '', '| test | result | seconds |', '|---|---|---:|',
      ...timed.map((r) => `| ${r.name} | ${r.code === 0 ? 'PASS' : 'FAIL'} | ${r.sec.toFixed(1)} |`), `| **total** | | **${total.toFixed(1)}** |`, ...(jobs > 1 ? [`| **wall (--jobs ${jobs})** | | **${wall.toFixed(1)}** |`] : []), '', memLine, '', setLine.replace(/^test-all: /, ''), '', partsLine.replace(/^test-all: /, ''), ''].join('\n');
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, md + '\n');
  } catch (e) { console.log(`(could not write GITHUB_STEP_SUMMARY: ${e.message})`); }
}
console.log(`\n${results.length - bad.length}/${results.length} passed` + (bad.length ? `; failed: ${bad.map((r) => r.name).join(', ')}` : ''));
console.log(`artifacts: ${tmp}`);
process.exit(bad.length ? 1 : 0);
