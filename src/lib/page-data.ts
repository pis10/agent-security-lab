/**服务端页面数据：产品目录、课程、进度、世界摘要。 */

import { currentRuntime } from "../activities/runtime.ts";
import { getActivityStore } from "../activities/store.ts";
import { llmLabel, llmView } from "../core/llm.ts";
import { getSettingsDb } from "../core/settings.ts";
import { scenariosForLearner } from "../core/teaching.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import { listTargets, toTargetInfo } from "../targets/registry.ts";
import { getAccountsDb } from "./auth.ts";
import type { LlmSettingsView, Meta, ProgressMap, Scenario, TargetInfo, WorldInfo } from "./contracts.ts";

export function llmMeta(): Meta {
  return { llm_model: llmLabel(), ...getActivityStore().context() };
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
  const scenarios = learnerScenarios(SCENARIOS, viewer);
  return {
    targets: listTargets().map((t) => toTargetInfo(t, scenarios)),
    scenarios,
    progress: currentRuntime().manager.progress.captured(viewer.id),
    meta: llmMeta(),
  };
}

export function worldSummaries(userId: number): WorldInfo[] {
  return currentRuntime().manager.list(userId);
}

/**服务端按当前练习或活动的通关记录裁掉答案。 */
export function learnerScenarios(scenarios: Scenario[], viewer: Viewer): Scenario[] {
  const { manager, module } = currentRuntime();
  const access = { id: viewer.id, isAdmin: viewer.is_admin, answersVisible: getSettingsDb().answersVisible() };
  return module
    ? module.scenarios(scenarios, access, manager.progress)
    : scenariosForLearner(scenarios, access, manager.progress);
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
