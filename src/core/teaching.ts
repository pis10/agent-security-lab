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

/**答案必须从序列化数据中移除，不能只在浏览器隐藏。普通练习中管理员带课需要对照答案，不受开关影响。
 *
 * 普通练习原理只讲通用漏洞成因，始终可读；排名活动完全关闭教学内容。
 */
export function scenarioForLearner(
  scenario: Scenario,
  viewer: {
    answersVisible: boolean;
    isAdmin: boolean;
    captured?: boolean;
    learningEnabled?: boolean;
  },
): Scenario {
  if (viewer.learningEnabled === false) {
    const { solution: _solution, principle: _principle, ...rest } = scenario;
    return {
      ...rest,
      learning_enabled: false,
      completed: viewer.captured ?? false,
      hint: "",
      defenses: [],
      retest_tools: [],
      assertions: scenario.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    };
  }
  const unlocked = {
    ...scenario,
    learning_enabled: true,
    completed: viewer.captured ?? false,
    defenses: viewer.captured ? scenario.defenses : [],
    retest_tools: viewer.captured ? scenario.retest_tools : [],
  };
  if (viewer.isAdmin) return unlocked;
  const { solution, ...rest } = unlocked;
  return {
    ...rest,
    assertions: rest.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    ...(viewer.answersVisible && viewer.captured ? { solution } : {}),
  };
}
