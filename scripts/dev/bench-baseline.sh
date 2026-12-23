#!/usr/bin/env bash
# 现版性能基线实测（Linux + Xvfb，不改应用代码）。
# 对 1 千 / 1 万 / 5 万条合成笔记分别测：打开面板与列表渲染、get-notes、search-notes、save-note。
# 合成数据直接按应用的磁盘格式生成（notes/{id}.json + index.json），不经过应用写入。
#
# 用法：bash scripts/dev/bench-baseline.sh [条数…]     默认：1000 10000 50000
set -u
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
ELECTRON="$ROOT/node_modules/.bin/electron"
COUNTS=${*:-"1000 10000 50000"}
WORK=$(mktemp -d /tmp/oncepad-bench.XXXXXX)
OUT="$WORK/results.txt"
: >"$OUT"
trap 'pkill -f "remote-debugging-port=936[0-9]" 2>/dev/null' EXIT
cd "$ROOT"
source "$ROOT/scripts/dev/lib.sh"

# 生成 count 条草稿到 $1/notes/，并写 index.json。正文约 1.2KB，标题带中文序号，贴近真实分布。
gen_data() {
  python3 - "$1" "$2" <<'PY'
import json, os, sys, uuid, random, datetime
home, count = sys.argv[1], int(sys.argv[2])
notes = os.path.join(home, '.config', 'oncepad', 'notes')
os.makedirs(notes, exist_ok=True)
random.seed(20261223)
body = ('这是一段用于性能基线的合成正文，模拟真实笔记的长度与用词。' * 12 + '\n') * 2   # ≈1.2KB
words = ['会议纪要', '待办', '灵感', '代码片段', '阅读笔记', '账单', '旅行', '菜谱', '基准测试正文命中词']
index, now = [], datetime.datetime(2026, 12, 23, 12, 0, 0)
for i in range(count):
    uid = str(uuid.uuid4())
    ts = (now - datetime.timedelta(minutes=i)).isoformat()
    title = f'{random.choice(words)} {i}'
    note = {'id': uid, 'title': title, 'content': title + '\n' + body + random.choice(words),
            'type': 'draft', 'tags': [], 'color': 'default', 'workspace': '',
            'createdAt': ts, 'updatedAt': ts, 'expiresAt': '2027-12-23T12:00:00.000', 'format': 'plain'}
    with open(os.path.join(notes, uid + '.json'), 'w', encoding='utf-8') as f:
        json.dump(note, f, ensure_ascii=False, indent=2)
    index.append({'id': uid, 'title': title, 'type': 'draft', 'color': 'default', 'tags': [], 'workspace': '',
                  'updatedAt': ts, 'expiresAt': '2027-12-23T12:00:00.000'})
with open(os.path.join(notes, 'index.json'), 'w', encoding='utf-8') as f:
    json.dump(index, f, ensure_ascii=False, indent=2)
idx_kb = os.path.getsize(os.path.join(notes, 'index.json')) // 1024
print(f'    生成 {count} 条：index.json {idx_kb} KB，notes/ 共 {count} 个文件')
PY
}

for n in $COUNTS; do
  H="$WORK/home-$n"
  echo "== $n 条 ==" | tee -a "$OUT"
  gen_data "$H" "$n" | tee -a "$OUT"
  PORT=936$((n % 7))
  mkdir -p "$H"
  oncepad_run_in_sandbox "$H" xvfb-run -a -s "-screen 0 1280x800x24" "$ELECTRON" "$ROOT" --no-sandbox --remote-debugging-port=$PORT >"$H.out.log" 2>"$H.err.log" &
  for i in $(seq 1 60); do sleep 1; curl -sS -m 2 "http://127.0.0.1:$PORT/json" 2>/dev/null | grep -q '"page"' && break; done
  # 给应用留出启动期清理过期草稿等后台工作的时间
  sleep 3
  # 5 万条时列表渲染可能非常慢：单独用一个带硬超时的进程跑，超时也记录下来
  if timeout 600 node scripts/dev/bench-baseline.mjs $PORT "$n" 2>&1 | grep -v "UNDICI\|trace-warnings" | tee -a "$OUT"; then :; else
    echo "    （基准脚本超时或失败，退出码 $?）" | tee -a "$OUT"
  fi
  pkill -f "remote-debugging-port=$PORT" 2>/dev/null
  sleep 2
done

echo | tee -a "$OUT"
echo "汇总（每行一个数据集）：" | tee -a "$OUT"
grep '^BENCH_JSON' "$OUT" | sed 's/^BENCH_JSON //' | tee -a "$OUT"
echo "结果文件：$OUT"
