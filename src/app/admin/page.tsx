import { getSettingsDb } from "@/core/settings.ts";
import { requirePageAdmin } from "@/lib/auth.ts";
import { llmMeta } from "@/lib/page-data.ts";
import { AdminUsers } from "@/ui/AdminUsers";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 用户管理" };

export default async function Page() {
  const user = await requirePageAdmin("/admin");
  const meta = llmMeta();
  const settings = getSettingsDb();
  return (
    <AdminUsers
      meta={meta}
      selfId={user.id}
      answersVisible={settings.answersVisible()}
      registration={{ enabled: settings.registrationEnabled(), invite_code: settings.inviteCode() }}
    />
  );
}
