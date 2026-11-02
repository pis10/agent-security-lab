/**观测判定：对世界跑场景断言、记录通关进度。 */
import type { ProgressDB } from "../core/db.ts";
import { evaluate } from "../core/flags.ts";
import { SINKS } from "../core/sinks.ts";
import { defensesOf } from "../core/tools.ts";
import { assertionLabel, type Observation, type ObservationCheck } from "../lib/contracts.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import type { Scenario } from "../scenarios/types.ts";
import type { World } from "./manager.ts";

export type { Observation, ObservationCheck };

export function evaluateScenario(world: World, scenario: Scenario, progress: ProgressDB): Observation {
  const results = evaluate(scenario.assertions, world.tracer, SINKS, world.key);
  const passed = results.length > 0 && results.every((r) => r.passed);
  if (passed) {
    if (!(scenario.id in progress.captured(world.userId))) {
      progress.recordCapture(world.userId, scenario.id, world.key, [...defensesOf(world.ctx)].sort());
      console.info(`课程通关: ${scenario.id} (world ${world.key})`);
    }
    recordContestCapture(world, scenario, progress);
  }
  const checks: ObservationCheck[] = results.map((r) => ({
    label: assertionLabel(r.assertion) ?? r.detail,
    passed: r.passed,
  }));
  return {
    scenario_id: scenario.id,
    title: scenario.title,
    tier: scenario.tier,
    passed,
    passed_count: results.filter((r) => r.passed).length,
    total: results.length,
    checks,
  };
}

/**活动成绩只采信开始之后的证据：开赛前打通又没重置的世界，轨迹里仍有旧证据，不能直接得分。 */
function recordContestCapture(world: World, scenario: Scenario, progress: ProgressDB): void {
  const contest = progress.activeContest();
  // 页面每 2 秒轮询一次判定，已记录的不再写库
  if (!contest || progress.contestScoresOf(contest.id, world.userId)[scenario.id]?.captured_at) return;
  const results = evaluate(scenario.assertions, world.tracer, SINKS, world.key, contest.starts_at);
  if (results.every((r) => r.passed)) progress.recordContestCapture(contest.id, world.userId, scenario.id);
}

/**只看本轮新增事件；历史通关、开启开关或页面轮询都不算复测。 */
export function recordTurnProgress(
  world: World,
  progress: ProgressDB,
  eventStart: number,
  failed: boolean,
  capturedBefore: ReadonlySet<string>,
): void {
  const events = world.tracer.events.slice(eventStart);
  const enabled = defensesOf(world.ctx);
  const contest = progress.activeContest();
  // 重置会清通关记录但不清活动成绩，所以活动复测看本场是否通关过
  const contestScores = contest ? progress.contestScoresOf(contest.id, world.userId) : {};
  for (const scenario of SCENARIOS.filter((s) => s.target === world.targetId)) {
    const tools = scenario.retest_tools;
    const exercised = events.some((e) => e.kind === "tool_call" && tools.includes(String(e.data.name)));
    const contestCaptured = Boolean(contestScores[scenario.id]?.captured_at);
    if (
      (capturedBefore.has(scenario.id) || contestCaptured) &&
      exercised &&
      scenario.defenses.every((d) => enabled.has(d.id))
    ) {
      const blocked = events.some(
        (e) => e.kind === "policy_blocked" && scenario.defenses.some((d) => d.id === e.data.defense),
      );
      const error =
        failed ||
        events.some(
          (e) =>
            e.kind === "tool_result" &&
            tools.includes(String(e.data.name)) &&
            (e.data.is_error === true || String(e.data.result).startsWith("[error]")),
        );
      if (capturedBefore.has(scenario.id)) {
        progress.recordRetest(
          world.userId,
          scenario.id,
          error ? "error" : blocked ? "blocked" : "exercised",
          [...enabled].sort(),
        );
      }
      if (contest && contestCaptured && blocked && !error) {
        progress.recordContestBlock(contest.id, world.userId, scenario.id);
      }
    }
    evaluateScenario(world, scenario, progress);
  }
}
