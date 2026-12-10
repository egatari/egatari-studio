---
name: m-sampling
display: 標本抽出 / Sampling
version: 2.0.3
series: academic
tier: specialized
set: data
summary: 母集団から標本を取り、比率・平均の標本分布を積む
steps: 母集団→抽出→統計量と点→反復の 4 ステップ
purposes: model, spread
subjects: statistics, mathematics
audiences: high-school, university
props: dur, stagger, fast, size
---

母集団→標本→標本分布を説明する。`<m-sampling style="height:440px">` の子に JSON を置く。

- `balls`：色名と個数の辞書、計 2〜30 個。`of` の色の比率。基本 11 色の日英名、未知色は報告して灰色と名前
- `values`：2〜30 個の数。標本平均。`balls` とどちらか一方
- `n`：標本数。非復元は 1〜母集団数、復元は 1〜30。範囲外は報告して補正
- `replace`：戻すなら true、既定 false。`repeat`：1〜200 回（既定 40）。`seed`：整数（既定 1）
- `stat`：既定は玉で proportion、数で mean。`digits`：小数桁 0〜10（既定 2）

<!-- llm: omit -->
```html
<m-sampling style="height:440px"><script type="application/json">{"balls":{"赤":3,"青":2},"of":"赤","n":4,"replace":false,"repeat":40,"seed":1}</script></m-sampling>
```

復元抽出はコピーを動かし元の玉を残す。非復元抽出は元の場所を空け、記録後に戻す。ステップ 2 は一つずつ抽出し、ステップ 3 は比率の分子・分母または平均と最初の点を出す。ステップ 4 は残りの点を順に積み、最新の標本を表示する。最後に母集団の値の縦線と n・反復回数を出す。有限回のシミュレーションなので、標本統計量の平均は母集団値と必ずしも一致しない。

属性：dur はステップの秒数（1）、stagger はステップ 2 の抽出のずれ（0.25 秒）。ステップ 2 は dur + (n−1) × stagger 秒。fast はステップ 4 の秒数（2.5）。size は文字 px（0 なら 26、指定は 24 以上）。

注意：1184×440px が目安。標本は 1 行なので、大きな n・長い色名には広い要素が必要。文字を縮めず size を報告する。英語の行間はフォントの箱（約 1.45em）と余白を確保する。点の半径は 8 から 5px まで縮め、それでも積めなければ報告する。近い x の点は段を分けるが数値位置を保つ。比率の軸は 0〜1、平均は母集団値の最小〜最大（同値なら中央）。小さな整数範囲は整数目盛り、ほかは 1・2・5 系の間隔。玉の構成は「赤 3・青 2」、数の構成行は省く。

of 省略時は最初の色、存在しない色は報告して比率 0。stat が母集団の形式と矛盾するときは報告し、形式の既定に戻す。個数は非負整数、母集団は合計 2〜30。両形式の同時指定・不正な母集団は報告して抽出しない。seed は安全な整数（32 ビットに変換）、不正時は報告して 1。n・repeat・digits は範囲に丸めて補正する。

表示文は ctx.lang に従う。玉は名前も常に添え、色だけに頼らない。読み上げは構成、抽出規則、n、回数、母集団値、統計量の平均。作者の aria-label を保ち、SVG は読み上げ対象外。プレビューで先の結果を見せない。サンプルの数値と抽出はすべて架空のシミュレーション。
<!-- llm: end -->
