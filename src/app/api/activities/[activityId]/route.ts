import { ActivityBody, type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
export async function PUT(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    return Response.json({
      activity: getActivityStore().update(await routeActivityId(ctx), await parseBody(req, ActivityBody)),
    });
  });
}

/**结束后由管理员明确恢复练习；不影响本场成绩和管理员查看历史记录。 */
export async function POST(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    return Response.json({ activity: getActivityStore().releasePractice(await routeActivityId(ctx)) });
  });
}
