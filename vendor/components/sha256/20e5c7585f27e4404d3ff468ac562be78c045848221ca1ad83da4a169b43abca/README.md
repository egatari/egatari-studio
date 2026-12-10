---
name: m-timer
version: 2.0.8
series: common
tier: specialized
set: tools
summary: グループワークの進行タイマー。区切りごとに残り時間を大きく数え、区切りの一覧で今の区切りを示す
steps: 0 準備の画面、区切り 1 つが 1 ステップ（その長さ = sec 秒）
purposes: timebox
origin:
  kind: maintainer
variants: fade
props: （なし）
---

依頼にグループワーク・作業時間・制限時間があるときだけ使う。→ キーでステップを進めると数え始める。

子の JSON：`{"ready"?: {"title", "text"}, "phases": [{"title", "short"?, "text"?, "sec", "bells"?}], "bells"?: […], "labels"?: {…}}`

- 区切り（`phases`）は 8 つまで。`sec` は秒の整数（3 分なら 180）。`short` は右の一覧に出す短い名前、`text` は 2 行まで
- 最後の 1 分は時計と棒が強調の色（テーマの `--emph`）、最後の 10 秒は時計が点滅
- 字は `<html lang>` で日本語か英語。`labels` で変えられる：`ready` `total` `remaining` `done` `start` `next` `end` `min` `sec` `plus` `minus`
- プレーヤーが対応していれば ＋1 分・−1 分のボタンが出る（同じスライドにいるあいだは延ばした時間が残る）
- ベル（学会タイマーのように）：`"bells": [{"left": 300, "count": 1}, {"left": 120, "count": 2}, {"left": 0, "count": 3}]`（残り秒と回数）。全体か区切りごとに書く。書かなければ鳴らない

<!-- llm: omit -->
作る人向けの注（dev と確かめること）

- 元は雲居玄道が研修の資料のために作ったパーツ（ファイルの中のパーツからパーツライブラリへ。データの形はそのまま使える。古い書き方の `"done": "終了"` も `labels.done` と `labels.end` として受け付ける。`steps` 属性が無ければ区切りの数）
- ステップ k の t は経過時間なので、時計は (k, t) で決まる。`duration(k)` は作者の `sec`。fade（見せ方 0、これだけ）：区切りが始まると題・説明・時計が 0.4 秒でフェードして現れる
- 終わった区切りは `--muted`（透明にはしない。4.5:1 を保つ）、今の区切りは `--term` の枠と `--term-tint`
- 点滅は注目のためだけ（共通の決まり §1.2）。動画・最後の状態（t = ∞）では止まる。動きを減らす設定ではランタイムが t = ∞ で描くので、時計は始めから 0:00（ランタイムへの相談：時計のパーツは動きを減らす設定でも実時間で数えたい）
- 先のステップを薄く見せる表示（`ctx.preview`）でも先の区切りの時計は出さない（一覧はいつも全部見える）。`static preview = "none"`（先の時間は中身ではない。docs/conventions.md §1.2）
- ＋1 分・−1 分（仕様 §8.4 `ctx.extend(seconds)`、egatari-spec 485ae54）：render の ctx に `extend` があるときだけボタンを作る（Studio v0.4.3 には無いので出ない）。押すと `ctx.extend(±60)`。返り値が数ならそれを今の区切りの延長の合計とし、そうでなければパーツが合計を数える。縮めるのは 0:00 まで、延ばすのは 1 時間まで。延長は区切りごとの学習者の状態で、同じスライドにいるあいだは残り（`ctx.reset` でも残る。消えるのはボタンのフォーカスだけ。仕様 §8.4）、`ctx.entered`（ほかのスライドから入ったとき・飛んだとき）に戻る（2.0.0 から。1.x の `deck:pos` を聞く代わりはやめた）。`ctx.extend` が合計を返すランタイムでは、合計はランタイムが持つ（パーツは描くたびに `ctx.extend(0)` で読む）。変えたら `egatari-input`（`detail: {step, extend}`）。ボタンは 52 px の高さ、フォーカスがあれば `+` `-`。数字のキーは使わない。マウスで押した後はフォーカスを外す（Space で次のステップへ進めるように）
- 動画ではボタンを作らず、延長も使わない。印刷では隠し、作者の秒数で描く
- 区切りの始まりと終わりを `aria-live` で知らせる（毎秒は読まない）
- `static interactive = true`・`static viewerInput = true`（index.js だけ）
<!-- llm: end -->
