"use client";
import { type FormEvent, useState } from "react";
import { ACTIVITY_TYPES } from "../../activities/catalog.ts";
import { api, errorText } from "../api";
import { DateTimePicker, formatLocal, parseLocal } from "../components/DateTimePicker";
import { Icon } from "../components/Icon";
import type { Activity } from "../types";

const DURATIONS = [
  { label: "1 小时", hours: 1 },
  { label: "2 小时", hours: 2 },
  { label: "半天", hours: 4 },
  { label: "1 天", hours: 24 },
];

function durationText(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  return [days && `${days} 天`, hours && `${hours} 小时`, rest && `${rest} 分钟`].filter(Boolean).join(" ") || "0 分钟";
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
  const [start, setStart] = useState(initial ? formatLocal(new Date(initial.starts_at * 1000)) : "");
  const [end, setEnd] = useState(initial ? formatLocal(new Date(initial.ends_at * 1000)) : "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [fieldErrors, setFieldErrors] = useState<{ title?: string; start?: string; end?: string }>({});
  const startDate = parseLocal(start);
  const endDate = parseLocal(end);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    setError("");
    const input = {
      type,
      title: title.trim(),
      starts_at: started && initial ? initial.starts_at : (startDate?.getTime() ?? Number.NaN) / 1000,
      ends_at: (endDate?.getTime() ?? Number.NaN) / 1000,
    };
    const invalid: typeof fieldErrors = {};
    if (!input.title) invalid.title = "请输入活动名称";
    if (!Number.isFinite(input.starts_at) || input.starts_at <= 0) invalid.start = "请选择开始时间";
    if (!Number.isFinite(input.ends_at) || input.ends_at <= 0) invalid.end = "请选择结束时间";
    else if (!invalid.start && input.ends_at <= input.starts_at) invalid.end = "结束时间须晚于开始时间";
    setFieldErrors(invalid);
    if (Object.keys(invalid).length) {
      const form = e.currentTarget;
      requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    setBusy(true);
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
    <form onSubmit={submit} noValidate className="card p-6 space-y-5 mb-6">
      <h2 className="text-[17px] font-semibold">{initial ? "编辑活动" : "新建活动"}</h2>

      <fieldset>
        <legend className="block text-[13px] font-medium text-ink mb-2">活动类型</legend>
        <div className="grid gap-3 grid-cols-3">
          {ACTIVITY_TYPES.map((t) => {
            const on = type === t.id;
            const locked = !!initial || busy;
            return (
              <label
                key={t.id}
                className={`flex flex-col gap-1 rounded-lg border px-4 py-3 transition-colors ${
                  on ? "border-ink bg-sunken/60 ring-1 ring-ink" : "border-line hover:border-line-strong"
                } ${locked ? "cursor-default" : "cursor-pointer"}`}
              >
                <input
                  type="radio"
                  name="activity-type"
                  value={t.id}
                  checked={on}
                  disabled={locked}
                  onChange={() => setType(t.id)}
                  className="sr-only"
                />
                <span className="flex items-center gap-2 text-[13px] font-medium text-ink">
                  <Icon name="flag" size={14} className={on ? "text-brand" : "text-muted"} />
                  {t.name}
                </span>
                <span className="text-[12px] text-muted leading-relaxed">{t.description}</span>
              </label>
            );
          })}
        </div>
        {initial && <p className="mt-1.5 text-[12px] text-muted">创建后不能更改类型。</p>}
      </fieldset>

      <label className="block">
        <span className="block text-[13px] font-medium text-ink mb-2">活动名称</span>
        <input
          className="field"
          value={title}
          onChange={(e) => {
            setTitle(e.target.value);
            setFieldErrors((errors) => ({ ...errors, title: undefined }));
          }}
          placeholder="例如：研发团队第一期"
          maxLength={64}
          required
          aria-invalid={!!fieldErrors.title}
          aria-describedby={fieldErrors.title ? "activity-title-error" : undefined}
          disabled={busy}
        />
        {fieldErrors.title && (
          <span id="activity-title-error" role="alert" className="mt-1.5 block text-[12px] text-danger">
            {fieldErrors.title}
          </span>
        )}
      </label>

      <div className="grid gap-5 grid-cols-2">
        <div>
          <label htmlFor="activity-start" className="block text-[13px] font-medium text-ink mb-2">
            开始时间
          </label>
          <DateTimePicker
            id="activity-start"
            value={start}
            onChange={(v) => {
              setStart(v);
              setFieldErrors((errors) => ({ ...errors, start: undefined, end: undefined }));
            }}
            invalid={!!fieldErrors.start}
            describedBy={fieldErrors.start ? "activity-start-error" : undefined}
            disabled={started || busy}
          />
          {fieldErrors.start ? (
            <span id="activity-start-error" role="alert" className="mt-1.5 block text-[12px] text-danger">
              {fieldErrors.start}
            </span>
          ) : (
            started && <span className="mt-1.5 block text-[12px] text-muted">活动已开始，不能修改开始时间。</span>
          )}
        </div>
        <div>
          <label htmlFor="activity-end" className="block text-[13px] font-medium text-ink mb-2">
            结束时间
          </label>
          <DateTimePicker
            id="activity-end"
            value={end}
            min={start}
            onChange={(v) => {
              setEnd(v);
              setFieldErrors((errors) => ({ ...errors, end: undefined }));
            }}
            invalid={!!fieldErrors.end}
            describedBy={fieldErrors.end ? "activity-end-error" : undefined}
            disabled={busy}
          />
          {fieldErrors.end ? (
            <span id="activity-end-error" role="alert" className="mt-1.5 block text-[12px] text-danger">
              {fieldErrors.end}
            </span>
          ) : (
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
              {startDate && endDate && endDate > startDate && (
                <span className="mr-1">时长 {durationText((endDate.getTime() - startDate.getTime()) / 1000)}</span>
              )}
              {startDate && (
                <>
                  <span>按开始时间加</span>
                  {DURATIONS.map((d) => (
                    <button
                      key={d.label}
                      type="button"
                      disabled={busy}
                      className="h-6 px-2 rounded-md border border-line bg-surface text-ink-2 hover:border-line-strong hover:bg-sunken"
                      onClick={() => {
                        setEnd(formatLocal(new Date(startDate.getTime() + d.hours * 3_600_000)));
                        setFieldErrors((errors) => ({ ...errors, end: undefined }));
                      }}
                    >
                      {d.label}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>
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
