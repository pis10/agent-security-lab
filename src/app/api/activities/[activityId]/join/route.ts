import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
export async function POST(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    const user = await requireUser();
    getActivityStore().join(await routeActivityId(ctx), user.id);
    return Response.json({ ok: true });
  });
}
