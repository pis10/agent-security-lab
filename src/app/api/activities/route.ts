import { ActivityBody } from "@/activities/http.ts";
import { activityRuntime } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireAdmin } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return handleRoute(async () => {
    await requireAdmin();
    return Response.json({ activities: getActivityStore().list() }, { headers: { "Cache-Control": "no-store" } });
  });
}
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    const activity = getActivityStore().create(await parseBody(req, ActivityBody));
    activityRuntime(activity.id); // 创建时冻结本场计分配置。
    return Response.json({ activity });
  });
}
