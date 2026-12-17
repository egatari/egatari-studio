// CLI の TTS エンジン、鍵、品質チェック。サーバーと鍵は試験用。
// test-all: unit
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const tmp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-tts-engines-')));
const deck = path.join(tmp, 'deck');
const config = path.join(tmp, 'tts.json');
const cli = path.join(ROOT, 'bin/egatari.mjs');
const key = 'sk-fixture-' + 'X'.repeat(28);
const rotatedKey = 'sk-fixture-' + 'Y'.repeat(28);
const googleKey = 'AIza' + 'Z'.repeat(35);
const bearerKey = 'Q'.repeat(32);
const env = {
  ...process.env,
  APPDATA: path.join(tmp, 'appdata'),
  XDG_CONFIG_HOME: path.join(tmp, 'xdg'),
  EGATARI_TTS_CONFIG: config,
  IRODORI_URL: 'http://127.0.0.1:9',
  IRODORI_REF_DIR: '',
  MOTION_YOMI: '',
  NETRC: path.join(tmp, 'no-netrc'),
  NO_PROXY: '*',
  no_proxy: '*',
  PYTHONPATH: '',
  STUDIO_TTS_KEY: key,
  UV_ENV_FILE: '',
  UV_NO_ENV_FILE: '1',
  UV_OFFLINE: '1',
  UV_PROJECT_ENVIRONMENT: process.env.UV_PROJECT_ENVIRONMENT || path.join(tmp, 'venv'),
};
delete env.UV_ENV_FILE;
const runFile = promisify(execFile);
const writeJson = (p, v) => fs.writeFileSync(p, JSON.stringify(v, null, 2));
const voice = (v = {}) => writeJson(path.join(deck, 'voice.json'), { expert: 'teacher', novice: 'student', ...v });
const entries = () => Object.values(JSON.parse(fs.readFileSync(path.join(deck, 'audio', 'manifest.json'))).segments);
const meta = (e) => JSON.parse(fs.readFileSync(path.join(deck, 'audio', `seg_${e.digest}.json`)));
const narration = (lang) => {
  fs.writeFileSync(path.join(deck, 'deck.html'), `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><title>TTS fixture</title></head>
<body><div id="stage"><section class="slide static noconcl" id="speech"><h2>Speech</h2>
<div class="body"><p>Speech synthesis fixture.</p></div></section></div></body></html>`);
  fs.writeFileSync(path.join(deck, 'narration.md'), '## Speech {#speech}\n[0] 閾値を読みます。\n[1] 次の文です。\n');
};
function noSecrets(output) {
  for (const secret of [key, rotatedKey, googleKey, bearerKey]) {
    assert.equal(output.includes(secret), false, 'a fake key leaked');
  }
}
async function run(args, overrides, status = 0) {
  const options = { cwd: ROOT, env: { ...env, ...overrides }, timeout: 60000 };
  const r = await runFile(process.execPath, [cli, ...args], options).catch((error) => error);
  noSecrets(r.stdout + r.stderr);
  assert.equal(r.code || 0, status, r.stdout + r.stderr || r.message);
  return r;
}
const tts = (args = [], overrides = {}, status = 0) => run(['tts', deck, ...args], overrides, status);
const check = (...args) => run(['check', deck, '--no-browser', '--lang', 'en', ...args]);

let server;
let gemini;
try {
  fs.mkdirSync(deck);
  narration('ja');
  voice({ engine: 'cloud', aPiKeY: key });
  fs.writeFileSync(path.join(deck, '.env'), `# fake key\nGOOGLE_KEY=${googleKey}\n`);
  fs.writeFileSync(path.join(deck, 'extra.json'), `{"auth": "Bearer ${bearerKey}", "label": "sk-short"}\n`);
  fs.writeFileSync(path.join(deck, 'short.json'), '{"auth": "Bearer example", "id": "sk-short"}');
  fs.mkdirSync(path.join(deck, 'attachments'));
  fs.writeFileSync(path.join(deck, 'egatari.json'), `{"dummy": '${key}'}\n`);
  const report = JSON.parse((await check('--json')).stdout);
  assert.deepEqual(report.results.filter((r) => r.code === 'keyLike').map((r) => [r.sev, r.data]), [
    ['warn', { file: '.env', line: 2 }],
    ['warn', { file: 'egatari.json', line: 1 }],
    ['warn', { file: 'extra.json', line: 1 }],
    ['warn', { file: 'voice.json', line: 5 }],
  ]);
  assert.equal(report.rules.find((r) => r.id === 'C-keys').state, 'checked');
  assert.match((await check()).stdout, /\[warning\] \.env line 2 may contain an API key/);
  console.log('ok  CLI check reports only the location of possible keys');

  const python = spawnSync('uv', ['run', '--quiet', '--frozen', '--project', path.join(ROOT, 'tts'), 'python', '-c', 'import requests, yaml'], {
    cwd: ROOT, env: { ...env, PYTHONDONTWRITEBYTECODE: '1' }, encoding: 'utf8', timeout: 60000,
  });
  if (python.error?.code === 'ENOENT' || (python.status !== 0 && /offline|network|failed to download/i.test(python.stderr))) {
    console.log('skipped  TTS cases require uv and the Python dependencies in its offline cache');
  } else {
    assert.equal(python.status, 0, python.stderr || python.error?.message);
    const cloud = { model: 'fixture/model', voiceBy: 'name', apiKeyEnv: 'STUDIO_TTS_KEY', url: env.IRODORI_URL };
    const engines = (overrides = {}) => writeJson(config, { engines: { cloud, ...overrides } });
    engines();
    for (const field of ['aPiKeY', 'KEY', 'tOkEn', 'Authorization']) {
      voice({ engine: 'cloud', [field]: key });
      assert.match((await tts([], {}, 1)).stderr, /voice\.json.*tts\.json/);
    }
    voice({ engine: 'cloud' });
    const inside = path.join(deck, 'fake-key');
    fs.writeFileSync(inside, key);
    engines({ cloud: { ...cloud, apiKeyFile: inside } });
    assert.match((await tts([], {}, 1)).stderr, /apiKeyFile.*作業フォルダの外/);
    const insideConfig = path.join(deck, 'tts.json');
    fs.copyFileSync(config, insideConfig);
    assert.match((await tts(['--dry-run'], { EGATARI_TTS_CONFIG: insideConfig }, 1)).stderr, /tts\.json.*作業フォルダの外/);
    if (process.platform !== 'win32') {
      const link = path.join(tmp, 'key-link');
      fs.symlinkSync(inside, link);
      engines({ cloud: { ...cloud, apiKeyFile: link } });
      assert.match((await tts([], {}, 1)).stderr, /apiKeyFile.*作業フォルダの外/);
    }
    assert.match((await tts(['--dry-run', '--engine', 'missing'], {}, 2)).stderr, /cloud, irodori, voxcpm2/);
    assert.equal(fs.existsSync(path.join(deck, 'audio')), false);
    console.log('ok  deck credentials and in-folder key/config paths are refused before synthesis');

    // v4.1 を使い続ける書き方（docs/video の「v4.1 を使い続けるには」）：組み込みの irodori を置き換える定義には url・model・voiceBy の 3 つが要る
    engines({ irodori: { url: env.IRODORI_URL, model: 'mlx-community/Irodori-TTS-v4.1-Small-fp16', voiceBy: 'ref' } });
    await tts(['--dry-run', '--engine', 'irodori']);
    assert.equal(entries()[0].recipe.model, 'mlx-community/Irodori-TTS-v4.1-Small-fp16');
    engines({ irodori: { model: 'mlx-community/Irodori-TTS-v4.1-Small-fp16' } });
    assert.match((await tts(['--dry-run', '--engine', 'irodori'], {}, 1)).stderr, /tts\.json の url には文字列/);
    console.log('ok  keeping v4.1 with a full irodori definition in tts.json; model alone is refused');

    // 送り方の種類（api）：書かなければ openai。gemini は声を名前で選ぶ
    engines({ cloud: { ...cloud, api: 'bogus' } });
    voice({ engine: 'cloud' });
    assert.match((await tts(['--dry-run'], {}, 1)).stderr, /tts\.json の api には "openai" か "gemini"/);
    engines({ cloud: { ...cloud, api: 'gemini', voiceBy: 'ref' } });
    assert.match((await tts(['--dry-run'], {}, 1)).stderr, /api が "gemini" のエンジンは、voiceBy に "name"/);
    engines({ cloud: { ...cloud, api: 'gemini' } });
    await tts(['--dry-run']);
    assert.equal(meta(entries()[0]).voice.api, 'gemini');
    engines({ cloud: { ...cloud, api: 'openai' } });
    await tts(['--dry-run']);
    const openaiDigest = entries()[0].digest;
    assert.equal(meta(entries()[0]).voice.api, undefined, 'api is in the digest only when it is not openai');
    engines();
    await tts(['--dry-run']);
    assert.equal(entries()[0].digest, openaiDigest, 'writing "api": "openai" keeps the digest');
    voice();
    console.log('ok  tts.json api: openai by default, gemini needs voiceBy "name", unknown kinds are refused');

    engines({ irodori: { ...cloud, model: 'override-irodori', yomi: false } });
    const base = process.platform === 'win32' ? env.APPDATA : env.XDG_CONFIG_HOME;
    fs.mkdirSync(path.join(base, 'egatari'), { recursive: true });
    fs.copyFileSync(config, path.join(base, 'egatari', 'tts.json'));
    await tts(['--dry-run', '--engine', 'irodori'], { EGATARI_TTS_CONFIG: '' });
    assert.equal(entries()[0].recipe.model, 'override-irodori');
    assert.equal(meta(entries()[0]).voice.selectedEngine, 'irodori');
    fs.rmSync(path.join(base, 'egatari', 'tts.json'));
    for (const [lang, engine, model] of [
      ['ja', 'irodori', 'mlx-community/Irodori-TTS-v5-Small-fp16'],
      ['en', 'voxcpm2', 'mlx-community/VoxCPM2-8bit'],
    ]) {
      narration(lang);
      voice();
      await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' });
      assert.equal(meta(entries()[0]).voice.selectedEngine, engine);
      assert.equal(entries()[0].recipe.model, model);
    }
    narration('ja');
    voice({ lang: 'en' });
    await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' });
    assert.equal(meta(entries()[0]).voice.selectedEngine, 'voxcpm2', 'voice.json lang still overrides the default language');
    console.log('ok  config discovery, engine precedence, and built-ins without a config');

    // 言語の区切り {lang:…|…}（format spec §8.2）：区切りの文はその言語の声で。区切りのない段階の digest は変わらない
    narration('ja');
    voice();
    await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' });
    const manifestSegs = () => JSON.parse(fs.readFileSync(path.join(deck, 'audio', 'manifest.json'))).segments;
    const before = manifestSegs();
    fs.writeFileSync(path.join(deck, 'narration.md'), '## Speech {#speech}\n[0] 閾値を読みます。\n[1] 次の文です。{lang:en|She is happy.}\n');
    voice({ voices: { en: 'teacher_en' } });
    await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' });
    let after = manifestSegs();
    assert.equal(after['speech:0'].digest, before['speech:0'].digest, 'a step without spans keeps its digest');
    assert.equal(after['speech:0'].recipe.voices, undefined);
    assert.notEqual(after['speech:1'].digest, before['speech:1'].digest);
    assert.deepEqual(after['speech:1'].recipe.voices, { en: { expert: 'teacher_en' } });
    assert.deepEqual(meta(after['speech:1']).tts, [[[['', '次の文です。'], ['en', 'She is happy.']]]]);
    // voice.json に voices がなければ、参照音声 <名前>_<言語>（bob_en）があればそれ
    writeJson(path.join(deck, 'voice.json'), {});
    await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' });
    after = manifestSegs();
    assert.deepEqual(after['speech:1'].recipe.voices, { en: { expert: 'bob_en' } });
    assert.equal(after['speech:0'].recipe.voices, undefined);
    // voices にパスは書けない（参照音声のパスが Egatari ファイルに入らないように）
    voice({ voices: { en: 'voices/teacher_en.wav' } });
    assert.match((await tts(['--dry-run'], { EGATARI_TTS_CONFIG: '' }, 1)).stderr, /voices\.en.*パス/);
    narration('ja');
    voice();
    console.log('ok  language spans: span voices in the digest and recipe.voices only for steps with spans');

    const encode = (...args) => spawnSync('ffmpeg', [
      '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=0.4', ...args, 'pipe:1',
    ]);
    const wav = encode('-f', 'wav');
    const mp3 = encode('-f', 'mp3');
    if (wav.error?.code === 'ENOENT') {
      console.log('skipped  synthesis cases require ffmpeg');
    } else {
      assert.equal(wav.status, 0, String(wav.stderr));
      assert.equal(mp3.status, 0, String(mp3.stderr));
      fs.writeFileSync(path.join(tmp, 'test.wav'), wav.stdout);
      fs.writeFileSync(path.join(tmp, 'test.mp3'), mp3.stdout);
      let requests = [];
      let media = 'test.mp3';
      let modelsStatus = 404;
      let postStatus = 200;
      let expectedAuth = `Bearer ${key}`;
      const postError = `Authorization: Bearer ${key}`;
      server = http.createServer(async (req, res) => {
        let body = '';
        for await (const chunk of req) body += chunk;
        requests.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
        const supplied = req.headers.authorization ?? null;
        const status = supplied !== expectedAuth ? 401 : req.url.endsWith('/v1/models') ? modelsStatus : postStatus;
        res.writeHead(status, status === 200 ? {} : { 'x-test-error': postError });
        res.end(status === 200 ? fs.readFileSync(path.join(tmp, media)) : postError);
      });
      let url;
      let transport = {};
      try {
        await new Promise((resolve, reject) => {
          server.once('error', reject);
          server.listen(0, '127.0.0.1', resolve);
        });
        url = `http://127.0.0.1:${server.address().port}`;
      } catch (e) {
        if (e.code !== 'EPERM' && e.code !== 'EACCES') throw e;
        console.log('info  loopback bind is restricted; exercising the CLI with an in-process Requests transport');
        url = 'https://tts.example.invalid';
        transport = { PYTHONPATH: tmp, TTS_TEST_FIXTURE: tmp };
        fs.writeFileSync(path.join(tmp, 'sitecustomize.py'), `
import json, os
from pathlib import Path
from urllib.parse import urlsplit
from requests.adapters import HTTPAdapter
from requests import Response

def fake_send(self, request, **kwargs):
    root = Path(os.environ["TTS_TEST_FIXTURE"])
    state = json.loads((root / "server.json").read_text())
    url = urlsplit(request.url).path
    with (root / "requests.jsonl").open("a") as log:
        print(json.dumps(dict(method=request.method, url=url,
                              auth=request.headers.get("Authorization"),
                              body=json.loads(request.body) if request.body else None)), file=log)
    response = Response()
    response.status_code = state["models"] if url.endswith("/v1/models") else state["status"]
    if request.headers.get("Authorization") != state["auth"]:
        response.status_code = 401
    response.reason = state["error"]
    response._content = (root / state["media"]).read_bytes() if response.ok else response.reason.encode()
    response.url = request.url
    return response

HTTPAdapter.send = fake_send
`);
      }
      async function speech(args = [], overrides = {}, status = 0) {
        requests = [];
        const log = path.join(tmp, 'requests.jsonl');
        if (transport.PYTHONPATH) {
          fs.writeFileSync(log, '');
          writeJson(path.join(tmp, 'server.json'), { status: postStatus, models: modelsStatus, auth: expectedAuth, media, error: postError });
        }
        const result = await tts(args, { ...transport, ...overrides }, status);
        if (transport.PYTHONPATH) requests = fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(JSON.parse);
        return result;
      }

      narration('ja');
      voice({ engine: 'cloud' });
      engines({ cloud: { ...cloud, url: 'http://127.0.0.1:9' } });
      const running = await speech(['--tts-url', url + '/v1/', '--tts-model', 'one-run/model']);
      assert.match(running.stderr, /GET \/v1\/models: HTTP 404/);
      assert.equal((running.stdout.match(/原稿の文を .* へ送ります/g) || []).length, transport.PYTHONPATH ? 1 : 0);
      assert.deepEqual(requests.map(({ method, url: route }) => [method, route]), [
        ['GET', '/v1/models'], ['POST', '/v1/audio/speech'], ['POST', '/v1/audio/speech'],
      ]);
      assert.ok(requests.every((r) => r.auth === `Bearer ${key}`), 'the server requires the fake Bearer key');
      assert.deepEqual(requests[1].body, { input: '閾値を読みます。', model: 'one-run/model', response_format: 'wav', voice: 'teacher' });
      const first = entries()[0];
      assert.equal(first.engine, 'cloud');
      assert.equal(first.recipe.dictionary, null);
      assert.equal(first.recipe.model, 'one-run/model');
      assert.deepEqual(first.recipe.voice, { expert: 'teacher', novice: 'student' });
      assert.equal(meta(first).voice.voiceBy, 'name');
      assert.equal(fs.readFileSync(path.join(deck, 'audio', first.file)).subarray(0, 4).toString(), 'RIFF');
      assert.equal(fs.existsSync(path.join(deck, '.cache')), false);
      console.log('ok  Bearer auth, name-only payload, non-fatal model ping, and MP3 to WAV');
      assert.doesNotMatch(running.stderr, /暗号化しない通信/);
      {
        // 送り先が localhost でない http なら、API キーが暗号化されずに送られることを先に言う
        const probe = spawnSync('uv', ['run', '--quiet', '--frozen', '--project', path.join(ROOT, 'tts'), 'python', '-c',
          'import sys, json, core; print(json.dumps([core.plain_http_warning(u, k) for u, k in json.loads(sys.argv[1])]))',
          JSON.stringify([['http://tts.example.invalid/v1', 'k'], ['https://tts.example.invalid/v1', 'k'],
            ['http://127.0.0.1:9', 'k'], ['http://localhost:9', 'k'], ['http://tts.example.invalid/v1', '']])],
          { cwd: path.join(ROOT, 'tts'), encoding: 'utf8' });
        assert.equal(probe.status, 0, probe.stderr);
        const [plain, ...quiet] = JSON.parse(probe.stdout);
        assert.match(plain, /API キーを暗号化しない通信（http）で tts\.example\.invalid へ送ります/);
        assert.deepEqual(quiet, [null, null, null, null]);
        console.log('ok  a warning before sending the API key over plain http to a non-local host');
      }

      {
        // 言語の区切り（format spec §8.2）：区切りの文は voices の声で、別の要求として送る（声の名前で選ぶエンジン）
        fs.writeFileSync(path.join(deck, 'narration.md'), '## Speech {#speech}\n[0] 次の文です。{lang:en|She is happy.}\n');
        voice({ engine: 'cloud', voices: { en: { expert: 'teacher-en' } } });
        engines({ cloud: { ...cloud, url } });
        await speech();
        assert.deepEqual(requests.filter((r) => r.method === 'POST').map((r) => [r.body.input, r.body.voice]), [
          ['次の文です。', 'teacher'], ['She is happy.', 'teacher-en']]);
        assert.deepEqual(entries()[0].recipe.voices, { en: { expert: 'teacher-en' } });
        narration('ja');
        voice({ engine: 'cloud' });
        console.log('ok  language spans are sent as their own requests with the span language voice');
      }

      media = 'test.wav';
      fs.writeFileSync(path.join(tmp, 'fake.env'), `# comment\nOTHER=wrong\nSTUDIO_TTS_KEY=older\nexport STUDIO_TTS_KEY = "${rotatedKey}" # comment\n`);
      engines({ cloud: { ...cloud, url, model: 'one-run/model', apiKeyFile: 'fake.env' } });
      expectedAuth = `Bearer ${rotatedKey}`;
      await speech();
      assert.equal(entries()[0].digest, first.digest);
      assert.equal(requests.length, 1, 'cached segments do not synthesize again');
      await speech(['--force']);
      assert.ok(requests.every((r) => r.auth === `Bearer ${rotatedKey}`), 'a named dotenv assignment wins over the environment');
      fs.writeFileSync(path.join(tmp, 'fake.env'), `export STUDIO_TTS_KEY='${rotatedKey}' # comment\n`);
      await speech(['--force']);
      assert.ok(requests.every((r) => r.auth === `Bearer ${rotatedKey}`), 'single quotes are accepted');
      fs.writeFileSync(path.join(tmp, 'fake.env'), rotatedKey + '\n');
      engines({ cloud: { ...cloud, url, yomi: true, apiKeyFile: 'fake.env' } });
      await speech();
      assert.ok(requests.every((r) => r.auth === `Bearer ${rotatedKey}`), 'the single bare key is accepted with apiKeyEnv present');
      assert.equal(requests[1].body.input, 'しきいちを読みます。');
      assert.ok(entries()[0].recipe.dictionary);
      assert.notEqual(entries()[0].digest, first.digest);
      narration('en');
      await speech();
      assert.equal(requests[1].body.input, '閾値を読みます。');
      assert.equal(entries()[0].recipe.dictionary, null);
      assert.equal(requests[1].body.voice, 'teacher');
      console.log('ok  dotenv and bare keys, cache identity, and the Japanese reading dictionary');

      expectedAuth = `Bearer ${key}`;
      engines({ cloud: { ...cloud, url, model: 'one-run/model', voiceBy: 'ref' } });
      const refFile = path.join(tmp, 'teacher.wav');
      fs.copyFileSync(path.join(tmp, 'test.wav'), refFile);
      voice({ engine: 'cloud', expert: refFile });
      await speech();
      assert.ok(requests[1].body.ref_audio.endsWith('.wav'));
      assert.equal(requests[1].body.voice, undefined);
      assert.equal(entries()[0].recipe.voice.expert, 'teacher');
      assert.notEqual(entries()[0].digest, first.digest);

      engines({ cloud: { ...cloud, url } });
      voice({ engine: 'cloud' });
      postStatus = 401;
      const failure = await speech(['--force'], {}, 1);
      assert.equal(requests.length, 2, 'stop on the first synthesis failure');
      assert.match(failure.stdout + failure.stderr, /POST \/v1\/audio\/speech: HTTP 401/);
      assert.doesNotMatch(failure.stdout + failure.stderr, /Authorization|Bearer/);

      modelsStatus = postStatus = 200;
      expectedAuth = null;
      narration('ja');
      voice({ expert: refFile });
      await speech([], { EGATARI_TTS_CONFIG: '', IRODORI_URL: url });
      assert.equal(requests[1].body.model, 'mlx-community/Irodori-TTS-v5-Small-fp16');
      assert.ok(requests[1].body.ref_audio.endsWith('.wav'));
      assert.equal(requests[1].auth ?? null, null);
      assert.equal(entries()[0].engine, 'irodori');
      // 既定のエンジン（ref）では digest の voice に voiceBy を入れない。入れると、今までに作った音声がすべて作り直しになる
      assert.equal(meta(entries()[0]).voice.voiceBy, undefined);
      for (const name of fs.readdirSync(path.join(deck, 'audio')).filter((name) => name.endsWith('.json'))) {
        const json = fs.readFileSync(path.join(deck, 'audio', name), 'utf8');
        noSecrets(json);
        assert.doesNotMatch(json, /apiKey|example\.invalid|127\.0\.0\.1|Authorization/);
      }
      console.log('ok  reference mode, fail-fast synthesis, and credential-free diagnostics and artifacts');

      // Gemini の形の偽のサーバー（Interactions API、v1beta）。本物の API は呼ばない
      if (transport.PYTHONPATH) {
        console.log('skipped  the Gemini case needs a loopback server');
      } else {
        let greqs = [];
        let gaudio = fs.readFileSync(path.join(tmp, 'test.wav')).toString('base64');
        gemini = http.createServer(async (req, res) => {
          let body = '';
          for await (const chunk of req) body += chunk;
          greqs.push({ method: req.method, url: req.url, key: req.headers['x-goog-api-key'], auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
          if (req.headers['x-goog-api-key'] !== key) { res.writeHead(401); res.end(`x-goog-api-key: ${key}`); return; }
          res.writeHead(200, { 'content-type': 'application/json' });
          if (req.url === '/v1beta/voices') { res.end(JSON.stringify({ voices: [{ name: 'Kore' }] })); return; }
          res.end(JSON.stringify({ steps: [{ type: 'thought', content: [] },
            { type: 'model_output', content: gaudio ? [{ type: 'text', text: 'x' }, { type: 'audio', data: gaudio }] : [{ type: 'text', text: key }] }] }));
        });
        await new Promise((resolve) => gemini.listen(0, '127.0.0.1', resolve));
        const gurl = `http://127.0.0.1:${gemini.address().port}`;
        narration('ja');
        voice({ engine: 'gem', expert: 'Kore', novice: 'Puck' });
        writeJson(config, { engines: { gem: { api: 'gemini', url: gurl + '/v1beta/', model: 'gemini-3.8-flash-tts', voiceBy: 'name', apiKeyEnv: 'STUDIO_TTS_KEY' } } });
        await tts([]);
        assert.deepEqual(greqs.map((r) => [r.method, r.url]), [
          ['GET', '/v1beta/voices'], ['POST', '/v1beta/interactions'], ['POST', '/v1beta/interactions'],
        ]);
        assert.ok(greqs.every((r) => r.key === key && r.auth === undefined), 'the key goes in x-goog-api-key, never as a Bearer token');
        assert.deepEqual(greqs[1].body, {
          model: 'gemini-3.8-flash-tts',
          input: [{ type: 'user_input', content: [{ type: 'text', text: '閾値を読みます。' }] }],
          response_format: { type: 'audio', mime_type: 'audio/wav' },
          generation_config: { speech_config: [{ voice: 'Kore' }] },
        });
        assert.equal(greqs[2].body.generation_config.speech_config[0].voice, 'Kore');
        const g = entries()[0];
        assert.equal(g.engine, 'gem');
        assert.equal(g.recipe.model, 'gemini-3.8-flash-tts');
        assert.deepEqual(g.recipe.voice, { expert: 'Kore', novice: 'Puck' });
        assert.equal(meta(g).voice.api, 'gemini');
        assert.equal(fs.readFileSync(path.join(deck, 'audio', g.file)).subarray(0, 4).toString(), 'RIFF');
        gaudio = '';
        greqs = [];
        const empty = await tts(['--force'], {}, 1);
        assert.match(empty.stdout + empty.stderr, /POST \/v1beta\/interactions: 応答に音声がありません/);
        assert.equal(greqs.filter((r) => r.method === 'POST').length, 1, 'stop on the first response without audio');
        for (const name of fs.readdirSync(path.join(deck, 'audio')).filter((name) => name.endsWith('.json'))) {
          assert.doesNotMatch(fs.readFileSync(path.join(deck, 'audio', name), 'utf8'), /127\.0\.0\.1|x-goog/);
        }
        narration('ja');
        voice();
        console.log('ok  Gemini: Interactions API body, x-goog-api-key, base64 WAV from steps[].content[], and a response without audio');
      }
    }
  }
} finally {
  if (server?.listening) await new Promise((resolve) => server.close(resolve));
  if (gemini?.listening) await new Promise((resolve) => gemini.close(resolve));
  fs.rmSync(tmp, { recursive: true, force: true });
}
