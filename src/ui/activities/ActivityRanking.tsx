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
  const [error, setError] = useState("");
  useEffect(() => {
    setData(initial);
    setError("");
  }, [initial]);
  useEffect(() => {
    let disposed = false;
    let loading = false;
    const refresh = async () => {
      if (document.hidden || loading) return;
      loading = true;
      try {
        const next = await api.activityLeaderboard(initial.activity.id);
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
  }, [initial.activity.id]);
  const mine = data.rows.find((row) => row.user_id === user?.id);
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
            <h2 className="text-[14px] font-medium mb-3">我的成绩</h2>
            {mine ? (
              <div className="flex flex-wrap gap-x-8 gap-y-3 text-[14px] tabular-nums">
                <span>
                  第 <strong className="text-[22px] text-brand">{mine.rank}</strong> 名
                </span>
                <span>
                  总分 <strong>{mine.score}</strong>
                </span>
                <span>
                  已通关 {mine.captured}/{data.scenario_count}
                </span>
                <span>个人用时 {formatElapsed(mine.elapsed_seconds)}</span>
              </div>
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
            {data.participant_count} 人参加 · {data.rows.length} 人上榜
          </span>
          <span>每 10 秒自动更新</span>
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
        <LeaderboardTable rows={data.rows} scenarioCount={data.scenario_count} viewerId={user?.id} />
        <p className="mt-4 text-[12px] text-muted leading-relaxed">
          按总分从高到低排名，同分时个人用时更短者优先。总分已扣除提示扣分，个人用时已扣除排队和故障时间。仅通关过实验的学员上榜。
        </p>
      </main>
    </Shell>
  );
}
