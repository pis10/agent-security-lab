import type { ActivityType } from "../lib/contracts.ts";

/**截止前受理的任务有界结算；恢复日常练习也等待同一窗口结束。 */
export const ACTIVITY_COMPLETION_GRACE_SECONDS = 120;

/**可用活动类型。具体玩法、数据与管理视图由对应模块实现。 */
export const ACTIVITY_TYPES: ActivityType[] = [
  { id: "challenge", name: "闯关赛", description: "逐关挑战，按得分和个人用时排名。" },
];
export function activityType(id: string): ActivityType {
  const type = ACTIVITY_TYPES.find((t) => t.id === id);
  if (!type) throw new Error(`未知活动类型：${id}`);
  return type;
}
export function activityPhase(window: { starts_at: number; ends_at: number }, now = Date.now() / 1000) {
  return now < window.starts_at
    ? ("pending" as const)
    : now < window.ends_at
      ? ("active" as const)
      : ("ended" as const);
}
