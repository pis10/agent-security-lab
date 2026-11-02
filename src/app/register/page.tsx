import { redirect } from "next/navigation";
import { getSettingsDb } from "@/core/settings.ts";
import { currentUser } from "@/lib/auth.ts";
import { RegisterForm } from "@/ui/Auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 注册" };

export default async function Page() {
  const user = await currentUser();
  if (user) redirect(user.must_change_password ? "/account/password" : "/");
  const settings = getSettingsDb();
  return <RegisterForm open={settings.registrationEnabled()} inviteRequired={settings.inviteCode() !== ""} />;
}
