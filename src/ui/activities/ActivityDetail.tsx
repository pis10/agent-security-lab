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
import type { Activity, Meta, Scenario } from "../types";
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
  meta,
}: {
  activity: Activity;
  scenarios: Scenario[];
  hasParticipants: boolean;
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
    if (!confirm(`删除「${activity.title}」？活动还没开始，删除后不可恢复。`)) return;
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
                {activity.phase === "pending" && (
                  <button type="button" onClick={remove} className="btn text-danger" disabled={pending !== null}>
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
