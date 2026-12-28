// egatari <命令> --help・-h（bin/egatari.mjs）の試験：どの命令も使い方を egatari … の形で出して終了コード 0。何も作らず、uv・ffmpeg・ブラウザ・claude・codex を起動しない
// test-all: unit
//   node tools/test-cli-help.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { scaled } from './wait-scale.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const CLI = path.join(ROOT, 'bin/egatari.mjs');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'test-cli-help-'));
const cwd = path.join(tmp, 'cwd'), home = path.join(tmp, 'home'), bin = path.join(tmp, 'bin'), called = path.join(tmp, 'called');
for (const d of [cwd, home, bin]) fs.mkdirSync(d);
// 起動されたら印を残す偽の実行ファイル（PATH はこれだけ。ブラウザは CHROME_PATH）
const win = process.platform === 'win32';
const fake = (name) => {
  const f = path.join(bin, win ? `${name}.cmd` : name);
  fs.writeFileSync(f, win ? `@echo ${name}>>"${called}"\r\n@exit /b 1\r\n` : `#!/bin/sh\necho ${name} >> '${called}'\nexit 1\n`, { mode: 0o755 });
  return f;
};
for (const n of ['uv', 'ffmpeg', 'ffprobe', 'claude', 'codex']) fake(n);
const chrome = fake('chrome');
const base = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^path$/i.test(k)));
const env = { ...base, PATH: bin, HOME: home, USERPROFILE: home, LOCALAPPDATA: path.join(home, 'AppData'), XDG_CACHE_HOME: path.join(home, 'cache'), CHROME_PATH: chrome };
const cli = (...a) => spawnSync(process.execPath, [CLI, ...a], { cwd, env, encoding: 'utf8', input: '', timeout: scaled(60000) });
let n = 0;
const t = (name, fn) => { fn(); n++; console.log(`ok  ${name}`); };

const list = cli('--help');
assert.equal(list.status, 0, list.stderr);
const names = [...new Set([...list.stdout.matchAll(/^ {4,}egatari ([a-z-]+)(?: |$)/gm)].map((m) => m[1]))];
const helps = {};
t('一覧の命令は 17', () => assert.equal(names.length, 17, names.join(' ')));

for (const name of names) t(`egatari ${name} --help・-h`, () => {
  const out = ['--help', '-h'].map((h) => {
    const r = cli(name, h);
    assert.equal(r.status, 0, `${name} ${h}: ${r.error || r.stderr}`);
    assert.equal(r.stderr, '', `${name} ${h}`);
    assert.match(r.stdout.split('\n')[0], new RegExp(`usage: egatari ${name}( |$)`));
    assert.doesNotMatch(r.stdout, /npm run|node (kit|tools|server|render)\//);
    return r.stdout;
  });
  assert.equal(out[0], out[1]);
  helps[name] = out[0];
});

t('portable unpack --help・skills update --help も使い方だけ', () => {
  for (const [a, b] of [['portable', 'unpack'], ['skills', 'update']]) for (const h of ['--help', '-h']) {
    const r = cli(a, b, h);
    assert.equal(r.status, 0, r.stderr);
    assert.equal(r.stdout, helps[a]);
  }
});

t('何も作らず、uv・ffmpeg・ブラウザ・claude・codex を起動しない', () => {
  assert.deepEqual(fs.readdirSync(cwd), []);
  assert.deepEqual(fs.readdirSync(home), []);
  assert.ok(!fs.existsSync(called), fs.existsSync(called) ? fs.readFileSync(called, 'utf8') : '');
});

// 引数の一覧がスクリプトと食い違わない：引数なしで出る usage の行（tts は synth.py の add_argument）の --… が、すべて --help にある
t('スクリプトの usage にある引数は、すべて --help にある', () => {
  const opts = (s) => [...new Set(s.match(/--[a-z][a-z-]*/g) || [])];
  const missing = [];
  for (const name of ['new', 'build', 'check', 'dev', 'sheet', 'comment-shots', 'ids', 'ids-of', 'portable', 'video']) {
    const r = cli(name);
    assert.notEqual(r.status, 0, name);
    const usage = r.stdout + r.stderr;
    assert.match(usage, new RegExp(`usage: egatari ${name} `, 'i'), name);
    assert.doesNotMatch(usage, /npm run|node (kit|tools|server|render)\//, name);
    for (const o of opts(usage)) if (!opts(helps[name]).includes(o)) missing.push(`${name} ${o}`);
  }
  const py = [...fs.readFileSync(path.join(ROOT, 'tts/synth.py'), 'utf8').matchAll(/add_argument\("(--[a-z-]+)"/g)].map((m) => m[1]);
  assert.ok(py.length > 5);
  for (const o of py) if (!opts(helps.tts).includes(o)) missing.push(`tts ${o}`);
  assert.deepEqual(missing, []);
});

// 作業フォルダに --music・--no-characters を付けても tools/video.mjs へ（ここの ffmpeg は偽物なので、ffmpeg が要る知らせで止まる）
t('egatari video <作業フォルダ> に --music・--no-characters を付けられる', () => {
  const d = path.join(tmp, 'lesson'); fs.mkdirSync(d);
  for (const a of [[d], [d, '--no-characters'], ['--no-characters', d], [d, '--music', 'm.mp3'], ['--music', 'm.mp3', '--no-characters', d]]) {
    const r = cli('video', ...a);
    assert.equal(r.status, 1, a.join(' '));
    assert.match(r.stderr, /ffmpeg is required/, a.join(' '));
  }
  // 描き出しの引数があれば、これまでどおり render/render.mjs
  for (const a of [[d, '--fps', '30'], [d, d], ['--music', d]]) assert.match(cli('video', ...a).stderr, /usage: egatari video <folder \| \.ega\.html> .*\nusage: egatari video <built\.html> /, a.join(' '));
});

t('--help の付かない動きは前のまま：引数なしは終了コード 0 でない、知らないコマンドは 1', () => {
  assert.equal(cli('skills').status, 1);
  const r = cli('nothing', '--help');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /unknown command: nothing/);
});

fs.rmSync(tmp, { recursive: true, force: true });
console.log(`cli help: ${n} ok`);
