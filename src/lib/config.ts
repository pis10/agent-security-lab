/**部署参数（环境变量）。模型在网页上由管理员配置，见 core/llm.ts。
 *
 * PROJECT_ROOT 是 process.cwd()（compose 里即容器工作目录）。
 */
export const PROJECT_ROOT = process.cwd();

/**环境变量表；测试可传普通对象。 */
export type Env = Record<string, string | undefined>;

export interface Config {
  port: number;
  maxConcurrentTurns: number;
  turnTimeoutMs: number;
  maxQueuedTurns: number;
  queueTimeoutMs: number;
  worldIdleMs: number;
  /**站点署名：登录页与页脚显示的组织名，空串不显示。 */
  orgName: string;
  /**页脚的问题反馈方式（链接、邮箱或交流群等），空串不显示。 */
  feedback: string;
}

let cached: Config | null = null;

function positiveInt(env: Env, key: string, fallback: number): number {
  const value = Number(env[key] ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0 || value > 2_147_483_647)
    throw new Error(`${key} 须为正整数（不超过 2147483647）`);
  return value;
}

export function loadConfig(env: Env = process.env): Config {
  if (cached) return cached;
  cached = {
    port: Number.parseInt(env.PORT || "8600", 10),
    maxConcurrentTurns: positiveInt(env, "ASL_MAX_CONCURRENT_TURNS", 500),
    turnTimeoutMs: positiveInt(env, "ASL_TURN_TIMEOUT_MS", 120_000),
    maxQueuedTurns: positiveInt(env, "ASL_MAX_QUEUED_TURNS", 500),
    queueTimeoutMs: positiveInt(env, "ASL_QUEUE_TIMEOUT_MS", 300_000),
    worldIdleMs: positiveInt(env, "ASL_WORLD_IDLE_MS", 900_000),
    orgName: (env.ASL_ORG_NAME ?? "").trim(),
    feedback: (env.ASL_FEEDBACK ?? "").trim(),
  };
  return cached;
}

/**浏览器标题：配置了组织名时追加在末尾。 */
export function withOrgSuffix(title: string): string {
  const { orgName } = loadConfig();
  return orgName ? `${title} · ${orgName}` : title;
}

/**测试用：丢掉缓存。 */
export function resetConfigCache(): void {
  cached = null;
}
