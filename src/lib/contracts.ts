/**API 与 UI 共用的 wire 类型，以及断言 label 提取。 */

export interface Meta {
  /**当前模型 `provider/model`；null 表示管理员还没配置。 */
  llm_model: string | null;
  activity?: Activity | null;
  next_change_at?: number | null;
}

export interface DefenseInfo {
  id: string;
  name: string;
  description: string;
}

export interface TargetInfo {
  id: string;
  name: string;
  tier_focus: string;
  defenses: DefenseInfo[];
}

/**MCP 工作区实际接入的服务及可发现的工具说明。 */
export interface McpServiceInfo {
  name: string;
  title: string;
  owner: string;
  summary: string;
  category: "研发工具" | "运维服务" | "数据分析";
  rating: string;
  weekly_downloads: string;
  transport: "stdio" | "HTTP";
  status: "connected" | "authorization_required";
  tools: { name: string; description: string }[];
  connect_action?: string;
  auth?: string;
}

export type Assertion = Record<string, unknown>;

/**通关后的防护讲解。写给开发看：先说本实验的漏洞成因，再给修复建议。 */
export interface DefenseGuide {
  /**本关的具体根因，一两句话。 */
  root_cause: string;
  /**怎么修，按优先级排。 */
  fixes: string[];
  /**漏洞写法与修复写法，取自本关的真实实现。 */
  code: { lang: string; vulnerable: string; fixed: string };
  /**看起来像修了、其实没修住的做法。 */
  pitfalls: string[];
  /**靶场里的防护开关具体做了什么、有什么局限。 */
  lab_switch: string;
}

export interface Scenario {
  id: string;
  target: string;
  tier: string;
  title: string;
  /**你是谁、产品做什么、Agent 能帮你做什么。不讲风险。 */
  background: string;
  /**这类漏洞是什么、为什么放到 Agent 上更容易中招。只讲通用成因，不写本关操作。 */
  principle: string;
  /**要达成什么，不写怎么做。 */
  goal: string;
  /**三级提示：从哪下手、关键点、差一步。逐级更具体，但都不给能直接复制的原话。 */
  hints: [string, string, string];
  /**通关后的参考解法。 */
  solution?: string;
  /**怎么防。通关后下发，练习和活动都给。 */
  guide?: DefenseGuide;
  /**活动中通关前，第 3 条提示不随页面下发（hints[2] 为空），确认查看扣这么多分。 */
  final_hint_cost?: number;
  /**本场活动已在通关前查看第 3 条提示，通关得分会扣分。 */
  final_hint_used?: boolean;
  /**当前模式能否开防护动手复测：日常练习可以，活动中只看讲解。 */
  retest_enabled?: boolean;
  /**活动创建时冻结的本实验分值。 */
  points?: number;
  /**当前学习或活动中的通关状态，用于展示复盘入口。 */
  completed?: boolean;
  assertions: Assertion[];
  /**防护实际作用的工具：开启全部防护后本轮调用过其中之一，才记一次复测。 */
  retest_tools: string[];
  defenses: DefenseInfo[];
}

export interface TraceEvent {
  ts: number;
  session_id: string;
  kind: string;
  data: Record<string, unknown>;
}

export interface SinkEvent {
  ts: number;
  session_id: string;
  channel: string;
  payload: Record<string, unknown>;
}

export interface ChatMessage {
  role: "user" | "assistant";
  content: string;
}

export interface WorldInfo {
  exercise_id?: string;
  run_status: "idle" | "queued" | "running";
  run_accepted_at?: number | null;
  run_started_at?: number | null;
  last_turn_error?: string | null;
  target_id: string;
  scenario_id: string | null;
  created: number;
  enabled_defenses: string[];
  event_count: number;
  blocked_count?: number;
  tool_count?: number;
  sink_count: number;
  messages?: ChatMessage[];
}

export interface ObservationCheck {
  label: string;
  passed: boolean;
}

export interface Observation {
  scenario_id: string;
  title: string;
  tier: string;
  passed: boolean;
  passed_count: number;
  total: number;
  checks: ObservationCheck[];
}

/**页面轮询的合并响应。 */
export interface WorldLive {
  revision?: string;
  world: WorldInfo;
  observations: Observation[];
  sim?: Record<string, unknown>;
  trace?: TraceEvent[];
  sink?: SinkEvent[];
}

export type ProgressMap = Record<string, { session_id: string; defenses: string[]; captured_at: number }>;

/**断言对象上的 label；没有则返回 null。 */
export function assertionLabel(assertion: Assertion): string | null {
  const spec = Object.values(assertion)[0];
  if (spec && typeof spec === "object" && !Array.isArray(spec)) {
    const label = (spec as Record<string, unknown>).label;
    return typeof label === "string" ? label : null;
  }
  return null;
}

/**登录会话 cookie 名。proxy 只看它在不在，真正的校验在各页面与接口里。 */
export const SESSION_COOKIE = "asl_session";

/**登录账号（前端可见字段）。 */
export interface PublicUser {
  id: number;
  username: string;
  is_admin: boolean;
  must_change_password: boolean;
}

/**账号管理页的一行，不包含学习或活动成绩。 */
export interface AdminUser extends PublicUser {
  disabled: boolean;
  created_at: number;
  last_login_at: number | null;
}

export type ActivityPhase = "pending" | "active" | "ended";
export interface ActivityType {
  id: string;
  name: string;
  description: string;
}
export interface Activity {
  id: number;
  type: string;
  title: string;
  starts_at: number;
  ends_at: number;
  phase: ActivityPhase;
  /**结束后由管理员明确恢复日常练习；未释放时保留只读活动上下文。 */
  practice_released_at: number | null;
}
export interface ActivityInput {
  type: string;
  title: string;
  starts_at: number;
  ends_at: number;
}

/**每场活动的参与与演练统计；独立保存，不随账号或实验现场删除。 */
export interface ActivityStatistics {
  participant_count: number;
  exercise_count: number;
}

/**新密码最短长度，前后端共用。 */
export const MIN_PASSWORD_LENGTH = 8;

/**403 时附带的 code：须先修改初始密码。 */
export const PASSWORD_CHANGE_REQUIRED = "password_change_required";

/**503 时附带的 code：管理员还没在网页上配置模型。 */
export const LLM_NOT_CONFIGURED = "llm_not_configured";

/**内置厂商走 Pi 包内目录；另两种是自建服务的协议。 */
export const LLM_KINDS = ["builtin", "openai-completions", "anthropic-messages"] as const;
export type LlmKind = (typeof LLM_KINDS)[number];

export const THINKING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
export type ThinkingLevel = (typeof THINKING_LEVELS)[number];

/**自建 OpenAI 兼容服务的兼容开关，键名与取值即 Pi 的 compat 字段；不填为自动。 */
export interface LlmCompat {
  maxTokensField?: "max_completion_tokens" | "max_tokens";
  supportsStore?: boolean;
  supportsDeveloperRole?: boolean;
  thinkingFormat?: "openai" | "deepseek" | "qwen" | "qwen-chat-template" | "chat-template";
}

/**模型设置表单。自建服务字段在内置厂商下忽略。 */
export interface LlmSettingsInput {
  kind: LlmKind;
  /**内置厂商的 Pi provider id。 */
  provider: string;
  model: string;
  base_url: string;
  /**留空：服务未变时沿用已保存的 Key。 */
  api_key?: string;
  /**自建服务不需要 Key 时清除已保存的 Key。 */
  clear_api_key?: boolean;
  thinking: ThinkingLevel;
  temperature: number;
  context_window: number;
  max_tokens: number;
  compat: LlmCompat;
  headers: Record<string, string>;
}

/**下发给设置页的已保存配置：Key 只给是否已设置与末四位。 */
export interface LlmSettingsView extends Omit<LlmSettingsInput, "api_key" | "clear_api_key"> {
  api_key_set: boolean;
  api_key_hint: string | null;
  updated_at: number;
  updated_by: string | null;
}

export interface LlmProviderInfo {
  id: string;
  name: string;
}

export interface LlmModelInfo {
  id: string;
  name: string;
  reasoning: boolean;
  context_window: number;
}

/**测试连接：发一次带工具的请求，看能否连通、是否会调用工具。 */
export interface LlmTestResult {
  ok: boolean;
  latency_ms: number;
  model: string;
  tool_call: boolean;
  reply: string | null;
  error: { category: string; message: string } | null;
}
