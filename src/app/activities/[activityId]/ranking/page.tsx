import { notFound } from "next/navigation";
import type { ChallengeLeaderboard } from "@/activities/challenge/contracts.ts";
import { challengeLeaderboard } from "@/activities/challenge/leaderboard.ts";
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
  await requirePageUser(`/activities/${raw}/ranking`);
  const users = (await ensureAccountsReady()).listUsers();
  let initial: ChallengeLeaderboard;
  try {
    initial = challengeLeaderboard(getActivityStore(), parseActivityId(raw), users);
  } catch (error) {
    if ([400, 404].includes(httpErrorOf(error)?.status ?? 0)) notFound();
    throw error;
  }
  return <ActivityRanking initial={initial} meta={llmMeta()} />;
}
