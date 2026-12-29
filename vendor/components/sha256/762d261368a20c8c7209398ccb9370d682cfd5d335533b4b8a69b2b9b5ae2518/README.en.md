---
summary: Choose a reply; see how the talk goes on
steps: lines, question, summary
props:
  fade: seconds
example: {"people": {"a": {"name": "Staff"}, "b": {"name": "Guest"}}, "lines": [{"who": "b", "text": "It broke."}], "ask": "What do you say?", "who": "a", "choices": [{"text": "Got a receipt?", "then": [{"who": "b", "text": "No apology?"}]}, {"text": "I’m sorry.", "then": [{"who": "b", "text": "Can you fix it?"}]}], "example": 1}
---

Shows how wording changes the reply. Without a choice: `m-chat`.

Child JSON: `{"people", "lines", "ask", "who", "choices": [{"text", "then": [lines], "note"?, "face"?}], "example", "answer"?}`

- people, lines (1–2), script, `cast`: as in `m-chat`
- choices: 2–4, said by `who`; `then`: 1–3 lines; `note`: a remark
- `height:380px` holds 1 line, 3–4 choices, 1 `then` line and `note`; +60 px per extra line. Over 380: `noconcl` slide (to 500). Choice `text` ≤ 28 letters, lines ≤ 50
- `example` (required): choice (from 0) in summary, video, print, script
- `answer`: only if one is right
- Put other replies in the book
- To choose again: another slide, `m-menu`

<!-- llm: omit -->
Notes for authors of parts

- Steps: lines, question, summary, the same whatever is chosen. Autoplay stops at the question
- Viewer state (spec §8.4): the first choice is marked "You" (read out as "Your choice"); later presses only compare. Kept on the slide, cleared on `ctx.entered`; `ctx.reset` only drops focus
- Answers: arriving at the summary after choosing calls `ctx.answer("q", correct, text)` once with the first choice (`null` without `answer`); again after going back; never in video or print
- Size: branches share one place, so the longest decides; if 27 px does not fit, `size` names it
- Choices are buttons (52 px high or more; Tab, Enter, Space); what follows is announced (aria-live)
- Nothing ahead under preview (`static preview = "none"`)
<!-- llm: end -->

The demo is `demo.html` (a fictional shop).
