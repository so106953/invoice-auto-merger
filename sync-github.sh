#!/bin/bash
# 自动检测出差发票助手 Web App 本地改动并静默提交推送到 GitHub
set -uo pipefail

REPO_DIR="/Volumes/wenjian/AI/Gemini/pdf-auto-merger-webapp"
LOCK_DIR="$REPO_DIR/.sync-github.lock"

# 外置盘未挂载或目录不可写时静默退出
[ -d "$REPO_DIR/.git" ] || exit 0
[ -w "$REPO_DIR" ] || exit 0

# 防重入锁
if ! mkdir "$LOCK_DIR" 2>/dev/null; then
  old_pid="$(cat "$LOCK_DIR/pid" 2>/dev/null || true)"
  if [ -n "$old_pid" ] && kill -0 "$old_pid" 2>/dev/null; then
    exit 0
  fi
  rm -rf "$LOCK_DIR"
  mkdir "$LOCK_DIR" 2>/dev/null || exit 0
fi
echo "$$" > "$LOCK_DIR/pid"
trap 'rm -rf "$LOCK_DIR"' EXIT INT TERM

# 有本地改动时自动提交
if [ -n "$(/usr/bin/git -C "$REPO_DIR" status --porcelain 2>/dev/null || true)" ]; then
  /usr/bin/git -C "$REPO_DIR" add -A >/dev/null 2>&1 || true
  /usr/bin/git -C "$REPO_DIR" commit -m "chore: 自动同步更新 ($(/bin/date '+%Y-%m-%d %H:%M:%S'))" >/dev/null 2>&1 || true
fi

# 有未推送提交时静默推送到 GitHub
ahead="$(/usr/bin/git -C "$REPO_DIR" rev-list --count '@{u}..HEAD' 2>/dev/null || echo 1)"
if [ "${ahead:-0}" -gt 0 ]; then
  /usr/bin/git -C "$REPO_DIR" push origin main >/dev/null 2>&1 || true
fi
