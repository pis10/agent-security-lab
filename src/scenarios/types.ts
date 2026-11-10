/**场景领域逻辑。wire 类型在 lib/contracts.ts。 */
import type { Scenario } from "../lib/contracts.ts";

export type { Scenario };

/**实验按分值从低到高编号，同分时同一产品相邻。tier 只是内部脚本沿用的标识。 */
const EXPERIMENT_ORDER = ["L1", "L2", "L3", "L6", "L7", "L5", "L4"];

export function experimentNumber(tier: string): number {
  const index = EXPERIMENT_ORDER.indexOf(tier);
  return index < 0 ? 99 : index + 1;
}
