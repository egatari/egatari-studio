// npx で動かす egatari の版の範囲（スキル・README・doctor の案内。#157・#172、v0.7.0-rc.1 の評価）
// 普段は Studio のマイナー（X.Y.x）。ただし npm の範囲 X.Y.x はプレリリースを含まないので、X.Y.0 の候補（X.Y.0-rc.N）の間は
// まだ合う版がない。その間は ~X.Y.0-0（X.Y.0 のプレリリースと X.Y.* の両方に合う）にする。^ は Windows の cmd.exe が
// エスケープの字として食べるので使わない。
export function cliRange(version) {
  const m = /^(\d+)\.(\d+)\.(\d+)(-[0-9A-Za-z.-]+)?$/.exec(String(version));
  if (!m) throw new Error(`cliRange: not a version: ${version}`);
  const [, major, minor, patch, pre] = m;
  return pre && patch === '0' ? `~${major}.${minor}.0-0` : `${major}.${minor}.x`;
}

// 手で書いた `npx egatari@<範囲>` を、版の範囲だけ置き換える（changelog.mjs の --rc と --release）
export const CLI_PIN_RE = /(\bnpx\s+(?:--\S+\s+)*egatari@)(\d+\.\d+\.x|~\d+\.\d+\.0-0)(?![\w.-])/g;
export const repinCli = (text, range) => text.replace(CLI_PIN_RE, (_, head) => head + range);

// 手で書いた固定のあるファイル（skills/studio は下のすべての .md）
export const CLI_PIN_FILES = ['README.md', 'README.ja.md', 'docs/with-claude.md', 'docs/with-claude.ja.md'];
export const CLI_PIN_DIRS = ['skills/studio'];
