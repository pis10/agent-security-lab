"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { api } from "../api";
import type { Meta } from "../types";
import { Tag } from "./Badge";
import { Icon } from "./Icon";

/**切换活动时重载整个工作台，清掉旧上下文里的对话、提示与本地状态。 */
export function ActivityStatus({ meta }: { meta: Meta }) {
  const pathname = usePathname();
  useEffect(() => {
    let disposed = false;
    let boundary: ReturnType<typeof setTimeout> | undefined;
    const check = async () => {
      if (document.hidden) return;
      try {
        const context = await api.rangeContext();
        if (disposed) return;
        if (
          (context.activity?.id ?? null) !== (meta.activity?.id ?? null) ||
          context.activity?.phase !== meta.activity?.phase
        ) {
          window.location.reload();
          return;
        }
        if (boundary) clearTimeout(boundary);
        if (context.next_change_at)
          boundary = setTimeout(
            check,
            Math.min(2147483647, Math.max(100, context.next_change_at * 1000 - Date.now() + 100)),
          );
      } catch {
        /* 暂时断网后由下一次轮询重试 */
      }
    };
    void check();
    const timer = setInterval(check, 30000 + Math.random() * 3000);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return () => {
      disposed = true;
      clearInterval(timer);
      if (boundary) clearTimeout(boundary);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", check);
    };
  }, [meta.activity?.id, meta.activity?.phase]);
  if (!meta.activity) return null;
  const label = meta.activity.phase === "ended" ? "活动已结束" : "活动进行中";
  if (meta.activity.type !== "challenge")
    return (
      <Tag tone="info" icon="flag" title={meta.activity.title}>
        {label}
      </Tag>
    );
  const rankingUrl = `/activities/${meta.activity.id}/ranking`;
  const onRanking = pathname === rankingUrl;
  return (
    <Link
      href={rankingUrl}
      aria-label="活动排名"
      aria-current={onRanking ? "page" : undefined}
      title={meta.activity.title}
      className={`inline-flex h-8 items-center gap-2.5 shrink-0 whitespace-nowrap rounded-lg border px-2.5 text-[12px] font-medium transition-colors ${onRanking ? "border-info/25 bg-info-soft text-info" : "border-line bg-surface text-ink-2 hover:bg-sunken hover:border-line-strong"}`}
    >
      <span className="inline-flex items-center gap-1.5 text-info">
        <Icon name="flag" size={13} />
        {label}
      </span>
      <span aria-hidden className="h-3.5 w-px bg-line-strong" />
      <span>活动排名</span>
      <Icon name="chevron-right" size={13} />
    </Link>
  );
}
