import { getActivityStore } from "@/activities/store.ts";
import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
export const dynamic = "force-dynamic";
export async function GET() {
  return handleRoute(async () => {
    await requireUser();
    return Response.json(getActivityStore().context(), { headers: { "Cache-Control": "no-store" } });
  });
}
