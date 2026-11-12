"use client";
import Link from "next/link";
import { useEffect } from "react";
import { api } from "../api";
import type { Meta } from "../types";
import { Tag } from "./Badge";

/**切换活动时重载整个工作台，清掉旧上下文里的对话、提示与本地状态。 */
export function ActivityStatus({ meta }: { meta: Meta }) {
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
    const timer = setInterval(check, 10000);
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
  return (
    <span className="inline-flex items-center gap-2 shrink-0">
      <Tag tone="info" icon="flag" title={meta.activity.title}>
        {meta.activity.phase === "ended" ? "活动已结束" : "活动进行中"}
      </Tag>
      {meta.activity.type === "challenge" && (
        <Link href={`/activities/${meta.activity.id}/ranking`} className="text-[13px] text-brand hover:underline">
          活动排名
        </Link>
      )}
    </span>
  );
}
