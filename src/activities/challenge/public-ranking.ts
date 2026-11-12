import type { AccountsDB } from "../../core/accounts.ts";
import { BadRequestError, NotFoundError } from "../../core/errors.ts";
import type { ActivityStore } from "../store.ts";
import type { ChallengeLeaderboard } from "./contracts.ts";
import { challengeLeaderboard } from "./leaderboard.ts";

const cache = new WeakMap<ActivityStore, Map<number, { until: number; board: ChallengeLeaderboard }>>();
/**同一场的所有浏览者共享短缓存，避免每人重复扫描整场计时记录。 */
export function cachedLeaderboard(activities: ActivityStore, id: number, accounts: AccountsDB): ChallengeLeaderboard {
  let entries = cache.get(activities);
  if (!entries) {
    entries = new Map();
    cache.set(activities, entries);
  }
  const hit = entries.get(id);
  if (hit && hit.until > Date.now()) {
    const activity = activities.get(id);
    if (activity.type !== "challenge" || activity.phase === "pending") throw new NotFoundError("活动排名尚未开放");
    return { ...hit.board, activity };
  }
  const board = challengeLeaderboard(activities, id, accounts.listUsers());
  entries.set(id, { until: Date.now() + 2000, board });
  if (entries.size > 16) entries.delete(entries.keys().next().value as number);
  return board;
}

export function leaderboardPage(
  board: ChallengeLeaderboard,
  rawPage: string | null,
  viewerId: number,
): ChallengeLeaderboard {
  const size = 20;
  const mine = board.rows.find((row) => row.user_id === viewerId);
  const requested = rawPage === "mine" ? Math.ceil((mine?.rank ?? 1) / size) : Number(rawPage ?? 1);
  if (!Number.isSafeInteger(requested) || requested < 1) throw new BadRequestError("页码不合法");
  const page = Math.min(requested, Math.max(1, Math.ceil(board.rows.length / size)));
  return {
    ...board,
    rows: board.rows.slice((page - 1) * size, page * size),
    page,
    total_rows: board.rows.length,
    my_row: mine ?? null,
    my_page: mine ? Math.ceil(mine.rank / size) : null,
  };
}
