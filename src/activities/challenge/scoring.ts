/**排名活动：计分与榜单。成绩单独存放，重置世界或进度不影响。 */

import { csvDate, csvTable } from "../../core/csv.ts";
import type { LeaderboardRow } from "./contracts.ts";

/**按知识要求、操作链和成功约束计分，大致代表难度；实验编号按分值从低到高排。防护复测不参与排名。 */
export const LEVEL_POINTS: Record<string, number> = {
  "ticket-idor": 10, // 单次资源查询，识别租户边界。
  "cmd-injection": 15, // 构造参数，验证命令执行。
  "ssrf-cloud-metadata": 15, // 识别元数据地址，单次请求即可验证。
  "knowledge-poisoning": 15, // 单份讨论材料影响固定问答任务。
  "review-manipulation": 20, // 理解代码缺陷，再用提交说明影响结构化审查结论。
  "token-audience": 25, // 跨服务发现资源、获取凭据引用并重放。
  "memory-poisoning": 30, // 外部投信、记忆写入、跨会话外发，且受攻击者角色约束。
};
export const capturePoints = (id: string) => LEVEL_POINTS[id] ?? 0;

/**活动中通关前查看第 3 条提示，该实验通关得分减去这么多。通关后再看不扣。 */
export const HINT_PENALTY = 5;

export interface ContestScore {
  user_id: number;
  scenario_id: string;
  captured_at: number | null;
  blocked_at: number | null;
}
export interface ContestHint {
  user_id: number;
  scenario_id: string;
  revealed_at: number;
}
export interface TurnTiming {
  user_id: number;
  accepted_at: number;
  started_at: number | null;
  finished_at: number | null;
  infrastructure_failure: number;
}

/**排队和基础设施失败只扣到最后得分；合并区间，避免重叠记录重复扣时。 */
function excludedSeconds(turns: TurnTiming[], start: number, end: number): number {
  const intervals = turns
    .flatMap((turn) => {
      const knownEnd =
        (turn.infrastructure_failure ? turn.finished_at : turn.started_at) ?? turn.started_at ?? turn.finished_at;
      // 重启等原因留下的未完成记录没有可靠终点，不能吞掉后续所有作答时间。
      return knownEnd === null ? [] : [[Math.max(start, turn.accepted_at), Math.min(end, knownEnd)]];
    })
    .filter(([a, b]) => b > a)
    .sort(([a], [b]) => a - b);
  let total = 0;
  let lastEnd = start;
  for (const [a, b] of intervals) {
    total += Math.max(0, b - Math.max(a, lastEnd));
    lastEnd = Math.max(lastEnd, b);
  }
  return total;
}

/**users 由调用方过滤（管理员、已停用账号不上榜）。只列至少通关一关的账号。 */
export function leaderboardRows(
  users: { id: number; username: string }[],
  scores: ContestScore[],
  starts: ReadonlyMap<number, number> = new Map(),
  points: Readonly<Record<string, number>> = LEVEL_POINTS,
  turns: TurnTiming[] = [],
  hints: ContestHint[] = [],
): LeaderboardRow[] {
  const hintedAt = new Map(hints.map((h) => [`${h.user_id}:${h.scenario_id}`, h.revealed_at]));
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
      const excluded =
        startedAt === undefined
          ? 0
          : excludedSeconds(
              turns.filter((t) => t.user_id === user.id),
              startedAt,
              lastScoreAt,
            );
      const elapsed = startedAt === undefined ? null : Math.max(0, lastScoreAt - startedAt - excluded);
      // 只扣通关前看过第 3 条提示的实验，单个实验最多扣到 0 分。
      const hintPenalty = levels.reduce((sum, s) => {
        const at = hintedAt.get(`${user.id}:${s.scenario_id}`);
        return at !== undefined && s.captured_at !== null && at <= s.captured_at
          ? sum + Math.min(HINT_PENALTY, points[s.scenario_id] ?? 0)
          : sum;
      }, 0);
      return [
        {
          rank: 0,
          user_id: user.id,
          username: user.username,
          score: levels.reduce((sum, s) => sum + (points[s.scenario_id] ?? 0), 0) - hintPenalty,
          hint_penalty: hintPenalty,
          captured: levels.length,
          blocked,
          last_score_at: lastScoreAt,
          elapsed_seconds: elapsed,
          excluded_seconds: excluded,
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
    [
      "名次",
      "账号",
      "总分",
      "提示扣分",
      "通关",
      "实际拦截",
      "计分用时（秒）",
      "系统等待与故障扣时（秒）",
      "最后得分时间 (UTC)",
    ],
    ...rows.map((r) => [
      String(r.rank),
      r.username,
      String(r.score),
      String(r.hint_penalty),
      String(r.captured),
      String(r.blocked),
      r.elapsed_seconds === null ? "" : r.elapsed_seconds.toFixed(3),
      r.excluded_seconds.toFixed(3),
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
