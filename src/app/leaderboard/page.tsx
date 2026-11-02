import { requirePageUser } from "@/lib/auth.ts";
import { catalogData, contestStanding, leaderboardData } from "@/lib/page-data.ts";
import { LeaderboardView } from "@/ui/Leaderboard";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 排名" };

export default async function Page() {
  const user = await requirePageUser("/leaderboard");
  const { meta, progress, scenarios } = catalogData(user);
  return (
    <LeaderboardView
      initial={await leaderboardData(user)}
      initialStanding={await contestStanding(user)}
      meta={meta}
      progress={progress}
      scenarios={scenarios}
      selfId={user.id}
      isAdmin={user.is_admin}
    />
  );
}
