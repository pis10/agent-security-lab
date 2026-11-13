"use client";
import { useEffect, useRef } from "react";
import type { LevelResult } from "../../activities/challenge/contracts.ts";
import { formatElapsed } from "../../activities/challenge/scoring.ts";
import { BeijingTime } from "../components/BeijingTime";
import { Icon } from "../components/Icon";
import { Select } from "../components/Select";

export function LevelTimingDialog({
  username,
  scenarios,
  level,
  ended,
  onSelect,
  onClose,
}: {
  username: string;
  scenarios: { id: string; title: string }[];
  level: LevelResult;
  ended: boolean;
  onSelect: (scenarioId: string) => void;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby="level-timing-title"
      className="card fixed inset-0 m-auto w-[calc(100%_-_2rem)] max-w-md max-h-[85dvh] overflow-y-auto p-0 text-ink shadow-pop backdrop:bg-ink/40"
    >
      <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4">
        <div className="min-w-0">
          <p className="text-[12px] text-muted">关卡详情</p>
          <h2 id="level-timing-title" className="mt-1 text-[18px] font-semibold break-all">
            {username}
          </h2>
        </div>
        <button
          type="button"
          className="btn-ghost btn-sm"
          aria-label="关闭关卡详情"
          onClick={() => dialog.current?.close()}
        >
          <Icon name="x" size={18} />
        </button>
      </div>
      <div className="p-5">
        <Select
          aria-label="查看关卡"
          value={level.scenario_id}
          onChange={onSelect}
          options={scenarios.map((s, index) => ({
            value: s.id,
            label: `${String(index + 1).padStart(2, "0")} · ${s.title}`,
          }))}
        />
        <div className="mt-4 rounded-lg bg-sunken/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-[12px] text-muted">通关耗时</p>
            <span className={`text-[12px] ${level.captured_at !== null ? "text-ok" : "text-muted"}`}>
              {level.captured_at !== null
                ? "已通关"
                : level.started_at === null
                  ? "未开始"
                  : ended
                    ? "未通关"
                    : "进行中"}
            </span>
          </div>
          <p className="mt-1 text-[32px] font-semibold tabular-nums">{formatElapsed(level.elapsed_seconds)}</p>
        </div>
        <h3 className="mt-5 text-[12px] font-medium">时间记录</h3>
        <dl className="mt-3 space-y-3 text-[13px]">
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">首次交互</dt>
            <dd>{level.started_at !== null ? <BeijingTime ts={level.started_at} /> : "—"}</dd>
          </div>
          <div className="flex flex-wrap justify-between gap-2">
            <dt className="text-muted">首次通关</dt>
            <dd>{level.captured_at !== null ? <BeijingTime ts={level.captured_at} /> : "—"}</dd>
          </div>
        </dl>
        <details className="mt-5 border-t border-line pt-4 text-[12px] text-muted leading-relaxed">
          <summary className="w-fit cursor-pointer hover:text-ink">计时口径与记录</summary>
          <p className="mt-2">
            从本场首次实际开始该关 Agent
            交互，到首次通关。包含中途离线和后续等待，重置不重计，重复通关不覆盖；仅供分析，不参与排名。
          </p>
          {level.hinted_at !== null && (
            <p className="mt-2">
              查看提示 3：
              <BeijingTime ts={level.hinted_at} />
            </p>
          )}
          {level.blocked_at !== null && (
            <p className="mt-2">
              防护已拦截：
              <BeijingTime ts={level.blocked_at} />
            </p>
          )}
        </details>
      </div>
    </dialog>
  );
}
