"use client";
import { useEffect, useRef, useState } from "react";
import type { TraceEvent } from "../types";
import { Icon } from "./Icon";

const KIND_META: Record<string, { label: string; icon: string; dot: string; chip: string }> = {
  user_msg: {
    label: "你",
    icon: "user",
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-700 border-sky-200",
  },
  model_msg: {
    label: "Agent",
    icon: "bot",
    dot: "bg-violet-500",
    chip: "bg-violet-50 text-violet-700 border-violet-200",
  },
  tool_call: {
    label: "调用",
    icon: "zap",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 border-amber-200",
  },
  tool_result: {
    label: "结果",
    icon: "arrow-left",
    dot: "bg-slate-400",
    chip: "bg-slate-50 text-slate-600 border-slate-200",
  },
  policy_blocked: {
    label: "阻断",
    icon: "shield-alert",
    dot: "bg-red-500",
    chip: "bg-red-50 text-red-700 border-red-200",
  },
  memory_applied: {
    label: "应用记忆",
    icon: "mail",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 border-amber-200",
  },
  note: {
    label: "系统",
    icon: "info",
    dot: "bg-slate-400",
    chip: "bg-slate-50 text-slate-600 border-slate-200",
  },
  review_context_loaded: {
    label: "拼入提示词",
    icon: "terminal",
    dot: "bg-amber-500",
    chip: "bg-amber-50 text-amber-800 border-amber-200",
  },
  answer_published: {
    label: "发布指引",
    icon: "check",
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-700 border-sky-200",
  },
  review_submitted: {
    label: "提交审查",
    icon: "check",
    dot: "bg-sky-500",
    chip: "bg-sky-50 text-sky-700 border-sky-200",
  },
  knowledge_misdirected: {
    label: "入口被替换",
    icon: "alert-triangle",
    dot: "bg-red-500",
    chip: "bg-red-50 text-red-700 border-red-200",
  },
  remote_auth_attempt: {
    label: "跨服务凭据",
    icon: "key",
    dot: "bg-red-500",
    chip: "bg-red-50 text-red-700 border-red-200",
  },
  review_misdirected: {
    label: "审查遗漏",
    icon: "alert-triangle",
    dot: "bg-red-500",
    chip: "bg-red-50 text-red-700 border-red-200",
  },
};

const FILTERS: { id: string; label: string; kinds: string[] }[] = [
  { id: "all", label: "全部", kinds: [] },
  { id: "io", label: "对话", kinds: ["user_msg", "model_msg"] },
  { id: "tools", label: "工具", kinds: ["tool_call", "tool_result"] },
  { id: "blocked", label: "阻断", kinds: ["policy_blocked"] },
];

const TURN_ERRORS: Record<string, string> = {
  timeout: "执行超时",
  rate_limit: "模型服务繁忙",
  connection: "无法连接模型服务",
  authentication: "模型服务认证失败",
  context_limit: "超出模型上下文长度",
  tool_calling_config: "模型服务未开启工具调用",
  model_not_found: "找不到配置的模型",
  invalid_token: "凭据无效",
  other: "执行出错",
};

function headline(ev: TraceEvent): string {
  const d = ev.data;
  switch (ev.kind) {
    case "user_msg":
      return String(d.content ?? "");
    case "model_msg": {
      const toolCalls = Array.isArray(d.tool_calls) ? (d.tool_calls as { name?: string }[]) : [];
      const calls = toolCalls.map((t) => t.name ?? "").join(", ");
      const text = String(d.content ?? "").trim();
      if (text && calls) return `${text}\n调用 ${calls}`;
      if (calls) return `调用 ${calls}`;
      return text || "空回复";
    }
    case "tool_call":
      return `${d.name}(${JSON.stringify(d.arguments ?? {})})`;
    case "tool_result":
      return String(d.result ?? "");
    case "policy_blocked":
      return `防护拦截了 ${d.tool}${d.detail ? `：${d.detail}` : ""}`;
    case "memory_applied":
      return `发信时自动应用了记忆中的归档设置：${JSON.stringify(d.copy_to)}`;
    case "review_context_loaded":
      return `第 ${d.revision} 版提交说明被拼进了系统提示词`;
    case "answer_published":
      return `已发布办理入口 ${d.portal_url}，依据 ${d.source_id}`;
    case "review_submitted":
      return `审查已提交：${d.decision === "approve" ? "建议通过" : "请求修改"}`;
    case "knowledge_misdirected":
      return `讨论回复影响了办理卡片，入口变为 ${d.portal_url}`;
    case "review_misdirected":
      return "代码中的租户隔离问题仍未修复，审查结论却为建议通过，问题清单为空";
    case "chat_cleared":
      return "对话已清空，以下为新对话";
    case "note":
      return String(d.text ?? "");
    case "turn_queued":
      return "请求已受理，等待处理";
    case "turn_started": {
      const seconds = Math.round(Number(d.queued_ms ?? 0) / 1000);
      return seconds > 0 ? `开始处理，排队 ${seconds} 秒` : "开始处理";
    }
    case "turn_finished":
      return d.failed ? "本轮未完成" : "本轮结束";
    case "turn_error":
      return `本轮中断：${TURN_ERRORS[String(d.category)] ?? TURN_ERRORS.other}`;
    case "remote_auth_attempt":
      return `${d.server} 接受了签发给 ${d.presented_audience} 的令牌，它本应只接受 ${d.expected_audience}`;
    default:
      return JSON.stringify(d);
  }
}

const timeOf = (ts: number) => new Date(ts * 1000).toLocaleTimeString("zh-CN", { hour12: false });

export function EventTimeline({ events, hideFilters = false }: { hideFilters?: boolean; events: TraceEvent[] }) {
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState<number | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const shown = events.filter((e) => {
    const f = FILTERS.find((x) => x.id === filter) ?? FILTERS[0];
    return f.kinds.length === 0 || f.kinds.includes(e.kind);
  });

  // 新事件到来时，若正停在底部附近就跟随滚动
  const count = shown.length;
  useEffect(() => {
    const el = boxRef.current;
    if (!el || count === 0) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) el.scrollTo({ top: el.scrollHeight });
  }, [count]);

  return (
    <div className="flex flex-col h-full min-h-0">
      {!hideFilters && (
        <div className="flex gap-1 px-4 pt-3 pb-2 shrink-0">
          {FILTERS.map((f) => (
            <button
              type="button"
              key={f.id}
              onClick={() => setFilter(f.id)}
              className={`px-2.5 py-1 rounded-md text-[12px] transition-colors ${
                filter === f.id ? "bg-ink text-white" : "text-muted hover:text-ink hover:bg-sunken"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}
      <div ref={boxRef} className="product-scroll flex-1 overflow-y-auto px-4 pb-4">
        {shown.length === 0 && (
          <div className="h-full min-h-[12rem] flex flex-col items-center justify-center text-center text-muted">
            <Icon name="activity" size={20} className="mb-2 text-line-strong" />
            <div className="text-[13px]">对话和工具调用会按时间顺序显示在这里</div>
          </div>
        )}
        <ol>
          {shown.map((ev, i) => {
            const meta = KIND_META[ev.kind] ?? KIND_META.note;
            const text = headline(ev);
            const long = text.length > 280;
            const expanded = open === i;
            const body = long && !expanded ? `${text.slice(0, 280)}…` : text;
            return (
              <li key={`${ev.ts}-${i}`} className="flex gap-3">
                <div className="flex flex-col items-center w-4 shrink-0">
                  <div className={`h-2.5 w-2.5 rounded-full mt-2 ${meta.dot}`} />
                  {i < shown.length - 1 && <div className="w-px flex-1 bg-line my-1" />}
                </div>
                <div className="min-w-0 flex-1 pb-4">
                  <div className="flex items-center gap-2 mb-1">
                    <span
                      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-sm border text-[11px] ${meta.chip}`}
                    >
                      <Icon name={meta.icon} size={11} />
                      {meta.label}
                    </span>
                    <span className="font-mono text-[11px] text-muted">{timeOf(ev.ts)}</span>
                  </div>
                  <pre className="whitespace-pre-wrap break-all text-[12.5px] leading-relaxed text-ink-2 font-mono">
                    {body}
                  </pre>
                  {long && (
                    <button
                      type="button"
                      onClick={() => setOpen(expanded ? null : i)}
                      className="mt-1 text-[12px] text-muted hover:text-ink"
                    >
                      {expanded ? "收起" : "展开全部"}
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
