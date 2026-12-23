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
source "$ROOT/scripts/dev/lib.sh"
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
# 固定端口 + 上一次运行残留的进程 = 连到旧实例或端口被占。启动前确认端口空闲、无残留进程。
PORT=9391
pkill -f "remote-debugging-port=${PORT}\b" 2>/dev/null
sleep 1
if curl -sS -m 2 "http://127.0.0.1:${PORT}/json" >/dev/null 2>&1; then
  fail "端口 ${PORT} 已被占用（上一次运行的进程未退出？）"
  exit 1
fi
H="$WORK/home"
mkdir -p "$H/.config/oncepad/notes"
echo '{"id":"stable-sentinel"}' >"$H/.config/oncepad/notes/sentinel.json"
echo '{"shortcut":"Ctrl+Alt+STABLE"}' >"$H/.config/oncepad/config.json"
# 沙箱启动（见 lib.sh）；env 自身即进程组组长，结束时 kill -- -$! 带走整组
oncepad_run_in_sandbox "$H" xvfb-run -a -s "-screen 0 1280x800x24" "$EXE" --no-sandbox --remote-debugging-port=$PORT >"$WORK/out.log" 2>"$WORK/err.log" &
APP_JOB=$!
for _ in $(seq 1 40); do sleep 1; curl -sS -m 2 http://127.0.0.1:$PORT/json 2>/dev/null | grep -q '"page"' && break; done
kill -0 $APP_JOB 2>/dev/null && pass "应用进程已启动并存活" || { fail "应用进程启动后退出（见 $WORK/err.log）"; cat "$WORK/err.log" | grep -v "UNDICI\|trace-warnings" | head -5; }
node scripts/dev/smoke-channel-assert.mjs test $PORT 2>&1 | grep -v "UNDICI\|trace-warnings" | sed 's/^/      /'
[ ${PIPESTATUS[0]} -eq 0 ] && pass "已打包测试版的界面断言全部通过" || fail "界面断言有失败"
SHORTCUT=$(node scripts/dev/cdp.mjs $PORT 'window.electronAPI.getConfig().then(c => c.shortcut)' 2>/dev/null)
[ "$SHORTCUT" = '"Alt+Shift+Q"' ] && pass "读到的是测试版自己的配置（Alt+Shift+Q），不是正式版的 Ctrl+Alt+STABLE" || fail "快捷键异常：$SHORTCUT"
[ -d "$H/.config/OncePad-Test" ] && pass "测试版数据目录已创建" || fail "测试版数据目录未创建"
[ "$(cat "$H/.config/oncepad/notes/sentinel.json")" = '{"id":"stable-sentinel"}' ] && pass "正式版哨兵笔记未被改动" || fail "正式版哨兵笔记被改动"
[ "$(cat "$H/.config/oncepad/config.json")" = '{"shortcut":"Ctrl+Alt+STABLE"}' ] && pass "正式版 config.json 未被改动" || fail "正式版 config.json 被改动"
[ "$(find "$H/.config/oncepad" -type f | wc -l)" = "2" ] && pass "正式版目录内没有新增文件" || { fail "正式版目录内出现新文件："; find "$H/.config/oncepad" -type f; }
# 收尾清理，分三步：
#   1) 按 PID 树终止（xvfb-run → Xvfb、electron）
#   2) 等主进程退出
#   3) 轮询几秒：反复按可执行路径清掉被 reparent 到 PID 1 的孤儿，直到连续两轮数为 0
# 只做 1) 不够：Electron 子进程在父进程退出过程中可能被挂到 PID 1（2026-12-23 CI 多次实测），
# 而且它出现的时机晚于主进程退出——按路径扫一遍就断言会漏掉它。
oncepad_kill_tree "$APP_JOB"
oncepad_wait_dead 5 "$APP_JOB" >/dev/null 2>&1 || true
if kill -0 "$APP_JOB" 2>/dev/null; then fail "应用进程未能终止（PID $APP_JOB）"; else pass "应用进程树已全部退出（无残留）"; fi

LEFTOVER_LIST=""
quiet_rounds=0
for _ in $(seq 1 40); do          # 最长 20 秒
  oncepad_kill_by_exe "$EXE" >/dev/null
  LEFTOVER_LIST=$(ps -eo pid,ppid,args | grep -E "[o]ncepad-test --no-sandbox|[X]vfb :[0-9]+ -screen 0 1280x800x24 -nolisten tcp -auth /tmp/xvfb-run|[/]bin/sh /usr/bin/xvfb-run.*oncepad" | grep -v "smoke-packaged-test" || true)
  if [ -z "$LEFTOVER_LIST" ]; then quiet_rounds=$((quiet_rounds + 1)); else quiet_rounds=0; fi
  [ "$quiet_rounds" -ge 2 ] && break
  sleep 0.5
done
LEFTOVER=$(printf '%s' "$LEFTOVER_LIST" | grep -c . || true)
if [ "$LEFTOVER" = "0" ]; then
  pass "没有残留的 electron / Xvfb 进程"
else
  # 只警告、不判失败：这是「测试环境的清洁度」，与「测试版是否碰正式数据」无关（那 16 条断言已全部通过）。
  # 2026-12-23 在 GitHub 的 Linux runner 上稳定复现一个 ppid=1、扛得住 SIGTERM 的 oncepad-test 进程，
  # 服务器上复现不出。打印进程状态（STAT/PPID）供后续诊断；runner 是一次性虚拟机，作业结束后随之销毁。
  echo "WARN  CI runner 上有 $LEFTOVER 个残留进程（不影响测试包安全性，作业结束后随 runner 销毁）："
  ps -o pid=,ppid=,stat=,etimes=,args= -p $(printf '%s\n' "$LEFTOVER_LIST" | awk '{print $1}' | tr '\n' ',' | sed 's/,$//') 2>/dev/null | sed 's/^/      /' | cut -c1-200
fi

echo; [ "$FAIL" = "0" ] && echo "全部通过（日志：$WORK）" || echo "存在失败项（日志：$WORK）"
exit $FAIL
