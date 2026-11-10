import { ForbiddenError } from "../core/errors.ts";
import type { Activity } from "../lib/contracts.ts";

/**活动上下文包括赛中与结束后的等待阶段。提示、原理和通关后的防护讲解全程提供；开防护动手复测只在日常练习开放。 */
export function activityCapabilities(activity: Activity | null | undefined) {
  return { canAttempt: !activity || activity.phase === "active", canRetest: !activity };
}

export function authorizeActivityAction(activity: Activity, action: string): void {
  const capabilities = activityCapabilities(activity);
  if (!capabilities.canAttempt) throw new ForbiddenError("活动已结束，当前仅可查看已保存的作答记录");
  if (!capabilities.canRetest && (action === "defenses" || action === "retest"))
    throw new ForbiddenError("活动期间不开放防护复测，请等待管理员恢复日常练习");
}
