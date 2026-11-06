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
  const [releasing, setReleasing] = useState(false);
  const [releaseError, setReleaseError] = useState("");
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (activity.phase !== "ended") return;
    const remaining = (activity.ends_at + ACTIVITY_COMPLETION_GRACE_SECONDS) * 1000 - Date.now();
    if (remaining <= 0) {
      setSettled(true);
      return;
    }
    setSettled(false);
    const timer = setTimeout(() => setSettled(true), remaining);
    return () => clearTimeout(timer);
  }, [activity.phase, activity.ends_at]);
  const router = useRouter();
  const View = VIEWS[activity.type];
  const holdsPractice = meta.activity?.id === activity.id;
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
              <button type="button" onClick={() => setEditing(true)} className="btn">
                编辑活动
              </button>
            )
          }
        />
        {activity.phase === "ended" && (
          <div className="card p-5 mb-6 flex flex-wrap items-center justify-between gap-4">
            <div className="text-[13px] text-ink-2 leading-relaxed">
              {activity.practice_released_at === null
                ? holdsPractice
                  ? "活动已结束。学员仍停留在本场记录，不开放答案和防护。恢复日常练习后，将按原有练习规则显示答案与防护，本场成绩保留。"
                  : "本场已结束，当前已不由本场接管。本场成绩保留供管理员查看。"
                : "已恢复日常练习，本场成绩保留供管理员查看。"}
              {activity.practice_released_at === null && holdsPractice && !settled && (
                <p className="text-muted mt-1">
                  已受理任务结算中，活动结束 {ACTIVITY_COMPLETION_GRACE_SECONDS / 60} 分钟后可恢复练习。
                </p>
              )}
              {releaseError && (
                <p role="alert" className="text-danger mt-2">
                  {releaseError}
                </p>
              )}
            </div>
            {activity.practice_released_at === null && holdsPractice && (
              <button
                type="button"
                className="btn-primary shrink-0"
                disabled={releasing || !settled}
                onClick={async () => {
                  setReleasing(true);
                  setReleaseError("");
                  try {
                    await api.releaseActivity(activity.id);
                    router.refresh();
                  } catch (error) {
                    setReleaseError(errorText(error));
                  } finally {
                    setReleasing(false);
                  }
                }}
              >
                {releasing ? "恢复中…" : "恢复日常练习"}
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
