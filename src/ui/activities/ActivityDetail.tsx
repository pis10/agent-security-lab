"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { type ComponentType, useState } from "react";
import { activityType } from "../../activities/catalog.ts";
import { PhaseTag } from "../components/Activity";
import { Icon } from "../components/Icon";
import { LocalTime } from "../components/LocalTime";
import { PageHeader, Shell } from "../components/Shell";
import type { ActivityEntry, Meta, Scenario } from "../types";
import { ActivityForm } from "./ActivityForm";
import { ChallengeView } from "./ChallengeView";
import { useActivityRefresh } from "./useActivityRefresh";

/**各活动类型提供自己的场内界面，活动列表与管理外壳保持通用。 */
const VIEWS: Record<string, ComponentType<{ activity: ActivityEntry; scenarios: Scenario[]; isAdmin: boolean }>> = {
  challenge: ChallengeView,
};
export function ActivityDetail({
  activity,
  scenarios,
  isAdmin,
  hasParticipants,
  meta,
}: {
  activity: ActivityEntry;
  scenarios: Scenario[];
  isAdmin: boolean;
  hasParticipants: boolean;
  meta: Meta;
}) {
  useActivityRefresh();
  const [editing, setEditing] = useState(false);
  const router = useRouter();
  const View = VIEWS[activity.type];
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
            isAdmin &&
            !editing && (
              <button type="button" onClick={() => setEditing(true)} className="btn">
                编辑活动
              </button>
            )
          }
        />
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
        {View ? <View activity={activity} scenarios={scenarios} isAdmin={isAdmin} /> : <p>该活动类型未启用。</p>}
      </main>
    </Shell>
  );
}
