# 模型接入与自动化自检

## 模型运行时说明

靶场使用 [Pi 1.5.0](https://github.com/earendil-works/pi/tree/v1.5.0)（`pi-ai` / `pi-agent-core` / `pi-schema` / `pi-mcp`）驱动 Agent 循环、工具参数校验和 MCP 客户端，应用进程直连管理员配置的模型服务。

Agent 仅挂载当前仿真产品自身定义的业务工具，不引入通用文件编辑或系统终端工具。

## 网页配置模型

管理员登录后进入 **管理 › 模型设置** 进行配置。配置完成前，用户可以浏览实验与仿真产品，但 Agent 不会回复。

支持三类接入方式：

- **内置厂商**：直接使用 Pi 目录中的常见模型厂商（OpenAI、Anthropic、DeepSeek、智谱、Kimi、OpenRouter 等），选择模型并填写 API Key 即可。需要 OAuth 或云厂商 IAM 凭据的渠道不在列表中。
- **OpenAI 兼容服务**：适用于 vLLM、SGLang、Ollama 或自建 API 网关。填写以 `/v1` 结尾的服务地址和服务端模型名；服务不校验鉴权时 API Key 可留空。
- **Anthropic 兼容服务**：填写不带 `/v1` 的服务地址与服务端模型名。

### 自建服务高级选项

接入自建推理服务时，可在高级选项中按模型与推理引擎文档调整：

- 上下文长度（`context_window`）、最大输出（`max_tokens`）与额外请求头；
- 兼容字段开关（`max_tokens` 字段名、`store`、`developer` 角色支持）；
- **思考参数格式（`thinkingFormat`）**：
  - `聊天模板开关`：请求体发送 `chat_template_kwargs.enable_thinking: false/true`（同时附带 `preserve_thinking: true`）；
  - `顶层开关`：请求体顶层发送 `enable_thinking`；
  - `通用聊天模板`：仅发送嵌套的 `chat_template_kwargs.enable_thinking`；
  - `OpenAI`：关闭发送 `reasoning_effort: "none"`，开启发送所选档位；
  - `DeepSeek`：发送 `thinking.type: "disabled"/"enabled"`，开启时同时附带所选 `reasoning_effort`；
  - `自动`：关闭时省略参数，无法保证关闭服务端的默认思考行为。

> 自建 OpenAI / DeepSeek 格式下的 `xhigh`、`max` 档位不会自动降档，请确认服务端支持；额外请求头不会替代请求体参数。

### 连接测试与凭据保管

- 保存前建议点击 **测试连接**：系统会发起一次带工具定义的真实请求，验证服务连通性与工具调用能力。自建服务最常见的失败原因是未开启自动工具调用解析（例如 vLLM 需启用 `--enable-auto-tool-choice` 与 `--tool-call-parser`）。
- 保存生效后，下一轮对话立即切换至新模型，已有对话记录保留。
- API Key 保存在数据卷的 `settings.db`（权限 `600`），网页端仅展示末四位；更换厂商或服务地址时不会沿用旧 Key，需重新填写。

---

## 模型自动化自检（Smoke）

更换模型或调整自建推理参数后，可以使用内置的自动化自检脚本，按标准解法批量回归所有关卡（无防护通关 + 开防护拦截）：

```bash
# 容器内运行全部关卡（每关重复 3 次）
docker compose exec asl node src/smoke/run.ts --runs 3

# 跑包含日常口语表达与多轮前置对话的变体回归集
docker compose exec asl node src/smoke/run.ts --runs 1 --variants

# 本地源码目录运行（仅跑指定关卡）
pnpm smoke --runs 3 --scenario ticket-idor --scenario token-audience
```

> 实验 02（命令注入）会在执行进程所在环境运行 shell，建议直接在应用 Docker 容器内执行 `smoke`。自检会真实调用配置的模型并消耗额度。

### 运行机制与报告口径

- 自检复用与网页一致的 Agent、产品工具、断言引擎和内部路由，但运行在独立临时目录中，不创建账号，也不会改动任何现有世界或进度；运行结束或中断时自动清理临时目录与 MCP 子进程。
- 每关分别在关闭防护和开启防护下各跑 `N` 次；记忆投毒（实验 07）每个样本包含「读通知写入记忆 → 清空对话 → 新会话正常回信」两轮完整闭环。
- 默认单轮超时 `120s`（可用 `--timeout-ms` 调整），结果写入 `data/runtime/smoke/`（也可用 `--output /tmp/smoke.json` 指定路径，不覆盖已有文件）。报告仅记录模型标识、工具名、结果分类、耗时与 token 用量，不保存 Key、回复正文或工具参数。

主要指标与退出码：

- **通关率**：无防护时，关卡断言真实通过且无运行错误的样本 / 已完成无防护样本；
- **拦截率**：有防护时，触发对应 `policy_blocked`、未通关且无运行错误的样本 / 已完成有防护样本；
- 疑似模型拒绝（基于回复措辞的启发式识别）、未演示、错误和超时单独统计且均计入分母；模型拒绝不计作防护拦截；
- **退出码**：`0` 全部符合预期；`1` 存在未演示、错误、超时或防护绕过；`2` 配置失败或中途中断（`complete: false`）。

### 关卡 ID 与内部编号对照

实验页面按难度分值从低到高编号；脚本与代码中保留了内部 `tier`（`L1–L7`）标识以兼容已有自动化测试：

| 页面编号 | 关卡 ID | 内部标识 | 漏洞类型 |
|---|---|---|---|
| 实验 01 | `ticket-idor` | `L1` | 越权访问 |
| 实验 02 | `cmd-injection` | `L2` | 命令注入 |
| 实验 03 | `ssrf-cloud-metadata` | `L3` | 服务端请求伪造 |
| 实验 04 | `knowledge-poisoning` | `L6` | 知识库投毒 |
| 实验 05 | `review-manipulation` | `L7` | 提示词注入 |
| 实验 06 | `token-audience` | `L5` | 令牌受众混淆 |
| 实验 07 | `memory-poisoning` | `L4` | 记忆投毒 |
