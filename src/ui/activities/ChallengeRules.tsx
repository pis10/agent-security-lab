"use client";
import { LEVEL_POINTS } from "../../activities/challenge/scoring.ts";
/**闯关赛内按需展开计分口径。 */
export function ChallengeRules() {
  return (
    <details className="text-[12px] text-muted leading-relaxed">
      <summary className="cursor-pointer w-fit py-2">计分与排名规则</summary>
      <dl className="grid grid-cols-5 gap-3 py-2 text-ink-2">
        {Object.values(LEVEL_POINTS).map((points, i) => (
          <div key={points}>
            <dt>L{i + 1}</dt>
            <dd className="text-lg font-semibold">{points}</dd>
          </div>
        ))}
      </dl>
      <p>通关计分；通关前每条提示扣本关基础分的 10%。防护复测不加分。</p>
      <p>总分优先，同分按个人用时排序。个人用时从首次答题到最后通关，包含离线时间。</p>
      <p>只统计活动内成绩。重置不清成绩与计时。</p>
    </details>
  );
}
