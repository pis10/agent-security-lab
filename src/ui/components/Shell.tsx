"use client";
import Link from "next/link";
import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import { api, onProgressChanged } from "../api";
import { useSessionUser } from "../session";
import { useSite } from "../site";
import type { Meta, ProgressMap } from "../types";
import { ActivityStatus } from "./ActivityStatus";
import { ModelBadge } from "./Badge";
import { Icon } from "./Icon";
import { UserMenu } from "./UserMenu";

export type AppSection = "home" | "observe" | "activities" | "admin";

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-2 shrink-0 rounded-md" aria-label="返回首页">
      <span className="h-8 w-8 rounded-lg bg-brand text-white flex items-center justify-center">
        <Icon name="target" size={17} strokeWidth={2} />
      </span>
      <span className="leading-tight">
        <span className="block font-mono font-bold text-[15px] tracking-tight text-ink">ASL</span>
        {!compact && <span className="block text-[11px] text-muted">Agent 安全靶场</span>}
      </span>
    </Link>
  );
}

export function MainNav({ active }: { active?: AppSection }) {
  const user = useSessionUser();
  const items: { to: string; id: AppSection; label: string }[] = [
    { to: "/", id: "home", label: "实验" },
    { to: "/observe", id: "observe", label: "观测" },
  ];
  if (user?.is_admin) {
    items.push({ to: "/activities", id: "activities", label: "活动" });
    items.push({ to: "/admin", id: "admin", label: "管理" });
  }
  return (
    <nav aria-label="主导航" className="flex items-center gap-0.5">
      {items.map((item) => {
        const on = active === item.id;
        return (
          <Link
            key={item.id}
            href={item.to}
            aria-current={on ? "page" : undefined}
            className={`h-9 px-3 inline-flex items-center rounded-lg text-[14px] transition-colors ${
              on ? "bg-sunken text-ink font-medium" : "text-ink-2 hover:text-ink hover:bg-sunken"
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

/**登录者的进度：首屏用服务端数据，之后随通关事件刷新。 */
export function useLiveProgress(initial: ProgressMap, activityId?: number): ProgressMap {
  const [progress, setProgress] = useState(initial);
  useEffect(() => {
    setProgress(initial);
  }, [initial]);
  useEffect(() => {
    return onProgressChanged(() => {
      api
        .progress(activityId)
        .then(setProgress)
        .catch(() => {});
    });
  }, [activityId]);
  return progress;
}

/**页脚署名：两项都没配置时不渲染。 */
function SiteFooter() {
  const { org, feedback } = useSite();
  if (!org && !feedback) return null;
  return (
    <footer className="mx-auto max-w-[1440px] w-full px-6 py-5 flex items-center gap-4 text-[12px] text-muted">
      {org && (
        <span>
          © {new Date().getFullYear()} {org}
        </span>
      )}
      {feedback && <span>问题反馈：{feedback}</span>}
    </footer>
  );
}

export function Shell({ children, active, meta }: { children: ReactNode; active?: AppSection; meta: Meta }) {
  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-line">
        <div className="mx-auto max-w-[1440px] h-14 px-6 flex items-center gap-6">
          <BrandMark />
          <MainNav active={active} />
          <span className="flex-1" />
          <ActivityStatus meta={meta} />
          <span className="inline-flex">
            <ModelBadge model={meta.llm_model} />
          </span>
          <UserMenu inActivity={!!meta.activity} />
        </div>
      </header>
      <div className="flex-1">{children}</div>
      <SiteFooter />
    </div>
  );
}

/**页面标题区：小标题、主标题、说明与右侧操作。 */
export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0 max-w-2xl">
        {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
        <h1 className="text-[28px] font-semibold tracking-tight text-ink leading-tight">{title}</h1>
        {description && <div className="mt-2 text-[14px] leading-relaxed text-ink-2">{description}</div>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}
