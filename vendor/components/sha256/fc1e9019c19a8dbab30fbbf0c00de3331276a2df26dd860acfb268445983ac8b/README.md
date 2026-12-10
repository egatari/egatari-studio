---
name: m-menu
version: 2.1.1
series: common
tier: standard
summary: スライドへのリンクのカードを格子か 1 列に並べる（目次・単元の選び方・困ったとき（症状のカードから対処のスライドへ））。カードは <a href="#<スライドの id>">、行ったスライドに「見た」の印
steps: ceil(カードの数 / per-step)（既定の per-step="0" なら 0：初めから全部）
purposes: contents, process
props: cols, layout, per-step, size, fade, stagger, visited
---

目次、授業の単元の選び方、「どこから見るか」を選ばせる 1 枚に使う。
<!-- llm: omit -->
カードは子に書いたふつうのリンクで、パーツは見た目（格子・丸の字・副題・印）を整えるだけ。押したときの動きはランタイム（`kit/deck.js`）が受け持つ
（[format spec §9.1A](https://github.com/egatari/egatari-spec/blob/main/egatari-1.0.md#91a-links-to-slides)、`docs/contract.md` §9）。

<!-- llm: end -->
```html
<m-menu cols="3" aria-label="今日の内容">
  <a href="#s-njd4kp" data-icon="一" data-sub="孟浩然">春暁</a>
  <a href="#s-uhqygr:2" data-icon="二" data-sub="読む順から">春望</a>
  <a href="lesson2.ega.html" data-sub="次の課">返り点の練習</a>
</m-menu>
```

- 子の `<a href>` 1 つがカード 1 枚。`href` は `#<スライドの id>`（そのステップ 0）か `#<id>:<ステップのキー>`（`0`・`1`・… か `concl`）。id は `npm run ids` が付けたもの。中身（文字・`<b>` など）がカードの題になる
- `data-icon`：題の左の丸に入れる短い字（`一`・`1`・`A` など。色は `--term`）。`data-sub`：題の下の副題（`--muted`）
- 困ったとき：`layout="list"`（1 列の横に長いカード）で症状ごとにカードを並べ、`data-msg` に画面に出る文をそのまま書く（カードの中に枠で出る）。対処のスライドの最後に一覧へ戻るリンク `<a href="#<一覧の id>">困ったときの一覧へ</a>`
<!-- llm: omit -->
- ほかのファイルへのリンク（`other.ega.html#s-…`）はふつうのリンクで、カードの右下に「別のファイル」の印。そのファイルは Egatari ファイル（.ega.html）には入らない
- 押すと：発表ではそのステップの最終状態へ、自動再生中ならそこから再生を続ける。行った先の左上に「戻る」（Backspace・Alt+←・ブラウザの戻る）
- 「見た」の印：このセッションでカードの行き先のスライドを開いたら、カードの右上に ✓（保存しない。開き直すと消える）。動画では付けず、印刷に出ない。
  見ている人の側の状態で、画面の決まり (i, k, t) の外（`m-kobun` のポップアップと同じ扱い）。`visited="false"` で付けない
<!-- llm: end -->
- ステップ：`per-step="n"` ならカードが n 枚ずつステップごとに出る（`data-from` から。同じステップの中は `stagger` 秒ずつずれる）。
<!-- llm: omit -->
まだ出ていないカードは押せず、Tab でも選べず、読み上げない。
<!-- llm: end -->
  `per-step="0"`（既定）なら初めから全部（ステップを使わない）。ステップは (k, t) だけで決まる
- 並び：`cols`（既定はカードの数から：3 枚までは 1 行、4 枚は 2 列、それより多ければ 3 列）。カードの高さの下限は CSS の `--mm-h`（既定 104px）、間は `--mm-gap`（18px）。
  本文いっぱいに置いて縦の真ん中にそろえるなら `style="height:100%;align-content:center;--mm-h:150px"`
<!-- llm: omit -->
- 字の大きさ：題は `size`（既定 34px）、副題はその 0.8 倍（本文の下限の 27px より小さくしない）
<!-- llm: end -->

サンプルは `demo.html`（4 枚、2 枚ずつ出る目次）と `examples/kokugo-kanbun` の 2 枚目（6 枚の目次）。

<!-- llm: omit -->
注意

- スクリプトなしで開いたとき（Egatari ファイル（.ega.html）の読める層、印刷の前の HTML）は、ふつうのリンクの並びとして読める
- パーツはカードの中身を組み替える（題・副題・丸の字を `span` で包む）が、`<a>` とその `href` は書いたまま
- CSS の transition は使わない（実時間で動くので、画面が (k, t) で決まらなくなる）
<!-- llm: end -->
