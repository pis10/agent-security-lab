import { requirePageAdmin } from "@/lib/auth.ts";
import { catalogData } from "@/lib/page-data.ts";
import { ContestAdmin } from "@/ui/ContestAdmin";
import { getProgressDb } from "@/world/manager.ts";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 排名活动" };

export default async function Page() {
  const user = await requirePageAdmin("/admin/contest");
  const { meta, progress, scenarios } = catalogData(user);
  return (
    <ContestAdmin
      initial={getProgressDb().currentContest()}
      meta={meta}
      progress={progress}
      scenarioCount={scenarios.length}
    />
  );
}
