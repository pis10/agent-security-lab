import { notFound } from "next/navigation";
import type { ChallengeLeaderboard } from "@/activities/challenge/contracts.ts";
import { cachedLeaderboard, leaderboardPage } from "@/activities/challenge/public-ranking.ts";
import { parseActivityId } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { httpErrorOf } from "@/core/errors.ts";
import { ensureAccountsReady, requirePageUser } from "@/lib/auth.ts";
import { llmMeta } from "@/lib/page-data.ts";
import { ActivityRanking } from "@/ui/activities/ActivityRanking";

export const dynamic = "force-dynamic";
export const metadata = { title: "ASL · 活动排名" };

export default async function Page({ params }: { params: Promise<{ activityId: string }> }) {
  const raw = (await params).activityId;
  const user = await requirePageUser(`/activities/${raw}/ranking`);
  const accounts = await ensureAccountsReady();
  let initial: ChallengeLeaderboard;
  try {
    initial = leaderboardPage(cachedLeaderboard(getActivityStore(), parseActivityId(raw), accounts), null, user.id);
  } catch (error) {
    if ([400, 404].includes(httpErrorOf(error)?.status ?? 0)) notFound();
    throw error;
  }
  return <ActivityRanking initial={initial} meta={llmMeta()} />;
}
