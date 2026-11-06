"use client";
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
    // biome-ignore lint/a11y/useValidAnchor: 链接正常导航到首页锚点；点击仅同步展开目标内容，不阻止导航。
    <a
      href="/#activity-rules"
      aria-label="查看活动规则"
      onClick={() => {
        const rules = document.querySelector<HTMLDetailsElement>("#activity-rules details");
        if (rules) rules.open = true;
      }}
      className="rounded-md focus-visible:outline-2 focus-visible:outline-info"
    >
      <Tag tone="info" icon="flag" title={meta.activity.title}>
        {meta.activity.phase === "ended" ? "活动已结束 · 规则" : "活动进行中 · 规则"}
      </Tag>
    </a>
  );
}
