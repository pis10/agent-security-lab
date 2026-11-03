import { z } from "zod";
import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { activityRuntime } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
import { requireScenario } from "@/scenarios/index.ts";
export async function POST(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    const id = await routeActivityId(ctx);
    getActivityStore().requireParticipant(id, user.id);
    const body = await parseBody(req, z.object({ scenario_id: z.string().max(64), index: z.number().int().min(0) }));
    return Response.json(activityRuntime(id).module.hint(requireScenario(body.scenario_id), user.id, body.index));
  });
}
