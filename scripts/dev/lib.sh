#!/usr/bin/env bash
# 所有需要「启动一次 OncePad」的脚本共用的函数。用 `source scripts/dev/lib.sh` 引入。
#
# 隔离数据目录的要点（2026-12-23 红队 M-2 实测）：只改 HOME 是不够的——
# Linux 上 Electron 的 appData 取 $XDG_CONFIG_HOME，设了它就完全无视 HOME；
# macOS 上 appData 取 $HOME/Library/Application Support（跟 HOME 走，没问题）；
# Windows 上取 %APPDATA%（跟 USERPROFILE 走，另需清 APPDATA）。
# 所以这里把三套变量一起指进沙箱，并显式设 XDG_CONFIG_HOME，不依赖「未设置」的默认行为。

# oncepad_sandbox_env <目录>：把一个目录导出为完整的用户数据沙箱（调用方需 eval 或 source 其输出）
oncepad_sandbox_env() {
  local home=$1
  mkdir -p "$home/.config" "$home/.local/share" "$home/.cache" "$home/AppData/Roaming"
  printf 'export HOME=%q\n' "$home"
  printf 'export XDG_CONFIG_HOME=%q\n' "$home/.config"
  printf 'export XDG_DATA_HOME=%q\n' "$home/.local/share"
  printf 'export XDG_CACHE_HOME=%q\n' "$home/.cache"
  printf 'export XDG_STATE_HOME=%q\n' "$home/.local/state"
  printf 'export APPDATA=%q\n' "$home/AppData/Roaming"
  printf 'export LOCALAPPDATA=%q\n' "$home/AppData/Local"
  printf 'export USERPROFILE=%q\n' "$home"
}

# oncepad_run_in_sandbox <目录> <命令…>：在沙箱环境里执行命令
oncepad_run_in_sandbox() {
  local home=$1
  shift
  # shellcheck disable=SC2046
  env -i PATH="$PATH" DISPLAY="${DISPLAY:-}" LANG="${LANG:-C.UTF-8}" TERM="${TERM:-xterm}" \
    HOME="$home" \
    XDG_CONFIG_HOME="$home/.config" XDG_DATA_HOME="$home/.local/share" XDG_CACHE_HOME="$home/.cache" XDG_STATE_HOME="$home/.local/state" \
    APPDATA="$home/AppData/Roaming" LOCALAPPDATA="$home/AppData/Local" USERPROFILE="$home" \
    "$@"
}

# oncepad_kill_tree <PID>…：递归终止进程及其全部后代（先子后父），最后对仍存活的发 SIGKILL。
#
# 为什么不用进程组：在「bash 工具」这类环境里，后台任务与调用它的 shell 同属一个进程组/会话（实测 pgid 相同），
# kill -- -$! 要么打不中、要么连自己一起杀。按 PID 树逐个终止不依赖任何进程组假设。
oncepad_kill_tree() {
  local pid child
  for pid in "$@"; do
    for child in $(ps -eo pid,ppid | awk -v p="$pid" '$2==p {print $1}'); do
      oncepad_kill_tree "$child"
    done
    kill "$pid" 2>/dev/null
  done
}

# oncepad_wait_dead <秒> <PID>…：等待进程退出；超时后 SIGKILL
oncepad_wait_dead() {
  local timeout=$1; shift
  local waited=0
  while [ "$waited" -lt "$((timeout * 10))" ]; do
    local alive=0
    for pid in "$@"; do kill -0 "$pid" 2>/dev/null && alive=1; done
    [ "$alive" = "0" ] && return 0
    sleep 0.1; waited=$((waited + 1))
  done
  for pid in "$@"; do kill -9 "$pid" 2>/dev/null; done
  return 1
}

# oncepad_kill_by_exe <可执行文件路径>：按可执行文件路径清掉所有仍在运行的进程（含被挂到 PID 1 的孤儿），
# 把杀掉的 PID 写到标准输出（一行一个），调用方可据此断言这一遍是否真的生效。
# 为什么需要它：Electron 主进程 fork 出的子进程在父进程退出后可能被 reparent 到 PID 1，
# oncepad_kill_tree 按父子关系递归时已经找不到它们
# （2026-12-23 CI 实测：主进程已退出，仍剩一个 ppid=1 的 oncepad-test 进程）。
# 匹配规则：args 的第一个字段必须正好是该路径（ps 输出先剥掉 pid 列再比），不会误伤同名的其它程序，
# 也不会匹配到命令行里恰好含有该路径的 grep/bash 自身。
oncepad_kill_by_exe() {
  local exe=$1 line pid args
  while IFS= read -r line; do
    pid=${line%% *}
    args=${line#* }
    if [ "$args" = "$exe" ] || [ "${args#"$exe" }" != "$args" ]; then
      kill "$pid" 2>/dev/null && printf '%s\n' "$pid"
    fi
  done < <(ps -eo pid=,args= | sed -E 's/^ *//')
  return 0
}
