"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChallengeResults } from "../../activities/challenge/contracts.ts";
import { capturePoints, HINT_PENALTY } from "../../activities/challenge/scoring.ts";
import { api, errorText } from "../api";
import { rangeUrl } from "../catalog";
import { ExperimentBadge } from "../components/Badge";
import { Icon } from "../components/Icon";
import type { Activity, Scenario } from "../types";
import { ChallengeProgress } from "./ChallengeProgress";
import { LeaderboardTable } from "./LeaderboardTable";
export function ChallengeView({ activity, scenarios }: { activity: Activity; scenarios: Scenario[] }) {
  const [tab, setTab] = useState("levels");
  const [data, setData] = useState<ChallengeResults | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    if (tab === "levels") return;
    let cancelled = false;
    const refresh = () => {
      if (document.hidden) return;
      api
        .activityResults<ChallengeResults>(activity.id)
        .then((r) => {
          if (!cancelled) {
            setData(r);
            setError("");
          }
        })
        .catch((e) => {
          if (!cancelled) setError(errorText(e));
        });
    };
    refresh();
    const timer = setInterval(refresh, 10000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [activity.id, tab]);
  const tabs = [
    ["levels", "实验"],
    ["progress", "参与进度"],
    ["ranking", "排名"],
  ];
  return (
    <>
      <nav aria-label="活动内容" className="flex gap-5 border-b border-line mb-5">
        {tabs.map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-current={tab === id ? "page" : undefined}
            onClick={() => setTab(id)}
            className={`py-3 text-[14px] border-b-2 ${tab === id ? "border-brand text-ink font-medium" : "border-transparent text-muted hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </nav>
      {error && (
        <p role="alert" className="text-danger text-[13px] mb-4">
          {error}
        </p>
      )}
      {tab === "levels" ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
            <span className="text-[14px] text-ink-2">
              {scenarios.length} 个实验 · {scenarios.reduce((sum, s) => sum + (s.points ?? capturePoints(s.id)), 0)} 分
            </span>
            <span className="text-[12px] text-muted">通关前查看第 3 条提示，该实验得分减 {HINT_PENALTY} 分</span>
          </div>
          <div className="card divide-y divide-line">
            {scenarios.map((s) => (
              <div key={s.id} className="px-5 py-4 flex items-center gap-4">
                <ExperimentBadge tier={s.tier} />
                <div className="flex-1 min-w-0">
                  <h2 className="font-medium text-[15px]">{s.title}</h2>
                  <p className="mt-1 text-[12px] text-muted">
                    {s.points ?? capturePoints(s.id)} 分{s.completed ? " · 已通关" : ""}
                  </p>
                </div>
                {activity.phase === "active" ? (
                  <Link href={rangeUrl(s.target, s.id)} className="btn btn-sm">
                    {s.completed ? "再次演练" : "开始挑战"}
                    <Icon name="arrow-right" size={13} />
                  </Link>
                ) : (
                  <Icon name={s.completed ? "check" : "lock"} size={16} className="text-muted" />
                )}
              </div>
            ))}
          </div>
        </>
      ) : !data ? (
        <p className="text-muted text-[14px] py-10">正在加载…</p>
      ) : tab === "progress" ? (
        <ChallengeProgress key={activity.id} activity={activity} data={data} scenarios={scenarios} />
      ) : (
        <>
          <div className="flex justify-end mb-4">
            <a href={`/api/activities/${activity.id}/results?format=csv`} className="btn">
              <Icon name="download" size={14} />
              导出成绩
            </a>
          </div>
          <LeaderboardTable key={activity.id} rows={data.rows} scenarioCount={scenarios.length} />
        </>
      )}
    </>
  );
}
