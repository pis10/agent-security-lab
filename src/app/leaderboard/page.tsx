import { requirePageUser } from "@/lib/auth.ts";
import { catalogData, leaderboardData } from "@/lib/page-data.ts";
import { LeaderboardView } from "@/ui/Leaderboard";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 排名" };

export default async function Page() {
  const user = await requirePageUser("/leaderboard");
  const { meta, progress, scenarios } = catalogData(user);
  return (
    <LeaderboardView
      initial={await leaderboardData(user)}
      meta={meta}
      progress={progress}
      scenarioCount={scenarios.length}
      selfId={user.id}
      isAdmin={user.is_admin}
    />
  );
}
