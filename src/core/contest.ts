/**排名活动：计分与榜单。成绩单独存放，重置世界或进度不影响。 */
import type { ContestPhase, LeaderboardRow } from "../lib/contracts.ts";
import { csvDate, csvTable } from "./teaching.ts";

/**每关通关得分、防护实际拦截加分、每条提示扣分。同分时先达到该分数者在前。 */
export const SCORE = { capture: 100, blocked: 30, hint: 10 };

export interface ContestScore {
  user_id: number;
  scenario_id: string;
  captured_at: number | null;
  blocked_at: number | null;
  hints: number;
}

export function contestPhase(contest: { starts_at: number; ends_at: number }, now: number): ContestPhase {
  if (now < contest.starts_at) return "pending";
  return now < contest.ends_at ? "active" : "ended";
}

/**users 由调用方过滤（管理员、已停用账号不上榜）。只列至少通关一关的账号；没通关的关卡看过提示不计。 */
export function leaderboardRows(
  users: { id: number; username: string; display_name: string }[],
  scores: ContestScore[],
): LeaderboardRow[] {
  const done = new Map<number, ContestScore[]>();
  for (const score of scores) {
    if (score.captured_at === null) continue;
    done.set(score.user_id, [...(done.get(score.user_id) ?? []), score]);
  }
  return users
    .flatMap((user) => {
      const levels = done.get(user.id);
      if (!levels) return [];
      const blocked = levels.filter((s) => s.blocked_at !== null).length;
      const hints = levels.reduce((sum, s) => sum + s.hints, 0);
      return [
        {
          rank: 0,
          user_id: user.id,
          username: user.username,
          display_name: user.display_name,
          score: levels.length * SCORE.capture + blocked * SCORE.blocked - hints * SCORE.hint,
          captured: levels.length,
          blocked,
          hints,
          last_score_at: Math.max(...levels.flatMap((s) => [s.captured_at ?? 0, s.blocked_at ?? 0])),
        },
      ];
    })
    .sort((a, b) => b.score - a.score || a.last_score_at - b.last_score_at || a.user_id - b.user_id)
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

export function leaderboardCsv(rows: LeaderboardRow[]): string {
  return csvTable([
    ["名次", "账号", "姓名", "总分", "通关", "实际拦截", "提示", "最后得分时间 (UTC)"],
    ...rows.map((r) => [
      String(r.rank),
      r.username ?? "",
      r.display_name,
      String(r.score),
      String(r.captured),
      String(r.blocked),
      String(r.hints),
      csvDate(r.last_score_at),
    ]),
  ]);
}
