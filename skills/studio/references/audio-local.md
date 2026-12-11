# CLI：音声を付ける

コマンドを動かせるときだけ読む。チャットの利用者には Studio の音声のパネルを案内する。

## Studio の中で作る

作業フォルダか 1 ファイル（.ega.html）を Studio で開き、音声のパネルの「この PC で AI 音声を作る」を選ぶ。ブラウザの中の Irodori が使える。声は同梱の合成音声 bob・alice。作った音声を保存する。

## 任意：Apple シリコンの Mac でローカルのサーバーを使う

uv を用意し、次の 1 行で mlx-audio のサーバーをインストールして起動する（モデルの初回取得には通信が要る）。

```bash
uv run --with 'mlx-audio[server]' python -m mlx_audio.server --host localhost --port 8882 # IRODORI_URL の既定 http://localhost:8882 に合わせる
```

起動した端末は開いたままにする。別の端末で、egatari の包みから動かす（studio スキルの「コマンド：egatari」。`tts` には uv が要る：`npx egatari@~0.7.0-0 doctor` の `uv` の行）。声は包みに同梱の bob（1 人、または Expert）と alice（Novice）。掛け合いは依頼されたときだけ。

```bash
npx egatari@~0.7.0-0 tts <作業フォルダ> --voices expert=bob,novice=alice
npx egatari@~0.7.0-0 build <作業フォルダ>/deck.html
npx egatari@~0.7.0-0 build <作業フォルダ> --portable
```

音声をリポジトリに置くなら `tts` に `--format m4a` を付ける（WAV の代わりに小さい AAC。ffmpeg が要る）。キャラクター（`egatari.json` の `extensions.cast`）の口の動きの区間も manifest に書くので、AAC でも口が声に合う。

音声のあとに再ビルドして長さと cue を反映する。別のサーバーを使うなら `IRODORI_URL` で指定する。同じ PC の同梱の声を使うので、個人の常駐サービスや参照音声の設定は要らない。音声を聞き、読み間違いは台本の `{表示|読み}` か読み辞書で修正する。
