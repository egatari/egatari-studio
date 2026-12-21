# AGENTS.md — Egatari Studio

Always reply in the language the user writes in, not the language of this file. Write slides and narration in the deck's language (`<html lang>`); for a new deck, the language the user asks for, or else the language they write in.

動きのある HTML の学術スライド（Marp スキルシリーズに並ぶ html 版）。概要は README.md（英語）と README.ja.md。

## 守ること

- `docs/contract.md`（英語）と `docs/contract.ja.md`（日本語）が約束事の正本。実行系・部品・口述原稿・タイムラインを変えるときは先にこれを直す（両方を揃える）。`docs/dev-server` と `docs/video` も同じく `.md` が英語、`.ja.md` が日本語
- 画面は `DECK.seek(i, k, t)` だけで決まる。部品の中で実時間の時計・`setTimeout`・`requestAnimationFrame`・シードのない乱数を使わない（動画の書き出しが壊れる）
- 色は直接書かない。テーマの変数（`--term` `--emph` `--muted` `--fg` `--accent2` `--line` `--series-*`）だけを使う
- 機関に依存するもの（基調色・ロゴ）は `themes/<名前>/` の中だけに置く（将来、中立テーマだけの汎用版を公開できるように）
- スライドだけの使い方（build・check・開発サーバー・PDF）は TTS なしで完結させる。`kit/` `server/` から `tts/` `render/` を読み込まない。`audio/` や `voice.json` がなくても動くこと
- 組み立ての本体は `kit/core/`（`build-core.mjs` `narration-core.mjs`）で、Node とブラウザの編集アプリ（`app/`）が共有する。ここでは `node:` の読み込み・`fs`・`process` を使わない（読み書きは渡された env を通す）。`kit/build.mjs` を変えたら、字の絞り込みを切った出力が編集アプリと同じか `node tools/test-app.mjs` で確かめる
- 1 ファイル（`.ega.html`。`--portable`、`kit/core/portable.mjs`）の形式の名前・拡張子・id・MIME・Schema の場所は `kit/core/format.mjs` だけに書く（名前が変わったらそこと `vendor/<名前>-spec` の同期だけで済むように）。UI・README・docs・CHANGELOG では、ファイルの置き方を「作業フォルダ」（deck.html・narration.md・audio/ … の入ったフォルダ。英語は working folder）と「1 ファイル（.ega.html）」（英語は single file (.ega.html)）の 2 つの言葉だけで書き（「デッキのフォルダ」「原稿のフォルダ」「持ち運べる 1 ファイル」などと言い換えない）、形式の名前（Egatari）は仕様へのリンクと一緒に、紹介するところでだけ使う（コードでは format.mjs から読む）。Schema は写し（vendor）から読み、試験でネットワークを使わない
- ブラウザは `kit/browser.mjs` の `launch()` で起動する（`CHROME_PATH` → Chrome → Playwright の Chromium の順）
- TTS は `tts/` の中で完結させる（`uv run --project tts python tts/synth.py`）。外のリポジトリに依存しない。設定は環境変数（`IRODORI_URL` `IRODORI_REF_DIR` `MOTION_YOMI`）と CLI で、個人のパスやアドレスをリポジトリに書かない
- `tts/core.py`（合成・無音除去・音量・結合）と `tts/yomi.py`（読み辞書の規則）を変えると音声が変わる。yomi.py は digest に入るので、変えると全段階が作り直しになる
- 口述原稿の話者は既定で 1 人。掛け合い（`Expert:` / `Novice:`）は頼まれたときだけ（書き方は plugins/egatari/skills/make の R-dialogueと AI への指示の R-dialogue）
- 変更の記録は `CHANGELOG.md` を直さず `changes/<短い名前>.md` の断片に書く（節の見出し `### Added` など＋1〜2 行の項目、英語。CONTRIBUTING.md「Changelog」）。リリースは RELEASING.md の手順（Pages はリリースのタグからだけ置く）
- 生成物（`vendor/components/CATALOG.md`・AI への指示・`kit/core/katex-ranges.mjs`）は手で直さず `npm run gen`。
- 部品庫の部品は別のリポジトリ egatari/components のもの。`vendor/components/<名前>/<版>/` はリリースの写しで手で直さない（`npm run components:update -- vX.Y.Z` で取り込み、`components.lock.json` が既定の版を固定する。出した版は消さない）。部品を直す・足すのは egatari/components で（提案はその Issue）。動きの素（印・モーフ・カメラ）は Studio の実行系外から使われる口の形を変えたら `node tools/test-api-shapes.mjs --update` と `### Changed (API)` の断片

## 確かめ方

- `node kit/build.mjs examples/minimal/deck.html` → `node tools/smoke.mjs <out.html> <dir>`（タイムラインとスクリーンショット）
- `node tools/shot.mjs <out.html> <png> <i> <k> [mode]` で 1 枚
- `node kit/check.mjs <deck.html>` が error 0
- 画面の確認は必ずスクリーンショットを目で見る

## push の前（静的な試験。数秒。直しのコミットごとに回し直す）

`npm run gen:check`・`node tools/lint-terms.mjs`・`node tools/test-count-wording.mjs`・`node tools/test-raw-reads.mjs`・`node tools/test-selfcontained.mjs`・`node tools/test-i18n-pairs.mjs`・`node tools/test-plugin.mjs`・`node tools/test-tts-engines.mjs`・`node tools/test-check-rules.mjs`・`node tools/test-api-shapes.mjs`・`node tools/part-labels-check.mjs`・`node tools/changelog.mjs --check --base origin/main`・`npm run player:check -- --strict`・`node tools/spec-snapshot.mjs --check`

- 触ったファイルを使う試験を全部回す（例：kit/presenter.js → test-presenter-screen・test-notes・test-notes --browser）。フルの `npm test` はブラウザを使い、同じ機械でほかの重い試験と重ねない
- 品質チェックの決まり（kit/core/check-rules.mjs）を足したら、tools/fixtures/seeded-defects/ja に種と expected.json を足し、編集アプリにも出るかを確かめる（kit/core/check-parity.mjs の CLI_ONLY）
- 表示の言葉は docs/terms.md に従う。ファイルの読み込みは kit/bounded-read.mjs・app/bounded-read.js の上限つきの読み手だけを使う
- 衝突をファイル丸ごと（`--ours`／`--theirs`）で取らない。塊ごとに取り、生成ツールを回してから試験する
- `git add -A` を使わない（試験の出力が入る）。push の前に `git diff --stat` を見る
- コミットの末尾に AI のセッションの URL を入れない（`Co-Authored-By:` の行だけ）。changes/*.md に外の作業の列の番号を書かない
