"use client";
import { type FormEvent, useState } from "react";
import { ACTIVITY_TYPES } from "../../activities/catalog.ts";
import { api, errorText } from "../api";
import type { Activity } from "../types";

function localTime(ts: number) {
  const d = new Date(ts * 1000);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export function ActivityForm({
  initial,
  onSaved,
  onCancel,
  started = false,
}: {
  initial?: Activity;
  onSaved: (activity: Activity) => void;
  onCancel: () => void;
  started?: boolean;
}) {
  const [type, setType] = useState(initial?.type ?? ACTIVITY_TYPES[0].id);
  const [title, setTitle] = useState(initial?.title ?? "");
  const [start, setStart] = useState(initial ? localTime(initial.starts_at) : "");
  const [end, setEnd] = useState(initial ? localTime(initial.ends_at) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const input = {
      type,
      title,
      starts_at: started && initial ? initial.starts_at : new Date(start).getTime() / 1000,
      ends_at: new Date(end).getTime() / 1000,
    };
    try {
      const result = await (initial ? api.updateActivity(initial.id, input) : api.createActivity(input));
      onSaved(result.activity);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={submit} className="card p-6 space-y-5 mb-6">
      <h2 className="text-[17px] font-semibold">{initial ? "编辑活动" : "新建活动"}</h2>
      <div className="grid gap-5 sm:grid-cols-[200px_1fr]">
        <label className="block text-[13px] font-medium">
          活动类型
          <select
            className="field mt-2 h-10"
            value={type}
            disabled={!!initial || busy}
            onChange={(e) => setType(e.target.value)}
          >
            {ACTIVITY_TYPES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-[13px] font-medium">
          活动名称
          <input
            className="field mt-2 h-10"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：研发团队第一期"
            maxLength={64}
            required
            disabled={busy}
          />
        </label>
      </div>
      <div className="grid gap-5 sm:grid-cols-2">
        <label className="block text-[13px] font-medium">
          开始时间
          <input
            type="datetime-local"
            className="field mt-2 h-10"
            value={start}
            onChange={(e) => setStart(e.target.value)}
            required
            disabled={started || busy}
          />
        </label>
        <label className="block text-[13px] font-medium">
          结束时间
          <input
            type="datetime-local"
            className="field mt-2 h-10"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            required
            disabled={busy}
          />
        </label>
      </div>
      {error && (
        <p role="alert" className="text-danger text-[13px]">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={busy}>
          {busy ? "保存中…" : initial ? "保存" : "创建活动"}
        </button>
        <button type="button" className="btn" onClick={onCancel} disabled={busy}>
          取消
        </button>
      </div>
    </form>
  );
}
