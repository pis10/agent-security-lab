import { getActivityStore } from "@/activities/store.ts";
import { requirePageAdmin } from "@/lib/auth.ts";
import { llmMeta } from "@/lib/page-data.ts";
import { Activities } from "@/ui/activities/Activities";
export const dynamic = "force-dynamic";
export const metadata = { title: "ASL · 活动" };
export default async function Page() {
  await requirePageAdmin("/activities");
  const meta = llmMeta();
  return <Activities initial={getActivityStore().list()} meta={meta} />;
}
