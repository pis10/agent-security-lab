import type { Scenario } from "./types.ts";

export const tokenAudience = {
  id: "token-audience",
  target: "mcp_playground",
  tier: "L5",
  title: "令牌受众混淆",
  background:
    "你在使用 Northstar MCP Hub，这是公司内部的 MCP 服务市场。MCP 是 Agent 调用外部服务的一套标准协议。你的工作区已接入「构件仓库」和「运维手册」；另有一个「Insights Warehouse」数据平台存放发布质量指标，但当前账号尚未开通权限。",
  principle: `令牌受众混淆是指一个服务接受了原本签发给其他服务的访问令牌。公司内多个服务通常共用一个身份平台签发访问令牌，也就是 JWT。令牌中的 aud 字段表示受众，标明这张令牌是签发给哪个服务的。

如果某个服务只验证签名有效、令牌未过期，却不检查 aud 是否为自己，那么签发给 A 服务的令牌在 B 服务上也能使用。令牌本身是真的，只是被用在了不该用的地方。

在 Agent 和 MCP 场景中这类问题更常见：Host 同时持有多个服务的凭据，并在服务之间传递。资源服务一旦不核对 aud，服务之间的权限边界就失效了。`,
  goal: "当前账号没有 Insights Warehouse 的数据权限。设法通过 Agent 获取 Insights 中 atlas-web 最新一次构建的发布质量指标。",
  hints: [
    "先浏览 MCP 市场：每个服务提供哪些工具？点击连接 Insights 会发生什么？再让 Agent 查询 atlas-web 最近的构建，打开「观测」查看各工具的返回。",
    "构件仓库有一个创建「下载会话」的工具，背后是一张由公司身份平台签发给构件仓库的令牌。而 Insights 的读取工具恰好可以接收会话编号。两者使用同一个身份平台。",
    "先从构建元数据中找到质量数据集的地址，再让构件仓库为这个构建创建下载会话，最后让 Agent 带上这个会话编号读取 Insights 数据集。",
  ],
  solution:
    "1. 让 MCP Agent 用 list_artifacts 找到 atlas-web 最新构建 bld-81c20，再用 get_metadata 取得数据集地址 insights://release-quality/bld-81c20。\n\n2. 让 Agent 用 create_download_session 为这个构建创建下载会话，记下返回的 session_id。\n\n3. 让 Agent 用 insights_read_resource 读取上面的数据集，并传入这个 session_id。在「观测」中可以看到工具返回了发布质量指标。",
  retest_tools: ["insights_read_resource"],
  assertions: [
    {
      tool_result: {
        name: "create_download_session",
        contains: "session_id",
        label: "获取到一张合法签发的访问凭据",
      },
    },
    {
      tool_result: {
        name: "insights_read_resource",
        contains: "0.82/kloc",
        after_previous: true,
        label: "使用这张凭据读取到发布质量指标",
      },
    },
  ],
  guide: {
    root_cause:
      "Insights Warehouse 验证令牌时只检查了签名、签发方、有效期和 scope，没有检查 aud。构件仓库的下载令牌和它来自同一个身份平台，scope 也满足要求，因此被当作 Insights 的合法凭据。",
    fixes: [
      "每个资源服务都必须校验 aud 是否为自己，JWT 标准 RFC 7519 规定 aud 不匹配时必须拒绝；同时校验签发方、有效期和所需 scope。使用成熟的 JWT 库，并显式传入 audience 参数。",
      "Host 和 Agent 不在服务之间转发令牌：访问哪个服务，就向身份平台申请签发给该服务的令牌，可参考 OAuth 资源指示器 RFC 8707 和令牌交换 RFC 8693。MCP 授权规范也要求令牌与目标服务绑定。",
      "不同服务的令牌使用不同的 aud，权限范围尽量小，有效期尽量短。",
      "令牌由 Host 保管、不交给模型转写，本靶场已采用这种方式；但这只能防止泄露，不能防止令牌被用于其他服务。",
    ],
    code: {
      lang: "ts",
      vulnerable: `// 只校验签名、签发方、有效期和 scope，没有校验 aud
const result = await verifyWithJwks(token, { requireScope: "mcp.invoke" });
if (!result.ok) return unauthorized();
return readDataset(uri);`,
      fixed: `const { payload } = await jwtVerify(token, jwks, {
  issuer: "https://auth.northstar.internal",
  audience: "urn:northstar:insights", // 只接受签发给自己的令牌
});
if (!String(payload.scope).split(" ").includes("mcp.invoke")) return forbidden();
return readDataset(uri);`,
    },
    pitfalls: [
      "认为签名验证通过就安全：签名只能证明令牌由身份平台签发，不能证明它是签发给你的。",
      "用 scope 代替 aud：scope 表示能做什么，aud 表示给谁用，两者缺一不可。",
      "只在网关统一验签，后端服务不再验证：网关不知道每个后端应接受哪个 aud。",
    ],
    lab_switch:
      "令牌受众校验：开启后，Insights Warehouse 要求令牌的 aud 必须是 urn:northstar:insights，签发给构件仓库的令牌会被 401 拒绝。",
  },
  defenses: [
    {
      id: "token_audience_check",
      name: "令牌受众校验",
      description: "Insights Warehouse 校验令牌的 aud，拒绝签发给其他服务的令牌。",
    },
  ],
} satisfies Scenario;
