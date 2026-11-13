import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { activityRuntime } from "@/activities/runtime.ts";
import { ensureAccountsReady, requireAdmin } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    await requireAdmin();
    const id = await routeActivityId(ctx);
    const users = (await ensureAccountsReady()).listUsers().filter((u) => !u.is_admin && !u.disabled);
    const { module } = activityRuntime(id);
    const params = new URL(req.url).searchParams;
    const view = params.get("view") === "progress" ? "progress" : "ranking";
    if (params.get("format") === "csv")
      return new Response(module.export(users, view), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="activity-${id}${view === "progress" ? "-progress" : ""}.csv"`,
          "Cache-Control": "no-store",
        },
      });
    return Response.json(module.results(users), { headers: { "Cache-Control": "no-store" } });
  });
}
