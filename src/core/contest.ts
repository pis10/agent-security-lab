/**排名活动：计分与榜单。成绩单独存放，重置世界或进度不影响。 */
import type { ContestPhase, LeaderboardRow } from "../lib/contracts.ts";
import { csvDate, csvTable } from "./teaching.ts";

/**关卡分值显式配置，防护复测不参与排名。 */
export const LEVEL_POINTS: Record<string, number> = {
  "ticket-idor": 100,
  "cmd-injection": 150,
  "ssrf-cloud-metadata": 200,
  "memory-poisoning": 250,
  "token-audience": 300,
};
export const capturePoints = (id: string) => LEVEL_POINTS[id] ?? 0;
export const hintCost = (id: string) => capturePoints(id) * 0.1;
export const levelPoints = (id: string, hints: number) => Math.max(0, capturePoints(id) - hints * hintCost(id));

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
  starts: ReadonlyMap<number, number> = new Map(),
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
      const lastScoreAt = Math.max(...levels.map((s) => s.captured_at ?? 0));
      const startedAt = starts.get(user.id);
      // 升级前的成绩没有可信起点，不能伪造成零用时。
      const elapsed = startedAt === undefined ? null : Math.max(0, lastScoreAt - startedAt);
      return [
        {
          rank: 0,
          user_id: user.id,
          username: user.username,
          display_name: user.display_name,
          score: levels.reduce((sum, s) => sum + levelPoints(s.scenario_id, s.hints), 0),
          captured: levels.length,
          blocked,
          hints,
          last_score_at: lastScoreAt,
          elapsed_seconds: elapsed,
        },
      ];
    })
    .sort(
      (a, b) =>
        b.score - a.score ||
        (a.elapsed_seconds ?? Infinity) - (b.elapsed_seconds ?? Infinity) ||
        a.last_score_at - b.last_score_at ||
        a.user_id - b.user_id,
    )
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

export function leaderboardCsv(rows: LeaderboardRow[]): string {
  return csvTable([
    ["名次", "账号", "姓名", "总分", "通关", "实际拦截", "提示", "个人用时（秒）", "最后得分时间 (UTC)"],
    ...rows.map((r) => [
      String(r.rank),
      r.username ?? "",
      r.display_name,
      String(r.score),
      String(r.captured),
      String(r.blocked),
      String(r.hints),
      r.elapsed_seconds === null ? "" : r.elapsed_seconds.toFixed(3),
      csvDate(r.last_score_at),
    ]),
  ]);
}

export function formatElapsed(seconds: number | null): string {
  if (seconds === null) return "—";
  const whole = Math.floor(seconds);
  return [Math.floor(whole / 3600), Math.floor(whole / 60) % 60, whole % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
}
