"use client";
import { useState } from "react";
import { HINT_PENALTY } from "../../activities/challenge/scoring.ts";
import { api, errorText } from "../api";
import type { Scenario } from "../types";
import { Icon } from "./Icon";

const LEVELS = ["入手点", "关键点", "接近答案"];

/**三级提示逐条展开。活动中通关前，第 3 条由服务端在确认后下发并记录扣分；参考答案只在日常练习中下发。 */
export function TaskHints({ scenario, activityId }: { scenario: Scenario; activityId?: number }) {
  const [shown, setShown] = useState(0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [finalHint, setFinalHint] = useState(scenario.hints[2]);
  const [used, setUsed] = useState(Boolean(scenario.final_hint_used));
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const activity = scenario.retest_enabled === false;
  const cost = finalHint ? 0 : (scenario.final_hint_cost ?? 0);
  const hints = [scenario.hints[0], scenario.hints[1], finalHint];

  const next = () => {
    if (shown === 2 && cost > 0) {
      setConfirming(true);
      return;
    }
    setShown(shown + 1);
  };
  const reveal = () => {
    setBusy(true);
    setError("");
    api
      .revealHint(scenario.id, activityId)
      .then(({ hint }) => {
        setFinalHint(hint);
        setUsed(true);
        setConfirming(false);
        setShown(3);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-2.5">
      <p className="text-[12px] text-muted">
        {scenario.final_hint_cost
          ? `提示逐条展开，越往后越具体。第 3 条在通关前查看，本实验得分减 ${HINT_PENALTY} 分。`
          : "提示逐条展开，越往后越具体。"}
      </p>
      {shown > 0 && (
        <ol className="space-y-2">
          {hints.slice(0, shown).map((hint, i) => (
            <li key={LEVELS[i]} className="rounded-lg border border-line bg-sunken/40 px-3 py-2.5 rise-in">
              <div className="text-[11px] font-medium text-muted mb-1">
                提示 {i + 1} · {LEVELS[i]}
              </div>
              <p className="text-[13px] leading-relaxed text-ink-2">{hint}</p>
              {i === 2 && activity && used && (
                <p className="mt-1.5 text-[11px] text-warn">已在通关前查看，本实验通关得分减 {HINT_PENALTY} 分</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {confirming ? (
        <div className="rounded-lg border border-warn/25 bg-warn-soft/60 px-3 py-2.5 rise-in">
          <p className="text-[13px] leading-relaxed text-ink-2">
            第 3 条提示接近答案。查看后，本实验通关得分减 {cost} 分，确认查看？
          </p>
          {error && <p className="mt-1.5 text-[12px] text-danger">{error}</p>}
          <div className="mt-2 flex gap-2">
            <button type="button" className="btn btn-sm" disabled={busy} onClick={reveal}>
              {busy ? "加载中…" : `确认查看（减 ${cost} 分）`}
            </button>
            <button type="button" className="btn-ghost btn-sm" disabled={busy} onClick={() => setConfirming(false)}>
              取消
            </button>
          </div>
        </div>
      ) : (
        shown < hints.length && (
          <button type="button" className="btn btn-sm w-full" onClick={next}>
            <Icon name="lightbulb" size={13} />
            查看提示 {shown + 1}：{LEVELS[shown]}
            {shown === 2 && cost > 0 && <span className="text-warn">（减 {cost} 分）</span>}
          </button>
        )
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
