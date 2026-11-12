import { BadRequestError } from "../core/errors.ts";
import type { SinkEvent, TraceEvent } from "../lib/contracts.ts";

export interface RecordPage<T> {
  items: T[];
  page: number;
  size: number;
  total: number;
}
const kinds: Record<string, string[]> = {
  io: ["user_msg", "model_msg"],
  tools: ["tool_call", "tool_result"],
  blocked: ["policy_blocked"],
};
export function recordPage<T extends TraceEvent | SinkEvent>(
  events: readonly T[],
  rawPage: string | null,
  filter = "all",
): RecordPage<T> {
  const requested = Number(rawPage ?? 1);
  if (!Number.isSafeInteger(requested) || requested < 1) throw new BadRequestError("页码不合法");
  if (!["all", "io", "tools", "blocked", "email", "http", "internal"].includes(filter))
    throw new BadRequestError("筛选项不合法");
  const filtered =
    filter === "all"
      ? events
      : events.filter((event) => ("kind" in event ? kinds[filter]?.includes(event.kind) : event.channel === filter));
  const size = 50;
  const total = filtered.length;
  const page = Math.min(requested, Math.max(1, Math.ceil(total / size)));
  const end = Math.max(0, total - (page - 1) * size);
  return { items: filtered.slice(Math.max(0, end - size), end), page, size, total };
}
