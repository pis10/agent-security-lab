import { requireUser } from "@/lib/auth.ts";
import { handleRoute } from "@/lib/http.ts";
import { leaderboardData } from "@/lib/page-data.ts";

export const dynamic = "force-dynamic";

export async function GET() {
  return handleRoute(async () => {
    const user = await requireUser();
    return Response.json(await leaderboardData(user), { headers: { "Cache-Control": "no-store" } });
  });
}
