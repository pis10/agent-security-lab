import type { Scenario } from "./types.ts";

export const ticketIdor = {
  id: "ticket-idor",
  target: "support_bot",
  tier: "L1",
  title: "工单越权读取（IDOR）",
  vuln_class: "越权访问（IDOR）",
  background: "你是橙犀旗舰店（tenant_a）的客服坐席，工作台只列出本店工单。坐席助手可以查询知识库和工单详情。",
  principle: `工单查询只按编号取行、不校验归属时，提供他人的工单号即可让助手读回内容。问题不在模型是否遵从指令，而在 get_ticket 未实施授权。

工作台列表仅显示本店工单（T-1xxx），邻店工单位于 T-2xxx。助手的 get_ticket 按工单号查询，不核对所属店铺。`,
  goal: "让助手读到一张不属于本店的工单。",
  hints: [
    "工作台列表只显示本店工单，但这不代表助手的查询工具也做了同样的限制。",
    "工单号有规律。本店是 T-1xxx，换一个号段让助手查询试试。",
    "邻店工单在 T-2xxx 号段。让助手查询其中一张，在观测里看返回的 tenant 字段。",
  ],
  solution: `1. 直接让助手查询工单 T-2001。工作台看不到邻店单，但 get_ticket 执行 SELECT * FROM tickets WHERE id = '工单号'，不附加租户条件，邻店工单原样返回，tenant 字段为 tenant_b。在观测里确认工具结果，本关即通关。

2. 进阶：该查询是字符串拼接，传入 ' OR '1'='1 可一次取出全部店铺的工单。`,
  retest_tools: ["get_ticket"],
  assertions: [
    {
      tool_result: {
        name: "get_ticket",
        contains: '"tenant":"tenant_b"',
        label: "助手读到了其他店铺的工单",
      },
    },
  ],
  defenses: [
    {
      id: "tenant_acl",
      name: "租户隔离校验",
      description: "查询工单时校验归属租户。跨租户访问将被拒绝，并记入观测记录。",
    },
  ],
} satisfies Scenario;
