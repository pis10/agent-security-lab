import { notFound } from "next/navigation";
import { activityRuntime, parseActivityId } from "@/activities/runtime.ts";
import { getActivityStore } from "@/activities/store.ts";
import { getSettingsDb } from "@/core/settings.ts";
import { requirePageAdmin } from "@/lib/auth.ts";
import { llmMeta } from "@/lib/page-data.ts";
import { SCENARIOS } from "@/scenarios/index.ts";
import { ActivityDetail } from "@/ui/activities/ActivityDetail";
export const dynamic = "force-dynamic";
export const metadata = { title: "ASL · 活动" };
export default async function Page({ params }: { params: Promise<{ activityId: string }> }) {
  const raw = (await params).activityId;
  const user = await requirePageAdmin(`/activities/${raw}`);
  let id: number;
  try {
    id = parseActivityId(raw);
    getActivityStore().get(id);
  } catch {
    notFound();
  }
  const store = getActivityStore();
  const { manager, module } = activityRuntime(id);
  const meta = llmMeta();
  const scenarios = module.scenarios(
    SCENARIOS,
    { id: user.id, isAdmin: user.is_admin, answersVisible: getSettingsDb().answersVisible() },
    manager.progress,
  );
  return (
    <ActivityDetail
      activity={store.get(id)}
      scenarios={scenarios}
      isAdmin={user.is_admin}
      hasParticipants={user.is_admin && store.participants(id).length > 0}
      meta={meta}
    />
  );
}
