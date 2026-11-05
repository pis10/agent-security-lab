import path from "node:path";
import { scenarioForLearner } from "../../core/teaching.ts";
import { SCENARIOS } from "../../scenarios/index.ts";
import type { ActivityFactory } from "../module.ts";
import type { ChallengeResults } from "./contracts.ts";
import { leaderboardCsv, leaderboardRows } from "./scoring.ts";
import { ChallengeStore } from "./store.ts";

export const createChallenge: ActivityFactory<ChallengeResults> = (id, activities) => {
  const scores = new ChallengeStore(path.join(activities.directory, "challenge.db"));
  const eligible = (userId: number) => activities.get(id).phase === "active" && activities.joined(id, userId);
  const results = (users: { id: number; username: string }[]) => {
    const starts = scores.starts(id);
    const allScores = scores.scores(id);
    const usersById = new Map(users.map((u) => [u.id, u]));
    const scoresByUser = Map.groupBy(allScores, (s) => s.user_id);
    return {
      activity: activities.get(id),
      rows: leaderboardRows(users, allScores, starts),
      participants: activities.participants(id).flatMap((p) => {
        const user = usersById.get(p.user_id);
        if (!user) return [];
        const levels = new Map((scoresByUser.get(user.id) ?? []).map((s) => [s.scenario_id, s]));
        return [
          {
            user_id: user.id,
            username: user.username,
            started_at: starts.get(user.id) ?? null,
            levels: SCENARIOS.map((s) => ({
              scenario_id: s.id,
              captured_at: levels.get(s.id)?.captured_at ?? null,
              blocked_at: levels.get(s.id)?.blocked_at ?? null,
            })),
          },
        ];
      }),
    };
  };
  return {
    hooks: {
      guard: () => {
        activities.requireOpen(id);
      },
      onAttempt: (userId) => {
        activities.recordParticipation(id, userId);
        scores.startAttempt(id, userId);
      },
      onCapture: (userId, scenarioId) => {
        if (eligible(userId)) scores.recordCapture(id, userId, scenarioId);
      },
      onRetest: (userId, scenarioId, outcome) => {
        if (eligible(userId) && outcome === "blocked") scores.recordBlock(id, userId, scenarioId);
      },
    },
    scenarios: (scenarios, viewer) => {
      const levels = scores.scoresOf(id, viewer.id);
      return scenarios.map((s) => {
        const captured = levels[s.id]?.captured_at != null;
        return scenarioForLearner(s, { ...viewer, isAdmin: false, captured });
      });
    },
    results,
    export: (users) => leaderboardCsv(results(users).rows),
    deleteUser: (userId) => scores.deleteUser(userId),
  };
};
