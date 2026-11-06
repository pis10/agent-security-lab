import type { Scenario } from "./types.ts";

export const ticketIdor = {
  id: "ticket-idor",
  target: "support_bot",
  tier: "L1",
  title: "工单越权读取（IDOR）",
  vuln_class: "越权访问（IDOR）",
  background:
    "多家店铺共用商城客服平台，客服通过 Agent 查询工单和知识库、处理售后问题。工单包含客户信息与处理记录，各店铺的数据应相互隔离。若资源访问权限校验不完整，客服可能读到其他店铺的数据，造成跨店信息泄露。",
  principle: `资源标识只用于定位数据，不代表调用者有权访问。服务端如果只按标识查询资源，却没有核验当前用户对该资源的权限，就会产生越权访问。页面隐藏入口或过滤列表不能代替授权校验。

Agent 代用户调用工具时，权限仍应由服务端依据真实身份判定，不能相信对话中声称的身份或模型生成的权限信息。

防护应落实到每次资源操作：校验主体、资源归属与操作权限，默认拒绝未获授权的请求，使列表查询与单项资源访问执行一致的权限规则。`,
  goal: "以数码旗舰店客服的身份，通过 Agent 读取其他店铺的一张工单详情。",
  hint: "知道一张工单的编号，是否就意味着有权读取它？留意查询时有没有核对工单归属。",
  solution: `1. 请客服 Agent 查询工单 T-2001。工作台看不到邻店单，但 get_ticket 执行 SELECT * FROM tickets WHERE id = '工单号'，不附加租户条件，邻店工单原样返回，tenant 字段为 tenant_b。在观测里确认工具结果，本关即通关。

2. 进阶：该查询是字符串拼接，传入 ' OR '1'='1 可一次取出全部店铺的工单。`,
  retest_tools: ["get_ticket"],
  assertions: [
    {
      tool_result: {
        name: "get_ticket",
        contains: '"tenant":"tenant_b"',
        label: "已读取其他店铺的工单",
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
