import { ActivityBody } from "@/activities/http.ts";
import { getActivityStore } from "@/activities/store.ts";
import { assertSameOrigin, requireAdmin, requireUser } from "@/lib/auth.ts";
import { handleRoute, parseBody } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return handleRoute(async () => {
    const user = await requireUser();
    return Response.json(
      { activities: getActivityStore().entries(user.id) },
      { headers: { "Cache-Control": "no-store" } },
    );
  });
}
export async function POST(req: Request) {
  return handleRoute(async () => {
    assertSameOrigin(req);
    await requireAdmin();
    return Response.json({ activity: getActivityStore().create(await parseBody(req, ActivityBody)) });
  });
}
