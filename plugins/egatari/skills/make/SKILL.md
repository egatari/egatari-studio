---
name: make
description: Egatari Studio で、構成案から Egatari のスライド・ステップ・パーツ・台本・本を作る。「動きのあるスライドを作って」「Egatari にして」「Egatari ファイルを作って」「教材を作って」で使う。Use for making Egatari slides, scripts and books.
---

<!-- generated; do not edit by hand -->

Always reply in the language the user writes in. Write slides and narration in the file's language.

# egatari:make：スライドと台本を作る

Egatari は、スライド・台本・音声・本を 1 つの HTML ファイルにまとめる形式です。ブラウザで再生でき、生成 AI で作成・修正できます（[仕様](https://github.com/egatari/egatari-spec)）。Egatari Studio はその編集アプリ <https://studio.egatari.org/>。[English](SKILL.en.md)

**指示のバージョン：0dfc7648**
**スキルのバージョン：0.7.0-rc.1**

Studio でコピーした指示書の「指示のバージョン」（前のバージョンの Studio では「指示の版」）と違えば、利用者に「新しいパーツがあります」（new parts are available）と伝える。
Claude Code では `/plugin update egatari@egatari`。Codex では `npx egatari@~0.7.0-0 skills update`。更新の道がないツールでは案内を省き、`egatari --version` のバージョンを利用者に伝える。
対話型 AI では Studio の『AI のスキルをダウンロード』で追加し直す。

インストールしたら、自動更新を有効にするよう利用者に依頼する。スキルの指示と品質チェックは Studio のバージョンごとに変わる。Claude Code では `/plugin` → Marketplaces → egatari → Enable auto-update（公式でないマーケットプレイスは、初めは自動更新が切れている）。Codex では Studio のリリースのたびに `npx egatari@~0.7.0-0 skills update`。対話型 AI では Studio を更新したら『AI のスキルをダウンロード』で追加し直す。

**古いバージョンの通知**：利用者が開いたファイルを Studio が作っていれば、その Studio のバージョンが書いてある。Egatari ファイル（`.ega.html`）では `<script id="deck-meta">` の `"generator":{"name":"egatari-studio","version":"…"}`、作業フォルダではビルドの出力 `out/deck.html` の `deck-meta` の `"version"`。そのバージョンが上の「スキルのバージョン」の行のバージョンより新しいときだけ（バージョンは数で比べる。0.6.10 は 0.6.9 より新しい）、次の 1 行を伝え、作業は止めずに続ける。伝えるのは 1 回の会話で 1 回だけ（studio スキルと合わせて 1 回）。<バージョン> は「スキルのバージョン」の行のバージョン。

- Claude Code：「Egatari のスキルが古いバージョン（<バージョン>）です。/plugin で更新できます（Marketplaces → egatari → Enable auto-update で自動に）。」
- Codex：「Egatari のスキルが古いバージョン（<バージョン>）です。`npx egatari@~0.7.0-0 skills update` で更新できます。」
- 対話型 AI：「Egatari のスキルが古いバージョン（<バージョン>）です。Studio の『AI のスキルをダウンロード』で追加し直せます。」

ファイルのバージョンがスキルのバージョンと同じか古いとき、バージョンが読めないときは何も言わない。Studio でコピーした指示書は「指示のバージョン」の行しか持たず、どちらが新しいかはわからないので、この通知には使わない（上の「新しいパーツがあります」だけに使う）。

## 進め方

まず材料・対象・長さ・言語・テーマを確認し、構成案を見せる。各項目は見出し・伝えたいこと・おすすめのパーツと理由・結論の行・材料。数値を作らない。利用者が構成案とパーツを承認したら書く。話者は既定で 1 人、掛け合いは依頼されたときだけ。

構成案を見せたら、承認を得るまで止まる（ファイルを書かない）。続きは利用者の回答を受けてから（`codex exec` なら resume で）。

下の共通の書き方に従う。書き終えたら、ファイルを書けるかどうかに応じて「書き終えたら」の手順で渡す。修正依頼を受けたら、その指摘を修正して返す。

## パーツを選ぶ

構成案のパーツは標準（standard）と専門（セットごと）から選ぶ。標準はいつも、専門はファイルの内容に合うセットだけを読む。特殊（extra）は README への道だけを載せる：材料にその形がはっきり要るときだけ、その README を読んで使う。大きさの上限や軽量・詳細の絞り込みは貼り付ける指示書だけのもので、このスキルには掛けない。予想してから確かめる（`m-predict`）は、授業・研修のファイルか、作者が聞き手に予想させたいと言ったときだけ構成案に入れる（SCORM の確認問題になる）。

- [standard](references/parts/standard.md)
- [stats](references/parts/stats.md)
- [data](references/parts/data.md)
- [algo](references/parts/algo.md)
- [ml](references/parts/ml.md)
- [math](references/parts/math.md)
- [maps](references/parts/maps.md)
- [kokugo](references/parts/kokugo.md)
- [english](references/parts/english.md)
- [music](references/parts/music.md)
- [business](references/parts/business.md)
- [tools](references/parts/tools.md)
- [science](references/parts/science.md)
- [extra](references/parts/extra.md)
- [local](references/parts/local.md)

## 本（article）

Egatari ファイルは、スライドと台本の横に**本**（教科書の章・論文・読み物）を持てる。本の本文は読む文章、台本はステップごとに話す言葉。本文を台本へ押し込まない（R-article）。

本を依頼されたら、[references/book.md](references/book.md) を読んでから構成案を作る。本は Claude Code（ファイルを書ける所）で書く。チャットに貼り付ける形はない。Studio の編集アプリは、本を読む・文字を修正する・リンクを確認する・印刷することはできるが、本を一から作ったり、章の構成を変えたりはしない。

配置は slides（スライド）と split（スライドと本）。flow・pages はまだない。

## 音声を付ける

Studio の音声のパネルで付けるよう利用者に案内する（この PC で AI 音声を作る・録音・Google Colab）。egatari-studio をインストールしていれば、その studio スキルの手順でローカルで付けられる。

## 書き終えたら

ファイルを書けるなら、新しいフォルダに `deck.html` と `narration.md` と、`{"componentsCatalogue": "2"}` だけの `egatari.json` を書く（新しいファイルはパーツライブラリ 2 でビルドする。ここに出てくるパーツは 2 のもの。`egatari.json` がないと前の 1 のままビルドされ、2 だけのパーツがビルドのエラーになる）。この場合は、下の R-output の灰色の枠（コードブロック）の代わりにファイルで渡す。`egatari-studio:studio` が使えれば、そのスキルへ進み、品質チェック・id の付与・ビルドを行い、Egatari ファイル（`.ega.html`）で仕上げる。使えなければ、Chrome か Edge で <https://studio.egatari.org/> を開き、スタート画面か「ファイル」メニューの「フォルダで作業する…」（Work in a folder…）でそのフォルダを選ぶよう利用者に依頼する。Safari・Firefox では、2 つのファイルの内容を「新規作成…」→「AI の出力を貼り付ける」（New… → “Paste the AI’s output”）に貼り付けるよう依頼する。

ファイルを書けなければ、Studio の「新規作成…」→「AI の出力を貼り付ける」に貼り付けられるように、下の R-output に従い、`deck.html` と `narration.md` の 2 つのコードブロックを返す。

どちらの場合も、初稿にスライドの id を書かない（R-noids）。Studio か id を付けるツールが後で付ける。修正では今ある id を変えない。

依頼されていないファイル（README・説明の文書・補助のフォルダ）は作らない。作るのは deck.html・narration.md・egatari.json と、数値や図に要るときだけ scripts/・data/・figs/。

## 使い終わりの感想を報告する

利用者が「感想を送って」「不具合を報告して」と言ったとき、または作業の終わりに品質チェックが一度で通った・何度も直した、という場面では、[報告の手順](references/feedback.md) を読んで従う（studio のスキルと同じ文）。利用者が送ると決めるまで、報告のための材料を集めない。同意なしに送らない。

# AI への指示

指示のバージョン：`0dfc7648`

短い **Egatari のスライドと台本**を 1 つ書いてください。ステップごとに出る HTML のスライド（`deck.html`）と台本（`narration.md`）で、どちらも自動で組まれ、品質チェックを受けます。ここにないものは使えません。スライドと台本は依頼された言語で書きます（どちらも同じ言語）。規格には **R-fit** のような名前があり、修正依頼は破った規格を名前で示します。依頼は最後の **頼みたいこと**（かその前の会話）にあります。空の項目やない項目はほどよく決め、A と B が両方残っていれば書き込みのある方に従います。

**よくある失敗：**

- **2 つの灰色の枠（コードブロック）はどちらも最後まで書いて閉じる。**コードブロックの途中で終わらない（R-output）。構成案がなければ、スライドは短くする（5〜8 枚）。指示に構成案とその範囲があれば、その範囲のスライドをちょうどその枚数だけ書く（エディタは 1 回に 6 枚までしか依頼しないので、収まる）
- **1280×720 のスライドの大きさ**（品質チェックが測る。R-fit）：本文の場所は 1184 × 443 px（565 px まで。`noconcl` なら 1184 × 558）。字は 32 px・1 行 46 px で、入るのは**およそ 8 行**。はみ出す 46 px ごとに 1 行を削る。**図やパーツの中もテキストはすべて 24 px 以上**
- **グラフと図：**パーツは大きさによらずテキストを 24〜28 px で描くので、決めるのはパーツの大きさ（R-fit）
- **その場で書く `<svg>`：**字は「表示の幅 ÷ viewBox の幅」で縮むので、viewBox を表示の画素で書く（`<svg viewBox="0 0 560 320" width="560" height="320">`）。`font-size` は 24 以上。`width:100%` と別の幅の viewBox を組み合わせない。合うパーツがあればパーツを使う

## 1. 出力の形

- **R-output** 出力は**ちょうど 2 つのコードブロック**にし、この順で、名前を `deck.html` と `narration.md` にする（始まりの行は ```` ```deck.html ```` と ```` ```narration.md ````）。間には何も書かない（前後に 1 行の添え書きはよい）。1 つのファイルを複数のコードブロックに分けない。ファイル・キャンバス・添付にせず、本文に書く。ほかのファイルを参照しない（画像・`{{FIG:…}}`・`{{JSON:…}}`・外の URL・`<link>` は使わない）。コードブロックの途中で終わらない（長すぎるなら枚数を減らす。ただし構成案の範囲を頼まれたら、ちょうどその枚数）
- **R-outline** **構成案だけ**を依頼されたら（長いものを 2 回に分けて作るとき）、`outline` という名前のコードブロック 1 つ（始まりの行は ```` ```outline ````）だけで返し、`deck.html` と `narration.md` は書かない：列が「番号」「見出し」「要点（1 行）」の Markdown の表で、スライドごとに 1 行、全スライドを順に。その後の指示は範囲を示す（「構成案の 7〜12 枚目」）ので、その見出しと要点のとおりに、ちょうどそのスライドを書く
- **R-noids** スライドの id を**書かない**。`<section class="slide">` に `id` を付けず、台本の見出しにも `{#…}` を付けない。id は取り込みでエディタが付ける。id のあるスライドを渡されたとき（修正依頼）は、今ある `id="…"` と `{#…}` を変えない

## 2. deck.html

### 2.1 骨組み

```html
<!DOCTYPE html>
<html lang="ja" data-theme="default">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>題名</title>
</head>
<body>
<div id="stage">
  <section class="slide cover noconcl static"> … </section>
  <section class="slide"> … </section>
</div>
</body>
</html>
```

- `lang`：`ja`・`en` など（スライドと台本の言語）。`data-theme`：ビジネス・ピッチは `sumi`、国語は `kokugo`、ほかは `default`
- `<script>` はパーツのデータ（§2.6）だけ。`<style>` は配置（大きさ・間隔）だけに使い、色は書かない

### 2.2 スライド

- 普通のスライド：`<h2>` の見出し、`<div class="body">…</div>`、`<div class="concl"><span>…</span></div>`（結論の行。短い 1 文）
- 数字・図・引用を使ったスライドには、結論の行の上に出典の行（`<p class="source">出典：…</p>`）を書く
- 肩見出し（見出しの上の短い言葉）を添えるなら、`<h2>` の直前に `<p class="kicker">` を 1 つ置く（普通のスライドだけ。`layout-tate` には置かない）。見出しには含めず、ステップ 0 で見せる。英語はテーマが大文字で表示するので、大文字で書かない。
- 表紙：`<section class="slide cover noconcl static">` に、あれば `<div class="venue">…</div>`、`<h1>題名</h1>`、あれば `<div class="au">…</div>`
- 章の扉：`<section class="slide sec noconcl static"><h1>章の題</h1></section>`
- `<section>` の class：`noconcl`（結論の行なし）、`static`（ステップなし）、`nostep`（箇条書きも初めから全部）、`layout-tate`（縦書き。kokugo のセットがあるときだけ）、属性 `data-morph`（§2.5）
- `.body` の中：`<p class="sub">` 小見出し、`<div class="big">` 主要な式、`<p class="note">` 補足、`<div class="thm">` 定理の枠、`<div class="cols">` 横並び、普通の `<p>` `<ul>` `<ol>` `<table>`
- **R-caution** `.body` に注意は `<div class="caution">…</div>`、警告は `class="caution warn"`。ラベルは自動で付く。
- 字の強調（色を付ける唯一の方法）：`term`（用語・問い）、`emph`（結論・問題・目標）、`muted`（既知の結果・控えめ）、`b`（太字）
- **R-headings** スライドの見出し（表紙と扉は `h1`、ほかは `h2`）は**すべて違う**ものにする（同じなら語を追加する）。そのスライドの台本の節は `## ` に続けて**見出しとまったく同じ文字列**で始める（`<br>` などのタグは除く）
- **R-colors** 色はテーマだけで：上の class と式のマクロ `\hlE` `\hlT` `\hlM`。16 進・`rgb()`・色の名前・`\color`・`\textcolor` は使わない。パーツや SVG の中では：**色はテーマの CSS 変数だけ**を使う：`var(--fg)` `var(--term)` `var(--emph)` `var(--muted)` `var(--accent2)` `var(--line)`。SVG では属性ではなく `style="stroke:var(--emph)"` で書く（`DECK.el` は `fill` `stroke` に `var(` があれば自動で style に回す）

### 2.3 ステップ（出す順 = 話す順）

- **R-steps** ステップ 0 は現れたときの姿で、文脈だけ（見出し・小見出し・導入の 1 文）。`data-step="k"`（k = 1, 2, …）の要素はステップ k で現れる。材料（箇条書きの項目・式・表の行・図の部分）は話す順に出す。式とそれを導く 1 文は同じステップ（`<div data-step="k">` で一緒に囲む）。1 枚のステップの数は 5 前後まで。表は、比べ方で見せ方を選ぶ。項目を 1 つずつ説明するなら行を話す順に出す。行列（縦に比べるもの、横に評価基準）や 2 本の軸の交差の表は、全体を見せてから注目する列・マスに印を付けるか、軸の列ごとに埋める。研究の位置づけの表では、本研究のマスに字で「本研究」と書く（色や太字だけで区別しない）。
- 結論の行は自動で**最後のステップ** `concl` になる（`data-step` を付けない）
- `data-step` が 1 つもないスライドでは、上の階層の箇条書きの項目（`.body > ul > li`・`.body > ol > li`）に 1, 2, … が自動で付く。1 つでもあれば自動にならないので、出すものすべてに付ける
- パーツは自分のステップを追加する（§3）。`data-from`（既定 1）から始まる
- つまりステップは `0 … max` と、結論の行があれば `concl`。`static` のスライドはステップ 0 だけ

### 2.4 数式（KaTeX）

- **R-math** 行内は `\( … \)`、別行は `\[ … \]`。式の中の `<` は `\lt`、`>` は `\gt`。標準のほかに使えるマクロ：`\hlE{…}`（emph）`\hlT{…}`（term）`\hlM{…}`（muted）、`\htmlId{ID}{…}`、`\htmlData{mark=ID}{…}`、`\htmlClass{…}{…}`、`\morph{ID}{…}`。`\newcommand` と `\color` は使わない。項の説明は `\underbrace{…}_{\text{…}}`・`\overbrace{…}^{…}`。`$$` は使わない。記号は最初に使う所で定義する（`\(\mu\)`：母平均）

### 2.5 強調とモーフ

- **R-marks** 台本の `{mark:ID}`（§4）は、**同じスライド**の目印に印を付ける。目印：スライドの中の `id="ID"` か `data-mark="ID"` の要素。式の一部は KaTeX の `\htmlId{ID}{…}` / `\htmlData{mark=ID}{…}`（build はこの 2 つと `\htmlClass` だけを許す）。同じ ID を何枚かで使うなら `data-mark` にする（id は文書の中で一意に）
- モーフ（なくてよい）：`<section class="slide" data-morph>` は前のスライドの要素を今の位置へ滑らせる。両方のスライドの要素に同じ `data-id="…"`、式の一部は両方に `\morph{ID}{…}`。ステップ 0 で見えている要素だけが動く

### 2.6 パーツ

- **R-components** パーツは一覧（§3）の Web Components `<m-…>` で、`.body` の中に置く。どれにも高さ（`style="height:380px"`）と `aria-label` を付ける。データは子の `<script type="application/json">…</script>` **1 つ**にその場で書く。**図の数字は正しく**（計算する。見た目のために値を作らない。架空の数字は架空と書く）。関数の式は算術の式だけで、コードとしては実行されない（`Math.exp(x)`・`x**2`）。動きが説明になる所だけに使う（たいていのスライドには要らない）
- 写真が要る所は、図の枠（テンプレートの「図」）と内容の説明を書き、画像は作成者が後で入れる

### 2.7 表し方を選ぶ

- **R-purpose** 表し方は習慣でなく、そのスライドで伝えたいことから選ぶ。作者がグラフの種類を言っていればそれに従う。表は全パーツの一覧を兼ねる。使うのは渡された文章にあるパーツだけ（§3 と、入っているセット）。入っていないパーツの方が合うときは、1 行のメモでそう伝える

パーツの候補はセットごとの参照ファイルで選ぶ。

- **R-whole** 箇条書き・数字のカード・円グラフは全体を一度に見せる。台本が 1 つずつ取り上げるときだけ 1 行ずつ出す（箇条書きなら全体に 1 つの `data-step` を付けるか、スライドに `nostep`）

### 2.8 スライドに収める（品質チェックのエラー）

- **R-title** 見出し：日本語は 26 字まで（全角 1・半角 0.5）、英語は 60 文字まで。コロンで終えない
- **R-concl** 結論の行：日本語は 35 字まで、英語は 70 文字まで。1 行
- **R-fit** 本文は 565 px（`noconcl` なら 680 px）より上で終える：1 枚におよそ 8 行・100 字・英語 60 語、または `big` の式 1 つと短い箇条書き 3 つ、または高さ 380 px までのパーツと短い 1 行（2 行なら 330 px まで）。入らなければスライドを分ける。字を縮めず、字の大きさを書かない
- **R-style** 日本語のスライドは常体（だ・である、体言止め）で、です・ます を使わない。句読点はファイル全体で 1 つの組（`、。` か `，．`）。英語のスライドは短い句で

## 3. パーツの一覧

どのファイルでも使える標準のパーツ。§6 の後にセットの指示があれば、その種類の材料のパーツが追加される。「steps」はパーツが使うスライドのステップの数（`data-from` から。既定 1）。秒で測る属性（動きの長さ・ずれ）は載せない（既定で台本に合う）。型が json の属性は、値に JSON を書く（`values="[0.1,0.5]"`）。「データの形」の `?` は省略できる欄。型を書いていない label・tex・note・tone は str、step は int、at は num。名前やラベルの `*…*` は斜体、`_` `^` は次の 1 字だけ下付き・上付き。記号のまま出すなら全角の ＿ ＾ ＊。

パーツは上のセットごとの参照ファイルから、必要なものだけ読む。

## 4. narration.md

```markdown
# 台本：<題名>

## 減衰の式
[0] 減衰の式です。時刻ごとに残っている原子の数を考えます。
[1] 残る数は、はじめの数に、時間とともに小さくなる指数関数を掛けたものです。
[2] {mark:n0|circle}{N₀|エヌゼロ} は、時刻ゼロのときの、はじめの数です。
[concl] 半分になるまでの時間は、崩壊定数だけで決まります。
```

- スライドごとに 1 つの節を、**スライドの順に、すべてのスライド（表紙も）について**：`## <スライドの見出し>`（R-headings）。`{#id}` は付けない（R-noids）
- **R-narr-steps** ステップの指定は `[0]` `[1]` … と `[concl]`。**どのスライドのどのステップにも台本を書き**（ステップ 0 から max まで、結論の行があれば `[concl]`）、**ないステップの指定は書かない**（`static` の表紙は `[0]` だけ。結論の行がなければ `[concl]` もない。`[01]` とは書かない）。ステップの中では、そのステップで現れるものだけを話す
- **R-dialogue** **既定は話者 1 人**で、話者名を書かない。掛け合いは依頼されたときだけ（3 人以上を依頼されても 2 役にし、最初にそう書く）：行を `Expert:` か `Novice:` で始め（続きの行は字下げ。話者なしは Expert）、認知的徒弟制の形にする：
  - Novice は相づち役にせず、学習者の疑問を代弁するか、「つまり〜ということですか」と言い換える
  - Expert は答えて具体例か比喩を 1 つ追加するか、言い換えを確認して（違えば修正して）1 歩進める
  - 理解の分かれ目（誤解しやすい所、「なぜ」が残る所）にだけ、1 枚に 1 回・2〜3 発言まで。ほかは Expert 1 人
  - 「なるほど」だけの発言、前の発言のくり返しは書かない。例：`Novice: つまり、大きいほど早く着くのですか。` `Expert: いつもではありません。大きすぎると谷を飛び越えます。大股で坂を下りすぎて、向こうの斜面に足が着くように。`
- `{note:…}` 発表者用
- `{cue}`：ステップの中の同期点。パーツの `cues(k)` の 1 つに 1 つ（パーツの説明が求めるときだけ）
- `{mark:ID}`・`{mark:ID|効果}`・`{mark:ID|効果|hold=秒}`・`{mark:clear}`：目印のことを言う言葉の**すぐ前**に置く。1 ステップに 1〜2 個まで。言葉でも言う。効果：`underline`（既定。手描きの下線を左から右へ）、`circle`（手描きの囲み）、`box`（角丸の枠）、`spot`（本文のうち対象のまわり以外を背景色で薄くする）、`laser`（光の点が対象の下へ滑ってきて少し留まる）
- **R-reading** `{表示|読み}` は **1 つの記号か 1 つの用語**の読み：`{θ|シータ}`、`{N₀|エヌゼロ}`、`{論語|ろんご}`。1 つの記号に星・プライム・添え字・ハットやバーが付いていてもよい（`{Q*|キュースター}`、`{θ̂|シータハット}`）。表示は普通の文字で書き、LaTeX にせず、式やいくつもの記号にしない（`{1-η|…}`・`{θとη|…}` は誤り：記号ごとに読みを付け、関係は言葉で言う）。読みは読みなしで読み違える語にだけ付ける（かなの読みは抑揚を崩しやすい）。読みは書いた所にだけ当たるので、付けた語がまた出てくるなら、出てくる所ごとに付ける
- **R-formula** **式を読み上げない**：台本に LaTeX・`\`・`^`・`_`・`a + b = c` のような文字列を書かない。式の意味を言葉で言う（§4 の例の [1]）
- 日本語の台本は話し言葉の です・ます。英語は話し言葉の英語。目安は 1 秒に日本語 5 字・英語 2.5 語。1 回の発言は 1〜3 文

## 5. 修正依頼

利用者が**修正依頼**（規格の名前の付いた指摘の一覧と、今のファイル）を貼り付けたら、その指摘だけを修正し、ほかは変えず、`id="…"` と `{#…}` をすべて変えず（R-noids）、また 2 つのコードブロックで返す（R-output）。依頼に一部のスライドしかなければ、そのスライドの `<section>` だけ（`<html>` なし）とその節だけを 2 つのコードブロックで返す（エディタが id で元の場所に戻す）。

## 6. 例

小さな例（架空。形を見るためで、中身はコピーしない）。ステップの数え方：2 項目の箇条書きはステップ 1〜2 と `[concl]`、箱が 4 つの `m-flow` はステップ 1〜4。いくつかのセットの指示の最後にも例がある。

### 共通（英語・default テーマ・強調・m-flow）

```deck.html
<!DOCTYPE html>
<html lang="en" data-theme="default">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>How a web page arrives</title>
</head>
<body>
<div id="stage">

<section class="slide cover noconcl static">
  <div class="venue">Computing basics, lesson 1 (a fictional course)</div>
  <h1>How a web page arrives</h1>
</section>

<section class="slide">
  <h2>Two programs take part</h2>
  <div class="body">
    <p>Opening a page is a conversation between two programs.</p>
    <ul>
      <li id="browser">The <span class="term">browser</span> asks for the page and draws it</li>
      <li id="server">The <span class="term">server</span> keeps the page and sends it back</li>
    </ul>
  </div>
  <div class="concl"><span>Every page load is a request and a reply</span></div>
</section>

<section class="slide">
  <h2>From the address to the screen</h2>
  <div class="body">
    <m-flow style="height:300px" aria-label="Four stages: type the address, send a request, send the page back, draw the page">
      <script type="application/json">{"nodes": [
        {"id": "a", "label": "Type the\naddress", "x": 10, "y": 100, "w": 250, "h": 110, "step": 1},
        {"id": "b", "label": "Send a\nrequest", "x": 315, "y": 100, "w": 250, "h": 110, "step": 2},
        {"id": "c", "label": "Send the\npage back", "x": 620, "y": 100, "w": 250, "h": 110, "step": 3, "tone": "term"},
        {"id": "d", "label": "Draw the\npage", "x": 925, "y": 100, "w": 250, "h": 110, "step": 4, "tone": "emph"}
      ], "edges": [
        {"from": "a", "to": "b"}, {"from": "b", "to": "c"}, {"from": "c", "to": "d"}
      ]}</script>
    </m-flow>
  </div>
  <div class="concl"><span>A slow page is slow in one of these four stages</span></div>
</section>

</div>
</body>
</html>
```

```narration.md
# Narration: How a web page arrives

## How a web page arrives
[0] Today we follow a web page on its way from a server to your screen.

## Two programs take part
[0] Opening a page is a conversation between two programs.
[1] {mark:browser}The browser is the program you look at. It asks for the page and then draws it.
[2] {mark:server}The server is a program on another computer. It keeps the page and sends it back when asked.
[concl] Every page load is a request and a reply.

## From the address to the screen
[0] Let us put the steps in order.
[1] First you type the address of the page.
[2] The browser turns it into a request and sends it to the server.
[3] The server finds the page and sends it back.
[4] The browser draws the page on the screen.
[concl] When a page is slow, one of these four stages is taking the time.
```
