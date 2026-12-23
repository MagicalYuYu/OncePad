#!/usr/bin/env bash
# 发布渠道隔离的自动化冒烟验证（Linux + Xvfb，不需要显示器）。
#
# 依次验证三件事，任何一条断言失败即以非零状态退出：
#   1. 正式渠道构建：数据目录、标题、徽标符合正式版；产物里注入的渠道常量为 "stable"
#   2. 测试渠道构建：数据目录独立（OncePad-Test）、默认快捷键不同、徽标与标题后缀存在、
#      不导入旧品牌数据、开机自启与文件关联在设置里不可见；产物里注入的渠道常量为 "test"
#   3. 护栏：测试版被 --user-data-dir 指向正式版目录时拒绝启动，且不在该目录留下任何应用数据文件
#
# 用法：bash scripts/dev/smoke-channel.sh
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ELECTRON="$ROOT/node_modules/.bin/electron"
WORK=$(mktemp -d /tmp/oncepad-smoke.XXXXXX)
FAIL=0
note() { printf '\n== %s ==\n' "$*"; }
pass() { echo "PASS  $*"; }
fail() { echo "FAIL  $*"; FAIL=1; }

# 启动应用：$1=隔离 HOME  $2=CDP 端口  其余参数原样传给应用。等待 page 目标出现，最长 30 秒。
start_app() {
  local home=$1 port=$2
  shift 2
  mkdir -p "$home"
  # 沙箱启动（见 lib.sh）：env -i 让 env 自身成为进程组组长，结束时 kill -- -$! 带走整组；不要再套 setsid
  oncepad_run_in_sandbox "$home" xvfb-run -a -s "-screen 0 1280x800x24" "$ELECTRON" "$ROOT" --no-sandbox --remote-debugging-port="$port" "$@" >"$home.out.log" 2>"$home.err.log" &
  APP_PIDS+=($!)
  local i
  for i in $(seq 1 30); do
    sleep 1
    if curl -sS -m 2 "http://127.0.0.1:$port/json" 2>/dev/null | grep -q '"type": *"page"'; then return 0; fi
  done
  return 1
}
stop_apps() {
  local p
  for p in "${APP_PIDS[@]:-}"; do oncepad_kill_tree "$p"; done
  for p in "${APP_PIDS[@]:-}"; do oncepad_wait_dead 5 "$p"; done
  APP_PIDS=()
  pkill -f "remote-debugging-port=93[0-9][0-9]" 2>/dev/null
  sleep 1
}
trap stop_apps EXIT

# 固定端口 + 上一次运行残留的进程 = 连到旧实例或端口被占。启动前清掉所有本脚本用过的端口上的残留进程。
pkill -f "remote-debugging-port=93[0-9][0-9]" 2>/dev/null
sleep 1

cd "$ROOT"
source "$ROOT/scripts/dev/lib.sh"

note "1. 构建正式渠道"
npm run build >"$WORK/build-stable.log" 2>&1 && pass "正式渠道构建成功" || { fail "正式渠道构建失败（见 $WORK/build-stable.log）"; tail -20 "$WORK/build-stable.log"; }
# 构建工具会把渠道常量直接折叠进结果（"stable" === "test" → false），
# 所以断言折叠后的字面量：正式渠道应保留 "Alt+Q"，且不应出现测试版专有的默认快捷键与数据目录名。
grep -q '"Alt+Q"' dist-electron/main.js && pass "主进程产物：默认快捷键 = Alt+Q（正式版）" || fail "主进程产物缺少正式版默认快捷键 Alt+Q"
grep -q 'Alt+Shift+Q\|OncePad-Test' dist-electron/main.js && fail "正式渠道产物里出现了测试版专有内容" || pass "正式渠道主进程产物不含测试版内容"
grep -q '"stable"' dist-electron/preload.js && pass "预加载产物渠道常量 = stable" || fail "预加载产物未注入 stable"
grep -q '"test"' dist-electron/preload.js && fail "正式渠道预加载产物里出现了 \"test\"" || pass "正式渠道预加载产物不含 \"test\""

note "2. 运行正式渠道并断言"
H1="$WORK/home-stable"
if start_app "$H1" 9331; then
  node scripts/dev/smoke-channel-assert.mjs stable 9331 && pass "正式渠道界面断言全部通过" || fail "正式渠道界面断言有失败"
  [ -d "$H1/.config/oncepad" ] && pass "数据目录 = ~/.config/oncepad（平台默认）" || fail "未找到正式渠道数据目录"
  [ ! -e "$H1/.config/OncePad-Test" ] && pass "正式渠道没有创建测试版目录" || fail "正式渠道错误地创建了 OncePad-Test 目录"
else
  fail "正式渠道未能启动"
fi
stop_apps

note "3. 构建测试渠道"
ONCEPAD_CHANNEL=test npm run build >"$WORK/build-test.log" 2>&1 && pass "测试渠道构建成功" || { fail "测试渠道构建失败（见 $WORK/build-test.log）"; tail -20 "$WORK/build-test.log"; }
grep -q '"Alt+Shift+Q"' dist-electron/main.js && pass "主进程产物：默认快捷键 = Alt+Shift+Q（测试版）" || fail "主进程产物缺少测试版默认快捷键"
grep -q 'OncePad-Test' dist-electron/main.js && pass "主进程产物含测试版数据目录名" || fail "主进程产物缺少测试版数据目录名"
grep -q 'OncePad Test' dist-electron/main.js && pass "主进程产物含测试版应用名" || fail "主进程产物缺少测试版应用名"
grep -q '"Alt+Q"' dist-electron/main.js && fail "测试渠道主进程产物里仍是正式版默认快捷键" || pass "测试渠道主进程产物不含正式版默认快捷键"
grep -q '"test"' dist-electron/preload.js && pass "预加载产物渠道常量 = test" || fail "预加载产物未注入 test"

note "4. 运行测试渠道并断言（预置旧品牌目录作为诱饵）"
H2="$WORK/home-test"
mkdir -p "$H2/.config/one-time-editor/notes"
echo '{"shortcut":"Ctrl+Alt+Sentinel"}' >"$H2/.config/one-time-editor/config.json"
echo '{"id":"bait-note"}' >"$H2/.config/one-time-editor/notes/bait.json"
if start_app "$H2" 9332; then
  node scripts/dev/smoke-channel-assert.mjs test 9332 && pass "测试渠道界面断言全部通过" || fail "测试渠道界面断言有失败"
  [ -d "$H2/.config/OncePad-Test" ] && pass "数据目录 = ~/.config/OncePad-Test" || fail "未找到测试版数据目录"
  [ ! -e "$H2/.config/oncepad" ] && pass "测试渠道没有创建正式版目录" || fail "测试渠道错误地创建了正式版目录"
  [ ! -e "$H2/.config/one-time-editor/.migrated-to-oncepad" ] && pass "未向旧品牌目录写迁移标记" || fail "测试版向旧品牌目录写了迁移标记"
  [ ! -e "$H2/.config/OncePad-Test/notes/bait.json" ] && pass "未导入旧品牌数据" || fail "测试版导入了旧品牌数据"
else
  fail "测试渠道未能启动"
fi
stop_apps

note "5. 护栏：测试版被指向正式版目录"
H3="$WORK/home-guard"
mkdir -p "$H3"
oncepad_run_in_sandbox "$H3" timeout 12 xvfb-run -a -s "-screen 0 1280x800x24" "$ELECTRON" "$ROOT" --no-sandbox --remote-debugging-port=9333 --user-data-dir="$H3/.config/oncepad" >"$H3.out.log" 2>"$H3.err.log" &
GPID=$!
sleep 6
PAGES=$(curl -sS -m 2 http://127.0.0.1:9333/json 2>/dev/null | grep -c '"type": *"page"')
kill $GPID 2>/dev/null; pkill -f "remote-debugging-port=9333" 2>/dev/null; sleep 1
cat "$H3.out.log" "$H3.err.log" 2>/dev/null | grep -q '测试版拒绝启动' && pass "护栏触发：标准输出/标准错误里有拒绝启动信息" || fail "护栏未触发（标准流里没有拒绝信息）"
[ "${PAGES:-0}" = "0" ] && pass "护栏触发后没有创建任何窗口" || fail "护栏触发后仍然创建了窗口"
APP_FILES=$(find "$H3/.config/oncepad" -maxdepth 2 \( -name 'config.json' -o -name 'history.json' -o -name 'tags.json' -o -name 'workspaces.json' -o -name 'recent-files.json' -o -path '*/notes/*' \) 2>/dev/null | wc -l)
[ "$APP_FILES" = "0" ] && pass "正式版目录内没有任何应用数据文件被写入" || { fail "正式版目录内出现了应用数据文件："; find "$H3/.config/oncepad" -maxdepth 2 -type f | head; }

# 开发版的 electron 路径不能写死 /home（CI 上是 /home/runner、服务器上是 /home/ruoyu）
LEFTOVER_LIST=$(ps -eo pid,ppid,args | grep -E "[e]lectron/dist/electron .*--remote-debugging-port=93|[X]vfb :[0-9]+ -screen 0 1280x800x24 -nolisten tcp -auth /tmp/xvfb-run|[/]bin/sh /usr/bin/xvfb-run.*oncepad" | grep -v "smoke-channel" || true)
LEFTOVER=$(printf '%s' "$LEFTOVER_LIST" | grep -c . || true)
if [ "$LEFTOVER" = "0" ]; then
  pass "没有残留的 electron / Xvfb 进程"
else
  fail "有 $LEFTOVER 个残留进程："; printf '%s\n' "$LEFTOVER_LIST" | sed 's/^/      /'; FAIL=1
fi

note "结果"
if [ "$FAIL" = "0" ]; then echo "全部通过。日志目录：$WORK"; else echo "存在失败项。日志目录：$WORK"; fi

# 收尾：把构建产物恢复为正式渠道。本脚本最后构建的是测试渠道；若不恢复，之后直接跑 electron-builder
# 会打出一个「渠道常量是 test、数据目录指向 OncePad-Test」的正式包。失败也要恢复，所以放在 exit 之前无条件执行。
if npm run build >"$WORK/restore-stable.log" 2>&1 && grep -q '"Alt+Q"' dist-electron/main.js; then
  [ "$FAIL" = "0" ] && echo "已恢复正式渠道产物"
else
  echo "FAIL  未能恢复正式渠道产物（见 $WORK/restore-stable.log）——打包前请手动执行 npm run build"
  FAIL=1
fi
exit $FAIL
