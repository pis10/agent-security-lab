"use client";
import { useEffect, useRef } from "react";
import { ACTIVITY_COMPLETION_GRACE_SECONDS } from "../../activities/catalog.ts";
import { capturePoints } from "../../activities/challenge/scoring.ts";
import { ExperimentBadge } from "../components/Badge";
import type { Scenario } from "../types";
/**学员与管理员共用规则，详情按需展开。 */
export function ChallengeRules({ scenarios }: { scenarios: Scenario[] }) {
  const details = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const reveal = () => {
      if (window.location.hash === "#activity-rules" && details.current) details.current.open = true;
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return (
    <details ref={details} className="text-[13px] text-ink-2 leading-relaxed">
      <summary className="cursor-pointer w-fit rounded-md py-2 font-medium text-ink focus-visible:outline-2 focus-visible:outline-info">
        活动规则
      </summary>
      <div className="pt-1 pb-3 space-y-2 max-w-2xl">
        <dl className="divide-y divide-line py-2">
          {scenarios.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-4 py-2">
              <dt className="flex items-center gap-2">
                <ExperimentBadge tier={s.tier} size="sm" />
                <span>{s.title}</span>
              </dt>
              <dd className="shrink-0 font-semibold tabular-nums">{s.points ?? capturePoints(s.id)} 分</dd>
            </div>
          ))}
        </dl>
        <p>通关获得对应分数，满分 {scenarios.reduce((sum, s) => sum + (s.points ?? capturePoints(s.id)), 0)} 分。</p>
        <p>按总分排名，同分时用时更短者优先。</p>
        <p className="text-muted">用时从首次作答至最后得分，扣除系统排队与基础设施故障时间，包含离线时间。</p>
        <p className="text-muted">
          截止前已接受的任务最多可继续完成 {ACTIVITY_COMPLETION_GRACE_SECONDS / 60} 分钟；截止后不接受新的作答。
        </p>
      </div>
    </details>
  );
}
