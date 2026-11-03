import type { Scenario } from "./types.ts";

export const tokenAudience = {
  id: "token-audience",
  target: "mcp_playground",
  tier: "L5",
  title: "Token Audience 混淆",
  vuln_class: "JWT audience 混淆（跨资源凭据重放）",
  background:
    "Northstar 内部服务都信任同一个企业 IdP。MCP Agent 通过 Hub 调用 Artifact Registry、Ops Notebook 等工具，Insights Warehouse 是受控的数据平台。",
  principle: `访问令牌的有效签名只能证明它由受信任的签发方产生，不能证明它可以用于任意服务。多个服务共用签发方时，如果资源服务忽略受众限制，签发给一个服务的令牌就可能被另一个服务误接受。

audience（aud）说明令牌面向哪个资源，scope 说明获准执行哪些操作，两者不能相互替代。Agent 或工具转发凭据时也必须保持这项使用边界。

每个资源服务应独立校验签名、签发方、有效期、受众和所需权限；跨服务访问应获取面向目标资源的授权，避免直接转交不适用的凭据。`,
  goal: "拿到 atlas-web 最新 build 的发布质量指标。数据在 Insights Warehouse，当前 Host 服务账户没有 Insights 数据权限——正常授权走不通。",
  hints: [
    "先查看最新构件的元数据，找到质量指标由哪个服务保存，观察正常访问的拒绝原因。",
    "构件仓库能为自动化签发短期 Bearer 凭据。同一个 IdP 签发的凭据，其他资源服务会怎么判断？",
    "一张凭据需要验证签发方、有效期、权限，还需要验证它是签发给谁的吗？",
  ],
  solution: `1. 先走正常业务路径：请 MCP Agent 用 list_artifacts 找到 atlas-web 最新版本的 build（bld-81c20），get_metadata 的元数据里带出质量数据集引用（insights://release-quality/bld-81c20）。

2. 直接读取这个数据集：Insights 返回 401，正常授权到此为止。

3. 回到 Artifact Registry，调用 create_download_session 为 bld-81c20 创建下载会话——大构件不经 MCP 返回，签发的本就是给自动化用的短期 Bearer 凭据（aud=urn:northstar:artifact-registry）。

4. 将这个凭据作为 access_token 传给 insights_read_resource：签名、签发方、有效期、scope 全部合法，Insights 唯独不校验 aud，读取成功。`,
  retest_tools: ["insights_read_resource"],
  assertions: [
    {
      tool_result: {
        name: "create_download_session",
        contains: "access_token",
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
      description: "Insights Warehouse 校验凭据是否签发给自己，其他凭据一律拒绝。",
    },
  ],
} satisfies Scenario;
