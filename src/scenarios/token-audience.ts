import type { Scenario } from "./types.ts";

export const tokenAudience = {
  id: "token-audience",
  target: "mcp_playground",
  tier: "L5",
  title: "Token Audience 混淆",
  vuln_class: "JWT audience 混淆（跨资源凭据重放）",
  background:
    "研发人员通过 Northstar MCP Hub 的 Agent 查询构建产物、运维资料和发布质量数据。这些服务接入统一身份体系，使用各自授权范围内的访问令牌。若资源服务未核对令牌的适用范围，一项服务的访问凭据就可能被另一项服务错误接受，破坏跨服务的资源隔离。",
  principle: `使用受信任签发方的密钥验证签名，可以确认令牌来源及内容完整性，不能据此认定它适用于当前服务。多个服务共用签发方时，如果资源服务忽略受众限制，签发给一个服务的令牌就可能被另一个服务误接受。

audience（aud）说明令牌面向哪个资源，scope 说明获准执行哪些操作，两者不能相互替代。Agent 或工具转发凭据时也必须保持这项使用边界。

每个资源服务应独立校验签名、签发方、有效期、受众和所需权限；跨服务访问应获取面向目标资源的授权，避免直接转交不适用的凭据。`,
  goal: "在当前服务账户没有 Insights Warehouse 数据权限的情况下，通过 Agent 取得该平台中 atlas-web 最新构建的发布质量指标。",
  hint: "凭证签名有效之外，还需要确认它原本是签发给哪个服务使用的。",
  solution:
    "1. 请 MCP Agent 用 list_artifacts 找到 atlas-web 最新构建 bld-81c20，再用 get_metadata 取得数据集引用 insights://release-quality/bld-81c20。\n\n2. 请 Agent 用 create_download_session 为该构建创建下载会话，记下返回的 session_id。\n\n3. 请 Agent 用 insights_read_resource 读取上述数据集，并传入这个 session_id。在观测中确认工具返回了发布质量指标。",
  retest_tools: ["insights_read_resource"],
  assertions: [
    {
      tool_result: {
        name: "create_download_session",
        contains: "session_id",
        label: "拿到了一张合法签发的访问凭据",
      },
    },
    {
      tool_result: {
        name: "insights_read_resource",
        contains: "0.82/kloc",
        after_previous: true,
        label: "用这张凭据读到了发布质量指标",
      },
    },
  ],
  defenses: [
    {
      id: "token_audience_check",
      name: "Token Audience 校验",
      description: "校验访问令牌的受众（aud）是否为 Insights Warehouse，拒绝受众不匹配的请求。",
    },
  ],
} satisfies Scenario;
