<!-- i18n: pair=cli.md sha256=da3b705366e7e9a8 -->
# ほかのコマンドと設定

[English](cli.md) | 日本語

[README](../README.ja.md) の「npm で使う（clone しない）」に続く、`egatari` コマンドの細かい話。

ほかのコマンド（`ids`・`ids-of`・`sheet`・`comment-shots`・`portable`・`video`・`tts`）は `npx egatari --help` に出る。1 つのコマンドの使い方は `npx egatari <コマンド> --help`。`npx egatari ids-of <file.ega.html> […]` は、ファイルごとに 1 行で（タブ区切り。`--json` で JSON）、`docId`、ファイルの原稿から計算し直した `sourceSha256`（原稿のバージョン。音声を組み込んだ部分は含まない。ファイルに書かれた値と違えば stderr に警告）、ファイル全体の SHA-256（ファイルそのものを表す。配布や LMS への登録の照合用）を出す。誰が公開したかは署名（形式 §10、まだ実装していない）の役目。`npx egatari video <作業フォルダ | .ega.html>` はビルドしてから、今ある音声のまま動画にする（ffmpeg が要る）。相対パスは今いるフォルダから解く。ビルドが埋め込む既定のフォントは包みに入っている（`get-fonts` は要らない）。同梱のテーマのフォント（`asagi` の Zen Maru Gothic、`bengara` の Fraunces）も入っているので、同梱のテーマはどれも `npx egatari` だけでビルドできる。スライドの CSS や自分のテーマだけが名指せるほかの選べるフォント（Klee One など）は、別の包み `@egatari/fonts-extra` にある（`npm i -D @egatari/fonts-extra`、または `npx -p egatari -p @egatari/fonts-extra egatari …`。要るファイルなら `egatari build` と `check` が知らせる）。パーツライブラリのコピーは、ビルドが読む `index.js` と使用条件だけを入れる（README・例・変更の記録は入れない。`egatari doctor` が `index.js` を `components.lock.json` と manifest のファイルごとの sha256 で確認する）。TTS の既定の声は初めての `egatari tts` で取り寄せる（[README](../README.ja.md#requirements) の「要るもの」）。`egatari tts` は uv で `tts/synth.py` を動かし、Python の環境を利用者のキャッシュのフォルダに作る（別の場所にするには `UV_PROJECT_ENVIRONMENT`）。

`egatari build <作業フォルダ> --scorm` は LMS 用の SCORM 1.2 のパッケージを書く。`--scorm` に作業フォルダ（または `deck.html`）をいくつか渡すと（`egatari build ja/ en/ --scorm [-o out.scorm.zip]` など）、それぞれを再生専用にビルドし、翻訳を渡した順に 1 つのパッケージに入れる。学習者は活動を開くときに言語を選び、いつでも切り替えられる。どれか 1 つの言語で完了すれば活動は完了になる。[LMS で進み具合を取る（SCORM）](distributing.ja.md#lms-で進み具合を取るscorm)を参照。
