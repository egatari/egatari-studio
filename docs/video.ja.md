<!-- i18n: pair=video.md sha256=cfbac211eafb0dbb -->
# 動画にする（TTS → エクスポート）

[English](video.md) | 日本語

スライドと台本（`deck.html` + `narration.md`）から、ステップごとの動画と通しの動画を作る。規約は [contract.ja.md](contract.ja.md) §4–5。
TTS・動画のエクスポートの選択肢と環境変数の一覧は [reference.ja.md](reference.ja.md#tts)。

## 要るもの

- node（`npm install` 済み）、ffmpeg / ffprobe、[uv](https://docs.astral.sh/uv/)（TTS の Python 環境。`tts/pyproject.toml`）
- Irodori-TTS のサーバー（OpenAI 互換の HTTP API）。使うのは次の 2 つだけ
  - `GET  {IRODORI_URL}/v1/models`：起動の確認
  - `POST {IRODORI_URL}/v1/audio/speech`：1 行ずつ合成。本体は JSON
    `{"model": "mlx-community/Irodori-TTS-v5-Small-fp16", "input": "<文>", "ref_audio": "<参照音声の wav のパス>", "response_format": "wav"}`。
    `ref_audio` はサーバーが読むパス（サーバーが別のマシンならそちらのパス）。
    v5 のモデルには mlx-audio 0.6.11 以上が要る。v4.1 を使い続けるには、`tts.json`（下の節）に `{"engines": {"irodori": {"url": "http://localhost:8882", "model": "mlx-community/Irodori-TTS-v4.1-Small-fp16", "voiceBy": "ref"}}}` と書く。組み込みの `irodori` を置き換えるので、url・model・voiceBy の 3 つとも要り、`IRODORI_URL` は効かない。サーバーの場所は url に書く（例は `IRODORI_URL` の既定の http://localhost:8882）。1 回だけなら `--tts-model mlx-community/Irodori-TTS-v4.1-Small-fp16`
- 既定の参照音声 `bob` と `alice`（と `alice_en`・`bob_en`）は合成した声で、リポジトリの `tts/voices/` にある（[出どころ](../tts/voices/README.md)）。checkout ではそのファイルを使う。npm の包みには入れておらず、使う声がなければ初めての `egatari tts` が `https://raw.githubusercontent.com/egatari/egatari-studio/<タグ>/tts/voices/<名前>.wav` から取り寄せ（タグとファイルごとの sha256 は `tts/voices.json` に固定）、sha256 が合わなければ使わずに断り、合えば利用者のキャッシュのフォルダ（macOS は `~/Library/Caches/egatari/voices/`、Linux は `~/.cache/egatari/voices/`、Windows は `%LOCALAPPDATA%\egatari\voices\`）に置く。オフラインなら、手で落とす URL と置き場所を言って止まる。ほかの声は、wav を `<参照音声のフォルダ>/<名前>.wav` に置き、名前で指定する

| 環境変数 | 意味 | 既定 |
|---|---|---|
| `IRODORI_URL` | Irodori-TTS のサーバー | `http://localhost:8882`（既定） |
| `IRODORI_REF_DIR` | 参照音声のフォルダ（`--ref-dir` が優先） | `tts/voices/` |
| `MOTION_YOMI` | 読み辞書（`--yomi` が優先） | `tts/yomi.yaml` |

## TTS のサーバー（Mac・Windows・Linux）

`tts/synth.py` は、組み込みのエンジンで上の 2 つの API を使う。試しているのは [mlx-audio](https://github.com/Blaizzy/mlx-audio) で、これは Apple シリコンの Mac でだけ動く。ほかの道：

- **サーバーなし**：編集アプリの音声のパネルの「AI 音声をこの PC で作る」で、ステップごとにブラウザの中で音声を作る（WebGPU が要る）か、マイクで録音する（[editor.ja.md](editor.ja.md#台本の音声音声のパネル)）
- **Google Colab**：「AI 音声をクラウドで作る（Google Colab）」のためのノートブックと、その結果を編集アプリに取り込む機能を用意している。それまでは上のどれかを使う

## CLI でほかの TTS エンジンを使う（tts.json）

既定の Irodori-TTS と VoxCPM2 は Studio が選んだエンジン。CLI の `egatari tts` では、ほかの OpenAI 互換の音声合成サーバーと Gemini API も使える。編集アプリは台本を外へ送信しない（Colab で作るときは作成者が台本を含むファイルをエクスポートする）。

作業フォルダの外に次のような `tts.json` を置く。macOS と Linux では `~/.config/egatari/tts.json`（`XDG_CONFIG_HOME` があればその下の `egatari/tts.json`）、Windows では `%APPDATA%\egatari\tts.json`。場所を変えるには `EGATARI_TTS_CONFIG` を使う。

```json
{
  "engines": {
    "studio-voice": {
      "url": "https://speech.example.com",
      "model": "studio-tts",
      "voiceBy": "name",
      "apiKeyEnv": "STUDIO_TTS_KEY"
    }
  }
}
```

この例なら `egatari tts <作業フォルダ> --engine studio-voice` で選ぶか、`voice.json` に `"engine": "studio-voice"` と書く。同じ名前の定義を置くと、組み込みのエンジンも上書きできる。サーバーには `POST /v1/audio/speech` で合成を頼む。`GET /v1/models` で起動を確認できなければ警告して合成を試す。WAV 以外の応答は ffmpeg で WAV にする。

- `voiceBy: "name"` なら `voice.json` の `expert` と `novice` にサーバーが受け付ける声の名前を書き、`voice` として送る。`voiceBy: "ref"` なら今までどおり参照音声のパスを `ref_audio` として送る。別のパソコンで動くサーバーには、そのパソコンで読めるパスを使う（`--ref-dir`）。
- API キーは `apiKeyEnv` に書いた名前の環境変数から読む。`apiKeyFile` で作業フォルダの外のファイルを指定することもできる（相対パスは `tts.json` のあるフォルダから）。API キーだけを 1 行で書くか、`apiKeyEnv` も指定して dotenv ファイルの同じ名前の変数から読む。CLI は API キーを Bearer トークンとして送る（`"api": "gemini"` のときは下の節）。送り先が localhost 以外で URL が http のときは、API キーが暗号化されずに送られるので警告を出す。`voice.json` には API キーを書かない。
- 新しいエンジンの読み辞書は既定では使わない。`"yomi": true` を書くと日本語の台本に使う。組み込みと同じ名前を使う場合は日本語で引き続き有効で、`"yomi": false` で止められる。

### Gemini API（`"api": "gemini"`）

`api` には、サーバーへの送り方の種類を書く。書かなければ `"openai"`（上の `POST /v1/audio/speech`）。`"gemini"` と書くと、Google の Gemini API の Interactions API（`POST {url}/v1beta/interactions`）に合成を頼む。このとき台本の文は Google のサーバーへ送信される。送信するのは、作成者が CLI でこのエンジンを選んだときだけ。

```json
{
  "engines": {
    "gemini": {
      "api": "gemini",
      "url": "https://generativelanguage.googleapis.com",
      "model": "gemini-3.8-flash-tts",
      "voiceBy": "name",
      "apiKeyEnv": "GEMINI_API_KEY"
    }
  }
}
```

- `voiceBy` は `"name"` だけ。`voice.json` の `expert` と `novice` に、Gemini の既製の声の名前（`Kore`、`Puck` など）を書く。声の一覧は `GET {url}/v1beta/voices` で取れる。参照音声の声をまねる使い方（ボイスクローン）には対応しない。
- `model` は `gemini-3.8-flash-tts` か `gemini-3.8-flash-lite-tts`（どちらも日本語に対応）。
- API キーは `x-goog-api-key` ヘッダーで送る。`apiKeyEnv`・`apiKeyFile` の書き方は上と同じ。
- 話し方の指示や、文の中の間などの印は付けず、台本の文をそのまま読ませる。応答の形式は WAV（`"mime_type": "audio/wav"`、24 kHz・モノラル）を指定する。起動の確認は `GET /v1beta/voices` で行う。

## 手順

```bash
D=examples/mydeck          # deck.html と narration.md のあるフォルダ

# 1. build（タイムラインの確認用。音声はまだない）
node kit/build.mjs $D/deck.html

# 2. TTS（Irodori-TTS）
uv run --project tts python tts/synth.py $D --voices expert=bob,novice=alice
#    オフラインで流れを試すなら --dry-run（無音・7.5 字/秒の推定長）。一部だけなら --only "更新の式:2,更新の式:concl"（スライドのキーか id だけなら、そのスライドの全ステップ：--only 更新の式）

# 3. build し直す（audio/manifest.json を読み、音声の長さと cue をタイムラインに入れる）
node kit/build.mjs $D/deck.html

# 4. 出力（1280x720 × scale。1.5 で 1920x1080）
node render/render.mjs $D/out/deck.html --out $D/video [--fps 30] [--scale 1.5] [--full]

# 5.（なくてよい）音声入りの 1 ファイル。配る・編集アプリで開き直すため
node kit/build.mjs $D --portable      # 参加者に配る再生専用のコピーは --play-only
```

## 何ができるか

| 手順 | 出力 |
|---|---|
| tts/synth.py | `audio/seg_<digest>.wav`、`audio/seg_<digest>.json`（長さ・cue・TTS に渡した文字列）、`audio/manifest.json` `{segments:{"id:ステップ":{file,dur,cues,digest,engine}}}` |
| render.mjs | `clip_NNNN.mp4`（H.264 yuv420p・固定フレームレート・faststart、AAC 48kHz ステレオ）、`clip_NNNN.png`（最終状態）、`timeline.out.json`。`--full` で `full.mp4`、章（`sec` スライド）が 2 つ以上なら `chapter_NN.mp4` |

- NNNN はタイムラインの通し番号（0 始まり）。1 ステップ = 1 クリップ
- 音声はファイル全体で 1 回、続いた 1 本（48 kHz）として作る。各ステップの音声は、積み上げた時間の標本の位置にそのまま置くので、ステップの継ぎ目に隙間・重なり・クリック音が出ない。`full.mp4` と `chapter_NN.mp4` の音声は、その 1 本から 1 回だけ AAC にする（クリップから作り直さない）。タイムラインと 1 ms 以内で揃う。クリップの音声は、同じ 1 本の、そのクリップの最初のコマから最後のコマまでの区間
- `timeline.out.json` の `start_ms` / `end_ms` / `text` は、繋いだ動画の上の時刻（累積の開始時刻をコマ数に丸めたもの）。字幕やチャプターの印に使える

## 声

`--voices` > `<作業フォルダ>/voice.json`（`{"expert": "bob", "novice": "alice"}`）> 既定（1 人モードは bob、掛け合いは Expert = bob・Novice = alice）。日本語以外のファイルでは、名前 `X` に `X_en.wav`（`lang="en"` のとき。一般には `X_<言語>.wav`）があればそれを、なければ `X.wav` を使う。日本語の参照音声で VoxCPM2 に英語を読ませると訛るので、声ごとに英語の参照音声を置いておく。作り方の一つ：日本語の参照音声で TTS に決まった英文（"Please call Stella" の段落など）を何度か読ませ、いちばん流暢なものを採用する。名前は `<参照音声のフォルダ>/<名前>.wav`（`--ref-dir` > `IRODORI_REF_DIR` > `tts/voices/`）。voice.json にはパス（`"voices/me.wav"`、相対なら作業フォルダから）も書ける。既定の bob・alice はローカルにないことが多いので、自分の参照音声を voice.json で指定する。Egatari ファイルには参照音声を含めず、その声で作った音声だけが含まれる（[Egatari §5](https://github.com/egatari/egatari-spec/blob/main/egatari-1.0.md) の `recipe`）：Egatari ファイル（.ega.html）へのエクスポートは、voice.json が指す参照音声を除き（ステップの音声や添付になっていても）、スライドが使っていれば断る。品質チェックは作業フォルダの中の参照音声を知らせる。参照音声は作業フォルダの外に置く。

各行を合成したあと、前後の無音を削り（-45 dB、0.05 s 残す）、EBU R128 の loudnorm 2 パスで -20 LUFS / TP -1.5 dB / LRA 11 に揃え、行間 350 ms の無音を挟んで繋ぐ（`tts/core.py`）。

## 読み辞書

`tts/yomi.yaml`（`--yomi` か `MOTION_YOMI` で別の辞書に差し替えられる）を `tts/yomi.py` の規則で掛ける。`terms` は必ず仮名に置換（最長一致、より長い漢字語・英単語の一部なら置換せず警告、日本語を含まない発話には掛けない）、`watch` は文脈で読みが変わる語の報告だけ、`watch_kanji` は誤読の原因になった字を含む未登録語の警告。追加するのは「誤読を実測し、仮名化で読みが正しくなることを確認した語」だけにする（正しく読める語を仮名にすると韻律が落ちる）。辞書の前に、マイナス記号 `−`（U+2212）は必ず「マイナス」にする（自分の辞書でも、日本語を含まない発話でも）。Irodori-TTS の文字の正規化がダッシュの仲間として削除するため、そのままでは `−1` が「1」と読まれる（編集アプリの「AI 音声をこの PC で作る」も同じ規則。`kit/core/yomi.mjs`）。

## 音声入りの HTML

`node kit/build.mjs <deck>/deck.html --embed-audio` で音声を HTML に埋め込む。WAV は ffmpeg で AAC（64 kbps・モノラル、`.m4a`）にしてから埋め込む（結果は一時フォルダにキャッシュ）。ffmpeg がなければ WAV のまま入れて警告する。`--embed-audio` なしでは `audio/` の WAV を相対パスで参照する。

## エンジンと言語

`--engine`、`voice.json` の `"engine"`、台本の言語の順で決める（`ja` なら `irodori`、それ以外は `voxcpm2`）。組み込みのエンジンは `IRODORI_URL` のサーバーを使う。今回だけ URL やモデルを変えるには `--tts-url` と `--tts-model` を使う。台本の言語はスライドの `<html lang>` が既定で、`voice.json` の `"lang"` で指定できる。読み辞書は日本語だけに使う。

```json
{"lang": "en", "engine": "voxcpm2", "expert": "me"}
```

## キャッシュ

- **音声**：`seg_<digest>.wav` があれば合成しない。digest は `segDigest`（kit/narration.mjs）に、話者・TTS 用の文字列・声・エンジン・モデル・`voiceBy`（`"name"` のときだけ）・音量の目標・行間・無音除去の設定・読み辞書と適用規則（実際に使った辞書と `tts/yomi.py`）のハッシュを入れたもの。どれかが変われば作り直す（辞書を修正すると全ステップが作り直しになる）。dry-run は別の digest なので本番の音声と混ざらない。`--force` で作り直し
- **動画**：ステップごとに「最終状態の画素・動きの途中の 1 コマの画素・1 本の音声のうちそのクリップの区間（ステップの音声・パーツの音・背景の音楽）・dur・lead・anim・fps・scale」のハッシュを `<out>/.render-cache.json` にバックアップし、同じなら作らない。画面を撮って比べるので、CSS・パーツ・テーマを編集しても正しく作り直される（使う字が増えて字の埋め込みが変わると、見た目が同じでも作り直しになることがある）。`--force` で全部作り直し
- ステップが減ると、余った `clip_NNNN.*` は削除する（連番がずれないように）

## 長さの調整（timeline.json）

ステップの長さは `DECK.timeline()` が決める（自動再生と動画のエクスポートで同じ）：`dur = override.dur ?? max(anim, 音声 ? lead + 音声 + pad_after : hold)`。既定は lead 0.25 s、pad_after 0.6 s、hold 1.2 s。例外だけを `<作業フォルダ>/timeline.json` に書き、**build し直してから** render する。

```json
{"学習率と収束:concl": {"pad_after": 2.0}, "何を最小化するか:1": {"hold": 2.5}, "更新の式:0": {"dur": 6}}
```

- `pad_after` / `hold` / `lead` は音声との関係を保って伸ばす。`dur` は固定（音声が lead + dur を超えると末尾を切り、render が警告する）
- 動きの区間（anim）だけを fps で撮り、残りは最終状態の 1 枚を伸ばす。長さを変えても撮るコマは増えない
- 音声は lead 秒の無音のあとに、ステップの正しい累積の開始時刻（コマに丸めない）から置き、次のステップの始まりで切る。クリップの境目は累積の開始時刻をコマに丸めたもの。どのクリップも dur と 1 コマ以内で、ステップが多くてもずれがたまらない（短いステップも 1 コマはある）。パーツの音も丸めない累積の時刻に置く

## 背景の音楽

`node tools/video.mjs <作業フォルダ|.ega.html> --music <音声ファイル>`（または `render.mjs … --music <ファイル>`）で、動画の全体の下に音楽を 1 本流す。動画の始まりから 1 回流れ、台本の声の間は 12 dB 小さくなり（声の 0.25 秒前から下げ、0.6 秒後に戻す。0.8 秒より短い切れ目では戻さない）、最後の 3 秒で消える。音量はファイルの大きさ（RMS 0.05）から決めるので、設定するもの（秒・拍）はない。音量は台本の声の区間から決まった式で計算するので、同じ入力からは毎回同じ音声になる。使ってよい音楽だけにする。音楽は Egatari ファイルには含まれない（Egatari ファイルは音楽なしで再生する）。動画にだけ付く。

## キャラクター

キャラクターのいるファイル（形式の拡張 `cast`。`form` あり）では、動画にキャラクターが出て、ステップの全体で動くので、各ステップのすべてのコマを撮る。`node tools/video.mjs <作業フォルダ|.ega.html> --no-characters`（または `render.mjs … --no-characters`）でキャラクターなしの動画にする。場所は空いたまま。Colab のノートでは、3 の `CHARACTERS` のチェックを外す。

## Google Colab で動画にする

ffmpeg が入っていなければ、動画のノート（[colab/egatari-video.ipynb](../colab/egatari-video.ipynb)。エディタの「ファイル ▾」→「エクスポート ▸」→「動画（MP4）にする…」から開ける）を使う。CPU のランタイムで動く：CPU を選び、「すべてのセルを実行」、Egatari ファイル（`<名前>.ega.html`）と、付けるときは背景の音楽をアップロードする。ファイルに `tools/video.mjs` を掛け、`full.mp4` をダウンロードする（章が 2 つ以上あれば、章ごとの MP4 の ZIP も）。動画にはファイルに入っている音声が使われるので、先にエディタで保存する。Egatari ファイルを配布するのに動画は要らない。Egatari ファイルのまま再生できる。
