"use client";
import type { FormEvent } from "react";
import { useEffect, useState } from "react";
import { api, errorText } from "./api";
import { AdminFrame } from "./components/AdminFrame";
import { PhaseTag } from "./components/Contest";
import { Icon } from "./components/Icon";
import { LocalTime } from "./components/LocalTime";
import type { Contest, Meta, ProgressMap } from "./types";

/**datetime-local 的值是不带时区的本地时间。 */
function toLocalInput(ts: number): string {
  const d = new Date(ts * 1000);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ContestAdmin({
  initial,
  meta,
  progress,
  scenarioCount,
}: {
  initial: Contest | null;
  meta: Meta;
  progress: ProgressMap;
  scenarioCount: number;
}) {
  const [contest, setContest] = useState(initial);
  const [creating, setCreating] = useState(initial === null);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!initial) return;
    setStart(toLocalInput(initial.starts_at));
    setEnd(toLocalInput(initial.ends_at));
  }, [initial]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const input = { title, starts_at: new Date(start).getTime() / 1000, ends_at: new Date(end).getTime() / 1000 };
    setSaving(true);
    setError("");
    setSaved(false);
    (creating ? api.createContest(input) : api.updateContest(input))
      .then((r) => {
        setContest(r.contest);
        setCreating(false);
        setSaved(true);
      })
      .catch((err) => setError(errorText(err)))
      .finally(() => setSaving(false));
  };

  const startNext = () => {
    if (!confirm("新建后排名页切换到新一场，上一场的榜单不再显示。已经导出上一场的榜单了吗？")) return;
    setCreating(true);
    setSaved(false);
    setTitle("");
    setStart("");
    setEnd("");
  };

  return (
    <AdminFrame
      active="contest"
      meta={meta}
      progress={progress}
      scenarioCount={scenarioCount}
      title="排名活动"
      description="只统计起止时间内的成绩。从创建到结束，学员看不到答案，原理通关后才显示；活动开始后提示按条解锁并扣分。管理员和已停用的账号不上榜。"
      actions={
        contest && (
          <a href="/api/admin/contest" className="btn">
            <Icon name="download" size={14} />
            导出 CSV
          </a>
        )
      }
    >
      <section className="card p-5 max-w-[560px]">
        {contest && !creating && (
          <div className="mb-4 flex flex-wrap items-center gap-2 text-[13px] text-ink-2">
            <PhaseTag phase={contest.phase} />
            <LocalTime ts={contest.starts_at} />
            <span aria-hidden>–</span>
            <LocalTime ts={contest.ends_at} />
          </div>
        )}
        <h2 className="text-[14px] font-semibold text-ink">{creating ? "新建活动" : "当前活动"}</h2>
        <form onSubmit={submit} className="mt-3 space-y-4">
          <label className="block">
            <span className="block text-[13px] font-medium text-ink-2 mb-1.5">名称</span>
            <input value={title} onChange={(e) => setTitle(e.target.value)} required className="field h-9" />
          </label>
          <div className="grid gap-4 grid-cols-2">
            <label className="block">
              <span className="block text-[13px] font-medium text-ink-2 mb-1.5">开始时间</span>
              <input
                type="datetime-local"
                value={start}
                onChange={(e) => setStart(e.target.value)}
                required
                className="field h-9"
              />
            </label>
            <label className="block">
              <span className="block text-[13px] font-medium text-ink-2 mb-1.5">结束时间</span>
              <input
                type="datetime-local"
                value={end}
                onChange={(e) => setEnd(e.target.value)}
                required
                className="field h-9"
              />
            </label>
          </div>
          {error && (
            <p role="alert" className="text-[13px] text-danger">
              {error}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? "保存中…" : creating ? "创建活动" : "保存"}
            </button>
            {contest?.phase === "ended" && !creating && (
              <button type="button" onClick={startNext} className="btn">
                新建下一场
              </button>
            )}
            {saved && <span className="text-[12px] text-ok">已保存</span>}
          </div>
        </form>
      </section>
    </AdminFrame>
  );
}
