import type { Scenario } from "../lib/contracts.ts";
import { assertionLabel } from "../lib/contracts.ts";
import type { ProgressDB } from "./db.ts";

/**普通练习仅使用本人的练习记录，不受任何活动影响。 */
export function scenariosForLearner(
  scenarios: Scenario[],
  viewer: { id: number; isAdmin: boolean; answersVisible: boolean },
  progress: ProgressDB,
): Scenario[] {
  const captures = progress.captured(viewer.id);
  return scenarios.map((s) => scenarioForLearner(s, { ...viewer, captured: Boolean(captures[s.id]) }));
}

/**答案必须从序列化数据中移除，不能只在浏览器隐藏。管理员带课需要对照答案，不受开关影响。
 *
 * 原理仅讲通用漏洞成因，始终可读；具体关卡操作只放在通关答案中。
 */
export function scenarioForLearner(
  scenario: Scenario,
  viewer: {
    answersVisible: boolean;
    isAdmin: boolean;
    captured?: boolean;
  },
): Scenario {
  const unlocked = {
    ...scenario,
    completed: viewer.captured ?? false,
    defenses: viewer.captured ? scenario.defenses : [],
    retest_tools: viewer.captured ? scenario.retest_tools : [],
  };
  if (viewer.isAdmin) return unlocked;
  const { solution, ...rest } = unlocked;
  return {
    ...rest,
    completed: viewer.captured ?? false,
    assertions: rest.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    ...(viewer.answersVisible && viewer.captured ? { solution } : {}),
  };
}
