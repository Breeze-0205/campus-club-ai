# 百团招新 · 校园社团智能推荐与报名平台 (`campus-club-ai`)

基于 **Dify Agent + 自定义排课冲突检测插件 + FastAPI (SSE BFF) + Web 门户** 构建的全栈校园社团智能推荐系统。

## 目录结构

```text
campus-club-ai/
├── campus_club_backend/     # FastAPI 后端（社团门户 REST API + Dify SSE 流式安全代理 + 插件回调接口）
├── campus_club_frontend/    # Web 社团门户（多维筛选 + 原生流式 AI 推荐卡片 + 一键预报名联动）
├── campus_club_plugin/      # Dify 自定义插件（课表冲突精确剔除 + 多维加权匹配打分 + 预报名投递）
├── deploy_vps_dev.sh        # VPS 开发环境一键初始化与热重载启动脚本（支持 venv / docker 双模式）
├── vps_auto_sync.sh         # VPS 自动拉取 GitHub 新提交守护脚本（配合 Antigravity 对话实时热更新）
├── docker-compose.dev.yml   # Docker 容器挂载热重载开发编排
├── Dockerfile               # Python 3.12 容器镜像构建文件
└── nginx.vps.conf.example   # Nginx 反向代理参考配置（已内置 SSE 禁缓冲参数）
```

## VPS 快速部署与实时热同步（3 条命令）

```bash
# 1. 克隆仓库到 VPS
git clone https://github.com/Breeze-0205/campus-club-ai.git /opt/campus_club
cd /opt/campus_club

# 2. 启动后台自动同步脚本（每次通过 AI 对话提交更新后，VPS 自动拉取生效，保留本地 .env 与数据库）
nohup ./vps_auto_sync.sh > sync.log 2>&1 &

# 3. 启动热重载服务（若在 Vultr Ubuntu 上运行，请先执行 ufw allow 8000/tcp 放行端口）
./deploy_vps_dev.sh venv
```

配置 Dify 应用密钥：编辑 `/opt/campus_club/campus_club_backend/.env`，填入 `DIFY_APP_API_KEY=app-你的密钥` 并将 `DIFY_MOCK_STREAM_IF_NO_KEY=false` 后重启脚本即可。
