import path from "node:path";
import { ActivityChangedError } from "../../core/errors.ts";
import { scenarioForLearner } from "../../core/teaching.ts";
import { SCENARIOS } from "../../scenarios/index.ts";
import { ACTIVITY_COMPLETION_GRACE_SECONDS } from "../catalog.ts";
import type { ActivityFactory } from "../module.ts";
import { activityCapabilities, authorizeActivityAction } from "../policy.ts";
import type { ChallengeResults } from "./contracts.ts";
import { leaderboardCsv, leaderboardRows } from "./scoring.ts";
import { ChallengeStore } from "./store.ts";

export const createChallenge: ActivityFactory<ChallengeResults> = (id, activities) => {
  const scores = new ChallengeStore(
    path.join(activities.directory, "challenge.db"),
    activities
      .list()
      .filter((activity) => activity.type === "challenge")
      .map((activity) => activity.id),
  );
  const points = scores.points(id);
  const eligible = (userId: number) => activities.get(id).phase === "active" && activities.joined(id, userId);
  const results = (users: { id: number; username: string }[]) => {
    const starts = scores.starts(id);
    const allScores = scores.scores(id);
    const usersById = new Map(users.map((u) => [u.id, u]));
    const scoresByUser = Map.groupBy(allScores, (s) => s.user_id);
    return {
      activity: activities.get(id),
      rows: leaderboardRows(users, allScores, starts, points, scores.timings(id)),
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
        if (activities.current()?.id !== id) throw new ActivityChangedError();
      },
      authorizeAction: (_userId, action) => authorizeActivityAction(activities.get(id), action),
      onAttempt: (userId) => {
        activities.recordParticipation(id, userId);
        scores.startAttempt(id, userId);
      },
      onTurnAccepted: (userId, turnId, acceptedAt) => {
        const activity = activities.requireOpen(id, acceptedAt);
        activities.recordParticipation(id, userId, acceptedAt);
        scores.startAttempt(id, userId, acceptedAt);
        const deadline = activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS;
        scores.acceptTurn(id, userId, turnId, acceptedAt, deadline);
        return { deadline };
      },
      onTurnStarted: (userId, turnId, startedAt) => scores.startTurn(id, userId, turnId, startedAt),
      onTurnFinished: (userId, turnId, finishedAt, infrastructureFailure) =>
        scores.finishTurn(id, userId, turnId, finishedAt, infrastructureFailure),
      onCapture: (userId, scenarioId, turnId) => {
        if (scores.scoresOf(id, userId)[scenarioId]?.captured_at != null) return true;
        const accepted = turnId ? scores.acceptedTurn(id, userId, turnId) : null;
        if (!(turnId ? accepted && Date.now() / 1000 <= accepted.deadline : eligible(userId))) return false;
        scores.recordCapture(id, userId, scenarioId);
        return true;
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
            learningEnabled: activityCapabilities(activities.get(id)).canLearn,
          }),
          points: points[s.id] ?? 0,
        };
      });
    },
    results,
    export: (users) => leaderboardCsv(results(users).rows),
    deleteUser: (userId) => scores.deleteUser(userId),
  };
};
