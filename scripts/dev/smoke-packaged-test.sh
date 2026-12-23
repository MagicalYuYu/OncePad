#!/usr/bin/env bash
# 已打包测试版的验收：检查包内配置 + 实际启动并断言数据隔离。
# 与 smoke-channel.sh 的区别：那个跑的是开发模式（electron .），这个跑的是 electron-builder 的产物——
# 二者走不同的代码路径（app.isPackaged、资源路径、单实例锁），所以都要验。
#
# 用法：bash scripts/dev/smoke-packaged-test.sh     （需先 npm run build:test -- --linux --dir）
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
UNPACKED="$ROOT/release-test/linux-unpacked"
EXE="$UNPACKED/oncepad-test"
ASAR="$UNPACKED/resources/app.asar"
WORK=$(mktemp -d /tmp/oncepad-pkgsmoke.XXXXXX)
FAIL=0
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAIL=1; }

cd "$ROOT"
[ -x "$EXE" ] && pass "可执行文件存在且名为 oncepad-test（与正式版不同名）" || { fail "未找到 $EXE"; exit 1; }

echo "== 1. 包内配置 =="
node - "$ASAR" <<'EOF' 2>&1 | grep -v "UNDICI\|trace-warnings"
const asar = require('@electron/asar')
const archive = process.argv[2]
const read = (p) => asar.extractFile(archive, p).toString('utf8')
const count = (s, re) => (s.match(re) || []).length
const main = read('dist-electron/main.js'), pre = read('dist-electron/preload.js')
const pkg = JSON.parse(read('package.json'))
const checks = [
  ['主进程：测试版默认快捷键 Alt+Shift+Q', count(main, /Alt\+Shift\+Q/g) === 1],
  ['主进程：测试版数据目录名 OncePad-Test', count(main, /OncePad-Test/g) >= 1],
  ['主进程：不含正式版默认快捷键 "Alt+Q"', count(main, /"Alt\+Q"/g) === 0],
  ['主进程：测试版应用名 OncePad Test', count(main, /OncePad Test/g) >= 1],
  ['预加载：渠道常量为 "test"', count(pre, /"test"/g) >= 1],
  ['包内 package.json：没有 fileAssociations', !pkg.build || !pkg.build.fileAssociations || pkg.build.fileAssociations.length === 0],
  ['包内 package.json：没有会清理正式版注册表的 installer.nsh', !pkg.build || !pkg.build.nsis || !pkg.build.nsis.include],
]
for (const [name, ok] of checks) console.log((ok ? 'PASS  ' : 'FAIL  ') + name)
process.exit(checks.every(([, ok]) => ok) ? 0 : 1)
EOF
[ ${PIPESTATUS[0]} -eq 0 ] || FAIL=1

echo "== 2. 启动并断言数据隔离（正式版目录里预置哨兵文件）=="
H="$WORK/home"
mkdir -p "$H/.config/oncepad/notes"
echo '{"id":"stable-sentinel"}' >"$H/.config/oncepad/notes/sentinel.json"
echo '{"shortcut":"Ctrl+Alt+STABLE"}' >"$H/.config/oncepad/config.json"
HOME="$H" xvfb-run -a -s "-screen 0 1280x800x24" "$EXE" --no-sandbox --remote-debugging-port=9391 >"$WORK/out.log" 2>"$WORK/err.log" &
for _ in $(seq 1 40); do sleep 1; curl -sS -m 2 http://127.0.0.1:9391/json 2>/dev/null | grep -q '"page"' && break; done
node scripts/dev/smoke-channel-assert.mjs test 9391 2>&1 | grep -v "UNDICI\|trace-warnings" | sed 's/^/      /'
[ ${PIPESTATUS[0]} -eq 0 ] && pass "已打包测试版的界面断言全部通过" || fail "界面断言有失败"
SHORTCUT=$(node scripts/dev/cdp.mjs 9391 'window.electronAPI.getConfig().then(c => c.shortcut)' 2>/dev/null)
[ "$SHORTCUT" = '"Alt+Shift+Q"' ] && pass "读到的是测试版自己的配置（Alt+Shift+Q），不是正式版的 Ctrl+Alt+STABLE" || fail "快捷键异常：$SHORTCUT"
[ -d "$H/.config/OncePad-Test" ] && pass "测试版数据目录已创建" || fail "测试版数据目录未创建"
[ "$(cat "$H/.config/oncepad/notes/sentinel.json")" = '{"id":"stable-sentinel"}' ] && pass "正式版哨兵笔记未被改动" || fail "正式版哨兵笔记被改动"
[ "$(cat "$H/.config/oncepad/config.json")" = '{"shortcut":"Ctrl+Alt+STABLE"}' ] && pass "正式版 config.json 未被改动" || fail "正式版 config.json 被改动"
[ "$(find "$H/.config/oncepad" -type f | wc -l)" = "2" ] && pass "正式版目录内没有新增文件" || { fail "正式版目录内出现新文件："; find "$H/.config/oncepad" -type f; }
kill %1 2>/dev/null; sleep 1

echo; [ "$FAIL" = "0" ] && echo "全部通过（日志：$WORK）" || echo "存在失败项（日志：$WORK）"
exit $FAIL
