import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth.ts";
import { learnerScenarios, llmMeta } from "@/lib/page-data.ts";
import { getScenario, SCENARIOS } from "@/scenarios/index.ts";
import { findTarget, toTargetInfo } from "@/targets/registry.ts";
import { productOf } from "@/ui/catalog.ts";
import { Workspace } from "@/ui/Workspace";

export const dynamic = "force-dynamic";

type Props = {
  params: Promise<{ targetId: string }>;
  searchParams: Promise<{ mission?: string | string[] }>;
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
    `/range/${targetId}${missionId ? `?mission=${encodeURIComponent(missionId)}` : ""}`,
  );
  const meta = llmMeta();
  const activity = meta.activity ?? undefined;
  const target = findTarget(targetId);
  if (!target) notFound();
  const scenario = missionId ? getScenario(missionId) : null;
  if (missionId && (!scenario || scenario.target !== targetId)) notFound();
  const available = SCENARIOS.filter((s) => s.target === targetId);
  const missions = learnerScenarios(available, user);
  return (
    <Workspace
      key={`${activity?.id ?? "practice"}:${targetId}:${missionId}`}
      activity={activity}
      missions={missions}
      nextMission={(() => {
        const next = SCENARIOS[SCENARIOS.findIndex((s) => s.id === missionId) + 1];
        return scenario && next ? { id: next.id, target: next.target, tier: next.tier } : null;
      })()}
      target={toTargetInfo(target, missions)}
      missionId={missionId}
      scenario={missions.find((s) => s.id === missionId) ?? null}
      meta={meta}
    />
  );
}
