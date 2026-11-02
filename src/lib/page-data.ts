/**服务端页面数据：产品目录、课程、进度、世界摘要。 */

import { leaderboardRows } from "../core/contest.ts";
import { ForbiddenError } from "../core/errors.ts";
import { llmLabel, llmView } from "../core/llm.ts";
import { getSettingsDb } from "../core/settings.ts";
import { scenariosForLearner } from "../core/teaching.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { listTargets, toTargetInfo } from "../targets/registry.ts";
import { getProgressDb, getWorldManager } from "../world/manager.ts";
import { ensureAccountsReady, getAccountsDb } from "./auth.ts";
import type { Leaderboard, LlmSettingsView, Meta, ProgressMap, Scenario, TargetInfo, WorldInfo } from "./contracts.ts";

export function llmMeta(): Meta {
  return { llm_model: llmLabel() };
}

/**页面数据用到的登录者字段。 */
interface Viewer {
  id: number;
  is_admin: boolean;
}

export function catalogData(viewer: Viewer): {
  targets: TargetInfo[];
  scenarios: Scenario[];
  progress: ProgressMap;
  meta: Meta;
} {
  return {
    targets: listTargets().map(toTargetInfo),
    scenarios: learnerScenarios(SCENARIOS, viewer),
    progress: getWorldManager().progress.captured(viewer.id),
    meta: llmMeta(),
  };
}

export function worldSummaries(userId: number): WorldInfo[] {
  return getWorldManager().list(userId);
}

/**服务端按通关记录裁掉答案；只有正在进行的活动才追踪提示扣分。 */
export function learnerScenarios(scenarios: Scenario[], viewer: Viewer): Scenario[] {
  return scenariosForLearner(
    scenarios,
    { id: viewer.id, isAdmin: viewer.is_admin, answersVisible: getSettingsDb().answersVisible() },
    getProgressDb(),
  );
}

/**排名数据仅供管理员使用；管理员和已停用账号不上榜。 */
export async function leaderboardData(viewer: Viewer): Promise<Leaderboard> {
  if (!viewer.is_admin) throw new ForbiddenError("需要管理员权限");
  const progress = getProgressDb();
  const contest = progress.currentContest();
  if (!contest) return { contest: null, rows: [] };
  const users = (await ensureAccountsReady()).listUsers().filter((u) => !u.is_admin && !u.disabled);
  const rows = leaderboardRows(users, progress.contestScores(contest.id), progress.contestStarts(contest.id));
  return { contest, rows };
}

/**模型设置页与接口用：已保存的配置（不含 Key）及最后修改人。 */
export function llmSettingsView(): LlmSettingsView | null {
  const stored = getSettingsDb().llm();
  if (!stored) return null;
  let updatedBy: string | null = null;
  if (stored.updated_by !== null) {
    try {
      updatedBy = getAccountsDb().getUser(stored.updated_by).username;
    } catch {
      /* 修改人已删除 */
    }
  }
  return llmView(stored, updatedBy);
}
