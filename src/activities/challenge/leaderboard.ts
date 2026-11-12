import { NotFoundError } from "../../core/errors.ts";
import { SCENARIOS } from "../../scenarios/index.ts";
import type { ActivityStore } from "../store.ts";
import type { ChallengeLeaderboard } from "./contracts.ts";
import { createChallenge } from "./index.ts";

/**调用方先验证登录。已开始的场次可查看榜单，读取不会登记参与或开始计时。 */
export function challengeLeaderboard(
  activities: ActivityStore,
  id: number,
  users: { id: number; username: string; is_admin: boolean; disabled: boolean }[],
): ChallengeLeaderboard {
  const activity = activities.get(id);
  if (activity.type !== "challenge" || activity.phase === "pending") throw new NotFoundError("活动排名尚未开放");
  const results = createChallenge(id, activities).results(users.filter((user) => !user.is_admin && !user.disabled));
  return {
    activity,
    scenario_count: SCENARIOS.length,
    participant_count: activities.statistics(id).participant_count,
    rows: results.rows.map((row) => ({
      rank: row.rank,
      user_id: row.user_id,
      username: row.username,
      score: row.score,
      hint_penalty: row.hint_penalty,
      captured: row.captured,
      elapsed_seconds: row.elapsed_seconds,
      excluded_seconds: row.excluded_seconds,
    })),
  };
}
