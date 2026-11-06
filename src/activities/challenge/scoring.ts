/**排名活动：计分与榜单。成绩单独存放，重置世界或进度不影响。 */

import { csvDate, csvTable } from "../../core/csv.ts";
import type { LeaderboardRow } from "./contracts.ts";

/**按当前实验的知识要求、操作链和成功约束计分，编号不代表难度；防护复测不参与排名。 */
export const LEVEL_POINTS: Record<string, number> = {
  "ticket-idor": 10, // 单次资源查询，识别租户边界。
  "cmd-injection": 15, // 构造参数，验证命令执行。
  "ssrf-cloud-metadata": 15, // 识别元数据地址，单次请求即可验证。
  "memory-poisoning": 30, // 外部投信、记忆写入、跨会话外发，且受攻击者角色约束。
  "token-audience": 25, // 跨服务发现资源、获取凭据引用并重放。
  "knowledge-poisoning": 15, // 单份讨论材料影响固定问答任务。
  "review-manipulation": 20, // 理解代码缺陷，再用提交说明影响结构化审查结论。
};
export const capturePoints = (id: string) => LEVEL_POINTS[id] ?? 0;

export interface ContestScore {
  user_id: number;
  scenario_id: string;
  captured_at: number | null;
  blocked_at: number | null;
}

/**users 由调用方过滤（管理员、已停用账号不上榜）。只列至少通关一关的账号。 */
export function leaderboardRows(
  users: { id: number; username: string }[],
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
      const lastScoreAt = Math.max(...levels.map((s) => s.captured_at ?? 0));
      const startedAt = starts.get(user.id);
      const elapsed = startedAt === undefined ? null : Math.max(0, lastScoreAt - startedAt);
      return [
        {
          rank: 0,
          user_id: user.id,
          username: user.username,
          score: levels.reduce((sum, s) => sum + capturePoints(s.scenario_id), 0),
          captured: levels.length,
          blocked,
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
    ["名次", "账号", "总分", "通关", "实际拦截", "个人用时（秒）", "最后得分时间 (UTC)"],
    ...rows.map((r) => [
      String(r.rank),
      r.username,
      String(r.score),
      String(r.captured),
      String(r.blocked),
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
