#!/usr/bin/env python3
"""口述原稿（narration.md）→ 段階ごとの音声（audio/seg_<digest>.wav）と audio/manifest.json。

    uv run --project tts python tts/synth.py <deckdir> \
        [--voices expert=bob,novice=alice] [--ref-dir DIR] [--yomi FILE] [--only key,...] [--dry-run] [--format m4a]

- 原稿の解析は node（tools/narration-json.mjs → kit/narration.mjs）に任せる。parser を二重に持たない
- 合成・無音除去・音量の正規化・結合は core.py、読み辞書は yomi.py。行間の無音は PAUSE_MS。
  段階の末尾の間（pad_after）はタイムライン（deck.js）が足すので、wav には付けない
- {cue} で区切られた部分は別々に合成し、各区切りの時刻（段階の音声の先頭からの秒）を cues に記録する
- キャッシュ：seg_<digest>.wav が既にあれば作らない。digest は segDigest(seg, voice) で、
  voice には声・モデル・正規化の目標・行間・読み辞書と適用規則の版が入る（どれかが変われば作り直し）
- --dry-run：TTS を呼ばず、推定の長さ（日本語 7.5 字/秒）の無音を作る。digest は別になる
- 言語の区切り {lang:en|…}（format spec §8.2）：区切りの文はその言語の声で読む。声は voice.json の voices（{"en": {"expert": …, "novice": …}}
  か {"en": 名前}。名前だけ）> 参照音声 <名前>_<言語>（bob_en など）があればそれ > 台本の声。使った声は digest と manifest の recipe.voices に入る
- 声の設定：--voices > <deckdir>/voice.json > 既定（Expert = bob、Novice = alice）。
  名前の付いた話者（台本の @speaker）と Facilitator・Peer の声は voice.json の speakers（{"okawa": "bob", "peer": "alice"}）か --voices okawa=bob。
  なければ役の声（expert・facilitator は Expert の声、novice・peer は Novice の声）。言語の区切りの声は voices の {"en": {"okawa": …}} でも書ける
  名前は <参照音声のフォルダ>/<名前>.wav（--ref-dir > IRODORI_REF_DIR > tts/voices）、パスも書ける。
  既定の声（tts/voices.json）が tts/voices/ になければ（npm の包み）、初めて使うときに取り寄せる（refvoices.py）
- 読み辞書：--yomi > MOTION_YOMI > tts/yomi.yaml
- サーバー：tts.json（作業フォルダの外）。既定のエンジンは IRODORI_URL（既定 http://localhost:8882）
- --format m4a：段階の音声を AAC（seg_<digest>.m4a）にする（リポジトリに置く小さい音声）。組み立ては AAC から口の区間を測れないので、
  符号化の前の WAV から測った口の区間（extensions/cast.md §2.3 の mouth）を、m4a の sha256 とともに manifest の timing に書く
  （tools/tts-m4a.mjs。測り方は kit/core/cast-timing.mjs）。WAV は消し、測った値は seg_<digest>.json に控える（m4a が同じならそのまま使う）
- 録音・取り込みの音声（manifest の kind が recorded か imported。編集アプリの音声の板が書く）は作り直さず、そのまま残す
  （--replace-recorded で TTS に替える）。manifest の各段階には kind と inputHash（その段階の口述原稿の hash。format spec §5.4）も書く
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path
from urllib.parse import urlparse

TTS_DIR = Path(__file__).resolve().parent
sys.path.insert(0, str(TTS_DIR))

import core as M  # noqa: E402  （synthesize_line, trim_silence, normalize_level, …）
from engine_config import api_key, engine_definitions, read_voice_config  # noqa: E402
import yomi as Y  # noqa: E402

REPO = TTS_DIR.parent
CHARS_PER_SEC = 7.5
SR = 44100
ROLE_LABEL = {"expert": "Expert", "novice": "Novice"}
SIDE = {"expert": "expert", "facilitator": "expert", "novice": "novice", "peer": "novice"}   # 声の指定がない話者が借りる役の声
VOICE_KEY = re.compile(r"[a-z][a-z0-9-]{0,31}")   # 話者の id（facilitator・peer も同じ形）


def who(t: dict) -> str:
    """発言の声の鍵：宣言した話者は id、そのほかは役（kit/core/narration-parse.mjs の speakerKey に expert・novice を足したもの）。"""
    return t.get("speaker") or t["role"]


def speaker_turns(segs: list[dict]) -> dict[str, dict]:
    """声を話者ごとに決める人（宣言した話者と、宣言のない facilitator・peer）→ その人の最初の発言。"""
    out: dict[str, dict] = {}
    for s in segs:
        for t in s["turns"]:
            if who(t) not in ROLE_LABEL:
                out.setdefault(who(t), t)
    return out


def who_label(t: dict) -> str:
    return t.get("speakerName") or t["role"].capitalize()


def parse_args():
    p = argparse.ArgumentParser(prog="egatari tts" if os.environ.get("EGATARI_CLI") else None, description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("deckdir")
    p.add_argument("--voices", default=None, help="expert=bob,novice=alice。名前の付いた話者は id で（okawa=bob）")
    p.add_argument("--ref-dir", default=None, help="参照音声（<名前>.wav）のフォルダ（既定 IRODORI_REF_DIR か tts/voices）")
    p.add_argument("--engine", help="TTS のエンジン（irodori、voxcpm2、または tts.json の名前）")
    p.add_argument("--tts-url", help="今回だけ使う TTS サーバーの URL")
    p.add_argument("--tts-model", help="今回だけ使う TTS モデルの名前")
    p.add_argument("--yomi", default=None, help="読み辞書（既定 MOTION_YOMI か tts/yomi.yaml）")
    p.add_argument("--only", default=None, help="この鍵（slideKey:stepKey）の段階だけ作る。カンマ区切り")
    p.add_argument("--dry-run", action="store_true", help="TTS を呼ばず、推定の長さの無音を作る")
    p.add_argument("--force", action="store_true", help="キャッシュを無視して作り直す")
    p.add_argument("--replace-recorded", action="store_true", help="録音・取り込みの音声（kind が recorded か imported）も TTS で作り直す")
    p.add_argument("--format", choices=["wav", "m4a"], default="wav",
                   help="音声のファイルの形式。m4a は AAC にし、口の区間を WAV から測って manifest に書く（ffmpeg が要る）")
    return p, p.parse_args()


DEFAULT_VOICES = {"expert": "bob", "novice": "alice"}


def resolve_voices(config: dict, cli: str | None) -> tuple[dict[str, str], dict[str, str]]:
    """{role か話者の id: 声の名前}, どこから来たか。expert と novice はいつもある。"""
    src: dict[str, str] = {}
    voices: dict[str, str] = {}
    for k, v in config.items():
        if k.lower() in ROLE_LABEL and v:
            if not isinstance(v, str):
                sys.exit("voice.json の expert と novice には声の名前を書いてください")
            voices[k.lower()] = v
            src[k.lower()] = "voice.json"
    conf = config.get("speakers", {})
    if not isinstance(conf, dict):
        sys.exit('voice.json の speakers には {"話者の id": 声の名前} を書いてください（例: {"okawa": "bob"}）')
    for k, v in conf.items():
        if k in ROLE_LABEL or not VOICE_KEY.fullmatch(k) or not isinstance(v, str) or not v.strip():
            sys.exit(f"voice.json の speakers.{k} が正しくありません：鍵は話者の id か facilitator・peer、値は声の名前です")
        voices[k] = v.strip()
        src[k] = "voice.json"
    if cli:
        for item in cli.split(","):
            if not item.strip():
                continue
            k, _, v = item.partition("=")
            k = k.strip().lower()
            if not VOICE_KEY.fullmatch(k) or not v.strip():
                sys.exit("--voices の書式が不正です（例: expert=bob,novice=alice,okawa=bob）")
            if k in voices and voices[k] != v.strip():
                print(f"  --voices が voice.json を上書き: {k}")
            voices[k] = v.strip()
            src[k] = "--voices"
    # 既定の声：1 人モードは bob、掛け合いは bob（Expert）× alice（Novice）。
    # 既定を使っても警告はしない（既定は決まった声で、尺が黙ってずれることはない）
    for role in ROLE_LABEL:
        if role not in voices:
            voices[role] = DEFAULT_VOICES[role]
            src[role] = "既定"
    return voices, src


def voice_file(v: str) -> str:
    """digest と表示に使う参照音声のファイル名（名前なら <名前>.wav、パスならファイル名）。"""
    return re.split(r"[/\\]", v)[-1] if ("/" in v or "\\" in v or v.endswith(".wav")) else v + ".wav"


def select_server(args, engine: str, cfg: dict | None, config_path: Path, deckdir: Path) -> M.SpeechServer:
    if cfg is None:
        cfg = {"url": M.IRODORI_URL, "model": M.ENGINES[engine], "voiceBy": "ref"}
        configured = False
    else:
        configured = True
    for field in ("url", "model", "voiceBy", "apiKeyEnv", "apiKeyFile"):
        if field in ("url", "model", "voiceBy") or field in cfg:
            if not isinstance(cfg.get(field), str) or not cfg[field].strip():
                sys.exit(f"tts.json の {field} には文字列を書いてください")
    if cfg["voiceBy"] not in ("ref", "name"):
        sys.exit('tts.json の voiceBy には "ref" か "name" を書いてください')
    api = cfg.get("api", "openai")
    if api not in M.APIS:
        sys.exit("tts.json の api には " + " か ".join(f'"{a}"' for a in M.APIS) + " を書いてください")
    if api == "gemini" and cfg["voiceBy"] != "name":
        sys.exit('api が "gemini" のエンジンは、voiceBy に "name" を書いてください（声は名前で選ぶ）')
    if "yomi" in cfg and not isinstance(cfg["yomi"], bool):
        sys.exit("tts.json の yomi には true か false を書いてください")
    url = (args.tts_url if args.tts_url is not None else cfg["url"]).rstrip("/")
    model = args.tts_model if args.tts_model is not None else cfg["model"]
    if not model.strip():
        sys.exit("--tts-model にモデルの名前を書いてください")
    try:
        parsed = urlparse(url)
        valid = (parsed.scheme in ("http", "https") and parsed.hostname and parsed.username is None
                 and not parsed.query and not parsed.fragment and not parsed.params
                 and not any(c.isspace() or ord(c) < 32 for c in url))
        parsed.port  # ポート番号の書式も確かめる
    except ValueError:
        valid = False
    if not valid:
        sys.exit("TTS サーバーの URL には HTTP(S) のベース URL を指定してください")
    if configured or args.tts_url is not None:
        suffix = "/v1beta" if api == "gemini" else "/v1"
        url = url.removesuffix(suffix) if parsed.path.endswith(suffix) else url
    return M.SpeechServer(url, model, cfg["voiceBy"], api_key(cfg, config_path, deckdir, dry_run=args.dry_run), configured, api)


def is_voice_path(v: str) -> bool:
    return "/" in v or "\\" in v or v.lower().endswith(".wav")


def public_name(name: str, voice_by: str) -> str | None:
    """recipe に書く公開の声の名前（kit/core/portable.mjs の voiceName と同じ書式）。書けなければ None。"""
    if voice_by == "ref" and name.lower().endswith(".wav"):
        name = name[:-4]
    return name if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}", name) else None


def span_langs(segs: list[dict]) -> list[str]:
    """台本の言語の区切りの言語（小文字。tools/narration-json.mjs の turns の ttsSegments から）。"""
    return sorted({x["lang"] for s in segs for t in s["turns"] for piece in (t.get("ttsSegments") or []) for x in piece if x.get("lang")})


def resolve_span_voices(config: dict, langs: list[str], doc_lang: str, voices: dict[str, str], ref_dir, keys=tuple(ROLE_LABEL)) -> dict[str, dict[str, str]]:
    """言語の区切りの声 {言語: {role: 声の名前}}。voice.json の voices > 参照音声 <名前>_<言語> > なし（台本の声で読む）。
    台本と同じ言語（主の部分が同じ）の区切りは台本の声で読むので入れない。keys：声を決める役・話者の id。"""
    conf = config.get("voices", {})
    if not isinstance(conf, dict):
        sys.exit('voice.json の voices には {"言語タグ": 声の名前} を書いてください（例: {"en": "bob_en"}）')
    conf_l = {str(k).lower(): v for k, v in conf.items()}
    main = doc_lang.split("-")[0]
    out: dict[str, dict[str, str]] = {}
    for lang in langs:
        if lang.split("-")[0] == main:
            continue
        c = conf_l.get(lang, conf_l.get(lang.split("-")[0]))
        if c is not None and not isinstance(c, (str, dict)):
            sys.exit(f"voice.json の voices.{lang} には声の名前か {{\"expert\": …, \"novice\": …}} を書いてください")
        by_role: dict[str, str] = {}
        for r in keys:
            name = c if isinstance(c, str) else (c.get(r) if isinstance(c, dict) else None)
            if name is not None and (not isinstance(name, str) or not name.strip()):
                sys.exit(f"voice.json の voices.{lang} には声の名前を書いてください")
            if name:
                name = name.strip()
                if is_voice_path(name):
                    sys.exit(f"voice.json の voices.{lang} には声の名前だけを書いてください（パスは書けません）")
            elif ref_dir is not None and not is_voice_path(voices[r]):
                cand = voices[r] + "_" + lang.split("-")[0]
                if M.voice_available(cand, ref_dir):
                    name = cand
            if name:
                by_role[r] = name
        if by_role:
            out[lang] = by_role
    return out


def recipe_of(voice: dict) -> dict:
    # Egatari の recipe には公開の声の名前だけを書く（kit/core/portable.mjs の voiceName と同じ書式）。
    names = {}
    for role in ROLE_LABEL:
        name = voice[role]
        if voice.get("voiceBy", "ref") == "ref" and name.lower().endswith(".wav"):
            name = name[:-4]
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9._-]{0,63}", name):
            names[role] = name
    return {"engine": voice["engine"], "model": voice["model"], "voice": names,
            "seed": None, "dictionary": voice["yomi"],
            "processing": f"trim={voice['trim']};norm={voice['norm']};pause_ms={voice['pause_ms']}"}


def step_recipe(recipe: dict, seg: dict, langs: list[str], voices: dict[str, str], spans: dict[str, dict[str, str]]) -> dict:
    """この段階の recipe（format spec §5.2。kit/core/portable.mjs の recipeOf と同じ）。声は公開の名前だけ。
    voices・speakers・speakerVoices は、この段階で話す人・使う言語の分だけ。話者のいない段階の voice は今までどおり 2 つの役を書く"""
    here = [who(t) for t in seg["turns"]]
    roles = [r for r in ROLE_LABEL if r in here]
    people = sorted({k for k in here if k not in ROLE_LABEL})

    def pick(src: dict, keys: list[str]) -> dict:
        return {k: src[k] for k in keys if k in src}
    out = dict(recipe)
    if people:
        out["voice"] = pick(recipe["voice"], roles)
    for field, keys in (("voices", roles), ("speakerVoices", people)):
        by = {L: o for L in langs if L in spans and (o := pick(spans[L], keys))}
        if by:
            out[field] = by
    if sp := pick(voices, people):
        out["speakers"] = sp
    return out


def file_hash(*paths: Path) -> str:
    h = hashlib.sha1()
    for p in paths:
        h.update(p.read_bytes() if p.exists() else b"")
        h.update(b"\x1f")
    return h.hexdigest()[:12]


def narration_json(narr: Path, voice: dict) -> list[dict]:
    node = shutil.which("node")
    if not node:
        sys.exit("node が見つかりません（tools/narration-json.mjs を動かすのに要ります）")
    out = subprocess.run(
        [node, str(REPO / "tools/narration-json.mjs"), str(narr), "--voice", json.dumps(voice, ensure_ascii=False)],
        capture_output=True, text=True, encoding="utf-8")
    if out.returncode != 0:
        sys.exit(f"narration-json.mjs が失敗しました:\n{out.stderr}")
    data = json.loads(out.stdout)
    for w in data.get("warnings", []):
        print(f"  ⚠ {w}")
    return data["segments"]


def m4a_current(m4a: Path, info: dict) -> bool:
    """m4a が、控え（seg_<digest>.json の m4a）に記録したもの（sha256 が同じ）か。"""
    rec = info.get("m4a")
    return (isinstance(rec, dict) and isinstance(rec.get("mouth"), list) and m4a.is_file()
            and hashlib.sha256(m4a.read_bytes()).hexdigest() == rec.get("sha256"))


def encode_m4a(deckdir: Path, wav: Path, m4a: Path) -> dict:
    """wav を m4a にし、{sha256（m4a の）, mouth（wav から測った口の区間）} を返す。測り方と符号化は tools/tts-m4a.mjs（node）。"""
    node = shutil.which("node")
    if not node:
        sys.exit("node が見つかりません（tools/tts-m4a.mjs を動かすのに要ります）")
    tmp = no_link(deckdir, m4a.with_name(f".{m4a.stem}.{os.urandom(8).hex()}.tmp.m4a"))
    try:
        out = subprocess.run([node, str(REPO / "tools/tts-m4a.mjs"), str(wav), str(tmp)],
                             capture_output=True, text=True, encoding="utf-8")
        if out.returncode != 0:
            sys.exit(f"⚠ m4a にできませんでした / could not write the m4a ({m4a.name}):\n{out.stderr.strip()}")
        rec = json.loads(out.stdout)
        os.replace(tmp, m4a)
    finally:
        tmp.unlink(missing_ok=True)
    return {"sha256": rec["sha256"], "mouth": rec["mouth"]}


def no_link(deckdir: Path, p: Path) -> Path:
    """deckdir から p までの途中のフォルダと p 自身のどれかがシンボリックリンクなら止める（壊れたリンクも）。
    原稿のフォルダに置かれたリンクを通して外のファイルに書かない（SECURITY.md）。deckdir 自身は呼び出した人が選んだもの。"""
    q = deckdir
    for part in p.relative_to(deckdir).parts:
        q = q / part
        if q.is_symlink():
            sys.exit(f"⚠ シンボリックリンクを通しては書きません / refusing to write through a symbolic link: {q}")
    return p


def write_text_safe(deckdir: Path, p: Path, text: str):
    """p に書く（no_link で確かめ、同じフォルダに排他的に作った一時ファイルに書いて rename で入れ替える）。"""
    no_link(deckdir, p)
    tmp = p.with_name(f".{p.name}.{os.urandom(8).hex()}.tmp")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0), 0o666)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write(text)
        os.replace(tmp, p)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def est_dur(text: str) -> float:
    if re.search(r"[A-Za-z]{3}", text) and not re.search(r"[\u3040-\u30ff\u4e00-\u9fff]", text):
        n = len(text.split())                       # 英語：1 秒 ≒ 2.5 語
        return round(n / 2.5, 3) if n else 0.0
    n = len(re.sub(r"\s", "", text))
    return round(n / CHARS_PER_SEC, 3) if n else 0.0


def write_silence(path: Path, dur: float):
    with wave.open(str(path), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(b"\x00\x00" * int(round(dur * SR)))


def plan(seg: dict, terms, watch_kanji, watch, stats) -> list[list]:
    """段階の各ターン → 読み辞書を適用した部分（{cue} 区切り）のリスト。terms が None（日本語以外）なら辞書を掛けない。
    言語の区切りのあるターン（ttsSegments）の部分は [[言語, 文], …]（言語は台本の言語なら ""。辞書は台本の言語の文にだけ掛ける）。"""
    def yomi(p: str) -> str:
        if terms is None:
            return p
        txt, used, warns = Y.apply_yomi(p, terms, watch_kanji)
        for u in used:
            stats["replaced"][u] = stats["replaced"].get(u, 0) + 1
        stats["warns"].update(warns)
        stats["watched"].update(Y.check_watch(txt, watch))
        return txt
    turns = []
    for t in seg["turns"]:
        segs = t.get("ttsSegments")
        if isinstance(segs, list) and len(segs) == len(t["ttsParts"]):
            turns.append([[[x["lang"], yomi(x["text"]) if not x["lang"] else x["text"]] for x in piece] for piece in segs])
        else:
            turns.append([yomi(p) for p in t["ttsParts"]])
    return turns


def part_segments(p) -> list[list[str]]:
    """plan の部分 → [[言語, 文], …]（区切りのない部分は台本の言語の 1 つ）。"""
    return p if isinstance(p, list) else [["", p]]


def synth_segment(seg: dict, turns: list[list], out: Path, dry: bool,
                  voices: dict[str, Path | str], server: M.SpeechServer,
                  span_voices: dict[str, dict[str, Path | str]] | None = None) -> tuple[float, list[float], list[list[float]]]:
    """1 段階分を合成して out に書く。(長さ, cues, spans) を返す。
    言語の区切りの文は span_voices[言語][role] の声で（なければ台本の声で）別に合成し、間を空けずにつなぐ
    spans：ターンごとの [始め, 終わり]（秒。行間の無音は含めない。拡張 cast §2.3 の turns。kit/core/audio-core.mjs の joinParts と同じ）"""
    pause_s = M.PAUSE_MS / 1000.0
    if dry:
        t, cues, spans = 0.0, [], []
        for ti, parts in enumerate(turns):
            if ti > 0:
                t += pause_s
            start = t
            for pi, p in enumerate(parts):
                if pi > 0:
                    cues.append(round(t, 3))
                t += sum(est_dur(txt) for _, txt in part_segments(p))
            spans.append([round(start, 3), round(t, 3)])
        write_silence(out, t)
        return round(t, 3), cues, spans

    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        sil = tmp / "pause.wav"
        write_silence(sil, pause_s)
        pieces: list[Path] = []
        cues: list[float] = []
        spans: list[list[float]] = []
        t = 0.0
        for ti, parts in enumerate(turns):
            key = who(seg["turns"][ti])
            voice = voices[key]
            if ti > 0 and pause_s > 0:
                pieces.append(sil)
                t += pause_s
            start = t
            for pi, p in enumerate(parts):
                if pi > 0:
                    cues.append(round(t, 3))
                for si, (lang, txt) in enumerate(part_segments(p)):
                    if not txt.strip():
                        continue
                    v = ((span_voices or {}).get(lang) or {}).get(key) or voice if lang else voice
                    f = tmp / (f"t{ti:02d}_p{pi:02d}.wav" if isinstance(p, str) else f"t{ti:02d}_p{pi:02d}_s{si:02d}.wav")
                    M.synthesize_line(txt, v, f, server)
                    if M.TRIM_SILENCE:
                        M.trim_silence(f, detail=not server.configured)
                    M.normalize_level(f, detail=not server.configured)
                    pieces.append(f)
                    t += M.media_duration(f)
            spans.append([round(start, 3), round(t, 3)])
        if not pieces:
            write_silence(out, 0.0)
            return 0.0, cues, []
        # 行間の無音は pieces に入れてあるので、ここでは間を足さない
        M.concat_audio_with_pauses(pieces, out, pause_ms=0, detail=not server.configured)
    dur = M.media_duration(out)
    return round(dur, 3), cues, spans


def main():
    parser, args = parse_args()
    deckdir = Path(args.deckdir).resolve()
    deck_html = None
    if deckdir.is_file():                     # <deck>/foo.html を渡してもよい
        deck_html, deckdir = deckdir, deckdir.parent
    elif (deckdir / "deck.html").exists():
        deck_html = deckdir / "deck.html"
    else:
        cands = sorted(p for p in deckdir.glob("*.html"))
        deck_html = cands[0] if len(cands) == 1 else None
    vjson = read_voice_config(deckdir)
    config_path, engines = engine_definitions(deckdir)
    choices = sorted(M.ENGINES.keys() | engines.keys())
    if args.engine is not None and args.engine not in choices:
        parser.error("--engine には次の名前を使えます: " + ", ".join(choices))
    narr = deckdir / "narration.md"
    if not narr.exists():
        sys.exit(f"narration.md がありません: {narr}")
    if args.format == "m4a" and not shutil.which("ffmpeg"):
        sys.exit("⚠ --format m4a には ffmpeg が要ります（egatari doctor に入れ方が出ます）。WAV のままにするなら --format を付けない\n"
                 "  --format m4a needs ffmpeg (egatari doctor shows how to install it); leave out --format to keep WAV")
    voices, src = resolve_voices(vjson, args.voices)
    base_voices = dict(voices)   # 言語の区切りの声（<名前>_<言語>）を探す元の名前（下の <名前>_<言語> の付け替えの前）
    # --engine > voice.json の "engine" > 台本の言語（既定はデッキの <html lang>）。
    m_lang = re.search(r"""<html\b[^>]*\slang=(["'])([^"']+)\1""",
                       deck_html.read_text(encoding="utf-8"), re.IGNORECASE) if deck_html else None
    deck_lang = (m_lang.group(2) if m_lang else "ja").lower()
    lang = vjson.get("lang") or deck_lang
    if not isinstance(lang, str):
        sys.exit("voice.json の lang には言語を書いてください")
    lang = lang.lower()
    engine = args.engine or vjson.get("engine") or ("irodori" if lang.startswith("ja") else "voxcpm2")
    if not isinstance(engine, str) or engine not in choices:
        sys.exit("voice.json の engine には次の名前を使えます: " + ", ".join(choices))
    cfg = engines.get(engine)
    server = select_server(args, engine, cfg, config_path, deckdir)
    use_yomi = lang.startswith("ja") and (cfg or {}).get("yomi", engine in M.ENGINES)
    ref_dir = M.ref_dir(args.ref_dir) if server.voice_by == "ref" else None
    yomi_src = args.yomi or os.environ.get("MOTION_YOMI")
    yomi_path = Path(yomi_src).expanduser().resolve() if yomi_src else TTS_DIR / "yomi.yaml"
    if use_yomi and yomi_src and not yomi_path.exists():
        sys.exit(f"読み辞書がありません: {yomi_path}")
    # 日本語以外のデッキでは、名前で指定した声に <名前>_<言語>.wav（例：alice_en.wav）があればそちらを使う
    # （日本語の参照音声で英語を読ませると訛りが出るため。ファイルの有無はこの PC の参照音声のフォルダで見る）
    if ref_dir is not None and not lang.startswith("ja"):
        suffix = "_" + lang.split("-")[0]
        for r, v in list(voices.items()):
            if not ("/" in v or "\\" in v or v.endswith(".wav")) and M.voice_available(v + suffix, ref_dir):
                voices[r] = v + suffix
    if ref_dir is None and any("/" in v or "\\" in v for v in voices.values()):
        sys.exit('voiceBy が "name" のエンジンには声の名前を指定してください')
    # expert・novice の順に並べる（digest は JSON の並びで変わる。今までの音声の digest を保つ）
    display_voices = {r: (voice_file(voices[r]) if ref_dir is not None else voices[r]) for r in ROLE_LABEL}
    voice = {
        "engine": "dry-run" if args.dry_run else engine,
        "model": server.model,
        # voiceBy は "name" のときだけ入れる（"ref" で入れると、今までの音声の digest がすべて替わり作り直しになる）
        **({"voiceBy": "name"} if server.voice_by == "name" else {}),
        # api も openai 以外のときだけ入れる（今までの音声の digest を保つ）
        **({"api": server.api} if server.api != "openai" else {}),
        **display_voices,
        "norm": f"{M.TARGET_LUFS}/{M.TARGET_TP_DB}/{M.TARGET_LRA}",
        "pause_ms": M.PAUSE_MS,
        "trim": f"{M.TRIM_SILENCE}/{M.TRIM_THRESHOLD}/{M.TRIM_KEEP_S}",
        # 実際に使う読み辞書と適用規則（yomi.py）が変われば作り直す
        "yomi": file_hash(yomi_path, TTS_DIR / "yomi.py") if use_yomi else None,
    }
    if args.dry_run:
        voice["selectedEngine"] = engine
    recipe = recipe_of(voice)
    audio_dir = no_link(deckdir, deckdir / "audio")
    audio_dir.mkdir(exist_ok=True)
    segs = narration_json(narr, voice)
    # 名前の付いた話者と Facilitator・Peer の声（format spec §8.2）：指定がなければ役の声。話者のいない段階の digest は変わらない
    people = speaker_turns(segs)
    for k in [k for k in voices if k not in ROLE_LABEL and k not in people]:
        if src[k] == "--voices":
            sys.exit(f"--voices の {k} は、台本で話していません（話者の id: {', '.join(people) or 'なし'}）")
        print(f"  ⚠ voice.json の speakers.{k} は、台本で話していないので使いません")
        del voices[k], base_voices[k]
    for k, t in people.items():
        if k not in voices:
            side = SIDE[t["role"]]
            voices[k], base_voices[k], src[k] = voices[side], base_voices[side], f"{ROLE_LABEL[side]} の声"
    if people:
        display_voices.update({k: voice_file(voices[k]) if ref_dir is not None else voices[k] for k in people})
        voice["speakers"] = {k: display_voices[k] for k in people}
        segs = narration_json(narr, voice)
    # 言語の区切り（format spec §8.2）の声：使う言語があれば voice に足し、digest を作り直す（区切りのない段階の digest は変わらない）
    span_names = resolve_span_voices(vjson, span_langs(segs), lang, base_voices, ref_dir, [*ROLE_LABEL, *people])
    if span_names:
        for field, keys in (("voices", list(ROLE_LABEL)), ("speakerVoices", list(people))):
            by_lang = {L: {r: (voice_file(by[r]) if ref_dir is not None else by[r]) for r in keys if r in by} for L, by in span_names.items()}
            if by_lang := {L: by for L, by in by_lang.items() if by}:
                voice[field] = by_lang
        segs = narration_json(narr, voice)
    span_public = {L: {r: p for r, n in by.items() if (p := public_name(n, server.voice_by))} for L, by in span_names.items()}
    used_roles = sorted({who(t) for s in segs for t in s["turns"]})
    labels = {**ROLE_LABEL, **{k: who_label(t) for k, t in people.items()}}
    public_voices = {k: p for k in people if (p := public_name(display_voices[k], server.voice_by))}
    print(f"口述原稿: {len(segs)} 段階 / {sum(len(s['turns']) for s in segs)} ターン"
          f"（{'dry-run' if args.dry_run else engine}・言語 {lang}）")
    for r in used_roles:
        print(f"  {labels[r]} → {display_voices[r]}（{src[r]}）")
    shared: dict[str, list[str]] = {}
    for r in used_roles:
        shared.setdefault(display_voices[r], []).append(labels[r])
    for v, names in shared.items():
        if people and len(names) > 1:
            print(f"  ⚠ {'・'.join(names)} は同じ声（{v}）で読みます。分けるには voice.json の speakers に声を書いてください")
    for L, by in span_names.items():
        print(f"  言語の区切り {L} → " + "・".join(f"{labels[r]} {n}" for r, n in by.items()))
    print(f"  読み辞書の場所: {yomi_path}" if use_yomi else "  読み辞書：使わない")

    speech_voices: dict[str, Path | str] = dict(voices)
    span_speech: dict[str, dict[str, Path | str]] = {L: dict(by) for L, by in span_names.items()}
    local = M.server_is_local(server.url)
    if not args.dry_run:
        try:
            server.ping()
        except RuntimeError as e:
            if server.configured:
                print(f"⚠ TTS の起動を確認できません（{e}）。音声の合成を試します", file=sys.stderr)
            else:
                sys.exit(f"⚠ TTS のサーバーに接続できません（{e}）\n"
                         "  サーバーを起動するか IRODORI_URL または --tts-url を確かめてください（オフラインで流れを試すなら --dry-run）")
        if ref_dir is not None:
            for r in used_roles:
                try:
                    ref = M.resolve_voice(voices[r], ref_dir, deckdir, local=local)
                    speech_voices[r] = M.ref_at_model_rate(ref, no_link(deckdir, deckdir / ".cache" / "voices"), local=local)
                except (FileNotFoundError, PermissionError, M.VoiceFetchError) as e:
                    sys.exit(f"⚠ {e}")
            for L, by in span_names.items():
                for r, n in by.items():
                    if r not in used_roles:
                        continue
                    try:
                        ref = M.resolve_voice(n, ref_dir, deckdir, local=local)
                        span_speech[L][r] = M.ref_at_model_rate(ref, no_link(deckdir, deckdir / ".cache" / "voices"), local=local)
                    except (FileNotFoundError, PermissionError, M.VoiceFetchError) as e:
                        sys.exit(f"⚠ {e}")

    only = set(k.strip() for k in args.only.split(",")) if args.only else None
    if only:
        unknown = only - {s["key"] for s in segs}
        if unknown:
            print(f"  ⚠ --only の鍵が原稿にありません: {', '.join(sorted(unknown))}")

    terms, watch = Y.load_yomi(yomi_path) if use_yomi else (None, [])
    watch_kanji = Y.load_watch_kanji(yomi_path) if use_yomi else None
    stats = {"replaced": {}, "warns": set(), "watched": set()}

    man_path = no_link(deckdir, audio_dir / "manifest.json")
    manifest = {"segments": {}}
    if man_path.exists():
        try:
            manifest = json.loads(man_path.read_text(encoding="utf-8"))
            manifest.setdefault("segments", {})
        except json.JSONDecodeError:
            pass
    # 原稿から消えた段階は manifest からも消す（音声ファイルは残す：戻したときに再利用できる）
    keys = {s["key"] for s in segs}
    for k in list(manifest["segments"]):
        if k not in keys:
            del manifest["segments"][k]

    made = cached = kept = 0
    failed: list[tuple[str, str]] = []
    announce_host = not local and not args.dry_run
    if not args.dry_run and (warning := M.plain_http_warning(server.url, server.api_key)):
        print(warning, file=sys.stderr)
    for n, seg in enumerate(segs):
        key = seg["key"]
        if only and key not in only:
            continue
        prev = manifest["segments"].get(key)
        if isinstance(prev, dict) and prev.get("kind") in ("recorded", "imported") and not args.replace_recorded:
            kept += 1
            print(f"  [{n+1}/{len(segs)}] {key}: {'録音' if prev['kind'] == 'recorded' else '取り込み'}の音声を残す（--replace-recorded で TTS に替える）")
            continue
        turns = plan(seg, terms, watch_kanji, watch, stats)
        fname = f"seg_{seg['digest']}.wav"
        out = no_link(deckdir, audio_dir / fname)
        meta = no_link(deckdir, audio_dir / f"seg_{seg['digest']}.json")   # 長さと cues の控え（キャッシュ時に測り直さない）
        m4a = no_link(deckdir, audio_dir / f"seg_{seg['digest']}.m4a") if args.format == "m4a" else None
        info = json.loads(meta.read_text(encoding="utf-8")) if meta.exists() and not args.force else None
        if m4a is not None and info is not None and m4a_current(m4a, info):
            # 前に作った m4a（控えの sha256 と同じ）：符号化し直さない（同じ音声の m4a のバイトを変えない）
            cached += 1
            print(f"  [{n+1}/{len(segs)}] {key}: キャッシュ使用 ({m4a.name}, {info['dur']:.2f}s)")
        elif out.exists() and info is not None:
            cached += 1
            print(f"  [{n+1}/{len(segs)}] {key}: キャッシュ使用 ({fname}, {info['dur']:.2f}s)")
        else:
            if announce_host and any(part.strip() for parts in turns for part in parts):
                print(f"原稿の文を {urlparse(server.url).hostname} へ送ります", flush=True)
                announce_host = False
            print(f"  [{n+1}/{len(segs)}] {key}: {len(turns)} ターン合成中…", end="")
            tmp_out = no_link(deckdir, out.with_suffix(".tmp.wav"))
            try:
                dur, cues, spans = synth_segment(seg, turns, tmp_out, args.dry_run, speech_voices, server, span_speech)
            except Exception as e:
                tmp_out.unlink(missing_ok=True)
                print(f"\n    ✗ 合成に失敗: {e}")
                failed.append((key, str(e)))
                # 前の版の音声（違う原稿・声のもの）を使い続けないよう、manifest から外す
                manifest["segments"].pop(key, None)
                if server.configured:
                    break
                continue
            tmp_out.replace(out)
            info = {"dur": dur, "cues": cues, "voice": voice, "tts": turns, "turns": spans}
            write_text_safe(deckdir, meta, json.dumps(info, ensure_ascii=False, indent=1))
            made += 1
            print(f" {dur:.2f}s" + (f", cues {cues}" if cues else ""))
        if m4a is not None and not m4a_current(m4a, info):
            # WAV → m4a。口の区間は符号化の前の WAV から測り、控えに入れてから WAV を消す
            info["m4a"] = encode_m4a(deckdir, out, m4a)
            write_text_safe(deckdir, meta, json.dumps(info, ensure_ascii=False, indent=1))
            out.unlink(missing_ok=True)
            print(f"    → {m4a.name}（口の区間 {len(info['m4a']['mouth'])}）")
        audio = m4a if m4a is not None else out
        entry = {"file": audio.name, "dur": info["dur"], "cues": info["cues"], "digest": seg["digest"],
                 "engine": voice["engine"], "recipe": step_recipe(recipe, seg, span_langs([seg]), public_voices, span_public),
                 "kind": "tts", "inputHash": seg.get("inputHash")}
        # 拡張 cast の時刻の元（extensions/cast.md §2.3）：ターンの区間と、このファイルの sha256（差し替えた音声に使わないため）。
        # WAV なら口の区間は組み立てが測る（kit/core/cast-timing.mjs）。m4a は測れないので、WAV から測った値を書く。前の控え（turns なし）の turns は書かない
        turns_ok = isinstance(info.get("turns"), list) and len(info["turns"]) == len(seg["turns"])
        if m4a is not None:
            entry["timing"] = {"sha256": info["m4a"]["sha256"], **({"turns": info["turns"]} if turns_ok else {}),
                               "mouth": info["m4a"]["mouth"]}
        elif turns_ok:
            entry["timing"] = {"sha256": hashlib.sha256(out.read_bytes()).hexdigest(), "turns": info["turns"]}
        manifest["segments"][key] = entry

    # 原稿の順に並べ直して書く
    order = {s["key"]: i for i, s in enumerate(segs)}
    manifest["segments"] = dict(sorted(manifest["segments"].items(), key=lambda kv: order.get(kv[0], 1e9)))
    write_text_safe(deckdir, man_path, json.dumps(manifest, ensure_ascii=False, indent=1))

    dry = [k for k, v in manifest["segments"].items() if v.get("engine") == "dry-run"]
    if dry and not args.dry_run:
        print(f"  ⚠ manifest に dry-run（無音）の段階が {len(dry)} 個残っています: {', '.join(dry[:5])}{' …' if len(dry) > 5 else ''}")
    if terms:
        print(f"  読み辞書: {sum(stats['replaced'].values())} 箇所を置換"
              + "".join(f"\n     {k} ×{c}" for k, c in sorted(stats["replaced"].items(), key=lambda kv: -kv[1])))
    for w in sorted(stats["warns"]):
        print(f"  ⚠ {w}")
    for w in sorted(stats["watched"]):
        print(f"  ? 文脈依存の語: {w} — 読みが正しいか確認してください")
    if failed:
        print(f"✗ 失敗 {len(failed)} 段階（新規 {made} / キャッシュ {cached} / 録音を残した {kept}）→ {man_path}", file=sys.stderr)
        for k, e in failed:
            print(f"    {k}: {e}", file=sys.stderr)
        retry = "同じコマンド" if server.configured else f"--only {','.join(k for k, _ in failed)}"
        print(f"  失敗した段階は manifest から外した（音声なしになる）。サーバーを確かめて、{retry} でやり直すこと",
              file=sys.stderr)
        sys.exit(1)
    print(f"完了: 新規 {made} / キャッシュ {cached}" + (f" / 録音を残した {kept}" if kept else "") + f" → {man_path}")
    # egatari コマンドから呼ばれたら（EGATARI_CLI）そのコマンドの形で
    cli = os.environ.get("EGATARI_CLI")
    print(f"  音声を反映するには build をやり直す（{cli + ' build' if cli else 'node kit/build.mjs'} <deck.html>）")


if __name__ == "__main__":
    # Windows の端末やパイプでも日本語の表示で落ちないように
    for _s in (sys.stdout, sys.stderr):
        if hasattr(_s, "reconfigure"):
            _s.reconfigure(encoding="utf-8", errors="replace")
    main()
