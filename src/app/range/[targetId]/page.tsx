import { notFound, redirect } from "next/navigation";
import { activityRuntime, parseActivityId } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { getSettingsDb } from "@/core/settings.ts";
import { requirePageUser } from "@/lib/auth.ts";
import { learnerScenarios, llmMeta } from "@/lib/page-data.ts";
import { getScenario, SCENARIOS } from "@/scenarios/index.ts";
import { findTarget, toTargetInfo } from "@/targets/registry.ts";
import { productOf } from "@/ui/catalog.ts";
import { Workspace } from "@/ui/Workspace";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ targetId: string }>;
  searchParams: Promise<{ mission?: string | string[]; activity?: string | string[] }>;
};

export async function generateMetadata({ params }: Props) {
  const { targetId } = await params;
  return { title: `${productOf(targetId).brand} · ASL` };
}

export default async function Page({ params, searchParams }: Props) {
  const { targetId } = await params;
  const sp = await searchParams;
  const missionId = typeof sp.mission === "string" ? sp.mission : "";
  const user = await requirePageUser(
    `/range/${targetId}?${new URLSearchParams({ ...(missionId ? { mission: missionId } : {}), ...(typeof sp.activity === "string" ? { activity: sp.activity } : {}) })}`,
  );
  let activity: import("@/lib/contracts.ts").Activity | undefined;
  if (sp.activity !== undefined) {
    if (typeof sp.activity !== "string") notFound();
    try {
      activity = getActivityStore().get(parseActivityId(sp.activity));
    } catch {
      notFound();
    }
    if (activity.phase !== "active" || !getActivityStore().joined(activity.id, user.id))
      redirect(`/activities/${activity.id}`);
  }
  const target = findTarget(targetId);
  if (!target) notFound();
  const scenario = missionId ? getScenario(missionId) : null;
  if (missionId && (!scenario || scenario.target !== targetId)) notFound();
  const available = SCENARIOS.filter((s) => s.target === targetId);
  const runtime = activity ? activityRuntime(activity.id) : null;
  const missions = runtime
    ? runtime.module.scenarios(
        available,
        { id: user.id, isAdmin: user.is_admin, answersVisible: getSettingsDb().answersVisible() },
        runtime.manager.progress,
      )
    : learnerScenarios(available, user);
  return (
    <Workspace
      activity={activity}
      missions={missions}
      nextMission={(() => {
        const next = SCENARIOS[SCENARIOS.findIndex((s) => s.id === missionId) + 1];
        return scenario && next ? { id: next.id, target: next.target, tier: next.tier } : null;
      })()}
      target={toTargetInfo(target)}
      missionId={missionId}
      scenario={missions.find((s) => s.id === missionId) ?? null}
      meta={llmMeta()}
    />
  );
}
