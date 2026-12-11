// 生の読み取りの見張り（npm test の単体の検査）：リポジトリのコードから、上限つきの読み取りの口（kit/bounded-read.mjs・app/bounded-read.js）を
// test-all: unit（tools/test-all.mjs が見つけて、引数なしで走らせる）
// 通さない読み取り（readFileSync・fs.readFile・readSync・createReadStream・File/Response の text()・arrayBuffer()・bytes()・blob()・json()・
// FileReader・getReader() など）を探し、下の許し（ALLOW）にないものが 1 つでもあれば失敗する
//   node tools/test-raw-reads.mjs
// 信頼しないデータ（原稿のフォルダ・作業場所・持ち運べる 1 ファイル・選んだファイル）は、どれも上限つきの読み取りの口を通して読む（SECURITY.md）。
// 許すのは、リポジトリの中の決まったファイル（実行系・KaTeX・字・package.json）だけを読むもの、試験、ブラウザの記録（console の text()）など。
// 許しの 1 つ 1 つに理由を書く。許しのどれにも当たらない呼び出しを足すと、この試験が失敗する（許すなら理由を添えてここに足す）。
// 使われなくなった許しも失敗にする（許しを古いまま残さない）
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

// 生の読み取りの形
const RAW = /\breadFileSync\b|\breadFile\b|\breadv?Sync\b|\bfs\.read\(|\bcreateReadStream\b|\bopenAsBlob\b|\.text\(\)|\.arrayBuffer\(\)|\.bytes\(\)|\.blob\(\)|\.json\(\)|\bFileReader\b|\.getReader\(\)|\.stream\(\)/g;

// 見ないもの：上限つきの読み取りの口そのもの、写し（vendor/）・依存・組んだもの、試験（試験は自分で作ったファイルと試験用のデータだけを読む）
const SKIP = [
  /^kit\/bounded-read\.mjs$/,          // 上限つきの読み取りの口（Node）：ここだけが readSync で読む
  /^app\/bounded-read\.js$/,           // 上限つきの読み取りの口（ブラウザ）：ここだけが File.arrayBuffer() を呼ぶ
  /^vendor\//, /^lab\/vendor\//, /^node_modules\//, /^dist\//,   // 写し・依存・組んだもの（このリポジトリのコードでない）
  /^tools\/test-[^/]*\.mjs$/,          // 試験：自分で作った一時のファイルと、リポジトリの試験用のデータ・examples だけを読む
  /^tools\/test-raw-reads\.mjs$/,      // この試験（形を文字列に持つ）
  /^relay\/test\//,                    // 中継の試験：中継の Worker が返した答えと、relay/ の設定のファイルだけを読む
];

// 許し：[ファイル, その行に含まれる文字列, 理由]
const ALLOW = [
  // 「こんなパーツが欲しい…」の中継（relay/。Cloudflare Worker）
  ['relay/src/index.js', 'const reader = request.body.getReader();', '中継の上限つきの読み取りの口（readCapped）：BODY_MAX_BYTES を越えたところで読むのをやめる'],
  ['relay/src/index.js', 'const data = await res.json();', '中継：GitHub の API の答え（Issue を作った結果。html_url と number だけを使い、形を確かめる）'],
  ['relay/src/turnstile.js', 'data = await res.json();', '中継：Cloudflare の siteverify の答え（egatari/live と同じ）'],
  ['relay/src/widget.js', 'try { data = await res.json(); } catch { data = null; }', '中継の確認の枠：同じ origin の中継の答え（url と error だけを使う）'],
  ['tools/examples-portable.mjs', "JSON.parse(fs.readFileSync(file, 'utf8'))", 'サンプルの組み立て：リポジトリの examples/<名前>/sample.json を読む（backlog #130）'],
  ['tools/examples-portable.mjs', 'readFileSync(path.join(path.dirname(path.dirname(fileURLToPath(import.meta.url)))', 'サンプルの組み立て：リポジトリの components2.lock.json と、写した manifest（パーツの札と段）を読む'],
  ['tools/examples-portable.mjs', 'h.update(fs.readFileSync(abs))', '組んだサンプルの置き場の鍵：リポジトリの examples/・kit/・vendor/・themes/・package-lock.json の中身の sha256（試験の間だけ）'],
  ['tools/examples-portable.mjs', "JSON.parse(fs.readFileSync(path.join(cached, 'list.json'), 'utf8'))", '組んだサンプルの置き場（EGATARI_EXAMPLES_CACHE。この回の試験が自分で書いた一時のフォルダ）の一覧を読む'],
  ['tools/examples-portable.mjs', "fs.readFileSync(path.join(copy, 'deck.html'), 'utf8')", 'サンプルの組み立て：自分で作った一時の写しの deck.html から、縦書きと投票の id（ラベル）を読む'],
  ['tools/theme-thumbs.mjs', 'readFileSync', 'テーマのサンプルの絵（#28）：リポジトリの examples/parts-showcase/SOURCE.json、app/theme-thumbs/index.json と、その絵（1 枚 30 KB まで）を読む'],
  ['tools/examples-sync.mjs', 'readFileSync', 'サンプルの写し：リポジトリの examples/ の index.json・SOURCE.json・写したファイル、egatari.org の lessons.json と covers（管理者が指す、手元の決まったコミットの写し）を読む'],
  ['tools/example-covers.mjs', 'readFileSync', 'サンプルのサムネイル：リポジトリの examples/ のファイルと _covers、管理者が指すサイトと選んだ絵のフォルダの webp を読む（ハッシュと写し）'],
  ['tools/clean-env.mjs', "JSON.parse(fs.readFileSync(path.join(src, 'egatari.json'), 'utf8')).componentsCatalogue", 'まっさらな環境の試験：リポジトリのサンプルの egatari.json から、パーツライブラリの選択だけを読む'],
  ['tools/build-book-tools.mjs', 'fs.readFileSync(OUT)', '本文の道具の生成物：リポジトリの kit/vendor/book-tools.mjs を作り直したバイトと比べる'],
  ['tools/play-tap-measure.mjs', "JSON.parse(fs.readFileSync(cfg, 'utf8'))", 'Egatari Viewer の押しの計測：自分で作った一時の作業フォルダの設定のファイルを読む'],
  ['tools/play-tap-measure.mjs', "matchAll(/<section class=", 'Egatari Viewer の押しの計測：自分で作った一時の作業フォルダの deck.html から、スライドの id（鍵）を読む'],
  ['tools/play-tap-measure.mjs', "r.end(fs.readFileSync(f))", 'Egatari Viewer の押しの計測：自分で組んだ _play/ のファイルを配る（試験のサーバー）'],
  ['tools/audit-check.mjs', "JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).version", 'npm audit の例外の期限：リポジトリの package.json（版）を読む'],
  ['tools/hostile-book.mjs', "edit(fs.readFileSync(f, 'utf8')", '試験用の人から届いた本：試験が一時のフォルダに写した見本（tools/fixtures/article-book）の章を読む'],
  ['tools/font-subset-bundle.mjs', "fs.readFileSync(path.join(WOFF2_DIR, 'build', name), 'utf8')", '字の切り出しの道具の組み立て：node_modules の wawoff2 の決まった束（compress_binding.js・decompress_binding.js）を読む'],
  ['tools/font-subset-bundle.mjs', "contents: fs.readFileSync(a.path), loader: 'binary'", '字の切り出しの道具の組み立て：node_modules の harfbuzzjs の wasm（決まったファイル）を読む'],
  ['tools/font-subset-bundle.mjs', "JSON.parse(fs.readFileSync(path.join(path.dirname(HB_WASM), '..', 'package.json'), 'utf8')).version", '字の切り出しの道具の組み立て：harfbuzzjs と wawoff2 の package.json（版を注記に書く）を読む'],
  ['tools/build-play.mjs', "JSON.parse(fs.readFileSync(rel('package.json'), 'utf8'))", 'Egatari Viewer の組み立て：リポジトリの package.json（版）を読む'],
  ['tools/build-play.mjs', "fs.readFileSync(rel('play', 'lesson-shim.js'), 'utf8')", 'Egatari Viewer の組み立て：リポジトリの play/lesson-shim.js を読む'],
  ['tools/build-play.mjs', "files[f] = fs.readFileSync(rel('play', f))", 'Egatari Viewer の組み立て：リポジトリの play/ の決まったファイルを読む'],
  ['tools/build-play.mjs', "fs.readFileSync(rel('assets', 'logo', f))", 'Egatari Viewer の組み立て：リポジトリの assets/logo の画像を読む'],
  ['tools/build-play.mjs', "fs.readFileSync(rel('play', 'sw.js'), 'utf8')", 'Egatari Viewer の組み立て：リポジトリの play/sw.js を読む'],
  ['tools/build-play.mjs', "fs.readFileSync(rel('play', 'print-frame.js'), 'utf8')", 'Egatari Viewer の組み立て：リポジトリの play/print-frame.js（メモの PDF の印刷の枠の仲立ち）を読む'],
  ['tools/bun-check.mjs', 'const a = fs.readFileSync(file);', 'Bun の確かめ（CI の bun ジョブ）：自分で作った一時のフォルダで Node が組んだ出力を読んで比べる'],
  ['tools/bun-check.mjs', 'eq(fs.readFileSync(out));', 'Bun の確かめ：同じフォルダで Bun が組んだ out/deck.html を読んで比べる'],
  ['tools/bun-check.mjs', 'eq(fs.readFileSync(path.join(deck, f)));', 'Bun の確かめ：同じフォルダで Bun が組んだ .ega.html を読んで比べる'],
  ['kit/build.mjs', "fs.readFileSync(path.join(ROOT, 'package.json')", 'リポジトリの package.json（版）を読む'],
  ['bin/egatari.mjs', "JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'))", 'egatari コマンド：自分の包みの package.json（版と engines）を読む'],
  ['tools/redact.mjs', "fs.readFileSync(path.join(ROOT, 'kit', 'core', 'redact.mjs'), 'utf8')", 'egatari redact（handoff #141）：自分の包みの kit/core/redact.mjs の字を読み、ブラウザのページに入れる'],
  ['kit/core/redact.mjs', 'new Uint8Array(await blob.arrayBuffer())', '画像の一部を隠す（handoff #141）：自分で canvas から書き出した画像の Blob（大きさは元の画像の画素の数で決まる）を読む'],
  ['bin/egatari.mjs', "'instruction-version.json'", 'egatari doctor：自分の包みの kit/instruction-version.json（指示の版）を読む'],
  ['bin/egatari.mjs', "try { t = fs.readFileSync(f, 'utf8'); }", 'egatari doctor：利用者が入れたスキルの SKILL.md を読んで指示の版の行を拾う（読むだけ・先頭の数 KB で足りるが、大きさの上限は SKILL.md の通常の大きさ）'],
  ['kit/font-subset.mjs', "JSON.parse(fs.readFileSync(path.join(path.dirname(HB_WASM), '..', 'package.json'), 'utf8'))", '字の切り出し：node_modules の harfbuzzjs の package.json（版を記録する）を読む'],
  ['kit/font-subset.mjs', 'fs.readFileSync(HB_WASM)', '字の切り出し：node_modules の harfbuzzjs の wasm（決まったファイル）を読む'],
  ['tools/fonts-vendor.mjs', "fs.readFileSync(path.join(src, `${w}${sfx}.css`))", '字の写し：node_modules の @fontsource の CSS を読む（開発者の道具）'],
  ['tools/fonts-vendor.mjs', "fs.readFileSync(path.join(src, 'files', m[1]))", '字の写し：その CSS が指す woff2 を読む（開発者の道具）'],
  ['tools/measure-text-band.mjs', "fs.readFileSync(path.join(NM, dir, 'files', f))", '図の字の範囲の測定（backlog #201、手で回す道具）：node_modules の @fontsource の woff2 を読む（開発者の道具）'],
  ['tools/fonts-vendor.mjs', "fs.readFileSync(path.join(src, 'LICENSE'))", '字の写し：@fontsource の LICENSE を読む（開発者の道具）'],
  ['tools/fonts-vendor.mjs', "JSON.parse(fs.readFileSync(path.join(src, 'package.json'), 'utf8'))", '字の写し：@fontsource の package.json（名前・版・ライセンス）を読む（開発者の道具）'],
  ['tools/fonts-vendor.mjs', "fs.readFileSync(path.join(OUT, rel)).equals(buf)", '字の写し：--check で fonts/@fontsource の写しと比べる（開発者の道具）'],
  ['kit/build.mjs', "liveRuntime(fs.readFileSync(path.join(KIT, 'core', 'live-policy.mjs'), 'utf8'), fs.readFileSync(path.join(KIT, 'live.js'), 'utf8'), opts)", 'リポジトリの授業の部屋の再生器（kit/live.js と kit/core/live-policy.mjs）を読む'],
  ['tools/live-fake-server.mjs', "JSON.parse(fs.readFileSync(path.join(PROTOCOL_DIR, 'fixtures',", '試験の部屋のサーバー：リポジトリの通信の約束の写し（vendor/）の試験用のデータを読む'],
  ['kit/build.mjs', 'update(fs.readFileSync(f))', 'リポジトリの fonts/ の TTF（字の絞り込みの鍵の hash）を読む'],
  ['server/dev.mjs', "fs.readFileSync(path.join(HERE, 'hints.js')", 'リポジトリの server/hints.js を読む'],
  ['server/dev.mjs', 'fs.createReadStream(file).pipe(res);', '外枠の部品（server/ の中の決まったファイル）を流す（serveFile。原稿のフォルダのファイルではない）'],
  ['server/dev.mjs', 'fs.createReadStream(file, { start: 0, end: st.size - 1 })', '原稿のフォルダのファイルを stat の大きさまで流す（中身をメモリに貯めない。通常のファイルだけ）'],
  ['server/shell.js', 'r.json()', '開発サーバー自身の API の答え（同じ origin・合言葉つき）'],
  ['app/lazy-fetch.js', 'await r.arrayBuffer()', 'アプリに同梱した字の分割ファイルを、アプリ自身の配信元から fetch する（取り直しつき。#68）'],
  ['tools/lint-terms.mjs', "fs.readFileSync(path.join(root, 'docs/terms.json'), 'utf8')", '画面の言葉の検査：リポジトリの用語集（docs/terms.json）を読む（開発者の道具）'],
  ['tools/lint-terms.mjs', "fs.readFileSync(extraAllow, 'utf8')", '画面の言葉の検査：--allow で渡したほかのリポジトリの許しの JSON を読む（開発者の道具。サイトの CI が渡す）'],
  ['tools/lint-terms.mjs', "fs.readFileSync(allowFile, 'utf8')", '画面の言葉の検査：リポジトリの docs/terms-allow.json を読む（開発者の道具）'],
  ['tools/lint-terms.mjs', "fs.readFileSync(path.join(root, file), 'utf8')", '画面の言葉の検査：リポジトリの画面のコード・docs・skills を読む（開発者の道具。原稿のフォルダは読まない）'],
  ['tools/i18n-pairs.mjs', "fs.readFileSync(path.join(root, f), 'utf8')", 'リポジトリの文書の組（X.md と X.ja.md。node_modules・vendor・out・dist の外）を読む（開発者の道具。原稿のフォルダは読まない）'],
  ['kit/check.mjs', 'm.text()', 'ブラウザの console の記録（Playwright の ConsoleMessage）。ファイルは読まない'],
  ['render/render.mjs', 'm.text()', 'ブラウザの console の記録（Playwright の ConsoleMessage）'],
  ['tools/smoke.mjs', 'm.text()', 'ブラウザの console の記録（Playwright の ConsoleMessage）'],
  ['examples/tmlr2026-calibration/scripts/shots_figs.mjs', 'm.text()', 'ブラウザの console の記録（Playwright の ConsoleMessage）'],
  ['lab/irodori.js', 'await hit.arrayBuffer()', '試験ページ：Cache Storage に自分で入れた重み（固定の Hugging Face の版）。読んだ後に期待の大きさと比べる'],
  ['lab/irodori.js', 'await res.arrayBuffer()', '試験ページ：固定の Hugging Face の版の重み・同梱の既定の声（自分の配信元）を fetch する'],
  ['kit/core/zip-read.mjs', 'ds.readable.getReader()', 'Colab の zip の展開：既に上限の内で読んだバイトを展開する DecompressionStream の出力（宣言の大きさを超えたら打ち切る）'],
  ['colab/irodori_node.mjs', 'fs.readFileSync(voice)', 'リポジトリの参照音声（lab/voices/）を Colab で読む'],
  ['tools/make-colab-notebook.mjs', "fs.readFileSync(OUT, 'utf8')", 'リポジトリの生成物（ノートブック）が作り直したものと同じかの確認'],
  ['tools/make-colab-notebook.mjs', "fs.readFileSync(VIDEO_OUT, 'utf8')", 'リポジトリの生成物（動画のノートブック）が作り直したものと同じかの確認'],
  ['tools/make-colab-notebook.mjs', "old = fs.readFileSync(p, 'utf8')", 'リポジトリの docs（<!-- colab-verified --> の記しを揃える）'],
  ['kit/core/attach-content.mjs', 'ds.readable.getReader()', '添付の中身の検査：既に上限の内で読んだバイトを展開する DecompressionStream の出力（展開した大きさを数えて上限で止める）'],
  ['lab/irodori.js', 'res.body.getReader()', '試験ページ：重みの fetch を読みながら進み具合を出す（content-length の大きさで確保）'],
  ['lab/irodori.js', 'await f.arrayBuffer()', '試験ページ：選んだ声のファイル。直前に File.size を、読んだ後に byteLength を 64 MiB と比べる（lab/ は app/ を読み込めない）'],
  ['tools/studio-icons.mjs', 'fs.readFileSync(', 'Studio のアイコン「す」を作る道具：リポジトリの assets/logo/studio/src/ の SVG・hand/ の手描きの絵と、このツールが書いたアイコン（--check）を読む'],
  ['tools/build-app.mjs', 'fs.readFileSync(', '編集アプリを組む：リポジトリの kit/・vendor/components/ と components.lock.json・themes/・app/・KaTeX・字を集める'],
  ['tools/spec-snapshot.mjs', 'fs.readFileSync(', '写した仕様の SOURCE.json（リポジトリの中の小さな JSON）を読む'],
  ['tools/catalog.mjs', "fs.readFileSync(file, 'utf8')", '部品庫の一覧を作る：リポジトリの vendor/components/ の README を読む'],
  ['tools/catalog.mjs', "fs.readFileSync(OUT, 'utf8')", '部品庫の一覧：作り直したものと比べるために、このツールが書く vendor/components/CATALOG.md を読む（--check）'],
  ['tools/make-llm-guide.mjs', "fs.readFileSync(rel(...p), 'utf8')", 'AI への指示を作る：リポジトリの tools/llm-guide/・docs/contract・vendor/components/ の README と index.js を読む（開発者の道具）'],
  ['tools/vendor-components.mjs', "fs.readFileSync(path.join(root, LOCK_FILE), 'utf8')", '部品庫の写しの一覧：リポジトリの components.lock.json を読む（開発者の道具と試験）'],
  ['tools/vendor-components.mjs', "fs.readFileSync(path.join(root, LOCK2_FILE), 'utf8')", '部品庫 2.0 の目録（CATALOG.md の 2.x の表）：リポジトリの components2.lock.json を素の JSON として読む（parts2.mjs を import すると parse5 を引き込むので避ける）'],
  ['tools/portable.mjs', "fs.readFileSync(path.join(root, LOCK_FILE), 'utf8')", '部品庫の照合：リポジトリの components.lock.json を読む（文書の部品は名前と sha256 で引くだけ。写しの index.js は readContained で読む）'],
  ['tools/themes-lock.mjs', 'fs.readFileSync(', '同梱のテーマの版の固定を確かめる道具：リポジトリの themes.lock.json・themes/・vendor/themes/ を読む'],
  ['kit/build.mjs', "parseThemesLock(fs.readFileSync(path.join(ROOT, THEMES_LOCK_FILE), 'utf8'))", 'リポジトリの themes.lock.json（同梱のテーマの版の固定）を読む'],
  ['tools/portable.mjs', "parseThemesLock(fs.readFileSync(path.join(root, THEMES_LOCK_FILE), 'utf8'))", 'リポジトリの themes.lock.json（同梱のテーマの版の固定）を読む'],
  ['tools/components-update.mjs', 'fs.readFileSync(', '部品庫の取り込み（管理者の道具）：リポジトリの components.lock.json と vendor/components/、--from で選んだリリースのファイル（中身は manifest.json の sha256 で確かめる）を読む'],
  ['tools/components-update.mjs', 'await res.arrayBuffer()', '部品庫の取り込み：リリースのファイルを取る（Content-Length と読んだ大きさを 64 MiB で断り、中身は manifest.json の sha256 で確かめる）'],
  ['tools/components2-update.mjs', 'fs.readFileSync(', '部品庫 2.0 の取り込み（管理者の道具）：リポジトリの固定のファイルと vendor/components/sha256/、vendor/components-2/ のカタログ、--from で選んだリリースのファイル（中身は manifest.json の sha256 で確かめる）を読む'],
  ['tools/components2-update.mjs', 'await res.arrayBuffer()', '部品庫 2.0 の取り込み：リリースのファイルを取る（読んだ大きさを 64 MiB で断り、中身は manifest.json の sha256 で確かめる）'],
  ['tools/make-llm-guide.mjs', "fs.readFileSync(rel(file), 'utf8')", 'AI への指示を作る：リポジトリの docs/authoring-with-llms*.md（作ったもの）を読んで比べる'],
  ['tools/get-fonts.mjs', 'sha(fs.readFileSync(out))', '字：リポジトリの fonts/ の、決まった大きさのファイルのハッシュを確かめる（取ってくる側は決まったコミット・大きさの上限・SHA-256 で確かめる）'],
  ['tools/hostile-deck.mjs', 'fs.readFileSync(path.join(min,', '試験の材料：リポジトリの examples/minimal を読む'],
  ['tools/part-thumbs.mjs', 'fs.readFileSync(', '新規作成のパーツの見本の絵を作る（開発者の道具）：リポジトリの components.lock.json・components2.lock.json と、写しの demo.html を読む'],
  ['tools/katex-ranges.mjs', 'fs.readFileSync(', 'node_modules の KaTeX（package.json と字）と、このツールが書く表を読む'],
  ['lab/tts-engine.mjs', 'await hit.arrayBuffer()', 'TTS の窓と試験ページ：Cache Storage に自分で入れた重み（固定の Hugging Face の版）。読んだ後に期待の大きさと比べる'],
  ['lab/tts-engine.mjs', 'await res.arrayBuffer()', 'TTS の窓と試験ページ：固定の Hugging Face の版の重み・同梱の既定の声（自分の配信元）を fetch する'],
  ['lab/tts-engine.mjs', '  return res.arrayBuffer();', 'TTS の窓と試験ページ：jsDelivr の固定の版の WebAssembly を fetch の integrity（sha384）を付けて取る（fetchVerified。中身が表と違えば fetch が断る）'],
  ['tools/tts-sri.mjs', "let html = fs.readFileSync(file, 'utf8');", 'TTS の窓の SRI の手入れ：リポジトリの lab/tts-helper.html・lab/irodori.html を読む（開発者の道具）'],
  ['tools/tts-sri.mjs', 'Buffer.from(await res.arrayBuffer())', 'TTS の窓の SRI の手入れ（--fetch）：jsDelivr の固定の版のファイルを取って sha384 を表と比べる（開発者の道具）'],
  ['lab/tts-engine.mjs', 'res.body.getReader()', 'TTS の窓と試験ページ：重みの fetch を読みながら進み具合を出す（content-length の大きさで確保）'],
  ['tools/changelog.mjs', "const read = (f) => fs.readFileSync(f, 'utf8')", 'CHANGELOG の道具：リポジトリの changes/*.md・CHANGELOG.md・package.json・package-lock.json と、npx の範囲を合わせる README・docs/with-claude・skills/studio を読む（開発者の道具）'],
  ['tools/release-assets.mjs', "fs.readFileSync(path.join(ROOT, 'package.json')", 'リポジトリの package.json（版）を読む'],
  ['tools/part-labels-check.mjs', 'JSON.parse(fs.readFileSync(', 'パーツの名前の検査（npm run gen:check）：リポジトリの components2.lock.json と vendor/components-2/ の既定のカタログの manifest を読む（開発者の道具）'],
  ['tools/parts-gallery.mjs', 'fs.readFileSync(', 'パーツのサンプルのページを組む（開発者とワークフローの道具）：リポジトリの components.lock.json・components2.lock.json・vendor/components-2/ の manifest・vendor/components-gallery/ と、gallery.mjs が書いた egatari.json を読む（--sync は管理者の選んだ checkout の決まったファイル）'],
  ['tools/site-versions.mjs', 'fs.readFileSync(', '版ごとのサイト：自分で組んだ dist・package.json と、gh で取ったリリースの tar.gz（sha256 を確かめ、展開は上限つき）・それを広げた写しの index.html を読む（開発者とワークフローの道具）'],
];

const files = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: ROOT }).toString().split('\0')
  .filter((f) => /\.(?:m?js|cjs)$/.test(f) && !SKIP.some((re) => re.test(f)) && fs.existsSync(path.join(ROOT, f)));
const used = new Set(), bad = [];
for (const f of files) {
  const lines = fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n');   // この試験が読むのはリポジトリのコード
  lines.forEach((ln, i) => {
    RAW.lastIndex = 0;
    if (!RAW.test(ln)) return;
    // コメントだけの行は見ない
    if (/^\s*(?:\/\/|\*|\/\*)/.test(ln)) return;
    const a = ALLOW.findIndex(([file, needle]) => file === f && ln.includes(needle));
    if (a < 0) bad.push(`${f}:${i + 1}: ${ln.trim().slice(0, 160)}`);
    else used.add(a);
  });
}
const stale = ALLOW.filter((_, i) => !used.has(i)).map(([f, n]) => `${f}: "${n}"`);
let fails = 0;
if (bad.length) { fails++; console.log('FAIL raw reads outside kit/bounded-read.mjs / app/bounded-read.js (route them through the bounded readers, or add an ALLOW entry with a reason):'); for (const b of bad) console.log('  ' + b); }
else console.log(`ok   no raw reads outside the bounded readers (${files.length} files, ${used.size} allowed)`);
if (stale.length) { fails++; console.log('FAIL ALLOW entries that match nothing (remove them):'); for (const s of stale) console.log('  ' + s); }
else console.log('ok   every ALLOW entry is used');
process.exit(fails ? 1 : 0);
