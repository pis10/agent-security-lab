"use client";
/**站点署名：根布局从部署参数取一次，客户端组件经 useSite 读。 */
import { createContext, type ReactNode, useContext } from "react";

export interface SiteInfo {
  /**组织名，空串不显示。 */
  org: string;
  /**问题反馈方式，空串不显示。 */
  feedback: string;
}

const SiteContext = createContext<SiteInfo>({ org: "", feedback: "" });

export function SiteProvider({ site, children }: { site: SiteInfo; children: ReactNode }) {
  return <SiteContext.Provider value={site}>{children}</SiteContext.Provider>;
}

export function useSite(): SiteInfo {
  return useContext(SiteContext);
}
