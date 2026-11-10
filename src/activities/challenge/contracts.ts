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
