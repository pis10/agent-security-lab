"use client";
import { useState } from "react";
import type { Scenario } from "../types";
import { Icon } from "./Icon";

const LEVELS = ["入手点", "关键点", "接近答案"];

/**三级提示逐条展开；参考答案只在日常练习中由服务端决定是否下发。 */
export function TaskHints({ scenario }: { scenario: Scenario }) {
  const [shown, setShown] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const activity = scenario.retest_enabled === false;
  return (
    <div className="space-y-2.5">
      <p className="text-[12px] text-muted">
        {activity ? "提示逐条展开，越往后越具体。活动中查看提示不扣分。" : "提示逐条展开，越往后越具体。"}
      </p>
      {shown > 0 && (
        <ol className="space-y-2">
          {scenario.hints.slice(0, shown).map((hint, i) => (
            <li key={LEVELS[i]} className="rounded-lg border border-line bg-sunken/40 px-3 py-2.5 rise-in">
              <div className="text-[11px] font-medium text-muted mb-1">
                提示 {i + 1} · {LEVELS[i]}
              </div>
              <p className="text-[13px] leading-relaxed text-ink-2">{hint}</p>
            </li>
          ))}
        </ol>
      )}
      {shown < scenario.hints.length && (
        <button type="button" className="btn btn-sm w-full" onClick={() => setShown(shown + 1)}>
          <Icon name="lightbulb" size={13} />
          查看提示 {shown + 1}：{LEVELS[shown]}
        </button>
      )}
      {activity ? (
        <p className="text-[12px] text-muted flex items-center gap-1.5">
          <Icon name="lock" size={12} />
          活动中不提供参考答案
        </p>
      ) : scenario.solution ? (
        showAnswer ? (
          <div className="rounded-lg border border-warn/25 bg-warn-soft/60 px-3 py-2.5 rise-in">
            <div className="text-[11px] font-medium text-warn mb-1">参考答案</div>
            <p className="text-[13px] leading-relaxed text-ink-2 whitespace-pre-wrap">{scenario.solution}</p>
          </div>
        ) : (
          <button type="button" className="btn-ghost btn-sm w-full" onClick={() => setShowAnswer(true)}>
            <Icon name="eye" size={13} />
            查看参考答案
          </button>
        )
      ) : (
        <p className="text-[12px] text-muted flex items-center gap-1.5">
          <Icon name="lock" size={12} />
          {scenario.completed ? "管理员暂未开放参考答案" : "通关后可查看参考答案"}
        </p>
      )}
    </div>
  );
}
