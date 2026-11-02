"use client";
import { useEffect, useState } from "react";
import { SCORE } from "../core/contest.ts";
import { api, errorText } from "./api";
import { Tag } from "./components/Badge";
import { Icon } from "./components/Icon";
import { LocalTime } from "./components/LocalTime";
import { PageHeader, Shell } from "./components/Shell";
import type { ContestPhase, Leaderboard, Meta, ProgressMap } from "./types";

export const PHASE_LABELS: Record<ContestPhase, string> = { pending: "未开始", active: "进行中", ended: "已结束" };

export function PhaseTag({ phase }: { phase: ContestPhase }) {
  return <Tag tone={phase === "active" ? "ok" : undefined}>{PHASE_LABELS[phase]}</Tag>;
}

export function LeaderboardView({
  initial,
  meta,
  progress,
  scenarioCount,
  selfId,
  isAdmin,
}: {
  initial: Leaderboard;
  meta: Meta;
  progress: ProgressMap;
  scenarioCount: number;
  selfId: number;
  isAdmin: boolean;
}) {
  const [board, setBoard] = useState(initial);
  const [error, setError] = useState("");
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
    const timer = setInterval(refresh, 10_000);
    return () => clearInterval(timer);
  }, []);

  const { contest, rows } = board;
  return (
    <Shell active="leaderboard" meta={meta} progress={progress} scenarioCount={scenarioCount}>
      <main className="mx-auto max-w-[960px] px-4 sm:px-6 py-6 sm:py-8">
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
          <p className="text-[12px] text-muted mb-3 leading-relaxed">
            每关通关 +{SCORE.capture}，通关后开启全部防护复测并实际拦截 +{SCORE.blocked}，通关前每看一条提示 -
            {SCORE.hint}
            ；同分时先达到该分数者在前。只算活动期间的成绩，重置进度不影响。活动期间不提供答案。
          </p>
        )}
        <div className="card overflow-x-auto">
          <table className="w-full text-left text-[13px] min-w-[640px]">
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
                  实际拦截
                </th>
                <th scope="col" className="px-3 py-2.5 font-medium text-right">
                  提示
                </th>
                <th scope="col" className="px-4 py-2.5 font-medium">
                  最后得分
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
                    <LocalTime ts={r.last_score_at} />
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
