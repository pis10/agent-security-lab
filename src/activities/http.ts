import { z } from "zod";
import { parseActivityId } from "./runtime.ts";
export const ActivityBody = z
  .object({
    type: z.string().max(64),
    title: z.string().trim().min(1).max(64),
    starts_at: z.number().positive(),
    ends_at: z.number().positive(),
  })
  .strict();
export type ActivityRouteContext = { params: Promise<{ activityId: string }> };
export async function routeActivityId(ctx: ActivityRouteContext) {
  return parseActivityId((await ctx.params).activityId);
}
