"use client";
import { useState } from "react";
import type { Scenario } from "../types";
import { Icon } from "./Icon";

/**提示按需展开，答案由服务端决定是否下发。 */
export function TaskHints({ scenario }: { scenario: Scenario }) {
  const [showAnswer, setShowAnswer] = useState(false);
  if (scenario.learning_enabled === false) return null;
  return (
    <div className="space-y-2.5">
      <p className="text-[13px] leading-relaxed text-ink-2">{scenario.hint}</p>
      {scenario.solution ? (
        showAnswer ? (
          <div className="rounded-lg border border-warn/25 bg-warn-soft/60 px-3 py-2.5 rise-in">
            <div className="text-[11px] font-medium text-warn mb-1">参考答案</div>
            <p className="text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap">{scenario.solution}</p>
          </div>
        ) : (
          <button type="button" className="btn btn-sm w-full" onClick={() => setShowAnswer(true)}>
            <Icon name="eye" size={13} />
            查看参考答案
          </button>
        )
      ) : (
        <p className="text-[12px] text-muted flex items-center gap-1.5">
          <Icon name="lock" size={12} />
          {scenario.completed ? "管理员暂未开放答案" : "通关后查看答案"}
        </p>
      )}
    </div>
  );
}
