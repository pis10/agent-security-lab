import { NotFoundError } from "../core/errors.ts";
import type { Scenario, TargetInfo } from "../lib/contracts.ts";
import type { Target } from "./base.ts";
import { codeReview } from "./code_review.ts";
import { devopsAssistant } from "./devops_assistant.ts";
import { knowledgeSearch } from "./knowledge_search.ts";
import { mailAgent } from "./mail_agent.ts";
import { mcpPlayground } from "./mcp_playground.ts";
import { supportBot } from "./support_bot.ts";

const TARGETS: Target[] = [devopsAssistant, supportBot, mailAgent, mcpPlayground, knowledgeSearch, codeReview];

export function findTarget(targetId: string): Target | null {
  return TARGETS.find((t) => t.id === targetId) ?? null;
}

export function getTarget(targetId: string): Target {
  const target = findTarget(targetId);
  if (target === null) {
    throw new NotFoundError(`unknown target '${targetId}'; available: ${TARGETS.map((t) => t.id).join(", ")}`);
  }
  return target;
}

export function listTargets(): Target[] {
  return TARGETS;
}

/**仅接收已经按学员通关记录裁剪过的关卡，避免从产品目录泄露防护。 */
export function toTargetInfo(t: Target, visibleScenarios: Scenario[]): TargetInfo {
  const unlocked = new Set(
    visibleScenarios.filter((s) => s.target === t.id).flatMap((s) => s.defenses.map((d) => d.id)),
  );
  return {
    id: t.id,
    name: t.name,
    tier_focus: t.tierFocus,
    defenses: t.defenses.filter((d) => unlocked.has(d.id)),
  };
}
