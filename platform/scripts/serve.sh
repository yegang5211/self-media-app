#!/usr/bin/env bash
# 起／停只读后端（127.0.0.1:3101）
# 2026-12-08 11:1x 改 systemd 托管：旧版 `nohup node … &` 把进程挂在调用它的 Bot shell 上，
# shell 一退整组被收 —— 10:58 页面就这么整片消失（smp.log 只有一行启动记录、没有报错）。
set -u
HERE="$(cd "$(dirname "$0")/.." && pwd)"
PID="$HERE/../state/smp.pid"
LOG="$HERE/../state/smp.log"
UNIT=smp-dashboard.service
mkdir -p "$(dirname "$PID")"
case "${1:-start}" in
  stop)
    systemctl stop "$UNIT" && echo "stopped $UNIT" || echo "stop failed";;
  status)
    systemctl is-active "$UNIT"; systemctl show -p MainPID --value "$UNIT";;
  start|*)
    systemctl start "$UNIT"
    sleep 1
    curl -s -o /dev/null -w "up: http://127.0.0.1:3101 %{http_code}\n" http://127.0.0.1:3101/api/health;;
esac
