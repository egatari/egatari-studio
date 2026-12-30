// test-all: unit
// プラグインと配布するスキルの点検（backlog #126）。git add 前のファイルも読む。
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { generate, skillFiles, studioVersion, MAKE_SKILL_DIR } from './make-llm-guide.mjs';
import { videoPlan } from './video.mjs';
import { cliRange, repinCli } from '../kit/core/cli-pin.mjs';
import { COLAB } from '../kit/core/colab-core.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n');
const walk = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => {
  const f = dir + '/' + e.name;
  return e.isDirectory() ? walk(f) : e.isFile() ? [f] : [];
});
const forbidden = ['br' + 'ew', '100' + '.64', '/' + 'Users/', 'gen' + 'do', 'Launch' + 'Agent', 'marp' + '-tts', 'Mac' + ' Studio', 'Head' + 'scale'];
export function environmentHits(text) {
  return text.split('\n').flatMap((line, i) => {
    const hits = forbidden.filter((s) => line.includes(s));
    // ポートの数字を許すのは、同じ行で IRODORI_URL の既定と明記したときだけ。
    // i18n の印の行（<!-- i18n: pair=… sha256=… -->）の hash は数字がたまたま並ぶことがあるので、ポートとして見ない
    if (/8882/.test(line.replace(/^<!-- i18n: .*sha256=[0-9a-f]+ -->$/, '')) && !(/IRODORI_URL/.test(line) && /既定|default/i.test(line) && /localhost:8882/.test(line))) hits.push('undocumented default port');
    return hits.map((s) => `${i + 1}: ${s}`);
  });
}
for (const s of forbidden) assert.ok(environmentHits(s).length, s);
assert.ok(environmentHits('8882').length);
assert.ok(environmentHits('IRODORI_URL http://localhost:8882').length);
assert.deepEqual(environmentHits('IRODORI_URL default http://localhost:8882'), []);
assert.deepEqual(environmentHits('<!-- i18n: pair=english.md sha256=beeae91c240a8882 -->'), []);
const files = [...walk('.claude-plugin'), ...walk('.agents'), ...walk('skills'), ...walk('plugins/egatari'), 'README.md', 'README.ja.md', ...walk('docs')].filter((f) => /\.(md|json)$/.test(f));
const hits = files.flatMap((f) => environmentHits(read(f)).map((h) => `${f}:${h}`));
assert.deepEqual(hits, [], 'personal environment references');
console.log(`ok environment scan: ${files.length} files`);

const plugin = JSON.parse(read('.claude-plugin/plugin.json'));
const light = JSON.parse(read('plugins/egatari/.claude-plugin/plugin.json'));
const market = JSON.parse(read('.claude-plugin/marketplace.json'));
assert.equal(plugin.name, 'egatari-studio');
assert.equal(light.name, 'egatari');
// 更新は版に従う：plugin.json と 2 つの marketplace（Claude・Codex）の項目の版は package.json の版と同じ（リリースで changelog.mjs --release がそろえる）
const pkgVersion = JSON.parse(read('package.json')).version;
for (const p of [plugin, light]) { assert.equal(p.version, pkgVersion, `${p.name}: plugin.json version`); assert.equal(p.skills, './skills/'); }
const codexMarket = JSON.parse(read('.agents/plugins/marketplace.json'));
assert.equal(codexMarket.name, 'egatari');
assert.deepEqual(codexMarket.plugins.map((p) => [p.name, p.source]), [['egatari', { source: 'local', path: './plugins/egatari' }], ['egatari-studio', { source: 'local', path: './' }]]);
for (const p of codexMarket.plugins) {
  assert.equal(p.version, pkgVersion, `.agents marketplace: ${p.name} version`);
  assert.deepEqual(p.policy, { installation: 'AVAILABLE', authentication: 'ON_INSTALL' });
  assert.ok(p.category);
}
for (const p of market.plugins) assert.equal(p.version, pkgVersion, `.claude-plugin marketplace: ${p.name} version`);
// Colab の入口が clone するタグ（COLAB.ref と 2 つのノートブックの STUDIO_REF）は、出すバージョンのタグ（handoff #156）。
// RELEASING.md の手順 1：X.Y.Z の rc の前に vX.Y.Z にする。v0.6.17〜v0.6.25 の 9 回、v0.6.16 のまま出ていた。
// リリースの X.Y.Z とその rc（X.Y.Z-rc.N）では vX.Y.Z と同じでなければならない。ほかの先行版（-dev など）では見ない
export function colabRefProblems(version, refs) {
  const m = /^(\d+\.\d+\.\d+)(?:-rc\.\d+)?$/.exec(version);
  if (!m) return [];
  return Object.entries(refs).filter(([, r]) => r !== 'v' + m[1]).map(([f, r]) => `${f}: ${JSON.stringify(r)} is not "v${m[1]}" (package.json ${version}; RELEASING.md step 1)`);
}
const studioRef = (f) => (read(f).match(/STUDIO_REF = \\"([^"\\]*)\\"/) || [])[1] ?? null;
const colabRefs = { 'kit/core/colab-core.mjs COLAB.ref': COLAB.ref, 'colab/egatari-video.ipynb STUDIO_REF': studioRef('colab/egatari-video.ipynb'), 'colab/egatari-tts.ipynb STUDIO_REF': studioRef('colab/egatari-tts.ipynb') };
assert.deepEqual(colabRefProblems(pkgVersion, colabRefs), []);
assert.deepEqual(colabRefProblems('0.6.17', { a: 'v0.6.16' }), ['a: "v0.6.16" is not "v0.6.17" (package.json 0.6.17; RELEASING.md step 1)']);
assert.deepEqual(colabRefProblems('0.7.0-rc.2', { a: 'v0.7.0', b: 'v0.6.26', c: null }).map((x) => x.split(':')[0]), ['b', 'c']);
assert.deepEqual(colabRefProblems('0.7.1-dev.0', { a: 'v0.7.0' }), []);
console.log(`ok colab refs: ${Object.values(colabRefs).join(', ')}`);
assert.equal(JSON.parse(read('kit/instruction-version.json')).instruction, read('plugins/egatari/skills/make/SKILL.md').match(/^\*\*指示のバージョン：([a-f0-9]{8})\*\*$/m)[1]);
assert.equal(market.name, 'egatari');
assert.ok(market.owner.name);
assert.deepEqual(market.plugins.map((p) => [p.name, p.source]), [['egatari', './plugins/egatari'], ['egatari-studio', './']]);
for (const p of market.plugins) {
  assert.ok(fs.statSync(path.join(ROOT, p.source)).isDirectory());
  assert.equal(JSON.parse(read(path.posix.join(p.source, '.claude-plugin/plugin.json'))).name, p.name);
}
for (const dir of ['kit', 'vendor', 'themes']) assert.ok(fs.statSync(path.join(ROOT, dir)).isDirectory());
assert.deepEqual(fs.readdirSync(path.join(ROOT, 'plugins/egatari')).sort(), ['.claude-plugin', 'skills']);
assert.deepEqual(fs.readdirSync(path.join(ROOT, 'plugins/egatari/skills')), ['make']);
assert.deepEqual(fs.readdirSync(path.join(ROOT, 'skills')).sort(), ['studio']);   // 旧名 motion-* の移動のお知らせは v0.6.6 で消した（egatari doctor は ~/.claude/skills/motion-* を見続ける）
for (const dir of ['make', 'parts', 'video']) assert.ok(!fs.existsSync(path.join(ROOT, 'skills', dir)));
assert.deepEqual(fs.readdirSync(path.join(ROOT, 'skills/studio/references')).sort(), ['audio-local.md', 'feedback.md', 'parts.md', 'video.md']);
for (const [f, name, triggers] of [
  [`${MAKE_SKILL_DIR}/SKILL.md`, 'make', ['動きのあるスライドを作って', '教材を作って']],
  ['skills/studio/SKILL.md', 'studio', ['動画にして', 'パーツを作って', 'この図をパーツにして', 'checking and building Egatari working folders locally']],
]) {
  const fm = read(f).match(/^---\n([\s\S]*?)\n---/)[1];
  assert.ok(fm.includes(`name: ${name}\n`));
  const desc = fm.match(/^description: (.+)$/m)[1];
  assert.ok([...desc].length <= 1024, `${f}: description exceeds 1024 characters`);
  for (const trigger of triggers) assert.ok(desc.includes(trigger), trigger);
}
for (const f of ['README.md', 'README.ja.md', 'docs/with-claude.md', 'docs/with-claude.ja.md', 'skills/studio/SKILL.md']) {
  const t = read(f);
  for (const command of ['/plugin marketplace add egatari/egatari-studio', '/plugin install egatari@egatari', '/plugin install egatari-studio@egatari', '/plugin update egatari@egatari', '/plugin update egatari-studio@egatari']) assert.ok(t.includes(command), `${f}: ${command}`);
  if (!f.startsWith('skills/')) assert.ok(t.includes('~/.claude/skills/motion-*'));
  assert.doesNotMatch(t, /ln -s|ItemType Junction/);
}
console.log('ok both plugin payloads, names, references and installation');

const { files: generated, data } = generate();
const payload = Object.keys(generated).filter((f) => f.startsWith('plugins/egatari/')).sort();
assert.deepEqual(walk('plugins/egatari').sort(), payload, 'light contains only its manifest and generated make');
for (const f of [...payload, 'skills/studio/SKILL.md']) assert.deepEqual(fs.readFileSync(path.join(ROOT, f)), Buffer.from(generated[f]), f);
const make = read(`${MAKE_SKILL_DIR}/SKILL.md`), studio = read('skills/studio/SKILL.md');
assert.ok(make.includes(data.version));
assert.ok(make.includes('新しいパーツがあります'));
assert.doesNotMatch(make, /ffmpeg|動画|\bvideo\b/i);
// Every make file is safe to read in a chat with no local environment.
const makeForbidden = ['<repo>', 'npm', 'node ', 'npx', 'tools/', 'kit/', '/' + 'Users/', '100.' + '64', '8882', 'brew', 'LaunchAgent', 'gen' + 'do'];   // split so the self-contained scan does not flag this list
function checkMake(text, file) {
  text = text.replaceAll(`npx egatari@${cliRange(JSON.parse(read('package.json')).version)} skills update`, '');   // the one command a make skill may name: the update for tools without a plugin update command (#172)
  for (const token of makeForbidden) assert.ok(!text.includes(token), `${file}: forbidden ${token}`);
}
for (const f of walk(MAKE_SKILL_DIR)) checkMake(read(f), f);
for (const token of makeForbidden) assert.throws(() => checkMake(token, 'fixture'), /forbidden/);
assert.doesNotMatch(make, /CLI：|コマンドを動かせるときだけ読む/);
assert.ok(!fs.existsSync(path.join(ROOT, MAKE_SKILL_DIR, 'references/audio-local.md')));
const versionLine = (text) => text.match(/^\*\*指示のバージョン：[a-f0-9]{8}\*\*$/m)?.[0];
assert.ok(versionLine(make));
assert.equal(versionLine(studio), versionLine(make));
assert.ok(studio.includes('egatari:make'));
// Updating the generated version must preserve every byte of hand-written Studio text.
const modifiedStudio = studio.replace('教材をローカルで確かめて組む', '手書きの見出しを保つ');
assert.equal(studioVersion(modifiedStudio, '1234abcd'), modifiedStudio.replace(versionLine(studio), '**指示のバージョン：1234abcd**'));
assert.throws(() => studioVersion('no marker', data.version), /exactly one/);
// スキルの版（v0.6.10）：make（ja・en）と studio の版の行の下に、package.json の版。前の形（指示の版の行だけ）の印にも足す
const skillLine = (text) => text.match(/^\*\*(?:スキルのバージョン|Skill version)：?:? ?([^*\n]+)\*\*$/m)?.[1];
for (const [f, t] of [['make', make], ['make en', read(`${MAKE_SKILL_DIR}/SKILL.en.md`)], ['studio', studio]]) assert.equal(skillLine(t), pkgVersion, `${f}: skill version line`);
assert.equal(studioVersion('<!-- generated: instruction-version -->\n**指示の版：00000000**\n<!-- /generated: instruction-version -->', '1234abcd', '9.8.7'), '<!-- generated: instruction-version -->\n**指示のバージョン：1234abcd**\n**スキルのバージョン：9.8.7**\n<!-- /generated: instruction-version -->');
// 前の名前（指示の版・スキルの版）の印も読み、今の名前で書き直す（backlog #205）
assert.equal(studioVersion('<!-- generated: instruction-version -->\n**指示の版：00000000**\n**スキルの版：0.6.11**\n<!-- /generated: instruction-version -->', '1234abcd', '9.8.7'), '<!-- generated: instruction-version -->\n**指示のバージョン：1234abcd**\n**スキルのバージョン：9.8.7**\n<!-- /generated: instruction-version -->');
assert.equal(studioVersion('<!-- generated: instruction-version -->\n**指示のバージョン：00000000**\n**スキルのバージョン：0.6.12**\n<!-- /generated: instruction-version -->', '1234abcd', '9.8.7'), '<!-- generated: instruction-version -->\n**指示のバージョン：1234abcd**\n**スキルのバージョン：9.8.7**\n<!-- /generated: instruction-version -->');
// 自動更新を入れる手順と、古いバージョンの知らせ（v0.6.10）：スキルの指示と品質チェックはバージョンごとに変わるので、入れる手順のすぐ後に置く
const AUTO = '`/plugin` → Marketplaces → egatari → Enable auto-update';
const codexUpdate = `npx egatari@${cliRange(pkgVersion)} skills update`;
const notice = (hint) => `「Egatari のスキルが古いバージョン（<バージョン>）です。${hint}」`;
for (const [f, t] of [['make', make], ['studio', studio]]) {
  assert.ok(t.includes(AUTO) && t.includes(`Codex では Studio のリリースのたびに \`${codexUpdate}\``) && t.includes('スキルの指示と品質チェックは Studio のバージョンごとに変わる'), `${f}: auto-update step`);
  assert.ok(t.includes(notice('/plugin で更新できます（Marketplaces → egatari → Enable auto-update で自動に）。')), `${f}: notice (Claude Code)`);
  assert.ok(t.includes(notice(`\`${codexUpdate}\` で更新できます。`)), `${f}: notice (Codex)`);
  assert.ok(/1 回の会話で 1 回だけ/.test(t) && /作業は止めずに続ける/.test(t), `${f}: once, never blocks`);
}
assert.ok(make.includes(notice('Studio の『AI のスキルをダウンロード』で追加し直せます。')), 'make: notice (chat)');
assert.ok(make.includes('"generator":{"name":"egatari-studio","version":"…"}') && make.includes('`out/deck.html` の `deck-meta` の `"version"`'), 'make: the file signals');
assert.ok(studio.includes('`ok   skills   指示のバージョン …（Studio X.Y.Z）`') && studio.includes('`指示の版 …`'), 'studio: compares with the doctor line, new and old wording');
const makeEn = read(`${MAKE_SKILL_DIR}/SKILL.en.md`);
assert.ok(makeEn.includes('Marketplaces → egatari → Enable auto-update') && makeEn.includes('“The Egatari skill is an old version (<version>). You can update it with /plugin') && makeEn.includes('change with each Studio release'), 'make en: auto-update step and notice');
for (const f of ['README.md', 'README.ja.md', 'docs/with-claude.md', 'docs/with-claude.ja.md']) {
  const t = read(f);
  const at = t.indexOf('/plugin install egatari-studio@egatari\n```\n\n');
  assert.ok(at > 0 && t.slice(at, at + 400).includes(AUTO), `${f}: auto-update right after the install commands`);
  assert.ok(/instructions and quality checks change with each Studio release|スキルの指示と品質チェックは Studio のバージョンごとに変わる/.test(t), `${f}: why`);
}
for (const f of ['README.md', 'README.ja.md']) {
  const t = read(f);
  const at = t.indexOf('codex plugin add egatari-studio@egatari\n```\n\n');
  assert.ok(at > 0 && t.slice(at, at + 300).includes(codexUpdate), `${f}: Codex update right after the install commands`);
}
// 旧名（motion-slides・motion-slides-video・motion-components）は v0.6.6 でどのスキルの説明にも本文にも残さない
for (const old of ['motion-slides', 'motion-slides-video', 'motion-components']) {
  const owners = [MAKE_SKILL_DIR, 'skills/studio'].filter((dir) => walk(dir).some((f) => new RegExp(`(^|[^a-zA-Z0-9-])${old}($|[^a-zA-Z0-9-])`).test(read(f))));
  assert.deepEqual(owners, [], `${old}: no skill mentions the old name`);
}
// Relative Markdown links must resolve inside the corresponding plugin bundle.
function checkLinks(files, bundleRoot) {
  for (const file of files.filter((f) => f.endsWith('.md'))) {
    const text = read(file).replace(/^(`{3,}|~{3,})[^\n]*\n[\s\S]*?^\1[ \t]*$/gm, '');
    for (const [, href] of text.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#)/i.test(href)) continue;
      const target = path.resolve(ROOT, path.dirname(file), decodeURIComponent(href.split('#')[0]));
      const base = path.resolve(ROOT, bundleRoot);
      assert.ok(target.startsWith(base + path.sep), `${file}: link escapes bundle: ${href}`);
      assert.ok(fs.existsSync(target) && fs.statSync(target).isFile(), `${file}: missing linked file ${href}`);
    }
  }
}
checkLinks(walk(MAKE_SKILL_DIR), 'plugins/egatari');
checkLinks(walk('skills/studio'), '.');
// studio はコマンドをすべて npm の包み egatari（版を Studio の minor に固定した npx）で動かし、リポジトリの clone・npm ci・中のパスを前提にしない（#157）
// 範囲は X.Y.x。ただし X.Y.0 の候補の間は ~X.Y.0-0（npm の X.Y.x はプレリリースを含まず、合う版がない。^ は cmd.exe が食べる）
const cliPin = cliRange(JSON.parse(read('package.json')).version);
const cli = `npx egatari@${cliPin}`;
for (const [v, r] of [['0.7.0-rc.1', '~0.7.0-0'], ['0.7.0-rc.2', '~0.7.0-0'], ['0.7.0', '0.7.x'], ['0.7.1-rc.1', '0.7.x'], ['0.7.3', '0.7.x'], ['1.0.0-beta.1', '~1.0.0-0']]) assert.equal(cliRange(v), r, `cliRange(${v})`);
assert.equal(repinCli('`npx egatari@0.6.x doctor` and npx --yes egatari@~0.7.0-0 build; npx egatari build; egatari@0.6.x', '0.7.x'), '`npx egatari@0.7.x doctor` and npx --yes egatari@0.7.x build; npx egatari build; egatari@0.6.x', 'repinCli changes only the range after npx egatari@');
for (const sub of ['doctor', 'new', 'check', 'ids', 'sheet', 'dev', 'comment-shots', 'build', 'build <deck> --portable', 'build <deck> --play-only']) assert.ok(studio.includes(`${cli} ${sub}`), `studio: ${cli} ${sub}`);
// 固定する版を文でも書くと、版を上げたときに文だけ古くなる（repinCli が書き換えるのは npx egatari@… だけ）
for (const f of walk('skills/studio')) assert.doesNotMatch(read(f), /\d+\.\d+ ?系/, `${f}: name no version line in prose`);
assert.ok(read('skills/studio/references/video.md').includes(`${cli} video `));
assert.ok(read('skills/studio/references/audio-local.md').includes(`${cli} tts `));
for (const tool of ['CLI：パーツ', 'CLI：id', 'tier', 'set', 'standard', 'specialized', 'extra']) assert.ok(studio.includes(tool), tool);
assert.ok(studio.includes('この SKILL.md のあるフォルダから 2 つ上'));
export function studioCommandHits(text) {
  const hits = [];
  if (text.includes('<repo>')) hits.push('<repo>');
  for (const re of [/\bnpm (?:ci|run|install)\b(?!` も要らない|` は要りません)/, /\bnode\s+\S*(?:tools|kit|server|render)\//, /\buv run --project tts\b/, /\btts\/synth\.py\b/]) if (re.test(text)) hits.push(String(re));
  for (const m of text.matchAll(/\bnpx\s+(?:--\S+\s+)*egatari\b(@[^\s`]+)?/g)) if (m[1] !== `@${cliPin}`) hits.push(`unpinned ${m[0]}`);
  return hits;
}
for (const f of walk('skills/studio')) assert.deepEqual(studioCommandHits(read(f)), [], `${f}: commands go through ${cli}`);
for (const bad of ['node <repo>/kit/build.mjs x', 'npm ci', 'npm run sheet -- x', 'uv run --project tts python tts/synth.py x', 'npx egatari build x', 'npx egatari@0.5.x build x']) assert.ok(studioCommandHits(bad).length, bad);
for (const f of ['README.md', 'README.ja.md', 'docs/with-claude.md', 'docs/with-claude.ja.md']) assert.ok(read(f).includes(`${cli} doctor`), `${f}: ${cli} doctor`);
for (const ref of ['audio-local', 'video', 'parts', 'feedback']) assert.ok(studio.includes(`(references/${ref}.md)`));
assert.ok(make.includes('egatari-studio') && make.includes('https://studio.egatari.org/') && make.includes('Safari'));
for (const tag of Object.keys(data.ja.components)) assert.ok(Object.entries(generated).some(([f, t]) => f.startsWith(`${MAKE_SKILL_DIR}/references/parts/`) && t.includes(`### \`<${tag}>\``)), tag);
// 束（セット）ごとの参照ファイル：標準・材料の束（manifest の set）・特殊。特殊は README への道だけで、本文や props を複製しない（backlog #125）
const refFiles = Object.keys(generated).filter((f) => f.startsWith(`${MAKE_SKILL_DIR}/references/parts/`) && !f.includes('/en/')).map((f) => path.basename(f)).sort();
// local（ローカル（CLI）向け、#213。m-trace）は、そのパーツがあるときだけ
const hasLocal = !!generated[`${MAKE_SKILL_DIR}/references/parts/local.md`];
assert.deepEqual(refFiles, ['standard', ...data.sets, 'extra', ...(hasLocal ? ['local'] : [])].map((x) => x + '.md').sort());
if (hasLocal) assert.ok(!/\btools\//.test(generated[`${MAKE_SKILL_DIR}/references/parts/local.md`]), 'local.md: no repository paths (tools/…)');
const extraRef = generated[`${MAKE_SKILL_DIR}/references/parts/extra.md`];
assert.ok(data.extra.includes('m-codetree') && data.extra.includes('m-collect'));
for (const t of data.extra) assert.ok(extraRef.includes(`${t.replace(/^m-/, '')}/README.md`) && !data.ja.components[t], t);
// 特殊のパーツにも、何のパーツかの 1 行がある（名前だけでは選べない）
for (const [f, t] of Object.entries(generated)) if (/references\/parts\/(en\/)?extra\.md$/.test(f)) assert.ok(!/\n\n\[README\]/.test(t), `${f}: every extra part has a one-line description`);
assert.ok(generated[`${MAKE_SKILL_DIR}/references/parts/standard.md`].includes('### `<m-timeline>`'), 'the skill describes every standard part (no free-plan brevity)');
assert.ok(Buffer.byteLength(generated[`${MAKE_SKILL_DIR}/references/parts/standard.md`]) > 45 * 1024, 'skill references have no paste-in cap');
// 材料を替える：m-bars を特殊に、m-flow を新しい束 custom に
const moved = (D) => ({ ...D, components: Object.fromEntries(Object.entries(D.components).filter(([t]) => t !== 'm-bars').map(([t, c]) => [t, t === 'm-flow' ? { ...c, set: 'custom' } : c])) });
const sample = skillFiles({ ...data, sets: [...data.sets, 'custom'], extra: [...data.extra, 'm-bars'], ja: moved(data.ja), en: moved(data.en) });
const extra = sample[`${MAKE_SKILL_DIR}/references/parts/extra.md`];
assert.ok(extra.includes('bars/README.md'));
assert.ok(!extra.includes(data.ja.components['m-bars'].entry));
assert.ok(!sample[`${MAKE_SKILL_DIR}/references/parts/standard.md`].includes('### `<m-bars>`'));
assert.ok(sample[`${MAKE_SKILL_DIR}/references/parts/custom.md`].includes('### `<m-flow>`'));
for (const language of ['ja', 'en']) {
  const text = generated[`${MAKE_SKILL_DIR}/${language === 'ja' ? 'SKILL.md' : 'SKILL.en.md'}`];
  assert.ok(text.indexOf(language === 'ja' ? '## 書き終えたら' : '## When you finish') < text.indexOf(language === 'ja' ? '# AI への指示' : '# Instructions for the AI'));
  for (const label of ['フォルダで作業する…', 'Work in a folder…', '新規作成…', 'New…']) {
    assert.ok(read('app/i18n.js').includes(`'${label}'`), label);
    assert.ok(text.includes(label), `${language}: ${label}`);
  }
  const description = text.match(/^description: (.+)$/m)[1];
  assert.ok([...description].length <= 1024);
  assert.ok(text.includes(language === 'ja' ? '対話型 AI では Studio の『AI のスキルをダウンロード』で追加し直す' : 'In an AI chatbot, add it again with "Download the AI skill" in Studio'));
  const book = read(`docs/llm-book${language === 'ja' ? '.ja' : ''}.md`).replace(/^<!-- i18n:.*-->\n/, '').trim();
  assert.ok(text.includes(book), `${language}: book comes from docs`);
}
console.log('ok generated payloads, writing/local split, versions, links and all part sets');

// Read ZIP metadata independently of the writer, including CRC and central directory offsets.
function readSkillZip(zip) {
  const eocd = zip.length - 22;
  assert.equal(zip.readUInt32LE(eocd), 0x06054b50);
  assert.equal(zip.readUInt16LE(eocd + 8), zip.readUInt16LE(eocd + 10));
  assert.equal(zip.readUInt16LE(eocd + 20), 0);
  let pos = zip.readUInt32LE(eocd + 16), localEnd = 0;
  assert.equal(pos + zip.readUInt32LE(eocd + 12), eocd);
  const contents = new Map();
  for (let i = 0; i < zip.readUInt16LE(eocd + 10); i++) {
    assert.equal(zip.readUInt32LE(pos), 0x02014b50);
    assert.equal(zip.readUInt16LE(pos + 8), 0x800);
    assert.equal(zip.readUInt16LE(pos + 10), 0); // stored
    const size = zip.readUInt32LE(pos + 24), len = zip.readUInt16LE(pos + 28);
    assert.equal(zip.readUInt32LE(pos + 20), size);
    const name = zip.subarray(pos + 46, pos + 46 + len).toString();
    const offset = zip.readUInt32LE(pos + 42);
    assert.equal(offset, localEnd);
    assert.equal(zip.readUInt32LE(offset), 0x04034b50);
    assert.deepEqual(zip.subarray(offset + 4, offset + 30), zip.subarray(pos + 6, pos + 32));
    assert.equal(zip.subarray(offset + 30, offset + 30 + len).toString(), name);
    const start = offset + 30 + len + zip.readUInt16LE(offset + 28);
    const bytes = zip.subarray(start, start + size);
    let crc = 0xffffffff;
    for (const byte of bytes) {
      crc ^= byte;
      for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
    assert.equal((crc ^ 0xffffffff) >>> 0, zip.readUInt32LE(pos + 16), name);
    assert.ok(!contents.has(name), name);
    contents.set(name, bytes);
    localEnd = start + size;
    pos += 46 + len + zip.readUInt16LE(pos + 30) + zip.readUInt16LE(pos + 32);
  }
  assert.equal(pos, eocd);
  assert.equal(localEnd, zip.readUInt32LE(eocd + 16));
  return contents;
}
function checkZip(zip, generated) {
  const contents = readSkillZip(zip);
  const expected = Object.entries(generated).filter(([f]) => f.startsWith(MAKE_SKILL_DIR + '/')).map(([f, text]) => ['make/' + f.slice(MAKE_SKILL_DIR.length + 1), Buffer.from(text)]);
  assert.deepEqual([...contents.keys()].sort(), expected.map(([f]) => f).sort());
  for (const [f, bytes] of expected) { assert.deepEqual(contents.get(f), bytes, f); checkMake(contents.get(f).toString(), f); }
  return contents;
}
const zipDir = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-skill-zip-'));
try {
  const site = path.join(zipDir, 'site');
  const built = spawnSync(process.execPath, [path.join(ROOT, 'tools/build-app.mjs'), '--out', site, '--no-examples'], { encoding: 'utf8' });
  assert.equal(built.status, 0, built.stdout + built.stderr);
  const version = JSON.parse(read('package.json')).version;
  const offline = fs.readFileSync(path.join(site, 'editor.html'), 'utf8');
  for (const lang of ['ja', 'en']) {
    const command = () => spawnSync(process.execPath, [path.join(ROOT, 'tools/make-llm-guide.mjs'), '--zip', zipDir, '--lang', lang], { encoding: 'utf8' });
    const r = command();
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const file = path.join(zipDir, 'egatari-make-skill.zip'), zip = fs.readFileSync(file);
    const contents = checkZip(zip, generate({ skillLang: lang }).files);
    assert.deepEqual(contents.get('make/SKILL.md'), Buffer.from(generated[`${MAKE_SKILL_DIR}/${lang === 'ja' ? 'SKILL.md' : 'SKILL.en.md'}`]));
    assert.equal(command().status, 0);
    assert.deepEqual(fs.readFileSync(file), zip, `${lang}: ZIP generation is deterministic`);
    assert.deepEqual(fs.readFileSync(path.join(site, `egatari-make-${version}-${lang}.zip`)), zip, `${lang}: build-app ZIP equals generator output`);
    assert.ok(offline.includes(zip.toString('base64')), `${lang}: offline editor embeds the exact ZIP`);
    assert.ok(!fs.readFileSync(path.join(site, 'app.js'), 'utf8').includes(zip.toString('base64')), `${lang}: hosted editor uses site files`);
  }
} finally { fs.rmSync(zipDir, { recursive: true, force: true }); }
console.log('ok upload, hosted and offline ZIPs contain the exact generated make bytes in both languages');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'egatari-video-'));
try {
  const absent = spawnSync(process.execPath, [path.join(ROOT, 'tools/video.mjs'), tmp], { encoding: 'utf8', env: { ...process.env, PATH: tmp } });
  assert.equal(absent.status, 1);
  assert.match(absent.stderr, /ffmpeg is required.*Colab/);
  assert.deepEqual(fs.readdirSync(tmp), [], 'missing ffmpeg stops before building or rendering');
  // egatari video <作業フォルダ> は tools/video.mjs に行く（ffmpeg がなければ組む前に止まる）
  const viaCli = spawnSync(process.execPath, [path.join(ROOT, 'bin/egatari.mjs'), 'video', tmp], { encoding: 'utf8', env: { ...process.env, PATH: tmp } });
  assert.equal(viaCli.status, 1, viaCli.stdout + viaCli.stderr);
  assert.match(viaCli.stderr, /ffmpeg is required.*Colab/);
  assert.deepEqual(fs.readdirSync(tmp), [], 'egatari video <folder> stops before building or rendering');
  const folder = videoPlan(tmp);
  assert.equal(folder.commands[0][0], 'kit/build.mjs');
  assert.equal(folder.commands[1][0], 'render/render.mjs');
  const file = path.join(tmp, '音声のある教材.play.ega.html');
  fs.writeFileSync(file, '');
  assert.deepEqual(videoPlan(file).commands, [['render/render.mjs', file, '--out', file.slice(0, -9) + '.video', '--full']]);
  assert.throws(() => videoPlan(import.meta.filename), /working folder/);
  // --music（背景の音楽）は render に渡す
  assert.deepEqual(videoPlan(file, { music: 'bgm.mp3' }).commands, [['render/render.mjs', file, '--out', file.slice(0, -9) + '.video', '--full', '--music', path.resolve('bgm.mp3')]]);
  assert.deepEqual(videoPlan(tmp, { music: 'bgm.mp3' }).commands[1].slice(-2), ['--music', path.resolve('bgm.mp3')]);
  assert.ok([...folder.commands, ...videoPlan(file).commands].every((args) => !args.some((s) => /synth|tts/.test(s))));
} finally { fs.rmSync(tmp, { recursive: true, force: true }); }
console.log('ok video entry point uses existing audio only');
