<!-- generated; do not edit by hand -->
# tools parts

Instruction version: a56afce2

| part | what it shows | steps | data shape |
|---|---|---|---|
| `<m-callout>` | Screen steps: numbered circles on a screenshot, joined by leader lines to labels beside it, one per step | max callout step (default 1 callout = 1 step) | `{callouts:{x:num,y:num,text:str,box?:[num,num,num,num],step?,at?,gesture?:str}[]}` |
| `<m-checklist>` | A checklist: items listed, one mark (✓ or ×) drawn per step. The marks are slide content; nothing a viewer does is stored | max item step (default 1 item = 1 step) | `{items:{label,note?,mark?:"check"\|"cross"\|"none",step?,at?}[]}` |
| `<m-fieldmap>` | Field mapping: numbered boxes and lines join a field on a document (a tax slip) to the field on the input screen, one pair per step | max pair step (default 1 pair = 1 step) | `{pairs:{from:[num,num,num,num],to:[num,num,num,num],text?:str,step?,at?}[],labels?:str[]}` |
| `<m-focus>` | Close-ups: the whole, then one place per step on a screenshot or large figure; overview beside, name below | max view step (default 1 view = 1 step; step 0 is the whole) | `{views:{box:[num,num,num,num],mark?:[num,num,num,num],label?,step?}[]}` |
| `<m-numeric>` | Answer with a number; then the answer, a ✓/✗ mark, the note | 0 question, 1 answer | `{question:str,answer:num,tolerance?:num,unit?:str,note?,labels?:{correct?:str}}` — answer is a number (not a string); tolerance (optional, default 0) accepts answers within ± that much; unit is shown beside the field and may be typed |
| `<m-order>` | Order the cards; then they move into the right order, ✓ where right | 0 question, 1 answer | `{question?:str,items:(str\|{label,tone?})[],start?:int[],note?,labels?:{correct?:str}}` — items are written in the right order (2–8; a string or {"label", "tone"}); start (optional) is the starting order as indices into items, not the right order |
| `<m-scroll>` | A tall figure (SVG, HTML) in a fixed-height frame, scrolled to set places by step; viewers may scroll it | largest child data-scroll-step | attributes only (no JSON child) |
| `<m-timer>` | グループワークの進行タイマー。区切りごとに残り時間を大きく数え、区切りの一覧で今の区切りを示す | 0 準備の画面、区切り 1 つが 1 ステップ（その長さ = sec 秒） | `{ready?:{title?:str,text?:str},phases:{title:str,short?:str,text?:str,sec:int,bells?:{left:int,count?:int}[]}[],bells?:{left:int,count?:int}[],done?:str,labels?:{ready?:str,total?:str,remaining?:str,done?:str,start?:str,next?:str,end?:str,min?:str,sec?:str,plus?:str,minus?:str}}` — phases is a list of {"title", "sec"} (sec: whole seconds, not "3分"); one phase per step |

### `<m-callout>`

Data example (child `<script type="application/json">`): `{"callouts":[{"x":0.12,"y":0.08,"text":"Open the menu"},{"x":0.7,"y":0.62,"text":"Press Send"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `side` | string | `"right"` | labels on right, left or both |
| `label-width` | number | `0.32` | label column (share of width) |
| `per-step` | number | `1` | callouts per step (0 = all) |
| `size` | number | `28` | label px (≥ 24) |
| `device` | string | `""` | phone = phone frame |

For training and how-to guides: where to click, in order.

The screenshot is a child `<img src="figs/…" alt width height>` (inlined at build) or a `data:` URL. Without the screenshot, write a figure frame and the steps instead; place circles once it is in.

- **Never show real personal data on a screenshot** (names, ID numbers, resident or patient records). Use made-up data, or blur it.
- `alt`, `width` and `height` (px) are required (else data); an image over 1 MiB is size.

; callout: `x`, `y` (0–1 of the image), `text`, `box` (`[x, y, w, h]`, highlighted during its step), `step`, `at`, `gesture` (`tap`, `double-tap`, `long-press`, `swipe-left|right|up|down`). `device="phone"`: a phone frame.

### `<m-checklist>`

Data example (child `<script type="application/json">`): `{"items":[{"label":"Name badge on"},{"label":"Hands washed","note":"30 s"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `reveal` | bool | `false` | items appear with their step |
| `per-step` | number | `1` | items per step (0 = all) |
| `size` | number | `32` | label px (≥ 24) |

For checks done one at a time: training steps, checks before work, what to bring.

- item: `label` (`\n` = 2 lines), `note`, `mark` (`check`, `cross`, `none`), `step`, `at`
- The marks are the author's; a viewer cannot tick them and nothing is stored.

### `<m-fieldmap>`

Data example (child `<script type="application/json">`): `{"labels":["Tax slip","Input screen"],"pairs":[{"from":[0.3,0.2,0.22,0.08],"to":[0.55,0.32,0.3,0.07],"text":"Amount paid → Income"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `layout` | string | `"row"` | row (document left, screen right) or col (stacked) |
| `per-step` | number | `1` | pairs per step (0 = all) |
| `size` | number | `28` | text px (≥ 24) |

For procedure guides: which number on the paper goes into which field on the screen.

Two child `<img src alt width height>`: first the document, then the screen (inlined at build). `alt`, `width` and `height` are required (else data).

- **Never show real personal data** (names, numbers, amounts). Use a made-up example, or blur it first.

; pair: `from`, `to` (`[x, y, w, h]`, 0–1 of each image), `text` (shown in the strip below), `step`, `at`.

### `<m-focus>`

Data example (child `<script type="application/json">`): `{"views":[{"box":[0.05,0.1,0.4,0.3],"label":"Name"},{"box":[0.55,0.62,0.4,0.3],"label":"Refund"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `map` | bool | `true` | overview map beside the picture while zoomed |
| `size` | number | `28` | label px (≥ 24) |

Child `<img src alt width height>` (all required; else data), at full size: a shrunk one blurs (size).

- **No real personal data**: made-up or blurred.

; view: `box` (`[x, y, w, h]`, 0–1 of the picture), `label`, `mark` (a key spot framed in the place), `step`. `map="false"` hides the overview.

### `<m-numeric>`

Data example (child `<script type="application/json">`): `{"question":"3 cm cube volume?","answer":27,"unit":"cm³","note":"3 × 3 × 3"}`

| prop | type | default | meaning |
|---|---|---|---|
| `size` | number | `34` | px (≥ 24) |

- Reads `−`, decimals, `1,000`, the unit; other text: no answer
- Answer in the file, judged on the device: for checks, not exams

### `<m-order>`

Data example (child `<script type="application/json">`): `{"question":"Oldest first","items":["Jomon","Yayoi","Kofun","Asuka"],"note":"Rice came in Yayoi"}`

| prop | type | default | meaning |
|---|---|---|---|
| `size` | number | `30` | px (≥ 24) |

- Start: `start`, else shifted by one
- Drag, or Tab, Space, ↑ ↓, Space
- Judged on the device, answer in the file: checks, not exams

### `<m-scroll>`

Example: `<m-scroll style="height:440px" aria-label="年表"><svg viewBox="0 0 1000 1300" width="1000" height="1300">… <g data-scroll-step="1">…</g> …</svg></m-scroll>`

| prop | type | default | meaning |
|---|---|---|---|
| `margin` | number | `12` | px above target |

For a tall timeline, flow or code shown without splitting it.

Child of `<m-scroll style="height:440px" aria-label="name">`: the figure.

- `data-scroll-step="k"` on a child: step k scrolls it to the top
- Wheel, touch, ↑ ↓, PageUp/Down scroll the frame; ← → and Space move slides
- A hand-scrolled place stays until the next step

### `<m-timer>`

Data example (child `<script type="application/json">`): `{"ready":{"title":"準備の確認","text":"用紙とペンがそろっているか"},"phases":[{"title":"① 付箋に書く","short":"付箋に書く","sec":180},{"title":"② 島で選ぶ","short":"島で選ぶ","sec":300}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `（なし）` |  |  |  |

依頼にグループワーク・作業時間・制限時間があるときだけ使う。→ キーでステップを進めると数え始める。

- 区切り（`phases`）は 8 つまで。`sec` は秒の整数（3 分なら 180）。`short` は右の一覧に出す短い名前、`text` は 2 行まで
- 最後の 1 分は時計と棒が強調の色（テーマの `--emph`）、最後の 10 秒は時計が点滅
- 字は `<html lang>` で日本語か英語。`labels` で変えられる：`ready` `total` `remaining` `done` `start` `next` `end` `min` `sec` `plus` `minus`
- プレーヤーが対応していれば ＋1 分・−1 分のボタンが出る（同じスライドにいるあいだは延ばした時間が残る）
- ベル（学会タイマーのように）：`"bells": [{"left": 300, "count": 1}, {"left": 120, "count": 2}, {"left": 0, "count": 3}]`（残り秒と回数）。全体か区切りごとに書く。書かなければ鳴らない
