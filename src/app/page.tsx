import type { Metadata } from "next";
import { requirePageUser } from "@/lib/auth.ts";
import { withOrgSuffix } from "@/lib/config.ts";
import { catalogData } from "@/lib/page-data.ts";
import { Home } from "@/ui/Home";

export const dynamic = "force-dynamic";

/**与根布局同层，标题模板不生效，自己追加署名。 */
export function generateMetadata(): Metadata {
  return { title: { absolute: withOrgSuffix("ASL · 实验") } };
}

export default async function Page() {
  const user = await requirePageUser("/");
  return <Home {...catalogData(user)} />;
}
