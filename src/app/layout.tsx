import type { Metadata } from "next";
import type { ReactNode } from "react";
import { currentUser, publicUser } from "@/lib/auth.ts";
import { loadConfig, withOrgSuffix } from "@/lib/config.ts";
import { SessionProvider } from "@/ui/session";
import { SiteProvider } from "@/ui/site";
import "./globals.css";

/**模板只作用于子路由；与根布局同层的首页自己追加，见 app/page.tsx。 */
export function generateMetadata(): Metadata {
  return {
    title: { default: withOrgSuffix("Agent 安全靶场"), template: withOrgSuffix("%s") },
    description: "Agent 安全靶场",
  };
}

export default async function RootLayout({ children }: { children: ReactNode }) {
  const user = await currentUser();
  const { orgName, feedback } = loadConfig();
  return (
    <html lang="zh-CN">
      <body className="antialiased">
        <SiteProvider site={{ org: orgName, feedback }}>
          <SessionProvider user={user ? publicUser(user) : null}>{children}</SessionProvider>
        </SiteProvider>
      </body>
    </html>
  );
}
