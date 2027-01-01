<!-- generated; do not edit by hand -->
# standard のパーツ

指示のバージョン：fac99abd

| パーツ | 内容 | steps | データの形 |
|---|---|---|---|
| `<m-bars>` | 棒をステップごとに 0 から伸ばす（縦棒・横棒・組の棒・積み上げ棒・雨温図・人口ピラミッド）。値の軸の上限をステップで広げて「軸を突き抜ける伸び」も見せられる | 組の step と scale の step の最大（既定は組 1 つ = 1 ステップ。per-step で n 組ずつ） | `{groups:[{label?,value?:num,values?:num[],err?:num\|any[],step?,at?,tone?,show?:"value"} (value or values),…],line?:{label,unit:str,values:(num\|null)[],range?:[num,num],digits?:int,tone?,step?},sig?:{from:int,to:int,group?:int,label?,step?}[],series?:{label?,tone?}[],scale?:{step,max?:num,at?}[],max?:num}` |
| `<m-cards>` | カード（番号の丸・アイコン・見出し・説明）を横一列か 2 段に並べ、ステップごとに出す。矢印で順を、枠の色で強調を見せる | カードの step の最大（既定はカード 1 枚 = 1 ステップ。per-step で n 枚ずつ） | `{cards:{n?:str,icon?:str,title:str,text?:str,step?,tone?}[]}` |
| `<m-compare>` | 2 つ（3 つまで）を横に並べて比べる表。一方の列、もう一方の列、それから行ごとの違い | 列の数 + 1（違いのステップ。diff も better もなければ列の数だけ） | `{sides:{label,tone?,step?}[],rows:{label?,values:(str\|num)[],diff?:str,better?:int}[]}` |
| `<m-contrast>` | 研究の位置づけの図。問いごとに従来の答え（不明は破線）と本研究の答えを並べるか、近い研究の仮定のカードと本研究のカード（外した・加えた）を並べ、ステップで出す | answers は 問い → 従来の答え → 矢印と本研究の答え（order="row" で行ごと）。assumptions は 近い研究 → 本研究の行（残した・外した）→ 加えた → 得られること。order="whole" で 1 | `{kind?:"answers"\|"assumptions",heads?:[str,str,str],selfLabel?:str,rows?:{q:str,after:str,basis?:str,before:{text?:str,by?:str,unknown?:bool,near?:str}}[],studies?:{label,chips:str[],result:str}[],self?:{dropped?:str[],kept?:str[],added?:str[],result:str}}` — answers：rows は [{"q", "before": {"text", "by"} か {"unknown": true, "near"}, "after", "basis"?}]。assumptions：studies は [{"label", "chips", "result"}]、self は {"kept", "dropped", "added", "result"} |
| `<m-ctable>` | 分散分析表・分割表・潜在結果の表を、ステップごとに埋める。使ったセルと埋めたセルを示し、表の下に式。計算を確かめる | 埋めるステップの数（anova は値の列の数、contingency は計・期待度数・χ²・オッズ比、po は 3） | `{kind:"anova"\|"contingency"\|"po"\|"table",rows?:(object\|str\|any[])[],cols?:str[],n?:num[][],margins?:bool,expected?:num[][],chi2?:num,or?:num,units?:{id?:str,t:0\|1,y0:num,y1:num}[],ate?:num,naive?:num,header?:str[],note?}` |
| `<m-curves>` | 同じ座標軸に線を 1 本ずつ引く（線の名前は凡例でなく線の端に直接書く） | step の最大（既定は系列の数） | `[{label?,f?:str,pts?:[num,num][],tone?,step?,labelAt?:num,color?:str,dash?:bool,xr?:[num,num],area?:any[],areaLabel?:str\|any[],at?,anchor?:"right"\|"left"\|"above"\|"below"\|"top"\|"bottom"\|"start"\|"middle"\|"end",dx?:num,dy?:num,ly?:num} (f or pts),…]` — データは配列そのもの（{"series": […]} ではない）。軸は属性に書く（xr="[0,10]" xl="…"）。式の欄は f で、変数は x（fn・u ではない） |
| `<m-cycle>` | 循環の図。項目の箱を円の上に 12 時から時計回りに並べ、円に沿った矢印でつなぐ（最後から最初へ戻る矢印も） | ステップの数（既定は 1 つ = 1 ステップ。per-step で n 個ずつ、`node` の step が優先） | `{nodes:{id?:str\|int,label?,tex?,note?,tone?,step?,at?}[],center?:{label?,tex?,note?,tone?,step?,at?},edges?:{from:str\|int,to:str\|int,label?,tone?,dash?:bool,step?,at?}[]}` |
| `<m-fishbone>` | 原因と結果の図（特性要因図・フィッシュボーン図）を、大骨を 1 本ずつ足していき、最後に結果（頭）を出す。座標は書かず、配置はパーツが決める | 大骨の数 + 1（頭）。節と edges の step があればその最大 | `{effect:{label?,tex?,note?,tone?,step?,at?},nodes:{id:str\|int,label?,tex?,note?,tone?,parent?:str\|int,step?,at?}[],edges?:{from:str\|int,to:str\|int,label?,tone?,dash?:bool,step?,at?}[]}` — parent のない節が大骨（分類）、その子が原因、孫が細かい原因（3 段まで） |
| `<m-flow>` | 流れ図の箱と矢印をステップごとに出して、図を作り上げる | nodes と edges の step の最大 | `{nodes:{id:str\|int,label?,tex?,x?:num,y?:num,w?:num,h?:num,step?,tone?,at?,shape?:str}[],edges?:{from:str\|int,to:str\|int,step?,label?,tone?,dash?:bool,kind?:"money"\|"service"\|"data",amount?:str\|num,shift?:num,pulse?:bool\|any[],pulseAt?:num,offset?:num,at?,loop?:bool\|str}[]}` |
| `<m-kpi>` | 大きな数字のカード（KPI）をステップごとに出す。数字は数え上げ、下に増減の矢印と一言 | カードの step の最大（既定はカード 1 枚 = 1 ステップ。per-step で n 枚ずつ） | `{cards:{label?,value:num,digits?:int,unit?:str,prefix?:str,from?:num,tone?,delta?:{dir?:"up"\|"down",text?:str,good?:bool},note?,step?,at?}[]}` |
| `<m-matrix>` | 研究の位置づけの表。2 本の軸の交差の表（マスに研究の名前、本研究のマスを枠で結論の 1 文と、空きマスは — と注、下に設計の行）か、研究 × 要素の表（✓ △ × や短い字、列の上に要件の出どころ）を、ステップで埋める | cross は 軸と空の表（0）→ 従来（1）→ 本研究（2）→ 注（3、none のマスがあるときだけ）、order="whole" で 1。attributes は whole で 1、col・row で 列・行の数 + 1（枠） | `{kind?:"cross"\|"attributes",rows?:object\|any[],cols?:object\|any[],cells?:(any[]\|object)[][],marks?:{mark:str,text:str}[],design?:{cols:str[],rows:{label?,self?:bool,cells:str[]}[]},self?:str}` — cross：rows・cols は {"axis", "values"}、cells[r][c] は研究の名前の並び・{"self": true か "結論"}・{"none": "理由"}、design は {"cols", "rows"}。attributes：cols は名前か {"name", "source"}、rows は {"label", "cells", "self"?} |
| `<m-menu>` | スライドへのリンクのカードを格子か 1 列に並べる（目次・単元の選び方・困ったとき（症状のカードから対処のスライドへ））。カードは <a href="#<スライドの id>">、行ったスライドに「見た」の印 | ceil(カードの数 / per-step)（既定の per-step="0" なら 0：初めから全部） | 子の `<a href>`（JSON ではない） |
| `<m-pie>` | 円グラフとドーナツグラフ。切れの名前と値・割合は、大きい切れなら中に、小さい切れなら外に引き出し線で書く | 既定は 1（全部を一度に）。per-step で n 切れずつ、切れの step で直接 | `{slices:{label?,value:num,tone?,step?,place?:"auto"\|"in"\|"out"}[],center?:str}` — 切れは "slices" に書く（"data" や "groups" ではない）。value は数（"26%" のような字ではない）。12 時の位置から時計回りに、書いた順に並ぶ |
| `<m-predict>` | 予想してから答えを開く。選択肢ごとの人数を棒で見せ、答えのステップで正解に枠 | 0 問いと選択肢、1 人数の棒、answer-step（既定 2）で答え | `{question?:str,choices:{label,tone?}[],answer:int,counts?:int[],note?,labels?:{correct?:str}}` — choices は {"label": …} の並び（字の並びではない）。answer は正しい選択肢の番号（0 から数える）。counts（省略可）は選択肢ごとに 0 以上の整数を 1 つずつ |
| `<m-quad>` | 2 軸の位置づけ（ポジショニングマップ・SWOT 風の 4 象限）に、点をステップごとに 1 つずつ置く | 点の step と to.step の最大（既定は点 1 つ = 1 ステップ） | `{x?:{lo?:str,hi?:str},y?:{lo?:str,hi?:str},quads?:{tr?:str,tl?:str,bl?:str,br?:str,fill?:str},items:{label?,x:num,y:num,step?,at?,tone?,anchor?:"right"\|"left"\|"above"\|"below",r?:num,self?:bool,to?:{x:num,y:num,label?,step?,at?}}[]}` |
| `<m-scatter>` | 散布図。点の組（系列）をステップごとに出し、そのあと傾向の線（最小二乗の直線か、書いた 2 点）を引く | 系列の数 ＋ 傾向の線（既定は系列 1 つ = 1 ステップ、そのあと線をまとめて 1 ステップ。系列・線の step で直接） | `{series:{label?,tone?,step?,at?,points:([num,num]\|{x:num,y:num,label?,anchor?:"right"\|"left"\|"above"\|"below"\|"top"\|"bottom",tone?})[]}[],trend?:str\|{fit?:"linear",pts?:[[num,num],[num,num]],series?:int\|any[],label?,tone?,dash?:bool,step?,at?,digits?:int}\|[the same {…},…]}` — 点は [x, y] か {"x", "y", "label"}。軸は属性に書く（xr="[0,10]" xl="…"）。trend は "linear" か {"fit": "linear", "label": "…"} か {"pts": [[x0, y0], [x1, y1]]} |
| `<m-timeline>` | 年表。出来事を時間の軸の上に 1 つずつ出す。期間は軸に沿って長さのとおりに描き、重なれば段を分ける。end は含まない（"1912" は 1912 年の初め） | 出来事の数（既定は時刻の順に 1 つ = 1 ステップ。per-step で n 個ずつ、`node` の step が優先） | `{nodes:{id?:str\|int,label?,tex?,note?,tone?,when:num\|str,whenLabel?:str,end?:num\|str,lane?:str,step?,at?,after?:(str\|int)[],progress?:num}[],edges?:{from:str\|int,to:str\|int,label?,tone?,dash?:bool,step?,at?}[]}` — when / end: a number or "YYYY", "YYYY-MM", "YYYY-MM-DD", or a time of day "HH:MM" (a day's schedule; do not mix with dates); end is exclusive ("1912" is the start of 1912). whenLabel: the date text shown instead of the computed one (when still sets the position). A `node` with end is a period (a band); lane groups bands into named lanes |
| `<m-tree>` | 階層・分類の木（組織図、生物の分類など）を、根から 1 段ずつ広げていく。座標は書かず、配置はパーツが決める | 節の深さの数（by="level"、既定）か節の数（by="node"）。節と edges の step があればその最大 | `{nodes:{id:str\|int,label?,tex?,note?,tone?,dash?:bool,parent?:str\|int,branch?:str,step?,at?}[],edges?:{from:str\|int,to:str\|int,label?,tone?,dash?:bool,step?,at?}[],path?:(str\|int)[],pathStep?:int,pathNote?:str}` — parent のない節（根）はちょうど 1 つ |
| `<m-vector>` | 平面のベクトルの和・差・スカラー倍・正射影・内積と、2 × 2 の行列の 1 次変換・固有ベクトル・基底の取り替えを 1 ステップずつ。右に式 | ベクトル → ops を 1 つずつ → 行列の変換（matrix があれば）→ 新しい基底（basis があれば） | `{range?:[num,num,num,num],vectors:{id:str,v:[num,num],label?,from?:[num,num]}[],ops?:[{sum?:[str,str],diff?:[str,str],scale?:[str\|num,str\|num],proj?:[str,str],dot?:[str,str],as?:str,label?,value?:num\|num[],note?} (sum or diff or scale or proj or dot),…],matrix?:[[num,num],[num,num]],basis?:[[num,num],[num,num]],basisLabels?:[str,str],show?:("grid"\|"unit"\|"eigen"\|"det")[]}` |
| `<m-venn>` | 2 つか 3 つの集合の円（ベン図）。集合を 1 つずつ出し、最後に重なりを強めてその中の項目を出す | 集合の数 + 1（overlaps="each" なら 集合の数 + 項目のある重なりの数。項目のある重なりがなければ重なりすべての数：2 集合で 1、3 集合で 4） | `{sets:{label,tone?}[],regions?:{A?:str[]\|str,B?:str[]\|str,C?:str[]\|str,AB?:str[]\|str,AC?:str[]\|str,BC?:str[]\|str,ABC?:str[]\|str}}` |

### `<m-bars>`

データ（子の `<script type="application/json">`）の例: `{"series":[{"label":"売上"}],"groups":[{"label":"1 年目","value":1.2},{"label":"2 年目","value":3.4}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `orient` | string | `"v"` | v（縦棒）か h（横棒。順位や比較に） |
| `max` | number | `0` | 値の軸の上限（0 = 自動。scale があれば最初の上限） |
| `unit` | string | `""` | 値の単位（数字の後ろに付ける。億円、%、社 など） |
| `digits` | number | `0` | 値の小数桁 |
| `per-step` | number | `1` | 1 ステップに出す組の数（0 = 全部をステップ 1 で） |
| `count` | bool | `false` | 値の数字を伸びに合わせて数え上げる |
| `ticks` | bool | `true` | 値の軸の目盛りと格子 |
| `al` | string | `""` | 値の軸の名前 |
| `stack` | bool | `false` | 組の値を 1 本に積み上げる（積み上げ棒）。\ |
| `mark` | string | `"bar"` | bar（棒）か dot（点。平均と誤差棒を、0 からの棒にせずに見せる） |
| `mirror` | bool | `false` | 系列 2 つを真ん中の列から左右へ背中合わせに（人口ピラミッド）。最初の組がいちばん下 |

年ごとの売上・費用、聞き取りの結果の順位、導入の前と後の比較など、量を 1 つずつ見せて比べるときに使う。

- group：`label`（`\n` で 2 行）、`value`（系列が 1 つ）か `values`（系列の数だけ）、`err`（誤差棒）、`step`（既定は per-step から）、`at`（ステップの中の開始秒。既定は同じステップの中で stagger ずつずらす）、`tone`（`emph` などテーマの変数の名前。その組の棒をすべてその色にし、値の数字も同じ色にする）
- series：`label`（系列が 2 つ以上のとき、最初の組の棒に直接書く。縦棒は棒の上、横棒は値の数字の右（負の棒は下・左）。凡例は作らない）、`tone`（既定は `--series-1..4` の順。系列が 1 つなら `--term`）
- scale：`[{"step": 3, "max": 27, "at": 0.4}]`。そのステップの at 秒から zoom 秒かけて、値の軸の上限を max へ動かす（対数で補間）。動く間は前の上限までの範囲を薄く塗って残し、目盛りは前の組と次の組を入れ替える。上限を超える棒は軸の上端で止まり、上限が広がるにつれて伸びる
- `err`：± 数か `[下, 上]`（区間の端）。`values` の組では系列ごと。何の区間かは見出しか図の下の文に書く（スライドに脚注はない）
- `mark="dot"`：棒の代わりに点（平均と誤差棒）
- `sig`：`[{"from": 0, "to": 2, "label": "**"}]` で組 0 と組 2 を括弧でつなぐ（`group` で組の中の系列どうし）。縦棒の、積み上げでない棒だけ
- 横棒（`orient="h"`）は組の名前を左に、値を棒の右に書く。順位を見せるなら `ticks="false"` で目盛りを出さなくてよい
- 積み上げ棒（`stack="true"`、`"percent"` なら各組 100 %）：組の `values` を横に並べず 1 本に積み上げる（全体と内訳を組ごとに見せるとき）。合計を棒の端に、それぞれの値を区切りの中に書く。軸の上限は合計から決まる。組の `tone` は合計の数字の色。値は 0 以上にする（負の値は 0 として描く）

- 雨温図（`line`）：`"line": {"label": "気温", "unit": "℃", "values": [3.2, …], "range": [-10, 30]}`。棒が降水量（`al` と `unit` も書く）、線が気温で、目盛りは左が線、右が棒。値は組と同じ数（`null` で線が切れる）。線は棒の次のステップで引く（`step` で変える）。都市を並べて比べるときは `max` と `range` をそろえる。単位の違う 2 つの量を重ねるのは、雨温図のように読み方が決まっている図だけにし、ほかは図を 2 つに分ける
- 人口ピラミッド（`mirror="true"`）：系列 2 つを、真ん中の年齢の列から左右へ伸ばす。値は両側とも正の数。**配列の最初の組がいちばん下**（0〜4 歳から書く。`orient="h"` とは逆）。既定では全部がステップ 1 で出る。比べる図どうしは `max` をそろえる
- `line` と `mirror` では棒の値を書かない。書きたい組だけ `"show": "value"`

注意

- 値の数字は既定で棒が伸びきってから出す。伸びる途中の値は読めてしまうと「データ」に見えるため。数え上げたいときだけ `count="true"`。積み上げ棒で `count="true"` にすると数え上げるのは端の合計だけで、区切りの値と系列の名前は伸びきってから出る（ステップの長さはその分 0.35 秒長い）
- 系列の名前は最初の組の棒に書くので、組の棒が細いと隣の系列の名前と重なる。系列は 2〜3 つまでにする

### `<m-cards>`

データ（子の `<script type="application/json">`）の例: `{"cards":[{"icon":"user","title":"聞く","text":"相手の困りごとを聞く"},{"icon":"bulb","title":"考える","text":"案を 3 つ出す"},{"icon":"rocket","title":"試す","text":"小さく作って見せる"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `layout` | enum | `"row"` | row：横一列。grid：2 段（4 枚までは 2×2、5〜6 枚は 3×2） |
| `arrows` | bool | `false` | カードの間に順の矢印（grid では 1→2→3→4 の Z の順） |
| `nums` | bool | `false` | 番号の丸を出す（カードの n が優先。n だけ書いたカードはそれを出す） |
| `hilite` | string | `""` | 強調するカード：last か番号（1 から）。--emph の枠と地 |
| `per-step` | number | `1` | 1 ステップに出すカードの数（0 = 全部をステップ 1 で） |

同じ重さの短い要点が 3〜4 個なら、箇条書きよりカード（アイコン付き）を検討する。事例の 2×2 にも。短い手順は arrows で順を示す。長い文や重さの違う項目は箇条書きのまま。

子の JSON の並び：2〜6 枚。

- `title`：見出し（必須。2 行まで）。`text`：説明（入るだけ折り返す。入らなければ … で切って知らせる）
- `icon`：アイコンの名前（Tabler Icons の線の形。下の一覧から。ほかの名前も使えるが、ない名前は点線の四角になって知らせる）
- `n`：番号の丸に出す字（`"A"` `"1"` など）。`nums` を付けると n のないカードに 1, 2, 3 … を出す
- `tone`：番号の丸とアイコンの色（`term`（既定）・`emph`・`accent2`・`series-1..4`）
- `layout="grid"`：2 段（4 枚までは 2×2、5〜6 枚は 3×2）。横に広いカードは 番号・アイコン・見出しを 1 行に並べる
- `arrows`：カードの間に順の矢印（grid では 1→2→3→4 の Z の順）。`hilite="last"` か `hilite="3"`：そのカードを `--emph` の枠と地で強調
- 見せ方（`variant`）：`rise`・`fade`・`draw`。書かなければ資料のシード値で選ばれる（書かなくてよい）

アイコンの名前（よく使うもの）：

- 人：user users user-check user-plus user-circle friends mood-smile man woman id-badge
- データ：chart-bar chart-line chart-pie chart-dots trending-up trending-down table database filter adjustments percentage sum
- お金：coin cash credit-card wallet receipt pig-money building-bank report-money shopping-cart tag
- 時間：clock calendar calendar-event calendar-time hourglass history alarm stopwatch
- 場所：map-pin map world home building building-factory building-store route truck
- 進め方：arrow-right arrows-right-left refresh repeat circle-check checklist list-numbers git-branch target flag rocket hand-click
- 伝える：message messages mail phone bell speakerphone share world-www microphone presentation
- 書類：file file-text files notebook book clipboard-list folder news certificate award
- ツール：tool settings hammer bulb puzzle cpu device-laptop device-mobile robot code scale
- 自然：leaf tree plant sun moon cloud cloud-rain droplet flame snowflake
- 安全：shield shield-check lock key alert-triangle first-aid-kit heart heart-rate-monitor eye
- 学び：school pencil ruler math-function atom flask microscope palette music language

### `<m-compare>`

データ（子の `<script type="application/json">`）の例: `{"sides":[{"label":"紙の申請","tone":"muted"},{"label":"オンライン申請"}],"rows":[{"label":"受付時間","values":["平日 9〜17 時","24 時間"],"better":1,"diff":"いつでも出せる"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `size` | number | `28` | 値の字の大きさ（px）。収まらなければ 24 まで縮める |
| `diff-label` | string | `""` | 違いの列の見出し（空なら「違い」） |

従来の方法と新しい方法、A 案と B 案、植物の細胞と動物の細胞のように、2 つ（3 つまで）のものを同じ観点で並べて比べるときに使う。
量を棒の長さで比べるなら `m-bars`、数字を 1 つ大きく見せるなら `m-kpi`。

- `sides`：比べるもの（2 つか 3 つ）。`label` は列の見出し。`tone` は列の色（`term`・`emph`・`muted`・`accent2`・`series-1..4`。既定は 1 つ目 `term`、2 つ目 `accent2`、3 つ目 `series-4`）。従来のものを `muted` にすると新しいものが目立つ
- `rows`：比べる観点（行）。`label` は左端の観点の名前（なくてもよい）、`values` は列の順の値（字か数。`\n` で改行。長ければ列の幅で折り返す）。`values` の数は `sides` の数と同じにする（違えば図の代わりにエラーの表示が出る）
- `diff`：その行の違いの一言。右端の「違い」の列に `--emph` で書く（列の見出しは `diff-label` で変えられる）
- `better`：その行で良い方の列の番号（0 から。1 つ目の列が 0。列の数より小さい）。値を太字にし、違いのステップで `--emph` の枠で囲む
- ステップ：既定は 1 つ目の列（観点の名前と一緒に）→ 2 つ目の列 →（3 つ目の列）→ 違い（`diff` の列と `better` の枠）。列の `step` でステップを変えられる（例：2 つの列を同じステップに）
- 見せ方（`variant`）：`fade`・`slide`・`reveal`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 字は `size`（既定 28 px）から 24 px まで縮めて要素の箱に収める。表は上にそろえ、余った高さは行に少し分ける

### `<m-contrast>`

データ（子の `<script type="application/json">`）の例: `{"kind":"answers","rows":[{"q":"差はどこにあるか","before":{"unknown":true,"near":"国の間の差は [2]"},"after":"7 割は学校の間","basis":"3 年分の全数データ"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `order` | string | `""` | 出し方：build（既定。answers は列ごと、assumptions は研究 → 本研究）・row（answers の行ごと）・whole |
| `size` | number | `28` | 字の大きさ（px、24 以上。入らなければ 24 まで縮める） |

新しさが答えの値や見方にあるとき（m-matrix の表にならないとき）の図。`kind` を子の JSON に書く。

- `answers`（既定、問いと答え）：`rows` は 1〜3 個の `{"q": "問い", "before": {"text": "従来の答え", "by": "[1]"}, "after": "本研究の答え", "basis": "根拠"}`。従来の答えがないときは `"before": {"unknown": true, "near": "近い条件で分かっていること [2]"}`（破線の箱に「不明」）
- `assumptions`（仮定の差分）：`studies` は 1〜3 個の `{"label": "[2]", "chips": ["仮定", …], "result": "得られること"}`、`self` は `{"kept": [...], "dropped": [...], "added": [...], "result": "新しく得たこと"}`。外したカードは「外した」と書いて取り消し線、加えたカードは「加えた」と書いて `--emph`
- 本研究は字で書いて `--emph` の枠で囲む。`selfLabel` で名前を替え（既定「本研究」）、`heads` で 3 つの列の見出しを替える（answers は 問い・従来・本研究、assumptions は 研究・仮定・得られること）
- 最も近い従来研究を `by` か `label` で名指しする。前提ごとの対比は m-tree（`dash: true`）

### `<m-ctable>`

データ（子の `<script type="application/json">`）の例: `{"kind":"anova","rows":[{"name":"要因 A","ss":120,"df":2,"ms":60,"f":7.5},{"name":"誤差","ss":96,"df":12,"ms":8},{"name":"全体","ss":216,"df":14}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `digits` | number | `-1` | 値の小数の桁（−1 は書いた値の桁のまま） |
| `size` | number | `26` | 字の大きさ（px、24 以上） |

値は計算を走らせたスクリプトの出力を書く。パーツは和・平方和÷自由度・F・期待度数・χ²・オッズ比・個人の効果を確かめる。`kind`：`anova`・`contingency`・`po`・`table`。

### `<m-curves>`

データ（子の `<script type="application/json">`）の例: `[{"label":"需要 D","f":"10 - x"},{"label":"供給 S","f":"2 + x"},{"label":"均衡","pts":[[4,0],[4,6]],"dash":true}]`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `xr` | json | `[0, 1]` | 横軸の範囲 |
| `yr` | json | `[0, 1]` | 縦軸の範囲 |
| `xt` | json | `[]` | 横軸の目盛りの値 * |
| `yt` | json | `[]` | 縦軸の目盛りの値 * |
| `xf` | number |  | 横軸の目盛りの小数桁 |
| `yf` | number |  | 縦軸の目盛りの小数桁 |
| `xl` | string | `""` | 横軸の名前（`*斜体*` `_下付き` `^上付き`） * |
| `yl` | string | `""` | 縦軸の名前 * |
| `equal` | bool | `false` | 横と縦の 1 の長さをそろえる（0〜1 どうしなら正方形） |
| `n` | number | `300` | f を描く分割数 |
| `lw` | number | `3.5` | 線の太さ |
| `size` | number | `0` | 字の大きさ（24 以上。0 = 既定） |

同じ予測分布に平均・中央値・分位点を順に引く、損失関数を 1 つずつ重ねる、など
「一つの図で比較の軸を一つずつ見せる」ときに使う。

系列は子の `<script type="application/json">` に配列で書く。
1 系列 = 1 ステップ（書いた順）。`step` で変えられ、同じ `step` の系列は一緒に引く。台本の [n] はこのステップに合わせる。

| 欄 | 意味 |
|---|---|
| `label` | 線の名前 |
| `f` | x の算術の式（`exp(…)` `sqrt(…)` `PI` などの `Math` の関数と定数、`N(x, 平均, 標準偏差)`、`+ - * / % **`、比較と `? :`。下を見よ）。`xr` で描く範囲を狭められる |
| `pts` | 点列 `[[x, y], …]`（縦線や実測の折れ線） |
| `tone` | `term` `emph` `accent2` `muted` `fg` `series-1..4`（既定は `series-1..4` の順） |
| `dash` | 破線 |
| `area` / `areaLabel` | 塗る区間 `[a, b]`（複数可、null は端）とラベル |
| `labelAt` / `anchor` / `dx` / `dy` / `ly` | 名前の位置：横軸の値 `labelAt` の点に置く（既定は線の端）。`anchor` は向き（`right` `left` `above` `below`）。`ly` は縦軸の値で高さを決める |

`equal`：横と縦の 1 の長さをそろえる（0〜1 どうしなら正方形。図は左に寄り、右の空きに線の名前が出る）。キャリブレーションカーブ、ROC 曲線など、縦横が同じ量の図に書き、横に説明を並べる。右の空きに入るよう、線の名前は短くする（入らなければ図の中に書き、線にかかれば知らせる）。

`size="40"`：字の大きさ（24 以上）。`xt` に字の目盛り：`xt='["4月","5月","6月"]'`（x = 1, 2, 3）か `[[0, "2023年度"], …]`。

`f` は算術の式で、コードとしては実行しない：数、`x`、`Math` の関数と定数（`sin(x)` とも `Math.sin(x)` とも書ける。`Math.random` は使えない）、`N(x, 平均, 標準偏差)`、`+ - * / % **`、比較（`< <= > >= == !=`）、`&& || !`、`? :`、括弧。べき乗は `**`（`^` は書けない）。書けない式はエラーの表示になる。

### `<m-cycle>`

データ（子の `<script type="application/json">`）の例: `{"center":{"label":"PDCA"},"nodes":[{"label":"計画"},{"label":"実行"},{"label":"評価"},{"label":"改善"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `per-step` | number | `1` | 1 ステップに出す箱の数（0 = 全部をステップ 1 で） |
| `size` | number | `26` | 箱の字の大きさ（px。入らなければ 24 まで縮める） |

PDCA、水の循環、細胞周期、学習のサイクルなど、同じ順で回り続ける流れを見せるときに使う。
座標は書かない。項目の中身を配列の順に書けば、パーツが並べる（共通の決まり §2）。

子の JSON の並び：`center` と `edges` は省ける。

- `nodes`：項目（3〜8 個を想定）。配列の順に回る。12 時の位置から時計回りに置き、となりの項目へ円に沿った矢印を引く。最後から最初へ戻る矢印は自動で引く
  - `label`（`\n` で改行）か `tex`（KaTeX）、`note`（箱の中の 2 行目に小さく、`--muted`）、`tone`（`term`（既定）・`emph`・`muted`・`accent2`・`series-1..4`）、`step`、`at`、`id`
- `center`：真ん中の名前（`{"label": "PDCA", "note": "…"}`）。最初の項目と一緒に出る（`center.step` で変えられる）。`center` はオブジェクト。`m-pie` の `center` は字（文字列）なので取り違えない
  - `label`（`\n` で改行）か `tex`（KaTeX）、`note`（箱の**中**の最後の行に小さく、`--muted`）、`tone`（`term`（既定）・`emph`・`muted`・`accent2`・`series-1..4`）、`step`、`at`
  - `tone: emph` の箱は、地が `--emph-tint`、枠と字が `--emph`
- `edges`：ほかのつながり（`from` `to` は項目の `id`、`label` `tone` `dash` `step`）。箱の縁から縁への破線の矢印
- 矢印の色は `--muted`、3 px（`edges` も `tone` がなければ `--muted`）

並べ方：

- 横に長い場所では円を横に伸ばした楕円にする（縦の 1.9 倍まで。縦に長くはしない）。箱と矢印が要素の箱に入る大きさにする
- ステップ：既定は 1 ステップに 1 つ。入ってくる矢印はそのステップの箱と一緒に出る。最後から最初へ戻る矢印は、最後のステップの箱が出たあとに引く
- 見せ方（`variant`）：`fade`・`draw`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 動きの上限：どの見せ方でも箱が動くのは 12 px まで（箱の中心で測る。大きさは 0.92 倍から、`fade` と同じ）、時間も `fade` の長さの中（共通の決まり §1.2）
- 先のステップを薄く見せる表示（`ctx.preview`）：後のステップの箱と矢印をテーマの薄さで見せる
- `cues(k)`：同じステップに 2 つ以上の箱があれば、2 つ目からの開始時刻を返す

### `<m-fishbone>`

データ（子の `<script type="application/json">`）の例: `{"effect":{"label":"配送の遅れ"},"nodes":[{"id":"p","label":"人"},{"id":"p1","label":"人手が足りない","parent":"p"},{"id":"m","label":"機械"},{"id":"m1","label":"車の故障","parent":"m"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `order` | string | `"causes-first"` | ステップの順：causes-first（大骨 1 本ずつ、最後に頭、既定）か effect-first（頭と背骨が先） |
| `size` | number | `0` | 箱の字の大きさ（px。0 = 27 から入るまで 24 まで縮める） |

品質管理の 4M（人・機械・方法・材料）で不良や遅れの原因を洗い出すとき、理科で「なぜうまくいかないのか」を分けて考えるときなど、
1 つの結果に効く原因を分類して見せるときに使う。座標は書かない（共通の決まり §2）。

子の JSON の並び：`edges` は省いてよい。

- effect：結果（頭）。`label`（`\n` で改行）か `tex`、`note`（箱の下の一言）、`tone`（既定 `emph`）、`step`、`at`
- node：`id`、`label`（または `tex`）、`note`、`parent`、`tone`、`step`、`at`。`parent` のない節が大骨（分類）、その子が原因、孫が細かい原因（3 段まで）
  - 大骨は配列の順に、左から、上・下・上・下と交互に付く。分類の名前は大骨の外の端の箱に書く（`note` は箱の**外側**に小さく）
  - 原因と細かい原因の `tex` は式（KaTeX）として線の上に、`note` は名前の後ろに続けて小さく（`--muted`）書く
  - 原因は大骨に付く横の線の上に、細かい原因は原因の線から大骨と平行に下ろした線に付く横の線の上に書く
  - `tone`：大骨なら箱と骨の色、原因なら字と線の色（`emph` は太字）。`emph` の箱は地が `--emph-tint`、枠と字が `--emph`
  - 線の色は `--muted`。背骨は 5 px（図の中心の線）、大骨は 3.5 px、原因の線は 2.5 px
- edge：原因どうしのほかのつながり（`from` `to` `label` `tone` `dash` `step`）。破線で矢印つき、字の左へふくらむ。同じ大骨の原因どうしに向く
- `order`：`causes-first`（既定。大骨 1 本ずつ（その原因と一緒に）、最後に頭）か `effect-first`（頭と背骨を先に出し、それから大骨 1 本ずつ）。節の `step` が勝つ（原因だけ後のステップにもできる）
- 見せ方（`variant`）：`fade`・`draw`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 動きの上限：どの見せ方でも箱と字が動くのは 12 px まで（箱の中心で測る）、時間も `fade` の長さの中（共通の決まり §1.2）
- 入る大きさの目安（1280×720 の本文、高さ 440 px ほど）：大骨 1 本あたりの行（原因と細かい原因の数）は 3 つまで（短ければ 4 つ）、大骨は 4〜6 本、原因は 10 字ほどまで。字は 24 px より小さくならず、入らない分は要素の箱から上下・左右にはみ出す（足りない px を `ctx.report` で知らせ、Studio の品質チェックに出る）。多いときは図を分けるか、原因を短く言い換える
- 先のステップを薄く見せる表示（`ctx.preview`）では、後のステップの骨と字をテーマの薄さで出しておく

### `<m-flow>`

データ（子の `<script type="application/json">`）の例: `{"nodes":[{"id":"a","label":"観測","step":1},{"id":"b","label":"更新","step":2}],"edges":[{"from":"a","to":"b","step":2}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `size` | number | `26` | 箱の字の大きさ（px） |
| `pulse-n` | number | `3` | pulse で流れる点の数 |
| `label-gap` | number | `12` | 辺の名前・金額と箱との最小の間（px）。近ければ線から離す |
| `orient` | string | `"right"` | 座標がないときの向き：right か down |

証明や手法の各ステップに合わせて箱と矢印を出し、文と図の対応を見せるときに使う。

座標を書かなければ、パーツが箱を置く（向きは `orient`）。前の箱へ戻る辺と、箱にかかる辺は外側を回る。

細かく置くときは、すべての箱に `x` `y` `w` `h`（要素の箱の px。`x`, `y` は左上）を書く。箱どうしは 40 px 以上空ける（重なれば layout を知らせる）。

- node：`id` `label`（`\n` で改行）または `tex`（KaTeX）、`step`、`tone`（`term` / `emph` / `muted`）、`at`（ステップの中の開始秒）、`shape:"diamond"`（判断）
- edge：`from` `to` `step`（既定は両端の箱の遅いほう）、`label`、`tone`、`dash`、`offset`（名前と線の距離）、`at`、`loop`（前の箱へ外側を回って戻る辺。回る側は `"left"` `"right"` `"top"` `"bottom"`、`true` なら両端が縦に並ぶとき右・横に並ぶとき下）
- 色：線と線の名前は `--fg`（`tone` があればその色）。`muted` の箱は枠が `--muted`、地が `--bg`、字は `--fg`
- 箱は薄く拡大しながら現れ、矢印は同じステップの箱が出てから引く

### `<m-kpi>`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `cols` | number | `0` | 1 行のカードの数（0 = カードの数、4 まで） |
| `digits` | number | `0` | 数字の小数桁（カードの digits が優先） |
| `per-step` | number | `1` | 1 ステップに出すカードの数（0 = 全部をステップ 1 で） |
| `count` | bool | `true` | 数字を数え上げる |
| `size` | number | `0` | 数字の字の大きさ（px。0 = カードの高さから） |

表紙の直後の「掴みの数字」、試験導入の結果、市場規模の要約など、少数の数字を大きく見せるときに使う。

カードごとに `step`・`at` も書ける。

- `label`：カードの上の名前。`value`：数字（`digits` 桁、3 桁ごとにカンマ）。`unit`：数字の後ろの単位（小さめの字）。`prefix`：数字の前の記号（`+` `約` など）。負の `value` は自分で − が付くので、`prefix` に `−` を重ねない（`"prefix": "−"` と `-12` は「−−12」）。減った量を正の数で見せるときだけ `value` を正にして `prefix: "−"`
- `from`：数え上げを始める値（既定 0。「20 分 → 7.5 分」のように減らす数も見せられる）
- `tone`：数字とカードの上の線の色（`term`（既定）・`emph`・`accent2`・`series-1..4`）
- `delta`：`{"dir": "up" | "down", "text": "前の期から 4 社", "good": true}`。▲ / ▼ と一言を数字の下に出す。良い向き（`good`、既定は `up` なら良い）なら `--term`、悪い向きなら `--emph`
- `note`：カードの下端の一言（`--muted`）
- 見せ方（`variant`）：`count`・`rise`・`flip`・`underline`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- カードの並び：`cols`（既定はカードの数、4 まで）列で、行が足りなければ折り返す
- `cues(k)`：同じステップに 2 枚以上のカードがあれば、2 枚目からの開始時刻を返す（台本の `{cue}` に合わせられる）

### `<m-matrix>`

データ（子の `<script type="application/json">`）の例: `{"kind":"cross","rows":{"axis":"評価基準","values":["予測誤差","ベイズリスク"]},"cols":{"axis":"予測の形","values":["点予測","分布予測"]},"cells":[[["[1]","[2]"],["[3]"]],[{"none":"自明"},{"self":true}]]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `order` | string | `""` | 出し方：cross は build（既定）・whole、attributes は whole（既定）・col・row |
| `size` | number | `28` | 字の大きさ（px、24 以上。入らなければ 24 まで縮める） |

`kind`：`cross`（既定、2 本の軸の交差の表）・`attributes`（行に研究、列に要素の表）。子の JSON に書く。

- cross：`rows`・`cols` は `{"axis": "軸の名前", "values": [値, …]}`（どちらも 2〜4 個）。`cells[r][c]` は研究の名前の並び（引用番号か「著者（年）」、1〜3 本）、本研究のマスは `{"self": true}`、空きマスは `{"none": "空きの理由"}`（「—」と注の番号、表の下に注）。3 本目の軸は名前に印（† など）を付け、`marks: [{"mark": "†", "text": "意味"}]`
  - `{"self": "分かったことの 1 文"}` で本研究のマスに結論も書く（40 字まで）
  - `design: {"cols": [2〜3 個], "rows": [{"label", "cells"}, {"self": true, "cells"}]}`：表の下の設計の行（従来と本研究のデータ・識別の設計と、比べられるようになったこと）
- attributes：`cols` は要素の名前か `{"name", "source"}`（要件が来た応用の必要）、`rows` は `{"label", "cells", "self"}`（本研究を先頭に）。空のマスは「—」。記号の意味は `marks`（● 満たす・× 満たさない・— 記載なし）
- 本研究は「本研究」と字で書いて `--emph` の枠で囲む（色だけで分けない）

型の選び方（新しさの在りか）：問題の記述（目的・設定・入力・出力・評価基準）なら cross（問いと対象なら結論の 1 文、観測・識別なら design も）、応用の要件を満たす手法なら attributes に出どころと ● × —。答えの値や見方が新しいなら、この表にしない（m-contrast、前提ごとなら m-tree の `dash`）。どれも最も近い従来研究 1〜2 件を表の中で名指しする

注意

- 交差の表の軸は 2〜4 個ずつ。それより多いときは軸の値をまとめるか、attributes の表にする
- マスの研究は主なものを 3 本まで。全部の文献の一覧は参考文献のスライドに置く
- 要件を本研究に有利な語で作らない（本研究だけが全部 ● の表は、選び方しだいで必ず作れる）

### `<m-menu>`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `cols` | number | `0` | 列の数（0 ならカードの数から：3 枚までは 1 行、4 枚は 2 列、それより多ければ 3 列） |
| `layout` | string | `"grid"` | grid（格子）か list（1 列の横に長い札。困ったときの症状の一覧に） |
| `per-step` | number | `0` | 1 ステップに出すカードの数（0 なら初めから全部出し、ステップを使わない） |
| `size` | number | `34` | カードの題の字の大きさ（px）。副題はその 0.8 倍（本文の下限の 27px より小さくしない） |
| `visited` | bool | `true` | このセッションで行き先のスライドを開いたカードに「見た」の印を付ける |

目次、授業の単元の選び方、「どこから見るか」を選ばせる 1 枚に使う。目次は取り込んだ後に足す。初稿では普通の箇条書き。
```html
<m-menu cols="3" aria-label="今日の内容">
  <a href="#s-njd4kp" data-icon="一" data-sub="孟浩然">春暁</a>
  <a href="#s-uhqygr:2" data-icon="二" data-sub="読む順から">春望</a>
</m-menu>
```

- 子の `<a href>` 1 つがカード 1 枚。`href` は `#<スライドの id>`（そのステップ 0）か `#<id>:<ステップのキー>`（`0`・`1`・… か `concl`）。id は取り込みのときに付く。中身（文字・`<b>` など）がカードの題になる
- `data-icon`：題の左の丸に入れる短い字（`一`・`1`・`A` など。色は `--term`）。`data-sub`：題の下の副題（`--muted`）
- 困ったとき：`layout="list"`（1 列の横に長いカード）で症状ごとにカードを並べ、`data-msg` に画面に出る文をそのまま書く（カードの中に枠で出る）。対処のスライドの最後に一覧へ戻るリンク `<a href="#<一覧の id>">困ったときの一覧へ</a>`
- ステップ：`per-step="n"` ならカードが n 枚ずつステップごとに出る（`data-from` から。同じステップの中は `stagger` 秒ずつずれる）。
  `per-step="0"`（既定）なら初めから全部（ステップを使わない）。ステップは (k, t) だけで決まる
- 並び：`cols`（既定はカードの数から：3 枚までは 1 行、4 枚は 2 列、それより多ければ 3 列）。カードの高さの下限は CSS の `--mm-h`（既定 104px）、間は `--mm-gap`（18px）。
  本文いっぱいに置いて縦の真ん中にそろえるなら `style="height:100%;align-content:center;--mm-h:150px"`

### `<m-pie>`

データ（子の `<script type="application/json">`）の例: `{"slices":[{"label":"食費","value":7.2},{"label":"住まい","value":8.5},{"label":"その他","value":2.1,"tone":"muted"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `donut` | number | `0` | ドーナツの内側の半径の割合（0 = 円グラフ。0.5〜0.6 がよい） |
| `unit` | string | `""` | 値の単位（数字の後ろに付ける。万円、人、% など） |
| `digits` | number | `0` | 値の小数桁 |
| `pct-digits` | number | `0` | 割合の小数桁 |
| `show` | string | `"pct"` | 名前の下に書くもの：pct（割合）・value（値）・both（値と割合）・none |
| `per-step` | number | `0` | 1 ステップに出す切れの数（0 = 全部をステップ 1 で） |

家計や予算の内訳、回答の割合など、全体を 100% としたときの内訳を見せるときに使う。
内訳は一度に全部見せる（共通の決まり §3）。量どうしを細かく比べたいなら `m-bars` のほうが読みやすい。

- slice：`label`（名前）、`value`（数。割合はこの値から計算する）、`tone`（`term` `emph` `accent2` `muted` `fg` `series-1..4`）、`step`、`place`（`auto`（既定）・`in`・`out`）
  - 切れは 12 時の位置から時計回りに、書いた順に並ぶ。「その他」は最後に書き、`"tone": "muted"` にするとよい
  - 既定の色は `--series-1..3`、4〜6 切れ目は同じ 3 色を薄くしたもの、7 切れ目は `--series-4`。切れは 6〜7 つまでにする
- `center`：ドーナツの穴の中の字（`\n` で改行。`{total}` は合計の値に置き換わる。例：`"回答\n{total}"`）。`center` は字（文字列）。`m-cycle` の `center` は `{"label": …}` のオブジェクトなので取り違えない
- `donut`：ドーナツにする（内側の半径の割合。`0.5`〜`0.6` がよい。0 なら円グラフ）
- `show`：名前の下に書くもの：`pct`（割合、既定）・`value`（値）・`both`（値と割合）・`none`
- `unit` `digits`：値の単位と小数桁（3 桁ごとにカンマ）。`pct-digits`：割合の小数桁（既定 0）。割合は足して 100% になるように丸める
- ステップ：既定は全部をステップ 1 で出す。`per-step="1"` で 1 切れずつ（台本が 1 切れずつ話すときだけにする。そのときは全体の輪郭を初めから薄く見せる）。切れの `step` を書けばそれが勝つ
- 字の置き場所：切れの中に収まれば中に（濃い切れでは背景の色の字）、収まらなければ外の左右の列に引き出し線で書く。外の字が縦に重ならないように並べ直し、字が片側だけなら字と円をまとめて真ん中に寄せる
- 見せ方（`variant`）：`fade`・`sweep`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 先のステップを薄く見せる表示（`ctx.preview`）では、先のステップの切れをテーマの薄さで見せる

### `<m-predict>`

データ（子の `<script type="application/json">`）の例: `{"question":"重い球と軽い球、どちらが先に落ちる？","choices":[{"label":"重い球"},{"label":"軽い球"},{"label":"同時"}],"answer":2,"counts":[14,3,9],"note":"空気の抵抗を除けば同時に落ちる"}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `answer-step` | number | `2` | 2 以上（既定 2）。人数を数えるステップ 1 のあとに答えを開く |
| `unit` | string | `""` | 数の単位（人 など） |
| `poll` | string | `""` | 投票の id（今は見る人・作者の数を使う） |
| `ticks` | bool | `true` | 数の軸の目盛りと格子 |

聞き手に実際に手を挙げてもらう・予想させるときだけ使う。説明の途中の問いかけや、答えを見せるだけのときは使わない。

「A だと思う人〜」と手を挙げてもらい、先生が −1・＋1 で数える（数を打ち込んでもよい）。一人で自習する学習者は、選択肢を押すと自分の予想になる。

- 選択肢は 2〜6。動画・印刷・最初の表示は `counts`（無ければ 0）。同じスライドにいるあいだは数が残る（答えのステップでも、戻っても）
- 台本は `counts` の数で書き、数える所は `{note:ここで手を挙げてもらう}` と書く（丸かっこは読み上げられる）
- `poll="p1"`：v0.6.3 は結果公開の送信元がなく、`ctx.live.poll(id)` は null。見る人・作者の数を使う
- `labels.correct`（省略可）：正解の印の文字を変える（既定「✓ 正解」）

### `<m-quad>`

データ（子の `<script type="application/json">`）の例: `{"x":{"lo":"手作業","hi":"自動"},"y":{"lo":"高い","hi":"安い"},"items":[{"label":"A 社","x":0.25,"y":0.7},{"label":"自社","x":0.8,"y":0.82,"self":true}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `size` | number | `26` | 点の名前の字の大きさ（px） |
| `quads-step` | number | `0` | 象限の名前を出すステップ（0 = 初めから） |

競合と自社の位置づけ、施策の分類（効果×手間）、SWOT のように、2 つの軸の上に項目を 1 つずつ置いて
「空いている場所」を見せるときに使う。

- `x` `y`：軸の両端の言葉（横軸は軸の下の両端、縦軸は軸の上端と下端の外）。軸と言葉はステップ 0 から見える
- `quads`：象限の名前（tr = 右上、tl = 左上、bl = 左下、br = 右下）。`fill` に象限の名前（`"tr"` など）を書くとその象限を淡く塗り、名前を `--term` で書く。名前は `quads-step` のステップで現れる（既定 0 = 初めから）
- item：`label`、`x` `y`（0〜1。0.5 が軸の交わるところ）、`step`（既定は前の点の次のステップ）、`at`（ステップの中の開始秒）、`tone`（`term` / `fg`、既定は `--muted`）、`anchor`（名前の位置：`right`（既定）・`left`・`above`・`below`）、`r`（丸の半径）
- `self: true` の点は `--emph` で大きく描き、現れたときに輪が 1 回広がる（最終状態では輪は出ない）
- `to: {"x", "y", "label", "step", "at"}`：移動先。`to.step`（既定は点の次のステップ）に、点が破線の跡を引きながら滑り、着いたら移動先の上に `label` を出す
- `cues(k)`：同じステップに 2 つ以上の点があれば、2 つ目からの開始時刻（at）を返す。台本の `{cue}` の数と合えば、点が言葉に合わせて現れる

注意

- 象限の名前は、点・点の名前・軸の言葉にかからない隅に置く。どの隅もかかるときは点の名前を置き直す（置き場がなければ `ctx.report` で知らせる）
- 点の名前どうし・移動先の名前との重なりは置き直さない。近い点の名前は重なることがあるので、`anchor` を変えるか座標をずらす

### `<m-scatter>`

データ（子の `<script type="application/json">`）の例: `{"series":[{"label":"晴れ","points":[[24,210],[28,380],[31,560],{"x":34,"y":690,"label":"猛暑日"}]}],"trend":"linear"}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `xr` | json | `null` | 横軸の範囲（書かなければデータから） |
| `yr` | json | `null` | 縦軸の範囲（書かなければデータから） |
| `xt` | json | `null` | 横軸の目盛り（書かなければ自動） |
| `yt` | json | `null` | 縦軸の目盛り（書かなければ自動） |
| `xf` | number |  | 横軸の目盛りの小数桁 |
| `yf` | number |  | 縦軸の目盛りの小数桁 |
| `xl` | string | `""` | 横軸の名前（`*斜体*` `_下付き` `^上付き`） * |
| `yl` | string | `""` | 縦軸の名前 * |
| `equal` | bool | `false` | 横と縦の 1 の長さをそろえる（同じ範囲どうしなら正方形） |
| `r` | number | `9` | 点の半径（px） |

気温と売上、勉強時間と点数、価格と販売数など、2 つの量の関係を見せるときに使う。
点を出してから傾向の線を引く（共通の決まり §3 の「点、それから傾向」）。

- series：`points`（点の並び。`[x, y]` か `{"x", "y", "label", "anchor", "tone"}`）、`label`（系列の名前。図の上に印と一緒に書く）、`tone`（`term` `emph` `accent2` `muted` `fg` `series-1..4`。既定は `series-1..4` の順）、`step`（1 系列 = 1 ステップ（書いた順）。同じ `step` の系列は一緒に出す）、`at`（ステップの中の開始秒）
  - 点の `label` は点の横に書く（右 → 左 → 上 → 下の順に、ほかの点・字・軸と重ならない所。`anchor`（`right` `left` `above` `below`）で最初に試す向きを決められる）。外れた点や目立つ点だけに付ける
  - 系列ごとに印の形が変わる（丸・四角・三角・ひし形）。色だけに頼らない。形と既定の色は 4 系列までで、5 つ目からは同じ組がくり返すので、系列は 4 つまでにする
- trend：`"linear"`（全部の点の最小二乗の直線）、または `{"fit": "linear", "series": 0, "label", "tone", "dash", "step", "at", "digits"}`、または `{"pts": [[x0, y0], [x1, y1]]}`（書いた 2 点を結ぶ線分。ちょうど 2 つの `[x, y]`。縦の線も書ける）。2 本以上は配列にする
  - `series`：当てはめに使う系列の番号（0 から数える。1 つ目の系列が 0。数か番号の配列。既定は全部）
  - `label`：線の名前（図の上に書く）。`{r}` は相関係数、`{a}` は傾き、`{b}` は切片に置き換わる（`digits` 桁、既定 2）。例：`"傾向（r = {r}）"`
  - `step`：既定は最後の系列の次のステップ（線が何本あっても同じステップ）
  - 当てはめた直線は当てはめた点の x の範囲に、`pts` の線は書いた 2 点の間に引き、軸の枠の中で切る。枠の外に出る線は描かず、`ctx.report` で知らせる
  - `pts` の縦の線では `{a}` `{b}`（傾き・切片）は空になる。`{r}` は当てはめた直線だけ
- 軸の属性：`xr` `yr`（範囲）、`xt` `yt`（目盛り）、`xf` `yf`（目盛りの小数桁）、`xl` `yl`（軸の名前）。`xr` `yr` を書かなければデータから切りのよい範囲を、`xt` `yt` を書かなければ目盛りを決める
- `equal`：横と縦の 1 の長さをそろえる（図は左に寄る）。予測と実測のように縦横が同じ量の図に書き、`xr` と `yr` を同じ範囲にして正方形にする。対角線は `trend` の `pts`。横に説明を並べる
- 見せ方（`variant`）：`fade`・`sweep`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 先のステップを薄く見せる表示（`ctx.preview`）では、先のステップの点と線をテーマの薄さで見せる

### `<m-timeline>`

データ（子の `<script type="application/json">`）の例: `{"nodes":[{"id":"a","label":"明治維新","when":"1868","whenLabel":"明治元年"},{"id":"b","label":"憲法の発布","when":"1889","note":"2 月 11 日"},{"id":"c","label":"日清戦争","when":"1894","end":"1895","tone":"emph"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `orient` | string | `"h"` | h（左から右へ）か v（上から下へ） |
| `scale` | string | `"time"` | time（時間に比例した間隔）か even（等間隔。間がとても不ぞろいなとき） |
| `per-step` | number | `1` | 1 ステップに出す出来事の数（0 = 全部をステップ 1 で） |
| `size` | number | `26` | 名前の字の大きさ（px。入らなければ 24 まで縮める） |
| `unit` | string | `""` | 目盛り：day・week・month |
| `today` | string | `""` | 今日の線（YYYY-MM-DD。時刻 HH:MM の年表では今の時刻の線） |

歴史の年表、人物の生涯の重なり、計画の日程など、出来事を時間の順に見せるときに使う。
座標は書かない。中身と時刻だけを書けば、パーツが並べる（共通の決まり §2）。

子の JSON の並び：`edges` は省ける。

- `when`：時刻。数（`1868`、`-500`、`0.5` など）か、文字列 `"YYYY"` `"YYYY-MM"` `"YYYY-MM-DD"`。箱の上の行に日付として出る（日本語の資料なら「1868年」「2026年10月」）。1 日の流れ・時間割は `"09:30"`（`"HH:MM"`。日付と混ぜない）
- `whenLabel`：日付の行に、計算した日付の代わりに書く字（「明治元年」「平成の終わり」など）。位置は `when` で決まる
- `label`：名前（`\n` で改行）。または `tex`（KaTeX）
- `note`：箱の**中**の最後の行に小さく（`--muted`）。期間と節目では名前の後ろに続けて。例：「2 月 11 日」「新橋〜横浜」
- `tone`：`term`（既定）・`emph`・`muted`・`accent2`・`series-1..4`。`emph` の箱は地が `--emph-tint`、枠と字が `--emph`
- `end`：あれば期間。軸の下の段に長さのとおり描く。名前は期間の中（入らなければ左右）。`\n` で何行かにすると期間が太くなる
- `end` は含まない（終わりの時点）。`"1912"` は 1912 年の初め。明治 1868–1912 と大正 1912–1926 は同じ段に並ぶ。12 月まで含めるなら次の月（`"2027-01"`）を書く。
- `lane`：期間を名前の付いた段のまとまりに分ける（「時代」「作家」「設計」など）。まとまりの名前を左に書き、まとまりの間に薄い線を引く。重なる期間は、まとまりの中で自動で別の段に積む。`end` のない `node` に `lane` を書くと、その段の中の節目（◆）になる
- `step`・`at`：出るステップと、ステップの中の開始秒
- `edges`：ほかのつながり（`from` `to` `label` `tone` `dash` `step`）。箱の縁から縁への破線の矢印（`dash: false` で実線）
- 工程表：`after: ["id", …]`（前の作業の終わりから始まりへ矢印）、`progress`（0–100 %。濃く塗る）。今日の線は `today`、目盛りの単位は `unit`
  - `after` の矢印は期間（`end` のある node）か節目（`lane` のある node）のあいだだけ。`lane` のない出来事を指すと引かない。`today` の線は期間が 1 つ以上あるときだけ出る

並べ方：

- `orient`：`h`（既定、左から右へ）か `v`（上から下へ）
- `scale`：`time`（既定、時間に比例した間隔）か `even`（使った時刻を等間隔に。間がとても不ぞろいなとき）
- 出来事（`end` も `lane` もない node）は軸の上の点と、日付と名前の箱。箱は軸の上と下に交互に置く（`v` なら左と右）。混んでいて箱が点から離れすぎるときは 2 段にする
- 期間があるときは、軸に切りのよい目盛り（年・月・数）を付け、出来事の箱はすべて軸の上に置く（下は期間の段）
- ステップ：既定は時刻の順に 1 つずつ（期間も出来事も同じ列で数える）。軸は最初の出来事と一緒に引かれる
- 線：軸は `--muted` の 5 px（図の中心の線として 1 本だけ太い）。軸の目盛りと目盛りの字（図の字の大きさ）も `--muted`。段のまとまりの間の区切りの線だけ `--line`。箱から軸への線と `edges` は `--muted` の 3 px
- 見せ方（`variant`）：`fade`・`draw`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 動きの上限：どの見せ方でも箱が動くのは 12 px まで（箱の中心で測る）、時間も `fade` の長さの中（共通の決まり §1.2）
- 先のステップを薄く見せる表示（`ctx.preview`）：後のステップの出来事・期間をテーマの薄さで見せる
- `cues(k)`：同じステップに 2 つ以上あれば、2 つ目からの開始時刻を返す（台本の `{cue}` に合わせられる）

### `<m-tree>`

データ（子の `<script type="application/json">`）の例: `{"nodes":[{"id":"r","label":"動物"},{"id":"a","label":"脊椎動物","parent":"r"},{"id":"b","label":"無脊椎動物","parent":"r"}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `orient` | string | `"down"` | down（上から下、既定）か right（左から右） |
| `by` | string | `"level"` | ステップの分け方：level（深さごと、既定）か node（1 つずつ、深さ優先の順） |
| `link` | string | `"elbow"` | 親子の線：elbow（かぎ形、既定）か straight（まっすぐ） |
| `size` | number | `0` | 箱の字の大きさ（px。0 = 27 から入るまで 24 まで縮める） |

組織図、生物や物質の分類、概念の上位と下位、章と節の構成など、親子の関係で並ぶものを上から順に見せるときに使う。
座標は書かない（共通の決まり §2）。中身とつながりだけを書けば、パーツが重ならないように並べる。

子の JSON の並び：`edges` は省いてよい。

- node：`id`、`label`（`\n` で改行）か `tex`（KaTeX）、`parent`（親の `id`。`parent` のない節（根）はちょうど 1 つ）、`note`（箱の**下**に小さな一言、`--muted`）、`tone`（`term`（既定）・`emph`・`muted`・`accent2`・`series-1..4`）、`step`、`at`（ステップの中の開始秒）
- `node` の `dash: true`：箱の枠を破線にし、地を塗らない（外した前提・まだないものなど。意味は `note` か本文で言う）
- 子は配列の順に並ぶ。親は子の並びの中央に置く
- edge：親子のほかのつながり（`from` `to` `label` `tone` `dash` `step`）。破線で矢印つき、木の外側（`down` は下、`right` は右）へふくらむ。同じ深さの節どうしに向く。ステップは既定で両端の遅いほう
- 子の `branch`：線の字（確率など）。`path`：根からの `id` の道を順に強調（`pathStep` で一度に。`pathNote`：末尾の一言）
- `orient`：`down`（既定、上から下）か `right`（左から右。分類を横に広げるとき）
- `by`：`level`（既定。根、それから深さごとに 1 段）か `node`（深さ優先の順に 1 つずつ。1 つの枝をたどって話すとき）。節の `step` が勝つ
- `link`：親子の線。`elbow`（既定、かぎ形）か `straight`（まっすぐ）。線の色は `--muted`、3 px
- `tone: emph` の箱は、地が `--emph-tint`、枠と字が `--emph`
- 入る大きさの目安（1280×720 の本文、高さ 440 px ほど）：`down` は 1 段に 4 字ほどの箱が 8 個、`right` は 7 個ほど。深さは 5 段ほど。
  それより多い葉（子のない節）が 1 つの親に並ぶと、子を 2 段に互い違いに並べる（`down` で 16 個ほど、`right` で 11 個ほどまで）。
  さらに入らなければ名前を 2 行に折る。字は 24 px より小さくならず、入らない分は要素の箱からはみ出す（足りない px を `ctx.report` で知らせ、Studio の品質チェックに出る）。多いときは木を分ける
- 見せ方（`variant`）：`fade`・`draw`・`grow`。書かなければ資料のシード値で選ばれる（書かなくてよい）
- 動きの上限：どの見せ方でも箱が動くのは 12 px まで（箱の中心で測る）、時間も `fade` の長さの中（共通の決まり §1.2）
- 先のステップを薄く見せる表示（`ctx.preview`）では、後のステップの箱と線をテーマの薄さで出しておく

前提の対比（研究の位置づけ）：根に問い、子に立場（本研究は `tone: emph`）、その下に前提、さらに下に言えること（`note` に「前提」「言えること」）。本研究が外した前提は `dash: true` に `note: "外した前提"`。

### `<m-vector>`

データ（子の `<script type="application/json">`）の例: `{"range":[-4,4,-3,3],"vectors":[{"id":"a","v":[2,1],"label":"*a*"},{"id":"b","v":[-1,2],"label":"*b*"}],"ops":[{"sum":["a","b"],"as":"c","label":"*a* + *b*"},{"dot":["a","b"],"value":0}]}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `size` | number | `26` | 字の大きさ（px、24 以上） |

ベクトル `vectors`（`id`・`v`・`label`）と操作 `ops` を書く。計算はパーツがする（`value` を書けば計算と比べる）。`ops`：`sum`・`diff`・`scale`（`["a", 2]`）・`proj`・`dot`。`as` で結果に名前。`matrix` は 1 次変換、`basis` は基底の取り替え（どちらか 1 つ）。

### `<m-venn>`

データ（子の `<script type="application/json">`）の例: `{"sets":[{"label":"哺乳類"},{"label":"海の生き物"}],"regions":{"A":["ライオン"],"B":["マグロ"],"AB":["クジラ","イルカ"]}}`

| 値 | 型 | 既定 | 意味 |
|---|---|---|---|
| `size` | number | `26` | 項目の字の大きさ（px）。収まらなければ 24 まで縮める |
| `spread` | number | `1` | 円の中心の間の距離 ÷ 半径（小さいほど重なりが広い。0.7〜1.3） |
| `overlaps` | string | `"together"` | together（重なりを 1 ステップでまとめて）か each（1 つずつ） |

2 つか 3 つのものの共通点と違い（哺乳類と海の生き物、3 つのスキルの重なり など）を、重なりで見せるときに使う。
観点ごとに値を並べて比べるなら `m-compare`。

- `sets`：集合（2 つか 3 つ）。`label` は円の外に書く名前、`tone` は円の色（`term`・`emph`・`muted`・`accent2`・`series-1..4`。既定は `term`・`accent2`・`series-4` の順）。`--emph` は重なりを強めるのに使うので、集合には使わないほうがよい
- `regions`：領域ごとの項目（1 つ 1 行の配列か、`\n` で改行した字）。キーは集合の文字の組で、アルファベット順に書く。文字は `sets` の順（`sets` の 1 つ目が A・2 つ目 B・3 つ目 C）：
  - `A`：A だけ（ほかの集合には入らない）、`AB`：A と B の両方（3 つのときは、A と B に入り C には入らないところ）、`ABC`：3 つとも
  - 2 つなら `A` `B` `AB`、3 つなら `A` `B` `C` `AB` `AC` `BC` `ABC`。どれも省いてよい。集合が 2 つのときに C を含むキー（`C` `AC` `BC` `ABC`）を書くと、図の代わりにエラーの表示が出る
- 円は左右対称の決まった配置で、面積は値に比例しない（2 つは左右、3 つは左上・右上・下）。`spread`（既定 1）は円の中心の間の距離 ÷ 半径で、小さいほど重なりが広い
- 項目は、その領域の中で円の線から最も離れる位置に置く。字は `size`（既定 26 px）から 24 px まで縮める。重なりの項目は太字
- ステップ：既定は 集合を 1 つずつ（その集合だけの項目と一緒に）→ 重なり（項目のある重なりを `--emph` で薄く塗って縁を囲み、項目を出す。項目のある重なりがなければ重なりすべて）。`overlaps="each"` なら重なりを 1 つずつ（`AB`・`AC`・`BC`・`ABC` の順）
- 見せ方（`variant`）：`fade`・`draw`。書かなければ資料のシード値で選ばれる（書かなくてよい）
