"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { activityType } from "../../activities/catalog.ts";
import { PhaseTag } from "../components/Activity";
import { Icon } from "../components/Icon";
import { LocalTime } from "../components/LocalTime";
import { Pagination, usePagination } from "../components/Pagination";
import { PageHeader, Shell } from "../components/Shell";
import type { Activity, Meta } from "../types";
import { ActivityForm } from "./ActivityForm";
import { useActivityRefresh } from "./useActivityRefresh";
export function Activities({ initial, meta }: { initial: Activity[]; meta: Meta }) {
  useActivityRefresh();
  const router = useRouter();
  const [creating, setCreating] = useState(false);
  const [filter, setFilter] = useState("all");
  const entries = initial.filter((a) => filter === "all" || a.phase === filter);
  const listPage = usePagination(entries, 12, filter);
  return (
    <Shell active="activities" meta={meta}>
      <main className="mx-auto max-w-[1120px] px-6 py-8">
        <PageHeader
          title="活动"
          actions={
            !creating && (
              <button className="btn-primary" type="button" onClick={() => setCreating(true)}>
                <Icon name="plus" size={15} />
                新建活动
              </button>
            )
          }
        />
        {creating && (
          <ActivityForm onCancel={() => setCreating(false)} onSaved={(a) => router.push(`/activities/${a.id}`)} />
        )}
        <fieldset className="flex gap-1 mb-5" aria-label="活动状态">
          {[
            ["all", "全部"],
            ["active", "进行中"],
            ["pending", "未开始"],
            ["ended", "已结束"],
          ].map(([value, label]) => (
            <button
              type="button"
              key={value}
              aria-pressed={filter === value}
              className={`btn btn-sm ${filter === value ? "bg-sunken text-ink" : "border-transparent text-muted"}`}
              onClick={() => setFilter(value)}
            >
              {label}
            </button>
          ))}
        </fieldset>
        <div className="grid gap-4 md:grid-cols-2">
          {listPage.items.map((a) => (
            <Link
              key={a.id}
              href={`/activities/${a.id}`}
              className="card p-5 hover:border-line-strong transition-colors group"
            >
              <div className="flex justify-between gap-3 items-center">
                <span className="text-[12px] text-muted">{activityType(a.type).name}</span>
                <PhaseTag phase={a.phase} />
              </div>
              <h2 className="mt-3 mb-4 text-[19px] font-semibold text-ink">{a.title}</h2>
              <div className="text-[12px] text-ink-2 flex flex-wrap gap-1.5">
                <LocalTime ts={a.starts_at} />
                <span>—</span>
                <LocalTime ts={a.ends_at} />
              </div>
              <div className="mt-5 flex justify-between items-center text-[13px]">
                <span />
                <span className="flex gap-1 items-center text-brand">
                  查看活动
                  <Icon name="arrow-right" size={14} />
                </span>
              </div>
            </Link>
          ))}
        </div>
        <Pagination {...listPage} label="活动" />
        {!entries.length && (
          <div className="card py-16 text-center text-muted text-[14px]">
            {initial.length ? "没有符合条件的活动" : "暂无活动"}
          </div>
        )}
      </main>
    </Shell>
  );
}
