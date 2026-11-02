import { redirect } from "next/navigation";
import { getSettingsDb } from "@/core/settings.ts";
import { currentUser, safeNextPath } from "@/lib/auth.ts";
import { LoginForm } from "@/ui/Auth";

export const dynamic = "force-dynamic";

export const metadata = { title: "ASL · 登录" };

type Props = { searchParams: Promise<{ next?: string | string[] }> };

export default async function Page({ searchParams }: Props) {
  const sp = await searchParams;
  const next = safeNextPath(typeof sp.next === "string" ? sp.next : null);
  const user = await currentUser();
  if (user) redirect(user.must_change_password ? "/account/password" : next);
  return <LoginForm next={next} registrationOpen={getSettingsDb().registrationEnabled()} />;
}
