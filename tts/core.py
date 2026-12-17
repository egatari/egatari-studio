"""Irodori-TTS の呼び出しと音声の後処理（ffmpeg）。

marp2mp4（main_irodori.py）の関数を移したもの。ffmpeg のフィルタ・音量の目標・行間・無音除去の
設定は同じにしてある（同じ文字列と声なら同じ処理の音声になる）。

設定（環境変数）:
  IRODORI_URL       Irodori-TTS のサーバー（既定 http://localhost:8882）
  IRODORI_REF_DIR   参照音声（<名前>.wav）のフォルダ。サーバーから見えるパスで渡す（既定 tts/voices）

既定の声（tts/voices.json の bob・alice・…_en）は、tts/voices/ になければ初めて使うときに取り寄せる（refvoices.py）。
"""

from __future__ import annotations

import base64
from dataclasses import dataclass, field
import hashlib
from ipaddress import ip_address
import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))
import refvoices as R  # noqa: E402  （既定の声の取り寄せ）
from refvoices import VoiceFetchError  # noqa: E402,F401

IRODORI_URL = os.environ.get("IRODORI_URL", "http://localhost:8882").rstrip("/")
TTS_MODEL = "mlx-community/Irodori-TTS-v5-Small-fp16"
# 使えるエンジン（同じ mlx-audio のサーバーで、モデル名だけが違う）。日本語は Irodori、英語などは VoxCPM2
ENGINES = {"irodori": TTS_MODEL, "voxcpm2": "mlx-community/VoxCPM2-8bit"}
DEFAULT_REF_DIR = Path(__file__).resolve().parent / "voices"
# tts.json の "api"：サーバーへの送り方。書かなければ openai（POST /v1/audio/speech）。
# 種類を足すときは、ここと SpeechServer の authorize・ping・synthesize_line に足す
APIS = ("openai", "gemini")

PAUSE_MS = 350          # 同じ段階の中の行間に挟む無音
TRIM_SILENCE = True     # TTS が各行の前後に付ける 0.5〜0.9 秒の無音を削るか
TRIM_THRESHOLD = "-45dB"
TRIM_KEEP_S = 0.05      # 削った後に残す無音

# 話者ごとの音量差をならす目標（EBU R128 の loudnorm を 2 パス）。参照音声の音量が揃って
# いないと合成結果もその差を引きずり、Irodori はピークを 0dB に正規化して返すので
# 単純なゲインでは揃わない
TARGET_LUFS = -20.0       # 各行のラウドネスの目標（I）
TARGET_TP_DB = -1.5       # トゥルーピークの上限
TARGET_LRA = 11.0         # ラウドネスレンジ


def ref_dir(cli: str | None = None) -> Path:
    """参照音声のフォルダ：--ref-dir > IRODORI_REF_DIR > tts/voices。"""
    d = cli or os.environ.get("IRODORI_REF_DIR")
    return Path(d).expanduser() if d else DEFAULT_REF_DIR


def plain_http_warning(url: str, api_key: str) -> str | None:
    """API キーを localhost 以外へ http（TLS なし）で送るときの警告。送らないなら None。"""
    if not api_key or urlparse(url).scheme != "http" or server_is_local(url):
        return None
    return (f"⚠ API キーを暗号化しない通信（http）で {urlparse(url).hostname} へ送ります。"
            "https の URL にできるか確かめてください")


def server_is_local(url: str = IRODORI_URL) -> bool:
    host = urlparse(url).hostname
    if host in ("localhost", "localhost."):
        return True
    try:
        return ip_address(host).is_loopback
    except ValueError:
        return False


def _default_refs(refs: Path) -> bool:
    """refs が既定の参照音声のフォルダ（tts/voices）か。"""
    try:
        return refs.resolve() == DEFAULT_REF_DIR.resolve()
    except OSError:
        return False


def voice_available(name: str, refs: Path) -> bool:
    """名前の声 <refs>/<名前>.wav があるか。既定のフォルダの既定の声は、なくても取り寄せられるのであるとみなす。"""
    return (refs / f"{name}.wav").exists() or (_default_refs(refs) and R.is_default(f"{name}.wav"))


def resolve_voice(voice: str, refs: Path, base: Path | None = None, *, local: bool | None = None) -> Path:
    """声の指定 → 参照音声のパス。名前（bob）なら <refs>/<名前>.wav、
    パス（/ を含むか .wav で終わる）ならそのファイル（相対なら base から）。
    既定のフォルダ（tts/voices）にない既定の声は、取り寄せたキャッシュのパス（refvoices.default_voice。取り寄せられなければ VoiceFetchError）。

    サーバーが別のマシンのときはパスはサーバー側のものなので、有無を確かめない。
    """
    if local is None:
        local = server_is_local()
    if "/" in voice or voice.endswith(".wav"):
        p = Path(voice).expanduser()
        if not p.is_absolute() and base is not None:
            p = base / p
    else:
        p = refs / f"{voice}.wav"
        if local and not p.exists() and _default_refs(refs) and R.is_default(p.name):
            return R.default_voice(p.name)
    if local and not p.exists():
        raise FileNotFoundError(f"参照音声が見つかりません: {p}"
                                "（IRODORI_REF_DIR か --ref-dir、または voice.json にパスで書く）")
    return p


REF_RATE = 48000  # TTS のモデル（Irodori・VoxCPM2）が前提にする参照音声のサンプリング周波数


def ref_at_model_rate(path: Path, cache_dir: Path, *, local: bool | None = None) -> Path:
    """参照音声が 48 kHz・モノラルでなければ、変換したものを cache_dir に作ってそのパスを返す。

    16 kHz のまま渡すと、mlx のサーバーでは読む速さが変わった（ブラウザ版より 2〜4 割速い）。
    サーバーが別のマシンのときはパスが向こうのものなので、何もしない。
    """
    if local is None:
        local = server_is_local()
    if not local or not path.exists():
        return path
    info = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels",
         "-of", "csv=p=0", str(path)], capture_output=True, text=True, encoding="utf-8").stdout.strip()
    if info == f"{REF_RATE},1":
        return path
    digest = hashlib.sha1(path.read_bytes()).hexdigest()[:12]
    out = cache_dir / f"{path.stem}-{digest}-48k.wav"
    # 原稿のフォルダの .cache に置かれたリンクを通して外に書かない（途中のフォルダは呼び出す側が確かめる。SECURITY.md）
    if cache_dir.is_symlink() or out.is_symlink():
        raise PermissionError(f"シンボリックリンクを通しては書きません / refusing to write through a symbolic link: {out}")
    if not out.exists():
        cache_dir.mkdir(parents=True, exist_ok=True)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(path), "-ac", "1", "-ar", str(REF_RATE), str(out)],
                       check=True)
    return out


@dataclass(frozen=True)
class SpeechServer:
    url: str = IRODORI_URL
    model: str = TTS_MODEL
    voice_by: str = "ref"
    api_key: str = field(default="", repr=False)
    configured: bool = False
    api: str = "openai"

    def authorize(self, request):
        if self.api_key:
            if self.api == "gemini":
                request.headers["x-goog-api-key"] = self.api_key
            else:
                request.headers["Authorization"] = f"Bearer {self.api_key}"
        return request

    def request(self, method: str, endpoint: str, timeout: float, **kwargs):
        # HTTP の例外に入る URL・ヘッダー・応答の本文や理由は表示しない。
        try:
            resp = requests.request(
                method, f"{self.url}{endpoint}", timeout=timeout,
                auth=self.authorize if self.configured else None,
                allow_redirects=not self.configured, **kwargs)
        except requests.RequestException as e:
            raise RuntimeError(f"{method} {endpoint}: {type(e).__name__}") from None
        if not 200 <= resp.status_code < 300:
            raise RuntimeError(f"{method} {endpoint}: HTTP {resp.status_code}")
        return resp

    def ping(self, timeout: float = 5):
        self.request("GET", "/v1beta/voices" if self.api == "gemini" else "/v1/models", timeout)


def gemini_payload(text: str, voice: str, model: str) -> dict:
    """Gemini の Interactions API（v1beta）の 1 人の読み上げ。話し方の指示や文中の印は付けず、台本の文をそのまま送る。"""
    return {
        "model": model,
        "input": [{"type": "user_input", "content": [{"type": "text", "text": text}]}],
        "response_format": {"type": "audio", "mime_type": "audio/wav"},
        "generation_config": {"speech_config": [{"voice": voice}]},
    }


def gemini_audio(resp) -> bytes:
    """応答の steps[]（model_output）の content[]（audio）の最後の data（base64）を取り出す。本文は表示しない。"""
    try:
        data = [c["data"] for s in resp.json().get("steps", []) if s.get("type") == "model_output"
                for c in s.get("content", []) if c.get("type") == "audio" and isinstance(c.get("data"), str)]
        return base64.b64decode(data[-1], validate=True)
    except (ValueError, TypeError, AttributeError, KeyError, IndexError):
        raise RuntimeError("POST /v1beta/interactions: 応答に音声がありません") from None


def synthesize_line(text: str, voice: Path | str, out_path: Path, server: SpeechServer):
    """1 行を合成して WAV に保存する。

    response_format="wav" の明示は必須（省略すると mp3 が返り、拡張子と中身が食い違う）。
    """
    if server.api == "gemini":
        endpoint, payload = "/v1beta/interactions", gemini_payload(text, str(voice), server.model)
    else:
        endpoint, payload = "/v1/audio/speech", {
            "model": server.model,
            "input": text,
            "ref_audio" if server.voice_by == "ref" else "voice": str(voice),
            "response_format": "wav",
        }
    retries = 0 if server.configured else 2
    for attempt in range(retries + 1):
        try:
            resp = server.request("POST", endpoint, 600, json=payload)
        except RuntimeError:
            if attempt == retries:
                raise
            time.sleep(2 * (attempt + 1))
        else:
            break
    audio = gemini_audio(resp) if server.api == "gemini" else resp.content
    if audio.startswith(b"RIFF") and audio[8:12] == b"WAVE":
        out_path.write_bytes(audio)
    else:
        result = subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-protocol_whitelist", "pipe", "-i", "pipe:0",
             "-map", "0:a:0", "-map_metadata", "-1", "-c:a", "pcm_s16le", str(out_path)],
            input=audio, capture_output=True)
        if result.returncode != 0:
            raise RuntimeError("応答の音声を WAV に変換できません")


def trim_silence(path: Path, detail: bool = True):
    """先頭・末尾の無音を削る（インプレース）。発話の途中の間は削らない。

    残すと「TTS 由来の無音 + 意図した無音」が二重に乗り、段階の切り替わりが間延びする。
    """
    trim = (f"silenceremove=start_periods=1:start_silence={TRIM_KEEP_S}:"
            f"start_threshold={TRIM_THRESHOLD}")
    af = f"{trim},areverse,{trim},areverse"

    tmp_out = path.with_suffix(".trim.wav")
    result = subprocess.run(
        ["ffmpeg", "-y", "-i", str(path), "-af", af, str(tmp_out)],
        capture_output=True,
    )
    if result.returncode != 0:
        print("  ⚠ 無音除去に失敗（元の音声を使用）" + (f": {result.stderr.decode(errors='replace')[-500:]}" if detail else ""))
        tmp_out.unlink(missing_ok=True)
        return
    tmp_out.replace(path)


def normalize_level(path: Path, detail: bool = True):
    """1 行の音声を TARGET_LUFS に揃える（インプレース）。

    1 パス目で測り、2 パス目は linear=true の一律のゲインで当てる（行の中の抑揚は保つ）。
    測定に失敗した行は元のまま（音が消えるよりはレベルが揃わないほうがよい）。
    """
    probe = subprocess.run(
        ["ffmpeg", "-v", "info", "-i", str(path), "-af",
         f"loudnorm=I={TARGET_LUFS}:TP={TARGET_TP_DB}:LRA={TARGET_LRA}:print_format=json",
         "-f", "null", "-"], capture_output=True, text=True, encoding="utf-8", errors="replace").stderr
    m = re.search(r"\{[^{}]*input_i[^{}]*\}", probe, re.DOTALL)
    if not m:
        return
    try:
        s = json.loads(m.group(0))
    except json.JSONDecodeError:
        return
    if s.get("input_i") in (None, "-inf", "inf"):
        return

    af = (f"loudnorm=I={TARGET_LUFS}:TP={TARGET_TP_DB}:LRA={TARGET_LRA}"
          f":measured_I={s['input_i']}:measured_TP={s['input_tp']}"
          f":measured_LRA={s['input_lra']}:measured_thresh={s['input_thresh']}"
          f":offset={s['target_offset']}:linear=true:print_format=summary")
    tmp_out = path.with_suffix(".norm.wav")
    result = subprocess.run(
        ["ffmpeg", "-y", "-i", str(path), "-af", af, "-ar", "44100", str(tmp_out)],
        capture_output=True)
    if result.returncode != 0:
        print("  ⚠ 音量調整に失敗（元の音声を使用）" + (f": {result.stderr.decode(errors='replace')[-300:]}" if detail else ""))
        tmp_out.unlink(missing_ok=True)
        return
    tmp_out.replace(path)


def concat_audio_with_pauses(seg_paths: list[Path], out_path: Path, pause_ms: int = PAUSE_MS, detail: bool = True):
    """複数の WAV を、行間に無音を挟んで 1 本に結合する。

    サンプルレートが違っても繋がるよう、concat demuxer ではなく concat フィルタを使う。
    """
    n = len(seg_paths)
    pause_s = pause_ms / 1000.0
    insert_silence = pause_s > 0 and n > 1
    fmt = "aresample=44100,aformat=sample_fmts=s16:channel_layouts=mono"

    inputs = []
    for p in seg_paths:
        inputs += ["-i", str(p)]

    stages = [f"[{i}:a]{fmt}[a{i}];" for i in range(n)]

    if insert_silence:
        # 無音を 1 本用意して asplit で n-1 個に分け、[a0][s0][a1]… の順に繋ぐ
        inputs += ["-f", "lavfi", "-t", str(pause_s), "-i", "anullsrc=r=44100:cl=mono"]
        sil_labels = "".join(f"[s{i}]" for i in range(n - 1))
        split = f",asplit={n-1}" if n - 1 > 1 else ""
        stages.append(f"[{n}:a]{fmt}{split}{sil_labels};")

        order = ""
        for i in range(n):
            order += f"[a{i}]"
            if i < n - 1:
                order += f"[s{i}]"
        count = 2 * n - 1
    else:
        order = "".join(f"[a{i}]" for i in range(n))
        count = n

    filter_complex = "".join(stages) + order + f"concat=n={count}:v=0:a=1[outa]"

    cmd = ["ffmpeg", "-y"] + inputs + [
        "-filter_complex", filter_complex,
        "-map", "[outa]",
        str(out_path),
    ]
    result = subprocess.run(cmd, capture_output=True)
    if result.returncode != 0:
        if detail:   # 追加したエンジン（configured）では出さない：応答の中身が混ざりうるため
            print(f"  ⚠ 音声結合エラー:\n{result.stderr.decode(errors='replace')[-2000:]}")
        result.check_returncode()


def media_duration(path: Path) -> float:
    """メディアの長さ（秒）。"""
    result = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration",
         "-of", "csv=p=0", str(path)],
        capture_output=True, text=True, encoding="utf-8", check=True,
    )
    return float(result.stdout.strip())
