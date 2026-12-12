// CHANGELOG の断片（changes/<短い名前>.md）を検める・見る・版にまとめる（CONTRIBUTING.md「Changelog」・RELEASING.md）
//   node tools/changelog.mjs --check [--base <ref>]     断片の書き方を確かめる（間違いがあれば終了コード 1。npm test と CI）。
//                                                     --base があれば、そこからコードが変わったのに断片が増えていないとき知らせる（知らせだけ。終了コード 0）
//   node tools/changelog.mjs --preview [X.Y.Z]         まとめた節を出すだけ（何も書かない）
//   node tools/changelog.mjs --release X.Y.Z [--date YYYY-MM-DD]
//                                                     断片を CHANGELOG.md の「## [X.Y.Z] - 日付」にまとめ、比べるリンクを直し、
//                                                     package.json と package-lock.json の版を X.Y.Z にし、断片を消す
//   どれも [--root <dir>]（既定はリポジトリ。試験用）
// 断片の形：見出しの行「### <節>」（節は SECTIONS のどれか）と、その下の「- 」で始まる 1〜2 行の項目。1 つの断片に節がいくつあってもよい。
// 項目の続きの行は空白で始める。空行はかまわない。それ以外の行は間違い
// 公開の変更履歴なので、非公開の作業の列の番号（handoff #NNN・backlog #NNN）は書かない（v0.7.0 から。handoff #176 の 3）。参照は形式の仕様の節（format §…）で
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { cliRange, repinCli, CLI_PIN_FILES, CLI_PIN_DIRS } from '../kit/core/cli-pin.mjs';

const SECTIONS = ['Migration', 'Added', 'Changed (API)', 'Changed', 'Removed', 'Fixed', 'Security'];
// コードが変わったと見なす場所（--check --base）。文書・試験・CI だけの変更には断片は要らない
const CODE = /^(app|kit|vendor\/components|vendor\/themes|server|render|tts|themes|lab|skills)\/|^(package|components\.lock|themes\.lock)\.json$/;
const FRAG = /^[a-z0-9][a-z0-9._-]*\.md$/;

const args = process.argv.slice(2);
const opt = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ROOT = path.resolve(opt('--root') || path.dirname(path.dirname(fileURLToPath(import.meta.url))));
const DIR = path.join(ROOT, 'changes');
const CL = path.join(ROOT, 'CHANGELOG.md');
const read = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n?/g, '\n');
const gha = !!process.env.GITHUB_ACTIONS;
const warn = (msg, file) => console.log(gha ? `::warning${file ? ` file=${file}` : ''}::${msg}` : `warning: ${msg}`);

// 断片を読む → {files: [名前], sections: Map(節 → [項目の行の塊]), errors: [文字列]}
function readFragments(dir = DIR) {
  const errors = [];
  const sections = new Map(SECTIONS.map((s) => [s, []]));
  const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => !f.startsWith('.')).sort() : [];
  for (const f of files) {
    if (!FRAG.test(f)) { errors.push(`changes/${f}: name must be <short-name>.md (lowercase letters, digits, . _ -)`); continue; }
    const lines = read(path.join(dir, f)).split('\n');
    let sec = null, cur = null, n = 0;
    lines.forEach((ln, i) => {
      const at = `changes/${f}:${i + 1}`;
      if (!ln.trim()) { cur = null; return; }
      const priv = ln.match(/\b(?:handoff|backlog)\s*#\d+/i);
      if (priv) errors.push(`${at}: "${priv[0]}" refers to the private work queue; the changelog is public, so leave it out (refer to the format spec's section instead, e.g. format §8.5)`);
      const h = ln.match(/^###\s+(.+?)\s*$/);
      if (h) {
        if (!SECTIONS.includes(h[1])) errors.push(`${at}: unknown section "${h[1]}" (use one of: ${SECTIONS.join(', ')})`);
        sec = SECTIONS.includes(h[1]) ? h[1] : null; cur = null;
        return;
      }
      if (/^- \S/.test(ln)) {
        if (!sec) { errors.push(`${at}: entry before a section header (### ${SECTIONS[0]} …)`); return; }
        cur = [ln]; sections.get(sec).push(cur); n++;
        return;
      }
      if (/^\s+\S/.test(ln) && cur) { cur.push(ln); return; }
      errors.push(`${at}: expected "### <section>", "- entry" or an indented continuation line`);
    });
    if (!n) errors.push(`changes/${f}: no entries`);
  }
  return { files, sections, errors };
}

function render(sections) {
  const out = [];
  for (const s of SECTIONS) {
    const items = sections.get(s) || [];
    if (items.length) out.push(`### ${s}\n\n${items.map((x) => x.join('\n')).join('\n')}\n`);
  }
  return out.join('\n');
}

const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
const SEMVER = /^\d+\.\d+\.\d+$/;
const RC = /^\d+\.\d+\.\d+-rc\.\d+$/;

function fail(msg) { console.error(`changelog: ${msg}`); process.exit(1); }

// CHANGELOG.md に版の節を入れる（文字列 → 文字列）
function release(text, version, date, body) {
  const lines = text.split('\n');
  const u = lines.findIndex((l) => /^## \[Unreleased\]\s*$/.test(l));
  if (u < 0) throw new Error('CHANGELOG.md has no "## [Unreleased]" heading');
  if (lines.some((l) => l.startsWith(`## [${version}]`))) throw new Error(`CHANGELOG.md already has ${version}`);
  let next = lines.findIndex((l, i) => i > u && /^## \[/.test(l));
  if (next < 0) next = lines.findIndex((l, i) => i > u && /^\[.+\]: /.test(l));
  if (next < 0) next = lines.length;
  const between = lines.slice(u + 1, next).filter((l) => l.trim() && !/^<!--.*-->$/.test(l.trim()));
  if (between.length) throw new Error('"## [Unreleased]" has entries in CHANGELOG.md: move them into changes/*.md first');
  const keep = lines.slice(u + 1, next).filter((l) => /^<!--.*-->$/.test(l.trim()));
  const head = [...lines.slice(0, u + 1), ...(keep.length ? ['', ...keep] : []), '', `## [${version}] - ${date}`, '', ...body.replace(/\n+$/, '').split('\n'), ''];
  let rest = lines.slice(next);
  const li = rest.findIndex((l) => /^\[Unreleased\]: /.test(l));
  if (li >= 0) {
    const m = rest[li].match(/^\[Unreleased\]: (.+\/compare\/)(v\d+\.\d+\.\d+)\.\.\.HEAD\s*$/);
    if (!m) throw new Error(`cannot read the [Unreleased] link: ${rest[li]}`);
    rest = [...rest.slice(0, li), `[Unreleased]: ${m[1]}v${version}...HEAD`, `[${version}]: ${m[1]}${m[2]}...v${version}`, ...rest.slice(li + 1)];
  }
  return [...head, ...rest].join('\n');
}

function setVersion(file, version) {
  if (!fs.existsSync(file)) return;
  const raw = read(file);
  const j = JSON.parse(raw);
  if (JSON.stringify(j, null, 2) + '\n' !== raw) fail(`${path.basename(file)} is not in npm's format (2-space JSON): set the version by hand`);
  j.version = version;
  if (j.packages && j.packages['']) j.packages[''].version = version;
  fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
}

// プラグインの版（Claude・Codex の更新の手がかり）を package.json の版にそろえる：各 plugin.json と 2 つの marketplace.json の項目
function setPluginVersions(version) {
  for (const f of ['.claude-plugin/plugin.json', 'plugins/egatari/.claude-plugin/plugin.json']) setVersion(path.join(ROOT, f), version);
  for (const f of ['.claude-plugin/marketplace.json', '.agents/plugins/marketplace.json']) {
    const file = path.join(ROOT, f);
    if (!fs.existsSync(file)) continue;
    const raw = read(file), j = JSON.parse(raw);
    if (JSON.stringify(j, null, 2) + '\n' !== raw) fail(`${f} is not in 2-space JSON format: set the versions by hand`);
    for (const p of j.plugins) p.version = version;
    fs.writeFileSync(file, JSON.stringify(j, null, 2) + '\n');
  }
}

// 版を変える（--release と --rc で同じ）：package.json・package-lock.json・プラグインの版（#172）。そのあと make-llm-guide.mjs を動かし直す
// （スキルの docs へのリンクは v<版> の札に固定、make の SKILL.md の更新のコマンドは CLI の小版。どちらも package.json の版から作る）
function setAllVersions(v) {
  setVersion(path.join(ROOT, 'package.json'), v);
  setVersion(path.join(ROOT, 'package-lock.json'), v);
  setPluginVersions(v);
  repinAll(cliRange(v));
  if (fs.existsSync(path.join(ROOT, 'tools', 'make-llm-guide.mjs'))) execFileSync(process.execPath, [path.join(ROOT, 'tools', 'make-llm-guide.mjs')], { stdio: 'inherit' });
}

// 手で書いた npx egatari@<範囲>（README・docs/with-claude・studio スキル）を版の範囲に合わせる。X.Y.0 の候補の間は ~X.Y.0-0、ほかは X.Y.x
function repinAll(range) {
  const walkMd = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walkMd(path.join(d, e.name)) : e.name.endsWith('.md') ? [path.join(d, e.name)] : []);
  const files = [...CLI_PIN_FILES.map((f) => path.join(ROOT, f)), ...CLI_PIN_DIRS.flatMap((d) => fs.existsSync(path.join(ROOT, d)) ? walkMd(path.join(ROOT, d)) : [])];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    const s = read(f), t = repinCli(s, range);
    if (t !== s) fs.writeFileSync(f, t);
  }
}

function changedFiles(base) {
  const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8' });
  const mb = git('merge-base', base, 'HEAD').trim();
  return git('diff', '--name-status', mb, 'HEAD').split('\n').filter(Boolean).map((l) => l.split('\t'));
}

const { files, sections, errors } = readFragments();

if (args.includes('--check')) {
  for (const e of errors) console.log(gha ? `::error::${e}` : `error: ${e}`);
  const base = opt('--base');
  if (base) {
    let ch = null;
    try { ch = changedFiles(base); } catch (e) { warn(`cannot compare with ${base}: ${String(e.message).split('\n')[0]}`); }
    if (ch) {
      const code = ch.filter(([, f]) => CODE.test(f)).map(([, f]) => f);
      const added = ch.filter(([st, f]) => st === 'A' && /^changes\/[^/]+\.md$/.test(f));
      if (code.length && !added.length) warn(`code changed since ${base} (${code.slice(0, 3).join(', ')}${code.length > 3 ? ', …' : ''}) but no changes/*.md fragment was added; add one if users or callers will notice (see CONTRIBUTING.md "Changelog")`);
      else console.log(`changelog: ${added.length} fragment(s) added since ${base}, ${code.length} code file(s) changed`);
    }
  }
  console.log(errors.length ? `changelog: ${errors.length} problem(s) in changes/` : `changelog: ${files.length} fragment(s) ok`);
  process.exit(errors.length ? 1 : 0);
}

if (args.includes('--preview')) {
  if (errors.length) fail(errors.join('\n'));
  const v = opt('--preview');
  const body = render(sections);
  console.log(`## [${v && SEMVER.test(v) ? v : 'Unreleased'}] - ${opt('--date') || today()}\n\n${body || '(no fragments in changes/)\n'}`);
  process.exit(0);
}

if (args.includes('--release')) {
  const v = opt('--release');
  if (!v || !SEMVER.test(v)) fail('usage: --release X.Y.Z (three numbers; an rc has no CHANGELOG section: --rc X.Y.Z-rc.N only sets the version)');
  const date = opt('--date') || today();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) fail('--date must be YYYY-MM-DD');
  if (errors.length) fail(errors.join('\n'));
  const body = render(sections);
  if (!body) fail('no fragments in changes/: nothing to release');
  let text;
  try { text = release(read(CL), v, date, body); } catch (e) { fail(e.message); }
  fs.writeFileSync(CL, text);
  for (const f of files) fs.rmSync(path.join(DIR, f));
  setAllVersions(v);
  console.log(`CHANGELOG.md: [${v}] - ${date} from ${files.length} fragment(s); package.json, package-lock.json and the plugin manifests and marketplaces set to ${v}; fragments removed`);
  process.exit(0);
}

// 候補：版だけを X.Y.Z-rc.N にする（npm.yml はタグ = "v" + 版を求める。プラグインの版と make-llm-guide は --release と同じ）。CHANGELOG と changes/ は触らない
if (args.includes('--rc')) {
  const v = opt('--rc');
  if (!v || !RC.test(v)) fail('usage: --rc X.Y.Z-rc.N');
  setAllVersions(v);
  console.log(`package.json, package-lock.json and the plugin manifests and marketplaces set to ${v}; CHANGELOG.md and changes/ untouched`);
  process.exit(0);
}

console.error('usage: node tools/changelog.mjs --check [--base <ref>] | --preview [X.Y.Z] | --release X.Y.Z [--date YYYY-MM-DD] | --rc X.Y.Z-rc.N  [--root <dir>]');
process.exit(1);
