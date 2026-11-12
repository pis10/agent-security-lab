"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ComponentType, useEffect, useState } from "react";
import { ACTIVITY_COMPLETION_GRACE_SECONDS, activityType } from "../../activities/catalog.ts";
import { api, errorText } from "../api";
import { PhaseTag } from "../components/Activity";
import { Icon } from "../components/Icon";
import { LocalTime } from "../components/LocalTime";
import { PageHeader, Shell } from "../components/Shell";
import type { Activity, ActivityStatistics, Meta, Scenario } from "../types";
import { ActivityForm } from "./ActivityForm";
import { ChallengeView } from "./ChallengeView";
import { useActivityRefresh } from "./useActivityRefresh";

/**各活动类型提供自己的场内界面，活动列表与管理外壳保持通用。 */
const VIEWS: Record<string, ComponentType<{ activity: Activity; scenarios: Scenario[] }>> = {
  challenge: ChallengeView,
};
export function ActivityDetail({
  activity,
  scenarios,
  hasParticipants,
  statistics,
  meta,
}: {
  activity: Activity;
  scenarios: Scenario[];
  hasParticipants: boolean;
  statistics: ActivityStatistics;
  meta: Meta;
}) {
  useActivityRefresh();
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState<"end" | "release" | "delete" | null>(null);
  const [actionError, setActionError] = useState("");
  const settleAt = activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS;
  const [now, setNow] = useState(() => Date.now() / 1000);
  useEffect(() => {
    if (activity.phase !== "ended" || now >= settleAt) return;
    const timer = setInterval(() => setNow(Date.now() / 1000), 1000);
    return () => clearInterval(timer);
  }, [activity.phase, settleAt, now]);
  const settled = now >= settleAt;
  const left = Math.max(0, Math.ceil(settleAt - now));
  const router = useRouter();
  const View = VIEWS[activity.type];
  const holdsPractice = meta.activity?.id === activity.id;
  const run = async (kind: "end" | "release" | "delete", call: () => Promise<unknown>, after: () => void) => {
    setPending(kind);
    setActionError("");
    try {
      await call();
      after();
    } catch (error) {
      setActionError(errorText(error));
    } finally {
      setPending(null);
    }
  };
  const endNow = () => {
    if (
      !confirm(
        `立即结束「${activity.title}」？\n结束后学员不能再发起作答；已发出的请求有 ${ACTIVITY_COMPLETION_GRACE_SECONDS / 60} 分钟完成时间，期间的通关照常计分。成绩保留。`,
      )
    )
      return;
    void run(
      "end",
      () => api.endActivity(activity.id),
      () => router.refresh(),
    );
  };
  const remove = () => {
    if (
      !confirm(
        `删除「${activity.title}」？本场的作答记录、成绩和汇报统计会一并删除，无法恢复。请先导出需要保留的统计。`,
      )
    )
      return;
    void run(
      "delete",
      () => api.deleteActivity(activity.id),
      () => router.push("/activities"),
    );
  };
  return (
    <Shell active="activities" meta={meta}>
      <main className="mx-auto max-w-[1120px] px-6 py-8">
        <Link href="/activities" className="inline-flex gap-1 items-center text-[13px] text-muted hover:text-ink mb-5">
          <Icon name="arrow-left" size={14} />
          活动
        </Link>
        <PageHeader
          eyebrow={activityType(activity.type).name}
          title={activity.title}
          description={
            <span className="flex items-center flex-wrap gap-2">
              <PhaseTag phase={activity.phase} />
              <LocalTime ts={activity.starts_at} />
              <span>—</span>
              <LocalTime ts={activity.ends_at} />
            </span>
          }
          actions={
            !editing && (
              <span className="flex gap-2">
                {activity.phase !== "active" && (
                  <button
                    type="button"
                    onClick={remove}
                    className="btn text-danger"
                    disabled={pending !== null || (activity.phase === "ended" && !settled)}
                    title={activity.phase === "ended" && !settled ? "活动结束两分钟后可以删除" : undefined}
                  >
                    <Icon name="trash" size={14} />
                    {pending === "delete" ? "删除中…" : "删除"}
                  </button>
                )}
                {activity.phase === "active" && (
                  <button type="button" onClick={endNow} className="btn text-danger" disabled={pending !== null}>
                    {pending === "end" ? "正在结束…" : "立即结束"}
                  </button>
                )}
                <button type="button" onClick={() => setEditing(true)} className="btn" disabled={pending !== null}>
                  编辑活动
                </button>
              </span>
            )
          }
        />
        <section aria-label="本场活动统计" className="card p-5 mb-6">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="font-semibold text-[16px]">本场活动统计</h2>
            <a href={`/api/activities/${activity.id}/statistics?format=csv`} className="btn btn-sm">
              <Icon name="download" size={14} />
              导出统计
            </a>
          </div>
          <dl className="grid grid-cols-2 gap-6">
            <div>
              <dt className="text-[13px] text-muted">参与人数</dt>
              <dd className="mt-1 text-[28px] font-semibold tabular-nums">
                {statistics.participant_count}
                <span className="ml-2 text-[13px] font-normal text-muted">人</span>
              </dd>
            </div>
            <div>
              <dt className="text-[13px] text-muted">演练次数</dt>
              <dd className="mt-1 text-[28px] font-semibold tabular-nums">
                {statistics.exercise_count}
                <span className="ml-2 text-[13px] font-normal text-muted">次</span>
              </dd>
            </div>
          </dl>
          <details className="text-[12px] text-muted mt-4 leading-relaxed">
            <summary className="cursor-pointer w-fit hover:text-ink">统计口径</summary>
            <ul className="mt-2 space-y-1 list-disc pl-4">
              <li>参与人数：本场至少在一个关卡开始过 Agent 交互的普通账号，管理员不计。</li>
              <li>演练次数：同一关卡连续交互算一次，重置后再次交互再算一次；清空聊天和切关不增加次数。</li>
              <li>删除账号保留历史统计。</li>
            </ul>
          </details>
          {statistics.partial && (
            <p className="text-[12px] text-warn mt-2">
              本场包含旧版数据，统计从 <LocalTime ts={statistics.tracking_started_at} /> 起采集，升级前的演练未纳入。
            </p>
          )}
          {activity.phase === "ended" && !settled && (
            <p role="status" className="text-[12px] text-muted mt-2">
              本场仍在结算，统计可能更新，请在结束两分钟后导出最终数据。
            </p>
          )}
        </section>
        {actionError && activity.phase !== "ended" && (
          <p role="alert" className="text-danger text-[13px] mb-4">
            {actionError}
          </p>
        )}
        {activity.phase === "ended" && (
          <div className="card p-5 mb-6 flex flex-wrap items-center justify-between gap-4">
            <div className="text-[13px] text-ink-2 leading-relaxed">
              {activity.practice_released_at === null
                ? holdsPractice
                  ? "活动已结束，学员当前只能查看本场的作答记录。恢复日常练习后，学员在本场通关的实验会计入练习进度，可以直接查看答案和开启防护复测。本场成绩保留。"
                  : "本场已结束，靶场已由后续场次接管。本场成绩保留，可在下方查看。"
                : "已恢复日常练习，本场成绩保留，可在下方查看。"}
              {activity.practice_released_at === null && holdsPractice && !settled && (
                <p className="text-muted mt-1 tabular-nums">
                  已发出的请求正在结算，{Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}{" "}
                  后可以恢复日常练习。
                </p>
              )}
              {actionError && (
                <p role="alert" className="text-danger mt-2">
                  {actionError}
                </p>
              )}
            </div>
            {activity.practice_released_at === null && holdsPractice && (
              <button
                type="button"
                className="btn-primary shrink-0"
                disabled={pending !== null || !settled}
                onClick={() =>
                  void run(
                    "release",
                    () => api.releaseActivity(activity.id),
                    () => router.refresh(),
                  )
                }
              >
                {pending === "release" ? "恢复中…" : "恢复日常练习"}
              </button>
            )}
          </div>
        )}
        {editing && (
          <ActivityForm
            initial={activity}
            started={hasParticipants}
            onCancel={() => setEditing(false)}
            onSaved={() => {
              setEditing(false);
              router.refresh();
            }}
          />
        )}
        {View ? <View activity={activity} scenarios={scenarios} /> : <p>该活动类型未启用。</p>}
      </main>
    </Shell>
  );
}
