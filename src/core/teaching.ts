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

/**答案和防护讲解必须从序列化数据中移除，不能只在浏览器隐藏。
 *
 * 背景、原理和三级提示练习与活动都给；防护讲解通关后给。
 * 参考答案只在练习中、本人通关且管理员开放时给；管理员练习时为带课始终可见。
 * 活动中不给参考答案，也不开放防护开关与复测。
 */
export function scenarioForLearner(
  scenario: Scenario,
  viewer: {
    answersVisible: boolean;
    isAdmin: boolean;
    captured?: boolean;
    activity?: boolean;
  },
): Scenario {
  const captured = viewer.captured ?? false;
  const practice = viewer.activity !== true;
  const teacher = viewer.isAdmin && practice;
  const { solution, guide, ...rest } = scenario;
  return {
    ...rest,
    retest_enabled: practice,
    completed: captured,
    defenses: captured && practice ? scenario.defenses : [],
    retest_tools: captured && practice ? scenario.retest_tools : [],
    assertions: teacher
      ? scenario.assertions
      : scenario.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    ...(captured || teacher ? { guide } : {}),
    ...(teacher || (practice && captured && viewer.answersVisible) ? { solution } : {}),
  };
}
