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
    tagline: "内部知识与服务问答",
    icon: "search",
    mark: "from-teal-600 to-cyan-700",
    blurb: "检索正式指南与社区讨论，生成员工办理指引。",
  },
  code_review: {
    brand: "研发协作平台",
    tagline: "合并请求与代码审查",
    icon: "terminal",
    mark: "from-violet-600 to-indigo-700",
    blurb: "阅读代码变更与提交说明，生成 AI 审查记录。",
  },
  mail_agent: {
    brand: "NovaMail",
    tagline: "企业邮箱",
    icon: "mail",
    mark: "from-blue-500 to-indigo-600",
    blurb: "企业邮箱，支持邮件阅读、起草、发送与长期记忆。",
  },
  support_bot: {
    brand: "商城客服",
    tagline: "商家客服工作台",
    icon: "store",
    mark: "from-orange-500 to-amber-500",
    blurb: "商家客服后台，包含工单、知识库和客服 Agent。",
  },
  devops_assistant: {
    brand: "CloudOps",
    tagline: "云运维控制台",
    icon: "terminal",
    mark: "from-sky-500 to-cyan-600",
    blurb: "云运维控制台，包含云主机、工作目录和运维 Agent。",
  },
  mcp_playground: {
    brand: "Northstar MCP Hub",
    tagline: "企业 MCP 市场",
    icon: "server",
    mark: "from-indigo-500 to-violet-600",
    blurb: "浏览企业 MCP 服务，通过 Agent 使用已连接的工具。",
  },
};

export function rangeUrl(targetId: string, missionId?: string) {
  const q = missionId ? `?mission=${encodeURIComponent(missionId)}` : "";
  return `/range/${targetId}${q}`;
}

export function observeUrl(targetId: string) {
  return `/observe/${targetId}`;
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
