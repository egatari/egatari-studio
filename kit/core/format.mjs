// 持ち運べるデッキの形式（format spec：FORMAT.SPEC_URL）の名前と、名前から作る識別子のすべて。
// 形式の名前が変わったら、このファイルだけを直し、仕様の写しを同期し直す（node tools/sync-spec.mjs <仕様の clone>）。
// ほかのファイルには形式の名前を書かない（ここから読み込む。kit/deck.js には build が DECK.FORMAT として埋め込む）
const NAME = 'egatari';

export const FORMAT = Object.freeze({
  NAME,
  DISPLAY_NAME: 'Egatari',                            // 人に見せる名前
  FORMAT_ID: NAME,                                    // index.format と deck-meta.format
  INDEX_ID: `${NAME}-index`,                          // 索引の <script id>
  BLOB_PREFIX: `${NAME}-b-`,                          // 塊の <script id> の前置（<prefix><blobId>-<n>）
  READABLE_ID: `${NAME}-readable`,                    // スクリプトなしで読める層の id
  SIGNATURES_ID: `${NAME}-signatures`,                // 署名のブロック（予約。まだ作らない）
  FONT_SUPPLEMENT_PREFIX: `${NAME}-font-supplement-`, // 段 A の編集で足す字の <style id>（<prefix><n>。kit/core/tier-a.mjs）
  MESSAGE_KEY: NAME,                                  // 埋め込みの postMessage の鍵（{<key>: "seek", …}。後の段階）
  MIME: `application/vnd.${NAME}+json`,               // 索引の type
  URI_SCHEME: `${NAME}:`,                             // deck-audio の src（<scheme><blobId>）
  FILE_EXT: '.ega.html',                              // 書き出すファイルの拡張子
  PLAY_EXT: '.play.ega.html',                         // 再生専用の派生の拡張子
  CONFIG_FILE: `${NAME}.json`,                        // 作業フォルダに残す docId と metadata（と添付の一覧 ATTACH_KEY）
  // 添付（§3.8）：読み手のためのファイル（元の原稿・PDF・コード・データ・補足）。組み立てには使わず、再生器はダウンロードだけ（実行しない）
  ATTACH_DIR: 'attachments',                          // 置き場所（archive path は 'attachments/…'）
  ATTACH_KEY: 'attachments',                          // index.attachments（[{path, role, title?}]）。作業フォルダでは CONFIG_FILE の同じ名前の項目
  ATTACH_ROLES: Object.freeze(['source', 'pdf', 'code', 'data', 'supplement']),
  SCHEMA_PREFIX: `${NAME}-`,                          // 仕様の Schema のファイル名の前置（<prefix>index.schema.json など）
  SCHEMA_BASE: 'https://egatari.org/schema/',         // Schema の $id の前置（試験は写しを $id で引く。ネットワークは使わない）
  SPEC_URL: 'https://github.com/egatari/egatari-spec',
  VERSIONS: Object.freeze(['1.0', '1.1', '1.2']),       // 再生できる形式の版（major.minor。埋め込みの ready の formats、Player P8）
  PLAYER_SPEC: '1.2',                                 // 従うプレーヤーの文書（Egatari Player）の版（ready の player）
  VENDOR_DIR: `vendor/${NAME}-spec`,                  // 仕様の Schema と試験用の入力の写し（リポジトリの根から）
  // 授業の部屋（拡張 live。仕様の extensions/live.md）：既定の部屋のサービス・通信の約束（egatari/live の protocol/）の写し・再生器の記憶の鍵の前置
  LIVE_ENDPOINT: `https://live.${NAME}.org`,
  LIVE_REPO: `https://github.com/${NAME}/live`,
  LIVE_VENDOR_DIR: `vendor/${NAME}-live-protocol`,
  LIVE_SETUP_PREFIX: `${NAME}-live-setup-v1:`,        // エディタからの一方向の設定の文字列の前置（egatari/live の PROTOCOL.md §2.1）
  LIVE_STORE_PREFIX: `${NAME}-live-`,                 // 再生器の localStorage（pid）と sessionStorage（参加した）の鍵の前置（<prefix>pid:<room> など）
  // ライブの結果（拡張 live §3。参加者の記録）の置き場所：作業フォルダのルートのこのフォルダ。ビルドは読まず、Egatari ファイルにも派生にも入れない
  LIVE_RESULTS_DIR: 'live-results',
});
// 実行系（kit/deck.js）に渡す分（build-core が DECK.FORMAT として埋め込む）
// 写した仕様の版の印（vendor/egatari-spec/SOURCE.json の snapshot。tools/sync-spec.mjs が仕様の annotated tag から書く）：
//   'wd'      途中の版（ワーキングドラフト）wd-YYYY-MM-DD（同じ日の 2 つ目からは末尾に英字）
//   'release' 仕様のリリース（1.0 から。v1.0.0 のような semver。名前は作者が GA の前に決める：handoff #176 の 2。v を付けない 1.0.0 も受ける）
//   null      どちらでもない（タグのない commit）
export const SPEC_WD_TAG = /^wd-\d{4}-\d{2}-\d{2}[a-z]?$/;
export const SPEC_RELEASE_TAG = /^v?\d+\.\d+\.\d+$/;
export const specTagKind = (t) => (typeof t !== 'string' ? null : SPEC_WD_TAG.test(t) ? 'wd' : SPEC_RELEASE_TAG.test(t) ? 'release' : null);
// 1 つの commit を指すタグから snapshot に書くもの：リリースのタグがあればその最後（数の順）、なければ wd-* の最後、どちらもなければ null
// （GA の日の 1.0 は最後の wd と同じ commit を指しうる。tools/sync-spec.mjs）
export function pickSpecTag(tags) {
  const of = (k) => tags.filter((t) => specTagKind(t) === k).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  const L = of('release').length ? of('release') : of('wd');
  return L.length ? L[L.length - 1] : null;
}

export const RUNTIME_FORMAT = Object.freeze({ id: FORMAT.FORMAT_ID, displayName: FORMAT.DISPLAY_NAME, blobPrefix: FORMAT.BLOB_PREFIX, uriScheme: FORMAT.URI_SCHEME, readableId: FORMAT.READABLE_ID,
  indexId: FORMAT.INDEX_ID, attachKey: FORMAT.ATTACH_KEY, attachDir: FORMAT.ATTACH_DIR, attachRoles: FORMAT.ATTACH_ROLES,
  versions: FORMAT.VERSIONS, playerSpec: FORMAT.PLAYER_SPEC });
