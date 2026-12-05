#!/usr/bin/env node
// test-all: unit
// TTS の --format m4a（handoff #149。format spec の extensions/cast.md §2.3、tts/synth.py・tools/tts-m4a.mjs）
//   (a) m4a を書き、manifest の timing に m4a の sha256 と、符号化の前の WAV から測った口の区間（mouthFromWav と同じ）を書く。WAV は消す
//   (b) もう一度動かしても m4a を符号化し直さない（同じバイト）。同じ WAV を符号化し直しても同じバイト（bitexact）
//   (c) 組み立ては manifest の口の区間を使う（AAC は測れないので、書いていなければ口の区間なし＝プレーヤーの決まった速さ）
//   (d) ffmpeg がないと、WAV を書かずに日英のメッセージで止まる
// ffmpeg か uv（オフラインの Python の依存）がなければ skip
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { build } from '../kit/build.mjs';
import { mouthFromWav } from '../kit/core/cast-timing.mjs';
import { encodeWav } from '../kit/core/wav-core.mjs';
import { FORMAT } from '../kit/core/format.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const cli = path.join(ROOT, 'bin/egatari.mjs');
let fail = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fail++; };
const J = (x) => JSON.stringify(x);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-tts-m4a-')));
const env = {
  ...process.env,
  APPDATA: path.join(tmp, 'appdata'),
  XDG_CONFIG_HOME: path.join(tmp, 'xdg'),
  EGATARI_TTS_CONFIG: '',
  IRODORI_URL: 'http://127.0.0.1:9',
  IRODORI_REF_DIR: '',
  MOTION_YOMI: '',
  NO_PROXY: '*',
  no_proxy: '*',
  PYTHONPATH: '',
  PYTHONDONTWRITEBYTECODE: '1',
  UV_NO_ENV_FILE: '1',
  UV_OFFLINE: '1',
  UV_PROJECT_ENVIRONMENT: process.env.UV_PROJECT_ENVIRONMENT || path.join(tmp, 'venv'),
};
delete env.UV_ENV_FILE;
const tts = (deck, args, extra = {}) => spawnSync(process.execPath, [cli, 'tts', deck, '--dry-run', ...args], { cwd: ROOT, env: { ...env, ...extra }, encoding: 'utf8', timeout: 120000 });

// 区間の列 [[秒, 振幅], …] → 正弦波（440 Hz）
function tones(list, sr = 44100) {
  const n = list.reduce((s, [d]) => s + Math.round(d * sr), 0), out = new Float32Array(n);
  let o = 0;
  for (const [d, a] of list) { const m = Math.round(d * sr); for (let i = 0; i < m; i++) out[o + i] = a * Math.sin((2 * Math.PI * 440 * i) / sr); o += m; }
  return out;
}

try {
  const ff = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' });
  const py = ff.error || ff.status !== 0 ? null : spawnSync('uv', ['run', '--quiet', '--frozen', '--project', path.join(ROOT, 'tts'), 'python', '-c', 'import requests, yaml'], { cwd: ROOT, env, encoding: 'utf8', timeout: 120000 });
  if (!py) console.log('skip: ffmpeg not found (TTS --format m4a needs it)');
  else if (py.error?.code === 'ENOENT' || (py.status !== 0 && /offline|network|failed to download/i.test(py.stderr))) console.log('skip: TTS cases require uv and the Python dependencies in its offline cache');
  else {
    ok(py.status === 0, `uv runs the TTS Python environment ${py.status === 0 ? '' : py.stderr}`);
    const D = path.join(tmp, 'deck');
    const put = (rel, bytes) => { fs.mkdirSync(path.dirname(path.join(D, rel)), { recursive: true }); fs.writeFileSync(path.join(D, rel), bytes); };
    put('deck.html', '<!DOCTYPE html>\n<html lang="ja" data-theme="default">\n<head>\n<meta charset="utf-8">\n<title>確かめ</title>\n</head>\n<body>\n<section class="slide" id="s-aaaaaa"><h2>見出し</h2>\n<p>本文</p>\n</section>\n</body>\n</html>\n');
    put('narration.md', '## 見出し {#s-aaaaaa}\n[0] Expert: こんにちは\nNovice: はい\n');
    const CAST = { v: 1, form: 'face', characters: { bob: { name: 'Bob', colour: 'term', look: { kind: 'face', style: 'round' } }, alice: { name: 'Alice', colour: 'emph', look: { kind: 'face', style: 'drop' } } }, roles: { expert: 'bob', novice: 'alice' } };
    put(FORMAT.CONFIG_FILE, JSON.stringify({ docId: '7f1d2a52-8a5e-4c3b-9d7e-0a1b2c3d4e5f', extensions: { cast: CAST } }));
    const manifest = () => JSON.parse(fs.readFileSync(path.join(D, 'audio', 'manifest.json'), 'utf8'));
    const KEY = 's-aaaaaa:0';

    // まず WAV で作り（dry-run の無音）、その WAV を声らしい音に替える（キャッシュの WAV から m4a にする道を通る）
    const w = tts(D, []);
    ok(w.status === 0, `tts --dry-run writes WAV ${w.status === 0 ? '' : w.stdout + w.stderr}`);
    const e0 = manifest().segments[KEY];
    const wavPath = path.join(D, 'audio', e0.file);
    const wav = encodeWav(tones([[0.2, 0], [0.3, 0.3], [0.1, 0], [0.25, 0.3], [0.3, 0], [0.4, 0.3], [0.1, 0]]), 44100);
    fs.writeFileSync(wavPath, wav);
    const want = mouthFromWav(wav);

    // ---------------------------------------------------------------- (a)
    const m = tts(D, ['--format', 'm4a']);
    ok(m.status === 0, `tts --dry-run --format m4a ${m.status === 0 ? '' : m.stdout + m.stderr}`);
    const e = manifest().segments[KEY];
    const m4aPath = path.join(D, 'audio', e.file);
    const m4a = fs.readFileSync(m4aPath);
    ok(e.file === `seg_${e0.digest}.m4a` && m4a.subarray(4, 8).toString('latin1') === 'ftyp', `(a) the manifest names the m4a (${e.file}), an MP4 container`);
    ok(!fs.existsSync(wavPath), '(a) the WAV is removed');
    ok(want.length === 3 && e.timing && e.timing.sha256 === sha(m4a) && J(e.timing.mouth) === J(want), `(a) timing: the m4a's sha256 and the mouth measured from the WAV before encoding (${J(e.timing)})`);
    ok(J(e.timing.turns) === J(e0.timing.turns), '(a) timing: the turns as with WAV');

    // ---------------------------------------------------------------- (b)
    const mtime = fs.statSync(m4aPath).mtimeMs;
    const again = tts(D, ['--format', 'm4a']);
    ok(again.status === 0 && /キャッシュ使用 \(seg_\w+\.m4a/.test(again.stdout) && fs.statSync(m4aPath).mtimeMs === mtime && sha(fs.readFileSync(m4aPath)) === sha(m4a) && J(manifest().segments[KEY]) === J(e), '(b) a second run uses the m4a as it is (same bytes, same manifest entry)');
    const w1 = path.join(tmp, 'w.wav'), o1 = path.join(tmp, 'o1.m4a'), o2 = path.join(tmp, 'o2.m4a');
    fs.writeFileSync(w1, wav);
    const r1 = spawnSync(process.execPath, [path.join(ROOT, 'tools/tts-m4a.mjs'), w1, o1], { encoding: 'utf8' });
    const r2 = spawnSync(process.execPath, [path.join(ROOT, 'tools/tts-m4a.mjs'), w1, o2], { encoding: 'utf8' });
    ok(r1.status === 0 && r2.status === 0 && J(JSON.parse(r1.stdout)) === J({ sha256: sha(m4a), mouth: want }) && sha(fs.readFileSync(o2)) === sha(m4a), '(b) encoding the same WAV again gives the same bytes (tools/tts-m4a.mjs)');

    // ---------------------------------------------------------------- (c)
    const ext = (html) => JSON.parse(html.match(/<script type="application\/json" id="deck-extensions">([\s\S]*?)<\/script>/)?.[1] || 'null');
    const t = ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') }).html)?.cast?.timing?.[KEY];
    ok(t && t.audio === sha(m4a) && J(t.mouth) === J(want) && J(t.turns) === J(e.timing.turns), `(c) the build uses the mouth from the manifest for the m4a (${J(t)})`);
    const te = ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'e.html'), embedAudio: true }).html)?.cast?.timing?.[KEY];
    ok(te && te.audio === sha(m4a) && J(te.mouth) === J(want), '(c) with embedded audio too (the m4a is embedded as it is)');
    const man = manifest();
    delete man.segments[KEY].timing.mouth;
    fs.writeFileSync(path.join(D, 'audio', 'manifest.json'), JSON.stringify(man));
    const tn = ext(build(path.join(D, 'deck.html'), { out: path.join(D, 'out', 'b.html') }).html)?.cast?.timing?.[KEY];
    ok(tn && !tn.mouth, '(c) without the recorded mouth the build cannot measure the m4a (no mouth: the fixed rhythm)');

    // ---------------------------------------------------------------- (d)
    if (process.platform !== 'win32') {
      const bin = path.join(tmp, 'bin');
      fs.mkdirSync(bin);
      for (const name of ['node', 'uv']) {
        const p = spawnSync('which', [name], { encoding: 'utf8' }).stdout.trim();
        if (p) fs.symlinkSync(p, path.join(bin, name));
      }
      fs.rmSync(path.join(D, 'audio'), { recursive: true });
      const n = tts(D, ['--format', 'm4a'], { PATH: `${bin}:/usr/bin:/bin` });
      ok(n.status !== 0 && /--format m4a には ffmpeg が要ります/.test(n.stderr) && /--format m4a needs ffmpeg/.test(n.stderr) && !fs.existsSync(path.join(D, 'audio')), `(d) without ffmpeg: stops before synthesis with a Japanese and English message (${n.status}: ${n.stderr.trim().split('\n')[0]})`);
    }
  }
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}
if (fail) { console.log(`\n${fail} failed`); process.exit(1); }
console.log('\nall passed');
