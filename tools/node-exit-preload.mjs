// 試験で動かす node（子・孫も）に先に読み込ませる（tools/test-all.mjs が NODE_OPTIONS の --import で渡す）：V8 の Sparkplug の並行コンパイルを切る。
// Node 24 では、process.exit() が裏のスレッドの終わりを待ち、そのスレッドがコンパイルの途中でメインスレッドの GC を待つと、プロセスが終わらない
// （nodejs/node#64274・#67596）。CI で、短いコマンドを spawnSync で待つ試験が 900 秒で止められていた。
// NODE_OPTIONS は --no-concurrent-sparkplug を直に受け付けないので、ここで切る。まれに Maglev の並行コンパイルでも起きるという報告があり、それは防がない。
// 直し（nodejs/node#66171）が Node 24 に入り、engines と CI の下限をそのバージョンに上げたら、このファイルは消してよい
import v8 from 'node:v8';

v8.setFlagsFromString('--no-concurrent-sparkplug');
