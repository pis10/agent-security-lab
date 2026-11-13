/**排名活动：计分与榜单。成绩单独存放，重置世界或进度不影响。 */

import { csvTable } from "../../core/csv.ts";
import { formatBeijingTime } from "../../lib/time.ts";
import type { ChallengeResults, LeaderboardRow } from "./contracts.ts";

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

/**users 由调用方过滤（管理员、已停用账号不上榜）。只列至少通关一关的账号。 */
export function leaderboardRows(
  users: { id: number; username: string }[],
  scores: ContestScore[],
  points: Readonly<Record<string, number>> = LEVEL_POINTS,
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
        },
      ];
    })
    .sort((a, b) => b.score - a.score || a.last_score_at - b.last_score_at || a.user_id - b.user_id)
    .map((row, i) => ({ ...row, rank: i + 1 }));
}

export function leaderboardCsv(rows: LeaderboardRow[]): string {
  return csvTable([
    ["名次", "账号", "总分", "提示扣分", "通关", "实际拦截", "完成时间（北京时间）"],
    ...rows.map((r) => [
      String(r.rank),
      r.username,
      String(r.score),
      String(r.hint_penalty),
      String(r.captured),
      String(r.blocked),
      formatBeijingTime(r.last_score_at),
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

export function progressCsv(results: ChallengeResults, scenarios: { id: string; title: string }[]): string {
  const titles = new Map(scenarios.map((s) => [s.id, s.title]));
  return csvTable([
    ["活动", "账号", "关卡", "状态", "首次交互时间（北京时间）", "首次通关时间（北京时间）", "通关耗时（秒）"],
    ...results.participants.flatMap((p) =>
      p.levels.map((l) => [
        results.activity.title,
        p.username,
        titles.get(l.scenario_id) ?? l.scenario_id,
        l.captured_at !== null ? "已通关" : l.started_at !== null ? "未通关" : "未开始",
        l.started_at === null ? "" : formatBeijingTime(l.started_at),
        l.captured_at === null ? "" : formatBeijingTime(l.captured_at),
        l.elapsed_seconds === null ? "" : l.elapsed_seconds.toFixed(3),
      ]),
    ),
  ]);
}
