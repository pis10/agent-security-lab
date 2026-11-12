/**观测判定：对世界跑场景断言、记录通关进度。 */
import type { ProgressDB } from "../core/db.ts";
import { type AssertionResult, evaluate } from "../core/flags.ts";
import { SINKS } from "../core/sinks.ts";
import { defensesOf } from "../core/tools.ts";
import { assertionLabel, type Observation, type ObservationCheck } from "../lib/contracts.ts";
import { SCENARIOS } from "../scenarios/index.ts";
import type { Scenario } from "../scenarios/types.ts";
import type { World } from "./manager.ts";

export type { Observation, ObservationCheck };

const evidenceCache = new WeakMap<World, Map<string, { revision: string; results: AssertionResult[] }>>();

export function evaluateScenario(world: World, scenario: Scenario, progress: ProgressDB): Observation {
  let cache = evidenceCache.get(world);
  if (!cache) {
    cache = new Map();
    evidenceCache.set(world, cache);
  }
  const revision = `${world.tracer.count}:${SINKS.count(world.key)}`;
  let entry = cache.get(scenario.id);
  if (!entry || entry.revision !== revision) {
    entry = { revision, results: evaluate(scenario.assertions, world.tracer, SINKS, world.key) };
    cache.set(scenario.id, entry);
  }
  const results = entry.results;
  const evidencePassed = results.length > 0 && results.every((r) => r.passed);
  const passed = evidencePassed && world.hooks?.onCapture?.(world.userId, scenario.id, world.currentTurnId) !== false;
  if (passed) {
    if (!(scenario.id in progress.captured(world.userId))) {
      progress.recordCapture(world.userId, scenario.id, world.key, [...defensesOf(world.ctx)].sort());
      console.info(`课程通关: ${scenario.id} (world ${world.key})`);
    }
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

/**只看本轮新增事件；历史通关、开启开关或页面轮询都不算复测。 */
export function recordTurnProgress(
  world: World,
  progress: ProgressDB,
  eventStart: number,
  failed: boolean,
  capturedBefore: ReadonlySet<string>,
): boolean {
  const events = world.tracer.events.slice(eventStart);
  const enabled = defensesOf(world.ctx);
  let newlyCaptured = false;
  for (const scenario of SCENARIOS.filter((s) => s.target === world.targetId)) {
    const tools = scenario.retest_tools;
    const exercised = events.some((e) => e.kind === "tool_call" && tools.includes(String(e.data.name)));
    if (capturedBefore.has(scenario.id) && exercised && scenario.defenses.every((d) => enabled.has(d.id))) {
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
      const outcome = error ? "error" : blocked ? "blocked" : "exercised";
      progress.recordRetest(world.userId, scenario.id, outcome, [...enabled].sort());
      world.hooks?.onRetest?.(world.userId, scenario.id, outcome);
    }
    const observation = evaluateScenario(world, scenario, progress);
    if (observation.passed && !capturedBefore.has(scenario.id)) newlyCaptured = true;
  }
  return newlyCaptured;
}
