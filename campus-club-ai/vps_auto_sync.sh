#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# VPS 自动热同步守护脚本 (vps_auto_sync.sh)
# 作用：当你在对话中向 Antigravity 下达修改指令并推送到 GitHub 后，
#       VPS 自动拉取最新前后端代码；配合 uvicorn --reload 实现几秒内网页实时生效！
# 用法：
#   chmod +x vps_auto_sync.sh
#   nohup ./vps_auto_sync.sh > sync.log 2>&1 &
# ============================================================================

BRANCH="${SYNC_BRANCH:-main}"
INTERVAL="${SYNC_INTERVAL_SECONDS:-6}"
MODE="${DEPLOY_MODE:-venv}" # venv 或 docker
REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

cd "${REPO_DIR}"

echo "[AutoSync] 已启动监听分支 origin/${BRANCH}（检测间隔 ${INTERVAL}s，模式: ${MODE}）..."

while true; do
  if git fetch origin "${BRANCH}" --quiet 2>/dev/null; then
    LOCAL_SHA="$(git rev-parse HEAD)"
    REMOTE_SHA="$(git rev-parse "origin/${BRANCH}")"

    if [ "${LOCAL_SHA}" != "${REMOTE_SHA}" ]; then
      echo "[$(date '+%F %T')] 检测到 AI 新提交 (${LOCAL_SHA:0:7} -> ${REMOTE_SHA:0:7})，正在同步..."
      CHANGED_FILES="$(git diff --name-only "${LOCAL_SHA}" "${REMOTE_SHA}" || true)"

      # 快进更新代码（.env 与 data/*.db 已在 .gitignore 中排除，安全不受影响）
      git merge --ff-only "origin/${BRANCH}" || git reset --hard "origin/${BRANCH}"

      # 如果本次 AI 优化新增了 Python 依赖包，自动补装或重建容器
      if echo "${CHANGED_FILES}" | grep -q "campus_club_backend/requirements.txt"; then
        echo "[$(date '+%F %T')] 检测到 requirements.txt 变更，正在自动更新后端依赖..."
        if [ "${MODE}" = "docker" ]; then
          docker compose -f "${REPO_DIR}/docker-compose.dev.yml" up -d --build
        elif [ -x "${REPO_DIR}/campus_club_backend/.venv/bin/pip" ]; then
          "${REPO_DIR}/campus_club_backend/.venv/bin/pip" install -q -r "${REPO_DIR}/campus_club_backend/requirements.txt"
        fi
      fi

      echo "[$(date '+%F %T')] 同步完成！前端静态资源与 FastAPI (--reload) 已实时生效。"
    fi
  fi
  sleep "${INTERVAL}"
done
