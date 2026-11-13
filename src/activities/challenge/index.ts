import path from "node:path";
import { ActivityChangedError } from "../../core/errors.ts";
import { scenarioForLearner } from "../../core/teaching.ts";
import type { Scenario } from "../../lib/contracts.ts";
import { SCENARIOS } from "../../scenarios/index.ts";
import { ACTIVITY_COMPLETION_GRACE_SECONDS } from "../catalog.ts";
import type { ActivityFactory } from "../module.ts";
import { authorizeActivityAction } from "../policy.ts";
import type { ChallengeResults } from "./contracts.ts";
import { HINT_PENALTY, leaderboardCsv, leaderboardRows, progressCsv } from "./scoring.ts";
import { ChallengeStore } from "./store.ts";

export const createChallenge: ActivityFactory<ChallengeResults> = (id, activities) => {
  const scores = new ChallengeStore(path.join(activities.directory, "challenge.db"));
  const points = scores.points(id);
  const eligible = (userId: number) => activities.get(id).phase === "active" && activities.joined(id, userId);
  const hintedOf = (userId: number) =>
    new Map(
      scores
        .hints(id)
        .filter((h) => h.user_id === userId)
        .map((h) => [h.scenario_id, h.revealed_at]),
    );
  const results = (users: { id: number; username: string }[]) => {
    const activity = activities.get(id);
    const starts = scores.starts(id);
    const levelStarts = new Map(
      activities.exerciseStarts(id).map((s) => [`${s.user_id}:${s.scenario_id}`, s.started_at]),
    );
    const allScores = scores.scores(id);
    const allHints = scores.hints(id);
    const usersById = new Map(users.map((u) => [u.id, u]));
    const hintsByUser = Map.groupBy(allHints, (h) => h.user_id);
    const scoresByUser = Map.groupBy(allScores, (s) => s.user_id);
    return {
      activity,
      rows: leaderboardRows(users, allScores, points, allHints),
      participants: activities.participants(id).flatMap((p) => {
        const user = usersById.get(p.user_id);
        if (!user) return [];
        const levels = new Map((scoresByUser.get(user.id) ?? []).map((s) => [s.scenario_id, s]));
        const hinted = new Map((hintsByUser.get(user.id) ?? []).map((h) => [h.scenario_id, h.revealed_at]));
        return [
          {
            user_id: user.id,
            username: user.username,
            started_at: starts.get(user.id) ?? null,
            levels: SCENARIOS.map((s) => {
              const capturedAt = levels.get(s.id)?.captured_at ?? null;
              const startedAt = levelStarts.get(`${user.id}:${s.id}`) ?? null;
              return {
                scenario_id: s.id,
                started_at: startedAt,
                captured_at: capturedAt,
                elapsed_seconds:
                  startedAt !== null && capturedAt !== null && capturedAt >= startedAt ? capturedAt - startedAt : null,
                blocked_at: levels.get(s.id)?.blocked_at ?? null,
                hinted_at: hinted.get(s.id) ?? null,
              };
            }),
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
      onExercise: (userId, scenarioId, exerciseId, startedAt) =>
        activities.recordExercise(id, userId, scenarioId, exerciseId, startedAt),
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
        // 管理员提前结束时，结算截止跟着提前，不沿用受理时算出的旧截止时间。
        const cutoff = activities.get(id).ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS;
        if (!(turnId ? accepted && Date.now() / 1000 <= Math.min(accepted.deadline, cutoff) : eligible(userId)))
          return false;
        scores.recordCapture(id, userId, scenarioId);
        return true;
      },
      onRetest: (userId, scenarioId, outcome) => {
        if (eligible(userId) && outcome === "blocked") scores.recordBlock(id, userId, scenarioId);
      },
    },
    scenarios: (scenarios, viewer) => {
      const levels = scores.scoresOf(id, viewer.id);
      const hinted = hintedOf(viewer.id);
      const active = activities.get(id).phase === "active";
      return scenarios.map((s) => {
        const captured = levels[s.id]?.captured_at != null;
        const learner = scenarioForLearner(s, { ...viewer, captured, activity: true });
        // 进行中且未通关时，第 3 条提示不随页面下发，学员确认查看后由 /api/hints 单独返回并记录。
        const withheld = active && !captured && !hinted.has(s.id);
        return {
          ...learner,
          ...(withheld
            ? { hints: [learner.hints[0], learner.hints[1], ""] as Scenario["hints"], final_hint_cost: HINT_PENALTY }
            : {}),
          ...(hinted.has(s.id) ? { final_hint_used: true } : {}),
          points: points[s.id] ?? 0,
        };
      });
    },
    revealFinalHint: (userId, scenarioId) => {
      // 结束后或已通关再看不影响成绩，不记录。
      if (activities.get(id).phase !== "active") return;
      if (scores.scoresOf(id, userId)[scenarioId]?.captured_at != null) return;
      scores.recordHint(id, userId, scenarioId);
    },
    results,
    export: (users, view) => {
      const data = results(users);
      return view === "progress" ? progressCsv(data, SCENARIOS) : leaderboardCsv(data.rows);
    },
    unlockPractice: (practice) => {
      for (const score of scores.scores(id))
        if (score.captured_at !== null) practice.recordCapture(score.user_id, score.scenario_id, `a${id}`, []);
    },
    deleteUser: (userId) => scores.deleteUser(userId),
    deleteActivity: () => scores.deleteActivity(id),
  };
};
