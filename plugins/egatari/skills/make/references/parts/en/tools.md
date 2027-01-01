<!-- generated; do not edit by hand -->
# tools parts

Instruction version: fac99abd

| part | what it shows | steps | data shape |
|---|---|---|---|
| `<m-callout>` | Screen steps: numbered circles on a screenshot, leader lines to labels beside it, one per step | max callout step (default 1 callout = 1 step) | `{callouts:{x:num,y:num,text:str,box?:[num,num,num,num],step?,at?,gesture?:str}[]}` |
| `<m-chat>` | A conversation in speech balloons, line by line, with names and faces | lines (per-step, or a line's step) | `{people?:object,lines:[]}` |
| `<m-chat-choice>` | Choose a reply; see how the talk goes on | lines, question, summary | `{people?:object,lines?:[],ask:str,who:str,choices:{text:str,face?:,then:[],note?}[],example:int,answer?:int}` |
| `<m-checklist>` | A checklist: items listed, one mark (✓ or ×) drawn per step. The marks are slide content; nothing a viewer does is stored | max item step (default 1 item = 1 step) | `{items:{label,note?,mark?:"check"\|"cross"\|"none",step?,at?}[]}` |
| `<m-fieldmap>` | Field mapping: numbered boxes and a line join a document field to its screen field, one pair per step | max pair step (default 1 pair = 1 step) | `{pairs:{from:[num,num,num,num],to:[num,num,num,num],text?:str,step?,at?}[],labels?:str[]}` |
| `<m-focus>` | Close-ups: the whole, then one place per step; overview beside, name below | max view step (default 1 view = 1 step; step 0 is the whole) | `{views:{box:[num,num,num,num],mark?:[num,num,num,num],label?,step?}[]}` |
| `<m-numeric>` | Answer with a number; then the answer, a ✓/✗ mark, the note | 0 question, 1 answer | `{question:str,answer:num,tolerance?:num,unit?:str,note?,labels?:{correct?:str}}` — answer is a number (not a string); tolerance (optional, default 0) accepts answers within ± that much; unit is shown beside the field and may be typed |
| `<m-order>` | Order the cards; then they move into the right order, ✓ where right | 0 question, 1 answer | `{question?:str,items:(str\|{label,tone?})[],start?:int[],note?,labels?:{correct?:str}}` — items are written in the right order (2–8; a string or {"label", "tone"}); start (optional) is the starting order as indices into items, not the right order |
| `<m-scroll>` | A tall figure (SVG, HTML) in a fixed-height frame, scrolled to set places by step; viewers may scroll it | largest child data-scroll-step | attributes only (no JSON child) |
| `<m-timer>` | グループワークの進行タイマー。区切りごとに残り時間を大きく数え、区切りの一覧で今の区切りを示す | 0 準備の画面、区切り 1 つが 1 ステップ（その長さ = sec 秒） | `{ready?:{title?:str,text?:str},phases:{title:str,short?:str,text?:str,sec:int,bells?:{left:int,count?:int}[]}[],bells?:{left:int,count?:int}[],done?:str,labels?:{ready?:str,total?:str,remaining?:str,done?:str,start?:str,next?:str,end?:str,min?:str,sec?:str,plus?:str,minus?:str}}` — phases is a list of {"title", "sec"} (sec: whole seconds, not "3分"); one phase per step |

### `<m-callout>`

Data example (child `<script type="application/json">`): `{"callouts":[{"x":0.12,"y":0.08,"text":"Open the menu"},{"x":0.7,"y":0.62,"text":"Press Send"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `side` | string | `"right"` | labels on right, left or both |
| `label-width` | number | `0.32` | label column share |
| `per-step` | number | `1` | callouts per step (0 = all) |
| `size` | number | `28` | label px (≥ 24) |
| `device` | string | `""` | phone (frame) |

Where to click or tap, in order.

The screenshot is a child `<img src="figs/…" alt width height>` (all required) or a `data:` URL. Without it, write a figure frame and the steps; place circles later.

- **No real personal data on a screenshot** (names, ID numbers, records): made-up or blurred.

; callout: `x`, `y` (0–1 of the image), `text`, `box` (`[x, y, w, h]`, highlighted during its step), `step`, `at`, `gesture` (`tap`, `double-tap`, `long-press`, `swipe-left|right|up|down`).

### `<m-chat>`

Data example (child `<script type="application/json">`): `{"people":{"a":{"name":"Staff"},"b":{"name":"Customer"}},"lines":[{"who":"a","text":"Good morning."},{"who":"b","text":"Good morning."}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `per-step` | number | `1` | lines per step (0 = all) |

For talk (service, interviews). If learners choose the reply: `m-chat-choice`.

- people: `side` `left`/`right` (default in turn), `look` `round`/`square`/`drop`. A `cast` id brings its name, colour and face
- lines: `face` `neutral`, `happy`, `sad`, `angry`, `surprised`, `fear`, `relaxed`; `{"note": "…"}` for what happens; `step`, `at`
- About 6 lines in 440 px
- The script explains, not reads, the lines. To voice them: `cast`, `form: face` or none (`band` repeats lines)

### `<m-chat-choice>`

Data example (child `<script type="application/json">`): `{"people":{"a":{"name":"Staff"},"b":{"name":"Guest"}},"lines":[{"who":"b","text":"It broke."}],"ask":"What do you say?","who":"a","choices":[{"text":"Got a receipt?","then":[{"who":"b","text":"No apology?"}]},{"text":"I’m sorry.","then":[{"who":"b","text":"Can you fix it?"}]}],"example":1}`

Shows how wording changes the reply. Without a choice: `m-chat`.

- people, lines (1–2), script, `cast`: as in `m-chat`
- choices: 2–4, said by `who`; `then`: 1–3 lines; `note`: a remark
- `height:380px` holds 1 line, 3–4 choices, 1 `then` line and `note`; +60 px per extra line. Over 380: `noconcl` slide (to 500). Choice `text` ≤ 28 letters, lines ≤ 50
- `example` (required): choice (from 0) in summary, video, print, script
- `answer`: only if one is right
- Put other replies in the book
- To choose again: another slide, `m-menu`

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
| `layout` | string | `"row"` | row or col (stacked) |
| `per-step` | number | `1` | pairs per step (0 = all) |
| `size` | number | `28` | text px (≥ 24) |

Which number on the paper goes into which screen field.

Two child `<img src alt width height>` (all required): the document, then the screen.

- **No real personal data**: made-up or blurred.

; pair: `from`, `to` (`[x, y, w, h]`, 0–1 of each image), `text` (strip below), `step`, `at`.

### `<m-focus>`

Data example (child `<script type="application/json">`): `{"views":[{"box":[0.05,0.1,0.4,0.3],"label":"Name"},{"box":[0.55,0.62,0.4,0.3],"label":"Refund"}]}`

| prop | type | default | meaning |
|---|---|---|---|
| `map` | bool | `true` | overview while zoomed |
| `size` | number | `28` | label px (≥ 24) |

Child `<img src alt width height>` (all required), at full size (a shrunk one blurs).

- **No real personal data**: made-up or blurred.

; view: `box` (`[x, y, w, h]`, 0–1 of the picture), `label`, `mark` (a key spot framed in the place), `step`.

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
- Drag; or press a card, then its new place; or Tab, Space, ↑ ↓, Space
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
