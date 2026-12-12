<!-- i18n: pair=CONTRIBUTING.md sha256=1eb791e9109f8697 -->
# 貢献の仕方

[English](CONTRIBUTING.md) | 日本語

感想・不具合の報告も、新しいパーツも歓迎します。短い報告でも PR と同じくらい助かります。

## フィードバック

- **再生中のファイルから**：`?` を押して、一覧の下の「**フィードバックを送信**」を押す（発表者ビューのキーの行の右端にもある）。[フィードバックの form](https://github.com/egatari/egatari-studio/issues/new?template=feedback.yml) が、バージョン・ブラウザ・OS・ファイルの言語・モードだけを入れた状態で開く。スライドの中身は送信しない。断片を貼るのは公開してよいものだけにする
- **Claude Code から**：「感想を送って」「フィードバックして」と言う。`egatari:make` スキルが、その作業で困ったこと・不具合を issue の下書きにまとめて見せ、確認を取ってから作る。スライドの本文・音声・個人のパスは入れない
- **使い方の質問**は [Discussions の Q&A](https://github.com/egatari/egatari-studio/discussions/categories/q-a) へ。作ったファイルや動画は [Show and tell](https://github.com/egatari/egatari-studio/discussions/categories/show-and-tell) へ
- **脆弱性**は公開の issue でなく [SECURITY.md](SECURITY.md) の方法で

## パーツ

パーツは別のリポジトリ **[egatari/components](https://github.com/egatari/components)** にある。Studio はそのリリースのコピーを `vendor/components/sha256/<hash>/` に持ち（手で直さない）、パーツごとの既定のバージョンを `components.lock.json` で固定する。パーツごとの `content` 表で、取り込んだすべてのバージョンをフォルダの hash に結ぶ。hash は相対パスの順に、各パスとファイルの生バイトの SHA-256 から求める（README・サンプル・使用条件も含む）。パーツの同一性の hash は従来どおり `index.js` だけ。読み手はすべて `kit/core/components-lock.mjs` の `resolveComponent` を使う。

- [vendor/components/CATALOG.md](vendor/components/CATALOG.md) を見る。既存のパーツに属性を足すだけで済むことが多い
- たいていの図はパーツにしなくて済む：インライン SVG と `data-step`・印・モーフ（Studio の動きの素。[規約](docs/contract.ja.md)）。1 つの作業フォルダでそれ以上が要るなら、その作業フォルダだけのパーツを `<deck>/components/<名前>/index.js` に書く（build は作業フォルダを先に探す）。手順は `egatari-studio:studio` スキル
- パーツライブラリに入れたいときは [egatari/components に提案](https://github.com/egatari/components/issues/new?template=proposal.yml)する（例・使ったファイル・データの形・最終状態・インライン SVG では足りない理由・権利・静止したときに読めるべきもの・ほかの使い道）。名前はそこで管理者が決める。コード・テスト・リリースはそのリポジトリの [CONTRIBUTING.ja.md](https://github.com/egatari/components/blob/main/CONTRIBUTING.ja.md) に従う
- 前の配置から移す：`node tools/components-update.mjs --deduplicate` がネットワークなしでコピーをまとめ、content 表を足す。取り下げたバージョンも含めてすべてのバージョンを保ち、再実行できる。表を固定と同じファイルに置くので、コピーの検査と編集アプリが同じバージョンの情報を使う。
- リリースを Studio に取り込む（管理者）：`npm run components:update -- vX.Y.Z`（リリースの tarball と `manifest.json` を取り、SHA-256 をすべて確かめ、`vendor/components/sha256/<hash>/` と固定を書く。古いバージョンは残す。そのバージョンでビルドしたファイルを再ビルドできるように。manifest の `yanked`（取り下げたバージョンと置き換え先）は `components.lock.json` に入る：リリースは自分のバージョンも、パーツの既定のバージョンも取り下げられない）、続けて `npm run gen`・`npm test`・`changes/<名前>.md` の断片。`npm run components:check`（npm test と CI）はネットワークなしでコピーと固定を照らす
- Studio のパーツのテストは結合のテスト：`tools/test-components.mjs` はコピーのサンプルをすべて組み、品質チェックをかけ、描画と決定性を確かめる。`tools/test-shape.mjs` はどのパーツにも形の違うデータを渡す

## テストの走らせ方

```bash
npm install
npm test                 # 全部（Chrome か Playwright の Chromium が要る）
npm test -- --jobs 1     # 1 つずつ、段の表の順に
npm test -- --platform   # OS に左右される段だけ（ブランチの CI が macOS で走らせるもの）
node tools/test-all.mjs --only test-components,test-tools
```

`npm test` はいくつかの段を同時に走らせる：`--jobs N`（既定は CPU の数 − 1、多くて 6）で長い段から始め、段ごとの出力はその段が終わったときに出す。`--jobs 1` は今までどおり 1 つずつ。時間に敏感なテスト（音声・録音・自動再生・パーツの時計、帯や知らせが時計で消えるのを待つもの、test-security の「すぐ断る」のような時間の上限）は先頭の近くに `// test-all: serial` の行を持ち、最後に、ほかに何も走らせずに 1 つずつ走る。実時間や CPU の時間で確かめる新しいテストにはこの行を足すか、その確かめだけを小さな serial の段に分ける（test-app の音声の確かめを持つ test-app-audio のように）。子のプロセスがそれぞれブラウザを起動する（`kit/check.mjs`・`kit/abcjs-node.mjs`・`tools/sheet.mjs`）ブラウザのテストは、先に `kit/browser.mjs` の `await shareBrowser()` を呼ぶ：テストの間ブラウザを 1 つだけ起動し、引数のない `launch()` はどれもそこにつなぐ。そうでなければ、決まった時間だけ待たずに状態を待つ（期限は固まったときのためだけに長めに）：CPU を分け合うと段は遅くなる。待ちの期限は `tools/wait-scale.mjs` の `scaled(ms)` で書く：`TEST_TIMEOUT_SCALE`（CI の macOS は 3）が掛かり、Playwright の既定の 30 秒にも `kit/browser.mjs` が同じ値を掛ける。時間で確かめる値（N ms 以内に答える）には掛けない。できるところは決まった結果になる確かめにする（時間を測らずに、起きたことを数える）。テストは、ほかの段が使う決まった場所に書かない（渡されたフォルダか `fs.mkdtempSync` を使う）。同じファイルを使う段は `tools/test-all.mjs` で並びを決める（`after`・`lock`）。

CI は push と PR ごとに Node 22 と 24（Linux）・Windows で `npm test -- --jobs 3` を回し、3 つの OS で `node tools/clean-env.mjs`（空の `HOME`・TTS のサーバーなし）も走らせる。macOS（3 vCPU・7 GB。メモリが 12 GiB 未満の機械ではメモリを多く使う段どうしを重ねない）では、`main` への push・`v*` のタグ・`full=true` を付けた手動の実行で `npm test -- --jobs 2`、ほかは `npm test -- --jobs 2 --platform`（組み立て・品質チェック・単体の検査と、`// test-all: platform` の印のあるテスト：パス・字体・WebKit・npm のパッケージ）。確かめることが OS に左右される新しいテストには、先頭の近くに `// test-all: platform` の行を足す。macOS では、`v*` のタグの push のほかのどの実行も `--skip-os-independent` を付け、`// test-all: os-independent` の印のあるテスト（ファイルの中身と作ったものだけを確かめる重いテスト。`test-pack-catalogue` など）を外す。Linux と Windows は毎回走らせる。ブラウザを起動して見え方を確かめるテストや、パス・ファイルの名前・改行・権限・プロセス・字体・音声・動画に左右されるテストには、この印を付けない。`node tools/test-all.mjs --list` はすべての段とその引数を出す（`--platform` を付ければその組だけ）。

単体のテストは一覧に書かずに見つける：先頭の近くに `// test-all: unit` の行がある `tools/test-*.mjs` を引数なしで走らせる（ブラウザが要らないものに限る）。引数・組んだ作業フォルダ・決まった順番が要るテストは `tools/test-all.mjs` に段として書く。ほかのテストが読み込むテストには `// test-all: part of <段>` と書く。`tools/test-*.mjs` がどれにも当たらなければ、`npm test` は何も走らせずに失敗する（新しいテストを入れ忘れないように）。

### 口の形

`tools/test-api-shapes.mjs`（`npm test` に入っている）は、ほかのコードや道具が頼る口の構造（字ではなく鍵と型）をコピーして `tools/fixtures/api-shapes.json` と比べる：`kit/check.mjs --json` の出力、`buildFixRequest`（`kit/core/llm-fix.mjs`）と `buildPack`（`kit/core/llm-pack.mjs`）とそれが呼ぶ `assemble` の引数と返り値、`extractBlocks`・`mergeSlides`・`mergeNarration`（`kit/core/llm-import.mjs`）の返り値。わざと変えるときは `node tools/test-api-shapes.mjs --update` を走らせ（コピーを広げる。狭めるのは手で）、`### Changed (API)` の断片を足す。

## 生成するファイル

次のファイルは生成物で、リポジトリに入れておく（GitHub Pages・編集アプリ・使う人がそのまま読む）。手で直さず、材料を直して `npm run gen` を走らせる：

| ファイル | 作る道具 | 材料 |
|---|---|---|
| `vendor/components/CATALOG.md` | `tools/catalog.mjs` | `vendor/components/` の既定のバージョンの `README.md` の frontmatter |
| `docs/authoring-with-llms(.ja).md`・`docs/llm-parts/*.md`・`kit/core/llm-pack-data.mjs` | `tools/make-llm-guide.mjs` | `tools/llm-guide/`・`docs/contract*.md`・パーツの README と `index.js` |
| `kit/core/katex-ranges.mjs` | `tools/katex-ranges.mjs` | `node_modules` の KaTeX の字（KaTeX のバージョンを上げたとき） |
| `app/part-thumbs.js` | `tools/part-thumbs.mjs`（`npm run thumbs`。ブラウザが要るので `npm run gen` には入れない） | 新規作成のパーツの一覧の各パーツの `demo.html`（パーツライブラリを取り込んだとき） |

`npm run gen:check` はそれぞれの道具を `--check` で走らせ（材料から作ったものとファイルが違えば失敗）、CHANGELOG の断片を確かめる。`npm test` も同じことを確かめ、CI は別の短い job でも走らせる。訳の印（i18n）は生成しない：人が両方の言葉を見比べたことの記録だから（[訳](#訳英語と日本語)を見る）。

## CHANGELOG

使う人や呼び出す側が気づく変更には、`CHANGELOG.md` を直す代わりに断片を足す：`changes/<短い名前>.md`（英小文字・数字・`.`・`_`・`-`）に、節の見出しの行と短い項目（1 つ 1〜2 行。続きの行は字下げする）を書く：

```markdown
### Fixed

- Editor app: **Export single file** keeps the attachments of the opened file
```

CHANGELOG は公開するので、管理者の非公開の作業の列の番号（`handoff #NNN`・`backlog #NNN`）は書かない。参照は形式の仕様の節（`format §8.5`）で書く。`--check` が断る。

節は `Migration`（使う人が動かし続けるためにする手順。いちばん先に出る）・`Added`・`Changed (API)`（[口の形](#口の形)の形や、呼び出す側が使うほかの口の変更）・`Changed`・`Removed`・`Fixed`・`Security`。1 つの断片に節がいくつあってもよい。項目は英語で書く（CHANGELOG は英語）。`CHANGELOG.md` の `## [Unreleased]` は空のままにする。リリースのとき `node tools/changelog.mjs --release X.Y.Z` が断片を（この節の順、節の中はファイル名の順で）`## [X.Y.Z] - <日付>` にまとめ、比べるリンクを直し、`package.json` と `package-lock.json` のバージョンを変え、断片を消す。`--preview` は書かずに節を出すだけ、`--check`（`npm test` に入っている）は断片を確かめる。CI では、コード（`app/`・`kit/`・`vendor/components/`・`components.lock.json`・`server/`・`render/`・`tts/`・`themes/`・`lab/`・`skills/`・`package.json`）を変えたのに断片を足していない pull request に警告を出す（失敗にはしない）。リリースの手順は [RELEASING.ja.md](RELEASING.ja.md)。

## 書き方の決まり

正本は [docs/contract.ja.md](docs/contract.ja.md)（英語版 [docs/contract.md](docs/contract.md)）。ランタイム・パーツ・台本・タイムラインを変えるときは先にこれを直す（両方の言語を）。要点：

- 画面は `DECK.seek(i, k, t)` だけで決まる（動画の書き出しがこれに頼る）
- 色を直接書かない。機関に依存するもの（基調色・ロゴ）は `themes/<名前>/` の中だけ
- `kit/` `server/` から `tts/` `render/` を読み込まない。音声がなくてもスライドは動く
- 図の文字は 24px 以上。凡例ではなく線の近くに直接書く
- 個人のパスやアドレスをリポジトリに書かない。設定は環境変数で（`tools/test-selfcontained.mjs` がこれと、`skills/` の中のスキルの名前・文書が挙げるパス・`kit/` と `server/` の import を確かめる）

## 訳（英語と日本語）

文書は `X.md`（英語、正本）と `X.ja.md`（日本語）の組になっている（`README.md` と `README.ja.md`、`docs/*.md` など）。それぞれの 1 行目には、最後に揃えたときの相手のハッシュを書いた見えないコメントがある：

```html
<!-- i18n: pair=README.ja.md sha256=0123456789abcdef -->
```

`npm run i18n -- --check`（`npm test` と CI でも走る）は、相手が記録の後に変わった（= こちらが古い）ときと、コメントがないときに知らせる。知らせるだけで、ビルドは失敗にしない（`--strict` を付けると終了コード 1）。ハッシュはこのコメントの行・行末の違い（CRLF と LF）・行末の空白を見ない。

片方を直したら：

1. いつものように `X.md`（または `X.ja.md`）を直す。片方の言語だけ直してもよい。もう片方を直す人に検査が知らせる
2. もう片方を節ごとに追いつかせる
3. 両方が同じことを言っているのを確かめてから記録する：`npm run i18n -- --stamp X.ja.md`（組のどちらのファイルを渡してもよい。両方の 1 行目を書き直す）。見比べていない組には付けない
4. 両方のファイルをコミットする

`npm run i18n -- --stamp-all` はすべての組にまとめて付ける。揃っているとわかっている文書の組を新しく置くときだけ使う。

### 画面の言葉（用語集）

使う人の目に触れる言葉は、用語集 `docs/terms.json`（表は `docs/terms.md`、言葉の決まりは `principles`）に従う。`npm run lint:terms`（`npm test` と CI でも走る）は、用語集が避ける言葉が画面の文字列（`app/`・`kit/` のプレーヤーの画面・`server/editor-ui.js`・`server/hints.js`）、`README(.ja).md`・`docs/*.md`、`skills/*/SKILL.md` にあると失敗する。ファイル・行・見つけた言葉・用語の id・置き換えを出す。別の意味の正当な使い方なら、置き換えずに `docs/terms-allow.json` に理由と書く。日本語の画面の文字列にある用語が、英語の相手の文字列にないときも失敗する（正当な違いは `"pairs": true` の許しに書く）。コード・id・ファイルの形式・CLI の引数・コメント・AI への指示は見ない。

## ライセンス

貢献したものは [MIT License](LICENSE) で公開されることに同意したものとします。
