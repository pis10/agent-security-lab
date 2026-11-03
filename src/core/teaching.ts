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
 * hintsRevealed：活动期间已解锁的提示条数。其余提示同样不下发，否则不调接口也能读到，扣分形同虚设。
 * principleHidden：原理讲明了漏洞在哪，活动中通关前同样不下发。
 */
export function scenarioForLearner(
  scenario: Scenario,
  viewer: {
    answersVisible: boolean;
    isAdmin: boolean;
    captured?: boolean;
    hintsRevealed?: number;
    principleHidden?: boolean;
  },
): Scenario {
  if (viewer.isAdmin) return scenario;
  const { solution, principle, ...rest } = scenario;
  const visible: Scenario = {
    ...rest,
    completed: viewer.captured ?? false,
    assertions: rest.assertions.map((a) => ({ check: { label: assertionLabel(a) ?? "条件" } })),
    ...(viewer.answersVisible && viewer.captured ? { solution } : {}),
    ...(viewer.captured && !viewer.principleHidden ? { principle } : {}),
  };
  if (viewer.hintsRevealed === undefined) return visible;
  return {
    ...visible,
    hints: rest.hints.slice(0, viewer.hintsRevealed),
    hints_locked: Math.max(rest.hints.length - viewer.hintsRevealed, 0),
  };
}
