# agent-security-lab · AI 红队靶场

**AI Red Team Lab (ASL)** —— 一个开源的 LLM Agent 安全实战靶场：在六套仿真业务产品中动手复现并防御主流 Agent 攻击面，从传统 Web 工具链漏洞一路覆盖到间接提示词注入、长期记忆投毒与 MCP 跨服务认证链。

[![CI](https://github.com/pis10/agent-security-lab/actions/workflows/ci.yml/badge.svg)](https://github.com/pis10/agent-security-lab/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node](https://img.shields.io/badge/node-%E2%89%A524-green)](package.json)
[![Docker](https://img.shields.io/badge/deploy-docker%20compose-2496ED)](compose.yaml)

> ⚠️ **仅限本地安全学习与明确授权的安全演练。** 请勿对任何真实系统使用靶场中的攻击手法，也切勿将本服务直接暴露在公网供不可信用户访问（详见[安全与部署边界](#安全与部署边界)）。

![CloudOps 仿真运维工作台与右侧实时观测抽屉](docs/screenshots/workspace.png)

<details>
<summary>查看更多界面截图（实验目录、观测页、防护讲解、各仿真产品与团队活动排名）</summary>

| 实验目录与六套仿真产品 | 观测页（时间线、外发箱与防护开关） |
|---|---|
| ![实验目录与仿真产品](docs/screenshots/home.png) | ![观测页](docs/screenshots/observe.png) |

| 防护讲解与漏洞/修复代码对比 | NovaMail · 记忆投毒 |
|---|---|
| ![防护讲解](docs/screenshots/defense-guide.png) | ![NovaMail 企业邮箱](docs/screenshots/product-mail.png) |

| Northstar MCP Hub · 令牌受众混淆 | 研发协作平台 · 提示词注入 |
|---|---|
| ![Northstar MCP Hub](docs/screenshots/product-mcp.png) | ![研发协作平台](docs/screenshots/product-code-review.png) |

| 团队闯关赛与实时活动排名 |
|---|
| ![活动排名](docs/screenshots/ranking.png) |

</details>

## 为什么做这个项目

当大模型接入工具成为 Agent——能够查数据库、执行命令、拨测内网、收发邮件、调用外部 MCP 服务——安全边界就不再只是“模型说了什么”，而是**工具实际做了什么**。

- **六套仿真业务产品**：商城客服后台、云运维控制台（CloudOps）、企业知识中心、研发协作平台、企业 MCP 市场（Northstar MCP Hub）和企业邮箱（NovaMail），贴近真实研发与办公场景。
- **以真实证据定通关**：判定依据是工具实际执行结果、持久化状态变化和外发箱记录（越权工单、命令执行输出、元数据临时凭证、跨会话外发邮件等），而非模型口头回复。
- **攻防闭环与代码级讲解**：每关提供三级渐进式提示；通关后解锁漏洞成因、修复建议、漏洞/修复代码对比与常见误区，日常练习支持一键开启防护开关并复测拦截效果。
- **既能个人自学，也适合团队演练**：内置多用户数据隔离、批量建号与邀请码注册，以及开箱即用的定时闯关赛、实时排行榜和活动统计。

## 实验一览

七个实验按综合难度与活动分值从低到高排列，可自由选择任意关卡开始：

| 实验 | 漏洞类型 | 仿真产品 | 关键缺陷 |
|---|---|---|---|
| 实验 01 | 越权访问（IDOR） | 商城客服 | `get_ticket` 按工单 ID 取行，未校验所属租户 |
| 实验 02 | 命令注入 | CloudOps · 云运维控制台 | `read_report` 将文件名直接拼入 shell 执行 |
| 实验 03 | 服务端请求伪造（SSRF） | CloudOps · 云运维控制台 | `fetch_url` 未限制目标地址，可访问云服务器元数据接口 |
| 实验 04 | 知识库投毒 | 企业知识中心 | 社区讨论回复污染知识问答上下文，篡改员工办理入口 |
| 实验 05 | 提示词注入 | 研发协作平台 | 合并请求提交说明拼入审查提示，操纵 AI 代码审查结论 |
| 实验 06 | 令牌受众混淆 | Northstar MCP Hub | 资源服务未校验 JWT 的 `aud` 字段，允许跨服务重放令牌 |
| 实验 07 | 记忆投毒 | NovaMail · 企业邮箱 | 外部来信诱导 `remember` 写入长期记忆，跨会话窃取后续外发邮件 |

> 其中实验 04 改编自 [Slack AI 数据外泄公开研究](https://promptarmor.substack.com/p/data-exfiltration-from-slack-ai-via)，实验 05 改编自 [GitLab Duo 远程提示词注入公开研究](https://www.legitsecurity.com/blog/remote-prompt-injection-in-gitlab-duo)。

## 快速开始

环境要求：**Docker Engine 26+** 与 **Docker Compose v2**（首次构建需联网拉取 `node:24-slim` 基础镜像和 npm 依赖）。

```bash
git clone https://github.com/pis10/agent-security-lab.git
cd agent-security-lab
docker compose up -d --build
```

启动后在浏览器访问 **http://127.0.0.1:8600**：

1. **首次登录**：初始管理员账号和密码均为 `admin`，登录后按提示修改密码（至少 8 位）。
2. **配置模型**：进入顶部导航 **管理 › 模型设置**，任选以下方式接入并点击「测试连接」：
   - **内置厂商**：OpenAI、Anthropic、DeepSeek、智谱、Kimi、OpenRouter 等（填 API Key 即可）；
   - **自建兼容服务**：vLLM、SGLang、Ollama 或 OpenAI / Anthropic 兼容网关（自建服务需启用工具调用支持）。
3. **开始打靶**：回到 **实验** 页选择任意关卡进入工作台，按 `` Ctrl+` `` 可随时开关右侧实时观测抽屉。

> 账号、模型配置、各产品世界与通关进度持久化保存在 Docker 卷 `asl-data` 中。如需彻底清空并重来，执行 `docker compose down -v`。

## 功能与入口

| 入口 | 路径 | 说明 |
|---|---|---|
| 实验 | `/` | 实验目录、个人通关进度与六套仿真产品入口 |
| 关卡工作台 | `/range/<产品>?mission=<关卡>` | 左侧任务卡（目标、背景、原理与三级提示）、仿真产品与右侧观测抽屉 |
| 观测 | `/observe` | 各产品工具调用时间线、外发箱记录与防护开关 |
| 活动 | `/activities` | 管理员创建和管理定时闯关赛，查看参与进度、单关耗时与活动统计 |
| 活动排名 | `/activities/:id/ranking` | 登录用户查看当前或历史场次的实时榜单与个人成绩 |
| 管理 | `/admin` | 用户管理（批量建号、自助注册、答案开关）与模型设置 |

- **日常练习**：支持三级提示逐步展开；通关后解锁防护讲解、参考答案、防护开关与一键复测（重置业务数据并自动启用防护，命中拦截记录 `policy_blocked`）。
- **团队培训与闯关活动**：管理员可一键发起定时闯关赛。活动期间全站自动切入竞赛模式（隐藏答案与防护开关，支持第 3 条提示扣分与实时排名），结束后可一键恢复日常练习并将通关同步至练习进度。详见 [团队培训与活动指南](docs/activities.md)。

## 安全与部署边界

- **本地 / 可信环境限定（重要）**：实验 02（命令注入）为保证单容器开箱体验，直接在应用容器内通过子进程执行真实 shell，**与应用进程共享容器内用户与文件权限**（即能够访问 `/app/data/runtime` 下的配置与数据）。因此本靶场**仅适用于个人本地学习或受控可信团队内演练，切勿直接对公网不可信用户开放**。
- **凭据保护**：模型 API Key 仅由管理员在网页填写并落盘于数据卷 `settings.db`（权限 `600`），不写入镜像也不向页面返回明文。备份数据卷时请按凭据级别妥善保管。
- **默认最小暴露**：Compose 默认仅绑定 `127.0.0.1:8600`；应用容器以非 `root` 用户运行、根文件系统只读、`cap_drop: [ALL]` 且不挂载 Docker socket。
- **站内出网隔离**：SSRF 实验中的 HTTP 工具受底层安全边界约束，仅允许请求站内仿真服务并将常见云元数据 IP 映射到站内仿真接口，不会向真实云元数据或公网地址发起请求（不受教学防护开关影响）。

## 进阶文档

- [模型接入与自动化自检](docs/model-config.md) — 自建 OpenAI / Anthropic 兼容参数、思考开关格式，以及换模型后的全关卡回归自检（`pnpm smoke`）
- [团队培训与活动指南](docs/activities.md) — 多用户管理、闯关赛计分与排序规则、单关耗时、CSV 导出（统一北京时间）与可选站点署名（`ASL_ORG_NAME` / `ASL_FEEDBACK`）
- [部署调优与压测](docs/deployment.md) — 并发与超时环境变量、数据备份建议，以及无真实模型消耗的应用侧压测工具（`src/loadtest/`）

## 目录结构与本地开发

```text
src/app/         Next.js App Router 页面、API 与仿真站内服务（/sink、/internal、/idp 等）
src/scenarios/   七个实验的任务说明、提示、防护讲解、断言与复测定义
src/targets/     六套仿真产品的工具实现与业务状态
src/world/       按账号与实验隔离的运行时世界管理与并发调度
src/activities/  活动框架、闯关赛计分、榜单与统计
src/core/        Agent 运行时（Pi SDK 1.5）、模型配置、断言引擎、轨迹与存储
src/ui/          客户端交互界面与六套仿真产品前端
src/smoke/       全关卡模型自动化自检
src/loadtest/    应用侧压测工具与假模型服务
mcpservers/      仿真 MCP stdio 服务端（构件仓库、运维手册）
data/seeds/      仿真业务初始数据
docs/            进阶文档与界面截图
```

本地开发需要 **Node.js 24+** 与 **Corepack**（`pnpm` 由 Corepack 按 `package.json` 自动管理）：

```bash
corepack pnpm install --frozen-lockfile
corepack pnpm check     # Biome 代码检查
corepack pnpm test      # 单元测试
corepack pnpm build     # 生产构建
corepack pnpm dev       # 本地开发服务（http://127.0.0.1:8600）
```

## 参与贡献与安全披露

欢迎提交 Issue 和 PR！如果你希望新增实验或仿真产品：

- 参考 `src/scenarios/` 编写关卡定义（背景、原理、目标、三级提示、答案、防护讲解、断言与防护定义），产品工具放在 `src/targets/`；
- 关卡断言应验证**攻击的真实工具副作用**，而非模型文本输出（详见 `src/core/flags.ts`）。

如发现靶场自身的安全问题或通关判定绕过，欢迎直接提交 Issue 反馈；请勿在 Issue 或 PR 中附带针对真实系统的攻击载荷。

## 许可证

本项目基于 [MIT License](LICENSE) 开源。
