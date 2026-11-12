import { cachedLeaderboard, leaderboardPage } from "@/activities/challenge/public-ranking.ts";
import { type ActivityRouteContext, routeActivityId } from "@/activities/http.ts";
import { getActivityStore } from "@/activities/store.ts";
import { ensureAccountsReady, requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: ActivityRouteContext) {
  return handleRoute(async () => {
    const user = await requireUser();
    const id = await routeActivityId(ctx);
    const accounts = await ensureAccountsReady();
    return Response.json(
      leaderboardPage(
        cachedLeaderboard(getActivityStore(), id, accounts),
        new URL(req.url).searchParams.get("page"),
        user.id,
      ),
      {
        headers: { "Cache-Control": "no-store" },
      },
    );
  });
}
