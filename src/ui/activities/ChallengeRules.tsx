"use client";
import { useEffect, useRef } from "react";
import { LEVEL_POINTS } from "../../activities/challenge/scoring.ts";
/**学员与管理员共用规则，详情按需展开。 */
export function ChallengeRules() {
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
        <dl className="grid grid-cols-5 gap-3 py-2">
          {Object.values(LEVEL_POINTS).map((points, i) => (
            <div key={points}>
              <dt>L{i + 1}</dt>
              <dd className="font-semibold">{points} 分</dd>
            </div>
          ))}
        </dl>
        <p>通关获得对应分数。通关前每查看一条提示，扣除本关基础分的 10%。</p>
        <p>按总分排名，同分时用时更短者优先。</p>
        <p className="text-muted">用时从首次作答或查看提示起，至最后一次得分，含离线时间。</p>
      </div>
    </details>
  );
}
