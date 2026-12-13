<!-- i18n: pair=privacy.ja.md sha256=adbfa95858d02bf0 -->
# Privacy

English | [日本語](privacy.ja.md)

## About this page

This page is written by us, the developers of Egatari, and explains what Egatari Studio (the app for making Egatari files, https://studio.egatari.org/) and the player that plays them (Egatari Player) send over the internet, and what they store on which device.

- It covers Studio, the `.ega.html` files Studio exports (the files handed out to learners), and Egatari Viewer, the play-only page (https://viewer.egatari.org/).
- It describes what the code actually does. We have not added ads or usage tracking.
- It also says how to block or check each connection, for school IT staff.
- Live: an optional feature, chosen by the creator for each file and open for a set time, where participants send questions and votes from their own devices to a Live server during a lesson or talk; files without Live never connect to a Live server.
- The evidence in the code (files and lines) is in the [appendix](#appendix-evidence-in-the-code-for-maintainers).

## Where the Egatari files are

- The slides, script and audio are in a working folder on the creator's computer or in an Egatari file (`.ega.html`). Studio does not send them to any server.
- The Studio page runs under a policy that forbids connecting to other servers (CSP `connect-src 'self'`). It connects only to the Studio site itself.
- Backups made during editing are stored in `.cache/edits/` inside the folder the creator chose, up to 30 files.
- Only when using Google Colab does the creator export the script text and hand it to Colab themselves (see the table).

## What is sent over the internet

"Automatic" means it happens without pressing anything. "On click" means it happens only when the creator or a participant presses something.

| When | Sent to | What is sent | How to stop it |
|---|---|---|---|
| Opening the Studio page (automatic) | studio.egatari.org (served by GitHub Pages). The interface, fonts and the version list (`versions.json`) come from the same site | The same as loading any web page (IP address, browser type and so on). For what GitHub and Cloudflare, which host the site, keep, see "Site logs" below | The offline editor (save `editor.html` and open it) does not fetch the version list |
| Making AI voice "on this computer" (on click; a confirmation the first time) | Where the model and libraries are served from: cdn.jsdelivr.net, huggingface.co, us.aws.cdn.hf.co (Hugging Face's download host). Runs in a separate small window. The code it loads is pinned to a version and checked against its expected content before it runs (from v0.6.6) | Download requests only. The script text and the file are not sent. Speech is generated on the creator's computer's GPU | Cancel in the confirmation. Nothing is downloaded if it is not used. The models can be deleted from the "How to use" panel |
| Making AI voice in Google Colab (on click; a confirmation the first time) | The creator exports `tts-job.json` and chooses it in Colab. Colab is a Google service | `tts-job.json`: the script text (after the reading dictionary), voice names, the file title (up to 120 characters), the file ID and the version. No slides or other files. If the creator chooses their own reference voice for voice cloning, that also goes to Colab | Don't use "Make in the cloud". Record, or use "This computer" |
| Inside Colab (Colab does this itself) | GitHub (Studio's code), PyPI and npm (libraries), Hugging Face and GitHub releases (models) | Download requests, inside Google's servers | Same as above |
| Pressing "Send feedback" (on click) | github.com/egatari/egatari-studio/issues/new (opens in a new window; nothing is sent until the person who pressed it submits the form) | Fields filled in in advance: version, browser name and major version, OS type, language, mode. No file content | Don't press it. Export the `.ega.html` with `data-feedback="off"` and the button is not shown |
| Opening "Request a part…" and pressing **Send** in it (on click; from v0.6.21. In the offline editor and on pages outside studio.egatari.org the window only links to GitHub and connects nowhere) | The part-request relay run by the Egatari developers (request.egatari.org, a Cloudflare Worker) and Cloudflare Turnstile (challenges.cloudflare.com). On **Send**, the relay creates a **public issue** in github.com/egatari/components. The issue shows an Egatari developer's GitHub account as its author, not the sender's name | When the window opens: the check box (a frame of the relay's page) loads from request.egatari.org, and Turnstile loads inside it from challenges.cloudflare.com. The frame's address carries the display language and the Studio site's address, so that the box shows in that language and talks only to Studio. For the check, Turnstile receives the browser's information and IP address (Cloudflare's own rules apply). On **Send**: only the text typed in the window (what to show, and optionally the subject or field and the grade or audience) and the check's answer. The issue title is `[request] ` followed by the first line of "what to show" (up to 80 characters); the body is the text of the three fields and one fixed line saying it was sent from Studio. No file content, name, e-mail address, image, version or device information. Anyone can read the issue. The relay uses the IP address for a per-sender limit (3 per minute) and to have Cloudflare verify the Turnstile answer, and stores nothing | Don't open the window. Block `request.egatari.org` on the school network |
| Following links such as the guide or the parts gallery (on click) | github.com, studio.egatari.org, a Live host page and so on | The same as any link (what the destination server receives) | Don't follow the link |
| Using Live (questions and polls) (participant's action; press "Join" once) | The Live server written in the file (by default https://live.egatari.org; the file's creator can choose another) | Questions and votes the participant chooses to send, a name only if they type one, a random ID made on the device, pings to keep the connection, and the join code (from v0.6.6, sent in the first message after connecting, not in the connection address). The viewing position and timing are not sent | Export without Live. Block only that server on the school network |

Notes:
- Analytics: we have not added analytics code to Studio or the player. For the access logs that GitHub and Cloudflare, which host the sites, keep, see "Site logs" below.
- Only the window that downloads the voice models loads scripts from other servers (pinned by version and content). The main Studio page does not. The check box in "Request a part…" is a frame of the relay's own page: Cloudflare Turnstile's script runs inside that frame, not in the Studio page.

## What is not sent

Studio and the player do not send the following.

- Studio never sends file slides, scripts, audio or images to a Studio server. The server has no service for saving or sharing files.
- Studio's preview runs under a policy that cannot connect anywhere (`connect-src 'none'`).
- Read-aloud (the browser's speech) uses only voices installed on the device. Network voices are not chosen.
- Recording is processed on the device. The microphone is used only when the record button is pressed.
- An `.ega.html` sends nothing over the internet unless it has a Live (see below).
- A learner's viewing position and progress are never sent to an Egatari server. Only when the file is opened inside an LMS or embedded in another page are they passed to that page (see below).

## What is stored on devices

All of it is stored only in the browser and is not sent anywhere. Clearing the browser's site data removes it. It is stored on one of two devices: the creator's device (the computer running Studio), or the device of the person who opens the file (learners and participants).

### The creator's device (Studio)

| Where | Name (key) | What | How to remove |
|---|---|---|---|
| localStorage (Studio) | `motion-editor-lang` | The chosen language (ja / en) | Clear site data |
| localStorage (Studio) | `egatari-colab-privacy-ok` | That the creator confirmed "the script goes to Google" | Same |
| localStorage (Studio) | `egatari-rec-keep-recording` | A recording setting (one on/off switch) | Same |
| localStorage (Studio) | `egatari-slides-open` | Whether the slide list was open | Same |
| localStorage (Studio) | `egatari-studio-live-results-notice` | That the note about importing Live results was shown | Same |
| localStorage (Studio) | `egatari-license-asked:<file ID>` | That the first-save question “Once you share this file, may others use and change it?” was asked, per file. The answer is written into the file | Same |
| localStorage (Studio) | `egatari-license-ask-off` | “Don’t show this again” for that question (not asked for any file on this device) | **Show it again** under “License question” in the help (**?**), or clear the site data |
| localStorage (Studio) | `egatari-edit-role:<file ID>` | The answer to "Did you make this file?" before saving, per file. The name and note given are written into the file, not here | Same |
| sessionStorage (Studio) | `motion-editor-reopen` | A mark to reopen the file right after changing the language (gone when the tab is closed) | Close the tab |
| IndexedDB (Studio) | `motion-slides-editor` | "Handles" to recently opened working folders and Egatari files (markers pointing to their location; up to 8). The file contents are not stored | Clear site data |
| IndexedDB (Studio) | `egatari-drafts` | Unsaved changes (while an Egatari file is being edited, the original file and the changed files, kept every few seconds; up to 10, removed 30 days after the last change; not used for working folders) | "Discard changes" or "Discard all" under "Unsaved changes" on the start screen, or clear site data |
| IndexedDB (Studio) | `egatari-comments` | The comments of Egatari files (they are not saved in the file, so they are kept for each file by its `docId` and come back when it is opened again; removed 90 days after the last change; not used for working folders) | "Delete all" under "Comments kept in this browser" in Help (?), or clear site data |
| IndexedDB (Studio) | `egatari-theme-folder` | The handle of the theme folder. "My themes" (`my:<name>`) are stored together with the theme files' contents | "Delete" in the "My themes" window, or clear site data |
| Cache Storage (Studio's AI voice window) | `irodori-lab-<version>`, `transformers-cache` | The AI voice models (about 1.3 GB for Japanese, about 330 MB for English) | "Delete models" in the "How to use" panel |
| In the creator's folder | `.cache/edits/` | Backups before edits (up to 30) | Delete them from the folder |

### The device of the person who opens the file (learners and participants; the player and Egatari Viewer)

| Where | Name (key) | What | How to remove |
|---|---|---|---|
| localStorage (the `.ega.html` player) | `deck-capsize` | Caption size (S / M / L) | Clear site data |
| localStorage (the `.ega.html` player) | `<format>-player-bar-hint-v1` | That the controls hint was shown | Same |
| localStorage (the `.ega.html` player) | `<format>-player-progress:<file>` | Progress per file (which steps were played or read, which questions in parts were answered and answered correctly, and whether it was finished) | Same |
| localStorage (the `.ega.html` player) | `<format>-player-resume:<file>` | The place reached in each file, for "Resumed where you left off" (slide, step, place in the book pane) | Same |
| localStorage (the `.ega.html` player) | `<format>-player-layout:<file>`, `<format>-player-split`, `<format>-player-read-size` / `-read-lh` / `-read-bg` | The chosen layout, the divider position, and the book pane's text size, line spacing and background | Same |
| localStorage / sessionStorage (an `.ega.html` with Live) | `egatari-live-pid:<Live ID>`, `egatari-live-joined:<Live ID>` | A random ID made on the device, and whether the participant joined (the joined mark lasts only while the tab is open) | Clear site data, or close the tab |
| Egatari Viewer: OPFS (IndexedDB if not available) | `recent/`, database `egatari-viewer` | Copies of recently opened Egatari files (up to 10), on that device only | "Delete" in the list, "Delete all", or turn on "Shared device" |
| Egatari Viewer: IndexedDB | `egatari-viewer-notes` | Highlights in the book and on slides, and notes per slide and per section of the book, per file, on that device only (never written into the file; exported only when the learner chooses to, onto that device) | "Delete all of this colour" in the list, deleting a note's text or a detached note, or turn on "Shared device" |
| Egatari Viewer: IndexedDB | `egatari-viewer-ink` | Handwriting on the slide and the memo area, per file and slide, on that device only (never written into the file) | The eraser, or turn on "Shared device" |
| Egatari Viewer: localStorage | `egatari-viewer-keep`, `egatari-viewer-shared`, `egatari-viewer-lang`, `egatari-viewer-install-hint`, `egatari-viewer-colour-names` | Whether to store copies, whether it is a shared device, the language, whether the install hint was closed, the meanings given to highlight colours | Clear site data |
| Egatari Viewer: Cache Storage | `egatari-viewer-<version>` | The Viewer's own files (so it opens offline). No Egatari files | Clear site data |

Notes:
- While playing, the address after `#` is rewritten to the current place (the slide ID and the step). For "Resumed where you left off", the place reached in each file is stored on the device of the person who opened the file (see the table above). Not when embedded, inside an LMS, or in Studio's preview.
- By default, Egatari Viewer stores copies of recently opened files. Turning on "Shared device" stores no copies, highlights, notes or handwriting and deletes the existing ones. On devices shared at a school, please ask people to turn it on.

## Files handed out to learners (the player)

- An exported `.ega.html` carries a policy that forbids connecting to other servers (CSP `connect-src 'none'`). Images, sounds and fonts come only from inside the file.
- Only a file with Live can connect, and only to its Live server, when all of these hold:
  - It is inside the live time.
  - The file is opened directly (not inside an LMS or another page's frame; there it only shows a "Join in the browser" link).
  - The participant presses "Join" once.
- "Send feedback", in the ? key list and the presenter view, opens GitHub in a new window only when pressed.
- Links to other sites in a file show the destination and ask before opening. A file whose creator added an embed (YouTube, Vimeo, Google Maps, OpenStreetMap) allows those destinations to be shown, and they may load from there when the file is opened.
- Progress: opened inside an LMS (SCORM 1.2), the player passes progress (started, finished, the place reached, which steps were seen, session time, and, when parts ask questions, which questions were answered and answered correctly and the share answered correctly as a score) to that LMS. Embedded in another page (`?embed=1`), it tells the embedding page the same events, including each answer (the question, whether it was right and the choice made). Otherwise it only stores them on the device of the person who opened the file (see the table above).

## Checking it at a school

Checking with the CSP (the connection policy):

1. Open the `.ega.html` in a text editor. Near the top of `<head>` there is one `<meta>` with `Content-Security-Policy`.
2. If its `connect-src` is `'none'`, the file does not connect anywhere. With Live, it connects only to the one server listed in `connect-src` (`https://…` and `wss://…`).
3. If YouTube or others are added to `frame-src`, the file uses embeds.
4. The Studio page (studio.egatari.org) has `default-src 'self'`, `connect-src 'self'`, `frame-src https://request.egatari.org` (the relay is in `frame-src` only for the check box of "Request a part…"; up to v0.6.20 it was `frame-src 'none'`). Only the AI voice window (`lab/tts-helper.html`) connects, and only to `cdn.jsdelivr.net`, `huggingface.co` and `us.aws.cdn.hf.co`.
5. Egatari Viewer sets its connection policy in HTTP headers (`_headers`). It connects only to itself and to Live servers (by default live.egatari.org).

To block connections:

- In the school filter, block `cdn.jsdelivr.net`, `huggingface.co`, `us.aws.cdn.hf.co`, `colab.research.google.com`, `live.egatari.org` and `request.egatari.org`. Editing, saving and playing still work. Only "Make AI voice on this computer", Colab, Live and "Request a part…" stop working.
- To work without a network, hand out `editor.html` (the offline editor, one HTML file). AI voice "on this computer" is not available there, but recording and audio made beforehand work.
- Audio already made and exported `.ega.html` files work without a network (when they have no Live).

## Contact

Ask about this page or how to use Egatari in GitHub [Issues](https://github.com/egatari/egatari-studio/issues) or [Discussions](https://github.com/egatari/egatari-studio/discussions). For anything that should not be made public (personal data, security problems), use GitHub's private reporting ([Report a vulnerability](https://github.com/egatari/egatari-studio/security/advisories/new)). Only the Egatari developers read it.

## Site logs

GitHub and Cloudflare, which host the sites, keep access logs (IP address, browser type, pages opened and so on), as for any website. We don't use those logs for analytics or advertising, and we have not added any analytics.

The Live server (live.egatari.org) keeps the contents of a Live (questions, votes, "I'm lost" marks, a name only if typed, the random ID made on the device) in that Live only. They are deleted automatically when a grace period after the end of the live time has passed (24 hours by default; the host who creates the Live can choose 0 to 7 days). To keep the results, download them from the host page during the grace period. Studio keeps imported results only in the working folder's `live-results/` and never puts them in an Egatari file, nor in a play-only one; if the working folder is in git, add `live-results/` to its `.gitignore`.

After that, Cloudflare's platform, where the server runs, still keeps backups for up to 30 days. They hold only the Live contents listed above, and nothing we never stored, such as IP addresses. Restoring from these backups would require us to write and run code for it, which we do not do. After 30 days the backups are gone too. If this is a concern, export the file without Live, or name in the file a Live server the creator runs themselves.

IP addresses, browser information and access logs are not stored (request logging is turned off). The IP address is used only when a Live is created, to prevent mass creation (Cloudflare's Turnstile check and a rate limit), and is not stored. If the file names a different Live server, that server's own rules apply.

The part-request relay (request.egatari.org) stores nothing: it checks the text, verifies the Turnstile check, creates the issue on GitHub and forgets the request. Its request logs are turned off, and it does not store IP addresses. What stays is the issue itself, on GitHub: it is public and remains until the developers delete it. If you sent something you did not mean to make public, ask us to delete the issue through GitHub's private reporting (see "Contact"); quote the issue's address.

---

## Appendix: evidence in the code (for maintainers)

Checked against branch v0.6.6-privacy (after the merge of v0.6.5-rc.2). The Live server was read in egatari/live at cb66c3e. Recheck the line numbers before each release.

### Studio page (studio.egatari.org)
- CSP meta: `app/index.html` line 10 (`default-src 'self'`; `connect-src 'self'`; `frame-src https://request.egatari.org` from v0.6.21, `'none'` before; `worker-src blob:`; `form-action 'none'`). Referrer: line 11 (`no-referrer`). No `_headers` for the Studio site; deploy is GitHub Pages: `.github/workflows/pages.yml` lines 15–17, 112, 129.
- Preview: CSP `connect-src 'none'`, `app/preview-doc.js` lines 13–15; the preview frame is sandboxed without `allow-same-origin`, `app/index.html` line 162; `server/hints.js` line 38 sets `DECK_DEV` there, so the player keeps nothing (`kit/track.js` lines 234, 304).
- Same-origin fetches only: lazy fonts `app/main.js` line 72; examples line 237; bounded fetch `app/bounded-read.js` line 44; `versions.json` `app/version-ui.js` lines 48–54, 73–78 (http(s) only, line 73); MP3 encoder from `vendor/lame-wasm` `app/mp3-loader.js` lines 14–18 (skipped on file:, line 13), copied by `tools/build-app.mjs` lines 256–261; the font subsetter `font-subset.js` (only when an Egatari file is exported) `app/font-subset-loader.js` line 18 (from the page itself on file:, line 17), written by `tools/build-app.mjs` line 234.
- Offline single-file `editor.html`: `tools/build-app.mjs` lines 310–321; no TTS window on file: `app/tts-client.js` lines 50, 90.
- No service worker in Studio (`serviceWorker` appears only in `play/main.js` lines 404–457). A web manifest is written: `tools/build-app.mjs` lines 218–222, 246.
- No analytics: a grep for analytics/beacon/plausible/gtag/googletagmanager/cloudflareinsights/sentry/telemetry/sendBeacon over `app kit play server lab tools/build-app.mjs tools/build-play.mjs` finds no call outside `kit/vendor/`: the only other match is a comment in `kit/track.js` line 187 that describes how ILIAS itself sends its data (Egatari does not call `sendBeacon`); inside `kit/vendor/` (the bundled third-party book tools, where the only matches are the top-level domain "analytics" in linkify's list and "gTag" inside the SVG helper `adjustTokenSVGTagName`). Page templates: `app/index.html` lines 1–14, `tools/build-app.mjs` lines 243–244, 287–299, 316–319, `play/index.html` lines 1–10.

### AI voice on this computer
- Window and trigger: `app/tts-client.js` lines 71–83 (opens `lab/tts-helper.html`, window `studio-tts`); confirmation before first use lines 99–102; only text and voice name go in, PCM comes out, lines 10–13, 107. Sizes shown lines 21–22, labels lines 42–46.
- Window CSP: `lab/tts-helper.html` line 16 (`script-src 'self' https://cdn.jsdelivr.net 'wasm-unsafe-eval' 'sha256-…'` for the import map; `connect-src 'self' https://cdn.jsdelivr.net https://huggingface.co https://us.aws.cdn.hf.co blob:`; `worker-src 'none'`; no `'unsafe-eval'`), reasons lines 8–15; referrer line 17; import map with `integrity` line 18. Checked by `tools/test-lab-csp.mjs`.
- Sources: onnxruntime-web and transformers.js from jsDelivr, `lab/tts-engine.mjs` lines 10–16 (pinned versions lines 10–11); Irodori weights `noguchis/irodori-tts-onnx` at a pinned revision, lines 17–19; kokoro-js lines 50–55; Kokoro weights `onnx-community/Kokoro-82M-v1.0-ONNX` pinned lines 56–57, files with SHA-256 from line 83. Content pins (SRI): lines 61–77, `importPinned` / `fetchVerified` lines 183–195. Download and cache: lines 224–255 (Cache Storage `irodori-lab-<rev12>`, `cache: 'no-store'`, `fetch` line 232, `store.put` line 254). Bundled reference voices from the same origin, line 384.
- Cache names and delete: `lab/model-cache.mjs` lines 5–7, 19–24, 28–49; persist request lines 60–68 and `lab/tts-engine.mjs` lines 261–266; UI `app/model-cache-ui.js` lines 1–5, 41.
- Read-aloud uses local voices only: `kit/core/read-aloud.mjs` lines 3, 99–100; `app/read-aloud.js` line 3.

### Colab
- Export and one-time confirmation: `app/audio-panel.js` line 198 (`PRIVACY_KEY`), 214, 865–885; text of the confirmation `app/i18n.js` line 404 (ja) and 853 (en). Job content: `kit/core/colab-core.mjs` lines 81–109 (segments after the reading dictionary, voice names, title up to 120 characters line 81, docId, generator version, recipe).
- Open link (user click, `target=_blank rel=noopener`): `app/audio-panel.js` line 522; URL `kit/core/colab-core.mjs` line 54 (pinned tag line 48). The user picks the file in Colab: lines 27–39; "Google account required" line 41. Import is a plain `<input type=file>`: `app/audio-panel.js` lines 890–893.
- Notebook network: `colab/egatari-tts.ipynb` line 89 (git clone), 93 (uv pip install), 199–223 (huggingface_hub; kokoro-onnx release download lines 202–203), 226 (npm), 127 and 161 (`files.upload()`, own reference voice optional), 266 (`files.download`).

### Feedback
- URL builder: `kit/deck.js` lines 515–541 (default `https://github.com/egatari/egatari-studio/issues/new`, fields version, browser, os, language, mode). Off switch `data-feedback="off"` line 519. Links: `kit/tools.js` lines 1050–1054 and `kit/presenter.js` lines 48–49 (`target=_blank rel=noopener`).

### Live (player side)
- `kit/live.js` lines 1–12 (what is sent, one tap, tab-only memory), 100–111 (storage), 518–528 (connect: the join code and pid go in the first message, line 521 and `onopen` line 528).
- Address carries only the Live ID: `kit/core/live-policy.mjs` lines 169–174; first message `join` lines 175–178. Join link keeps the code after `#`: line 222. Context gating: lines 202–216, 224–230.
- Egatari Viewer: `play/live-host.mjs` lines 21–26, 150–163 (line 159: same `join` message); endpoints from `tools/build-play.mjs` lines 5, 18–21, 40–47.
- CSP written into the `.ega.html`: `kit/core/file-policy.mjs` lines 24–28 (baseline `connect-src 'none'`), 31–40 (Live replaces `'none'`; frame-src additions); default endpoint `kit/core/format.mjs` line 32; storage prefix line 36.
- The same in the user docs: `docs/distributing.md` lines 70–80.
- Studio side: no network; copy, download and link only: `app/live-panel.js` lines 182, 302, 328–341.

### Live server (egatari/live at cb66c3e)
- Grace period: `src/limits.js` lines 58–59 (default 24 h, max 168 h); validated 0–168 in `src/protocol.js` lines 389–395; host page input `public/index.html` lines 39, 52 (`min="0" max="168"`, default 24).
- Deletion: `src/room.js` lines 219–237 (the alarm at the end of the window plus the grace period calls `storage.deleteAll()`, line 230). Results download on the host page: `public/teacher.js` line 495.
- What a participant record holds: `src/room.js` line 292 (`pid`, status, name, count, first time). No IP or user agent is read in the room.
- IP only at creation: `src/index.js` lines 68–71 (rate limit keyed by `cf-connecting-ip`, not stored) and line 95 (Turnstile, `src/turnstile.js` lines 24, 33).
- No request logs: `wrangler.production.toml` lines 44–45 (`observability enabled = false`).

### Request a part (relay)
- Dialog and what it sends: `app/part-request.js` (`createPartRequest`: the three fields, the consent line `STR.*.consent`, `checkRequest` before sending; no file field). Only `PART_REQUEST_RELAY` (`https://request.egatari.org` from v0.6.21; empty before) and `frame-src` in `app/index.html` name the relay; `tools/test-relay.mjs` checks they agree and that `connect-src` stays `'self'`. Unset, not on http(s), or an origin outside `PART_REQUEST_ORIGINS` (`https://studio.egatari.org`, checked against `STUDIO_ORIGINS` in `relay/wrangler.production.toml`): the not-available text and a link only, no frame (`availability`).
- The frame page and its messages: `relay/src/widget.js` (Turnstile rendered there; posts to `/api/request` on its own origin; messages only to and from the `parent` origin). The page is served only when `parent` is one of `STUDIO_ORIGINS` (`relay/wrangler.production.toml`: `https://studio.egatari.org` only). Its CSP: `relay/src/index.js` `widgetCsp` (`frame-ancestors` = the Studio origins).
- The request's shape and the issue: `relay/src/request.js` (`checkRequest` refuses any other field, an image included; `issueTitle`, `issueBody` with the text in fences; no version, browser or time added). Relay: `relay/src/index.js` `handleRequest` (own-origin `Origin` only, rate limit keyed by `cf-connecting-ip` and not stored, Turnstile last, with the IP passed to Cloudflare's siteverify as `remoteip` in `relay/src/turnstile.js`, then `POST /repos/egatari/components/issues` with label `request`). No console output, `[observability] enabled = false` in `relay/wrangler.production.toml`. Tests: `relay/test/relay.test.mjs`, `tools/test-app-part-request.mjs`.

### Gallery and doc links
- `app/parts-gallery.js` lines 6–8; `app/llm.js` line 807; `app/earlier-draft.js` lines 18–22, 65; `app/main.js` lines 1736, 2248; `app/i18n.js` lines 392–394, 843–845 (all user-click links, `rel=noopener`).

### Fonts
- No CDN fonts. Studio `font-src 'self' data:` (`app/index.html` line 10); fonts from `fonts/` (`tools/build-app.mjs` lines 89–100, 248–254); the single file embeds them, lines 310–319. Viewer uses system fonts (`play/sw.js` lines 4–5).

### Storage (Studio)
- `motion-editor-lang`: `app/i18n.js` lines 11, 15; `app/main.js` line 2473; `app/version-ui.js` line 44.
- `egatari-colab-privacy-ok`: `app/audio-panel.js` lines 198, 214, 872.
- `egatari-rec-keep-recording`: `app/rec-mode.js` lines 28, 56, 101.
- `egatari-slides-open`: `app/slides-panel.js` lines 28, 382, 391.
- `egatari-studio-live-results-notice`: `app/attachments-panel.js` lines 29–31.
- sessionStorage `motion-editor-reopen`: `app/main.js` lines 2476, 2483.
- IndexedDB `motion-slides-editor` (handles only, up to 8): `app/fsx.js` lines 121–123, 141–151; `egatari-theme-folder`: `app/theme-folder.js` lines 47–58, `app/my-themes.js` line 70.
- `.cache/edits/` in the user's folder, up to 30: `app/fsx.js` lines 90–106.

### Storage and progress (player)
- `deck-capsize`: `kit/deck.js` lines 1403, 1536. `<format>-player-bar-hint-v1`: `kit/tools.js` lines 802, 946–958. Live pid and joined: `kit/live.js` lines 100–111, 540–569. Position in the address: `kit/deck.js` lines 1764, 2073.
- Layout, divider, reading settings and "Resumed where you left off": `kit/panes.js` lines 11–14, 28, 38–41, 338, 840–852, 927–955 (not used when embedded, in an LMS or in the preview: lines 941–947).
- Progress: `kit/track.js` lines 1–18; SCORM 1.2 lines 131–196 (`cmi.core.lesson_status`, `lesson_location`, `suspend_data`, `session_time`, `score`); postMessage to the embedding page lines 198–208; this device lines 209–216; answers from parts lines 232–240 (`kit/deck.js` `answerer`); choice of one lines 315, 343.
- Viewer: `play/recents.mjs` lines 1–3, 9–14, 19–52, 57– (OPFS `recent/`, IndexedDB `egatari-viewer`, up to 10); keep on by default `play/main.js` lines 331–340, 368–374, `SHARED_DEVICE_DEFAULT = false` line 23; clearing on a shared device lines 384–386; install hint line 469; language `play/i18n.mjs` lines 129–135.
- Viewer service worker caches only its own files: `play/sw.js` lines 1–9, 21–27, 64–82; headers `tools/build-play.mjs` lines 40–66; Worker `play/worker.js` lines 5–22; `play/wrangler.production.toml` lines 20–21 (`observability enabled = false`), 12 (custom domain). Share target keeps the file in memory for 60 s: `play/sw.js` lines 10–11, 50–62.

### Player (`.ega.html`) requests
- Baseline CSP: `kit/core/file-policy.mjs` lines 24–28. Embed destinations: line 30.
- Links to other sites: confirmation `kit/deck.js` lines 2118–2120, 2177–2193; `window.open(…, 'noopener,noreferrer')` `kit/core/link-policy.mjs` line 16. The preview refuses, `kit/deck.js` line 2184.
