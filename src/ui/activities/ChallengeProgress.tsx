"use client";
import { useState } from "react";
import type { ChallengeResults } from "../../activities/challenge/contracts.ts";
import { formatElapsed } from "../../activities/challenge/scoring.ts";
import { Icon } from "../components/Icon";
import { Pagination, usePagination } from "../components/Pagination";
import type { Activity, Scenario } from "../types";
import { LevelTimingDialog } from "./LevelTimingDialog";

export function ChallengeProgress({
  activity,
  data,
  scenarios,
}: {
  activity: Activity;
  data: ChallengeResults;
  scenarios: Scenario[];
}) {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<{ userId: number; scenarioId: string } | null>(null);
  const participants = data.participants.filter((p) => p.username.toLowerCase().includes(search.trim().toLowerCase()));
  const page = usePagination(participants, 20, `${activity.id}:${search}`);
  const selectedUser = data.participants.find((p) => p.user_id === selected?.userId);
  const selectedLevel = selectedUser?.levels.find((l) => l.scenario_id === selected?.scenarioId);
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-baseline gap-3">
          <h2 className="text-[16px] font-semibold">关卡通关耗时</h2>
          <span className="text-[12px] text-muted">{data.participants.length} 人</span>
        </div>
        <a href={`/api/activities/${activity.id}/results?format=csv&view=progress`} className="btn btn-sm">
          <Icon name="download" size={14} />
          导出明细
        </a>
      </div>
      <div className="card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 p-3 border-b border-line">
          <div className="relative w-full sm:w-60">
            <Icon name="search" size={15} className="absolute left-3 top-2.5 text-muted pointer-events-none" />
            <input
              className="field pl-9"
              aria-label="搜索参与账号"
              placeholder="搜索学员"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-4 text-[12px] text-muted">
            <span className="inline-flex items-center gap-1.5">
              <Icon name="check" size={13} className="text-ok" />
              已通关
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Icon name="clock" size={13} className="text-info" />
              进行中
            </span>
            <span>— 未开始</span>
          </div>
        </div>
        <section
          className="overflow-x-auto focus-visible:outline-2 focus-visible:outline-info focus-visible:-outline-offset-2"
          aria-label="关卡进度表"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: 横向滚动区域需可聚焦，便于使用方向键查看所有关卡。
          tabIndex={0}
        >
          <table className="w-full min-w-[980px] table-fixed text-[13px]" aria-label="关卡通关耗时">
            <colgroup>
              <col className="w-40" />
              {scenarios.map((s) => (
                <col key={s.id} />
              ))}
            </colgroup>
            <thead className="bg-sunken">
              <tr>
                <th
                  scope="col"
                  className="sticky left-0 z-10 bg-sunken px-4 py-3 text-left font-medium border-r border-line"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span>学员</span>
                    <span className="text-[11px] text-muted font-normal">通关</span>
                  </div>
                </th>
                {scenarios.map((s, index) => (
                  <th key={s.id} scope="col" className="px-2 py-3 text-center font-medium">
                    <span className="block text-[11px] text-muted tabular-nums font-normal">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <span className="flex items-center justify-center h-8 mt-0.5 text-[12px] leading-4">{s.title}</span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {page.items.map((p) => (
                <tr key={p.user_id} className="group border-t border-line hover:bg-sunken/30">
                  <th
                    scope="row"
                    className="sticky left-0 z-10 bg-surface group-hover:bg-sunken px-4 py-2.5 text-left border-r border-line font-medium"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate" title={p.username}>
                        {p.username}
                      </span>
                      <span className="text-[11px] text-muted tabular-nums font-normal shrink-0">
                        {p.levels.filter((l) => l.captured_at !== null).length}/{scenarios.length}
                      </span>
                    </div>
                  </th>
                  {scenarios.map((s) => {
                    const level = p.levels.find((l) => l.scenario_id === s.id);
                    if (!level || (level.started_at === null && level.captured_at === null))
                      return (
                        <td key={s.id} className="px-2 py-2.5 text-center text-muted">
                          <span aria-hidden="true">—</span>
                          <span className="sr-only">未开始</span>
                        </td>
                      );
                    const done = level.captured_at !== null;
                    const label = done
                      ? formatElapsed(level.elapsed_seconds)
                      : activity.phase === "ended"
                        ? "未通关"
                        : "进行中";
                    return (
                      <td key={s.id} className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          className={`inline-flex h-9 w-full max-w-28 items-center justify-center gap-1.5 rounded-md border border-transparent text-[12px] tabular-nums transition-colors hover:border-line-strong hover:bg-sunken focus-visible:outline-2 focus-visible:outline-info focus-visible:outline-offset-2 ${done ? "bg-sunken/50 text-ink-2" : "text-info"}`}
                          aria-label={`${p.username} · ${s.title} · ${done ? "已通关 " : ""}${label} · 查看详情`}
                          onClick={() => setSelected({ userId: p.user_id, scenarioId: s.id })}
                        >
                          <Icon name={done ? "check" : "clock"} size={13} className={done ? "text-ok" : "text-info"} />
                          {label}
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
              {!participants.length && (
                <tr>
                  <td colSpan={scenarios.length + 1} className="text-center text-muted py-12">
                    {search ? "没有匹配的学员" : "还没有人参加"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </section>
      </div>
      <Pagination {...page} label="参与进度" />
      {selectedUser && selectedLevel && (
        <LevelTimingDialog
          username={selectedUser.username}
          scenarios={scenarios}
          level={selectedLevel}
          ended={activity.phase === "ended"}
          onSelect={(scenarioId) => setSelected({ userId: selectedUser.user_id, scenarioId })}
          onClose={() => setSelected(null)}
        />
      )}
    </>
  );
}
