#!/usr/bin/env node
// test-all: unit
// 写した仕様の版の印（SOURCE.json の snapshot）：途中の版（wd-*）と仕様のリリース（1.0 から。v1.0.0 など）を受ける
// （GA の日に仕様の 1.0 のタグを写すため。kit/core/format.mjs の specTagKind・pickSpecTag、tools/sync-spec.mjs、tools/spec-snapshot.mjs、編集アプリの形式の行）
import assert from 'node:assert/strict';
import { FORMAT, specTagKind, pickSpecTag } from '../kit/core/format.mjs';
import { FORMAT_VERSION } from '../kit/core/portable.mjs';

for (const t of ['wd-2026-12-12', 'wd-2026-12-12b']) assert.equal(specTagKind(t), 'wd', t);
for (const t of ['v1.0.0', '1.0.0', 'v1.0.1', 'v2.10.0']) assert.equal(specTagKind(t), 'release', t);
for (const t of ['v1.0', 'v1.0.0-rc.1', 'wd-2026-12', 'main', '', null, undefined, 3]) assert.equal(specTagKind(t), null, String(t));
console.log('ok specTagKind');

assert.equal(pickSpecTag([]), null);
assert.equal(pickSpecTag(['main-backup', 'v1.0.0-rc.1']), null);
assert.equal(pickSpecTag(['wd-2026-12-12', 'wd-2026-12-12b']), 'wd-2026-12-12b');
assert.equal(pickSpecTag(['wd-2026-12-20', 'v1.0.0']), 'v1.0.0', 'the release tag wins on the same commit');
assert.equal(pickSpecTag(['v1.0.9', 'v1.0.10']), 'v1.0.10', 'numeric order');
console.log('ok pickSpecTag');

// 書き出す版（kit/core/portable.mjs の FORMAT_VERSION）は、再生できる版の一覧（FORMAT.VERSIONS）の最後
assert.equal(FORMAT.VERSIONS.at(-1), `${FORMAT_VERSION.major}.${FORMAT_VERSION.minor}`);

// 編集アプリの言葉（app/i18n.js はブラウザの location で言語を選ぶ。?lang= を変えて 2 回読む）
const load = async (lang) => { globalThis.location = { search: '?lang=' + lang }; globalThis.document ??= { documentElement: {} }; return (await import(`../app/i18n.js?${lang}`)).T; };
const ja = await load('ja'), en = await load('en');
assert.equal(ja.helpFormat('wd-2026-12-12'), '形式：Egatari 1.1 WD 2026-12-12');
assert.equal(ja.helpFormat('v1.1.0'), '形式：Egatari 1.1');
assert.equal(ja.helpFormat(null), '形式：Egatari 1.1（日付の付いた作業草案ではない）');
assert.equal(en.helpFormat('wd-2026-12-12'), 'Format: Egatari 1.1 Working Draft 2026-12-12');
assert.equal(en.helpFormat('v1.1.0'), 'Format: Egatari 1.1');
console.log('ok helpFormat');
