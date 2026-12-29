<!-- i18n: pair=README.md sha256=dbec260199db7770 -->
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo/egatari-dark.svg">
    <img src="assets/logo/egatari-light.svg" width="128" height="128" alt="Egatari のロゴ：ひらがなの「え」をかぎ括弧で囲み、第一画を太陽にしたもの">
  </picture>
</p>

# Egatari Studio

[![test](https://github.com/egatari/egatari-studio/actions/workflows/test.yml/badge.svg)](https://github.com/egatari/egatari-studio/actions/workflows/test.yml)

[English](README.md) | 日本語

<p align="center">
  <a href="https://egatari.org/assets/video/egatari-intro-30s.mp4"><img src="https://egatari.org/assets/video/egatari-intro-30s-poster.jpg" width="640" alt="30 秒でわかる Egatari（動画）"></a><br>
  <sub>30 秒でわかる Egatari（動画）。押すと再生する。</sub>
</p>

Egatari は、スライド・台本・音声・本を 1 つの HTML ファイルにまとめる形式。ブラウザで再生でき、生成 AI で作成・修正できる。Egatari Studio は、その Egatari ファイルを作成・編集するツール。

Egatari ファイルは自己完結した 1 つの HTML で、ステップ表示とパーツで説明の順を見せる。1 組のスライドと台本（`deck.html` と `narration.md`）から、スライドショー（先のステップを薄く見せることもできる）・PDF、そして必要なら TTS の動画まで作る。[Claude Code](https://claude.com/claude-code) のスキル（`plugins/egatari/` と `skills/`）で動かす前提で作ってあるが、どの手順も Node のコマンドなので、Claude Code なしでも使える。

*Egatari Studio（旧 motion-academic-slides）。*

![TMLR 2026 のサンプルの 1 枚](docs/images/hero.png)

## はじめる

次のどれか 1 つで始められる。

- **編集アプリ（インストール不要）**：<https://studio.egatari.org/> を開き、その場で Egatari ファイルを作成する・開く。パソコンの Chrome か Edge がおすすめ（Safari・iPad でも Egatari ファイルの作成と編集はできる）（[編集アプリ](#editor-app)）。
- **対話型 AI と**：Studio の **使い方（?）→ AI のスキルをダウンロード**、またはリリースの `egatari-make-<version>-ja.zip`／`-en.zip` を、スキルを追加できる対話型の生成 AI（Claude など）に追加し、作成を依頼する（[docs/with-claude.ja.md](docs/with-claude.ja.md)）。
- **AI エージェントと**：Claude Code・Codex にスキルをインストールし、自動で更新されるようにして（Claude Code は `/plugin` → Marketplaces → egatari → Enable auto-update、Codex は Studio のリリースのたびに `npx egatari@~0.8.0-0 skills update`）、作成を依頼する（[Claude Code で使う](#claude-code)、[Codex で使う](#codex)）。
- **受け取ったファイルを見る**：ダブルクリックでブラウザで開いて再生する。iPhone・iPad では [Egatari Viewer](https://viewer.egatari.org/) で開く（[開き方](docs/viewer-sharing.ja.md)）。
- **旧形式（Egatari 1.0 より前）のファイル**：再生はそのままできる。今の編集アプリで編集するには、Egatari 1.0 に移行する（[docs/migrating-0.x.ja.md](docs/migrating-0.x.ja.md)）。
- **配る**：[docs/distributing.ja.md](docs/distributing.ja.md)（再生専用・SCORM パッケージ・複数言語の `egatari build ja/ en/ --scorm`）。
- **コマンドライン**：

```bash
npx egatari new mytalk --lang ja
npx egatari dev mytalk/deck.html
npx egatari check mytalk/deck.html
npx egatari build mytalk/deck.html --portable
```

Node.js 22.23.4 以上（22 系）・24.22.1 以上（24 系）・26.12.1 以上が要る（[要るもの](#requirements)）。ほかのコマンドは [npm で使う（clone しない）](#npm)、clone して使うなら [クローンして使う](#clone)。

## できること

- **ステップ表示**：`data-step="k"` で話す順に出す。結論の行（`.concl`）は自動で最後
- **数式**：KaTeX でビルド時に描画する。`\hlE{…}` `\hlT{…}` `\hlM{…}` で式の一部にテーマの色を付ける
- **パーツ**：[egatari/components](https://github.com/egatari/components) の Web Components のパーツ（コピーは `vendor/components/`：`m-sweep` `m-curves` `m-flow` `m-collect` `m-seq`、ビジネス・ピッチ向けの `m-bars` `m-quad` `m-market` `m-kpi`、符号化の授業向けの `m-codetree`（符号の木で系列を復号する）。`m-flow` はお金とサービスの流れも描く）。パーツは教科ごとのセットにまとまっている：統計（stats）・情報とデータサイエンス（data。`m-code`・`m-sampling`・`m-ci` など）・数学・地図・国語・英語・音楽・ビジネス・ツール（tools）・理科（[パーツのセット](docs/llm-parts/)）。画面は (スライド, ステップ, 時刻) だけで決まるので、そのままコマ単位で動画にエクスポートできる
- **スライドへのリンク**：ふつうの `<a href="#<スライドの id>">`（か `#<スライドの id>:<ステップ>`）でそのスライドかステップへ飛び、**戻る**（ボタン・Backspace・Alt+←・ブラウザの戻る）で戻れる。`m-menu` はそのリンクをカードの格子に並べる（目次・選ぶ 1 枚）。スクリプトのないふつうのリンクなので、Egatari ファイル（`.ega.html`）は Core のまま。[contract §9](docs/contract.ja.md#9-スライドへのリンク)
- **国語**：縦書き（`.tate`）・ルビ・明朝（BIZ UDP明朝）・テーマ `kokugo`。`m-kanbun`（白文 → 返り点と送り仮名 → 読む順を 1 字ずつたどる → 書き下し文）、`m-kobun`（1 文ずつの品詞分解・押すと出る助動詞の活用表・現代語訳）、`m-gendai`（傍線・指示語から指す内容への矢印・段落の役割）。[参照](docs/reference.ja.md#国語kokugo)
- **強調**：台本に `{mark:ID|circle}` と書くと、その言葉のところでスライドに手描きの下線・囲み・枠・スポット・レーザーポインターの点が出る
- **モーフ**：`data-morph` のスライドでは、前のスライドの式や要素が今の位置へ滑ってくる（Keynote のマジックムーブ）
- **1 組のスライドと台本で 2 つのモード**：スライドショー（`?mode=talk`）と動画（`?mode=video`）。先のステップを薄く見せるのはスライドショーの設定（`l`。`?mode=lecture` はこの設定を入れて開く）
- **発表のツール**：発表者ビュー（台本がカンペになる・タイマー）、スライド一覧、レーザーポインター、ペン、消えるペン、ツールバー
- **テーマ**：基調色 1 つで切り替える（`themes/<名前>/tokens.css`）。パーツはテーマの変数だけを使う。同梱は 9 つで、新しいファイルは 8 つから選ぶ：藍（`default`）・墨（`sumi`）・国語・常盤・江戸紫・焦茶・浅葱・弁柄（`bengara`）。`business` は、それを使ったファイルをビルドできるように同梱のまま残す（[リファレンス](docs/reference.ja.md#テーマ)）
- **SCORM**：`egatari build <作業フォルダ> --scorm` で、進み具合を記録できる LMS 向けの SCORM 1.2 パッケージを書く。`egatari build ja/ en/ --scorm` は複数言語のパッケージをまとめて作る。[配布のしかた](docs/distributing.ja.md#lms-で進み具合を取るscorm)
- **本**：Egatari ファイルはスライドと並べて本（`article.md` か `article/`）を持てる。本とスライドは行き来できる。[docs/article.ja.md](docs/article.ja.md)
- **品質管理**：規格（R-fit・R-steps など）がスライドと台本の満たすことを決め、品質チェック `kit/check.mjs`（`npm run check`）がはみ出し・文字の大きさ・ステップ・台本の抜け・配色のコントラスト・パーツの再現性・強調・モーフを調べる
- **開発サーバー**：ブラウザの上で文言と台本を編集し、コメントを保存できる
- **Egatari ファイル（`.ega.html`）**：`--portable` で（作業フォルダの最上位に、題名から作った名前で。書いた場所は表示される）、オフラインで再生でき、編集できるスライドと台本、音声も中に持つ 1 つの HTML を書く。作業フォルダに戻せる（`npm run portable -- unpack|pack`）。`--play-only` は編集できるスライドと台本を入れないコピー。Egatari ファイルの公開の形式 **Egatari（絵語り）**（[仕様](https://github.com/egatari/egatari-spec)、1.0 の草案）に従う。[参照](docs/reference.ja.md#1-ファイル--portable)
- **出力**：単一の HTML（フォント・数式と、スライドが参照するローカルの画像・動画・CSS を埋め込み済み、オフラインで開ける）。印刷か `egatari pdf` で PDF

**リファレンス**：選択肢・記法・キー・環境変数をすべて 1 ページに：[docs/reference.ja.md](docs/reference.ja.md)

| 強調 | モーフ（前・途中・後） |
|---|---|
| ![強調](docs/images/mark.png) | ![モーフ](docs/images/morph.png) |

| 発表者ビュー | スライド一覧 |
|---|---|
| ![発表者ビュー](docs/images/presenter.png) | ![スライド一覧](docs/images/overview.png) |

<a id="editor-app"></a>
## 編集アプリ（インストール不要）

開発サーバーと同じ編集を、Egatari ファイル（`.ega.html`）か作業フォルダを直接開くウェブページでできる。Node もターミナルも要らない。Egatari ファイルはどのブラウザでも開いて編集でき、作業フォルダには**パソコンの Google Chrome か Microsoft Edge** が要る（File System Access API を使う。Safari と Firefox にはない）。

| 形 | 中身 | ここで |
|---|---|---|
| 作業フォルダ | `deck.html`・`narration.md`・`audio/` … の入ったフォルダ。コマンド・AI エージェント（Claude Code・Codex・Gemini CLI など）・ほかのエディタが読み書きする | 「フォルダで作業する…」（Chrome / Edge）で編集する |
| Egatari ファイル（`.ega.html`） | 編集できるスライドと台本、音声を中に持つ 1 つの HTML（`--portable`）。ブラウザで開けば再生 | 「開く…」で編集する（どのブラウザでも） |
| 再生専用（`--play-only`） | 編集できるスライドと台本を持たない Egatari ファイル | 編集できない（元の Egatari ファイルか作業フォルダを開く） |
| ビルドした HTML（`out/deck.html`） | `node kit/build.mjs` の発表用の出力 | 編集できない（作業フォルダを開く） |

- **開く：** **<https://studio.egatari.org/>** を開く（インストール不要。パソコンの Chrome か Edge がおすすめ）。または `npm run build:app` でビルドし、`dist/editor.html`（オフライン版のエディタ、約 10 MB）をダブルクリックで開く
- **Egatari ファイルを開く（フォルダなしで）：** スタート画面の「ファイルを開く（.ega.html）…」（またはファイルをドラッグ＆ドロップ）で[Egatari ファイル（`.ega.html`）](docs/reference.ja.md#1-ファイル--portable)を開き、メモリの上で編集する。ファイルは動かさずに Worker の中で取り出す。「保存」で同じファイルに（またはダウンロード）、「名前を付けて保存…」で別のファイルに（「新しいファイルとして保存する」にチェックを入れれば、元のファイルを記録した新しい識別子のファイルに）、「作業フォルダにエクスポート…」で空のフォルダにスライドと台本、音声をエクスポートする。ファイルの識別子と権利の表示は変えず、最初の編集の前にライセンスを見せる（改変を認めないライセンスは確認つき）。台本・音声・秒数の編集は再ビルドせずに保存し、ファイルのその所だけが変わる。スライドを編集したら、編集していないスライドの見え方が変わりうると知らせてから再ビルドする。フォルダを開いているときは「名前を付けて保存…」で Egatari ファイルに。今のどのブラウザでも使える（ファイルを選ぶダイアログがなければ保存はダウンロード）
- **編集する：** 開発サーバーと同じキー。`e`＋ダブルクリックで HTML を編集、`n` で台本、Alt / ⌥ option＋クリックで コメント（`comments.json`）、`c` で一覧。バックアップはフォルダの `.cache/edits/` に保存する
- **作業フォルダを開く：** 作業フォルダ（`deck.html` の入ったもの）をページにドラッグ＆ドロップするか「フォルダで作業する…」を押し、そのフォルダの編集を許可する。「新規作成…」は対話型 AI で新しい Egatari ファイルを作成する（新しい作業フォルダはコマンドの `npm run new`）。最近開いた作業フォルダはスタート画面に並ぶ
- **対話型 AI で下書き（AI エージェントなし）：** 「新規作成…」で 4 つの問い（使う場面・何について・見た目・AI に渡す指示が軽量か詳細か）に答えると、ChatGPT・Gemini・claude.ai に送信する [AI への指示](docs/authoring-with-llms.ja.md) をコピーでき、AI の出力をスライドと台本の 2 つの欄に貼り付ける（出力の全体をどちらかに貼れば 2 つに分ける）。エディタがスライドに id を付け、新しい Egatari ファイルとして作り（出力にスクリプトがあれば、開いたファイルと同じく動かす前に確認する）、品質チェックを実行する。品質チェックのパネルの「AI への修正依頼をコピー」は、指摘・破った規格・今のファイルを同じチャット向けにコピーし、その出力で「修正…」が今のファイルのスライドを置き換える（識別子と音声は変えない）。「スライドの挿入…」では、選んだスライドの後ろに AI で作成したスライドを挿入できる
- **台本の音声を 1 ステップずつ：** 「音声」でステップの音声を聞き、作った後に台本が変わっていれば「古い」と示す。マイクから録音する（入力レベルの表示つき）、ファイルから取り込む、AI 音声をこの PC で作る（日本語は読み辞書つきの Irodori-TTS、英語は Kokoro。WebGPU が要り、モデルは初回だけ取得）で作り直すのどれかをして、「この音声を使う」。録音し直した音声は `tts/core.py` と同じく整え（無音を削り −20 LUFS）、出どころと一緒に MP3 で保存する（[詳しく](docs/editor.ja.md#台本の音声音声のパネル)）。Egatari ファイルでは再ビルドせずに保存する
- **AI エージェントと一緒に：** ほかのもの（Claude Code・Codex・テキストエディタ）がファイルを変えると、2 秒ほどで気づいて再ビルドし、同じスライド・ステップのまま表示する。ビルドに失敗したら、修正されるまでプレビューの上にエラーを表示する
- **言語：** ふだんはブラウザの言語に合わせる。右上の **English / 日本語** のボタン（または `?lang=en`・`?lang=ja`）で切り替える
- **ツールの列：** ファイル ▾（新規作成…・開く…・保存・名前を付けて保存…・エクスポート ▸ 参加者用（再生専用）…／スライドを印刷・PDF に保存／本を印刷（本のないファイルは台本を印刷）・ファイルの情報…・フォルダで作業する…）、スライド ▾（スライドの挿入…・複製・削除・修正…）、品質チェック（警告の数）、プレビュー ▾（スライドショー・動画で確認、先のステップを薄く見せる、発表者ビュー（台本と次のステップを表示するウィンドウ）で確認）

できないこと：自分の参照音声での TTS（`tts/synth.py`）・動画・`npm run check`（品質チェックのコマンド版）・`egatari pdf` はコマンドで行い、プレビューはフォルダの音声を鳴らさない（鳴らすのは音声のパネル）。ブラウザ版の品質チェックは一部の項目（はみ出し・文字の大きさ・字数・台本の抜け・コントラスト）だけで、目安にとどまる（全部は `npm run check`）。エクスポートするファイルは、コマンドでビルドしたものと同じくフォントをサブセット化する（サブセット化のツール、約 2 MB は初めてのエクスポートで読み込む）。リポジトリのパーツとテーマはアプリをビルドしたときのもの。作業フォルダの中のパーツ・テーマはフォルダから読む。

![編集アプリ](docs/images/editor-app.png)

詳しくは [docs/editor.ja.md](docs/editor.ja.md)（[English](docs/editor.md)）。

<a id="claude-code"></a>
## Claude Code で使う

Claude Code・Cowork（Claude のデスクトップアプリ）で作る：[docs/with-claude.ja.md](docs/with-claude.ja.md)（[English](docs/with-claude.md)）。

先に、古い入れ方の `~/.claude/skills/motion-*` を削除する（プロジェクトの `.claude/skills/` にもインストールしていたらそちらも）。スライドと台本を書く軽量な `egatari` は make だけを含み、Node は要らない。ローカルの品質チェック・ビルド・パーツ作成・動画には `egatari-studio` もインストールする。studio を使う場合は、必ず両方をインストールする：

```text
/plugin marketplace add egatari/egatari-studio
/plugin install egatari@egatari
/plugin install egatari-studio@egatari
```

インストールしたら、自動更新を有効にする：`/plugin` → Marketplaces → egatari → Enable auto-update。Marketplaces のタブで egatari を選んで Enter を押し、開いた画面で Enable auto-update を選ぶ（一覧や Installed のタブにはない）。見つからないときは、リリースのたびに手で更新する：`claude plugin marketplace update egatari` のあと、`claude plugin update egatari@egatari` と `claude plugin update egatari-studio@egatari`。Claude Code が初めから自動で更新するのは Anthropic の公式のマーケットプレイスだけで、egatari のようなほかのマーケットプレイスは初めは自動更新が切れている。スキルの指示と品質チェックは Studio のバージョンごとに変わるので、古いスキルのままだと、新しい決まりや修正が使われない。スキルが古いとわかれば、スキル自身が 1 回だけ通知する（作業は止めない）。

studio スキルはコマンドを npm のパッケージ egatari（`npx egatari@~0.8.0-0 …`、[npm で使う（clone しない）](#npm)）で動かす。リポジトリの clone も `npm ci` も要らず、Node.js があればよい（初めに `npx egatari@~0.8.0-0 doctor` で足りないものとインストールの方法を確認する）。更新は `/plugin update egatari@egatari` と `/plugin update egatari-studio@egatari`。インストールしているツール（Claude Code・Codex）すべてをまとめて更新するには `npx egatari@~0.8.0-0 skills update` を実行し、ツールを再起動する。make だけを使う場合は、書き終えた作業フォルダを Chrome か Edge の <https://studio.egatari.org/> で開く。Mac の Safari は Egatari ファイル（.ega.html）で開く手順を使う。

<a id="codex"></a>
## Codex で使う

Codex も同じリポジトリの同じスキルを読む。ターミナルで：

```bash
codex plugin marketplace add egatari/egatari-studio
codex plugin add egatari@egatari
codex plugin add egatari-studio@egatari
```

インストールしたら、Studio のリリースのたびに `npx egatari@~0.8.0-0 skills update` を実行して Codex を再起動する。スキルの指示と品質チェックは Studio のバージョンごとに変わるので、古いスキルのままだと、新しい決まりや修正が使われない。

スライドと台本を書くだけなら `egatari`（Node.js は要らない）、ローカルの品質チェック・ビルド・パーツ作成・動画には `egatari-studio` もインストールする。Codex を再起動して作成を依頼する。Codex の workspace-write サンドボックスはネットとブラウザを塞ぐので、`check` と `build` はサンドボックスの外で、またはネットとブラウザを許して動かす。更新は `codex plugin marketplace upgrade egatari` のあと `codex plugin add egatari@egatari` と `codex plugin add egatari-studio@egatari` をもう一度（Codex に更新だけの命令はない）。`npx egatari@~0.8.0-0 skills update` なら、Claude Code にも Codex にも同じことをする。インストールしたスキルがパッケージより古いときは `npx egatari@~0.8.0-0 doctor` が通知する。

スキルを追加できる対話型の生成 AI（Claude など）には、リリースの `egatari-make-<version>-ja.zip` または `egatari-make-<version>-en.zip`（または Studio の『AI のスキルをダウンロード』で取れるもの）をアップロードする。Studio を更新したら、Studio の『AI のスキルをダウンロード』で追加し直す。開発者は `node tools/make-llm-guide.mjs --zip out/release` で作れる。ZIP の `make/` は、生成してコミットする `plugins/egatari/skills/make/` と同じ内容。

| スキル | 使いどころ |
|---|---|
| `egatari:make` | 構成案・スライド・ステップ・台本（Node 不要） |
| `egatari-studio:studio` | ローカルの品質チェック・ビルド、パーツ作成、既存の音声を使った動画のエクスポート |

依頼の例：

- 「`paper/main.tex` から 10 分の発表の HTML スライドを egatari:make で作って。テーマは default、1 人で話す」
- 「学習率で損失の下がり方が変わる様子を m-sweep で見せるスライドを足して」
- 「コメントを反映して」（開発サーバーで Alt / ⌥ option+クリックのコメントを保存した後。スキルが `comments.json` を読む）
- 「`talks/intro` （音声入り）を egatari-studio:studio で動画にして」

スキルはまず構成案を見せ、承認を得てから HTML を書く。

<a id="npm"></a>
## npm で使う（clone しない）

npm のパッケージ `egatari` は、同じツールを 1 つのコマンド `egatari` にまとめたもの：

```bash
npx egatari new mytalk --lang ja      # mytalk/deck.html・mytalk/narration.md・mytalk/egatari.json を作る
npx egatari build mytalk/deck.html    # -> mytalk/out/deck.html（--portable・--play-only などのビルドの選択肢もそのまま使える）
npx egatari dev mytalk/deck.html      # ブラウザで編集する
npx egatari check mytalk/deck.html    # 最後の行が「エラー 0」になればよい
npx egatari doctor                    # Node・uv・ffmpeg・ブラウザ・パーツのコピーがあるか、ないもののインストールの方法
```

Bun（`bunx egatari`）でも動く。

ほかのコマンドと設定（`ids-of`・追加のフォント・パーツのコピー・TTS の環境変数）：[docs/cli.ja.md](docs/cli.ja.md)。一覧は `npx egatari --help`。

## 動画にする（段 2）

```bash
D=examples/minimal
uv run --project tts python tts/synth.py $D --dry-run    # 無音の仮の音声（オフラインで流れを試す）
uv run --project tts python tts/synth.py $D              # 本番の TTS（サーバーと参照音声が要る）
node kit/build.mjs $D/deck.html                          # 再ビルドして、音声の長さをタイムラインに入れる
node render/render.mjs $D/out/deck.html --out $D/video   # 1 ステップだけなら --only "更新の式:2"（スライド 1 枚分なら --only 更新の式）、1 本にまとめるなら --full
```

- 声：`--voices expert=bob,novice=alice` か `<作業フォルダ>/voice.json`（`{"expert": "me"}`、または wav のパス）。既定は 1 人なら `bob`、掛け合いなら `bob`（Expert）と `alice`（Novice）で、`tts/voices/<名前>.wav` を探す。英語のファイルでは `<名前>_en.wav` があればそちらを使う
- サーバーが動いていない、参照音声がないときは、`synth.py` がその URL やファイルを示して止まる
- Mac がなければ：`synth.py` は同じ要求を受け付ける OpenAI 互換の TTS サーバーならどれとでも動く（[docs/video.ja.md](docs/video.ja.md#tts-のサーバーmacwindowslinux)）。編集アプリでもステップごとに音声を作る・録音できる
- **音声入りの HTML**：`node kit/build.mjs $D/deck.html --embed-audio` で台本の音声を HTML の中に埋め込む。1 つのファイルだけで、どこでも `a`（自動再生）で音声付きで進む。音声は AAC（64 kbps・モノラル）に圧縮する（5 分で約 4.5 MB。WAV のままだと約 30 MB）。今の主要なブラウザはすべて再生できる。`--embed-audio` を付けなければ、HTML は `audio/` の WAV を参照するだけで変換しない。ffmpeg がなければ WAV のまま埋め込み、build が警告する
- 詳しく（キャッシュ、`timeline.json` での長さの調整、読み辞書）：[docs/video.ja.md](docs/video.ja.md)（[English](docs/video.md)）

動画に要るもの（ffmpeg・uv・TTS のサーバー・参照音声）は [要るもの](#requirements) の「段 2」にある。段 1 と段 2 の違いは次の「2 つの使い方」。

## 2 つの使い方

| | 段 1：スライド（中心） | 段 2：読み上げ付きの動画（任意） |
|---|---|---|
| できるもの | HTML のスライド、発表者ビュー、先のステップを薄く見せる設定、PDF | ステップごとの MP4、全体の動画、音声入りの Egatari ファイル |
| 要るもの | Node.js 22.23.4 以上（22 系）・24.22.1 以上（24 系）・26.12.1 以上。Google Chrome は品質チェック・PDF・テストにだけ使う | 段 1 のもの＋ffmpeg・uv・TTS のサーバー・参照音声 |
| あると良いもの | uv（フォントのサブセット化） | |

**スライドは TTS なしで全部使える。** 段 1 のコマンドは `tts/` と `render/` から何も読み込まない。`audio/` や `voice.json` がなくても build・check・開発サーバーは動く。音声がなければ、自動再生（`a`）は各ステップの既定の長さで進み、台本は発表者ビューにカンペとして出る。

## 操作（発表）

| キー | すること |
|---|---|
| → / Space、← | 次のステップ / 前のステップ |
| Shift+→ / Shift+← | 次のスライド / 前のスライド |
| 数字＋Enter | そのページへ |
| f | 全画面 |
| p | 発表者ビュー（カンペ・次のステップ・タイマー） |
| a | 自動再生（音声があれば流す） |
| l | 先のステップを薄く見せる（入／切） |
| b | 暗転 |
| q | 次のしおりへ（最後の次は元の位置へ） |
| s / Shift+s | 字幕（台本を 2 行ほどずつ）/ 字幕の大きさ S・M・L |
| o | スライド一覧（矢印で選んで Enter） |
| x / d / v | レーザーポインター / ペン / 消えるペン。Shift+d（またはツールバーの色のボタン）でペンの色 |
| Backspace（Shift+Backspace） | ペンを使っている間：このスライドの書き込みを削除（全部削除） |
| Esc | ツールを解除 |
| ? | キーの一覧 |

すべてのキー（Home/End、PageUp/PageDown、発表者ビューのキー）と URL の引数は [docs/reference.ja.md#発表](docs/reference.ja.md#発表)。

同じ操作のボタンを並べたツールバーが、開いたときに 5 秒ほど出る（その端末で初めてなら、出し方の 1 行を添える）。その後は、マウスを動かす・画面をタップすると出て、2.5 秒止まると隠れる。隠れている間は、左下の薄いボタン「ツールバーを表示」で出せる。ペンの線はスライドごとに残り、印刷と動画には出ない。

![ツールバー](docs/images/controls.png)

## テーマ

テーマは `themes/<名前>/` のフォルダで、中身は次の 2 つ。

- `tokens.css`：CSS の変数。ふつうは基調色 `--base` だけを書く。ほかの色（`--term` `--emph` `--muted` `--title`、淡色、`--series-*`）は `themes/default/tokens.css` が基調色から導く。どれも上書きできる
- `theme.json`（任意）：`{"name": "mylab", "extends": "default", "logos": ["logos/cover.png"]}`。ロゴは表紙に出る

```bash
mkdir -p themes/mylab
printf ':root{ --base: #006d5b; }\n' > themes/mylab/tokens.css
printf '{"name": "mylab", "extends": "default"}\n' > themes/mylab/theme.json
node kit/build.mjs examples/minimal/deck.html --theme mylab
```

テーマは作業フォルダの中（`<作業フォルダ>/themes/<名前>/`）にも置ける。自分のテーマのフォルダにも置ける：`EGATARI_THEMES` にフォルダの並び（区切りは `:`、Windows は `;`）を書くか、`~/.egatari/themes`（シンボリックリンクでもよい）を使う。探す順は 作業フォルダ → その `themes/` → 自分のテーマのフォルダ → 同梱の `themes/`（[リファレンス](docs/reference.ja.md#テーマ)）。編集アプリでは、自分のテーマのフォルダを 1 回だけ選ぶ（「テーマのフォルダを選ぶ…」。読み込むだけ。[編集アプリ](docs/editor.ja.md)）か、テーマを作業フォルダの `themes/` に置く。どちらもなければ、見つからないテーマの名前を言う警告を出して `default` でビルドする。Egatari ファイルは、そのテーマを中に持つ。同梱：`default`（中立）・`sumi`（中立）・`kokugo`（明朝。国語向け）・`tokiwa`・`murasaki`・`kogecha`・`asagi`・`bengara`（弁柄）。`business`（中立。ビジネス・ピッチ向けの紺と橙、ロゴなし）は、それを使ったファイルをビルドできるように同梱のまま残すが、新しいファイルでは選べない。機関のテーマとロゴは同梱しない。

## サンプル

| サンプル | 内容 |
|---|---|
| [`examples/minimal`](examples/minimal) | 日本語・6 枚（勾配降下法）。ステップ、KaTeX と `\hlE`、`{mark}`、`data-morph`、`m-sweep`、全ステップの台本。作り込んだサンプル（新しいスライドのテンプレートは `npm run new` で作る） |
| [`examples/tmlr2026-calibration`](examples/tmlr2026-calibration) | 英語・14 枚（TMLR 2026 の論文の紹介）。その作業フォルダだけのパーツ（`components/`）、スクリプトで作ったデータ（`scripts/` `data/`）、英語の TTS（`voice.json`）、テーマ `default` |
| [`examples/pitch-fictional`](examples/pitch-fictional) | 日本語・10 枚（架空の会社「株式会社レポミル」（報告書の下書きを作る SaaS）のピッチ）。`m-kpi`、`m-flow`（お金の流れと `pulse`）、`m-bars`（軸の広がり）、`m-quad`、`m-market`、テーマ `business`、スクリプトで書いたデータ（`scripts/` `data/`）。社名・製品・数字はすべて架空 |
| [`examples/kokugo-kanbun`](examples/kokugo-kanbun) | 日本語・11 枚（国語の授業）。`m-menu` の目次（各部へのリンクと「戻る」）、`m-kanbun` の漢文（『史記』、孟浩然「春暁」、杜甫「春望」、『論語』）、`m-kobun` の『枕草子』、`m-gendai` の現代文（サンプルのために書いた文章、縦書き）、テーマ `kokugo` |
| [`examples/heikin-chuouchi`](examples/heikin-chuouchi) | 日本語・10 枚と**本**（`article/` の 4 ファイル。章の番号・図・式・引用・本とスライドの行き来）。高校の数学（平均と中央値を、二乗と絶対値のズレの和の底として見る）。`m-curves`、`m-sweep`、`m-bars`、テーマ `default`。[egatari/examples](https://github.com/egatari/examples) からのコピー（`SOURCE.json`）。CC BY 4.0 |
| [`examples/rashomon`](examples/rashomon) | 日本語・7 枚（うち縦書き 5 枚）と**本**（`article.md`、縦書き）。高校で芥川龍之介「羅生門」を読む。`m-gendai`、テーマ `kokugo`。本文は青空文庫（著作権の保護期間満了）、読みの手引き・スライド・台本は CC BY 4.0。[egatari/examples](https://github.com/egatari/examples) からのコピー（`SOURCE.json`） |

`examples/tmlr2026-calibration` の `voice.json` は TTS の既定の声を使う。公開しているこのサンプルの動画は、著者本人の参照音声で読み上げたもの（参照音声はリポジトリに含めていない）。

`examples/minimal`：

![minimal のサンプル](docs/images/minimal-sheet.png)

`examples/tmlr2026-calibration`：

![tmlr2026-calibration のサンプル](docs/images/tmlr-sheet.png)

`examples/kokugo-kanbun`（「春暁」の読む順。一二点で、目が鳥から聞へ戻るところ）：

![kokugo-kanbun のサンプル](docs/images/kokugo-kanbun.png)

<a id="clone"></a>
## クローンして使う

ここから先は、このリポジトリを clone してツールを動かすときの手順（Studio 自体を修正するときや、`node` のスクリプトを直接使うとき）。clone しない使い方は [npm で使う（clone しない）](#npm)。

<a id="requirements"></a>
### 要るもの

**段 1（スライド）**

- [Node.js](https://nodejs.org/) 22.23.4 以上（22 系）・24.22.1 以上（24 系）・26.12.1 以上で、最新のセキュリティ修正を含むバージョン（[SECURITY.md](SECURITY.md) 参照）
- Google Chrome か Microsoft Edge：`kit/check.mjs`・`egatari pdf`・スクリーンショット・テストで使う（`playwright-core` で Chrome、なければ Edge を探す）。ビルドと発表には、ファイルを開くブラウザがあればよい。どちらもなければ `npx playwright-core install chromium` を実行する（Playwright の Chromium を代わりに使う）か、`CHROME_PATH=/path/to/chrome-or-chromium` を指定する
- あると良い：[uv](https://docs.astral.sh/uv/)。`node tools/get-fonts.mjs` で BIZ UDPゴシック（と BIZ UDP明朝）の TTF を取ってくると、build が uv で `pyftsubset` を動かし、フォントのうち使っている字だけを埋め込む。TTF（または uv）がなければ `@fontsource` の分割ファイル（WOFF2）のうち使う字を含むものを埋め込む。ファイルは大きくなるが見た目は同じ

**Windows**

インストールしたばかりの Windows には Node.js も Git もない。PowerShell で：

```powershell
winget install OpenJS.NodeJS.LTS Git.Git     # インストールしたら端末を開き直す
winget install astral-sh.uv Gyan.FFmpeg      # 任意：uv（フォントを小さくする）・ffmpeg（動画）
```

Edge は最初からあるので、Chrome がなくても品質チェックと PDF は動く。下のコマンドは PowerShell か Git Bash で打つ（`open` は `start` に読み替える）。Git がなければ GitHub から ZIP を落とす（Code → Download ZIP）。読み上げ音声を作る（段 2）には TTS のサーバーが要る。確認している mlx-audio は Apple silicon の Mac でしか動かない。Windows では、ほかの OpenAI 互換の TTS サーバーを使うか、編集アプリでステップごとに音声を作る・録音する（[docs/video.ja.md](docs/video.ja.md#tts-のサーバーmacwindowslinux)）。

**ブラウザ**

- ビルドした HTML の発表：Chrome/Edge 119 以上、Firefox 128 以上、Safari 18 以上（テーマが `--base` から淡色などを導くのに使う CSS の相対色の記法と `color-mix()` に対応しているもの）。それより古いブラウザでも表示はできるが、色はテーマの `--base` から導いたものではなく、既定のテーマから計算した固定の予備の色になる
- PDF（`egatari pdf`）・動画（`render/`）・`kit/check.mjs`・テストは Google Chrome（または Playwright の Chromium）だけで作り、確認している（Edge も同じエンジン）

**段 2（動画）**

- ffmpeg と ffprobe（`PATH` に置く）
- uv（`tts/` の小さな Python プロジェクトを動かす）
- OpenAI 互換の音声合成 API を持つ TTS のサーバー。たとえば [mlx-audio](https://github.com/Blaizzy/mlx-audio) で `mlx-community/Irodori-TTS-v5-Small-fp16`（日本語）か `mlx-community/VoxCPM2-8bit`（英語など）を動かす。Irodori の v5 のモデルには mlx-audio 0.6.11 以上が要る。場所は `IRODORI_URL`（既定 `http://localhost:8882`）。mlx-audio は Apple silicon の Mac でだけ動く。Windows・Linux では[ほかの TTS サーバー](docs/video.ja.md#tts-のサーバーmacwindowslinux)
- 参照音声：既定の声 `bob` と `alice`（合成した声。日本語と英語）はリポジトリの `tts/voices/` にある（[詳しく](tts/voices/README.md)）。npm のパッケージには含めていない。使う声がなければ、初めての `egatari tts` がこのリポジトリの決まったタグから取り寄せ、`tts/voices.json` の sha256 と比べて利用者のキャッシュのフォルダ（macOS は `~/Library/Caches/egatari/voices/`、Linux は `~/.cache/egatari/voices/`、Windows は `%LOCALAPPDATA%\egatari\voices\`）に置く。自分の声は `<名前>.wav` としてそこ（git 管理外）か `IRODORI_REF_DIR` に置く

### はじめ方（段 1：スライド）

```bash
git clone --depth 1 https://github.com/egatari/egatari-studio.git
cd egatari-studio
npm ci
node tools/get-fonts.mjs                            # 任意：埋め込むフォントを小さくする（build で uv を使う）

node kit/build.mjs examples/minimal/deck.html       # → examples/minimal/out/deck.html
open examples/minimal/out/deck.html                 # macOS。ほかの OS ではファイルをブラウザで開く

node kit/check.mjs examples/minimal/deck.html       # 品質チェック。最後の行が「エラー 0」になる
node bin/egatari.mjs pdf examples/minimal           # PDF（1 スライド 1 ページ）→ examples/minimal/out/deck.pdf
npm run sheet -- examples/minimal                        # 全スライドの最後のステップを 1 枚の PNG に（品質チェックで見えないものを目で見る）
node server/dev.mjs examples/minimal/deck.html      # 開発サーバー http://127.0.0.1:8730/（Ctrl+C で止める）
```

#### 自分のスライドを作る

```bash
npm run new -- talks/mytalk --theme default --title "発表の題名"
npm run build -- talks/mytalk/deck.html    # -> talks/mytalk/out/deck.html
npm run dev -- talks/mytalk/deck.html      # ブラウザで編集する
npm run check -- talks/mytalk/deck.html    # 最後の行が「エラー 0」になればよい
```

`npm run new -- <フォルダ>` は、きれいなテンプレートから `deck.html` と `narration.md` を作る（表紙と、ステップ・数式・強調・パーツの例のスライド。台本は全ステップぶん）。`"componentsCatalogue": "2"` の `egatari.json` も書く：新しいファイルは、対話型 AI への指示が説明するパーツライブラリ 2 でビルドする（その設定のないフォルダ、たとえば前からの作業フォルダは、パーツライブラリ 1 のまま）。選択肢は `--lang en|ja`（既定 `ja`）、`--theme <名前>`（既定 `default`）、`--title "…"`。空でないフォルダには書かない。テーマは後から `<html data-theme="business">` か `--theme business` で変えられる。`<html lang="en">` のスライドは本文の字が Source Sans 3 になり、品質チェックも英語の規格になる。もっと作り込んだサンプルは `examples/minimal/`。

新しいスライドにはどれも変わらない id（`<section class="slide" id="s-k3f9q2">`）があり、台本の見出しがそれを指す（`## 見出し {#s-k3f9q2}`）。見出しを編集しても、台本・音声・秒数の対応は崩れない。id のない頃に作った作業フォルダは、一度 `npm run ids -- talks/mytalk` を打つ：id を付け、`narration.md`・`audio/manifest.json`・`timeline.json`・`comments.json` のキーを付け替える（バックアップは `.cache/edits/`）。

### ブラウザで編集する（開発サーバー）

`deck.html` を手で開いて書き換える必要はほとんどない。開発サーバーを起動して、スライドの上で編集する。

```bash
node server/dev.mjs path/to/deck.html            # http://127.0.0.1:8730/ を開く（Ctrl+C で止める）
```

スライドの表示はいつもの発表と同じ（矢印・`p`・`a` などはそのまま使える）で、編集のツールはその外側に出る。スライドは sandbox の枠の中で動き、「どこを修正したいか」を示すことしかできず、編集のツールで「保存」を押すまで何も書き込まれない。スライドのファイルが変わると自動で読み込み直し、スライドとステップはそのまま残る。

1. **文字を編集する：`e` → ダブルクリック。** 編集できる要素に点線の枠が出る。ダブルクリックでその部分の HTML（と `\( … \)` の式）が開くので、編集して ⌘/Ctrl+Enter。`deck.html` のその要素だけが書き換わる
2. **台本を編集する：`n`。** 右に今のステップの台本が出る。編集して保存（発言の追加・削除・話者の変更もできる）。`narration.md` のそのステップだけが書き換わる
3. **コメントを保存する：Alt+クリック（Mac は ⌥ option キーを押したままクリック）。** 修正したいことを書く（「この図を大きく」「このスライドを 2 枚に分けて」）。コメントは `comments.json` に貯まり、`c` で一覧。AI エージェント（Claude Code・Codex・Gemini CLI など）に「comments.json のコメントを反映して」と依頼すると修正され、保存した時点で表示される
4. **元に戻す：** 書き換える前の `deck.html`・`narration.md` は `.cache/edits/` に保存される（新しい 30 個）

| `e`＋ダブルクリック：HTML を編集 | `n`：台本を編集 | Alt / ⌥ option+クリック：コメント |
|---|---|---|
| ![editor](docs/images/dev-editor.png) | ![narration](docs/images/dev-narration.png) | ![comment](docs/images/dev-comment.png) |

詳しくは [docs/dev-server.ja.md](docs/dev-server.ja.md)（[English](docs/dev-server.md)）。

### 構成

| 場所 | 中身 |
|---|---|
| `docs/contract.ja.md` | 規約（位置と時刻、パーツ、台本、タイムライン、強調、モーフ）。**まずここを読む**（[English](docs/contract.md)） |
| `docs/dev-server.ja.md`、`docs/editor.ja.md`、`docs/video.ja.md`、`docs/distributing.ja.md` | 手引き：開発サーバー、編集アプリ、動画にする、学習者への配布（[English](docs/dev-server.md)、[English](docs/editor.md)、[English](docs/video.md)、[English](docs/distributing.md)） |
| `docs/authoring-with-llms.ja.md` | 対話型の生成 AI（ChatGPT・Gemini・Claude など）で初めの下書きを作成する指示。共通の本体（標準パーツ）。セットの指示（stats・data・math・maps・kokugo・english・music・business・tools・science）は `docs/llm-parts/`。`tools/make-llm-guide.mjs` が作り、`node kit/llm-pack.mjs` がビルドする（[English](docs/authoring-with-llms.md)） |
| `docs/reference.ja.md` | リファレンス：スライドの記法、台本、長さ、テーマ、キー、URL の引数、すべてのコマンドの選択肢と環境変数（[English](docs/reference.md)） |
| `kit/` | ランタイム（`deck.js` `presenter.js` `tools.js`）、体裁、ビルド、台本の解析、品質チェック、ブラウザの起動。`kit/core/` は Node と編集アプリが共有するビルドの本体、`kit/templates/` は新しいスライドのテンプレート |
| `vendor/components/` | [egatari/components](https://github.com/egatari/components) のリリース（パーツ）のコピー。取り込んだバージョンをすべて残し、既定のバージョンは `components.lock.json` で固定。一覧は `vendor/components/CATALOG.md`。取り込みは `npm run components:update -- vX.Y.Z` |
| `themes/` | テーマ |
| `server/` | 開発サーバーとブラウザ上の編集 |
| `app/` | 編集アプリ（インストール不要）の元。`npm run build:app` で `dist/` に配信版（`dist/index.html`）と オフライン版のエディタ `dist/editor.html` を作る |
| `tts/` `render/` | 段 2：TTS（uv のプロジェクト）、動画のエクスポート |
| `skills/studio/` | ローカル用の Claude Code studio スキル |
| `plugins/egatari/` | make だけを含む、生成した軽量プラグイン |
| `tools/` | 新しいスライドのテンプレート（`new.mjs`）、テストと補助（`smoke` `test-*` `shot` `pdf` `get-fonts.mjs`） |
| `CHANGELOG.md` | バージョンごとの変更（英語） |

テスト（Chrome が要る）：

```bash
node kit/build.mjs examples/minimal/deck.html
node tools/smoke.mjs examples/minimal/out/deck.html /tmp/smoke     # タイムラインとスクリーンショット
node tools/test-components.mjs
node tools/test-tools.mjs examples/minimal/out/deck.html
node tools/test-controls.mjs examples/minimal/out/deck.html
node tools/test-links.mjs                                          # スライドへのリンク・戻る・埋め込み・m-menu・品質チェック
node tools/test-dev-server.mjs
node tools/test-app.mjs                                            # 編集アプリ（一時フォルダに dist/ をビルドする）
```

## フィードバックと貢献

- 再生中のファイルで `?` を押し、「**フィードバックを送信**」を押す（発表者ビューにもある）。バージョン・ブラウザ・OS・言語・モードだけを入れた [フィードバックの form](https://github.com/egatari/egatari-studio/issues/new?template=feedback.yml) が開く。スライドの中身は送信しない。`<html data-feedback="off">` で非表示にできる
- Claude Code では「感想を送って」と言う。スキルが作業中に困ったことを issue の下書きにまとめ、確認を取ってから作る
- 新しい図が欲しいときは、まずスライドの中で書く（インライン SVG か、その作業フォルダだけのパーツ）。パーツライブラリに入れたいときは [egatari/components に提案](https://github.com/egatari/components/issues/new?template=proposal.yml)
- 質問は [Discussions](https://github.com/egatari/egatari-studio/discussions) へ。貢献の仕方は [CONTRIBUTING.ja.md](CONTRIBUTING.ja.md)
- バージョンごとの変更は [CHANGELOG.md](CHANGELOG.md)（英語）

## セキュリティ

Egatari ファイルはコードとして扱う：スライドのスクリプトとパーツは、ブラウザと、品質チェック・エクスポートが使う headless Chrome の中で動き、build は作業フォルダの中のローカルのファイルを読む。信頼できるファイルだけをビルドし、開発サーバーで開くこと。信頼の前提と脆弱性の報告のしかた：[SECURITY.md](SECURITY.md)。Studio が端末に保存するものと消し方：[docs/privacy.ja.md](docs/privacy.ja.md)。

## ライセンス

- コード：[MIT](LICENSE)、Copyright (c) 2026 Gendo Kumoi。フォントと KaTeX のフォントは [NOTICE](NOTICE) を参照
- フォント：BIZ UDPゴシック・BIZ UDP明朝・Source Sans 3 は SIL Open Font License 1.1（BIZ UDPゴシックは [fonts/OFL.txt](fonts/OFL.txt)、BIZ UDP明朝は [fonts/OFL-BIZUDPMincho.txt](fonts/OFL-BIZUDPMincho.txt)、`@fontsource` のパッケージにはそれぞれのライセンスのファイルがある）。ビルドしたファイルはこれらの一部を埋め込む。KaTeX とそのフォントは MIT
- ロゴ：Egatari のロゴ（[assets/logo/](assets/logo/)、編集アプリのファビコンとアイコン）は MIT ライセンスの対象外。Egatari、または Egatari 互換のソフトウェア（Egatari のファイルを読み書きするもの）を指すためなら、手を加えずに使ってよい。[NOTICE](NOTICE) を参照
- 大学などの機関のロゴは含まない（機関のテーマは 0.4.0 の後に外した。[CHANGELOG.md](CHANGELOG.md)）。自分で追加したテーマとそのロゴは、それぞれの条件に従う
