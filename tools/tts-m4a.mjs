// TTS の WAV を AAC（.m4a）にし、拡張 cast の時刻（format spec の extensions/cast.md §2.3）の元を返す。tts/synth.py の --format m4a が呼ぶ（handoff #149）
//
//   node tools/tts-m4a.mjs <in.wav> <out.m4a>
//
// 出力（stdout）: {"sha256": "<out.m4a の sha256>", "mouth": [[start, end], …]}
//   mouth は符号化の前の WAV から測る（kit/core/cast-timing.mjs の mouthFromWav。組み立てと同じ決まり）。組み立ては AAC を読めないので、
//   manifest に書いたこの値を、m4a の sha256 が同じときだけ使う（stepTiming）
// 符号化は組み立ての埋め込み（kit/build.mjs の compressAudio）と同じ AAC 64 kbps・モノラル。メタデータを落とし、bitexact で ffmpeg の版の文字列を書かない
// ffmpeg がない・失敗した：終了コード 1（日本語と英語のメッセージ）。WAV のままにはしない
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { readRegular } from '../kit/bounded-read.mjs';
import { mouthFromWav, sha256Sync } from '../kit/core/cast-timing.mjs';

const [src, out] = process.argv.slice(2);
if (!src || !out) {
  console.error('使い方 / usage: node tools/tts-m4a.mjs <in.wav> <out.m4a>');
  process.exit(2);
}
const MAX = 1 << 30;   // 1 ステップの音声。WAV 44.1 kHz で 3 時間ほど
const wav = readRegular(src, { max: MAX });
const mouth = mouthFromWav(wav);
if (!mouth) {
  console.error(`WAV として読めません / not a WAV file: ${src}`);
  process.exit(1);
}
const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', src, '-c:a', 'aac', '-b:a', '64k', '-ac', '1',
  '-map_metadata', '-1', '-fflags', '+bitexact', '-flags:a', '+bitexact', out], { encoding: 'utf8' });
if (r.error || r.status !== 0) {
  fs.rmSync(out, { force: true });
  console.error(r.error?.code === 'ENOENT'
    ? 'ffmpeg が見つかりません。m4a にするには ffmpeg が要ります（egatari doctor に入れ方が出ます） / ffmpeg not found: --format m4a needs ffmpeg (egatari doctor shows how to install it)'
    : `ffmpeg で m4a にできませんでした / ffmpeg could not write the m4a: ${(r.stderr || r.error?.message || '').trim()}`);
  process.exit(1);
}
process.stdout.write(JSON.stringify({ sha256: sha256Sync(readRegular(out, { max: MAX })), mouth }) + '\n');
