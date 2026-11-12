import type { Activity } from "../../lib/contracts.ts";
export interface LeaderboardRow {
  rank: number;
  user_id: number;
  username: string;
  score: number;
  /**通关前看过第 3 条提示被扣的分，已从 score 中减去。 */
  hint_penalty: number;
  captured: number;
  blocked: number;
  last_score_at: number;
  elapsed_seconds: number | null;
  excluded_seconds: number;
}

export interface ChallengeResults {
  activity: Activity;
  rows: LeaderboardRow[];
  participants: {
    user_id: number;
    username: string;
    started_at: number | null;
    levels: { scenario_id: string; captured_at: number | null; blocked_at: number | null; hinted_at: number | null }[];
  }[];
}

/**学员榜单只包含汇总成绩，不下发逐题参与记录。 */
export interface ChallengeLeaderboard {
  page?: number;
  total_rows?: number;
  my_row?: Omit<LeaderboardRow, "blocked" | "last_score_at"> | null;
  my_page?: number | null;
  activity: Activity;
  rows: Omit<LeaderboardRow, "blocked" | "last_score_at">[];
  scenario_count: number;
  participant_count: number;
}
