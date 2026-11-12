"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { ChallengeLeaderboard } from "../../activities/challenge/contracts.ts";
import { formatElapsed } from "../../activities/challenge/scoring.ts";
import { api, errorText } from "../api";
import { PhaseTag } from "../components/Activity";
import { Icon } from "../components/Icon";
import { LocalTime } from "../components/LocalTime";
import { PageHeader, Shell } from "../components/Shell";
import { useSessionUser } from "../session";
import type { Meta } from "../types";
import { LeaderboardTable } from "./LeaderboardTable";

export function ActivityRanking({ initial, meta }: { initial: ChallengeLeaderboard; meta: Meta }) {
  const user = useSessionUser();
  const [data, setData] = useState(initial);
  const [page, setPage] = useState<number | "mine">(initial.page ?? 1);
  const [error, setError] = useState("");
  useEffect(() => {
    setData((current) => (page === 1 ? initial : current));
    setError("");
  }, [initial, page]);
  useEffect(() => {
    let disposed = false;
    let loading = false;
    const refresh = async () => {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const next = await api.activityLeaderboard(initial.activity.id, page);
        if (!disposed) {
          setData(next);
          setError("");
        }
      } catch (e) {
        if (!disposed) setError(errorText(e));
      } finally {
        loading = false;
      }
    };
    void refresh();
    const timer = setInterval(refresh, 10000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [initial.activity.id, page]);
  const mine = data.my_row ?? data.rows.find((row) => row.user_id === user?.id);
  return (
    <Shell meta={meta}>
      <main className="mx-auto w-full max-w-[1120px] px-6 py-8">
        <Link href="/" className="inline-flex gap-1 items-center text-[13px] text-muted hover:text-ink mb-5">
          <Icon name="arrow-left" size={14} />
          返回实验
        </Link>
        <PageHeader
          eyebrow={data.activity.title}
          title="活动排名"
          description={
            <span className="flex flex-wrap items-center gap-2">
              <PhaseTag phase={data.activity.phase} />
              <span>
                截止时间 <LocalTime ts={data.activity.ends_at} />
              </span>
            </span>
          }
        />
        {!user?.is_admin && (
          <section aria-label="我的成绩" className="card p-5 mb-5">
            <h2 className="text-[14px] font-medium mb-4">我的成绩</h2>
            {mine ? (
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-x-6 gap-y-5 tabular-nums">
                <div>
                  <dt className="text-[12px] text-muted">当前排名</dt>
                  <dd className="mt-1 flex items-baseline gap-1.5 text-[24px] leading-8 font-semibold text-brand">
                    {mine.rank}
                    <span className="text-[13px] font-normal text-muted">名</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-muted">总分</dt>
                  <dd className="mt-1 flex items-baseline gap-1.5 text-[24px] leading-8 font-semibold">
                    {mine.score}
                    <span className="text-[13px] font-normal text-muted">分</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-muted">已通关</dt>
                  <dd className="mt-1 flex items-baseline gap-1.5 text-[24px] leading-8 font-semibold">
                    {mine.captured}
                    <span className="text-[13px] font-normal text-muted">/ {data.scenario_count} 关</span>
                  </dd>
                </div>
                <div>
                  <dt className="text-[12px] text-muted">计分用时</dt>
                  <dd className="mt-1 text-[24px] leading-8 font-semibold whitespace-nowrap">
                    {formatElapsed(mine.elapsed_seconds)}
                  </dd>
                </div>
              </dl>
            ) : (
              <p className="text-[14px] text-muted">
                {data.activity.phase === "active"
                  ? "你还未上榜，通关第一个实验后即可参与排名。"
                  : "本场暂无你的通关成绩。"}
              </p>
            )}
          </section>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3 text-[13px] text-muted">
          <span>
            {data.participant_count} 人参加 · {data.total_rows ?? data.rows.length} 人上榜
          </span>
        </div>
        {error && (
          <p role="alert" className="text-danger text-[13px] mb-3">
            排名更新失败，当前保留上次结果：{error}
          </p>
        )}
        {data.activity.phase === "ended" && (
          <p className="text-[13px] text-muted mb-3">
            活动已结束；结束前已发出的请求会在两分钟内完成，期间排名仍可能更新。
          </p>
        )}
        <LeaderboardTable
          key={data.activity.id}
          rows={data.rows}
          scenarioCount={data.scenario_count}
          viewerId={user?.id}
          remote={{
            page: data.page ?? 1,
            total: data.total_rows ?? data.rows.length,
            myPage: data.my_page ?? null,
            onPage: setPage,
          }}
        />
        <details className="mt-4 text-[12px] text-muted leading-relaxed">
          <summary className="cursor-pointer w-fit hover:text-ink">计分规则</summary>
          <ul className="mt-2 space-y-1 list-disc pl-4">
            <li>通关后上榜，按总分排名；同分时计分用时短者优先。</li>
            <li>用时从本场首次作答到最近一次新关卡通关，有新通关时才更新；重复通关和重置不重新计时。</li>
            <li>用时包含中途离线，扣除系统排队和故障时间；通关前查看第 3 条提示会扣分。</li>
          </ul>
        </details>
      </main>
    </Shell>
  );
}
