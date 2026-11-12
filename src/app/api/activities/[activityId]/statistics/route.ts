import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { activityStatisticsCsv } from "@/activities/statistics.ts";
import { getActivityStore } from "@/activities/store.ts";
import { requireAdmin } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    await requireAdmin();
    const id = await routeActivityId(ctx);
    const store = getActivityStore();
    const activity = store.get(id);
    const statistics = store.statistics(id);
    if (new URL(req.url).searchParams.get("format") === "csv")
      return new Response(activityStatisticsCsv(activity, statistics), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="activity-${id}-statistics.csv"`,
          "Cache-Control": "no-store",
        },
      });
    return Response.json({ activity, statistics }, { headers: { "Cache-Control": "no-store" } });
  });
}
