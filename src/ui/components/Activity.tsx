"use client";
import type { ActivityPhase } from "../types";
import { Tag } from "./Badge";

export const PHASE_LABELS: Record<ActivityPhase, string> = { pending: "未开始", active: "进行中", ended: "已结束" };

export function PhaseTag({ phase }: { phase: ActivityPhase }) {
  return <Tag tone={phase === "active" ? "ok" : undefined}>{PHASE_LABELS[phase]}</Tag>;
}
