import path from "node:path";
import { scenarioForLearner } from "../../core/teaching.ts";
import { SCENARIOS } from "../../scenarios/index.ts";
import type { ActivityFactory } from "../module.ts";
import type { ChallengeResults } from "./contracts.ts";
import { hintCost, leaderboardCsv, leaderboardRows } from "./scoring.ts";
import { ChallengeStore } from "./store.ts";

export const createChallenge: ActivityFactory<ChallengeResults> = (id, activities) => {
  const scores = new ChallengeStore(path.join(activities.directory, "challenge.db"));
  const eligible = (userId: number) => activities.get(id).phase === "active" && activities.joined(id, userId);
  const results = (users: { id: number; username: string }[]) => {
    const starts = scores.starts(id);
    return {
      activity: activities.get(id),
      rows: leaderboardRows(users, scores.scores(id), starts),
      participants: activities.participants(id).flatMap((p) => {
        const user = users.find((u) => u.id === p.user_id);
        if (!user) return [];
        const levels = scores.scoresOf(id, user.id);
        return [
          {
            user_id: user.id,
            username: user.username,
            started_at: starts.get(user.id) ?? null,
            levels: SCENARIOS.map((s) => ({
              scenario_id: s.id,
              captured_at: levels[s.id]?.captured_at ?? null,
              blocked_at: levels[s.id]?.blocked_at ?? null,
              hints: levels[s.id]?.hints ?? 0,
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
        activities.requireOpen(id);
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
        return {
          ...scenarioForLearner(s, {
            ...viewer,
            isAdmin: false,
            captured,
            hintsRevealed: captured ? undefined : (levels[s.id]?.hints ?? 0),
          }),
          hint_cost: captured ? 0 : hintCost(s.id),
        };
      });
    },
    hint: (scenario, userId, index) => {
      activities.requireOpen(id);
      if (!scores.scoresOf(id, userId)[scenario.id]?.captured_at) {
        activities.recordParticipation(id, userId);
        scores.startAttempt(id, userId);
      }
      const revealed = scores.revealHint(id, userId, scenario.id, index, scenario.hints.length);
      return { hints: scenario.hints.slice(0, revealed), hints_locked: scenario.hints.length - revealed };
    },
    results,
    export: (users) => leaderboardCsv(results(users).rows),
    deleteUser: (userId) => scores.deleteUser(userId),
  };
};
