# 部署调优与压测

## 运行架构

- 应用为 **Next.js App Router 单体进程**，数据持久化在挂载卷 `/app/data/runtime`（包含账号库、模型设置、各实验世界与活动记录）。
- 由于站内仿真路由（外发箱、假内网、IdP、Insights 等）使用进程内随机令牌鉴权，且世界目录按本地文件与 SQLite 维护，**请以单副本运行，勿将同一数据目录同时挂载给多个应用副本**。
- 两个 MCP stdio 服务全站共享复用；产品世界在空闲超时后自动回收；SQLite 使用 WAL 模式与有界连接缓存。

## 环境变量说明

可复制 `.env.example` 为 `.env` 按需调整部署参数（`compose.yaml` 会自动注入）：

```dotenv
# 全站并发与排队上限
ASL_MAX_CONCURRENT_TURNS=500
ASL_MAX_QUEUED_TURNS=500

# 超时与空闲回收（单位：毫秒）
ASL_QUEUE_TIMEOUT_MS=300000
ASL_TURN_TIMEOUT_MS=120000
ASL_WORLD_IDLE_MS=900000

# 可选站点署名与反馈信息（留空不显示）
ASL_ORG_NAME=
ASL_FEEDBACK=
```

- **单账号串行**：每个账号同一时刻只能执行一轮对话；同一实验回复期间重复发送消息、清空、重置或切换防护会返回 `409`。
- **异步受理**：网页端提交对话默认走异步受理并轮询状态同步（执行中约每 2.5–3.5 秒同步，空闲约 15–16 秒同步，后台标签页暂停轮询），不依赖 HTTP 长连接。
- **反向代理超时**：如需通过外部脚本调用同步回复接口（未传 `background: true`），反向代理的读取超时应大于排队时间与单轮执行时限之和。
- **模型服务并发**：应用侧并发上限不代表上游 LLM 服务的承载能力，多人场景请结合模型 API 限流或自建推理卡数适当下调 `ASL_MAX_CONCURRENT_TURNS`。
- **可重试故障**：Pi SDK 会在流式响应开始前对可重试网络/服务端故障最多自动重试 3 次，受单轮总超时约束。
- **命令执行限时**：实验 02 的单条 shell 命令固定 5 秒超时并限制输出体积，计入单轮时限。

## 数据备份与迁移

SQLite 开启了 WAL 模式，运行中直接复制 `.db` 文件可能导致数据不一致。需要备份 `asl-data` 卷时，请先停止容器再打包数据卷：

```bash
docker compose stop
docker run --rm -v asl-data:/data -v "$PWD":/backup debian:bookworm-slim \
  tar czf /backup/asl-data-backup.tar.gz -C /data .
docker compose start
```

> 备份文件中包含 `settings.db`（内含管理员配置的模型 API Key），请按敏感凭据妥善保管。

---

## 应用侧压测工具

`src/loadtest/` 提供内置的假模型服务与压测客户端，用于验证单机部署在多人并发下的吞吐、内存与接口延迟。压测不调用真实模型，结果仅反映应用自身开销，不代表实际模型服务吞吐。

> ⚠️ 压测脚本会修改目标实例的模型配置、开放注册、创建测试活动并批量注册压测账号，**请只在专用测试实例上运行**。

```bash
# 1. 启动假模型（默认每次调用耗时 4±1.5 秒）
node src/loadtest/fake-model.ts --latency-ms 4000

# 2. 启动压测客户端（模拟 100 名在线用户持续 120 秒）
node src/loadtest/run.ts \
  --url http://127.0.0.1:8600 \
  --admin-password <管理员密码> \
  --model-url http://<应用容器可达的假模型地址>:18777/v1 \
  --fake-model http://127.0.0.1:18777 \
  --users 100 \
  --duration-sec 120
```

常用参数：

- `--level L5`：让所有模拟用户集中在指定关卡；
- `--docker <容器名>`：压测期间同步采样容器内存和进程数；
- `--help`：查看完整参数说明。

两个脚本已包含在生产镜像内，也可直接通过 `docker exec` 在容器内执行（不带 `--docker`）。如需评估真实模型在各关卡上的调用次数与 token 消耗，请使用[模型自动化自检](model-config.md#模型自动化自检smoke)。
