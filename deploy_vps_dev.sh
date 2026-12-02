#!/usr/bin/env bash
set -euo pipefail

# ============================================================================
# 校园社团智能推荐系统 · VPS 开发环境一键初始化与启动脚本
# 用法：
#   chmod +x deploy_vps_dev.sh
#   ./deploy_vps_dev.sh venv     # 方式 A（开发首选）：Python 虚拟环境热重载启动
#   ./deploy_vps_dev.sh docker   # 方式 B：Docker Compose 容器挂载热重载启动
# ============================================================================

MODE="${1:-venv}"
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="${ROOT_DIR}/campus_club_backend"

mkdir -p "${ROOT_DIR}/data"

if [ ! -f "${BACKEND_DIR}/.env" ]; then
  cp "${BACKEND_DIR}/.env.example" "${BACKEND_DIR}/.env"
  echo "[提示] 已自动生成 ${BACKEND_DIR}/.env，请稍后填入真实的 DIFY_APP_API_KEY。"
fi

# 自动探测 VPS 的 docker0 网桥 IP（供同机 Dify 容器回调宿主机 8000 端口参考）
DOCKER_BRIDGE_IP=$(ip -4 addr show docker0 2>/dev/null | awk '/inet / {split($2,a,"/"); print a[1]}' || echo "172.17.0.1")

echo "================================================================"
echo " 校园社团智能推荐系统 · VPS 开发联调信息速查"
echo "----------------------------------------------------------------"
echo " 1. 社团门户与接口文档端口 : 8000 (Swagger: /docs)"
echo " 2. 同机 Dify 插件填后端地址: http://${DOCKER_BRIDGE_IP}:8000"
echo " 3. 记得在 dify/docker/.env 放行内网代理:"
echo "    SSRF_PROXY_ALLOW_PRIVATE_IPS=${DOCKER_BRIDGE_IP}/32,172.16.0.0/12"
echo "    FORCE_VERIFYING_SIGNATURE=false"
echo "================================================================"

if [ "${MODE}" = "docker" ]; then
  echo "[启动] 使用 Docker Compose 热重载模式启动..."
  docker compose -f "${ROOT_DIR}/docker-compose.dev.yml" up -d --build
  docker compose -f "${ROOT_DIR}/docker-compose.dev.yml" ps
else
  echo "[启动] 使用 Python 3.12 虚拟环境热重载模式启动..."
  cd "${BACKEND_DIR}"
  if [ ! -d ".venv" ]; then
    python3 -m venv .venv
  fi
  # shellcheck disable=SC1091
  source .venv/bin/activate
  pip install -q -r requirements.txt
  echo "[运行中] FastAPI + 前端已监听 0.0.0.0:8000（修改代码保存即自动热更新，按 Ctrl+C 停止）"
  exec uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
fi
