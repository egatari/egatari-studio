---
name: m-model3d
display: 3D モデル / 3D model
version: 2.0.0
series: academic
tier: extra
summary: glTF（.glb）か STL の立体の形。ステップごとに向きを変え、形を分けて並べる・平面で切る・1 つを目立たせる。学習者はドラッグや矢印キーで回せる
steps: views の数 − 1（最初の view がステップ 0）
purposes: model
subjects: science
audiences: high-school
props: renderer, key, dur
---

歯車と軸のかみ合い、機械の断面、建物や道具の形を立体で見せるときに使う。

```json
{"models": [{"src": "data:model/gltf-binary;base64,…"}],
 "parts": {"歯車": {"color": "series-1", "explode": [0, 0.4, 0]}},
 "views": [{"yaw": -30, "pitch": 20}, {"yaw": -30, "pitch": 20, "explode": 1, "note": "分けて並べる"}, {"yaw": 20, "pitch": 20, "section": {"axis": "z", "at": 0}}]}
```

- `models`：`src` は .glb か STL の中身の base64。STL は 1 つにつき 1 つの形で、`name`・`color`・`explode` を付けられる
- `parts`：glTF のノードの名前ごとの `color` と `explode`（分けるときに動く向きと長さ `[x, y, z]`。モデルの対角線の長さを 1 とする。なければ中心から外へ）。同じ名前の形は 1 つのものとして扱う
- `color`：`obj-white`・`black`・`red`・`blue`・`green`・`yellow`・`orange`・`brown`・`purple`・`gray`・`pink`（どれも `obj-` を付ける）か、`series-1`〜`series-4`。書かないと series の 4 色を順に使うので、名前が 5 つ以上なら書いて見分けられるようにする
- `views`：`yaw`・`pitch`（度。省くと −30・20。前の view の向きは引き継がない）・`zoom`・`focus`（目立たせる形の名前）・`explode`（0〜1）・`section`（`axis` の軸に垂直な平面で切り、見ている側を外す。`at` は半分の大きさに対する −1〜1）・`note`（図の下の 1 行）
- 読まないもの：テクスチャ、材質、動き、圧縮（Draco、meshopt）、.glb の外のファイル
- 大きさ：形は 16 個まで。ファイルは 1 つ 10 MB くらいまでを目安にし、それより大きいものは三角形を減らしてから入れる。動画にする教材では、1 つの図の三角形を合わせて 4,000 枚までにする（超えると、動画では形の代わりに外形の箱になる）
- 断面は、閉じた形（すき間のない形）を前提にして切り口を塗る。穴のあいた STL では切り口が正しく出ない
- 学習者が回す：ドラッグか、模型を押すと右上に出るボタンか、模型を選んで（Tab）矢印キー（Home で元の向き）。次のステップに入ると作者の向きに戻る。動画と印刷は作者の向き
- 属性：`renderer`（`webgl` 既定・`svg`）、`key`（形の色と名前の見本、既定 true）、`dur`（1 ステップの秒数）

サンプルは `demo.html`。形は `tools/model3d-demo.mjs` が寸法から計算したもので、ほかの人のデータは使っていない。

<!-- llm: omit -->
作る人向けの注

- 3D の土台はライブラリのパーツ `view3d`。WebGL がないとき・文脈が失われているあいだ・印刷・動画・`renderer="svg"` では SVG で描く。どちらで描いたかは要素の `data-renderer`
- SVG で描くのは三角形 4,000 枚まで。それより大きいモデルは、印刷では WebGL の絵のまま出す。WebGL のない機械（動画のエクスポートを含む）では形ごとの外形の箱になり、`size` を報告する
- 絵は (k, t) と、学習者が回した量（次にステップに入るまで）だけで決まる
<!-- llm: end -->
