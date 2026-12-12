<!-- i18n: pair=CONTRIBUTING.ja.md sha256=24206eb3b25367bc -->
# Contributing

English | [日本語](CONTRIBUTING.ja.md)

Feedback and new components are both welcome. Small reports help as much as pull requests.

## Feedback

- **From a playing file**: press `?` and click **Send feedback** at the bottom (also in the presenter view's key row). It opens the [feedback form](https://github.com/egatari/egatari-studio/issues/new?template=feedback.yml) with only the version, browser, OS, file language and mode filled in. Nothing from your slides is sent; add a snippet yourself only if it is public
- **From Claude Code**: say "send feedback" / 「感想を送って」. The `egatari:make` skill summarizes the problems from the session into a draft issue, shows it to you, and creates it only after you confirm. It leaves out slide text, voices and local paths
- **Questions** go to [Discussions → Q&A](https://github.com/egatari/egatari-studio/discussions/categories/q-a); files and videos you made to [Show and tell](https://github.com/egatari/egatari-studio/discussions/categories/show-and-tell)
- **Security issues**: see [SECURITY.md](SECURITY.md), not a public issue

## Components

Components live in their own repository, **[egatari/components](https://github.com/egatari/components)**. Studio carries copies of its releases in `vendor/components/sha256/<hash>/` (do not edit them) and pins the default version of each component in `components.lock.json`. Each component’s `content` table maps every imported version to a folder hash. The hash covers sorted relative file paths and the SHA-256 of each file’s exact bytes (including README, demo and license files); part identity hashes still cover `index.js` only. All readers use `resolveComponent` in `kit/core/components-lock.mjs`.

- Check [vendor/components/CATALOG.md](vendor/components/CATALOG.md). Often a new attribute on an existing component is enough
- Most figures need no component: inline SVG with `data-step`, marks and morphs (Studio's motion primitives, [contract](docs/contract.md)). If one working folder needs more, write a part of that working folder only in `<deck>/components/<name>/index.js`; the build looks in the working folder first. The `egatari-studio:studio` skill walks through this
- To put a component in the library, open a [proposal in egatari/components](https://github.com/egatari/components/issues/new?template=proposal.yml) (example, used in, data shape, final state, why inline SVG is not enough, rights, what must be readable when static, other uses). The maintainer decides the name there; code, tests and releases follow that repository's [CONTRIBUTING.md](https://github.com/egatari/components/blob/main/CONTRIBUTING.md)
- Migrating an older checkout layout: `node tools/components-update.mjs --deduplicate` rewrites the copies and adds the content table without network access. It preserves all versions, including withdrawn versions, and can be run again. The table stays in the lock so vendor verification and the editor bundle use the same version metadata.
- Bringing a release into Studio (maintainers): `npm run components:update -- vX.Y.Z` (downloads the release tarball and `manifest.json`, checks every SHA-256, writes `vendor/components/sha256/<hash>/` and the lock; old versions are kept so that files built with them still rebuild; the manifest's `yanked` (withdrawn versions and their replacement) goes into `components.lock.json`: a release may not yank its own version or the default of a component), then `npm run gen`, `npm test`, and a `changes/<name>.md` fragment. `npm run components:check` (in `npm test` and CI) checks the copies against the lock without network
- Studio's own tests of components are integration tests: `tools/test-components.mjs` builds every vendored demo, runs the quality check and checks rendering and determinism; `tools/test-shape.mjs` feeds each component wrong-shaped data

## Running the tests

```bash
npm install
npm test                 # all tests (needs Chrome, or Playwright's Chromium)
npm test -- --jobs 1     # one step at a time, in the order of the step table
npm test -- --platform   # only the platform-sensitive steps (what CI runs on macOS for a branch)
node tools/test-all.mjs --only test-components,test-tools
```

`npm test` runs several steps at once: `--jobs N` (default: the number of CPUs minus 1, at most 6) starts the longest steps first and prints each step's output when it finishes. `--jobs 1` runs them one after another as before. Timing-sensitive tests (audio, recording, autoplay, part clocks, those that wait for the control bar or a notice to hide on a timer, and time budgets such as test-security's "refused quickly") carry the line `// test-all: serial` near the top: they run last, one at a time, with nothing else running. Add it to a new test that asserts on wall-clock or CPU time, or move such checks into a small serial step of their own (as test-app-audio holds test-app's audio checks). A browser test that starts child processes which each launch a browser (`kit/check.mjs`, `kit/abcjs-node.mjs`, `tools/sheet.mjs`) calls `await shareBrowser()` from `kit/browser.mjs` first: one browser is started for the whole test and every `launch()` without options connects to it. Otherwise prefer waiting for a condition (with a generous timeout only against hangs) over fixed sleeps: steps run slower when they share the CPU. Write a wait's timeout as `scaled(ms)` from `tools/wait-scale.mjs`: `TEST_TIMEOUT_SCALE` (3 on CI's macOS) multiplies it, and `kit/browser.mjs` scales Playwright's 30 s default the same way. A check that asserts on time (an answer within N ms) is not scaled; make it deterministic where it can be (count what happened instead of timing it). A test must not write to a fixed place that another step uses (use the folder it is given, or `fs.mkdtempSync`); steps that do share files are ordered in `tools/test-all.mjs` (`after`, `lock`).

CI runs `npm test -- --jobs 3` on Node 22 and 24 (Linux) and on Windows for every push and pull request, and `node tools/clean-env.mjs` (an empty `HOME`, no TTS server) on all three OSes. On macOS (3 vCPUs and 7 GB; memory-heavy steps never overlap on machines with under 12 GiB) it runs `npm test -- --jobs 2` for a push to `main`, a `v*` tag and a dispatch with `full=true`, and `npm test -- --jobs 2 --platform` otherwise (builds, checks, unit tests and the tests marked `// test-all: platform`: paths, fonts, WebKit, the npm package). Mark a new test `// test-all: platform` near the top when what it checks depends on the OS. Every macOS run except a `v*` tag push adds `--skip-os-independent`, which leaves out the tests marked `// test-all: os-independent` (heavy tests that look only at file contents and generated output, such as `test-pack-catalogue`); Linux and Windows run them every time. Do not add that mark to a test that launches a browser to check what it shows, or that depends on paths, file names, line endings, permissions, processes, fonts, audio or video. `node tools/test-all.mjs --list` prints every step and its arguments (with `--platform`, only that set).

Unit tests are found, not listed: a `tools/test-*.mjs` with the line `// test-all: unit` near the top runs with no arguments (it must not need a browser). Tests that need arguments, a built deck or a fixed place in the order are steps written out in `tools/test-all.mjs`. A test that another test imports says `// test-all: part of <step>`. `npm test` fails before running anything if a `tools/test-*.mjs` is none of these, so a new test is not forgotten.

### Interface shapes

`tools/test-api-shapes.mjs` (in `npm test`) compares the structure (keys and types, not text) of the interfaces other code and tools rely on with the snapshot `tools/fixtures/api-shapes.json`: the output of `kit/check.mjs --json`, the parameters and result of `buildFixRequest` (`kit/core/llm-fix.mjs`), of `buildPack` (`kit/core/llm-pack.mjs`) and the `assemble` it calls, and the results of `extractBlocks`, `mergeSlides` and `mergeNarration` (`kit/core/llm-import.mjs`). To change one of them on purpose, run `node tools/test-api-shapes.mjs --update` (it widens the snapshot; narrow it by hand), and add a fragment under `### Changed (API)`.

## Generated files

These files are generated and committed (GitHub Pages, the editor and users read them as they are). Do not edit them by hand; change their sources and run `npm run gen`:

| File | Generator | Sources |
|---|---|---|
| `vendor/components/CATALOG.md` | `tools/catalog.mjs` | the frontmatter of the default versions' `README.md` in `vendor/components/` |
| `docs/authoring-with-llms(.ja).md`, `docs/llm-parts/*.md`, `kit/core/llm-pack-data.mjs` | `tools/make-llm-guide.mjs` | `tools/llm-guide/`, `docs/contract*.md`, the component READMEs and `index.js` |
| `kit/core/katex-ranges.mjs` | `tools/katex-ranges.mjs` | the KaTeX fonts in `node_modules` (after a KaTeX update) |
| `app/part-thumbs.js` | `tools/part-thumbs.mjs` (`npm run thumbs`, needs a browser; not part of `npm run gen`) | the `demo.html` of each part in New…'s parts list (after a parts library update) |

`npm run gen:check` runs each generator with `--check` (fails when a file differs from what its sources give) and checks the changelog fragments; `npm test` runs the same checks, and CI runs them in a separate quick job. The i18n stamps are not generated: they record that a person compared both languages (see [Translations](#translations-english-and-japanese)).

## Changelog

Each change that users or callers will notice adds a fragment instead of editing `CHANGELOG.md`: a file `changes/<short-name>.md` (lowercase letters, digits, `.`, `_`, `-`) with a section header line and short entries (1–2 lines each; continuation lines are indented):

```markdown
### Fixed

- Editor app: **Export single file** keeps the attachments of the opened file
```

The changelog is public: do not name issues of the maintainers' private work queue (`handoff #NNN`, `backlog #NNN`); refer to the format spec's section (`format §8.5`) instead. `--check` refuses them.

The sections are `Migration` (steps a user must take to keep working; it comes first), `Added`, `Changed (API)` (a change to the shapes in [Interface shapes](#interface-shapes) or another interface callers use), `Changed`, `Removed`, `Fixed` and `Security`; one fragment may have several. Entries are in English, like the rest of `CHANGELOG.md`. `## [Unreleased]` in `CHANGELOG.md` stays empty. At a release, `node tools/changelog.mjs --release X.Y.Z` puts the fragments (in that section order, by file name within a section) under `## [X.Y.Z] - <date>`, updates the compare links, sets the version in `package.json` and `package-lock.json` and deletes the fragments; `--preview` prints the section without writing anything, and `--check` (in `npm test`) checks the fragments. In CI, a pull request that changes code (`app/`, `kit/`, `vendor/components/`, `components.lock.json`, `server/`, `render/`, `tts/`, `themes/`, `lab/`, `skills/`, `package.json`) without adding a fragment gets a warning; it does not fail. Releasing is described in [RELEASING.md](RELEASING.md).

## Coding rules

[docs/contract.md](docs/contract.md) (Japanese: [docs/contract.ja.md](docs/contract.ja.md)) is the source of truth; change it first (both languages) when you change the runtime, components, narration or timeline. In short:

- the screen is determined by `DECK.seek(i, k, t)` alone (video export depends on it)
- no hard-coded colors; institution-specific things (colors, logos) live only in `themes/<name>/`
- `kit/` and `server/` never import `tts/` or `render/`; slides work without audio
- figure text is 24px or larger, labels go next to the lines rather than in a legend
- no personal paths or addresses in the repository; configure through environment variables (`tools/test-selfcontained.mjs` checks this, the skill names in `skills/`, the paths documents name and the `kit/`/`server/` imports)

## Translations (English and Japanese)

Documents come in pairs: `X.md` (English, the source) and `X.ja.md` (Japanese), for example `README.md` / `README.ja.md` and `docs/*.md`. The first line of each file is an invisible comment recording a hash of its counterpart at the last sync:

```html
<!-- i18n: pair=README.ja.md sha256=0123456789abcdef -->
```

`npm run i18n -- --check` (also run by `npm test` and CI) warns when a file is older than its counterpart, that is, when the counterpart changed after the recorded hash, or when the comment is missing. It only warns and does not fail the build; `--strict` makes it exit 1. The hash ignores this comment line, line endings (CRLF / LF) and trailing whitespace.

When you change one side:

1. Edit `X.md` (or `X.ja.md`) as usual. Changing only one language is fine; the check will remind whoever updates the other
2. Bring the other file up to date, section by section
3. After checking that both say the same thing, record it: `npm run i18n -- --stamp X.ja.md` (either file of the pair works; both first lines are rewritten). Do not stamp a pair you have not compared
4. Commit both files

`npm run i18n -- --stamp-all` stamps every pair at once; use it only when setting up a new set of documents that you know are in sync.

### Words on screen (termbase)

User-facing words follow the termbase `docs/terms.json` (the table is `docs/terms.md`; wording rules in its `principles`). `npm run lint:terms` (also run by `npm test` and CI) fails when a word the termbase avoids appears in UI strings (`app/`, the player UI in `kit/`, `server/editor-ui.js`, `server/hints.js`), in `README(.ja).md`, `docs/*.md` or in `skills/*/SKILL.md`. It prints the file, line, the word, the term id and the replacement. When a use is legitimate in another sense, add an entry with a reason to `docs/terms-allow.json` instead of forcing the replacement. It also fails when a Japanese UI string has a term whose English partner string lacks that term (a legitimate difference gets an allow entry with `"pairs": true`). Code, ids, file formats, CLI flags, comments and the instructions for the AI are not checked.

## License

By contributing you agree that your contribution is released under the [MIT License](LICENSE).
