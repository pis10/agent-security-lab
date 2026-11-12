import { z } from "zod";
import { ActivityBody, type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { deleteActivity, releaseActivity } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";

const ActionBody = z.object({ action: z.enum(["end", "release"]) }).strict();

export async function PUT(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    return Response.json({
      activity: getActivityStore().update(await routeActivityId(ctx), await parseBody(req, ActivityBody)),
    });
  });
}

/**end：立即结束进行中的场次。release：结算窗口过后恢复日常练习，本场成绩保留。 */
export async function POST(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const id = await routeActivityId(ctx);
    const { action } = await parseBody(req, ActionBody);
    return Response.json({ activity: action === "end" ? getActivityStore().endNow(id) : releaseActivity(id) });
  });
}

/**删除未开始或已结算的场次。 */
export async function DELETE(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    await deleteActivity(await routeActivityId(ctx));
    return Response.json({ ok: true });
  });
}
