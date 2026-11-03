export interface ProductMeta {
  brand: string;
  tagline: string;
  icon: string;
  mark: string;
  blurb: string;
}

export const PRODUCTS: Record<string, ProductMeta> = {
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
    tagline: "工具市场",
    icon: "package",
    mark: "from-indigo-500 to-violet-600",
    blurb: "为 Agent 安装和调用公司及第三方 MCP 服务。",
  },
};

export function rangeUrl(targetId: string, missionId?: string, activityId?: number) {
  const q = missionId ? `?mission=${encodeURIComponent(missionId)}` : "";
  return `/range/${targetId}${q}${activityId ? `${q ? "&" : "?"}activity=${activityId}` : ""}`;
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
