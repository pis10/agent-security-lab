import { challengeLeaderboard } from "@/activities/challenge/leaderboard.ts";
import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { getActivityStore } from "@/activities/store.ts";
import { ensureAccountsReady, requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    await requireUser();
    const id = await routeActivityId(ctx);
    const users = (await ensureAccountsReady()).listUsers();
    return Response.json(challengeLeaderboard(getActivityStore(), id, users), {
      headers: { "Cache-Control": "no-store" },
    });
  });
}
