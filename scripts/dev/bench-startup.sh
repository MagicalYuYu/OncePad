#!/usr/bin/env bash
# 冷启动耗时基线：从进程启动到「窗口可见且页面可交互」的时间。
# 口径：t0 = 启动 Electron 进程；t1 = CDP 端点首次出现 page 目标；t2 = 页面里 #root 已挂载且 textarea 可用。
# 每个数据集跑 N 次取中位数（首次运行含磁盘缓存冷热差异，丢弃第一次）。
#
# 用法：bash scripts/dev/bench-startup.sh [次数]     默认 5 次；分别测 空数据 / 1 千条 / 1 万条
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ELECTRON="$ROOT/node_modules/.bin/electron"
REPS=${1:-5}
WORK=$(mktemp -d /tmp/oncepad-startup.XXXXXX)
trap 'pkill -f "remote-debugging-port=937[0-9]" 2>/dev/null' EXIT
cd "$ROOT"
source "$ROOT/scripts/dev/lib.sh"

gen_data() {  # 复用 bench-baseline.sh 的生成逻辑
  python3 - "$1" "$2" <<'PY'
import json, os, sys, uuid, random, datetime
home, count = sys.argv[1], int(sys.argv[2])
notes = os.path.join(home, '.config', 'oncepad', 'notes')
os.makedirs(notes, exist_ok=True)
random.seed(20261223)
body = ('这是一段用于性能基线的合成正文，模拟真实笔记的长度与用词。' * 12 + '\n') * 2
words = ['会议纪要', '待办', '灵感', '代码片段', '阅读笔记', '账单', '旅行', '菜谱']
index, now = [], datetime.datetime(2026, 12, 23, 12, 0, 0)
for i in range(count):
    uid = str(uuid.uuid4()); ts = (now - datetime.timedelta(minutes=i)).isoformat(); title = f'{random.choice(words)} {i}'
    with open(os.path.join(notes, uid + '.json'), 'w', encoding='utf-8') as f:
        json.dump({'id': uid, 'title': title, 'content': title + '\n' + body, 'type': 'draft', 'tags': [], 'color': 'default',
                   'workspace': '', 'createdAt': ts, 'updatedAt': ts, 'expiresAt': '2027-12-23T12:00:00.000', 'format': 'plain'}, f, ensure_ascii=False, indent=2)
    index.append({'id': uid, 'title': title, 'type': 'draft', 'color': 'default', 'tags': [], 'workspace': '', 'updatedAt': ts, 'expiresAt': '2027-12-23T12:00:00.000'})
with open(os.path.join(notes, 'index.json'), 'w', encoding='utf-8') as f:
    json.dump(index, f, ensure_ascii=False, indent=2)
PY
}

READY_EXPR="(async () => { const ta = document.querySelector('textarea.editor'); return !!(document.querySelector('#root') && document.querySelector('.titlebar') && ta && document.readyState === 'complete') })()"

bench_once() {  # $1=home  $2=port  → 输出 "进程到CDP ms, 页面可交互 ms"
  local home=$1 port=$2
  rm -rf "$home/.config/oncepad/Cache" "$home/.config/oncepad/Code Cache" "$home/.config/oncepad/GPUCache" 2>/dev/null
  local t0 t1 t2
  t0=$(date +%s%N)
  oncepad_run_in_sandbox "$home" xvfb-run -a -s "-screen 0 1280x800x24" "$ELECTRON" "$ROOT" --no-sandbox --remote-debugging-port=$port >"$home.out.log" 2>"$home.err.log" &
  for _ in $(seq 1 200); do
    curl -sS -m 1 "http://127.0.0.1:$port/json" 2>/dev/null | grep -q '"page"' && break; sleep 0.05
  done
  t1=$(date +%s%N)
  for _ in $(seq 1 400); do
    [ "$(node scripts/dev/cdp.mjs $port "$READY_EXPR" 2>/dev/null)" = "true" ] && break; sleep 0.05
  done
  t2=$(date +%s%N)
  pkill -f "remote-debugging-port=$port" 2>/dev/null; sleep 1
  echo "$(( (t1 - t0) / 1000000 )) $(( (t2 - t0) / 1000000 ))"
}

printf '%-14s %18s %22s\n' "数据量" "进程→页面出现" "进程→可交互(中位数)"
for n in 0 1000 10000; do
  H="$WORK/home-$n"; mkdir -p "$H"; [ "$n" != "0" ] && gen_data "$H" "$n"
  A=(); B=()
  for r in $(seq 1 $((REPS + 1))); do
    read -r a b <<<"$(bench_once "$H" "937$((n % 7))")"
    [ "$r" -gt 1 ] && { A+=("$a"); B+=("$b"); }     # 丢弃第一次（磁盘缓存冷）
  done
  med() { printf '%s\n' "$@" | sort -n | awk '{a[NR]=$1} END{print a[int((NR+1)/2)]}'; }
  printf '%-14s %16s ms %20s ms\n' "$n 条" "$(med "${A[@]}")" "$(med "${B[@]}")"
done
echo "日志目录：$WORK"
