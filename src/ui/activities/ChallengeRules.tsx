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
        活动规则<span className="ml-3 font-normal text-muted">通关计分 · 提示扣分</span>
      </summary>
      <div className="pt-1 pb-3 space-y-2 max-w-2xl">
        <p>活动期间直接在靶场作答，通关自动计分。阅读原理不扣分。</p>
        <dl className="grid grid-cols-5 gap-3 py-2">
          {Object.values(LEVEL_POINTS).map((points, i) => (
            <div key={points}>
              <dt>L{i + 1}</dt>
              <dd className="font-semibold">{points} 分</dd>
            </div>
          ))}
        </dl>
        <p>通关前每条提示扣本关基础分的 10%；防护复测不加分。参考答案仅通关后可查看。</p>
        <p>
          个人用时从首次发消息、投递内容或解锁提示开始，到最后一次通关得分为止，包含离线时间。浏览不计时，重置不清成绩和计时。
        </p>
        <p>管理员按总分排名，同分时个人用时更短者优先；活动结束后不再计分。</p>
      </div>
    </details>
  );
}
