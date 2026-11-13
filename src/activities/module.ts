import type { ProgressDB } from "../core/db.ts";
import type { Scenario } from "../lib/contracts.ts";
import type { WorldHooks } from "../world/manager.ts";
import type { ActivityStore } from "./store.ts";

export interface ActivityModule<TResult = unknown> {
  hooks: WorldHooks;
  scenarios(
    scenarios: Scenario[],
    viewer: { id: number; isAdmin: boolean; answersVisible: boolean },
    progress: ProgressDB,
  ): Scenario[];
  results(users: { id: number; username: string }[]): TResult;
  export(users: { id: number; username: string }[], view?: "ranking" | "progress"): string;
  /**学员确认查看第 3 条提示：按本活动的规则记录，提示正文由调用方下发。 */
  revealFinalHint(userId: number, scenarioId: string): void;
  /**把本场已通关的实验记入日常练习进度，恢复练习后不用重打就能看答案、开防护复测。 */
  unlockPractice(practice: ProgressDB): void;
  deleteUser(userId: number): void;
  deleteActivity(): void;
}
export type ActivityFactory<TResult = unknown> = (activityId: number, store: ActivityStore) => ActivityModule<TResult>;
