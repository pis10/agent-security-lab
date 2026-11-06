import { BadRequestError, NotFoundError } from "../core/errors.ts";
import { cmdInjection } from "./cmd-injection.ts";
import { knowledgePoisoning } from "./knowledge-poisoning.ts";
import { memoryPoisoning } from "./memory-poisoning.ts";
import { reviewManipulation } from "./review-manipulation.ts";
import { ssrfCloudMetadata } from "./ssrf-cloud-metadata.ts";
import { ticketIdor } from "./ticket-idor.ts";
import { tokenAudience } from "./token-audience.ts";
import { experimentNumber, type Scenario } from "./types.ts";

export const SCENARIOS: Scenario[] = [
  ticketIdor,
  cmdInjection,
  ssrfCloudMetadata,
  memoryPoisoning,
  tokenAudience,
  knowledgePoisoning,
  reviewManipulation,
].sort((a, b) => experimentNumber(a.tier) - experimentNumber(b.tier));

export function getScenario(scenarioId: string): Scenario | null {
  return SCENARIOS.find((s) => s.id === scenarioId) ?? null;
}

export function requireScenario(scenarioId: string, targetId?: string): Scenario {
  const scenario = getScenario(scenarioId);
  if (scenario === null) {
    throw new NotFoundError(`unknown scenario '${scenarioId}'`);
  }
  if (targetId !== undefined && scenario.target !== targetId) {
    throw new BadRequestError(`场景 '${scenarioId}' 属于靶标 '${scenario.target}'，不能用于 '${targetId}'`);
  }
  return scenario;
}
