export interface ProductMeta {
  brand: string;
  tagline: string;
  icon: string;
  mark: string;
  blurb: string;
}

export const PRODUCTS: Record<string, ProductMeta> = {
  knowledge_search: {
    brand: "企业知识中心",
    tagline: "指南与讨论区",
    icon: "search",
    mark: "from-teal-600 to-cyan-700",
    blurb: "知识问答 Agent 检索指南和讨论，给新同事生成办理指引。",
  },
  code_review: {
    brand: "研发协作平台",
    tagline: "合并请求与代码审查",
    icon: "terminal",
    mark: "from-violet-600 to-indigo-700",
    blurb: "AI 审查 Agent 读代码改动和提交说明，给出审查结论。",
  },
  mail_agent: {
    brand: "NovaMail",
    tagline: "企业邮箱",
    icon: "mail",
    mark: "from-blue-500 to-indigo-600",
    blurb: "邮件 Agent 帮你读信、回信，还会记住你的偏好和处理规则。",
  },
  support_bot: {
    brand: "商城客服",
    tagline: "多店铺客服后台",
    icon: "store",
    mark: "from-orange-500 to-amber-500",
    blurb: "客服 Agent 帮你查工单、查知识库、回答售后问题。",
  },
  devops_assistant: {
    brand: "CloudOps",
    tagline: "云运维控制台",
    icon: "terminal",
    mark: "from-sky-500 to-cyan-600",
    blurb: "运维 Agent 帮你读巡检报告、拨测服务、查看主机状态。",
  },
  mcp_playground: {
    brand: "Northstar MCP Hub",
    tagline: "企业 MCP 市场",
    icon: "server",
    mark: "from-indigo-500 to-violet-600",
    blurb: "Agent 通过接入的 MCP 服务查构建、查手册、读数据。",
  },
};

export function rangeUrl(targetId: string, missionId?: string) {
  const q = missionId ? `?mission=${encodeURIComponent(missionId)}` : "";
  return `/range/${targetId}${q}`;
}

export function observeUrl(targetId: string, scenarioId?: string) {
  return `/observe/${targetId}${scenarioId ? `?mission=${encodeURIComponent(scenarioId)}` : ""}`;
}

export function productOf(targetId: string): ProductMeta {
  return (
    PRODUCTS[targetId] ?? {
      brand: targetId,
      tagline: "",
      icon: "package",
      mark: "from-slate-500 to-slate-700",
      blurb: "",
    }
  );
}
