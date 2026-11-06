/**场景领域逻辑。wire 类型在 lib/contracts.ts。 */
import type { Scenario } from "../lib/contracts.ts";

export type { Scenario };

/**目录编号按主题排列；旧 tier 只用于内部脚本兼容，不表示难度。 */
const EXPERIMENT_ORDER = ["L1", "L2", "L3", "L6", "L7", "L4", "L5"];

export function experimentNumber(tier: string): number {
  const index = EXPERIMENT_ORDER.indexOf(tier);
  return index < 0 ? 99 : index + 1;
}
