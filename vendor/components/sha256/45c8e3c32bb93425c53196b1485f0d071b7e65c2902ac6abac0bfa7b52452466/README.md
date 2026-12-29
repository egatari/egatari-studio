---
name: m-chat
display: 会話 / Conversation
version: 2.0.0
series: common
tier: specialized
set: tools
summary: 会話を 1 行ずつ、吹き出しで見せる。話す人の名前と顔、左右の位置、場面の一言
steps: 行の数（per-step で n 行ずつ、行の step で直接）
purposes: process
props: per-step, fade, stagger
---

接客・面談・問い合わせの受け答えなど、言葉のやりとりそのものを見せるときに使う。学習者に続きを選ばせるなら `m-chat-choice`。

子の JSON：`{"people": {"staff": {"name": "店員", "side": "right"}, "guest": {"name": "お客さま", "side": "left"}}, "lines": [{"who": "guest", "text": "もう鳴りません。"}, {"who": "staff", "text": "失礼しました。", "face": "sad"}, {"note": "レシートを受け取る"}]}`

- people：キーが `who` に書く id。`name`、`side`（`left`・`right`。省けば順に左右）、`tone`（`term`・`accent2` など）、`look`（描いた顔：`round`・`square`・`drop`）。教材のキャラクター（`egatari.json` の `cast`）と同じ id なら、名前・色・顔はそこから取るので書かなくてよい
- lines：`who` と `text`（`\n` で改行）、`face`（表情：`neutral`・`happy`・`sad`・`angry`・`surprised`・`fear`・`relaxed`）。台詞でない場面の説明は `{"note": "…"}`。`step`・`at` も書ける
- 高さ 440 px で 6 行ほど。長い会話はスライドを分ける
- 台本は台詞をそのまま読まず、間の説明を話す。台詞を声で聞かせるなら `cast` を使う。その場合、`form: band` は今の台詞を下のバーにも出すので、`form: face` か `form` なしにする

<!-- llm: omit -->
- 後の行が出ても前の行は動かず、消えない。字は 30 px から 27 px の間で入る大きさにし、27 px でも入らなければ `size` で知らせる
- 顔は目を開き、口を閉じた絵のまま（まばたきと口の動きは、スライドの横のキャラクターの役目）。画像のキャラクターも出す
- people にもキャラクターにもない id は、そのまま名前として出し、`data` で知らせる。people の知らない欄（`colour` など）と使えない値も `data` で知らせ、書かなかったものとして扱う
- 先のステップを薄く見せる表示では、後の行を薄く出す
<!-- llm: end -->

サンプルは `demo.html`（架空の店の会話）。
