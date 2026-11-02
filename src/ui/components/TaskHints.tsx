"use client";
import { useState } from "react";
import { hintCost } from "../../core/contest.ts";
import { api, errorText } from "../api";
import type { Scenario } from "../types";
import { Icon } from "./Icon";

/**逐级展开：先给方向，再给线索，最后才是答案；答案由服务端决定是否下发。
 *
 * 排名活动期间提示也在服务端：已解锁的随页面下发，其余逐条调接口解锁并扣分。
 */
export function TaskHints({ scenario, pending = false }: { scenario: Scenario; pending?: boolean }) {
  const inContest = scenario.hints_locked !== undefined;
  const [hints, setHints] = useState(scenario.hints);
  const [locked, setLocked] = useState(scenario.hints_locked ?? 0);
  const [count, setCount] = useState(inContest ? scenario.hints.length : 0);
  const [showAnswer, setShowAnswer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const total = hints.length + locked;
  const allHints = count >= total;

  const nextHint = () => {
    if (!inContest) return setCount(count + 1);
    setBusy(true);
    setError("");
    api
      .contestHint(scenario.id, count)
      .then((r) => {
        setHints(r.hints);
        setLocked(r.hints_locked);
        setCount(r.hints.length);
      })
      .catch((e) => setError(errorText(e)))
      .finally(() => setBusy(false));
  };

  return (
    <div className="space-y-2.5">
      {hints.slice(0, count).map((hint, i) => (
        <div key={hint} className="rounded-lg border border-line bg-sunken/60 px-3 py-2.5 rise-in">
          <div className="text-[11px] font-medium text-muted mb-1">提示 {i + 1}</div>
          <p className="text-[13px] leading-relaxed text-ink-2">{hint}</p>
        </div>
      ))}
      {pending && (
        <p className="text-[12px] text-muted flex items-center gap-1.5">
          <Icon name="lock" size={12} />
          活动开始后可以解锁提示
        </p>
      )}
      {!pending && !allHints && (
        <button type="button" className="btn btn-sm w-full" disabled={busy} onClick={nextHint}>
          <Icon name="lightbulb" size={13} />
          {count === 0 ? "卡住了？看提示 1" : `看提示 ${count + 1}`}
          <span className="text-muted font-normal">
            {inContest ? (scenario.completed ? "免费" : `-${hintCost(scenario.id)} 分`) : `${count + 1}/${total}`}
          </span>
        </button>
      )}
      {error && (
        <p role="alert" className="text-[12px] text-danger">
          {error}
        </p>
      )}
      {!pending &&
        (scenario.solution ? (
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
            {scenario.completed ? "管理员暂未开放答案" : "通关后开放答案"}
          </p>
        ))}
    </div>
  );
}
