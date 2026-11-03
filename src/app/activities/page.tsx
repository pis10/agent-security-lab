import { getActivityStore } from "@/activities/store.ts";
import { requirePageUser } from "@/lib/auth.ts";
import { llmMeta } from "@/lib/page-data.ts";
import { Activities } from "@/ui/activities/Activities";
export const dynamic = "force-dynamic";
export const metadata = { title: "ASL · 活动" };
export default async function Page() {
  const user = await requirePageUser("/activities");
  const meta = llmMeta();
  return <Activities initial={getActivityStore().entries(user.id)} meta={meta} />;
}
