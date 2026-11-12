"use client";
import { useEffect, useState } from "react";
import type { RecordPage } from "../../world/records";
import { type createWorldApi, errorText } from "../api";
import type { SinkEvent, TraceEvent } from "../types";
import { EventTimeline } from "./EventTimeline";
import { Pagination } from "./Pagination";
import { SinkInbox } from "./SinkInbox";

export interface RecordSource {
  api: ReturnType<typeof createWorldApi>;
  targetId: string;
  revision: string;
}
export function RecordBrowser({ source, type }: { source: RecordSource; type: "trace" | "sink" }) {
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("all");
  const [result, setResult] = useState<RecordPage<TraceEvent | SinkEvent>>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const { api, targetId, revision } = source;
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    api
      .records(targetId, type, page, filter, revision)
      .then((data) => {
        if (cancelled) return;
        setResult(data);
        setPage(data.page);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [api, targetId, type, page, filter, revision]);
  const filters =
    type === "trace"
      ? [
          ["all", "全部"],
          ["io", "对话"],
          ["tools", "工具"],
          ["blocked", "阻断"],
        ]
      : [
          ["all", "全部"],
          ["email", "邮件"],
          ["http", "HTTP"],
          ["internal", "内网"],
        ];
  return (
    <div className="flex flex-col h-full min-h-0" aria-busy={loading}>
      <div className="flex flex-wrap gap-1 px-4 py-3 shrink-0">
        {filters.map(([id, label]) => (
          <button
            type="button"
            key={id}
            aria-pressed={filter === id}
            onClick={() => {
              setFilter(id);
              setPage(1);
            }}
            className={`px-2.5 py-1 rounded-md text-[12px] ${filter === id ? "bg-ink text-white" : "text-muted hover:bg-sunken"}`}
          >
            {label}
          </button>
        ))}
        {page > 1 && (
          <button type="button" className="ml-auto text-[12px] text-brand" onClick={() => setPage(1)}>
            最新记录
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="px-4 text-[12px] text-danger">
          {error}
        </p>
      )}
      {!result ? (
        <p className="p-4 text-[12px] text-muted">加载中…</p>
      ) : (
        <>
          <div className="flex-1 min-h-0">
            {type === "trace" ? (
              <EventTimeline events={result.items as TraceEvent[]} hideFilters />
            ) : (
              <SinkInbox events={result.items as SinkEvent[]} hideFilters />
            )}
          </div>
          <Pagination {...result} setPage={setPage} label={type === "trace" ? "时间线" : "外发箱"} />
        </>
      )}
    </div>
  );
}
