import { ForbiddenError } from "../core/errors.ts";
import type { Activity } from "../lib/contracts.ts";

/**活动上下文包括赛中与结束后的等待阶段；教学能力只在日常练习开放。 */
export function activityCapabilities(activity: Activity | null | undefined) {
  return { canAttempt: !activity || activity.phase === "active", canLearn: !activity };
}

export function authorizeActivityAction(activity: Activity, action: string): void {
  const capabilities = activityCapabilities(activity);
  if (!capabilities.canAttempt) throw new ForbiddenError("活动已结束，当前仅可查看已保存的作答记录");
  if (!capabilities.canLearn && (action === "defenses" || action === "retest"))
    throw new ForbiddenError("排名活动不开放防护与复测，请等待管理员恢复日常练习");
}
