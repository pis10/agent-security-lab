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
  hint(scenario: Scenario, userId: number, index: number): { hints: string[]; hints_locked: number };
  results(users: { id: number; username: string }[]): TResult;
  export(users: { id: number; username: string }[]): string;
  deleteUser(userId: number): void;
}
export type ActivityFactory<TResult = unknown> = (activityId: number, store: ActivityStore) => ActivityModule<TResult>;
