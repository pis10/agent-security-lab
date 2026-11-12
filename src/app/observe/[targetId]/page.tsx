import { notFound } from "next/navigation";
import { requirePageUser } from "@/lib/auth.ts";
import { catalogData } from "@/lib/page-data.ts";
import { getScenario } from "@/scenarios/index.ts";
import { findTarget, toTargetInfo } from "@/targets/registry.ts";
import { productOf } from "@/ui/catalog.ts";
import { ObserveStudio } from "@/ui/ObserveStudio";

export const dynamic = "force-dynamic";

type Props = { params: Promise<{ targetId: string }>; searchParams: Promise<{ mission?: string }> };

export async function generateMetadata({ params }: Props) {
  const { targetId } = await params;
  return { title: `观测 · ${productOf(targetId).brand} · ASL` };
}

export default async function Page({ params, searchParams }: Props) {
  const { targetId } = await params;
  const raw = (await searchParams).mission;
  const missionId = raw === "explore" ? "" : raw;
  if (missionId && getScenario(missionId)?.target !== targetId) notFound();
  const user = await requirePageUser(`/observe/${targetId}`);
  const target = findTarget(targetId);
  if (!target) notFound();
  const { meta, progress, scenarios, targets } = catalogData(user);
  return (
    <ObserveStudio
      key={`${meta.activity?.id ?? "practice"}:${targetId}:${missionId ?? "current"}`}
      missionId={missionId}
      target={toTargetInfo(target, scenarios)}
      targets={targets}
      scenarios={scenarios}
      meta={meta}
      progress={progress}
    />
  );
}
