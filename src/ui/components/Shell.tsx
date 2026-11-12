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

/**产品标识；配置了组织名时在右侧用竖线隔开显示署名。compact 用在工作台，只留 ASL。 */
export function BrandMark({ compact = false, link = true }: { compact?: boolean; link?: boolean }) {
  const { org } = useSite();
  const mark = (
    <>
      <span className="h-8 w-8 rounded-lg bg-brand text-white flex items-center justify-center">
        <Icon name="target" size={17} strokeWidth={2} />
      </span>
      <span className="leading-tight">
        <span className="block font-mono font-bold text-[15px] tracking-tight text-ink">ASL</span>
        {!compact && <span className="block text-[11px] text-muted">Agent 安全靶场</span>}
      </span>
    </>
  );
  return (
    <span className="flex min-w-0 items-center gap-3">
      {link ? (
        <Link href="/" className="flex shrink-0 items-center gap-2 rounded-md" aria-label="返回首页">
          {mark}
        </Link>
      ) : (
        <span className="flex shrink-0 items-center gap-2">{mark}</span>
      )}
      {org && !compact && (
        <>
          <span aria-hidden className="h-6 w-px shrink-0 bg-line-strong" />
          <span className="inline-flex min-w-0 items-center gap-1.5 text-[13px] font-medium text-ink-2" title={org}>
            <Icon name="shield-check" size={15} className="shrink-0 text-brand" />
            <span className="truncate">{org}</span>
          </span>
        </>
      )}
    </span>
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
    <footer className="border-t border-line">
      <div className="mx-auto max-w-[1440px] min-h-12 px-6 py-3 flex flex-wrap items-center justify-between gap-3 text-[12px] text-muted">
        <span>{org && `© ${new Date().getFullYear()} ${org} · Agent 安全靶场`}</span>
        {feedback && (
          <span className="inline-flex items-center gap-1.5">
            <Icon name="message-square" size={13} />
            问题反馈：{feedback}
          </span>
        )}
      </div>
    </footer>
  );
}

export function Shell({ children, active, meta }: { children: ReactNode; active?: AppSection; meta: Meta }) {
  return (
    <div className="min-h-screen flex flex-col bg-paper text-ink">
      <header className="sticky top-0 z-30 bg-surface/95 backdrop-blur border-b border-line">
        <div className="mx-auto max-w-[1440px] min-h-14 px-4 sm:px-6 py-2 flex flex-wrap items-center gap-3 xl:gap-6">
          <span className="min-w-0 flex-1 basis-[calc(100%-60px)] xl:flex-none xl:basis-auto xl:mr-4">
            <BrandMark />
          </span>
          <span className="order-2 xl:order-1">
            <MainNav active={active} />
          </span>
          <span className="hidden xl:block xl:flex-1 xl:order-2" />
          <span className="order-3 inline-flex">
            <ActivityStatus meta={meta} />
          </span>
          <span className="order-4 hidden lg:inline-flex">
            <ModelBadge model={meta.llm_model} />
          </span>
          <span className="order-1 xl:order-5">
            <UserMenu inActivity={!!meta.activity} />
          </span>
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
