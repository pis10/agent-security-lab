"use client";
import { useEffect, useState } from "react";
import { formatElapsed } from "../core/contest.ts";
import { api, errorText } from "./api";
import { ContestRules, MyStanding, PhaseTag, useContestStanding } from "./components/Contest";
import { Icon } from "./components/Icon";
import { LocalTime } from "./components/LocalTime";
import { PageHeader, Shell } from "./components/Shell";
import type { ContestStanding, Leaderboard, Meta, ProgressMap, Scenario } from "./types";

const REFRESH_MS = 10_000;

export function LeaderboardView({
  initial,
  initialStanding,
  meta,
  progress,
  scenarios,
  selfId,
  isAdmin,
}: {
  initial: Leaderboard;
  initialStanding: ContestStanding | null;
  meta: Meta;
  progress: ProgressMap;
  scenarios: Scenario[];
  selfId: number;
  isAdmin: boolean;
}) {
  const scenarioCount = scenarios.length;
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState("");
  const { standing } = useContestStanding(initialStanding, REFRESH_MS);
  useEffect(() => {
    const refresh = () => {
      if (document.hidden) return;
      api
        .leaderboard()
        .then((b) => {
          setBoard(b);
          setError("");
        })
        .catch((e) => setError(errorText(e)));
    };
    const timer = setInterval(refresh, REFRESH_MS);
    return () => clearInterval(timer);
  }, []);

  const { contest, rows } = board;
  return (
    <Shell active="leaderboard" meta={meta} progress={progress} scenarioCount={scenarioCount}>
      <main className="mx-auto max-w-[960px] px-6 py-8">
        <PageHeader
          title={contest?.title ?? "排名"}
          description={
            contest ? (
              <span className="flex flex-wrap items-center gap-2">
                <PhaseTag phase={contest.phase} />
                <LocalTime ts={contest.starts_at} />
                <span aria-hidden>–</span>
                <LocalTime ts={contest.ends_at} />
              </span>
            ) : undefined
          }
          actions={
            isAdmin && contest ? (
              <a href="/api/admin/contest" className="btn">
                <Icon name="download" size={14} />
                导出 CSV
              </a>
            ) : undefined
          }
        />
        {error && (
          <p role="alert" className="text-[13px] text-danger mb-3">
            {error}
          </p>
        )}
        {contest && (
          <div className="mb-3">
            <ContestRules />
          </div>
        )}
        {standing && !isAdmin && <MyStanding standing={standing} scenarios={scenarios} />}
        <div className="card overflow-hidden">
          <table className="w-full text-left text-[13px]">
            <thead className="bg-sunken/60 text-[12px] text-muted">
              <tr>
                <th scope="col" className="px-4 py-2.5 font-medium w-14">
                  名次
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium">
                  姓名
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium text-right">
                  总分
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium text-right">
                  通关
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium text-right">
                  防护复测
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium text-right">
                  提示
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  个人用时
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr
                  key={r.user_id}
                  className={`border-t border-line tabular-nums ${r.user_id === selfId ? "bg-sunken/60" : ""}`}
                >
                  <td className="px-4 py-2.5 font-medium text-ink">{r.rank}</td>
                  <td className="px-3 py-2.5">
                    <span className="text-ink font-medium">{r.display_name}</span>
                    {r.user_id === selfId && <span className="text-[11px] text-muted">（我）</span>}
                    {r.username && <div className="font-mono text-[12px] text-muted">{r.username}</div>}
                  </td>
                  <td className="px-3 py-2.5 text-right font-semibold text-ink">{r.score}</td>
                  <td className="px-3 py-2.5 text-right">
                    {r.captured}/{scenarioCount}
                  </td>
                  <td className="px-3 py-2.5 text-right">{r.blocked}</td>
                  <td className="px-3 py-2.5 text-right">{r.hints}</td>
                  <td className="px-4 py-2.5 text-[12px] text-muted whitespace-nowrap">
                    <span title={r.elapsed_seconds === null ? "旧成绩缺少计时记录" : "首次答题至最后得分"}>
                      {formatElapsed(r.elapsed_seconds)}
                    </span>
                  </td>
                </tr>
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-muted">
                    {contest ? "还没有人上榜" : "当前没有排名活动"}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </main>
    </Shell>
  );
}
