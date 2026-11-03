import type { Activity } from "../../lib/contracts.ts";
export interface LeaderboardRow {
  rank: number;
  user_id: number;
  username: string;
  score: number;
  captured: number;
  blocked: number;
  hints: number;
  last_score_at: number;
  elapsed_seconds: number | null;
}

export interface ChallengeResults {
  activity: Activity;
  rows: LeaderboardRow[];
  participants: {
    user_id: number;
    username: string;
    started_at: number | null;
    levels: { scenario_id: string; captured_at: number | null; blocked_at: number | null; hints: number }[];
  }[];
}
